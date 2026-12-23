import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, Check, ChevronDown, Link, Palette, RotateCcw, SlidersHorizontal, Smartphone } from "lucide-react";
import { normalizePocketAge, normalizePocketBirthday, POCKET_THEMES, POCKET_ZODIACS, zodiacFromBirthday, type PocketGender, type PocketSettings, type PocketUserProfileSettings, type PocketZodiac } from "./pocketPhoneState";
import { pocketIdleTiming } from "./pocketEmotionEngine";
import { POCKET_PROMPTS, type PocketPromptId, type PocketPromptOverrides } from "./pocketPhonePrompts";
import type { PocketProvider } from "./pocketPhoneChat";

function SettingsCard({ title, icon, children, open = false }: { title: string; icon: ReactNode; children: ReactNode; open?: boolean }) {
  return <details className="pocket-settings-card" open={open || undefined}>
    <summary>{icon}<strong>{title}</strong><ChevronDown size={16} /></summary>
    <div className="pocket-settings-card-body">{children}</div>
  </details>;
}

export function PocketPhoneSettings({ settings, promptOverrides, nickname, userUid, owner, providers, provider, modelId, canChat, onChange, onPromptChange, onExit }: {
  settings: PocketSettings; nickname: string; userUid: string; owner: boolean; providers: PocketProvider[];
  provider?: PocketProvider; modelId: string; canChat: boolean;
  promptOverrides: PocketPromptOverrides; onPromptChange: (prompts: PocketPromptOverrides) => string;
  onChange: (patch: Partial<PocketSettings>) => void; onExit: () => void;
}) {
  const [drafts, setDrafts] = useState<PocketPromptOverrides>({});
  const [feedback, setFeedback] = useState<Partial<Record<PocketPromptId, string>>>({});
  const savedUserProfile = settings.userProfile || {};
  const [birthdayDraft, setBirthdayDraft] = useState(savedUserProfile.birthday || "");
  useEffect(() => {
    setBirthdayDraft(savedUserProfile.birthday || "");
  }, [savedUserProfile.birthday]);
  const patchUserProfile = (patch: Partial<PocketUserProfileSettings>) => {
    const next: PocketUserProfileSettings = { ...savedUserProfile, uid: userUid, ...patch };
    onChange({ userProfile: next });
  };
  const overrides = promptOverrides;
  const { intervalMin, gaps } = pocketIdleTiming(settings.proactiveIntervalMin);
  function save(id: PocketPromptId, defaultText: string) {
    const text = drafts[id] ?? overrides[id] ?? defaultText;
    if (!text.trim()) { setFeedback(previous => ({ ...previous, [id]: "提示词不能为空。" })); return; }
    const next = { ...overrides };
    if (text === defaultText) delete next[id]; else next[id] = text;
    const warning = onPromptChange(next);
    setDrafts(previous => { const nextDrafts = { ...previous }; delete nextDrafts[id]; return nextDrafts; });
    setFeedback(previous => ({ ...previous, [id]: warning || "已全局保存，下次生成生效。" }));
  }
  function reset(id: PocketPromptId) {
    const next = { ...overrides }; delete next[id];
    const warning = onPromptChange(next);
    setDrafts(previous => { const nextDrafts = { ...previous }; delete nextDrafts[id]; return nextDrafts; });
    setFeedback(previous => ({ ...previous, [id]: warning || "已全局恢复默认。" }));
  }
  return <div className="pocket-settings pocket-scroll">
    <header className="pocket-settings-heading">
      <button type="button" onClick={onExit} aria-label="返回手机桌面"><ArrowLeft size={20} /></button>
      <h2>设置</h2>
      <button type="button" onClick={onExit} aria-label="完成手机设置"><Check size={20} /></button>
    </header>
    <div className="pocket-settings-section-title">操作</div>
    <SettingsCard title="手机" icon={<Smartphone size={20} />} open>
      <label className="pocket-settings-label" htmlFor="pocket-nickname">{owner ? "手机主人" : "我的昵称"}</label>
      {owner ? <p className="pocket-settings-owner">{nickname}</p> : <input id="pocket-nickname" className="pocket-input" maxLength={24} placeholder={nickname} value={settings.nickname} onChange={event => onChange({ nickname: event.target.value })} />}
      {!owner && (
        <div className="pocket-settings-profile-grid">
          <div className="pocket-settings-uid-row">
            <span>UID</span>
            <code>{userUid}</code>
          </div>
          <div className="pocket-settings-profile-row">
            <label htmlFor="pocket-user-gender">性别</label>
            <select
              id="pocket-user-gender"
              aria-label="我的性别"
              value={savedUserProfile.gender || ""}
              onChange={event => patchUserProfile({ gender: (event.target.value || undefined) as PocketGender | undefined })}
            >
              <option value="">未设</option>
              <option value="female">女</option>
              <option value="male">男</option>
            </select>
          </div>
          <div className="pocket-settings-profile-row">
            <label htmlFor="pocket-user-age">年龄</label>
            <input
              id="pocket-user-age"
              aria-label="我的年龄"
              inputMode="numeric"
              placeholder="1~150"
              value={savedUserProfile.age !== undefined ? String(savedUserProfile.age) : ""}
              onChange={event => {
                const raw = event.target.value.trim();
                patchUserProfile({ age: raw ? normalizePocketAge(raw) : undefined });
              }}
            />
          </div>
          <div className="pocket-settings-profile-row">
            <label htmlFor="pocket-user-birthday">生日</label>
            <input
              id="pocket-user-birthday"
              aria-label="我的生日"
              placeholder="例如 05-14"
              value={birthdayDraft}
              onChange={event => {
                const raw = event.target.value;
                setBirthdayDraft(raw);
                if (!raw.trim()) {
                  patchUserProfile({ birthday: undefined });
                  return;
                }
                const normalized = normalizePocketBirthday(raw);
                if (normalized) {
                  patchUserProfile({ birthday: normalized, zodiac: zodiacFromBirthday(normalized) ?? savedUserProfile.zodiac });
                }
              }}
              onBlur={() => {
                if (!birthdayDraft.trim()) {
                  patchUserProfile({ birthday: undefined });
                  return;
                }
                const normalized = normalizePocketBirthday(birthdayDraft);
                if (normalized) {
                  setBirthdayDraft(normalized);
                  patchUserProfile({ birthday: normalized, zodiac: zodiacFromBirthday(normalized) ?? savedUserProfile.zodiac });
                } else {
                  setBirthdayDraft(savedUserProfile.birthday || "");
                }
              }}
            />
          </div>
          <div className="pocket-settings-profile-row">
            <label htmlFor="pocket-user-zodiac">星座</label>
            <select
              id="pocket-user-zodiac"
              aria-label="我的星座"
              value={savedUserProfile.zodiac || ""}
              onChange={event => patchUserProfile({ zodiac: (event.target.value || undefined) as PocketZodiac | undefined })}
            >
              <option value="">未设</option>
              {POCKET_ZODIACS.map(sign => <option key={sign} value={sign}>{sign}</option>)}
            </select>
          </div>
          <label className="pocket-settings-label pocket-settings-sig-label" htmlFor="pocket-user-signature">个性简介</label>
          <textarea
            id="pocket-user-signature"
            className="pocket-input"
            aria-label="我的个性简介"
            maxLength={200}
            rows={2}
            placeholder="公开给小手机里其他角色看的个性简介"
            value={savedUserProfile.signature || ""}
            onChange={event => patchUserProfile({ signature: event.target.value || undefined })}
          />
        </div>
      )}
      <button className="pocket-setting-toggle" type="button" role="switch" aria-label="大一点的聊天文字" aria-checked={settings.largeText} onClick={() => onChange({ largeText: !settings.largeText })}><span><strong>大一点的聊天文字</strong></span><i className={settings.largeText ? "is-on" : ""} /></button>
      {!owner && <>
        <button className="pocket-setting-toggle" type="button" role="switch" aria-label="定时主动来信" aria-checked={!!settings.proactiveAuto} onClick={() => onChange({ proactiveAuto: !settings.proactiveAuto })}>
          <span><strong>定时主动来信</strong><small>{settings.proactiveAuto
            ? `黏人 ${gaps[2].warm}～${gaps[2].low} 分钟 · 日常 ${gaps[1].warm}～${gaps[1].low} 分钟`
            : "后台也会按角色作息和主动度来信"}</small></span>
          <i className={settings.proactiveAuto ? "is-on" : ""} />
        </button>
        {settings.proactiveAuto && <div className="pocket-settings-proactive-box">
          <div className="pocket-settings-group">
            <label htmlFor="pocket-proactive-interval">最短来信间隔</label>
            <select id="pocket-proactive-interval" value={String(intervalMin)} onChange={event => onChange({ proactiveIntervalMin: Number(event.target.value) })}>
              <option value="5">5 分钟</option>
              <option value="15">15 分钟</option>
              <option value="30">30 分钟</option>
              <option value="60">60 分钟</option>
            </select>
            <label>免打扰时段（留空则不限制）</label>
            <div className="pocket-proactive-quiet">
              <input type="time" aria-label="免打扰开始时间" value={settings.proactiveQuietStart || ""} onChange={event => onChange({ proactiveQuietStart: event.target.value || undefined })} />
              <span>~</span>
              <input type="time" aria-label="免打扰结束时间" value={settings.proactiveQuietEnd || ""} onChange={event => onChange({ proactiveQuietEnd: event.target.value || undefined })} />
              {(settings.proactiveQuietStart || settings.proactiveQuietEnd) && <button type="button" onClick={() => onChange({ proactiveQuietStart: undefined, proactiveQuietEnd: undefined })}>清除</button>}
            </div>
          </div>
        </div>}
      </>}
    </SettingsCard>
    <div className="pocket-settings-section-title">外观</div>
    <SettingsCard title="手机主题" icon={<Palette size={20} />}>
      <div className="pocket-theme-options">{POCKET_THEMES.map(theme => <button type="button" key={theme.id} className={settings.theme === theme.id ? "is-selected" : ""} onClick={() => onChange({ theme: theme.id })} aria-pressed={settings.theme === theme.id}><span style={{ background: theme.color }}>{settings.theme === theme.id && <Check size={16} />}</span><small>{theme.name}</small></button>)}</div>
    </SettingsCard>
    <div className="pocket-settings-section-title">接口</div>
    <SettingsCard title="API（全局共用）" icon={<Link size={20} />}>
      <div className="pocket-settings-group">
        <label htmlFor="pocket-provider">模型渠道</label><select id="pocket-provider" value={settings.providerId} onChange={event => onChange({ providerId: event.target.value, modelId: "" })}><option value="">跟随应用当前渠道</option>{providers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}{settings.providerId && !provider && <option value={settings.providerId}>渠道已移除，请重新选择</option>}</select>
        <label htmlFor="pocket-model">聊天模型</label><select id="pocket-model" disabled={!settings.providerId || !provider} value={modelId} onChange={event => onChange({ modelId: event.target.value })}>{Array.from(new Set([modelId, provider?.modelId, ...provider?.models || []].filter((value): value is string => !!value))).map(model => <option key={model} value={model}>{model}</option>)}{!modelId && <option value="">暂无可用模型</option>}</select>
        {!canChat && <p role="status">请在模型渠道中配置模型。</p>}
      </div>
    </SettingsCard>
    <div className="pocket-settings-section-title">生成</div>
    <SettingsCard title="提示词修改" icon={<SlidersHorizontal size={20} />}>
      <button type="button" className="pocket-prompt-reset-all" onClick={() => { onPromptChange({}); setDrafts({}); setFeedback({}); }}><RotateCcw size={13} />全部恢复默认</button>
      {(["微信", "ta 的手机", "便签", "朋友圈", "小红书", "通用"] as const).map(group => <details className="pocket-prompt-app" key={group}>
        <summary><strong>{group}</strong><small>{POCKET_PROMPTS.filter(prompt => prompt.group === group).length} 项</small><ChevronDown size={14} /></summary>
        {POCKET_PROMPTS.filter(prompt => prompt.group === group).map(prompt => {
          const value = drafts[prompt.id] ?? overrides[prompt.id] ?? prompt.defaultText;
          const variables = [...new Set([...prompt.defaultText.matchAll(/\{\{([a-zA-Z][a-zA-Z0-9]*)\}\}/g)].map(match => match[0]))];
          return <details className="pocket-prompt-item" key={prompt.id} data-prompt-id={prompt.id}>
            <summary><span>{prompt.title}</span><small>{overrides[prompt.id] ? "自定义" : "默认"}</small><ChevronDown size={13} /></summary>
            <div className="pocket-prompt-editor">
              <label htmlFor={`pocket-prompt-${prompt.id}`}>{prompt.title}提示词</label>
              <textarea id={`pocket-prompt-${prompt.id}`} value={value} maxLength={50000} rows={12} spellCheck={false} onChange={event => { setDrafts(previous => ({ ...previous, [prompt.id]: event.target.value })); setFeedback(previous => ({ ...previous, [prompt.id]: "尚未保存" })); }} />
              {!!variables.length && <p className="pocket-prompt-variables">可用变量：{variables.join("、")}</p>}
              <div className="pocket-prompt-actions"><button type="button" className="pocket-primary" onClick={() => save(prompt.id, prompt.defaultText)}>保存提示词</button><button type="button" onClick={() => reset(prompt.id)}><RotateCcw size={12} />恢复默认</button></div>
              {feedback[prompt.id] && <p className="pocket-prompt-feedback" role="status">{feedback[prompt.id]}</p>}
            </div>
          </details>;
        })}
      </details>)}
    </SettingsCard>
  </div>;
}
