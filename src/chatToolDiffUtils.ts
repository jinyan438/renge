export type ToolDiffLine = {
  kind: "addition" | "deletion" | "context" | "meta";
  number: number | null;
  marker: string;
  content: string;
};

export type HighlightedToolDiffLine = ToolDiffLine & { html: string };
export const TOOL_DIFF_PREVIEW_MAX_LINES = 600;

type DiffLineCounterState = {
  oldLine: number | null;
  newLine: number | null;
};

function parseSingleToolDiffLine(
  line: string,
  numbered: boolean,
  state: DiffLineCounterState,
): ToolDiffLine {
  const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
  if (hunk) {
    state.oldLine = Number(hunk[1]);
    state.newLine = Number(hunk[2]);
  }
  if (hunk || /^(?:diff |index |--- |\+\+\+ |\\ No newline|\*\*\*)/.test(line)) {
    return { kind: "meta", number: null, marker: "", content: line };
  }
  const marker = /^[+ -]/.test(line) ? line[0] : "";
  const kind = marker === "+" ? "addition" : marker === "-" ? "deletion" : "context";
  const numberedLine = numbered ? /^[+ -]\s*(\d+) (.*)$/.exec(line) : null;
  if (numberedLine) {
    return { kind, number: Number(numberedLine[1]), marker, content: numberedLine[2] };
  }
  // Unnumbered argument previews have no reliable file offsets.
  const number = kind === "deletion" ? state.oldLine : state.newLine;
  if (kind !== "addition" && state.oldLine !== null) state.oldLine++;
  if (kind !== "deletion" && state.newLine !== null) state.newLine++;
  return { kind, number, marker, content: marker ? line.slice(1) : line };
}

export function getToolDiffViewportRange(lineCount: number, scrollTop: number, viewportHeight: number, rowHeight: number) {
  const height = Math.max(1, rowHeight);
  const top = Math.max(0, scrollTop);
  const start = Math.max(0, Math.min(Math.floor(top / height) - 8, lineCount - 1));
  const end = Math.min(lineCount, Math.ceil((top + viewportHeight) / height) + 8);
  return { start, end, before: start * height, after: (lineCount - end) * height };
}

/** Retain only the visible lines, and highlight only code that actually changed. */
export function createToolDiffPreviewCache(highlight: (content: string, path: string) => string) {
  let previousPath = "";
  let previousLines: HighlightedToolDiffLine[] = [];
  return (diff: string, numbered: boolean, path: string) => {
    let unchanged = path === previousPath;
    const lines: HighlightedToolDiffLine[] = [];
    const state: DiffLineCounterState = { oldLine: null, newLine: null };
    let start = 0;
    let lineIndex = 0;
    let additions = 0;
    let deletions = 0;
    let truncated = false;

    for (;;) {
      const nlIndex = diff.indexOf("\n", start);
      const rawEnd = nlIndex === -1 ? diff.length : nlIndex;
      const lineEnd = nlIndex !== -1 && rawEnd > start && diff.charCodeAt(rawEnd - 1) === 13
        ? rawEnd - 1
        : rawEnd;

      if (lineIndex < TOOL_DIFF_PREVIEW_MAX_LINES) {
        const line = parseSingleToolDiffLine(diff.slice(start, lineEnd), numbered, state);
        if (line.kind === "addition") additions += 1;
        else if (line.kind === "deletion") deletions += 1;

        const previous = path === previousPath ? previousLines[lineIndex] : undefined;
        const html = previous?.content === line.content
          ? previous.html : highlight(line.content || " ", path);
        if (previous && previous.content === line.content && previous.kind === line.kind &&
          previous.number === line.number && previous.marker === line.marker) {
          lines.push(previous);
        } else {
          unchanged = false;
          lines.push({ ...line, html });
        }
      } else {
        truncated = true;
        if (lineEnd > start) {
          const firstChar = diff.charCodeAt(start);
          if (firstChar === 43 /* '+' */) {
            if (!diff.startsWith("+++ ", start)) additions += 1;
          } else if (firstChar === 45 /* '-' */) {
            if (!diff.startsWith("--- ", start)) deletions += 1;
          }
        }
      }

      lineIndex += 1;
      if (nlIndex === -1) break;
      start = nlIndex + 1;
    }

    if (lines.length !== previousLines.length) unchanged = false;
    previousLines = unchanged ? previousLines : lines;
    previousPath = path;
    return {
      lines: previousLines,
      additions,
      deletions,
      truncated,
    };
  };
}

export function parseToolDiffLines(diff: string, numbered = false): ToolDiffLine[] {
  const state: DiffLineCounterState = { oldLine: null, newLine: null };
  return diff.replace(/\r\n/g, "\n").split("\n").map((line) => parseSingleToolDiffLine(line, numbered, state));
}
