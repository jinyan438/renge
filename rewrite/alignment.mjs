import { splitSentences } from "./sentences.mjs";

const SCORE_MARKER_RE = /【(?:\d+(?:\.\d+)?|NA)】/g;
const STRIP_PUNCT_RE = /[\s\p{P}\p{S}]/gu;
const OPENING_QUOTE_RE = /^[“"「『‘]/;
const ANY_QUOTE_RE = /[“”"「」『』‘’]/;

function sanitizeText(text) {
  return String(text ?? "").replace(SCORE_MARKER_RE, "").trim();
}

function normalizeForSim(text) {
  return String(text ?? "").replace(STRIP_PUNCT_RE, "");
}

function countChars(str) {
  const map = new Map();
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    map.set(ch, (map.get(ch) ?? 0) + 1);
  }
  return map;
}

function countBigrams(str) {
  const map = new Map();
  if (str.length < 2) return map;
  for (let i = 0; i < str.length - 1; i += 1) {
    const bg = str.slice(i, i + 2);
    map.set(bg, (map.get(bg) ?? 0) + 1);
  }
  return map;
}

function diceFromMaps(mapA, lenA, mapB, lenB) {
  if (lenA === 0 && lenB === 0) return 1;
  if (lenA === 0 || lenB === 0) return 0;
  let shared = 0;
  const [small, large] = mapA.size <= mapB.size ? [mapA, mapB] : [mapB, mapA];
  for (const [key, count] of small.entries()) {
    const other = large.get(key);
    if (other) shared += Math.min(count, other);
  }
  return (2 * shared) / (lenA + lenB);
}

function textSim(textA, textB) {
  const normA = normalizeForSim(textA);
  const normB = normalizeForSim(textB);
  const uniSim = diceFromMaps(countChars(normA), normA.length, countChars(normB), normB.length);
  const biLenA = Math.max(0, normA.length - 1);
  const biLenB = Math.max(0, normB.length - 1);
  const biSim = biLenA === 0 && biLenB === 0
    ? uniSim
    : diceFromMaps(countBigrams(normA), biLenA, countBigrams(normB), biLenB);
  return 0.6 * uniSim + 0.4 * biSim;
}

function isPureDialogue(text) {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) return false;
  return OPENING_QUOTE_RE.test(trimmed);
}

function hasAnyQuote(text) {
  return ANY_QUOTE_RE.test(String(text ?? ""));
}

function scorePair(origText, rewText, origPos, rewPos, startsParaMatch, endsParaMatch) {
  const normA = normalizeForSim(origText);
  const normB = normalizeForSim(rewText);
  const uniSim = diceFromMaps(countChars(normA), normA.length, countChars(normB), normB.length);
  const biLenA = Math.max(0, normA.length - 1);
  const biLenB = Math.max(0, normB.length - 1);
  const biSim = biLenA === 0 && biLenB === 0
    ? uniSim
    : diceFromMaps(countBigrams(normA), biLenA, countBigrams(normB), biLenB);
  const posSim = Math.max(0, 1 - Math.abs(origPos - rewPos));
  const maxLen = Math.max(1, Math.max(normA.length, normB.length));
  const lenSim = Math.min(normA.length, normB.length) / maxLen;

  let quoteBonus = 0;
  const origDlg = isPureDialogue(origText);
  const rewDlg = isPureDialogue(rewText);
  if (origDlg && rewDlg) {
    quoteBonus = 0.22;
  } else if ((origDlg && !hasAnyQuote(rewText)) || (rewDlg && !hasAnyQuote(origText))) {
    quoteBonus = -0.22;
  }

  let paraBonus = 0;
  if (startsParaMatch) paraBonus += 0.06;
  if (endsParaMatch) paraBonus += 0.06;

  return 0.45 * uniSim + 0.30 * biSim + 0.15 * posSim + 0.10 * lenSim + quoteBonus + paraBonus;
}

export function splitRewrittenUnits(rewrittenText) {
  const cleaned = String(rewrittenText ?? "").replace(SCORE_MARKER_RE, "");
  const paragraphs = cleaned
    .replace(/\r\n/g, "\n")
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const items = [];
  let offset = 0;
  for (let paraIdx = 0; paraIdx < paragraphs.length; paraIdx += 1) {
    const para = paragraphs[paraIdx];
    const parsed = splitSentences(para);
    const units = parsed.length > 0 ? parsed : [para];
    for (let k = 0; k < units.length; k += 1) {
      const text = sanitizeText(units[k]);
      if (!text) continue;
      const len = Math.max(1, text.length);
      items.push({
        text,
        paraIdx,
        startsPara: k === 0,
        endsPara: k === units.length - 1,
        midOffset: offset + len / 2,
      });
      offset += len;
    }
  }

  const total = Math.max(1, offset);
  return items.map((item) => ({
    text: item.text,
    paraIdx: item.paraIdx,
    startsPara: item.startsPara,
    endsPara: item.endsPara,
    posRatio: item.midOffset / total,
  }));
}

