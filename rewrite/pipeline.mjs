import { buildResponsesApiRequest } from "../src/responsesApiUtils.mjs";
import {
  classifyScoreTier,
  getRewriteSamplingPreset,
  resolvePartialRewriteInstruction,
  resolveRewriteInstruction,
} from "./instructions.mjs";
import { planReply } from "./protection.mjs";
import { buildMarked, splitBodyChunks, splitUnits, splitUnitsWithSpans } from "./splitter.mjs";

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
  onReasoningReset,
  onContent,
  stopReasoningBeforeTag = "",
  fetchImpl = fetch,
}) {
  const emitReasoning = typeof onReasoning === "function" ? onReasoning : () => {};
  const emitReasoningReset = typeof onReasoningReset === "function" ? onReasoningReset : () => {};
  const emitContent = typeof onContent === "function" ? onContent : () => {};
  const escapedStopTag = stopReasoningBeforeTag
    ? String(stopReasoningBeforeTag).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    : "";
  const stopTagLineRegex = escapedStopTag
    ? new RegExp(`(?:^|\\n)[ \\t]*${escapedStopTag}(?=[\\s>/]|$)`, "i")
    : null;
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
  let sawExplicitThinkStart = false;
  const reasoningEmitted = [];
  const holdbackLen = Math.max(
    THINK_END.length,
    stopReasoningBeforeTag ? stopReasoningBeforeTag.length + 3 : 0,
  ) - 1;

  const trySplitBeforeStopTag = async () => {
    if (!stopTagLineRegex || sawExplicitThinkStart) return false;
    const match = stopTagLineRegex.exec(pending);
    if (!match) return false;
    const matchStart = match.index;
    const tagPos = matchStart + match[0].indexOf("<");
    const cot = pending.slice(0, matchStart).replace(/^\n+|\n+$/g, "");
    const body = pending.slice(tagPos);
    splitDone = true;
    pending = "";
    if (cot) {
      reasoningEmitted.push(cot);
      await emitReasoning(cot);
    }
    if (body) {
      bodyParts.push(body);
      await emitContent(body);
    }
    return true;
  };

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
          sawExplicitThinkStart = true;
          pending = pending.slice(THINK_START.length);
        }
        reasoningStarted = true;
      }
      if (await trySplitBeforeStopTag()) {
        continue;
      }
      const emitLen = pending.length - holdbackLen;
      if (emitLen > 0) {
        const piece = pending.slice(0, emitLen);
        pending = pending.slice(emitLen);
        reasoningEmitted.push(piece);
        await emitReasoning(piece);
      }
    }
  }, signal);

  if (!hadReasoning && !splitDone) {
    await trySplitBeforeStopTag();
  }

  if (!hadReasoning && !splitDone && (pending.trim() || reasoningEmitted.length > 0)) {
    const full = reasoningEmitted.join("") + pending;
    bodyParts.push(full);
    if (reasoningEmitted.length > 0) {
      await emitReasoningReset();
    }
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
      const chunkReasoningStart = reasoningParts.length;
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
        onReasoningReset: async () => {
          reasoningParts.length = chunkReasoningStart;
          await emit({ type: "reasoning_replace", text: reasoningParts.join("") });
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

const VALID_REWRITE_TIERS = new Set(["clean", "normal", "cliche"]);
const SCORE_MARKER_RE = /【(?:\d+(?:\.\d+)?|NA)】/g;

export function extractProseUnitsWithSpans(text, { protectionEnabled = true } = {}) {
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
    return { plan, units: [] };
  }

  const units = [];
  let partOffset = 0;
  for (let partIndex = 0; partIndex < plan.parts.length; partIndex += 1) {
    const part = plan.parts[partIndex];
    const currentOffset = partOffset;
    partOffset += part.text.length;
    if (part.kind !== "prose") continue;
    const leadLen = part.text.length - part.text.trimStart().length;
    const core = part.text.trim();
    if (!core) continue;
    if (plan.hasProtectedStructure && core.length < 60) continue;

    const coreOffset = currentOffset + leadLen;
    const partUnits = splitUnitsWithSpans(core, coreOffset);
    for (const unit of partUnits) {
      units.push({
        index: units.length,
        partIndex,
        para: unit.para,
        start: unit.start,
        end: unit.end,
        text: unit.text,
        rawText: source.slice(unit.start, unit.end),
      });
    }
  }

  return { plan, units };
}

function summarizeScoredUnits(scoredUnits, { reused = 0, computed = 0, elapsedMs = 0 }) {
  let clean = 0;
  let normal = 0;
  let cliche = 0;
  let na = 0;
  const validScores = [];

  for (const unit of scoredUnits) {
    if (unit.tier === "clean") clean += 1;
    else if (unit.tier === "normal") normal += 1;
    else if (unit.tier === "cliche") cliche += 1;
    else na += 1;
    if (typeof unit.score === "number" && Number.isFinite(unit.score)) {
      validScores.push(unit.score);
    }
  }

  const meanScore = validScores.length > 0
    ? Number((validScores.reduce((a, b) => a + b, 0) / validScores.length).toFixed(4))
    : null;

  return {
    total: scoredUnits.length,
    clean,
    normal,
    cliche,
    na,
    reused,
    computed,
    meanScore,
    elapsedMs,
  };
}

export async function scoreReplyText({
  text,
  protectionEnabled = true,
  jevManager,
  signal,
}) {
  const source = String(text ?? "");
  const { plan, units } = extractProseUnitsWithSpans(source, { protectionEnabled });
  if (plan.skipped) {
    throw new Error(`该消息没有可打分的正文（${plan.reason}）`);
  }
  if (units.length === 0) {
    throw new Error("该消息没有可打分的句子");
  }
  if (!jevManager) {
    throw new Error("jevnovel 打分服务不可用");
  }

  const startedAt = Date.now();
  const unitTexts = units.map((u) => u.text);
  let scores;
  let reusedCount = 0;
  let computedCount = 0;
  let reusedFlags;

  if (typeof jevManager.scoreUnitsDetailed === "function") {
    const detailed = await jevManager.scoreUnitsDetailed(unitTexts, { signal });
    scores = Array.isArray(detailed?.scores) ? detailed.scores : [];
    reusedCount = Number.isFinite(detailed?.reusedCount) ? detailed.reusedCount : 0;
    computedCount = Number.isFinite(detailed?.computedCount) ? detailed.computedCount : 0;
    reusedFlags = Array.isArray(detailed?.reusedFlags)
      ? detailed.reusedFlags
      : unitTexts.map(() => false);
  } else {
    scores = await jevManager.scoreUnits(unitTexts, { signal });
    reusedFlags = unitTexts.map(() => false);
    computedCount = scores.filter((s) => typeof s === "number" && Number.isFinite(s)).length;
  }

  const scoredUnits = units.map((unit, i) => {
    const rawScore = scores[i];
    const score = typeof rawScore === "number" && Number.isFinite(rawScore)
      ? Number(rawScore.toFixed(4))
      : null;
    return {
      ...unit,
      score,
      tier: classifyScoreTier(score),
      reused: Boolean(reusedFlags[i]),
    };
  });

  const elapsedMs = Math.max(0, Date.now() - startedAt);
  const summary = summarizeScoredUnits(scoredUnits, {
    reused: reusedCount,
    computed: computedCount,
    elapsedMs,
  });

  return { units: scoredUnits, summary };
}

function sanitizePartialReplacement(value) {
  return String(value ?? "").replace(SCORE_MARKER_RE, "").trim();
}

export function parsePartialRewriteOutput(output, targetIds) {
  const validIds = new Set(targetIds);
  const result = new Map();
  let text = String(output ?? "").trim();
  const thinkEndIdx = text.lastIndexOf(THINK_END);
  if (thinkEndIdx >= 0) {
    text = text.slice(thinkEndIdx + THINK_END.length).trim();
  }
  if (!text || validIds.size === 0) return result;

  const extractByRegex = (regex) => {
    const re = new RegExp(regex.source, regex.flags);
    let match;
    while ((match = re.exec(text)) !== null) {
      const id = Number(match[1]);
      if (!validIds.has(id)) continue;
      const cleaned = sanitizePartialReplacement(match[2]);
      if (cleaned) result.set(id, cleaned);
    }
  };

  extractByRegex(/<rewrite\b[^>]*\bid\s*=\s*["']?(\d+)["']?[^>]*>([\s\S]*?)<\/rewrite\s*>/gi);
  if (result.size === 0) {
    extractByRegex(/<target\b[^>]*\bid\s*=\s*["']?(\d+)["']?[^>]*>([\s\S]*?)<\/target\s*>/gi);
  }
  if (
    result.size === 0 &&
    targetIds.length === 1 &&
    !/<\s*\/?\s*(?:rewrite|target)\b/i.test(text)
  ) {
    const cleaned = sanitizePartialReplacement(text);
    if (cleaned) result.set(targetIds[0], cleaned);
  }
  return result;
}

function validatePreScoredUnits(source, scoredUnits) {
  if (!Array.isArray(scoredUnits) || scoredUnits.length === 0) return null;
  const normalized = [];
  for (let i = 0; i < scoredUnits.length; i += 1) {
    const unit = scoredUnits[i];
    if (!unit || typeof unit !== "object") return null;
    const { start, end, rawText } = unit;
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end <= start ||
      end > source.length ||
      typeof rawText !== "string" ||
      source.slice(start, end) !== rawText
    ) {
      return null;
    }
    const score = typeof unit.score === "number" && Number.isFinite(unit.score)
      ? unit.score
      : null;
    const tier = VALID_REWRITE_TIERS.has(unit.tier) || unit.tier === "na"
      ? unit.tier
      : classifyScoreTier(score);
    normalized.push({
      index: Number.isInteger(unit.index) ? unit.index : i,
      partIndex: Number.isInteger(unit.partIndex) ? unit.partIndex : 0,
      para: Number.isInteger(unit.para) ? unit.para : 0,
      start,
      end,
      text: typeof unit.text === "string" ? unit.text : rawText,
      rawText,
      score,
      tier,
      reused: Boolean(unit.reused),
    });
  }
  return normalized;
}

function chunkUnitsByLength(units, limit) {
  if (!limit || limit <= 0) return [units];
  const chunks = [];
  let current = [];
  let currentLen = 0;
  for (const unit of units) {
    const unitLen = unit.rawText.length;
    if (current.length > 0 && currentLen + unitLen > limit) {
      chunks.push(current);
      current = [];
      currentLen = 0;
    }
    current.push(unit);
    currentLen += unitLen;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

export async function runPartialTextRewrite({
  text,
  provider,
  modelId,
  preset = "medium",
  customInstruction = "",
  protectionEnabled = true,
  maxSourceChars = 3000,
  selectedTiers = [],
  scoredUnits = null,
  jevManager = null,
  signal,
  onEvent,
  fetchImpl = fetch,
}) {
  const emit = typeof onEvent === "function" ? onEvent : () => {};
  const source = String(text ?? "");
  const tierList = Array.from(
    new Set(
      (Array.isArray(selectedTiers) ? selectedTiers : []).filter((tier) =>
        VALID_REWRITE_TIERS.has(tier),
      ),
    ),
  );
  if (tierList.length === 0) {
    throw new Error("请先选择要局部改写的标签组合");
  }
  const tierSet = new Set(tierList);

  const startedAt = Date.now();
  let units = validatePreScoredUnits(source, scoredUnits);
  if (!units) {
    await emit({ type: "stage", stage: "jev:start" });
    const scored = await scoreReplyText({
      text: source,
      protectionEnabled,
      jevManager,
      signal,
    });
    units = scored.units;
    await emit({
      type: "stage",
      stage: "jev:done",
      totalUnits: scored.summary.total,
      scoredUnits: scored.summary.total - scored.summary.na,
      meanScore: scored.summary.meanScore,
      fallback: false,
    });
  }

  const targetUnits = units.filter((u) => tierSet.has(u.tier));
  if (targetUnits.length === 0) {
    throw new Error("所选标签组合下没有可改写的句子");
  }

  const byPart = new Map();
  const partOrder = [];
  for (const unit of units) {
    const key = unit.partIndex ?? 0;
    if (!byPart.has(key)) {
      byPart.set(key, []);
      partOrder.push(key);
    }
    byPart.get(key).push(unit);
  }

  const reasoningParts = [];
  const replacements = [];
  const instruction = resolvePartialRewriteInstruction(modelId, customInstruction);
  let rewrittenChunks = 0;

  for (const partKey of partOrder) {
    const partUnits = byPart.get(partKey);
    const chunks = chunkUnitsByLength(partUnits, maxSourceChars);
    for (const chunkUnits of chunks) {
      const chunkTargets = chunkUnits.filter((u) => tierSet.has(u.tier));
      if (chunkTargets.length === 0) continue;

      const localIdByUnitIndex = new Map();
      const targetByLocalId = new Map();
      const localIds = [];
      for (const target of chunkTargets) {
        const localId = localIds.length + 1;
        localIds.push(localId);
        localIdByUnitIndex.set(target.index, localId);
        targetByLocalId.set(localId, target);
      }

      const markedPieces = [];
      for (let i = 0; i < chunkUnits.length; i += 1) {
        const unit = chunkUnits[i];
        if (i > 0) {
          const prev = chunkUnits[i - 1];
          if (unit.start > prev.end) {
            markedPieces.push(source.slice(prev.end, unit.start));
          }
        }
        const scoreLabel = typeof unit.score === "number" && Number.isFinite(unit.score)
          ? unit.score.toFixed(3)
          : "NA";
        const localId = localIdByUnitIndex.get(unit.index);
        if (localId !== undefined) {
          markedPieces.push(`<target id="${localId}">${unit.rawText}</target>【${scoreLabel}】`);
        } else {
          markedPieces.push(`${unit.rawText}【${scoreLabel}】`);
        }
      }

      const prompt = instruction + markedPieces.join("");
      await emit({ type: "stage", stage: "rewrite:start" });
      const chunkReasoningStart = reasoningParts.length;
      const rewritten = await streamRewriteCall({
        prompt,
        apiBaseUrl: provider?.apiBaseUrl || "",
        apiKey: provider?.apiKey || "",
        apiType: provider?.apiType || "chat-completions",
        modelId,
        preset,
        signal,
        fetchImpl,
        stopReasoningBeforeTag: "<rewrite",
        onReasoning: async (delta) => {
          reasoningParts.push(delta);
          await emit({ type: "reasoning", delta });
        },
        onReasoningReset: async () => {
          reasoningParts.length = chunkReasoningStart;
          await emit({ type: "reasoning_replace", text: reasoningParts.join("") });
        },
      });
      await emit({ type: "stage", stage: "rewrite:done" });

      const parsed = parsePartialRewriteOutput(rewritten, localIds);
      for (const [localId, replacement] of parsed.entries()) {
        const target = targetByLocalId.get(localId);
        if (!target) continue;
        replacements.push({
          start: target.start,
          end: target.end,
          replacement,
        });
      }
      rewrittenChunks += 1;
    }
  }

  if (replacements.length === 0) {
    throw new Error("改文模型没有返回有效的局部改写结果");
  }

  if (replacements.length < targetUnits.length) {
    await emit({
      type: "warning",
      message: `局部改写已替换 ${replacements.length}/${targetUnits.length} 句`,
    });
  }

  replacements.sort((a, b) => b.start - a.start);
  let content = source;
  for (const item of replacements) {
    content = content.slice(0, item.start) + item.replacement + content.slice(item.end);
  }

  const reasoning = reasoningParts.join("");
  const stats = {
    mode: "partial",
    charsIn: source.length,
    charsOut: content.length,
    rewrittenChunks,
    targetUnits: targetUnits.length,
    replacedUnits: replacements.length,
    selectedTiers: tierList,
    seconds: Number(((Date.now() - startedAt) / 1000).toFixed(2)),
  };

  await emit({ type: "content", delta: content });
  await emit({ type: "done", content, reasoning, stats });
  return { content, reasoning, stats };
}
