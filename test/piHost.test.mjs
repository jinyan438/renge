import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { startRengeServer } from "./piTestServer.mjs";
import {
  getContinuousRetryDelayMs,
  installContinuousPiRetry,
} from "../pi/continuous-retry.mjs";
import {
  createResumableWriteTool,
  prepareWriteArguments,
} from "../pi/resumable-write-tool.mjs";

function createRetrySession(initialMessages, thinkingLevel, events = []) {
  const branchEntries = initialMessages.map((message, index) => ({
    type: "message",
    id: `message-${index + 1}`,
    message,
  }));
  const contextEdits = [];
  const listeners = [];
  const steeringMessages = [];
  let refreshCount = 0;
  const session = {
    _prepareRetry() {},
    _retryAttempt: 0,
    _retryAbortController: undefined,
    _emit(event) {
      events.push(event);
    },
    subscribe(listener) {
      listeners.push(listener);
    },
    sessionManager: {
      getBranch() {
        return [...branchEntries, ...contextEdits];
      },
      appendContextEdit(targetId, replacement) {
        contextEdits.push({
          type: "context_edit",
          id: `context-edit-${contextEdits.length + 1}`,
          targetId,
          replacement,
        });
      },
      appendMessage(message) {
        branchEntries.push({
          type: "message",
          id: `message-${branchEntries.length + 1}`,
          message,
        });
      },
    },
    refreshContext() {
      refreshCount += 1;
      session.agent.state.messages = branchEntries.flatMap((entry) => {
        const edit = [...contextEdits].reverse().find((candidate) => candidate.targetId === entry.id);
        if (edit?.replacement === null) return [];
        return [edit ? { ...entry.message, content: edit.replacement.content } : entry.message];
      });
    },
    agent: {
      steer(message) {
        steeringMessages.push(message);
      },
      state: { thinkingLevel, messages: [...initialMessages] },
    },
  };
  return {
    session,
    contextEdits,
    listeners,
    steeringMessages,
    refreshCount: () => refreshCount,
    appendMessage(message) {
      branchEntries.push({
        type: "message",
        id: `message-${branchEntries.length + 1}`,
        message,
      });
      session.agent.state.messages.push(message);
    },
  };
}

test("continuous Pi retry uses capped backoff until the run is aborted", async () => {
  assert.equal(getContinuousRetryDelayMs(1), 2_000);
  assert.equal(getContinuousRetryDelayMs(2), 4_000);
  assert.equal(getContinuousRetryDelayMs(8), 30_000);
  assert.equal(getContinuousRetryDelayMs(10_000), 30_000);

  const events = [];
  const assistantMessage = {
    role: "assistant",
    stopReason: "error",
    content: [{ type: "thinking", thinking: "finished architecture and implementation plan" }],
  };
  const retry = createRetrySession([
    { role: "user", content: "continue" },
    assistantMessage,
  ], "max", events);
  const { session, contextEdits, listeners, steeringMessages } = retry;

  assert.equal(installContinuousPiRetry(session, { baseDelayMs: 0, maxDelayMs: 0 }), true);
  assert.equal(await session._prepareRetry({
    ...session.agent.state.messages.at(-1),
    errorMessage: "temporary outage",
  }), true);
  assert.equal(events[0].type, "auto_retry_start");
  assert.equal(events[0].continuous, true);
  assert.equal(events[0].resumeFromProgress, true);
  assert.equal(events[0].attempt, 1);
  assert.equal(events[0].maxAttempts, undefined);
  assert.equal(session.agent.state.messages.length, 2);
  assert.equal(session.agent.state.messages.at(-1).content[0].type, "text");
  assert.match(session.agent.state.messages.at(-1).content[0].text, /finished architecture/);
  assert.equal(contextEdits[0].targetId, "message-2");
  assert.equal(contextEdits[0].replacement, null);
  assert.equal(session.agent.state.messages.at(-1).stopReason, "stop");
  assert.equal(retry.refreshCount(), 1);
  assert.equal(session.agent.state.thinkingLevel, "off");
  assert.equal(steeringMessages.length, 1);
  assert.match(steeringMessages[0].content[0].text, /禁止重新分析、重新规划/);
  assert.match(steeringMessages[0].content[0].text, /finished architecture/);

  listeners.forEach((listener) => listener({ type: "auto_retry_end", success: true }));
  assert.equal(session.agent.state.thinkingLevel, "max");

  retry.appendMessage({ role: "assistant", stopReason: "error", content: [] });
  const cancelledRetry = session._prepareRetry({ errorMessage: "still unavailable" });
  session._retryAbortController.abort();
  assert.equal(await cancelledRetry, false);
  assert.equal(contextEdits.at(-1).targetId, "message-4");
  assert.equal(contextEdits.at(-1).replacement, null);
  assert.equal(events.at(-1).type, "auto_retry_end");
  assert.equal(events.at(-1).success, false);
  assert.equal(session._retryAttempt, 0);
});

test("continuous Pi retry checkpoints an unfinished tool call instead of replaying it", async () => {
  const events = [];
  const unfinished = {
    role: "assistant",
    stopReason: "error",
    errorMessage: "Stream ended without finish_reason",
    content: [{
      type: "toolCall",
      id: "partial-write",
      name: "write",
      arguments: {
        content: "<!doctype html><title>partial but never executed</title>",
      },
    }],
  };
  const retry = createRetrySession([
    { role: "user", content: "build it" },
    unfinished,
  ], "high", events);
  const { session, contextEdits, steeringMessages } = retry;

  installContinuousPiRetry(session, { baseDelayMs: 0, maxDelayMs: 0 });
  assert.equal(await session._prepareRetry(unfinished), true);
  assert.equal(events[0].resumeFromProgress, true);
  assert.equal(events[0].resumeFromToolCall, true);
  assert.equal(session.agent.state.messages.length, 2);
  assert.match(
    session.agent.state.messages.at(-1).content[0].text,
    /未完成工具调用断点：该工具尚未执行/,
  );
  assert.match(
    session.agent.state.messages.at(-1).content[0].text,
    /partial but never executed/,
  );
  assert.equal(contextEdits[0].targetId, "message-2");
  assert.equal(contextEdits[0].replacement, null);
  assert.match(session.agent.state.messages.at(-1).content[0].text, /未完成工具调用断点：该工具尚未执行/);
  assert.equal(session.agent.state.messages.at(-1).stopReason, "stop");
  assert.equal(unfinished.content[0].type, "toolCall");
  assert.equal(retry.refreshCount(), 1);
  assert.equal(session.agent.state.thinkingLevel, "off");
  assert.equal(steeringMessages.length, 1);
  assert.match(steeringMessages[0].content[0].text, /mode="append"/);
  assert.match(steeringMessages[0].content[0].text, /单次写入完整文件/);
});

