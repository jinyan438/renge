import { buildResponsesApiRequest } from "../src/responsesApiUtils.mjs";
import { getRewriteSamplingPreset, resolveRewriteInstruction } from "./instructions.mjs";
import { planReply } from "./protection.mjs";
import { buildMarked, splitBodyChunks, splitUnits } from "./splitter.mjs";

const THINK_START = "<think>";
const THINK_END = "</think>";

export function getCompatibleEndpoint(apiBaseUrl, endpoint) {
  const base = String(apiBaseUrl || "").trim().replace(/\/+$/, "");
  if (!base) return "";
  if (endpoint === "responses" && /\/responses$/i.test(base)) return base;
  if (endpoint === "chat/completions" && /\/chat\/completions$/i.test(base)) return base;
  if (/\/v1$/i.test(base)) return `${base}/${endpoint}`;
  return `${base}/v1/${endpoint}`;
}

export function shouldIncludeExtendedSampling(apiBaseUrl, modelId) {
  if (/rewrite/i.test(String(modelId || ""))) return true;
  try {
    const host = new URL(String(apiBaseUrl || "")).hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]" ||
      host.startsWith("192.168.") ||
      host.startsWith("10.")
    ) {
      return true;
    }
    const match172 = host.match(/^172\.(\d+)\./);
    if (match172) {
      const octet = Number(match172[1]);
      if (octet >= 16 && octet <= 31) return true;
    }
  } catch {
    // invalid URL -> treat as remote
  }
  return false;
}

