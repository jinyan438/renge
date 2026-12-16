import { useState, type FormEvent } from "react";
import { ChevronLeft, Globe, Plus, Search, Sparkles, Square, Trash2, X } from "lucide-react";
import type { PocketBrowserEntry } from "./pocketBrowserState";
import "./pocket-browser.css";

type Props = {
  ownerName: string;
  entries: PocketBrowserEntry[];
  pending: boolean;
  busy: boolean;
  error: string;
  onGenerate: () => void;
  onCancel: () => void;
  onAdd: (query: string, note: string) => void;
  onDelete: (id: string) => void;
  onClear: () => void;
  onExit: () => void;
};

function entryDate(entry: PocketBrowserEntry) {
  const date = new Date(entry.wechatTime || entry.createdAt);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
}

export function PocketBrowser(props: Props) {
  const [filter, setFilter] = useState("");
  const [adding, setAdding] = useState(false);
  const [draftQuery, setDraftQuery] = useState("");
  const [draftNote, setDraftNote] = useState("");
  const [localError, setLocalError] = useState("");

  const search = filter.trim().toLocaleLowerCase();
  const ordered = [...props.entries].reverse();
  const filtered = search
    ? ordered.filter(item => `${item.query}\n${item.note || ""}`.toLocaleLowerCase().includes(search))
    : ordered;

  function submitAdd(event: FormEvent) {
    event.preventDefault();
    try {
      props.onAdd(draftQuery, draftNote);
      setDraftQuery("");
      setDraftNote("");
      setAdding(false);
      setLocalError("");
    } catch (cause) {
      setLocalError(cause instanceof Error ? cause.message : "添加搜索记录失败。");
    }
  }

  return (
    <div className="pocket-browser">
      <header className="pocket-browser-header">
        <button type="button" aria-label="返回手机桌面" onClick={props.onExit}>
          <ChevronLeft size={20} />返回
        </button>
        <strong>浏览器</strong>
        <button
          type="button"
          aria-label="生成搜索记录"
          title="生成 ta 的私密搜索记录"
          disabled={props.busy}
          aria-busy={props.pending}
          onClick={props.onGenerate}
        >
          <Sparkles size={18} />
        </button>
      </header>

      {props.pending && (
        <div className="pocket-browser-progress" role="status">
          <span>正在翻看 {props.ownerName} 的搜索记录…</span>
          <button type="button" aria-label="停止生成搜索记录" onClick={props.onCancel}>
            <Square size={12} />停止
          </button>
        </div>
      )}

      {(props.error || localError) && <p className="pocket-browser-error" role="alert">{props.error || localError}</p>}

      <div className="pocket-browser-body pocket-scroll">
        <div className="pocket-browser-bar">
          <label className="pocket-browser-search">
            <Search size={15} />
            <input
              aria-label="筛选搜索记录"
              placeholder="搜索历史记录…"
              value={filter}
              onChange={event => setFilter(event.target.value)}
            />
            {filter && (
              <button type="button" aria-label="清空筛选" onClick={() => setFilter("")}>
                <X size={13} />
              </button>
            )}
          </label>
          <button
            type="button"
            className="pocket-browser-add-btn"
            aria-label="手动添加搜索记录"
            title="手动添加搜索记录"
            onClick={() => { setAdding(prev => !prev); setLocalError(""); }}
          >
            <Plus size={16} />
          </button>
        </div>

        {adding && (
          <form className="pocket-browser-add-form" onSubmit={submitAdd}>
            <input
              aria-label="搜索词条"
              maxLength={120}
              placeholder="输入搜索词条，例如：怎么哄生气的对象"
              value={draftQuery}
              onChange={event => setDraftQuery(event.target.value)}
              autoFocus
            />
            <input
              aria-label="点开的页面或备注"
              maxLength={200}
              placeholder="浏览页面标题或备注（可选）"
              value={draftNote}
              onChange={event => setDraftNote(event.target.value)}
            />
            <div>
              <button type="button" onClick={() => { setAdding(false); setLocalError(""); }}>取消</button>
              <button type="submit" className="pocket-primary" disabled={!draftQuery.trim()}>添加</button>
            </div>
          </form>
        )}

        <div className="pocket-browser-list-head">
          <span>最近搜索 · {filtered.length}</span>
          {props.entries.length > 0 && (
            <button type="button" onClick={props.onClear}>清空记录</button>
          )}
        </div>

        {filtered.length > 0 ? (
          <ul className="pocket-browser-list">
            {filtered.map(entry => (
              <li className="pocket-browser-item" key={entry.id}>
                <div className="pocket-browser-item-main">
                  <span className="pocket-browser-item-icon"><Search size={13} /></span>
                  <div className="pocket-browser-item-copy">
                    <strong>{entry.query}</strong>
                    {entry.note && <small>{entry.note}</small>}
                    <time>{entryDate(entry)}</time>
                  </div>
                </div>
                <button
                  type="button"
                  className="pocket-browser-delete"
                  aria-label={`删除搜索记录：${entry.query}`}
                  onClick={() => props.onDelete(entry.id)}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="pocket-browser-empty">
            <Globe size={32} />
            <p>{search ? "没有找到匹配的搜索记录" : `${props.ownerName} 的浏览器历史还是空的`}</p>
            {!search && (
              <button type="button" className="pocket-primary" disabled={props.busy} onClick={props.onGenerate}>
                <Sparkles size={14} />看看 ta 最近搜了什么
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
