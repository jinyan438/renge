// Direct 1:1 port of aikexue170/rewrite/app/protection.py
// Refinement for chat bubbles: if no HTML/code/status structure is present,
// short plain prose messages are still returned as a single prose segment.

const WRAPPER_TAGS = new Set([
  "maintext", "content", "text", "narrative", "story", "message",
  "messagecontent", "reply",
]);

const INLINE_TAGS = new Set([
  "br", "hr", "font", "span", "b", "i", "u", "s", "p", "a", "small", "big",
  "center", "em", "strong", "sub", "sup", "code", "ruby", "rt", "mark",
]);

const MACRO_TAGS = new Set(["user", "char", "bot"]);

const PROTECT_TAGS = new Set([
  "html", "head", "body", "div", "style", "script", "table", "thead", "tbody",
  "tr", "td", "th", "details", "summary", "img", "button", "input", "select",
  "option", "options", "canvas", "svg", "form", "iframe", "video", "audio",
  "statusblock", "status_block", "status", "sceneinfo", "scene", "scene_status",
  "char_status", "character_status", "visual_cards", "plot", "affection",
  "place", "time", "selection", "updatevariable", "initvar", "analysis",
  "jsonpatch", "displaypatch", "update", "var", "variable",
]);

const PLACEHOLDER_TAGS = new Set(["statusplaceholderimpl", "statusplaceholder"]);

const WRAP_KEYWORDS = new Set([
  "正文", "正文内容", "正文部分", "叙事", "故事", "小说", "回复", "内容", "输出", "台词",
  "story", "content", "text", "narrative", "roleplay", "reply", "message", "output",
  "prose", "novel", "chapter",
]);

const STRUCT_KEYWORDS = new Set([
  "状态", "面板", "选项", "更新", "变量", "数值", "好感", "时间", "地点", "场景", "剧情",
  "人物", "角色", "列表", "背包", "任务", "系统",
  "status", "state", "stats", "stat", "data", "update", "patch", "option", "choice",
  "select", "analysis", "plan", "summary", "detail", "plot", "scene", "time", "place",
  "world", "character", "relationship", "affection", "inventory", "bag", "task",
  "facility", "system", "sys", "variable", "json", "html", "style", "script", "table",
  "memo", "note", "log", "brain", "thought", "think", "cot", "draft", "suggest",
  "branch", "grade", "love", "self", "squad", "companion", "undercurrent",
  "equipment", "party", "guide", "rule", "setting", "config", "profile", "panel",
  "bar", "display", "map", "quest", "item", "skill", "buff", "debuff", "pic",
  "image", "img", "estado", "history", "memory", "event", "weather", "level",
  "money", "gold", "hp", "mp", "exp",
]);

const MACRO_RE = /\{\{[^{}\n]{1,80}\}\}/g;
const NAME_MACRO_RE = /^\{\{\s*(?:user|char)\s*\}\}$/i;
const TAG_RE = /<\s*(\/?)\s*([A-Za-z][A-Za-z0-9_:.-]*)([^<>]*?)(\/?)>/gs;
const CJK_TAG_RE = /<\s*(\/?)\s*([\u4e00-\u9fff]{1,6})\s*>/g;
const FENCE_RE = /```[\s\S]*?(?:```|$)/g;
const COMMENT_RE = /<!--[\s\S]*?(?:-->|$)/g;
const KV_LINE_RE = /^\s*[^\n：:]{1,14}[：:]\s*\S/;
const TITLE_LINE_RE = /^\s*(?:【[^】]{1,12}】|『[^』]{1,30}』|#{1,4}\s)/;
const BRACKET_LINE_RE = /^\s*\[[^[\]\n]{3,120}\]\s*$/;
const OPTION_HEAD_RE = /^\s*(?:结尾选项|选项|选择|选项如下|请选择|你的选择|接下来(?:的)?(?:选项|选择)|剧情选项|行动选项|可选行动)\s*[:：]?\s*$/;
const OPTION_LINE_RE = /^\s*(?:[A-Za-z]|[0-9]{1,2}|[①②③④⑤⑥⑦⑧⑨⑩])\s*[.、．:：)）]\s*\S/;
const PAREN_LINE_RE = /^\s*[（(][^（）()\n]{2,60}[）)]\s*$/;
const BULLET_LINE_RE = /^\s*(?:[-*•·▸▶]\s+|🧑|👩|👨|⏰|📍|📅|💭|🎭|❤|💔|💦|🔥)/;
const PARA_SPLIT_RE = /(\n[ \t]*\n+)/;
const CODE_CHAR_SET = new Set("{}[]();:=|<>\\\"`".split(""));

