import { X } from "lucide-react";
import {
  countSelectedRewriteUnits,
  formatRewriteScoreStats,
  formatRewriteTierCounts,
  REWRITE_TIER_LABELS,
  REWRITE_TIER_ORDER,
  type BubbleRewriteState,
  type RewriteScoreTier,
} from "./bubbleRewriteUtils";

export function ChatBubbleRewriteBar({
  state,
  disabled,
  hasOriginalContent,
  onScore,
  onFullRewrite,
  onPartialRewrite,
  onRestore,
  onToggleTier,
  onClose,
}: {
  state: BubbleRewriteState;
  disabled: boolean;
  hasOriginalContent: boolean;
  onScore: () => void;
  onFullRewrite: () => void;
  onPartialRewrite: () => void;
  onRestore: () => void;
  onToggleTier: (tier: RewriteScoreTier) => void;
  onClose: () => void;
}) {
  const busy = disabled || state.scoring || state.rewriting !== null;
  const scoreResult = state.scoreResult;
  const selectedUnitCount = scoreResult
    ? countSelectedRewriteUnits(scoreResult.units, state.selectedTiers)
    : 0;
  const canPartialRewrite = !busy && Boolean(scoreResult) && selectedUnitCount > 0;
  const canRestore = !busy && (hasOriginalContent || Boolean(scoreResult));

  return (
    <div
      className="chat-rewrite-bar"
      role="region"
      aria-label="改写工具栏"
      onClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.stopPropagation()}
    >
      <div className="chat-rewrite-bar-top">
        <div className="chat-rewrite-bar-actions">
          <button
            type="button"
            className="chat-rewrite-btn is-primary"
            disabled={busy}
            onClick={onScore}
          >
            {state.scoring ? "打分中..." : "打分"}
          </button>
          <button
            type="button"
            className="chat-rewrite-btn"
            disabled={busy}
            onClick={onFullRewrite}
          >
            {state.rewriting === "full" ? "全文改写中..." : "全文改写"}
          </button>
          <button
            type="button"
            className="chat-rewrite-btn"
            disabled={!canPartialRewrite}
            onClick={onPartialRewrite}
          >
            {state.rewriting === "partial" ? "局部改写中..." : "局部改写"}
          </button>
          <button
            type="button"
            className="chat-rewrite-btn"
            disabled={!canRestore}
            onClick={onRestore}
          >
            还原原文
          </button>
        </div>

        <div className="chat-rewrite-bar-meta">
          {scoreResult && (
            <span className="chat-rewrite-stats">
              {formatRewriteScoreStats(scoreResult.summary)}
            </span>
          )}
          <button
            type="button"
            className="chat-rewrite-close"
            aria-label="收起改写菜单"
            onClick={onClose}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {scoreResult && (
        <div className="chat-rewrite-bar-tiers">
          {REWRITE_TIER_ORDER.map((tier) => {
            const isSelected = state.selectedTiers.includes(tier);
            return (
              <button
                key={tier}
                type="button"
                aria-pressed={isSelected}
                className={`chat-rewrite-tier is-${tier}${isSelected ? " is-selected" : ""}`}
                disabled={busy}
                onClick={() => onToggleTier(tier)}
              >
                {REWRITE_TIER_LABELS[tier]}
              </button>
            );
          })}
          <span className="chat-rewrite-tier-counts">
            {formatRewriteTierCounts(scoreResult.summary)}
          </span>
        </div>
      )}

      {state.error && (
        <div className="chat-rewrite-error" role="status">
          {state.error}
        </div>
      )}
    </div>
  );
}