async function readSseEvents(body, onData, signal) {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  try {
    while (true) {
      if (signal?.aborted) {
        const err = new Error("Aborted");
        err.name = "AbortError";
        throw err;
      }
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const rawLine of lines) {
        if (!rawLine.startsWith("data:")) continue;
        const data = rawLine.slice(5).trim();
        if (!data) continue;
        if (data === "[DONE]") return;
        await onData(data);
      }
    }
    const trailing = buffer.trim();
    if (trailing.startsWith("data:")) {
      const data = trailing.slice(5).trim();
      if (data && data !== "[DONE]") {
        await onData(data);
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }
}

export async function streamRewriteCall({
  prompt,
  apiBaseUrl,
  apiKey = "",
  apiType = "chat-completions",
  modelId,
  preset = "medium",
  maxTokens = 10240,
  signal,
  onReasoning,
  onContent,
  fetchImpl = fetch,
}) {
  const emitReasoning = typeof onReasoning === "function" ? onReasoning : () => {};
  const emitContent = typeof onContent === "function" ? onContent : () => {};
  const sampling = getRewriteSamplingPreset(preset);
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  if (apiType === "responses") {
    const url = getCompatibleEndpoint(apiBaseUrl, "responses");
    const reqBody = buildResponsesApiRequest({
      model: modelId,
      messages: [{ role: "user", content: prompt }],
      stream: true,
      temperature: sampling.temperature,
      top_p: sampling.top_p,
      max_tokens: maxTokens,
    });
    const response = await fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(reqBody),
      signal,
    });
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new Error(`改文模型返回 ${response.status}：${text.slice(0, 400)}`);
    }
    const bodyParts = [];
    await readSseEvents(response.body, async (data) => {
      let obj;
      try {
        obj = JSON.parse(data);
      } catch {
        return;
      }
      if (obj?.error) {
        throw new Error(`改文模型报错：${String(obj.error?.message || obj.error).slice(0, 300)}`);
      }
      if (obj?.type === "response.failed") {
        throw new Error(`改文模型失败：${String(obj.response?.error?.message || "unknown").slice(0, 300)}`);
      }
      if (
        (obj?.type === "response.reasoning_summary_text.delta" || obj?.type === "response.reasoning_text.delta") &&
        typeof obj.delta === "string" &&
        obj.delta
      ) {
        await emitReasoning(obj.delta);
      } else if (obj?.type === "response.output_text.delta" && typeof obj.delta === "string" && obj.delta) {
        bodyParts.push(obj.delta);
        await emitContent(obj.delta);
      }
    }, signal);
    return bodyParts.join("").trim();
  }

  const url = getCompatibleEndpoint(apiBaseUrl, "chat/completions");
  const baseBody = {
    model: modelId,
    messages: [{ role: "user", content: prompt }],
    stream: true,
    temperature: sampling.temperature,
    top_p: sampling.top_p,
    max_tokens: maxTokens,
  };
  const includeExtra = shouldIncludeExtendedSampling(apiBaseUrl, modelId);
  const fullBody = includeExtra
    ? {
        ...baseBody,
        min_p: sampling.min_p,
        top_k: sampling.top_k,
        repetition_penalty: sampling.repetition_penalty,
      }
    : baseBody;

  let response = await fetchImpl(url, {
    method: "POST",
    headers,
    body: JSON.stringify(fullBody),
    signal,
  });

  if (includeExtra && (response.status === 400 || response.status === 422)) {
    response = await fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(baseBody),
      signal,
    });
  }

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`改文模型返回 ${response.status}：${text.slice(0, 400)}`);
  }

  const bodyParts = [];
  let pending = "";
  let splitDone = false;
  let hadReasoning = false;
  let reasoningStarted = false;
  const reasoningEmitted = [];

  await readSseEvents(response.body, async (data) => {
    let obj;
    try {
      obj = JSON.parse(data);
    } catch {
      return;
    }
    if (obj?.error) {
      throw new Error(`改文模型报错：${String(obj.error?.message || obj.error).slice(0, 300)}`);
    }
    const choices = Array.isArray(obj?.choices) ? obj.choices : [];
    for (const choice of choices) {
      const delta = choice?.delta || {};
      const reasoning = delta.reasoning_content || delta.reasoning;
      if (typeof reasoning === "string" && reasoning) {
        hadReasoning = true;
        await emitReasoning(reasoning);
      }
      const content = delta.content;
      if (typeof content !== "string" || !content) continue;
      if (hadReasoning || splitDone) {
        bodyParts.push(content);
        await emitContent(content);
        continue;
      }
      pending += content;
      const idx = pending.indexOf(THINK_END);
      if (idx >= 0) {
        let cot = pending.slice(0, idx);
        if (cot.includes(THINK_START)) {
          cot = cot.slice(cot.lastIndexOf(THINK_START) + THINK_START.length);
        }
        cot = cot.replace(/^\n+|\n+$/g, "");
        let body = pending.slice(idx + THINK_END.length);
        splitDone = true;
        pending = "";
        if (cot) {
          reasoningEmitted.push(cot);
          await emitReasoning(cot);
        }
        body = body.replace(/^\n+/, "");
        if (body) {
          bodyParts.push(body);
          await emitContent(body);
        }
        continue;
      }
      if (!reasoningStarted) {
        if (pending.length <= THINK_START.length && THINK_START.startsWith(pending)) {
          continue;
        }
        if (pending.startsWith(THINK_START)) {
          pending = pending.slice(THINK_START.length);
        }
        reasoningStarted = true;
      }
      const emitLen = pending.length - (THINK_END.length - 1);
      if (emitLen > 0) {
        const piece = pending.slice(0, emitLen);
        pending = pending.slice(emitLen);
        reasoningEmitted.push(piece);
        await emitReasoning(piece);
      }
    }
  }, signal);

  if (!splitDone && (pending.trim() || reasoningEmitted.length > 0)) {
    const full = reasoningEmitted.join("") + pending;
    bodyParts.push(full);
    if (pending) {
      await emitContent(pending);
    }
  }

  const finalBody = bodyParts.join("").trim();
  if (hadReasoning && !splitDone && !finalBody) {
    throw new Error("改文模型只返回了思维链，没有正文（max_tokens 可能给小了）");
  }
  return finalBody;
}