function prepareOriginalUnits(originalUnits, selectedUnitIndexSet) {
  const items = [];
  let offset = 0;
  let paraIdx = 0;
  for (let i = 0; i < originalUnits.length; i += 1) {
    const unit = originalUnits[i];
    if (i > 0 && unit.para !== originalUnits[i - 1].para) {
      paraIdx += 1;
    }
    const text = String(unit.rawText ?? unit.text ?? "");
    const len = Math.max(1, text.length);
    items.push({
      ...unit,
      text: String(unit.text ?? text),
      rawText: text,
      paraIdx,
      midOffset: offset + len / 2,
      selected: selectedUnitIndexSet.has(unit.index),
    });
    offset += len;
  }
  const total = Math.max(1, offset);
  return items.map((item, i) => ({
    ...item,
    startsPara: i === 0 || item.paraIdx !== items[i - 1].paraIdx,
    endsPara: i === items.length - 1 || item.paraIdx !== items[i + 1].paraIdx,
    posRatio: item.midOffset / total,
  }));
}

function splitIntoClauses(text) {
  const parts = String(text ?? "").split(/([，；：])/);
  const clauses = [];
  for (let i = 0; i < parts.length; i += 2) {
    const head = parts[i] ?? "";
    const delim = parts[i + 1] ?? "";
    const combined = head + delim;
    if (combined) clauses.push(combined);
  }
  return clauses;
}

