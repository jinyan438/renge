import {
  cloneElement,
  createElement,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";

export type RewriteScoreTier = "clean" | "normal" | "cliche";
export type RewriteUnitTier = RewriteScoreTier | "na";

export type RewriteScoredUnit = {
  index: number;
  partIndex: number;
  para: number;
  start: number;
  end: number;
  text: string;
  rawText: string;
  score: number | null;
  tier: RewriteUnitTier;
  reused?: boolean;
};

export type RewriteScoreSummary = {
  total: number;
  clean: number;
  normal: number;
  cliche: number;
  na: number;
  reused: number;
  computed: number;
  meanScore: number | null;
  elapsedMs: number;
};

export type RewriteScoreResult = {
  sourceText: string;
  units: RewriteScoredUnit[];
  summary: RewriteScoreSummary;
};

export type BubbleRewriteState = {
  open: boolean;
  scoring: boolean;
  rewriting: "full" | "partial" | null;
  selectedTiers: RewriteScoreTier[];
  scoreResult: RewriteScoreResult | null;
  error: string;
};

export type ScoreHighlightCursor = {
  nextUnitIndex: number;
};

export type BubbleScoreHighlightConfig = {
  units: RewriteScoredUnit[];
  selectedTiers: RewriteScoreTier[];
  transformUnitText?: (text: string) => string;
  startUnitIndex?: number;
  cursorRef?: ScoreHighlightCursor;
};

export const REWRITE_TIER_ORDER: RewriteScoreTier[] = ["clean", "normal", "cliche"];

export const REWRITE_TIER_LABELS: Record<RewriteScoreTier, string> = {
  clean: "< 0.20 · 干净",
  normal: "0.20–0.40 · 一般",
  cliche: "≥ 0.40 · 八股",
};

export const REWRITE_TIER_SHORT_LABELS: Record<RewriteScoreTier, string> = {
  clean: "干净",
  normal: "一般",
  cliche: "八股",
};

export function createInitialBubbleRewriteState(open = false): BubbleRewriteState {
  return {
    open,
    scoring: false,
    rewriting: null,
    selectedTiers: [],
    scoreResult: null,
    error: "",
  };
}

export function toggleRewriteTier(
  selected: RewriteScoreTier[],
  tier: RewriteScoreTier,
): RewriteScoreTier[] {
  const next = new Set(selected);
  if (next.has(tier)) {
    next.delete(tier);
  } else {
    next.add(tier);
  }
  return REWRITE_TIER_ORDER.filter((item) => next.has(item));
}

export function countSelectedRewriteUnits(
  units: RewriteScoredUnit[],
  selectedTiers: RewriteScoreTier[],
): number {
  if (selectedTiers.length === 0) return 0;
  const tierSet = new Set<RewriteUnitTier>(selectedTiers);
  let count = 0;
  for (const unit of units) {
    if (tierSet.has(unit.tier)) count += 1;
  }
  return count;
}

export function formatRewriteScoreStats(summary: RewriteScoreSummary): string {
  const meanLabel = summary.meanScore !== null && Number.isFinite(summary.meanScore)
    ? summary.meanScore.toFixed(3)
    : "-";
  return `${summary.total} 句 · 复用 ${summary.reused} 句、新算 ${summary.computed} 句 · 均分 ${meanLabel} · ${summary.elapsedMs} ms`;
}

export function formatRewriteTierCounts(summary: RewriteScoreSummary): string {
  return `干净 ${summary.clean} 句 / 一般 ${summary.normal} 句 / 八股 ${summary.cliche} 句`;
}

type TextLeaf = {
  id: number;
  text: string;
  start: number;
  end: number;
};

type HighlightRange = {
  start: number;
  end: number;
  unit: RewriteScoredUnit;
};

const SKIPPED_ELEMENT_TAGS = new Set(["code", "pre", "script", "style"]);

function shouldSkipElement(element: ReactElement): boolean {
  if (typeof element.type === "string" && SKIPPED_ELEMENT_TAGS.has(element.type.toLowerCase())) {
    return true;
  }
  const props = element.props as { className?: unknown } | null;
  if (props && typeof props.className === "string" && props.className.includes("tavern-placeholder")) {
    return true;
  }
  return false;
}

function stripSimpleMarkdownInline(text: string): string {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*/g, "")
    .replace(/__/g, "")
    .replace(/~~/g, "")
    .replace(/`/g, "")
    .replace(/\*/g, "")
    .replace(/_/g, "");
}

function toCompactString(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (!/\s/.test(ch)) out += ch;
  }
  return out;
}

function buildScoreMarkTitle(unit: RewriteScoredUnit): string {
  const scoreLabel = unit.score !== null && Number.isFinite(unit.score)
    ? unit.score.toFixed(3)
    : "NA";
  const tierLabel = unit.tier === "na" ? "未打分" : REWRITE_TIER_SHORT_LABELS[unit.tier];
  return `${scoreLabel} · ${tierLabel}`;
}

function renderMarkedSegment(
  segmentText: string,
  unit: RewriteScoredUnit,
  selectedTierSet: Set<RewriteScoreTier>,
  hasSelection: boolean,
  keyPrefix: string,
): ReactNode[] {
  const isSelected = unit.tier !== "na" && selectedTierSet.has(unit.tier);
  const selectionClass = hasSelection
    ? isSelected
      ? " is-selected"
      : " is-dimmed"
    : "";
  const className = `rewrite-score-mark is-${unit.tier}${selectionClass}`;
  const title = buildScoreMarkTitle(unit);

  const pieces = segmentText.split("\n");
  if (pieces.length === 1) {
    return [
      createElement(
        "mark",
        {
          key: keyPrefix,
          className,
          "data-rewrite-unit-index": unit.index,
          "data-rewrite-tier": unit.tier,
          title,
        },
        segmentText,
      ),
    ];
  }

  const out: ReactNode[] = [];
  for (let i = 0; i < pieces.length; i += 1) {
    if (i > 0) out.push("\n");
    if (!pieces[i]) continue;
    out.push(
      createElement(
        "mark",
        {
          key: `${keyPrefix}-${i}`,
          className,
          "data-rewrite-unit-index": unit.index,
          "data-rewrite-tier": unit.tier,
          title,
        },
        pieces[i],
      ),
    );
  }
  return out;
}

export function advanceScoreHighlightUnitIndex(
  text: string,
  units: RewriteScoredUnit[],
  startUnitIndex: number,
  transformUnitText?: (text: string) => string,
): number {
  if (!Array.isArray(units) || startUnitIndex >= units.length) return startUnitIndex;
  const compactText = toCompactString(stripSimpleMarkdownInline(text));
  if (!compactText) return startUnitIndex;

  let compactCursor = 0;
  let nextUnitIndex = startUnitIndex;

  for (let i = startUnitIndex; i < units.length; i += 1) {
    if (compactCursor >= compactText.length) break;
    const unit = units[i];
    const displayText = transformUnitText ? transformUnitText(unit.text) : unit.text;
    const strippedCompact = toCompactString(stripSimpleMarkdownInline(displayText));
    if (!strippedCompact) {
      nextUnitIndex = i + 1;
      continue;
    }

    const matchPos = compactText.indexOf(strippedCompact, compactCursor);
    if (matchPos >= 0) {
      compactCursor = matchPos + strippedCompact.length;
      nextUnitIndex = i + 1;
    }
  }

  return nextUnitIndex;
}

export function applyScoreHighlightsToReactNode(
  node: ReactNode,
  units: RewriteScoredUnit[],
  selectedTiers: RewriteScoreTier[],
  transformUnitText?: (text: string) => string,
  cursorRef?: ScoreHighlightCursor,
  startUnitIndexOverride?: number,
): ReactNode {
  if (!Array.isArray(units) || units.length === 0) return node;
  const startUnitIndex = startUnitIndexOverride ?? cursorRef?.nextUnitIndex ?? 0;
  if (startUnitIndex >= units.length) return node;

  const leaves: TextLeaf[] = [];
  let totalLength = 0;

  const collectLeaves = (current: ReactNode): void => {
    if (current === null || current === undefined || typeof current === "boolean") return;
    if (typeof current === "string" || typeof current === "number") {
      const text = String(current);
      if (!text) return;
      leaves.push({
        id: leaves.length,
        text,
        start: totalLength,
        end: totalLength + text.length,
      });
      totalLength += text.length;
      return;
    }
    if (Array.isArray(current)) {
      for (const child of current) collectLeaves(child);
      return;
    }
    if (isValidElement(current)) {
      if (shouldSkipElement(current)) return;
      const props = current.props as { children?: ReactNode } | null;
      if (props && "children" in props) {
        collectLeaves(props.children);
      }
    }
  };

  collectLeaves(node);
  if (leaves.length === 0) return node;

  let compactText = "";
  const compactToAbs: number[] = [];
  for (const leaf of leaves) {
    for (let i = 0; i < leaf.text.length; i += 1) {
      const ch = leaf.text[i];
      if (!/\s/.test(ch)) {
        compactText += ch;
        compactToAbs.push(leaf.start + i);
      }
    }
  }
  if (!compactText) return node;

  const ranges: HighlightRange[] = [];
  let compactCursor = 0;
  let nextUnitIndex = startUnitIndex;

  for (let i = startUnitIndex; i < units.length; i += 1) {
    if (compactCursor >= compactText.length) break;
    const unit = units[i];
    const displayText = transformUnitText ? transformUnitText(unit.text) : unit.text;
    const exactCompact = toCompactString(displayText);
    if (!exactCompact) {
      nextUnitIndex = i + 1;
      continue;
    }

    let matchPos = compactText.indexOf(exactCompact, compactCursor);
    let matchedLen = exactCompact.length;

    if (matchPos < 0) {
      const strippedCompact = toCompactString(stripSimpleMarkdownInline(displayText));
      if (strippedCompact) {
        matchPos = compactText.indexOf(strippedCompact, compactCursor);
        matchedLen = strippedCompact.length;
      }
    }

    if (matchPos < 0) {
      continue;
    }

    const absStart = compactToAbs[matchPos];
    const absEnd = compactToAbs[matchPos + matchedLen - 1] + 1;
    ranges.push({ start: absStart, end: absEnd, unit });
    compactCursor = matchPos + matchedLen;
    nextUnitIndex = i + 1;
  }

  if (cursorRef) {
    cursorRef.nextUnitIndex = nextUnitIndex;
  }
  if (ranges.length === 0) return node;

  const hasSelection = selectedTiers.length > 0;
  const selectedTierSet = new Set(selectedTiers);
  let leafIdx = 0;
  let rangeIdx = 0;

  const transformLeaf = (text: string, leafKey: string): ReactNode => {
    const leaf = leaves[leafIdx];
    leafIdx += 1;
    if (!leaf) return text;

    while (rangeIdx < ranges.length && ranges[rangeIdx].end <= leaf.start) {
      rangeIdx += 1;
    }

    if (rangeIdx >= ranges.length || ranges[rangeIdx].start >= leaf.end) {
      return text;
    }

    const pieces: ReactNode[] = [];
    let localPos = 0;
    let scanRangeIdx = rangeIdx;

    while (scanRangeIdx < ranges.length) {
      const range = ranges[scanRangeIdx];
      if (range.start >= leaf.end) break;

      const sliceStart = Math.max(0, range.start - leaf.start);
      const sliceEnd = Math.min(text.length, range.end - leaf.start);

      if (sliceStart > localPos) {
        pieces.push(text.slice(localPos, sliceStart));
      }
      if (sliceEnd > sliceStart) {
        pieces.push(
          ...renderMarkedSegment(
            text.slice(sliceStart, sliceEnd),
            range.unit,
            selectedTierSet,
            hasSelection,
            `${leafKey}-u${range.unit.index}-${sliceStart}`,
          ),
        );
      }
      localPos = Math.max(localPos, sliceEnd);

      if (range.end <= leaf.end) {
        scanRangeIdx += 1;
        rangeIdx = scanRangeIdx;
      } else {
        break;
      }
    }

    if (localPos < text.length) {
      pieces.push(text.slice(localPos));
    }
    return createElement(Fragment, { key: leafKey }, ...pieces);
  };

  const rewriteNode = (current: ReactNode, keyPath: string): ReactNode => {
    if (current === null || current === undefined || typeof current === "boolean") return current;
    if (typeof current === "string" || typeof current === "number") {
      const text = String(current);
      if (!text) return current;
      return transformLeaf(text, keyPath);
    }
    if (Array.isArray(current)) {
      return current.map((child, idx) => rewriteNode(child, `${keyPath}-${idx}`));
    }
    if (isValidElement(current)) {
      if (shouldSkipElement(current)) return current;
      const props = current.props as { children?: ReactNode } | null;
      if (!props || !("children" in props)) return current;
      const nextChildren = rewriteNode(props.children, `${keyPath}-c`);
      if (nextChildren === props.children) return current;
      return cloneElement(current, undefined, nextChildren);
    }
    return current;
  };

  return rewriteNode(node, "rw");
}