test("write tool supports simple { path, content }, same-turn re-overwrites, empty files, append modes, and argument normalization", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "renge-resumable-write-test-"));
  const tool = createResumableWriteTool(cwd);
  const signal = new AbortController().signal;
  try {
    // Simple write without mode or expected_bytes
    const simple = await tool.execute("write-simple", {
      path: "nested/simple.html",
      content: "<h1>v1</h1>\n<p>hello</p>",
    }, signal);
    assert.equal(simple.details.status, "written");
    assert.equal(simple.details.mode, "overwrite");
    assert.equal(simple.details.lines, 2);
    assert.equal(await readFile(join(cwd, "nested/simple.html"), "utf8"), "<h1>v1</h1>\n<p>hello</p>");

    // Overwriting with identical content is idempotent (already_applied)
    const sameContent = await tool.execute("write-same", {
      path: "nested/simple.html",
      content: "<h1>v1</h1>\n<p>hello</p>",
    }, signal);
    assert.equal(sameContent.details.status, "already_applied");

    // Re-overwriting the same file in the same turn with updated content succeeds
    const reOverwrite = await tool.execute("write-reoverwrite", {
      path: "nested/simple.html",
      content: "<h1>v2</h1>",
    }, signal);
    assert.equal(reOverwrite.details.status, "written");
    assert.equal(reOverwrite.details.lines, 1);
    assert.equal(await readFile(join(cwd, "nested/simple.html"), "utf8"), "<h1>v2</h1>");

    // Empty file creation is allowed
    const emptyFile = await tool.execute("write-empty", {
      path: "empty.txt",
      content: "",
    }, signal);
    assert.equal(emptyFile.details.totalBytes, 0);
    assert.equal(emptyFile.details.lines, 0);
    assert.equal(await readFile(join(cwd, "empty.txt"), "utf8"), "");

    // Simple append without expected_bytes (creates if missing, then appends)
    const simpleAppendCreate = await tool.execute("write-append-create", {
      path: "log.txt",
      mode: "append",
      content: "line1\n",
    }, signal);
    assert.equal(simpleAppendCreate.details.totalBytes, 6);
    const simpleAppendNext = await tool.execute("write-append-next", {
      path: "log.txt",
      mode: "append",
      content: "line2\n",
    }, signal);
    assert.equal(simpleAppendNext.details.totalBytes, 12);
    assert.equal(await readFile(join(cwd, "log.txt"), "utf8"), "line1\nline2\n");

    // Legacy offset-checked chunked write & idempotent retry
    const first = await tool.execute("write-1", {
      path: "breakout.html",
      operation: "overwrite",
      expected_bytes: 0,
      content: "alpha",
    }, signal);
    assert.equal(first.details.totalBytes, 5);

    const second = await tool.execute("write-2", {
      path: "breakout.html",
      operation: "append",
      expected_bytes: 5,
      content: "中文",
    }, signal);
    assert.equal(second.details.totalBytes, 11);
    assert.equal(await readFile(join(cwd, "breakout.html"), "utf8"), "alpha中文");

    const duplicate = await tool.execute("write-2-retry", {
      path: "breakout.html",
      operation: "append",
      expected_bytes: 5,
      content: "中文",
    }, signal);
    assert.equal(duplicate.details.status, "already_applied");
    assert.equal(await readFile(join(cwd, "breakout.html"), "utf8"), "alpha中文");

    // Offset mismatch provides actionable hint with actual file size
    await assert.rejects(() => tool.execute("write-wrong-offset", {
      path: "breakout.html",
      mode: "append",
      expected_bytes: 6,
      content: "x",
    }, signal), /偏移不匹配.*实际文件为 11 字节/);

    // Re-overwriting via legacy operation=overwrite in the same turn also succeeds
    const reOverwriteLegacy = await tool.execute("write-overwrite-again", {
      path: "breakout.html",
      operation: "overwrite",
      expected_bytes: 999,
      content: "replaced",
    }, signal);
    assert.equal(reOverwriteLegacy.details.status, "written");
    assert.equal(await readFile(join(cwd, "breakout.html"), "utf8"), "replaced");

    // Argument normalizer handles common LLM parameter variants
    assert.deepEqual(
      prepareWriteArguments({ file_path: "a.txt", operation: "create", expected_bytes: 5, content: "hi" }),
      { path: "a.txt", mode: "overwrite", content: "hi" },
    );
    assert.deepEqual(
      prepareWriteArguments({ filePath: "b.txt", append: true, expected_bytes: "12", mode: undefined, content: "!" }),
      { path: "b.txt", mode: "append", expected_bytes: 12, content: "!" },
    );
    assert.deepEqual(
      prepareWriteArguments({ path: "c.txt", mode: null, expected_bytes: null, content: "ok" }),
      { path: "c.txt", content: "ok" },
    );

    const largeContent = "x".repeat(20_000);
    const large = await tool.execute("write-large", {
      path: "large.txt",
      content: largeContent,
    }, signal);
    assert.equal(large.details.totalBytes, 20_000);
    assert.equal(await readFile(join(cwd, "large.txt"), "utf8"), largeContent);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve(server.address().port);
    });
  });
}

function close(server) {
  return new Promise((resolve) => server.close(resolve));
}

function sendChunk(response, payload) {
  response.write(`data: ${JSON.stringify(payload)}\n\n`);
}