export async function runFullTextRewrite({
  text,
  provider,
  modelId,
  preset = "medium",
  customInstruction = "",
  useJev = true,
  protectionEnabled = true,
  maxSourceChars = 3000,
  jevManager,
  signal,
  onEvent,
  fetchImpl = fetch,
}) {
  const emit = typeof onEvent === "function" ? onEvent : () => {};
  const source = String(text ?? "");
  const plan = protectionEnabled
    ? planReply(source)
    : {
        parts: [{ kind: "prose", text: source }],
        skipped: !source.trim(),
        reason: source.trim() ? "" : "空回复",
        proseChars: source.trim().length,
        totalChars: source.length,
        hasProtectedStructure: false,
      };

  if (plan.skipped) {
    throw new Error(`该消息没有可改写的正文（${plan.reason}）`);
  }

  const startedAt = Date.now();
  const reasoningParts = [];
  const outParts = [];
  let rewrittenChunks = 0;
  let totalUnits = 0;
  let scoredUnits = 0;
  let jevFallback = false;
  const allScores = [];

  for (const part of plan.parts) {
    if (part.kind === "keep") {
      outParts.push(part.text);
      continue;
    }
    const leadLen = part.text.length - part.text.trimStart().length;
    const trailLen = part.text.length - part.text.trimEnd().length;
    const lead = part.text.slice(0, leadLen);
    const trail = trailLen > 0 ? part.text.slice(part.text.length - trailLen) : "";
    const core = part.text.trim();
    if (!core) {
      outParts.push(part.text);
      continue;
    }
    // Keep very short prose fragments between protected structure untouched (matches upstream min_rewrite_chars=60)
    if (plan.hasProtectedStructure && core.length < 60) {
      outParts.push(part.text);
      continue;
    }

    const chunks = splitBodyChunks(core, maxSourceChars);
    const chunkResults = [];

    for (const chunk of chunks) {
      let marked = chunk;
      if (useJev && jevManager) {
        await emit({ type: "stage", stage: "jev:start" });
        const units = splitUnits(chunk);
        const unitTexts = units.map((u) => u.text);
        let scores = [];
        let fallback = false;
        if (unitTexts.length > 0) {
          try {
            scores = await jevManager.scoreUnits(unitTexts, { signal });
          } catch (err) {
            if (err?.name === "AbortError" || signal?.aborted) throw err;
            fallback = true;
            jevFallback = true;
            scores = unitTexts.map(() => null);
            await emit({
              type: "warning",
              message: `JEV 打分不可用（${err instanceof Error ? err.message : String(err)}），已降级为【NA】`,
            });
          }
          totalUnits += unitTexts.length;
          for (const score of scores) {
            if (typeof score === "number" && Number.isFinite(score)) {
              scoredUnits += 1;
              allScores.push(score);
            }
          }
          marked = buildMarked(chunk, scores);
        } else {
          marked = `${chunk}【NA】`;
        }
        const validChunkScores = scores.filter((s) => typeof s === "number" && Number.isFinite(s));
        const meanScore = validChunkScores.length > 0
          ? Number((validChunkScores.reduce((a, b) => a + b, 0) / validChunkScores.length).toFixed(4))
          : null;
        await emit({
          type: "stage",
          stage: "jev:done",
          totalUnits: unitTexts.length,
          scoredUnits: validChunkScores.length,
          meanScore,
          fallback,
        });
      }

      const instruction = resolveRewriteInstruction(modelId, customInstruction);
      const prompt = instruction + marked;

      await emit({ type: "stage", stage: "rewrite:start" });
      const rewritten = await streamRewriteCall({
        prompt,
        apiBaseUrl: provider?.apiBaseUrl || "",
        apiKey: provider?.apiKey || "",
        apiType: provider?.apiType || "chat-completions",
        modelId,
        preset,
        signal,
        fetchImpl,
        onReasoning: async (delta) => {
          reasoningParts.push(delta);
          await emit({ type: "reasoning", delta });
        },
      });
      await emit({ type: "stage", stage: "rewrite:done" });

      if (!rewritten) {
        throw new Error("改文模型没有返回正文");
      }
      chunkResults.push(rewritten);
      rewrittenChunks += 1;
    }

    outParts.push(lead + chunkResults.join("\n\n") + trail);
  }

  const content = outParts.join("");
  const reasoning = reasoningParts.join("");
  const meanScore = allScores.length > 0
    ? Number((allScores.reduce((a, b) => a + b, 0) / allScores.length).toFixed(4))
    : null;
  const stats = {
    charsIn: source.length,
    charsOut: content.length,
    rewrittenChunks,
    totalUnits,
    scoredUnits,
    meanScore,
    jevFallback,
    seconds: Number(((Date.now() - startedAt) / 1000).toFixed(2)),
  };

  await emit({ type: "content", delta: content });
  await emit({ type: "done", content, reasoning, stats });
  return { content, reasoning, stats };
}