function normalizeSentenceEnd(prefix, origText) {
  const trimmed = prefix.trim();
  if (!trimmed) return "";
  if (/[，；：]$/.test(trimmed)) {
    const origTrimmed = String(origText ?? "").trim();
    const endMatch = /([。！？…][”"」』’]?)$/.exec(origTrimmed);
    const ending = endMatch ? endMatch[1] : "。";
    return trimmed.slice(0, -1) + ending;
  }
  return trimmed;
}

function extractMixedMergeReplacement(origA, origB, rewText, aSelected) {
  const clauses = splitIntoClauses(rewText);
  if (clauses.length >= 2) {
    let bestScore = -Infinity;
    let bestPrefix = "";
    let bestSuffix = "";
    for (let k = 1; k < clauses.length; k += 1) {
      const prefix = clauses.slice(0, k).join("");
      const suffix = clauses.slice(k).join("");
      const score = textSim(origA.text, prefix) + textSim(origB.text, suffix);
      if (score > bestScore) {
        bestScore = score;
        bestPrefix = prefix;
        bestSuffix = suffix;
      }
    }
    return aSelected
      ? sanitizeText(normalizeSentenceEnd(bestPrefix, origA.rawText))
      : sanitizeText(bestSuffix);
  }

  const selectedOrig = aSelected ? origA : origB;
  const unselectedOrig = aSelected ? origB : origA;
  if (textSim(selectedOrig.text, rewText) > textSim(unselectedOrig.text, rewText) + 0.15) {
    return sanitizeText(rewText);
  }
  return "";
}

function joinRewrittenSpan(rewUnits, startIdx, count) {
  let out = "";
  for (let k = 0; k < count; k += 1) {
    const cur = rewUnits[startIdx + k];
    if (k > 0 && cur.paraIdx !== rewUnits[startIdx + k - 1].paraIdx) {
      out += "\n";
    }
    out += cur.text;
  }
  return sanitizeText(out);
}

export function alignRewrittenToOriginalUnits(
  originalUnits,
  rewrittenText,
  selectedUnitIndexSet,
) {
  const selectedSet = selectedUnitIndexSet instanceof Set
    ? selectedUnitIndexSet
    : new Set(Array.isArray(selectedUnitIndexSet) ? selectedUnitIndexSet : []);
  const orig = prepareOriginalUnits(originalUnits, selectedSet);
  const rew = splitRewrittenUnits(rewrittenText);
  const N = orig.length;
  const M = rew.length;

  if (N === 0 || M === 0) {
    return { replacements: [], alignedTargetCount: 0 };
  }

  const NEG_INF = -1e9;
  const dp = Array.from({ length: N + 1 }, () => new Float64Array(M + 1).fill(NEG_INF));
  const backDi = Array.from({ length: N + 1 }, () => new Uint8Array(M + 1));
  const backDj = Array.from({ length: N + 1 }, () => new Uint8Array(M + 1));
  dp[0][0] = 0;

  const update = (i, j, score, di, dj) => {
    if (score > dp[i][j]) {
      dp[i][j] = score;
      backDi[i][j] = di;
      backDj[i][j] = dj;
    }
  };

  for (let i = 0; i <= N; i += 1) {
    for (let j = 0; j <= M; j += 1) {
      const cur = dp[i][j];
      if (cur <= NEG_INF / 2) continue;

      // 1 -> 0 (skip original)
      if (i + 1 <= N) {
        update(i + 1, j, cur + (orig[i].selected ? -0.22 : -0.12), 1, 0);
      }

      // 0 -> 1 (skip rewritten)
      if (j + 1 <= M) {
        update(i, j + 1, cur - 0.12, 0, 1);
      }

      // 1 -> 1
      if (i + 1 <= N && j + 1 <= M) {
        const s = scorePair(
          orig[i].text,
          rew[j].text,
          orig[i].posRatio,
          rew[j].posRatio,
          orig[i].startsPara === rew[j].startsPara,
          orig[i].endsPara === rew[j].endsPara,
        );
        update(i + 1, j + 1, cur + s, 1, 1);
      }

      // 1 -> 2
      if (i + 1 <= N && j + 2 <= M) {
        const crossesPara = rew[j].paraIdx !== rew[j + 1].paraIdx;
        const combined = rew[j].text + rew[j + 1].text;
        const midPos = (rew[j].posRatio + rew[j + 1].posRatio) / 2;
        const s = scorePair(
          orig[i].text,
          combined,
          orig[i].posRatio,
          midPos,
          orig[i].startsPara === rew[j].startsPara,
          orig[i].endsPara === rew[j + 1].endsPara,
        ) - 0.04 - (crossesPara ? 0.12 : 0);
        update(i + 1, j + 2, cur + s, 1, 2);
      }

      // 1 -> 3
      if (i + 1 <= N && j + 3 <= M) {
        const crossesPara =
          rew[j].paraIdx !== rew[j + 1].paraIdx ||
          rew[j + 1].paraIdx !== rew[j + 2].paraIdx;
        const combined = rew[j].text + rew[j + 1].text + rew[j + 2].text;
        const midPos = (rew[j].posRatio + rew[j + 2].posRatio) / 2;
        const s = scorePair(
          orig[i].text,
          combined,
          orig[i].posRatio,
          midPos,
          orig[i].startsPara === rew[j].startsPara,
          orig[i].endsPara === rew[j + 2].endsPara,
        ) - 0.10 - (crossesPara ? 0.18 : 0);
        update(i + 1, j + 3, cur + s, 1, 3);
      }

      // 2 -> 1
      if (i + 2 <= N && j + 1 <= M) {
        const crossesPara = orig[i].paraIdx !== orig[i + 1].paraIdx;
        const mixedSel = orig[i].selected !== orig[i + 1].selected;
        const combined = orig[i].text + orig[i + 1].text;
        const midPos = (orig[i].posRatio + orig[i + 1].posRatio) / 2;
        const s = scorePair(
          combined,
          rew[j].text,
          midPos,
          rew[j].posRatio,
          orig[i].startsPara === rew[j].startsPara,
          orig[i + 1].endsPara === rew[j].endsPara,
        ) - 0.08 - (crossesPara ? 0.12 : 0) - (mixedSel ? 0.06 : 0);
        update(i + 2, j + 1, cur + s, 2, 1);
      }
    }
  }

  const ops = [];
  let i = N;
  let j = M;
  while (i > 0 || j > 0) {
    const di = backDi[i][j];
    const dj = backDj[i][j];
    if (di === 0 && dj === 0) break;
    ops.push({ oi: i - di, di, rj: j - dj, dj });
    i -= di;
    j -= dj;
  }
  ops.reverse();

  const replacements = [];
  let alignedTargetCount = 0;

  for (const op of ops) {
    if (op.di === 1 && op.dj >= 1) {
      const target = orig[op.oi];
      if (!target.selected) continue;
      const replacement = joinRewrittenSpan(rew, op.rj, op.dj);
      if (replacement) {
        replacements.push({
          start: target.start,
          end: target.end,
          replacement,
          unitCount: 1,
        });
        alignedTargetCount += 1;
      }
      continue;
    }

    if (op.di === 2 && op.dj === 1) {
      const origA = orig[op.oi];
      const origB = orig[op.oi + 1];
      const rewText = sanitizeText(rew[op.rj].text);
      if (!rewText) continue;

      if (origA.selected && origB.selected) {
        if (origA.paraIdx === origB.paraIdx) {
          replacements.push({
            start: origA.start,
            end: origB.end,
            replacement: rewText,
            unitCount: 2,
          });
          alignedTargetCount += 2;
        } else {
          // Cross-paragraph merge of two selected sentences: split cleanly so paragraph break stays intact
          const pieceA = extractMixedMergeReplacement(origA, origB, rewText, true);
          const pieceB = extractMixedMergeReplacement(origA, origB, rewText, false);
          if (pieceA) {
            replacements.push({ start: origA.start, end: origA.end, replacement: pieceA, unitCount: 1 });
            alignedTargetCount += 1;
          }
          if (pieceB) {
            replacements.push({ start: origB.start, end: origB.end, replacement: pieceB, unitCount: 1 });
            alignedTargetCount += 1;
          }
        }
        continue;
      }

      if (!origA.selected && !origB.selected) continue;

      const aSelected = origA.selected;
      const target = aSelected ? origA : origB;
      const replacement = extractMixedMergeReplacement(origA, origB, rewText, aSelected);
      if (replacement) {
        replacements.push({
          start: target.start,
          end: target.end,
          replacement,
          unitCount: 1,
        });
        alignedTargetCount += 1;
      }
    }
  }

  return { replacements, alignedTargetCount };
}
