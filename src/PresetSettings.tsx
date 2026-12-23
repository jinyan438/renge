import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Braces, Check, ChevronDown, ChevronLeft, Copy, Download, Expand, Folder, ListFilter,
  Pencil, Plus, Shrink, Star, Trash2, X,
} from "lucide-react";
import { PresetPromptList } from "./PresetPromptList";
import { SettingsActions, SettingsDialog, SettingsPicker, SettingsSearch } from "./SettingsControls";
import {
  canAddFavoriteChatPresetPrompt, chatPresetPromptsMatch,
  type ChatPreset, type ChatPresetPrompt, type FavoriteChatPresetPrompt,
} from "./presetUtils";

type Props = {
  preset: ChatPreset;
  presets: ChatPreset[];
  applied: boolean;
  selected?: ChatPresetPrompt;
  favorites: FavoriteChatPresetPrompt[];
  onApply: (enabled: boolean) => void;
  onSwitch: (id: string) => void;
  onUpdate: (patch: Partial<ChatPreset>) => void;
  onExport: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onAdd: () => void;
  onSelect: (id: string) => void;
  onChange: (id: string, patch: Partial<ChatPresetPrompt>) => void;
  onMove: (id: string, index: number) => void;
  onRemove: (id: string) => void;
  onFavorite: () => void;
  onUnfavorite: (id: string) => void;
  onInsert: (favorite: FavoriteChatPresetPrompt) => void;
  onRestore: (id: string) => void;
};

function cover(index: number) {
  return (
    <svg className="preset-cover" viewBox="0 0 54 48" aria-hidden="true"
      style={{ filter: `hue-rotate(${[0, -55, 36, 128, 160, -24][index % 6]}deg)` }}>
      <path fill="#c6ccff" d="M0 0h54v48H0z" />
      <path fill="#dcdcff" d="M0 14 54 5v43H0Z" />
      <path fill="#ffe3e7" d="M0 21 54 10v38H0Z" />
      <circle cx="36" cy="15" r="7" fill="#fffaf4" />
      <path fill="#aba7ef" d="m0 25 9-4 8 3 11-5 6 3 12-5 8 2v29H0" />
      <path fill="#7478dc" d="m0 19 8 4 8-1 9 6 17-3 12-6v29H0" />
      <path fill="#515cc5" d="m0 27 14 2 11 4 10-5 9-2 10-6v28H0" />
      <path fill="#a2afff" d="M0 32h46l-12 2 10 2-12 2-5 10H0" />
      <path fill="#6879de" d="m0 33 28 2-12 2 19 1v10H0" />
      <path fill="#353d9d" d="M0 28l4 2 1-5 3 7 2-4 2 5 13 4 9 3 8-4 10-3 2-7v22H0" />
      <path fill="#202c80" d="m0 36 7 1 2-6 4 7 2-4 2 6 7 3 19-2 4-4 2-5 3 5 2-7v18H0" />
    </svg>
  );
}

function renderPrompt(text: string): ReactNode {
  return text.split(/(\{\{[^{}\r\n]+\}\}|^#{1,6} [^\r\n]+)/gm).map((part, i) => {
    if (i % 2 === 0) return part;
    return part.startsWith("#") ? <b key={i}>{part}</b> : <mark key={i}>{part}</mark>;
  });
}