function findAllMatches(regex, text) {
  const re = new RegExp(regex.source, regex.flags.includes("g") ? regex.flags : `${regex.flags}g`);
  const results = [];
  let match;
  while ((match = re.exec(text)) !== null) {
    results.push({
      start: match.index,
      end: match.index + match[0].length,
      groups: match,
    });
    if (match[0].length === 0) re.lastIndex += 1;
  }
  return results;
}

function mergeSpans(spans) {
  if (spans.length === 0) return [];
  const sorted = [...spans].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out = [[sorted[0][0], sorted[0][1]]];
  for (let i = 1; i < sorted.length; i += 1) {
    const [s, e] = sorted[i];
    const last = out[out.length - 1];
    if (s <= last[1]) {
      if (e > last[1]) last[1] = e;
    } else {
      out.push([s, e]);
    }
  }
  return out;
}

function findMatching(matches, i, name) {
  let depth = 1;
  for (let j = i + 1; j < matches.length; j += 1) {
    const closing = Boolean(matches[j].groups[1]);
    const n2 = matches[j].groups[2].toLowerCase();
    if (n2 === name) {
      depth += closing ? -1 : 1;
      if (depth === 0) return j;
    }
  }
  return -1;
}

function nameTokens(name) {
  return name.toLowerCase().split(/[^0-9a-z\u4e00-\u9fff]+/).filter(Boolean);
}

function isAscii(value) {
  return /^[\x00-\x7f]+$/.test(value);
}

function nameIs(name, keywords) {
  const tokens = [...nameTokens(name), name];
  for (const token of tokens) {
    for (const kw of keywords) {
      if (isAscii(kw)) {
        if (token.startsWith(kw) || token === kw) return true;
      } else if (token.includes(kw)) {
        return true;
      }
    }
  }
  return false;
}

function looksLikeProse(inner) {
  const text = inner.trim();
  if (text.length < 120) return false;
  const chars = [...text].filter((c) => !/\s/.test(c));
  if (chars.length === 0) return false;
  let cjkCount = 0;
  let codeCount = 0;
  for (const c of chars) {
    if (c >= "\u4e00" && c <= "\u9fff") cjkCount += 1;
    if (CODE_CHAR_SET.has(c)) codeCount += 1;
  }
  const cjk = cjkCount / chars.length;
  const code = codeCount / chars.length;
  const punct = (text.match(/[。！？…]/g) || []).length;
  const dialogue = (text.match(/[“”「」『』]/g) || []).length;
  const lines = text.split("\n").filter((ln) => ln.trim().length > 0);
  const kv = lines.filter((ln) => KV_LINE_RE.test(ln)).length;
  if (lines.length >= 3 && kv / lines.length >= 0.35 && dialogue < 2) {
    return false;
  }
  if (code >= 0.08) {
    return false;
  }
  return (cjk >= 0.5 && punct >= 3) || dialogue >= 2;
}

function classifyUnknown(name, inner) {
  if (nameIs(name, WRAP_KEYWORDS)) return "wrapper";
  if (nameIs(name, STRUCT_KEYWORDS)) return "protect";
  if (looksLikeProse(inner)) return "wrapper";
  return "protect";
}