test("Pi Host resumes partial reasoning as execution without starting the plan over", async () => {
  const upstreamRequests = [];
  const upstream = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw);
    upstreamRequests.push(body);
    response.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
    });
    const base = {
      id: `resume-${upstreamRequests.length}`,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: "reasoning-model",
    };
    if (upstreamRequests.length === 1) {
      sendChunk(response, {
        ...base,
        choices: [{
          index: 0,
          delta: {
            role: "assistant",
            reasoning_content: "UNIQUE_COMPLETED_PLAN: architecture and code are ready.",
          },
          finish_reason: null,
        }],
      });
      // Reproduce the local gateway behavior from the screenshot: all
      // reasoning arrived, but the stream closed without a terminal reason.
      response.end("data: [DONE]\n\n");
      return;
    }
    sendChunk(response, {
      ...base,
      choices: [{
        index: 0,
        delta: { role: "assistant", content: "EXECUTED_FROM_CHECKPOINT" },
        finish_reason: null,
      }],
    });
    sendChunk(response, {
      ...base,
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    });
    response.end("data: [DONE]\n\n");
  });

  const dataDir = await mkdtemp(join(tmpdir(), "renge-pi-reasoning-resume-test-"));
  const upstreamPort = await listen(upstream);
  const renge = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir });
  try {
    const response = await fetch(`${renge.url}/api/pi/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        runId: "pi-partial-reasoning-resume-run",
        apiBaseUrl: `http://127.0.0.1:${upstreamPort}/v1`,
        apiKey: "test-key",
        apiType: "chat-completions",
        enableTools: false,
        request: {
          model: "reasoning-model",
          messages: [{ role: "user", content: "Build the fixture" }],
          reasoning_effort: "max",
          include_reasoning: true,
          stream: true,
        },
      }),
    });
    const text = await response.text();
    assert.equal(response.status, 200);
    assert.match(text, /EXECUTED_FROM_CHECKPOINT/);
    assert.match(text, /"resumeFromProgress":true/);
    assert.equal(upstreamRequests.length, 2);
    assert.equal(upstreamRequests[0].reasoning_effort, "max");
    assert.equal(upstreamRequests[1].reasoning_effort, "none");
    assert.ok(upstreamRequests.every((request) => !("tool_choice" in request)),
      "tool-free conversations and continuations must not send tool_choice");
    const resumedAssistant = upstreamRequests[1].messages.find(
      (message) => message.role === "assistant",
    );
    assert.match(String(resumedAssistant?.content ?? ""), /UNIQUE_COMPLETED_PLAN/);
    const continuation = upstreamRequests[1].messages.at(-1);
    assert.equal(continuation.role, "user");
    assert.match(JSON.stringify(continuation.content ?? ""), /禁止重新分析、重新规划/);
  } finally {
    await close(renge.server);
    await close(upstream);
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("Pi Host closes an interrupted write preview and resumes with the chunk protocol", async () => {
  const upstreamRequests = [];
  const upstream = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw);
    upstreamRequests.push(body);
    response.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
    });
    const base = {
      id: `partial-write-${upstreamRequests.length}`,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: "test-model",
    };
    if (upstreamRequests.length === 1) {
      sendChunk(response, {
        ...base,
        choices: [{
          index: 0,
          delta: {
            role: "assistant",
            tool_calls: [{
              index: 0,
              id: "call-incomplete-write",
              type: "function",
              function: {
                name: "write",
                arguments: "{\"content\":\"<html>UNEXECUTED_PARTIAL_PREFIX",
              },
            }],
          },
          finish_reason: null,
        }],
      });
      response.end("data: [DONE]\n\n");
      return;
    }
    sendChunk(response, {
      ...base,
      choices: [{
        index: 0,
        delta: { role: "assistant", content: "RESUMED_WITH_CHUNKS" },
        finish_reason: null,
      }],
    });
    sendChunk(response, {
      ...base,
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    });
    response.end("data: [DONE]\n\n");
  });

  const dataDir = await mkdtemp(join(tmpdir(), "renge-pi-partial-write-test-"));
  const upstreamPort = await listen(upstream);
  const renge = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir });
  try {
    const response = await fetch(`${renge.url}/api/pi/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        runId: "pi-partial-write-run",
        apiBaseUrl: `http://127.0.0.1:${upstreamPort}/v1`,
        apiKey: "test-key",
        apiType: "chat-completions",
        modelMaxOutputTokens: 48_000,
        workspace: { kind: "electron", cwd: dataDir },
        request: {
          model: "test-model",
          messages: [{ role: "user", content: "Build breakout.html" }],
          stream: true,
        },
      }),
    });
    const streamText = await response.text();
    assert.equal(response.status, 200);
    assert.match(streamText, /RESUMED_WITH_CHUNKS/);
    assert.match(streamText, /"type":"tool_call_incomplete"/);
    assert.match(streamText, /"willRetry":true/);
    assert.match(streamText, /"resumeFromToolCall":true/);
    assert.equal(upstreamRequests.length, 2);

    const writeTool = upstreamRequests[0].tools.find(
      (tool) => tool.function?.name === "write",
    );
    assert.equal("maxLength" in writeTool.function.parameters.properties.content, false);
    assert.doesNotMatch(
      upstreamRequests[0].messages.find((message) => message.role === "system")?.content ?? "",
      /8000|8,000|at most \d+ characters/i,
    );
    assert.equal(upstreamRequests[0].max_completion_tokens, 48_000);
    assert.ok(upstreamRequests.every((request) => request.tool_choice === "auto"),
      "native tools and retries must retain automatic tool selection");
    assert.match(JSON.stringify(upstreamRequests[1].messages), /UNEXECUTED_PARTIAL_PREFIX/);
    assert.match(JSON.stringify(upstreamRequests[1].messages), /该工具尚未执行/);
    assert.match(JSON.stringify(upstreamRequests[1].messages), /mode=\\"append\\"/);
    await assert.rejects(() => readFile(join(dataDir, "breakout.html"), "utf8"), /ENOENT/);
  } finally {
    await close(renge.server);
    await close(upstream);
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("Pi Host sends automatic tool choice through a gateway and continues after a bridged tool result", async () => {
  const upstreamRequests = [];
  const upstream = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw);
    upstreamRequests.push(body);
    // Reproduce gateways that cannot route a tool request without an explicit
    // tool_choice. Return a non-retryable rejection so a regression fails fast.
    if (body.tools?.length && body.tool_choice !== "auto") {
      response.writeHead(400, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: { message: "tool_choice must be auto for this model" } }));
      return;
    }
    response.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
    });
    const base = {
      id: `chat-${upstreamRequests.length}`,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: "test-model",
    };
    if (upstreamRequests.length === 1) {
      sendChunk(response, {
        ...base,
        choices: [{
          index: 0,
          delta: {
            role: "assistant",
            tool_calls: [{
              index: 0,
              id: "call-browser",
              type: "function",
              function: { name: "browser_read_page", arguments: "{\"mode\":\"" },
            }],
          },
          finish_reason: null,
        }],
      });
      sendChunk(response, {
        ...base,
        choices: [{
          index: 0,
          delta: {
            tool_calls: [{
              index: 0,
              function: { arguments: "text\"}" },
            }],
          },
          finish_reason: null,
        }],
      });
      sendChunk(response, {
        ...base,
        choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
      });
    } else {
      sendChunk(response, {
        ...base,
        choices: [{ index: 0, delta: { role: "assistant", content: "Pi completed" }, finish_reason: null }],
      });
      sendChunk(response, {
        ...base,
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      });
    }
    response.end("data: [DONE]\n\n");
  });

  const dataDir = await mkdtemp(join(tmpdir(), "renge-pi-host-test-"));
  const upstreamPort = await listen(upstream);
  const renge = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir });
  try {
    const runId = "pi-host-test-run";
    const response = await fetch(`${renge.url}/api/pi/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        runId,
        apiBaseUrl: `http://127.0.0.1:${upstreamPort}/v1`,
        apiKey: "test-key",
        apiType: "chat-completions",
        piCompaction: {
          enabled: true,
          reserveTokens: 8_192,
          keepRecentTokens: 12_000,
        },
        request: {
          model: "test-model",
          messages: [
            { role: "system", content: "Use tools when needed." },
            { role: "user", content: "Read the page" },
          ],
          tools: [toolDefinition("browser_read_page")],
          max_tokens: 4_096,
          stream: true,
        },
      }),
    });
    assert.equal(response.status, 200);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let output = "";
    let bridged = false;
    let runStart;
    let contextUsage;
    const piEventTypes = [];
    const piToolCallIds = [];
    const piToolCallDeltas = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? "";
      for (const frame of frames) {
        const line = frame.split(/\r?\n/).find((entry) => entry.startsWith("data:"));
        const data = line?.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        const payload = JSON.parse(data);
        if (payload.pi?.type) piEventTypes.push(payload.pi.type);
        if (payload.pi?.type?.startsWith("tool_call_")) piToolCallIds.push(payload.pi.toolCallId);
        if (payload.pi?.type === "tool_call_delta") piToolCallDeltas.push(payload.pi);
        if (payload.pi?.type === "run_start") runStart = payload.pi;
        if (payload.pi?.type === "context_usage") contextUsage = payload.pi.usage;
        if (payload.pi?.type === "tool_request") {
          bridged = true;
          const toolResponse = await fetch(`${renge.url}/api/pi/tool-result`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              runId: payload.pi.runId,
              toolCallId: payload.pi.toolCallId,
              result: {
                content: [
                  { type: "text", text: "visible page text" },
                  { type: "image", data: "QUFB", mimeType: "image/png" },
                ],
              },
            }),
          });
          assert.equal(toolResponse.status, 200);
        }
        output += payload.choices?.[0]?.delta?.content ?? "";
      }
    }
    assert.equal(bridged, true);
    assert.equal(piEventTypes.includes("tool_call_start"), true);
    assert.equal(piEventTypes.includes("tool_call_delta"), true);
    assert.equal(piEventTypes.includes("tool_call_end"), true);
    assert.equal(piToolCallIds.every((id) => typeof id === "string" && id.length > 0), true);
    assert.equal(new Set(piToolCallIds).size, 1);
    assert.equal(piToolCallDeltas.length >= 2, true);
    assert.equal(piToolCallDeltas.map((event) => event.delta).join(""), "{\"mode\":\"text\"}");
    assert.equal(piToolCallDeltas.every((event) => !("argumentsText" in event)), true);
    assert.equal(runStart?.kernelMode, "full");
    assert.equal(runStart?.kernel, "@earendil-works/pi-coding-agent@0.87.1");
    assert.deepEqual(runStart?.compaction, {
      engine: "pi",
      enabled: true,
      reserveTokens: 8_192,
      keepRecentTokens: 12_000,
    });
    assert.equal(output, "Pi completed");
    assert.equal(Number(contextUsage?.tokens) > 0, true);
    assert.equal(Number(contextUsage?.percent) > 0, true);
    assert.equal(upstreamRequests.length, 2);
    for (const upstreamRequest of upstreamRequests) {
      assert.equal(upstreamRequest.max_tokens, undefined);
      assert.equal(upstreamRequest.max_completion_tokens, 4_096);
    }
    assert.equal(
      upstreamRequests[1].messages.some((message) => message.role === "tool"),
      true,
    );
    assert.doesNotMatch(JSON.stringify(upstreamRequests[1].messages), /image_url|QUFB/);
  } finally {
    await close(renge.server);
    await close(upstream);
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("Pi Host writes resumable chunks once even when an append call is repeated", async () => {
  const upstreamRequests = [];
  const upstream = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw);
    upstreamRequests.push(body);
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    const base = {
      id: `resumable-write-${upstreamRequests.length}`,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: "test-model",
    };
    const toolCalls = [
      {
        id: "call-write-first",
        args: {
          path: "breakout.html",
          operation: "overwrite",
          expected_bytes: 0,
          content: "alpha",
        },
      },
      {
        id: "call-write-append",
        args: {
          path: "breakout.html",
          operation: "append",
          expected_bytes: 5,
          content: "中文",
        },
      },
      {
        id: "call-write-append-repeated",
        args: {
          path: "breakout.html",
          operation: "append",
          expected_bytes: 5,
          content: "中文",
        },
      },
    ];
    const requestedCall = toolCalls[upstreamRequests.length - 1];
    if (requestedCall) {
      sendChunk(response, {
        ...base,
        choices: [{
          index: 0,
          delta: {
            role: "assistant",
            tool_calls: [{
              index: 0,
              id: requestedCall.id,
              type: "function",
              function: {
                name: "write",
                arguments: JSON.stringify(requestedCall.args),
              },
            }],
          },
          finish_reason: null,
        }],
      });
      sendChunk(response, {
        ...base,
        choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
      });
    } else {
      sendChunk(response, {
        ...base,
        choices: [{
          index: 0,
          delta: { role: "assistant", content: "WRITE_VERIFIED" },
          finish_reason: null,
        }],
      });
      sendChunk(response, {
        ...base,
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      });
    }
    response.end("data: [DONE]\n\n");
  });

  const dataDir = await mkdtemp(join(tmpdir(), "renge-pi-resumable-write-host-test-"));
  const upstreamPort = await listen(upstream);
  const renge = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir });
  try {
    const response = await fetch(`${renge.url}/api/pi/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        runId: "pi-resumable-write-run",
        apiBaseUrl: `http://127.0.0.1:${upstreamPort}/v1`,
        apiKey: "test-key",
        apiType: "chat-completions",
        workspace: { kind: "electron", cwd: dataDir },
        request: {
          model: "test-model",
          messages: [{ role: "user", content: "Write breakout.html in chunks" }],
          stream: true,
        },
      }),
    });
    const streamText = await response.text();
    assert.equal(response.status, 200);
    assert.match(streamText, /WRITE_VERIFIED/);
    assert.match(streamText, /"type":"tool_start"/);
    assert.match(streamText, /"type":"tool_end"/);
    assert.equal(upstreamRequests.length, 4);
    assert.equal(await readFile(join(dataDir, "breakout.html"), "utf8"), "alpha中文");
    assert.match(JSON.stringify(upstreamRequests[3].messages), /already_applied/);
  } finally {
    await close(renge.server);
    await close(upstream);
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("Pi Host executes Pi native read directly for an Electron workspace", async () => {
  const upstreamRequests = [];
  const upstream = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw);
    upstreamRequests.push(body);
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    const base = {
      id: `native-${upstreamRequests.length}`,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: "test-model",
    };
    if (upstreamRequests.length === 1) {
      sendChunk(response, {
        ...base,
        choices: [{
          index: 0,
          delta: {
            role: "assistant",
            tool_calls: [{
              index: 0,
              id: "call-read",
              type: "function",
              function: { name: "read", arguments: "{\"path\":\"native.txt\"}" },
            }],
          },
          finish_reason: null,
        }],
      });
      sendChunk(response, {
        ...base,
        choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }],
      });
    } else {
      sendChunk(response, {
        ...base,
        choices: [{ index: 0, delta: { role: "assistant", content: "Native read completed" }, finish_reason: null }],
      });
      sendChunk(response, {
        ...base,
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      });
    }
    response.end("data: [DONE]\n\n");
  });

  const dataDir = await mkdtemp(join(tmpdir(), "renge-pi-native-test-"));
  await writeFile(join(dataDir, "native.txt"), "native fixture content", "utf8");
  const upstreamPort = await listen(upstream);
  const renge = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir });
  try {
    const response = await fetch(`${renge.url}/api/pi/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        runId: "pi-native-read-run",
        apiBaseUrl: `http://127.0.0.1:${upstreamPort}/v1`,
        apiKey: "test-key",
        apiType: "chat-completions",
        workspace: { kind: "electron", cwd: dataDir },
        request: {
          model: "test-model",
          messages: [{ role: "user", content: "Read native.txt" }],
          tools: [toolDefinition("local_read_file")],
          stream: true,
        },
      }),
    });
    const text = await response.text();
    assert.match(text, /Native read completed/);
    assert.match(text, /"toolName":"read"/);
    assert.equal(upstreamRequests.length, 2);
    for (const upstreamRequest of upstreamRequests) {
      assert.equal(upstreamRequest.max_tokens, undefined);
      assert.equal(upstreamRequest.max_completion_tokens, 65_536);
    }
    const toolMessage = upstreamRequests[1].messages.find((message) => message.role === "tool");
    assert.match(String(toolMessage?.content ?? ""), /native fixture content/);
    assert.equal(
      upstreamRequests[0].tools.some((entry) => entry.function?.name === "local_read_file"),
      false,
    );
    assert.equal(
      upstreamRequests[0].tools.some((entry) => entry.function?.name === "read"),
      true,
    );
    const upstreamToolNames = upstreamRequests[0].tools.map((entry) => entry.function?.name);
    if (process.platform === "win32") {
      assert.equal(upstreamToolNames.includes("powershell"), true);
      assert.equal(upstreamToolNames.includes("bash"), false);
    } else {
      assert.equal(upstreamToolNames.includes("bash"), true);
      assert.equal(upstreamToolNames.includes("powershell"), false);
    }
  } finally {
    await close(renge.server);
    await close(upstream);
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("Pi Host exposes native Skill metadata and read without other tools", async () => {
  const upstreamRequests = [];
  const upstream = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    upstreamRequests.push(JSON.parse(raw));
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    sendChunk(response, {
      id: "native-skill-1",
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: "test-model",
      choices: [{
        index: 0,
        delta: { role: "assistant", content: "Skill ready" },
        finish_reason: null,
      }],
    });
    sendChunk(response, {
      id: "native-skill-1",
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: "test-model",
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    });
    response.end("data: [DONE]\n\n");
  });

  const root = await mkdtemp(join(tmpdir(), "renge-pi-native-skill-test-"));
  const skillDir = join(root, "skills", "native-test");
  await mkdir(skillDir, { recursive: true });
  const skillPath = join(skillDir, "SKILL.md");
  await writeFile(skillPath, [
    "---",
    "name: native-test-skill",
    "description: Use this native Skill for the Pi host integration test.",
    "---",
    "",
    "# Native test",
  ].join("\n"), "utf8");
  const upstreamPort = await listen(upstream);
  const renge = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir: join(root, "data") });
  try {
    const response = await fetch(`${renge.url}/api/pi/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        runId: "native-skill-run",
        apiBaseUrl: `http://127.0.0.1:${upstreamPort}/v1`,
        apiKey: "test-key",
        apiType: "chat-completions",
        enableTools: false,
        piSkillPaths: [skillPath],
        request: {
          model: "test-model",
          messages: [{ role: "user", content: "Use the matching skill" }],
          stream: true,
        },
      }),
    });
    assert.equal(response.status, 200);
    const streamText = await response.text();
    assert.match(streamText, /Skill ready/);
    assert.equal(upstreamRequests.length, 1);
    const upstreamRequest = upstreamRequests[0];
    assert.equal(upstreamRequest.tool_choice, "auto", "Skill read tools also need automatic selection");
    assert.deepEqual(
      upstreamRequest.tools.map((tool) => tool.function.name),
      ["read"],
    );
    const systemPrompt = upstreamRequest.messages
      .filter((message) => message.role === "system")
      .map((message) => message.content)
      .join("\n");
    assert.match(systemPrompt, /<available_skills>/);
    assert.match(systemPrompt, /native-test-skill/);
    assert.match(systemPrompt, /Use the read tool to load a skill/);
    assert.doesNotMatch(systemPrompt, /# Native test/);
  } finally {
    await close(renge.server);
    await close(upstream);
    await rm(root, { recursive: true, force: true });
  }
});