function PromptContent({ prompt, update, expanded, onExpand }: {
  prompt: ChatPresetPrompt; update: (content: string) => void; expanded: boolean; onExpand: () => void;
}) {
  const text = useRef<HTMLTextAreaElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const [copyStatus, setCopyStatus] = useState("");
  const formatted = useMemo(() => renderPrompt(prompt.content), [prompt.content]);
  function syncPreview() {
    if (preview.current && text.current) preview.current.scrollTop = text.current.scrollTop;
  }
  useLayoutEffect(syncPreview, [formatted, expanded]);

  async function copyContent() {
    try {
      await navigator.clipboard.writeText(prompt.content);
      setCopyStatus("已复制");
    } catch {
      text.current?.select();
      setCopyStatus("已选中，请手动复制");
    }
  }

  function insert(variable: string) {
    const input = text.current!;
    const start = input.selectionStart;
    update(prompt.content.slice(0, start) + variable + prompt.content.slice(input.selectionEnd));
    input.ownerDocument.defaultView?.requestAnimationFrame(() => {
      if (!input.isConnected) return;
      input.focus();
      input.setSelectionRange(start + variable.length, start + variable.length);
    });
  }

  return (
    <div className="preset-writing">
      <header>
        <span>提示词内容</span>
        <button type="button" className="settings-icon" aria-label="复制内容" title="复制内容" onClick={copyContent}>
          <Copy size={15} />
        </button>
        <button type="button" className="settings-icon" aria-label={expanded ? "退出专注编辑" : "专注编辑"}
          title={expanded ? "退出专注编辑" : "专注编辑"} onClick={onExpand}>
          {expanded ? <Shrink size={16} /> : <Expand size={16} />}
        </button>
      </header>
      <div className="preset-paper">
        <div className="preset-text">
          <textarea ref={text} className="preset-prompt-content" aria-label="提示词内容" value={prompt.content}
            spellCheck={false} onScroll={syncPreview} onBlur={syncPreview}
            placeholder={prompt.marker ? "这是酒馆占位模块，通常不需要内容。" : "输入要注入会话的提示词"}
            onChange={event => { setCopyStatus(""); update(event.target.value); }} />
          <div ref={preview} className="preset-highlight" aria-hidden="true">{formatted}</div>
        </div>
        <footer>
          <SettingsActions label="插入变量" trigger={<><Braces size={15} />插入变量<ChevronDown size={13} /></>}
            actions={["char", "user", "persona", "description", "lastUserMessage"].map(key => ({
              label: `{{${key}}}`, icon: Braces, run: () => insert(`{{${key}}}`),
            }))} />
          <span role="status">{copyStatus}</span><span>{prompt.content.length} 字</span>
        </footer>
      </div>
    </div>
  );
}