function looksLikeCode(text) {
  const head = text.trimStart().slice(0, 200);
  if (!head) return false;
  return (
    head[0] === "{" ||
    head[0] === "[" ||
    head[0] === "\"" ||
    head.startsWith("```") ||
    (head.match(/\{/g) || []).length >= 2
  );
}

function isStatusLine(line) {
  return (
    KV_LINE_RE.test(line) ||
    TITLE_LINE_RE.test(line) ||
    BULLET_LINE_RE.test(line) ||
    BRACKET_LINE_RE.test(line)
  );
}

function splitTrailingOptions(text) {
  const lines = text.split("\n");
  let idx = lines.length;
  let headerFound = false;
  let optionLines = 0;
  while (idx > 0) {
    const line = lines[idx - 1];
    if (!line.trim()) {
      idx -= 1;
      continue;
    }
    if (OPTION_HEAD_RE.test(line)) {
      headerFound = true;
      idx -= 1;
      continue;
    }
    if (OPTION_LINE_RE.test(line) || PAREN_LINE_RE.test(line)) {
      optionLines += 1;
      idx -= 1;
      continue;
    }
    break;
  }
  const block = lines.slice(idx);
  if (!(headerFound || optionLines >= 2)) {
    return [text, ""];
  }
  const nonEmpty = block.filter((ln) => ln.trim().length > 0);
  if (nonEmpty.length < 2 || nonEmpty.length > 20) {
    return [text, ""];
  }
  if (idx === 0) {
    return ["", text];
  }
  return [lines.slice(0, idx).join("\n"), `\n${block.join("\n")}`];
}

function splitLeadingStatus(text) {
  const lines = text.split("\n");
  let idx = 0;
  while (idx < lines.length && (!lines[idx].trim() || isStatusLine(lines[idx]))) {
    idx += 1;
  }
  const block = lines.slice(0, idx);
  const statusLines = block.filter((ln) => isStatusLine(ln));
  if (statusLines.length < 2) {
    return ["", text];
  }
  return [block.join("\n"), lines.slice(idx).join("\n")];
}

function splitTrailingStatus(text) {
  const lines = text.split("\n");
  let idx = lines.length;
  while (idx > 0 && (!lines[idx - 1].trim() || isStatusLine(lines[idx - 1]))) {
    idx -= 1;
  }
  const block = lines.slice(idx);
  const statusLines = block.filter((ln) => isStatusLine(ln));
  const nonEmpty = block.filter((ln) => ln.trim().length > 0);
  if (statusLines.length < 3 || statusLines.length * 2 < nonEmpty.length) {
    return [text, ""];
  }
  if (idx === 0) {
    return ["", text];
  }
  return [lines.slice(0, idx).join("\n"), `\n${block.join("\n")}`];
}

function scanStructure(text) {
  const matches = findAllMatches(TAG_RE, text);
  const cjkMatches = findAllMatches(CJK_TAG_RE, text);
  const allMatches = [...matches, ...cjkMatches].sort((a, b) => a.start - b.start);
  const protectedSpans = [];
  const keepTokens = [];
  const inlinePos = [];
  const macroPos = [];
  const consumed = new Set();

  let i = 0;
  while (i < allMatches.length) {
    if (consumed.has(i)) {
      i += 1;
      continue;
    }
    const m = allMatches[i];
    const closing = Boolean(m.groups[1]);
    const name = m.groups[2].toLowerCase();
    const selfclose = m.groups.length >= 5 ? Boolean(m.groups[4]) : false;

    if (closing) {
      keepTokens.push([m.start, m.end]);
      i += 1;
      continue;
    }
    if (MACRO_TAGS.has(name)) {
      if (name === "bot") {
        macroPos.push(m.start);
      }
      i += 1;
      continue;
    }
    if (INLINE_TAGS.has(name)) {
      inlinePos.push(m.start);
      i += 1;
      continue;
    }
    if (PLACEHOLDER_TAGS.has(name) || selfclose) {
      keepTokens.push([m.start, m.end]);
      i += 1;
      continue;
    }

    const j = findMatching(allMatches, i, name);
    if (WRAPPER_TAGS.has(name)) {
      if (j < 0) {
        protectedSpans.push([m.start, text.length]);
        i = allMatches.length;
        continue;
      }
      keepTokens.push([m.start, m.end]);
      keepTokens.push([allMatches[j].start, allMatches[j].end]);
      consumed.add(j);
      i += 1;
      continue;
    }
    if (PROTECT_TAGS.has(name)) {
      const end = j >= 0 ? allMatches[j].end : text.length;
      protectedSpans.push([m.start, end]);
      i = j >= 0 ? j + 1 : allMatches.length;
      continue;
    }

    if (j < 0) {
      const rest = text.slice(m.end, m.end + 240);
      if (nameIs(name, STRUCT_KEYWORDS) && looksLikeCode(rest)) {
        protectedSpans.push([m.start, text.length]);
        i = allMatches.length;
      } else {
        keepTokens.push([m.start, m.end]);
        i += 1;
      }
      continue;
    }

    const inner = text.slice(m.end, allMatches[j].start);
    if (classifyUnknown(name, inner) === "wrapper") {
      keepTokens.push([m.start, m.end]);
      keepTokens.push([allMatches[j].start, allMatches[j].end]);
      consumed.add(j);
      i += 1;
    } else {
      protectedSpans.push([m.start, allMatches[j].end]);
      i = j + 1;
    }
  }

  return {
    protectedSpans: mergeSpans(protectedSpans),
    keepTokens: mergeSpans(keepTokens),
    inlinePos,
    macroPos,
  };
}

function regionParts(region, offset, inlinePos, macroPos) {
  if (!region.trim()) {
    return [{ kind: "keep", text: region }];
  }
  const markPositions = [...inlinePos, ...macroPos];
  const blocks = region.split(PARA_SPLIT_RE);
  const parts = [];
  let proseBuf = "";

  const flushProse = () => {
    if (proseBuf) {
      parts.push({ kind: "prose", text: proseBuf });
      proseBuf = "";
    }
  };

  let pos = offset;
  let idx = 0;
  while (idx < blocks.length) {
    const block = blocks[idx];
    if (idx % 2 === 1) {
      idx += 1;
      continue;
    }
    const sep = idx + 1 < blocks.length ? blocks[idx + 1] : "";
    const blockEnd = pos + block.length;
    const hasMark = markPositions.some((p) => p >= pos && p < blockEnd);
    if (hasMark) {
      flushProse();
      parts.push({ kind: "keep", text: block + sep });
    } else {
      proseBuf += block + sep;
    }
    pos = blockEnd + sep.length;
    idx += 2;
  }
  flushProse();

  const out = [];
  for (let part of parts) {
    if (part.kind !== "prose") {
      out.push(part);
      continue;
    }
    const [statusHead, rest] = splitLeadingStatus(part.text);
    if (statusHead) {
      out.push({ kind: "keep", text: statusHead });
      part = { kind: "prose", text: rest || "" };
    }
    const [optBody, optionTail] = splitTrailingOptions(part.text);
    if (optionTail) {
      if (optBody) out.push({ kind: "prose", text: optBody });
      out.push({ kind: "keep", text: optionTail });
      continue;
    }
    const [statBody, statusTail] = splitTrailingStatus(part.text);
    if (statusTail) {
      if (statBody) out.push({ kind: "prose", text: statBody });
      out.push({ kind: "keep", text: statusTail });
    } else {
      out.push(part);
    }
  }
  return out;
}

export function planReply(
  text,
  { minProseRatio = 0.15, maxSegments = 4, minRewriteChars = 60 } = {},
) {
  const input = String(text ?? "");
  const totalChars = input.length;
  if (!input.trim()) {
    return {
      parts: [],
      skipped: true,
      reason: "空回复",
      proseChars: 0,
      totalChars,
      hasProtectedStructure: false,
    };
  }

  const scanned = scanStructure(input);
  const fenceSpans = findAllMatches(FENCE_RE, input).map((m) => [m.start, m.end]);
  const commentSpans = findAllMatches(COMMENT_RE, input).map((m) => [m.start, m.end]);
  const protectedSpans = mergeSpans([...scanned.protectedSpans, ...fenceSpans, ...commentSpans]);
  const macroPos = [
    ...scanned.macroPos,
    ...findAllMatches(MACRO_RE, input)
      .filter((m) => !NAME_MACRO_RE.test(m.groups[0]))
      .map((m) => m.start),
  ];

  const boundaries = mergeSpans([...protectedSpans, ...scanned.keepTokens]);
  const parts = [];
  let cursor = 0;
  for (const [s, e] of boundaries) {
    if (s > cursor) {
      parts.push(...regionParts(input.slice(cursor, s), cursor, scanned.inlinePos, macroPos));
    }
    parts.push({ kind: "keep", text: input.slice(s, e) });
    if (e > cursor) cursor = e;
  }
  if (cursor < input.length) {
    parts.push(...regionParts(input.slice(cursor), cursor, scanned.inlinePos, macroPos));
  }

  const hasProtectedStructure =
    boundaries.length > 0 ||
    scanned.inlinePos.length > 0 ||
    macroPos.length > 0 ||
    parts.some((p) => p.kind === "keep" && p.text.trim().length > 0);

  if (!hasProtectedStructure) {
    return {
      parts: [{ kind: "prose", text: input }],
      skipped: false,
      reason: "",
      proseChars: input.trim().length,
      totalChars,
      hasProtectedStructure: false,
    };
  }

  const proseParts = parts.filter(
    (p) => p.kind === "prose" && p.text.trim().length >= minRewriteChars,
  );
  const proseChars = proseParts.reduce((sum, p) => sum + p.text.trim().length, 0);

  if (proseParts.length === 0) {
    return {
      parts,
      skipped: true,
      reason: "没有够长的纯正文段",
      proseChars,
      totalChars,
      hasProtectedStructure: true,
    };
  }
  if (proseChars / Math.max(1, totalChars) < minProseRatio) {
    return {
      parts,
      skipped: true,
      reason: `正文占比过低（${Math.round((proseChars / Math.max(1, totalChars)) * 100)}%）`,
      proseChars,
      totalChars,
      hasProtectedStructure: true,
    };
  }
  if (proseParts.length > maxSegments) {
    return {
      parts,
      skipped: true,
      reason: `正文被切得太碎（${proseParts.length} 段）`,
      proseChars,
      totalChars,
      hasProtectedStructure: true,
    };
  }

  return {
    parts,
    skipped: false,
    reason: "",
    proseChars,
    totalChars,
    hasProtectedStructure: true,
  };
}
