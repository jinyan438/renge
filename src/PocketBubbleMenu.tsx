import { useEffect, useRef, useState, type ReactNode } from "react";
import { MessageSquareQuote, Pencil, RefreshCw, Star, Trash2, Undo2, X } from "lucide-react";
import type { PocketMessage } from "./pocketPhoneState";
import { isTransferRecord, type PocketBubbleChange } from "./pocketWechatActions";

export function PocketBubbleContent({ children, onOpen }: { children: ReactNode; onOpen: () => void }) {
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const opened = useRef(false);
  function cancel() {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  }
  useEffect(() => cancel, []);
  return <div className="pocket-bubble-content" tabIndex={0} aria-haspopup="dialog"
    onKeyDown={event => {
      if (event.target === event.currentTarget && (event.key === "Enter" || event.key === "ContextMenu" || event.shiftKey && event.key === "F10")) {
        event.preventDefault(); onOpen();
      }
    }}
    onContextMenu={event => { event.preventDefault(); event.stopPropagation(); cancel(); onOpen(); }}
    onPointerDown={event => {
      cancel(); opened.current = false;
      if (event.button !== 0 || !event.isPrimary || (event.target as Element).closest('[role="dialog"]')) return;
      press.current = { x: event.clientX, y: event.clientY, timer: setTimeout(() => {
        opened.current = true;
        window.getSelection()?.removeAllRanges();
        onOpen();
      }, 500) };
    }}
    onPointerMove={event => {
      if (press.current && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 9) cancel();
    }}
    onPointerUp={cancel} onPointerCancel={cancel} onPointerLeave={cancel}
    onClickCapture={event => { if (opened.current) { event.stopPropagation(); event.preventDefault(); opened.current = false; } }}
  >{children}</div>;
}

export function PocketBubbleMenu({ message, content, busy, favorite, onFavorite, onChange, onQuote, onRegenerate, onClose }: {
  message: PocketMessage; content: string; busy: boolean; favorite: boolean;
  onFavorite: () => void; onChange: (change: PocketBubbleChange) => void;
  onQuote: () => void; onRegenerate?: () => void; onClose: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(content);
  const ref = useRef<HTMLDivElement>(null);
  const transfer = isTransferRecord(message);
  const pending = message.attachment?.kind === "transfer" && message.attachment.status === "pending";
  useEffect(() => {
    const previous = document.activeElement;
    return () => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  useEffect(() => { ref.current?.querySelector<HTMLElement>(editing ? "textarea" : "button:enabled")?.focus(); }, [editing]);
  return <div className="pocket-sheet-backdrop" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="pocket-sheet pocket-bubble-menu pocket-scroll" ref={ref} role="dialog" aria-modal="true" aria-label="消息操作"
      onKeyDown={event => {
        if (event.key === "Escape") { event.preventDefault(); onClose(); }
        if (event.key !== "Tab") return;
        const elements = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button:enabled, textarea"));
        if (event.shiftKey && event.target === elements[0]) { event.preventDefault(); elements.at(-1)?.focus(); }
        else if (!event.shiftKey && event.target === elements.at(-1)) { event.preventDefault(); elements[0]?.focus(); }
      }}>
      <header><strong>{editing ? "编辑文本" : content}</strong><button type="button" aria-label="关闭消息操作" onClick={onClose}><X size={17} /></button></header>
      {editing ? <form className="pocket-field" onSubmit={event => { event.preventDefault(); if (text.trim()) onChange({ kind: "edit", text }); }}>
        <textarea aria-label="编辑文本" rows={4} value={text} onChange={event => setText(event.target.value)} />
        <button className="pocket-primary" disabled={busy || !text.trim()} type="submit">保存</button>
      </form> : <div className="pocket-bubble-actions">
        {!message.recalled && <>
          <button type="button" onClick={onQuote}><MessageSquareQuote />引用回复</button>
          <button type="button" onClick={onFavorite}><Star fill={favorite ? "currentColor" : "none"} />{favorite ? "取消收藏" : "加入收藏"}</button>
          {!message.attachment && !transfer && <button type="button" disabled={busy} onClick={() => setEditing(true)}><Pencil />编辑文本</button>}
          {onRegenerate && <button type="button" disabled={busy} onClick={onRegenerate}><RefreshCw />重说</button>}
          {message.role === "user" && !transfer && message.attachment?.kind !== "call" && <button type="button" disabled={busy} onClick={() => onChange({ kind: "recall" })}><Undo2 />撤回</button>}
        </>}
        <button type="button" className="is-danger" disabled={busy || pending} title={pending ? "待处理的转账不能删除" : undefined} onClick={() => onChange({ kind: "delete" })}><Trash2 />删除</button>
      </div>}
    </div>
  </div>;
}
