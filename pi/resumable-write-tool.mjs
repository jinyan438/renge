import { randomUUID } from "node:crypto";
import { appendFile, mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { Type } from "typebox";

const writeQueues = new Map();
const RENAME_FALLBACK_CODES = new Set(["EPERM", "EBUSY", "EACCES", "EXDEV"]);

async function withWriteQueue(path, operation) {
  const previous = writeQueues.get(path) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(operation);
  writeQueues.set(path, current);
  try {
    return await current;
  } finally {
    if (writeQueues.get(path) === current) writeQueues.delete(path);
  }
}

function resolveWorkspaceWritePath(cwd, requestedPath, allowExternal = false) {
  const workspaceRoot = resolve(cwd);
  const rawPath = String(requestedPath ?? "").trim();
  if (!rawPath) throw new Error("write.path 不能为空");
  const absolutePath = isAbsolute(rawPath)
    ? resolve(rawPath)
    : resolve(workspaceRoot, rawPath);
  const workspaceRelative = relative(workspaceRoot, absolutePath);
  if (!allowExternal && (
    workspaceRelative === ".." ||
    workspaceRelative.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) ||
    isAbsolute(workspaceRelative)
  )) {
    throw new Error(`write 只能写入当前工作区：${workspaceRoot}`);
  }
  return { absolutePath, workspaceRelative: workspaceRelative || rawPath };
}

