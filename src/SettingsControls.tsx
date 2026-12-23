import { Check, ChevronDown, List, MoreHorizontal, Search, Trash2, X, type LucideIcon } from "lucide-react";
import { createContext, useContext, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

const themes = ["自动", "浅色", "深色"];
const colors = ["#5059dc", "#2267cf", "#087e75", "#ab561b", "#b7396c", "#6841b6", "#374055"];
const densities = ["精简", "标准", "宽松"];
const storageKey = "renge.settings.appearance";
const defaults = { theme: 0, color: 0, density: 1 };
type Appearance = typeof defaults;

function loadAppearance(): Appearance {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (saved && [saved.theme, saved.color, saved.density].every(Number.isInteger)
      && themes[saved.theme] && colors[saved.color] && densities[saved.density]) {
      return { theme: saved.theme, color: saved.color, density: saved.density };
    }
  } catch { /* Storage may be unavailable in an embedded window. */ }
  return defaults;
}

const AppearanceContext = createContext<{ value: Appearance; update: (patch: Partial<Appearance>) => void } | null>(null);

export function SettingsBody({ children }: { children: ReactNode }) {
  const [value, setValue] = useState(loadAppearance);
  function update(patch: Partial<Appearance>) {
    const next = { ...value, ...patch };
    setValue(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Keep this session's choice. */ }
  }
  return (
    <AppearanceContext.Provider value={{ value, update }}>
      <div className="settings-window-body" style={{
        colorScheme: ["light dark", "light", "dark"][value.theme],
        "--settings-accent": colors[value.color],
        "--settings-row": ["34px", "40px", "48px"][value.density],
      } as CSSProperties}>
        {children}
      </div>
    </AppearanceContext.Provider>
  );
}

export function SettingsAppearance() {
  const { value, update } = useContext(AppearanceContext)!;
  return (
    <section className="settings-appearance">
      <h2>设置窗口外观</h2>
      <div className="settings-themes">
        {themes.map((label, i) => (
          <button key={label} type="button" aria-pressed={value.theme === i} onClick={() => update({ theme: i })}>
            <span className="settings-theme-preview" style={{ colorScheme: ["light dark", "light", "dark"][i] }}>
              <span /><span /><span />
            </span>
            {label}
          </button>
        ))}
      </div>
      <div className="settings-appearance-row">
        强调色
        <div className="settings-swatches">
          {colors.map((color, i) => (
            <button type="button" key={color} style={{ background: color }} aria-pressed={i === value.color}
              aria-label={["靛蓝", "蓝色", "松绿", "琥珀", "玫红", "紫色", "墨灰"][i]} onClick={() => update({ color: i })}>
              {i === value.color && <Check size={16} />}
            </button>
          ))}
        </div>
      </div>
      <div className="settings-appearance-row">
        列表密度
        <div className="settings-segments">
          {densities.map((label, i) => (
            <button key={label} type="button" aria-pressed={value.density === i} onClick={() => update({ density: i })}>
              {label}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

export function SettingsDialog({ title, children, onDismiss, className = "" }: {
  title: string; children: ReactNode; onDismiss: () => void; className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className={`settings-dialog ${className}`} aria-label={title}
      onCancel={onDismiss} onClick={event => { if (event.target === event.currentTarget) onDismiss(); }}>
      <div className="settings-sheet">
        <header>
          <h2>{title}</h2>
          <button className="settings-icon" type="button" aria-label="关闭" onClick={onDismiss}><X size={18} /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

type Action = { label: string; icon: LucideIcon; run: () => void; confirm?: string; disabled?: boolean };

export function SettingsDelete({ label, name, remove }: { label: string; name: string; remove: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="settings-icon" title={label} aria-label={label} onClick={() => setOpen(true)}>
        <Trash2 size={16} />
      </button>
      {open && (
        <SettingsDialog title={`${label}？`} className="settings-actions" onDismiss={() => setOpen(false)}>
          <p>将删除「{name || "未命名"}」。</p>
          <footer>
            <button type="button" className="ghost-action" onClick={() => setOpen(false)}>取消</button>
            <button type="button" className="danger-action" onClick={() => { setOpen(false); remove(); }}>确认删除</button>
          </footer>
        </SettingsDialog>
      )}
    </>
  );
}

export function SettingsActions({ label, actions, trigger }: {
  label: string; actions: Action[]; trigger?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState<number | null>(null);
  const pending = confirming === null ? null : actions[confirming];
  const dismiss = () => { setOpen(false); setConfirming(null); };
  function run(action: Action) {
    dismiss();
    action.run();
  }
  return (
    <>
      <button type="button" className={trigger ? "settings-link" : "settings-icon"} aria-label={label}
        title={label} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {trigger || <MoreHorizontal size={19} />}
      </button>
      {open && (
        <SettingsDialog title={pending ? `${pending.label}？` : label} onDismiss={dismiss} className="settings-actions">
          {pending ? (
            <>
              <p>{pending.confirm}</p>
              <footer>
                <button type="button" className="ghost-action" onClick={dismiss}>取消</button>
                <button type="button" className="danger-action" onClick={() => run(pending)}>{pending.label}</button>
              </footer>
            </>
          ) : (
            <div className="settings-options">
              {actions.map(({ label: text, icon: Icon, confirm, disabled }, i) => (
                <button type="button" key={text} className={confirm ? "is-danger" : ""} disabled={disabled}
                  onClick={() => confirm ? setConfirming(i) : run(actions[i])}>
                  <Icon size={16} />{text}
                </button>
              ))}
            </div>
          )}
        </SettingsDialog>
      )}
    </>
  );
}

export function SettingsSearch({ label, value, onChange, children }: {
  label: string; value: string; onChange: (value: string) => void; children?: ReactNode;
}) {
  return (
    <div className="settings-search">
      <Search size={16} />
      <input type="search" placeholder={label} aria-label={label} value={value} onChange={e => onChange(e.target.value)} />
      {children}
    </div>
  );
}

type Choice = { id: string; name: string; info: string; icon: ReactNode };

export function SettingsPicker({ label, active, options, onSelect, className }: {
  label: string; active: Choice; options: Choice[]; onSelect: (id: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const matches = options.filter(option =>
    (option.name + " " + option.info).toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <>
      <button type="button" className="settings-picker" aria-label={`切换${label}`} title={active.name}
        aria-haspopup="dialog" onClick={() => { setQuery(""); setOpen(true); }}>
        {active.icon}
        <span className="settings-picker-copy">
          <strong><span>{active.name}</span><ChevronDown size={16} /></strong>
          <small>{active.info}</small>
        </span>
      </button>
      {open && (
        <SettingsDialog title={`切换${label}`} className={className} onDismiss={() => setOpen(false)}>
          <SettingsSearch label={`搜索${label}`} value={query} onChange={setQuery} />
          <div className="settings-options">
            {matches.map(option => (
              <button type="button" className="settings-choice" key={option.id} aria-pressed={option.id === active.id}
                onClick={() => { onSelect(option.id); setOpen(false); }}>
                {option.icon}
                <span className="settings-picker-copy">
                  <strong>{option.name}</strong>
                  <small>{option.info}</small>
                </span>
                {option.id === active.id && <Check size={16} />}
              </button>
            ))}
            {!matches.length && <p>没有匹配的{label}</p>}
          </div>
        </SettingsDialog>
      )}
    </>
  );
}

// Keep the same list mounted in compact mode so its scroll and disclosure state survive editing.
export function SettingsDirectory({ label, name, children }: {
  label: string; name?: string; children: (onPick: () => void) => ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <div className={`settings-directory ${expanded ? "expanded" : ""}`}>
      <button type="button" className="settings-directory-toggle" ref={trigger}
        aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <List size={17} /><strong>{name || label}</strong><span>{expanded ? "收起" : name && label}</span><ChevronDown size={16} />
      </button>
      {children(() => {
        setExpanded(false);
        if (expanded) trigger.current?.focus({ preventScroll: true });
      })}
    </div>
  );
}