test("Pi Host resumes the persisted Pi session for the next Renge turn", async () => {
  const upstreamRequests = [];
  const upstream = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    upstreamRequests.push(JSON.parse(raw));
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    const base = {
      id: `persist-${upstreamRequests.length}`,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: "test-model",
    };
    sendChunk(response, {
      ...base,
      choices: [{
        index: 0,
        delta: { role: "assistant", content: `reply-${upstreamRequests.length}` },
        finish_reason: null,
      }],
    });
    sendChunk(response, {
      ...base,
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    });
    response.end("data: [DONE]\n\n");
  });

  const dataDir = await mkdtemp(join(tmpdir(), "renge-pi-persist-test-"));
  const upstreamPort = await listen(upstream);
  const renge = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir });
  try {
    const request = (content, options = {}) => fetch(`${renge.url}/api/pi/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "persisted-session",
        apiBaseUrl: `http://127.0.0.1:${upstreamPort}/v1`,
        apiKey: "test-key",
        apiType: "chat-completions",
        ...(options.assistantPrefill ? { piLastUserPromptFallback: true } : {}),
        request: {
          model: "test-model",
          messages: options.assistantPrefill
            ? [
                { role: "user", content: "first turn" },
                { role: "assistant", content: "reply-1" },
                { role: "user", content },
                { role: "assistant", content: options.assistantPrefill },
              ]
            : [{ role: "user", content }],
          stream: true,
        },
      }),
    });
    assert.equal((await (await request("first turn")).text()).includes("reply-1"), true);
    assert.equal((await (await request("second turn")).text()).includes("reply-2"), true);
    assert.equal(upstreamRequests.length, 2);
    const resumedMessages = upstreamRequests[1].messages;
    assert.equal(resumedMessages.filter((message) => message.role === "user").length, 2);
    assert.match(JSON.stringify(resumedMessages), /first turn/);
    assert.match(JSON.stringify(resumedMessages), /second turn/);

    assert.equal(
      (await (await request("prefilled turn", { assistantPrefill: "<roleplay-response>" })).text())
        .includes("reply-3"),
      true,
    );
    assert.equal(upstreamRequests.length, 3);
    const prefilledMessages = upstreamRequests[2].messages;
    assert.match(JSON.stringify(prefilledMessages), /prefilled turn/);
    assert.doesNotMatch(JSON.stringify(prefilledMessages), /Continue the conversation/);

    assert.equal(
      (await (await request("next prefilled turn", { assistantPrefill: "<roleplay-response>" })).text())
        .includes("reply-4"),
      true,
    );
    assert.equal(upstreamRequests.length, 4);
    const nextPrefilledMessages = upstreamRequests[3].messages;
    assert.match(JSON.stringify(nextPrefilledMessages), /next prefilled turn/);
    assert.match(JSON.stringify(nextPrefilledMessages), /prefilled turn/);
    assert.doesNotMatch(JSON.stringify(nextPrefilledMessages), /Continue the conversation/);

    const resetResponse = await fetch(`${renge.url}/api/pi/session`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: "persisted-session" }),
    });
    assert.equal(resetResponse.status, 200);
    assert.equal((await (await request("fresh turn")).text()).includes("reply-5"), true);
    assert.equal(upstreamRequests[4].messages.filter((message) => message.role === "user").length, 1);
    assert.doesNotMatch(JSON.stringify(upstreamRequests[4].messages), /first turn/);
  } finally {
    await close(renge.server);
    await close(upstream);
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("Pi Host treats the current user turn as the prompt when a fresh session ends in an assistant prefill", async () => {
  let upstreamRequest;
  const upstream = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    upstreamRequest = JSON.parse(raw);
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    const base = {
      id: "fresh-prefill",
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: "test-model",
    };
    sendChunk(response, {
      ...base,
      choices: [{ index: 0, delta: { role: "assistant", content: "I pet her head." }, finish_reason: null }],
    });
    sendChunk(response, {
      ...base,
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    });
    response.end("data: [DONE]\n\n");
  });

  const dataDir = await mkdtemp(join(tmpdir(), "renge-pi-fresh-prefill-test-"));
  const upstreamPort = await listen(upstream);
  const renge = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir });
  try {
    const response = await fetch(`${renge.url}/api/pi/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "fresh-prefill-session",
        piLastUserPromptFallback: true,
        apiBaseUrl: `http://127.0.0.1:${upstreamPort}/v1`,
        apiKey: "test-key",
        apiType: "chat-completions",
        request: {
          model: "test-model",
          messages: [
            { role: "assistant", content: "Opening greeting" },
            { role: "user", content: "摸摸苏念的脑袋" },
            { role: "assistant", content: "<roleplay-response>" },
          ],
          stream: true,
        },
      }),
    });

    assert.equal(response.status, 200);
    assert.match(await response.text(), /I pet her head/);
    assert.match(JSON.stringify(upstreamRequest.messages), /摸摸苏念的脑袋/);
    assert.match(JSON.stringify(upstreamRequest.messages), /Opening greeting/);
    assert.doesNotMatch(JSON.stringify(upstreamRequest.messages), /<roleplay-response>/);
    assert.doesNotMatch(JSON.stringify(upstreamRequest.messages), /Continue the conversation/);
    assert.equal(upstreamRequest.messages.filter((message) => message.role === "user").length, 1);
  } finally {
    await close(renge.server);
    await close(upstream);
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("Pi Host delivers each new user turn when preset prompts follow it", async () => {
  const upstreamRequests = [];
  const upstream = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    upstreamRequests.push(JSON.parse(raw));
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    const base = {
      id: `preset-suffix-${upstreamRequests.length}`,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: "test-model",
    };
    sendChunk(response, {
      ...base,
      choices: [{
        index: 0,
        delta: { role: "assistant", content: `reply-${upstreamRequests.length}` },
        finish_reason: null,
      }],
    });
    sendChunk(response, {
      ...base,
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    });
    response.end("data: [DONE]\n\n");
  });

  const dataDir = await mkdtemp(join(tmpdir(), "renge-pi-preset-suffix-test-"));
  const upstreamPort = await listen(upstream);
  const renge = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir });
  try {
    // The renderer rebuilds the whole preset layout for every turn: modules
    // before the chat history, the history itself, then modules after it.
    const chatHistory = [];
    const sendTurn = async (userText) => {
      const messages = [
        { role: "system", content: "Roleplay rules" },
        { role: "user", content: "<story>" },
        { role: "assistant", content: "Opening greeting" },
        ...chatHistory,
        { role: "user", content: userText },
        { role: "user", content: "FORMAT-MODULE" },
        { role: "assistant", content: "Understood." },
        { role: "user", content: "STYLE-MODULE" },
      ];
      const response = await fetch(`${renge.url}/api/pi/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: "preset-suffix-session",
          apiBaseUrl: `http://127.0.0.1:${upstreamPort}/v1`,
          apiKey: "test-key",
          apiType: "chat-completions",
          piLastUserPromptFallback: true,
          piPromptMessageIndex: messages.length - 4,
          request: { model: "test-model", messages, stream: true },
        }),
      });
      assert.equal(response.status, 200);
      const reply = `reply-${upstreamRequests.length + 1}`;
      assert.equal((await response.text()).includes(reply), true);
      chatHistory.push({ role: "user", content: userText }, { role: "assistant", content: reply });
      return JSON.stringify(upstreamRequests.at(-1).messages);
    };
    const count = (text, needle) => text.split(needle).length - 1;
    const assertOrdered = (text, needles) => {
      const positions = needles.map((needle) => text.indexOf(needle));
      assert.equal(positions.every((position) => position >= 0), true, `missing one of ${needles.join(", ")}`);
      assert.deepEqual([...positions].sort((left, right) => left - right), positions, needles.join(" < "));
    };

    const firstTurn = await sendTurn("pat her head");
    assertOrdered(firstTurn, [
      "<story>", "Opening greeting", "pat her head", "FORMAT-MODULE", "Understood.", "STYLE-MODULE",
    ]);

    const secondTurn = await sendTurn("open the window");
    assertOrdered(secondTurn, [
      "<story>", "Opening greeting", "pat her head", "reply-1",
      "open the window", "FORMAT-MODULE", "Understood.", "STYLE-MODULE",
    ]);

    const thirdTurn = await sendTurn("close the door");
    assertOrdered(thirdTurn, [
      "pat her head", "reply-1", "open the window", "reply-2",
      "close the door", "FORMAT-MODULE", "Understood.", "STYLE-MODULE",
    ]);
    for (const turn of [firstTurn, secondTurn, thirdTurn]) {
      // The modules belong to every request, so they must not pile up in
      // the stored conversation either.
      assert.equal(count(turn, "FORMAT-MODULE"), 1);
      assert.equal(count(turn, "Understood."), 1);
      assert.equal(count(turn, "STYLE-MODULE"), 1);
      assert.doesNotMatch(turn, /Continue the conversation/);
    }
    assert.equal(count(thirdTurn, "pat her head"), 1);
    assert.equal(count(thirdTurn, "open the window"), 1);
    assert.equal(count(thirdTurn, "close the door"), 1);
    assert.equal(upstreamRequests.length, 3);
  } finally {
    await close(renge.server);
    await close(upstream);
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("Pi chat sanitizes malformed image data URLs before the provider adapter", async () => {
  const tinyPng = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==";
  let upstreamRequest;
  const upstream = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    upstreamRequest = JSON.parse(raw);
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    const base = {
      id: "image-sanitize",
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: "test-model",
    };
    sendChunk(response, {
      ...base,
      choices: [{ index: 0, delta: { role: "assistant", content: "image received" }, finish_reason: null }],
    });
    sendChunk(response, {
      ...base,
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    });
    response.end("data: [DONE]\n\n");
  });

  const dataDir = await mkdtemp(join(tmpdir(), "renge-pi-image-sanitize-test-"));
  const upstreamPort = await listen(upstream);
  const renge = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir });
  try {
    const response = await fetch(`${renge.url}/api/pi/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        apiBaseUrl: `http://127.0.0.1:${upstreamPort}/v1`,
        apiKey: "test-key",
        apiType: "chat-completions",
        allowImageInputs: true,
        request: {
          model: "test-model",
          messages: [{
            role: "user",
            content: [
              { type: "text", text: "describe" },
              { type: "image_url", image_url: { url: "data:undefined;base64" } },
              { type: "image_url", image_url: { url: `data:undefined;base64,${tinyPng}` } },
            ],
          }],
          stream: true,
        },
      }),
    });
    assert.equal(response.status, 200);
    assert.match(await response.text(), /image received/);
    const userMessage = upstreamRequest.messages.find((message) => message.role === "user");
    assert.deepEqual(userMessage.content, [
      { type: "text", text: "describe" },
      { type: "image_url", image_url: { url: `data:image/png;base64,${tinyPng}` } },
    ]);
  } finally {
    await close(renge.server);
    await close(upstream);
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("Pi Host preserves an upstream length stop reason", async () => {
  const upstream = createServer(async (_request, response) => {
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    const base = {
      id: "length-stop",
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: "test-model",
    };
    sendChunk(response, {
      ...base,
      choices: [{ index: 0, delta: { role: "assistant", content: "partial" }, finish_reason: null }],
    });
    sendChunk(response, {
      ...base,
      choices: [{ index: 0, delta: {}, finish_reason: "length" }],
    });
    response.end("data: [DONE]\n\n");
  });

  const dataDir = await mkdtemp(join(tmpdir(), "renge-pi-length-test-"));
  const upstreamPort = await listen(upstream);
  const renge = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir });
  try {
    const response = await fetch(`${renge.url}/api/pi/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        apiBaseUrl: `http://127.0.0.1:${upstreamPort}/v1`,
        apiKey: "test-key",
        apiType: "chat-completions",
        piCompaction: { enabled: false },
        request: {
          model: "test-model",
          messages: [{ role: "user", content: "Write a long answer" }],
          stream: true,
        },
      }),
    });
    assert.equal(response.status, 200);
    const streamText = await response.text();
    assert.match(streamText, /"finish_reason":"length"/);
    assert.doesNotMatch(streamText, /"finish_reason":"stop"/);
  } finally {
    await close(renge.server);
    await close(upstream);
    await rm(dataDir, { recursive: true, force: true });
  }
});