async function fileSize(path) {
  try {
    return (await stat(path)).size;
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

async function fileEquals(path, expected) {
  try {
    return (await readFile(path)).equals(expected);
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

async function fileEndsWith(path, expected) {
  const handle = await open(path, "r");
  try {
    const currentSize = (await handle.stat()).size;
    if (currentSize < expected.length) return false;
    const actual = Buffer.alloc(expected.length);
    const { bytesRead } = await handle.read(
      actual,
      0,
      actual.length,
      currentSize - actual.length,
    );
    return bytesRead === expected.length && actual.equals(expected);
  } finally {
    await handle.close();
  }
}

async function writeFileAtomic(absolutePath, contentBuffer) {
  const tmpPath = join(
    dirname(absolutePath),
    `.${basename(absolutePath)}.renge-tmp-${randomUUID().slice(0, 8)}`,
  );
  let renamed = false;
  try {
    await writeFile(tmpPath, contentBuffer);
    try {
      await rename(tmpPath, absolutePath);
      renamed = true;
    } catch (error) {
      if (!RENAME_FALLBACK_CODES.has(error?.code)) throw error;
      await writeFile(absolutePath, contentBuffer);
    }
  } finally {
    if (!renamed) {
      await rm(tmpPath, { force: true }).catch(() => undefined);
    }
  }
}

function countTextLines(content) {
  if (!content) return 0;
  let lines = 1;
  let index = -1;
  while ((index = content.indexOf("\n", index + 1)) !== -1) {
    lines += 1;
  }
  return lines;
}

function writeResult(path, mode, bytesWritten, totalBytes, content, alreadyApplied = false) {
  const status = alreadyApplied ? "already_applied" : "written";
  const lines = countTextLines(content);
  let text;
  if (mode === "overwrite") {
    text = alreadyApplied
      ? `already_applied: ${path} already has the exact same content (${lines} lines, ${totalBytes} bytes).`
      : `Wrote ${path} (${lines} lines, ${totalBytes} bytes).`;
  } else {
    text = alreadyApplied
      ? `already_applied: appended chunk is already present at the end of ${path} (total ${totalBytes} bytes).`
      : `Appended ${bytesWritten} bytes to ${path} (${lines} lines added, total ${totalBytes} bytes).`;
  }
  return {
    content: [{ type: "text", text }],
    details: {
      status,
      mode,
      operation: mode,
      path,
      bytesWritten,
      totalBytes,
      lines,
      nextExpectedBytes: totalBytes,
    },
  };
}

const writeSchema = Type.Object({
  path: Type.String({
    description: "Workspace-relative or in-workspace absolute file path. Emit path before content.",
    minLength: 1,
  }),
  content: Type.String({
    description: "Complete file content, or the next chunk when mode='append'. Empty string is allowed.",
  }),
  mode: Type.Optional(Type.String({
    enum: ["overwrite", "append"],
    description: "Optional write mode: 'overwrite' (default) creates or replaces the file; 'append' appends to the end of the file (creating it if missing).",
  })),
  expected_bytes: Type.Optional(Type.Integer({
    description: "Optional UTF-8 byte offset guard for mode='append' (copy totalBytes from the previous write result for idempotent retries). Omit when not needed.",
    minimum: 0,
  })),
});

/**
 * Normalize common LLM argument variants (legacy operation/append/file_path,
 * nullable optional fields, stringified expected_bytes) before schema
 * validation and execution.
 */
export function prepareWriteArguments(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return input;
  }
  const args = { ...input };

  if (typeof args.path !== "string" || !args.path.trim()) {
    if (typeof args.file_path === "string" && args.file_path.trim()) {
      args.path = args.file_path;
    } else if (typeof args.filePath === "string" && args.filePath.trim()) {
      args.path = args.filePath;
    }
  }
  delete args.file_path;
  delete args.filePath;

  const rawMode = args.mode !== undefined
    ? args.mode
    : args.operation !== undefined
      ? args.operation
      : typeof args.append === "boolean"
        ? (args.append ? "append" : "overwrite")
        : undefined;
  delete args.operation;
  delete args.append;

  if (typeof rawMode === "string") {
    const trimmed = rawMode.trim().toLowerCase();
    if (!trimmed) {
      delete args.mode;
    } else if (trimmed === "write" || trimmed === "create" || trimmed === "replace") {
      args.mode = "overwrite";
    } else {
      args.mode = trimmed;
    }
  } else if (rawMode === null || rawMode === undefined) {
    delete args.mode;
  } else {
    args.mode = rawMode;
  }

  if (args.expected_bytes === null || args.expected_bytes === undefined || args.expected_bytes === "") {
    delete args.expected_bytes;
  } else if (typeof args.expected_bytes === "string" && /^\d+$/.test(args.expected_bytes.trim())) {
    args.expected_bytes = Number(args.expected_bytes.trim());
  }

  if (args.mode === undefined || args.mode === "overwrite") {
    delete args.expected_bytes;
  }

  return args;
}

/**
 * Atomic, ergonomic file write tool supporting simple full-file writes
 * ({ path, content }) as well as optional append/offset-checked writes.
 */
export function createResumableWriteTool(cwd, { authorizePath } = {}) {
  return {
    name: "write",
    label: "write",
    description: [
      "Create or overwrite a file in the current workspace (parent directories are created automatically).",
      "Pass { path, content } for normal writes or full rewrites.",
      "For very large files, you may optionally split writes by calling with mode='append' for later chunks.",
      "For targeted edits to an existing file, prefer edit instead of rewriting the whole file.",
    ].join(" "),
    promptSnippet: "Create, overwrite, or optionally append files",
    promptGuidelines: [
      "Use write({ path, content }) for new files or full rewrites; only use mode='append' when intentionally splitting a very large file across multiple calls.",
      "For targeted fixes or small updates to an existing file, prefer edit over write to avoid regenerating unchanged code.",
      "A streamed tool-call preview is not proof of a write. Wait for the write tool result before claiming completion.",
    ],
    parameters: writeSchema,
    constrainedSampling: { type: "json_schema", strict: "prefer" },
    prepareArguments: prepareWriteArguments,
    executionMode: "sequential",
    async execute(_toolCallId, rawArgs, signal, _onUpdate, ctx) {
      if (signal?.aborted) throw new Error("Operation aborted");
      const args = prepareWriteArguments(rawArgs);
      const path = String(args?.path ?? "").trim();
      if (!path) throw new Error("write.path 不能为空");
      if (typeof args?.content !== "string") {
        throw new Error("write.content 必须是字符串");
      }
      const content = args.content;
      const mode = args?.mode ?? "overwrite";
      if (mode !== "overwrite" && mode !== "append") {
        throw new Error("write.mode 必须是 overwrite 或 append");
      }
      const hasExpectedBytes = args?.expected_bytes !== undefined;
      let expectedBytes = 0;
      if (hasExpectedBytes) {
        expectedBytes = Number(args.expected_bytes);
        if (!Number.isSafeInteger(expectedBytes) || expectedBytes < 0) {
          throw new Error("write.expected_bytes 必须是非负整数");
        }
      }

      const effectiveCwd = ctx?.cwd || cwd;
      const { absolutePath, workspaceRelative } = resolveWorkspaceWritePath(
        effectiveCwd,
        path,
        Boolean(authorizePath),
      );
      const contentBuffer = Buffer.from(content, "utf8");
      return withWriteQueue(absolutePath, async () => {
        await authorizePath?.(absolutePath, signal);
        if (signal?.aborted) throw new Error("Operation aborted");
        const existingSize = await fileSize(absolutePath);

        if (mode === "overwrite") {
          if (existingSize === contentBuffer.length && await fileEquals(absolutePath, contentBuffer)) {
            return writeResult(
              workspaceRelative,
              "overwrite",
              contentBuffer.length,
              contentBuffer.length,
              content,
              true,
            );
          }
          await mkdir(dirname(absolutePath), { recursive: true });
          if (signal?.aborted) throw new Error("Operation aborted");
          await writeFileAtomic(absolutePath, contentBuffer);
          if (signal?.aborted) throw new Error("Operation aborted");
          return writeResult(
            workspaceRelative,
            "overwrite",
            contentBuffer.length,
            contentBuffer.length,
            content,
            false,
          );
        }

        if (hasExpectedBytes) {
          if (existingSize === null) {
            if (expectedBytes === 0) {
              await mkdir(dirname(absolutePath), { recursive: true });
              if (signal?.aborted) throw new Error("Operation aborted");
              await writeFileAtomic(absolutePath, contentBuffer);
              if (signal?.aborted) throw new Error("Operation aborted");
              return writeResult(
                workspaceRelative,
                "append",
                contentBuffer.length,
                contentBuffer.length,
                content,
                false,
              );
            }
            throw new Error(
              `append 目标不存在（expected_bytes=${expectedBytes}）；请直接调用 write 写入首块，或省略 expected_bytes。`,
            );
          }
          if (
            existingSize === expectedBytes + contentBuffer.length &&
            (contentBuffer.length === 0 || await fileEndsWith(absolutePath, contentBuffer))
          ) {
            return writeResult(
              workspaceRelative,
              "append",
              contentBuffer.length,
              existingSize,
              content,
              true,
            );
          }
          if (existingSize !== expectedBytes) {
            throw new Error(
              `append 偏移不匹配：expected_bytes=${expectedBytes}，实际文件为 ${existingSize} 字节。若要继续追加请传入 expected_bytes=${existingSize}（或省略 expected_bytes）；若要整体重写请使用默认 overwrite 模式。`,
            );
          }
          if (signal?.aborted) throw new Error("Operation aborted");
          if (contentBuffer.length > 0) {
            await appendFile(absolutePath, contentBuffer);
          }
          if (signal?.aborted) throw new Error("Operation aborted");
          return writeResult(
            workspaceRelative,
            "append",
            contentBuffer.length,
            existingSize + contentBuffer.length,
            content,
            false,
          );
        }

        if (existingSize === null) {
          await mkdir(dirname(absolutePath), { recursive: true });
          if (signal?.aborted) throw new Error("Operation aborted");
          await writeFileAtomic(absolutePath, contentBuffer);
          if (signal?.aborted) throw new Error("Operation aborted");
          return writeResult(
            workspaceRelative,
            "append",
            contentBuffer.length,
            contentBuffer.length,
            content,
            false,
          );
        }
        if (signal?.aborted) throw new Error("Operation aborted");
        if (contentBuffer.length > 0) {
          await appendFile(absolutePath, contentBuffer);
        }
        if (signal?.aborted) throw new Error("Operation aborted");
        return writeResult(
          workspaceRelative,
          "append",
          contentBuffer.length,
          existingSize + contentBuffer.length,
          content,
          false,
        );
      });
    },
  };
}
