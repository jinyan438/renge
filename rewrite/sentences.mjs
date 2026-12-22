// Direct 1:1 port of aikexue170/rewrite/app/sentences.py (SENT_RULES = 3)

export const SENT_RULES = 3;
export const MIN_UNIT_LEN = 12;

const QUOTE_PAIRS = {
  "“": "”",
  "‘": "’",
  "「": "」",
  "『": "』",
  "（": "）",
  "(": ")",
};
const QUOTE_OPENERS = new Set(Object.keys(QUOTE_PAIRS));
const QUOTE_CLOSERS = new Set(Object.values(QUOTE_PAIRS));

const HEADING_RE = /^(序章|序|楔子|前言|尾声|终章|后记|番外|第[一二三四五六七八九十百千零〇0-9]{1,4}[章回节卷篇幕])([：:·、\s][^。]{0,20})?$/;

const MARKER_WORDS = new Set([
  "序", "序章", "序言", "楔子", "前言", "引子", "尾声", "终章", "后记", "番外",
  "目录", "附录", "启", "间", "上", "下", "中", "完", "全文完", "TBC", "END",
]);

const NUMERAL_RE = /^[0-9０-９一二三四五六七八九十百千零〇ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+$/;
const PAREN_MARKER_RE = /^[（(]\s*(?:待写|待补|待定|略|略过|删除|未完|完|上|下|中|序|启|[0-9０-９一二三四五六七八九十百千零〇]{1,4})\s*[）)]$/;

function quoteStep(stack, char) {
  if (char === "\"") {
    if (stack.length > 0) {
      stack.pop();
    } else {
      stack.push("\"");
    }
  } else if (QUOTE_OPENERS.has(char)) {
    if (stack.length > 0 && stack[stack.length - 1] === QUOTE_PAIRS[char]) {
      stack.pop();
    } else {
      stack.push(QUOTE_PAIRS[char]);
    }
  } else if (stack.length > 0) {
    stack.pop();
  }
}

export function splitSentences(text) {
  const out = [];
  for (const rawLine of String(text ?? "").split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const stack = [];
    let start = 0;
    for (let index = 0; index < line.length; index += 1) {
      const char = line[index];
      if (char === "。") {
        if (stack.length > 0) continue;
        const piece = line.slice(start, index + 1).trim();
        if (piece) out.push(piece);
        start = index + 1;
      } else if (QUOTE_OPENERS.has(char) || QUOTE_CLOSERS.has(char) || char === "\"") {
        quoteStep(stack, char);
      }
    }
    const tail = line.slice(start).trim();
    if (tail) out.push(tail);
  }
  return out;
}

function stripTrailingDots(text) {
  let start = 0;
  let end = text.length;
  while (start < end && text[start] === "。") start += 1;
  while (end > start && text[end - 1] === "。") end -= 1;
  return text.slice(start, end);
}

function stripBookMarks(text) {
  let start = 0;
  let end = text.length;
  while (start < end && (text[start] === "《" || text[start] === "》")) start += 1;
  while (end > start && (text[end - 1] === "《" || text[end - 1] === "》")) end -= 1;
  return text.slice(start, end);
}

function looksLikeMarker(bare) {
  if (MARKER_WORDS.has(bare)) return true;
  return bare.length <= 4 && NUMERAL_RE.test(bare);
}

export function isHeading(text, stem = "") {
  const body = String(text ?? "").trim();
  const bare = stripTrailingDots(body);
  if (bare && (bare === stem || bare === stripBookMarks(stem))) {
    return true;
  }
  if (!/[。！？…]/.test(body) && looksLikeMarker(bare)) {
    return true;
  }
  if (PAREN_MARKER_RE.test(bare)) {
    return true;
  }
  if (/^by[\s:：]/i.test(body)) {
    return true;
  }
  return bare.length <= 24 && HEADING_RE.test(bare);
}

function unitWeight(text) {
  return text.trim().length;
}

export function splitSentencesWithSpans(rawLine, lineOffset = 0) {
  const lineStr = String(rawLine ?? "");
  const trimmedEnd = lineStr.trimEnd();
  const leadLen = trimmedEnd.length - trimmedEnd.trimStart().length;
  const line = trimmedEnd.slice(leadLen);
  if (!line) return [];

  const contentOffset = lineOffset + leadLen;
  const out = [];
  const stack = [];
  let start = 0;

  const pushSlice = (rawStart, rawEnd) => {
    const slice = line.slice(rawStart, rawEnd);
    const localLead = slice.length - slice.trimStart().length;
    const trimmed = slice.trim();
    if (!trimmed) return;
    const absStart = contentOffset + rawStart + localLead;
    out.push({
      sentence: trimmed,
      start: absStart,
      end: absStart + trimmed.length,
    });
  };

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === "。") {
      if (stack.length > 0) continue;
      pushSlice(start, index + 1);
      start = index + 1;
    } else if (QUOTE_OPENERS.has(char) || QUOTE_CLOSERS.has(char) || char === "\"") {
      quoteStep(stack, char);
    }
  }
  pushSlice(start, line.length);
  return out;
}