test("Pi Host preserves manual compaction after freezing and restoring an idle session", async () => {
  const upstreamRequests = [];
  const upstream = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    upstreamRequests.push(JSON.parse(raw));
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    const base = {
      id: `compact-${upstreamRequests.length}`,
      object: "chat.completion.chunk",
      created: Math.floor(Date.now() / 1000),
      model: "test-model",
    };
    sendChunk(response, {
      ...base,
      choices: [{ index: 0, delta: { role: "assistant", content: "ready" }, finish_reason: null }],
    });
    sendChunk(response, {
      ...base,
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    });
    response.end("data: [DONE]\n\n");
  });

  const dataDir = await mkdtemp(join(tmpdir(), "renge-pi-compact-test-"));
  const shutdownMarker = join(dataDir, "shutdowns.txt");
  const extensionDir = join(dataDir, ".pi", "agent", "extensions");
  await mkdir(extensionDir, { recursive: true });
  await writeFile(join(extensionDir, "lifecycle.ts"), `import { appendFileSync } from "node:fs";
    export default function(pi) { pi.on("session_shutdown", () => appendFileSync(${JSON.stringify(shutdownMarker)}, "closed\\n")); }`);
  const upstreamPort = await listen(upstream);
  const renge = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir });
  try {
    const activity = (frozen) => fetch(`${renge.url}/api/pi/session-activity`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: "manual-compact-session", frozen }),
    });
    assert.equal((await activity(true)).status, 200, "background completion should be released rather than cached");
    const chatResponse = await fetch(`${renge.url}/api/pi/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "manual-compact-session",
        apiBaseUrl: `http://127.0.0.1:${upstreamPort}/v1`,
        apiKey: "test-key",
        apiType: "chat-completions",
        contextWindow: 2_048,
        piCompaction: { enabled: false, reserveTokens: 256, keepRecentTokens: 512 },
        request: {
          model: "test-model",
          messages: [
            ...Array.from({ length: 8 }, (_, index) => [
              { role: "user", content: `old user ${index} ${"hello ".repeat(300)}` },
              { role: "assistant", content: `old assistant ${index} ${"reply ".repeat(300)}` },
            ]).flat(),
            { role: "user", content: "final question" },
          ],
          stream: true,
        },
      }),
    });
    assert.equal(chatResponse.status, 200);
    await chatResponse.text();

    assert.equal((await (await activity(true)).json()).released, 0, "a run that finishes while frozen is already cold");
    assert.equal((await readFile(shutdownMarker, "utf8")).match(/closed/g).length, 1, "extensions receive their shutdown lifecycle before disposal");
    assert.equal((await activity(false)).status, 200);

    const toggleResponse = await fetch(`${renge.url}/api/pi/set-auto-compaction`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: "manual-compact-session", enabled: false }),
    });
    assert.equal(toggleResponse.status, 200);
    assert.deepEqual(await toggleResponse.json(), { ok: true, enabled: false });

    assert.equal((await (await activity(true)).json()).released, 1, "the thawed AgentSession is released on the next switch");
    assert.equal((await readFile(shutdownMarker, "utf8")).match(/closed/g).length, 2);
    await activity(false);

    const compactResponse = await fetch(`${renge.url}/api/pi/compact`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "manual-compact-session",
        contextWindow: 2_048,
        piCompaction: { enabled: true, reserveTokens: 256, keepRecentTokens: 512 },
      }),
    });
    const compactPayload = await compactResponse.json();
    assert.equal(compactResponse.status, 200);
    assert.equal(compactPayload.ok, true);
    assert.equal(typeof compactPayload.contextUsage?.contextWindow, "number");
    assert.equal(upstreamRequests.length >= 2, true);
    const nextReply = await fetch(`${renge.url}/api/pi/chat`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: "manual-compact-session", apiBaseUrl: `http://127.0.0.1:${upstreamPort}/v1`,
        apiKey: "test-key", apiType: "chat-completions", piCompaction: { enabled: false },
        request: { model: "test-model", stream: true, messages: [{ role: "user", content: "continue after thaw" }] } }),
    });
    assert.equal(nextReply.status, 200);
    await nextReply.text();
    assert.equal((await readFile(shutdownMarker, "utf8")).match(/closed/g).length, 3, "each replacement also closes extensions to prevent turn-by-turn leaks");
  } finally {
    await close(renge.server);
    await close(upstream);
    await rm(dataDir, { recursive: true, force: true });
  }
});

function toolDefinition(name) {
  return {
    type: "function",
    function: {
      name,
      description: "Read the current browser page",
      parameters: {
        type: "object",
        properties: { mode: { type: "string" } },
      },
    },
  };
}
