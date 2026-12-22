import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REQUIRED_MODEL_FILES = [
  "infer.py",
  "config.json",
  "inference_config.json",
  "model.safetensors",
  "head.safetensors",
  "tokenizer.json",
];

const DEFAULT_SCRIPT_PATH = fileURLToPath(new URL("./serve_jev.py", import.meta.url));
const DEFAULT_REPO_ID = "beileng/jev-novel-3-0.8b-fp8";

export function isModelDownloaded(modelDir) {
  if (!modelDir) return false;
  return REQUIRED_MODEL_FILES.every((name) => existsSync(join(modelDir, name)));
}

function createAbortError() {
  const err = new Error("Aborted");
  err.name = "AbortError";
  return err;
}

function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function killProcessTree(child) {
  if (!child || child.exitCode !== null || child.killed) return Promise.resolve();
  return new Promise((resolve) => {
    const pid = child.pid;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    child.once("exit", finish);
    try {
      child.kill();
    } catch {
      finish();
      return;
    }
    const timer = setTimeout(() => {
      if (process.platform === "win32" && pid) {
        try {
          spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
            stdio: "ignore",
            windowsHide: true,
          });
        } catch {
          // ignore
        }
      } else {
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
      }
      finish();
    }, 2500);
    timer.unref?.();
  });
}