export function segmentLinesWithSpans(text, baseOffset = 0, stem = "", minLen = MIN_UNIT_LEN) {
  const source = String(text ?? "");
  const out = [];
  let seq = [];

  const flush = () => {
    if (seq.length === 0) return;
    const head = out.length;
    let group = [];
    let weight = 0;
    let first = null;
    let groupStart = 0;
    let groupEnd = 0;
    for (const item of seq) {
      if (first === null) {
        first = item.lineno;
        groupStart = item.start;
      }
      group.push(item.sentence);
      groupEnd = item.end;
      weight += unitWeight(item.sentence);
      if (weight > minLen) {
        out.push({ para: first, text: group.join(""), start: groupStart, end: groupEnd });
        group = [];
        weight = 0;
        first = null;
      }
    }
    if (group.length > 0) {
      const merged = group.join("");
      if (out.length > head) {
        const prev = out[out.length - 1];
        out[out.length - 1] = {
          para: prev.para,
          text: prev.text + merged,
          start: prev.start,
          end: groupEnd,
        };
      } else {
        out.push({ para: first, text: merged, start: groupStart, end: groupEnd });
      }
    }
    seq = [];
  };

  let lineStart = 0;
  let lineno = 0;
  while (lineStart <= source.length) {
    const nlIdx = source.indexOf("\n", lineStart);
    const lineEnd = nlIdx >= 0 ? nlIdx : source.length;
    const rawLine = source.slice(lineStart, lineEnd);
    const rawSentences = splitSentencesWithSpans(rawLine, baseOffset + lineStart);
    if (rawSentences.length === 0) {
      flush();
    } else {
      const parts = rawSentences.filter((item) => !isHeading(item.sentence, stem));
      if (parts.length === 0) {
        flush();
      } else {
        for (const item of rawSentences) {
          if (isHeading(item.sentence, stem)) {
            flush();
            continue;
          }
          seq.push({ lineno, sentence: item.sentence, start: item.start, end: item.end });
        }
      }
    }
    if (nlIdx < 0) break;
    lineStart = nlIdx + 1;
    lineno += 1;
  }
  flush();
  return out;
}

export function segmentLines(lines, stem = "", minLen = MIN_UNIT_LEN) {
  const out = [];
  let seq = [];

  const flush = () => {
    if (seq.length === 0) return;
    const head = out.length;
    let group = [];
    let weight = 0;
    let first = null;
    for (const item of seq) {
      if (first === null) first = item.lineno;
      group.push(item.sentence);
      weight += unitWeight(item.sentence);
      if (weight > minLen) {
        out.push({ para: first, text: group.join("") });
        group = [];
        weight = 0;
        first = null;
      }
    }
    if (group.length > 0) {
      const merged = group.join("");
      if (out.length > head) {
        const prev = out[out.length - 1];
        out[out.length - 1] = { para: prev.para, text: prev.text + merged };
      } else {
        out.push({ para: first, text: merged });
      }
    }
    seq = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const raw = splitSentences(lines[index]);
    if (raw.length === 0) {
      flush();
      continue;
    }
    const parts = raw.filter((s) => !isHeading(s, stem));
    if (parts.length === 0) {
      flush();
      continue;
    }
    for (const sentence of parts) {
      seq.push({ lineno: index, sentence });
    }
  }
  flush();
  return out;
}
