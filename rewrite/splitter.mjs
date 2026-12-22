// Direct 1:1 port of aikexue170/rewrite/app/splitter.py
import { segmentLines, segmentLinesWithSpans } from "./sentences.mjs";

export function splitUnits(text) {
  return segmentLines(String(text ?? "").split("\n"), "");
}

export function splitUnitsWithSpans(text, baseOffset = 0) {
  return segmentLinesWithSpans(String(text ?? ""), baseOffset, "");
}

export function buildMarked(text, scores) {
  const units = splitUnits(text);
  const parts = new Map();
  const order = [];
  const count = Math.min(units.length, Array.isArray(scores) ? scores.length : 0);
  for (let i = 0; i < count; i += 1) {
    const { para, text: unit } = units[i];
    const score = scores[i];
    if (!parts.has(para)) {
      parts.set(para, []);
      order.push(para);
    }
    const mark = typeof score === "number" && Number.isFinite(score)
      ? `【${score.toFixed(3)}】`
      : "【NA】";
    parts.get(para).push(unit + mark);
  }
  return order.map((p) => parts.get(p).join("")).join("\n");
}

export function splitBodyChunks(text, limit = 3000) {
  const input = String(text ?? "");
  if (limit <= 0 || input.length <= limit) {
    return [input];
  }
  const chunks = [];
  let cur = [];
  let curLen = 0;
  for (const rawPara of input.split("\n")) {
    let para = rawPara;
    if (cur.length > 0 && curLen + para.length + 1 > limit) {
      chunks.push(cur.join("\n"));
      cur = [];
      curLen = 0;
    }
    while (para.length > limit) {
      chunks.push(para.slice(0, limit));
      para = para.slice(limit);
    }
    cur.push(para);
    curLen += para.length + 1;
  }
  if (cur.length > 0) {
    chunks.push(cur.join("\n"));
  }
  return chunks.filter((c) => c.trim().length > 0);
}