export function createJevManager(options = {}) {
  const dataDir = options.dataDir || "";
  const scriptPath = options.scriptPath || DEFAULT_SCRIPT_PATH;
  const modelDir = options.modelDir
    || process.env.RENGE_JEV_MODEL_DIR
    || (dataDir ? join(dataDir, "models", "jev-novel-3-0.8b-fp8") : "");
  const device = options.device || process.env.RENGE_JEV_DEVICE || "cuda:0";
  const repoId = options.repoId || DEFAULT_REPO_ID;
  const explicitPythonPath = options.pythonPath || process.env.RENGE_JEV_PYTHON || "";

  let cachedPython = explicitPythonPath || "";
  let child = null;
  let port = null;
  let status = "stopped"; // stopped | downloading | loading | ready | error
  let lastError = "";
  let startedAt = 0;
  let stderrTail = "";
  let startPromise = null;
  let stdoutBuffer = "";
  const MAX_SCORE_CACHE = 4096;
  const scoreCache = new Map();

  function setCachedScore(key, value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return;
    if (scoreCache.has(key)) scoreCache.delete(key);
    scoreCache.set(key, value);
    if (scoreCache.size > MAX_SCORE_CACHE) {
      const oldestKey = scoreCache.keys().next().value;
      if (oldestKey !== undefined) scoreCache.delete(oldestKey);
    }
  }

  function appendStderr(chunk) {
    stderrTail = (stderrTail + chunk).slice(-2000);
  }

  function resolvePythonExecutable() {
    if (cachedPython) return cachedPython;
    const candidates = process.platform === "win32"
      ? ["python", "python3", "py"]
      : ["python3", "python"];
    for (const cmd of candidates) {
      try {
        const probe = spawnSync(cmd, ["-c", "import torch, transformers, safetensors"], {
          timeout: 15_000,
          stdio: "ignore",
          windowsHide: true,
        });
        if (probe.status === 0) {
          cachedPython = cmd;
          return cmd;
        }
      } catch {
        // try next
      }
    }
    return "";
  }

  async function fetchHealth(timeoutMs = 1500) {
    if (!port) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    timer.unref?.();
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`, {
        signal: controller.signal,
      });
      if (!response.ok) return null;
      return await response.json();
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function getStatus() {
    if (child && child.exitCode === null && port) {
      const health = await fetchHealth(1500);
      if (health && typeof health.status === "string") {
        status = health.status;
        if (health.error) lastError = String(health.error);
        else if (health.status === "ready") lastError = "";
      }
    }
    return {
      ok: status === "ready" && Boolean(port),
      status,
      downloaded: isModelDownloaded(modelDir),
      modelDir,
      device,
      port,
      pythonPath: cachedPython || "",
      error: lastError,
      uptimeMs: startedAt && child && child.exitCode === null ? Math.max(0, Date.now() - startedAt) : 0,
    };
  }

  async function waitUntilReady(timeoutMs, signal) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (signal?.aborted) throw createAbortError();
      if (!child || child.exitCode !== null) {
        if (status !== "error") {
          status = "error";
          lastError = lastError || stderrTail.trim() || "jevnovel 进程已退出";
        }
        throw new Error(lastError || "jevnovel 进程已退出");
      }
      const health = await fetchHealth(2000);
      if (health) {
        if (health.status === "ready") {
          status = "ready";
          lastError = "";
          return;
        }
        if (health.status === "error") {
          status = "error";
          lastError = String(health.error || "jevnovel 加载失败");
          throw new Error(lastError);
        }
        if (health.status === "downloading" || health.status === "loading") {
          status = health.status;
        }
      }
      await delay(500, signal);
    }
    throw new Error("jevnovel 启动超时");
  }

  async function spawnService() {
    if (child && child.exitCode === null && port) {
      return;
    }
    if (!modelDir) {
      status = "error";
      lastError = "未配置 jevnovel 模型目录";
      throw new Error(lastError);
    }
    const pythonCmd = resolvePythonExecutable();
    if (!pythonCmd) {
      status = "error";
      lastError = "未找到包含 torch/transformers/safetensors 的 Python 环境";
      throw new Error(lastError);
    }

    lastError = "";
    stderrTail = "";
    stdoutBuffer = "";
    port = null;
    startedAt = Date.now();
    status = isModelDownloaded(modelDir) ? "loading" : "downloading";

    const args = [
      scriptPath,
      "--model-dir", modelDir,
      "--host", "127.0.0.1",
      "--port", "0",
      "--device", device,
      "--repo-id", repoId,
    ];
    if (options.noAutoDownload) {
      args.push("--no-auto-download");
    }

    const proc = spawn(pythonCmd, args, {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONIOENCODING: "utf-8",
        PYTHONUNBUFFERED: "1",
      },
    });
    child = proc;

    const listeningPromise = new Promise((resolveListening, rejectListening) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        rejectListening(new Error(stderrTail.trim() || "jevnovel 启动监听超时"));
      }, 20_000);
      timer.unref?.();

      const onData = (buf) => {
        stdoutBuffer += buf.toString("utf8");
        let newlineIdx;
        while ((newlineIdx = stdoutBuffer.indexOf("\n")) >= 0) {
          const line = stdoutBuffer.slice(0, newlineIdx).trim();
          stdoutBuffer = stdoutBuffer.slice(newlineIdx + 1);
          if (!line) continue;
          try {
            const parsed = JSON.parse(line);
            if (parsed?.event === "listening" && Number.isInteger(parsed.port) && parsed.port > 0) {
              port = parsed.port;
              if (!settled) {
                settled = true;
                clearTimeout(timer);
                resolveListening(parsed.port);
              }
            }
          } catch {
            // non-JSON log line
          }
        }
      };

      proc.stdout.on("data", onData);
      proc.stderr.on("data", (buf) => appendStderr(buf.toString("utf8")));
      proc.once("error", (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          rejectListening(err);
        }
        status = "error";
        lastError = err.message;
        port = null;
      });
      proc.once("exit", (code) => {
        const isCurrent = child === proc;
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          rejectListening(new Error(stderrTail.trim() || `jevnovel 退出（code=${code}）`));
        }
        if (isCurrent) {
          child = null;
          port = null;
          if (status !== "stopped" && status !== "error") {
            if (code !== 0 && code !== null) {
              status = "error";
              lastError = stderrTail.trim() || `jevnovel 意外退出（code=${code}）`;
            } else {
              status = "stopped";
            }
          }
        }
      });
    });

    try {
      await listeningPromise;
    } catch (err) {
      status = "error";
      lastError = err instanceof Error ? err.message : String(err);
      await killProcessTree(proc);
      if (child === proc) {
        child = null;
        port = null;
      }
      throw err;
    }
  }

  async function start({ waitReady = false, timeoutMs = 600_000, signal } = {}) {
    if (!startPromise) {
      startPromise = spawnService().finally(() => {
        startPromise = null;
      });
    }
    await startPromise;
    if (waitReady) {
      await waitUntilReady(timeoutMs, signal);
    }
    return getStatus();
  }

  async function scoreUnitsDetailed(units, { batchSize = 120, timeoutMs = 180_000, signal } = {}) {
    if (!Array.isArray(units) || units.length === 0) {
      return { scores: [], reusedCount: 0, computedCount: 0, reusedFlags: [] };
    }
    const normalized = units.map((unit) => String(unit ?? ""));
    const scores = new Array(normalized.length).fill(null);
    const reusedFlags = new Array(normalized.length).fill(false);
    const toCompute = [];
    const pendingIndicesByText = new Map();
    let reusedCount = 0;

    for (let i = 0; i < normalized.length; i += 1) {
      const text = normalized[i];
      if (scoreCache.has(text)) {
        const cached = scoreCache.get(text);
        scoreCache.delete(text);
        scoreCache.set(text, cached);
        scores[i] = cached;
        reusedFlags[i] = true;
        reusedCount += 1;
        continue;
      }
      if (pendingIndicesByText.has(text)) {
        pendingIndicesByText.get(text).push(i);
        reusedFlags[i] = true;
        reusedCount += 1;
        continue;
      }
      pendingIndicesByText.set(text, [i]);
      toCompute.push(text);
    }

    let computedCount = 0;
    if (toCompute.length > 0) {
      await start({ waitReady: true, timeoutMs: 600_000, signal });
      const safeBatch = Math.max(1, batchSize);
      for (let i = 0; i < toCompute.length; i += safeBatch) {
        if (signal?.aborted) throw createAbortError();
        const slice = toCompute.slice(i, i + safeBatch);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        timer.unref?.();
        const onOuterAbort = () => controller.abort();
        signal?.addEventListener("abort", onOuterAbort, { once: true });
        try {
          const response = await fetch(`http://127.0.0.1:${port}/v1/score_units`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ units: slice }),
            signal: controller.signal,
          });
          if (!response.ok) {
            const text = await response.text().catch(() => "");
            throw new Error(`jevnovel HTTP ${response.status}: ${text.slice(0, 200)}`);
          }
          const payload = await response.json();
          const items = Array.isArray(payload?.items)
            ? payload.items
            : Array.isArray(payload?.sentences)
              ? payload.sentences
              : [];
          for (let j = 0; j < slice.length; j += 1) {
            const item = items[j];
            const val = item?.bad;
            const valid = typeof val === "number" && Number.isFinite(val) ? val : null;
            const unitText = slice[j];
            if (valid !== null) {
              setCachedScore(unitText, valid);
              computedCount += 1;
            }
            const indices = pendingIndicesByText.get(unitText) || [];
            for (const idx of indices) {
              scores[idx] = valid;
            }
          }
        } finally {
          clearTimeout(timer);
          signal?.removeEventListener("abort", onOuterAbort);
        }
      }
    }

    return { scores, reusedCount, computedCount, reusedFlags };
  }

  async function scoreUnits(units, opts = {}) {
    const detailed = await scoreUnitsDetailed(units, opts);
    return detailed.scores;
  }

  async function stop() {
    const proc = child;
    status = "stopped";
    lastError = "";
    port = null;
    startedAt = 0;
    child = null;
    scoreCache.clear();
    if (proc) {
      await killProcessTree(proc);
    }
    return getStatus();
  }

  async function dispose() {
    await stop();
  }

  return {
    getStatus,
    start,
    stop,
    dispose,
    scoreUnits,
    scoreUnitsDetailed,
    modelDir,
    device,
  };
}