export function PresetSettings(props: Props) {
  const { preset, selected, onChange, favorites } = props;
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [shelf, setShelf] = useState<"收藏模块" | "备用模块" | null>(null);
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("全部");
  const nameInput = useRef<HTMLInputElement>(null);
  const options = props.presets.map((p, index) => ({
    id: p.id, name: p.name || "未命名预设", icon: cover(index),
    info: `${p.sourceFormat === "sillytavern" ? "SillyTavern" : "Renge"} · ${p.prompts.length} 个模块`,
  }));
  const active = options.find(option => option.id === preset.id)!;
  const source = preset.sourceFormat === "sillytavern" ? "SillyTavern" : "Renge";
  const enabled = preset.prompts.filter(p => p.enabled).length;
  const favorite = selected && favorites.some(entry => chatPresetPromptsMatch(entry.prompt, selected));
  const copyName = `${selected?.name ?? ""} 副本`;
  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term && filter === "全部") return preset.prompts;
    return preset.prompts.filter(p => p.name.toLowerCase().includes(term)
      && (filter === "全部" || p.enabled === (filter === "已启用")));
  }, [preset.prompts, query, filter]);

  function openAddedPrompt(add: () => void) {
    add();
    setQuery("");
    setFilter("全部");
    setShelf(null);
    setEditing(true);
  }

  const savedModules = (
    <section className="preset-favorite-prompts">
      <h3><Star size={16} />收藏模块 <small>{favorites.length}</small></h3>
      {!favorites.length && <p>暂无收藏模块</p>}
      {favorites.map(entry => {
        const added = preset.prompts.some(p => chatPresetPromptsMatch(p, entry.prompt));
        const canAdd = canAddFavoriteChatPresetPrompt(preset, entry.prompt);
        return (
          <div className="preset-favorite-item" key={entry.id}>
            <button type="button" disabled={!canAdd} onClick={() => openAddedPrompt(() => props.onInsert(entry))}
              title={added ? "已添加" : canAdd ? entry.prompt.name : "当前预设已有相同标识的占位或主提示模块"}>
              <span>{entry.prompt.name}</span>
              {!canAdd && <small>{added ? "已添加" : "标识冲突"}</small>}
              {added ? <Check size={15} /> : <Plus size={15} />}
            </button>
            <button type="button" className="settings-icon" aria-label={`取消收藏 ${entry.prompt.name}`}
              title="取消收藏，不影响已添加的模块" onClick={() => props.onUnfavorite(entry.id)}><X size={14} /></button>
          </div>
        );
      })}
    </section>
  );
  const spareModules = (
    <section>
      <h3><Folder size={16} />备用模块 <small>{preset.backupPrompts.length}</small></h3>
      {!preset.backupPrompts.length && <p>暂无备用模块</p>}
      {preset.backupPrompts.map(p => (
        <div key={p.identifier} className="preset-favorite-item">
          <button type="button" title={p.name} onClick={() => openAddedPrompt(() => props.onRestore(p.identifier))}>
            <span>{p.name}</span><Plus size={15} />
          </button>
        </div>
      ))}
    </section>
  );
  return (
    <section className={`preset-editor ${editing && selected ? "is-editing" : ""} ${expanded ? "is-expanded" : ""}`}
      onKeyDown={e => { if (e.key === "Escape" && !e.currentTarget.querySelector("dialog[open]")) setExpanded(false); }}>
      <header className="settings-identity preset-editor-heading">
        <SettingsPicker label="预设" options={options} className="preset-list-panel" onSelect={props.onSwitch}
          active={{ ...active, info: `${source} · 已启用 ${enabled} / ${preset.prompts.length} · ${preset.regexScripts.length} 条正则` }} />
        <label className="settings-switch">
          应用到当前会话
          <input type="checkbox" checked={props.applied} onChange={event => props.onApply(event.target.checked)} />
        </label>
        <SettingsActions label="预设操作" actions={[
          { label: "重命名", icon: Pencil, run: () => setNameDraft(preset.name) },
          { label: "导出预设", icon: Download, run: props.onExport },
          { label: "另存副本", icon: Copy, run: props.onDuplicate },
          { label: "删除预设", icon: Trash2, run: props.onDelete, confirm: `将删除「${active.name}」及其中的模块。` },
        ]} />
      </header>
      {nameDraft !== null && (
        <SettingsDialog title="重命名预设" onDismiss={() => setNameDraft(null)}>
          <form onSubmit={event => {
            event.preventDefault();
            if (nameDraft.trim()) { props.onUpdate({ name: nameDraft.trim() }); setNameDraft(null); }
          }}>
            <label className="field"><span>预设名称</span>
              <input autoFocus value={nameDraft} onChange={e => setNameDraft(e.target.value)} />
            </label>
            {preset.sourceFileName && <p>来源 · {preset.sourceFileName}</p>}
            <footer><button type="submit" className="small-action" disabled={!nameDraft.trim()}>确定</button></footer>
          </form>
        </SettingsDialog>
      )}
      <div className="preset-prompt-workspace">
        <section className="preset-modules">
          <header>
            <h3>提示词模块 <small>{matches.length}</small></h3>
            <button type="button" className="settings-icon" aria-label="添加模块" title="添加模块"
              onClick={() => openAddedPrompt(props.onAdd)}><Plus size={17} /></button>
          </header>
          <SettingsSearch label="搜索模块" value={query} onChange={setQuery}>
            <label className={`preset-filter ${filter !== "全部" ? "active" : ""}`} title={filter}>
              <ListFilter size={17} />
              <select value={filter} aria-label="筛选模块" onChange={event => setFilter(event.target.value)}>
                <option>全部</option><option>已启用</option><option>未启用</option>
              </select>
            </label>
          </SettingsSearch>
          <PresetPromptList prompts={matches} selectedIdentifier={selected?.identifier}
            filtered={matches !== preset.prompts}
            onSelect={id => { props.onSelect(id); setEditing(true); }}
            onToggle={(id, value) => onChange(id, { enabled: value })}
            onMove={props.onMove} />
          <footer>
            <button type="button" onClick={() => setShelf("收藏模块")}><Star size={16} />收藏模块</button>
            <button type="button" onClick={() => setShelf("备用模块")}><Folder size={16} />备用模块</button>
          </footer>
        </section>
        {selected ? (
          <section className="preset-prompt-editor">
            <div className="preset-mobile-head">
              <button type="button" onClick={() => { setEditing(false); setExpanded(false); }}><ChevronLeft size={19} />模块列表</button>
              <label className="settings-switch">启用
                <input type="checkbox" checked={selected.enabled} onChange={e => onChange(selected.identifier, { enabled: e.target.checked })} />
              </label>
            </div>
            <div className="preset-prompt-editor-title">
              <input ref={nameInput} aria-label="模块名称" value={selected.name} placeholder="模块名称"
                onChange={event => onChange(selected.identifier, { name: event.target.value })} />
              <button type="button" className="settings-icon" aria-label="修改模块名称" onClick={() => nameInput.current?.select()}>
                <Pencil size={15} />
              </button>
              <button type="button" className="settings-icon preset-favorite-action" aria-pressed={Boolean(favorite)}
                aria-label={favorite ? "取消收藏" : "收藏模块"} title={favorite ? "取消收藏" : "收藏当前模块，供所有预设添加"}
                onClick={props.onFavorite}>
                <Star size={18} fill={favorite ? "currentColor" : "none"} />
              </button>
              <SettingsActions label="模块操作" actions={[
                { label: "复制模块", icon: Copy, run: () => openAddedPrompt(() => {
                  const next = { ...selected, identifier: crypto.randomUUID(), name: copyName };
                  props.onUpdate({ prompts: [...preset.prompts, next] });
                  props.onSelect(next.identifier);
                }), disabled: !canAddFavoriteChatPresetPrompt(preset, { ...selected, name: copyName }) },
                { label: "移至备用", icon: Folder, run: () => {
                  props.onUpdate({ prompts: preset.prompts.filter(p => p !== selected),
                    backupPrompts: [...preset.backupPrompts, selected] });
                  setEditing(false); setExpanded(false);
                }, disabled: preset.backupPrompts.some(p => p.identifier === selected.identifier) },
                { label: "删除模块", icon: Trash2, confirm: `将从预设中删除「${selected.name}」。`,
                  run: () => { props.onRemove(selected.identifier); setEditing(false); setExpanded(false); } },
              ]} />
            </div>
            <div className="preset-prompt-fields-row">
              <label className="field"><span>角色</span>
                <select value={selected.role} onChange={e => onChange(selected.identifier, { role: e.target.value as ChatPresetPrompt["role"] })}>
                  <option value="system">System</option><option value="user">User</option><option value="assistant">Assistant</option>
                </select>
              </label>
              <label className="field"><span>位置</span>
                <select value={selected.injectionPosition} onChange={e => onChange(selected.identifier, { injectionPosition: Number(e.target.value) as 0 | 1 | 2 })}>
                  <option value={0}>相对注入</option><option value={1}>相对注入（兼容）</option><option value={2}>聊天中注入</option>
                </select>
              </label>
              <label className="field"><span>深度</span>
                <input type="number" min="0" value={selected.injectionDepth}
                  onChange={event => onChange(selected.identifier, { injectionDepth: Math.max(0, Number(event.target.value)) })} />
              </label>
            </div>
            <PromptContent key={selected.identifier} prompt={selected} expanded={expanded} onExpand={() => setExpanded(!expanded)}
              update={content => onChange(selected.identifier, { content })} />
          </section>
        ) : (
          <div className="preset-empty-state">
            <p>当前预设没有提示词模块</p>
            <button className="small-action" type="button" onClick={() => openAddedPrompt(props.onAdd)}><Plus size={16} />添加模块</button>
          </div>
        )}
        <aside className="preset-library">{savedModules}{spareModules}</aside>
      </div>
      {shelf && (
        <SettingsDialog title={shelf} onDismiss={() => setShelf(null)}>
          <div className="preset-library-content">{shelf === "收藏模块" ? savedModules : spareModules}</div>
        </SettingsDialog>
      )}
    </section>
  );
}
