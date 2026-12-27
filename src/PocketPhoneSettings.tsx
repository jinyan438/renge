import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Check, ChevronDown, Link, Palette, Pencil, Play, Plus, RefreshCw, RotateCcw, SlidersHorizontal, Smartphone, Square, Trash2, Volume2 } from "lucide-react";
import { normalizePocketAge, normalizePocketBirthday, POCKET_THEMES, POCKET_ZODIACS, zodiacFromBirthday, type PocketGender, type PocketSettings, type PocketUserProfileSettings, type PocketZodiac } from "./pocketPhoneState";
import { pocketIdleTiming } from "./pocketEmotionEngine";
import { POCKET_PROMPTS, type PocketPromptId, type PocketPromptOverrides } from "./pocketPhonePrompts";
import type { PocketProvider } from "./pocketPhoneChat";
import {
  fetchBreezeTtsVoices,
  fetchIndexTtsVoices,
  normalizeTtsApiUrl,
  resetLoadedGptSovitsVoice,
  resolvePocketBreezeVoice,
  resolvePocketIndexTtsVoice,
  resolvePocketTtsVoice,
  synthesizePocketSpeech,
  type PocketGptSovitsLang,
  type PocketGptSovitsVoice,
  type PocketTtsProvider,
  type PocketTtsSettings,
} from "./pocketTts";

const TTS_SAMPLE_TEXT: Record<PocketGptSovitsLang, string> = {
  zh: "你好，语音通话测试成功。",
  en: "Hello, voice test succeeded.",
  ja: "こんにちは、音声テスト成功です。",
};

function emptyVoiceDraft(): PocketGptSovitsVoice {
  return { id: "", name: "", gptPath: "", sovitsPath: "", refAudioPath: "", promptText: "", promptLang: "zh" };
}

function SettingsCard({ title, icon, children, open = false }: { title: string; icon: ReactNode; children: ReactNode; open?: boolean }) {
  return <details className="pocket-settings-card" open={open || undefined}>
    <summary>{icon}<strong>{title}</strong><ChevronDown size={16} /></summary>
    <div className="pocket-settings-card-body">{children}</div>
  </details>;
}

export function PocketPhoneSettings({ settings, promptOverrides, ttsSettings, nickname, userUid, owner, providers, provider, modelId, canChat, onChange, onPromptChange, onTtsChange, onExit }: {
  settings: PocketSettings; nickname: string; userUid: string; owner: boolean; providers: PocketProvider[];
  provider?: PocketProvider; modelId: string; canChat: boolean;
  promptOverrides: PocketPromptOverrides; onPromptChange: (prompts: PocketPromptOverrides) => string;
  ttsSettings: PocketTtsSettings; onTtsChange: (next: PocketTtsSettings) => string;
  onChange: (patch: Partial<PocketSettings>) => void; onExit: () => void;
}) {
  const [drafts, setDrafts] = useState<PocketPromptOverrides>({});
  const [feedback, setFeedback] = useState<Partial<Record<PocketPromptId, string>>>({});
  const [ttsFeedback, setTtsFeedback] = useState("");
  const isIndexTts = ttsSettings.provider === "indextts";
  const isBreeze = ttsSettings.provider === "breeze";
  const isPresetEngine = isIndexTts || isBreeze;
  const currentApiUrl = isIndexTts
    ? ttsSettings.indexTtsApiUrl
    : isBreeze
      ? ttsSettings.breezeApiUrl
      : ttsSettings.apiUrl;
  const currentPresetVoices = isBreeze ? ttsSettings.breezeVoices : ttsSettings.indexTtsVoices;
  const currentPresetActiveId = isBreeze ? ttsSettings.breezeActiveVoiceId : ttsSettings.indexTtsActiveVoiceId;
  const [apiUrlDraft, setApiUrlDraft] = useState(currentApiUrl);
  const [voiceDraft, setVoiceDraft] = useState<PocketGptSovitsVoice | null>(null);
  const [testingTts, setTestingTts] = useState(false);
  const [fetchingPresetVoices, setFetchingPresetVoices] = useState(false);
  const testAbortRef = useRef<AbortController | null>(null);
  const voiceFetchAbortRef = useRef<AbortController | null>(null);
  const testAudioRef = useRef<HTMLAudioElement | null>(null);
  const testUrlRef = useRef<string | null>(null);
  const savedUserProfile = settings.userProfile || {};
  const [birthdayDraft, setBirthdayDraft] = useState(savedUserProfile.birthday || "");
  useEffect(() => {
    setBirthdayDraft(savedUserProfile.birthday || "");
  }, [savedUserProfile.birthday]);
  useEffect(() => {
    setApiUrlDraft(currentApiUrl);
  }, [currentApiUrl]);
  const stopTtsTest = () => {
    if (testAbortRef.current) {
      testAbortRef.current.abort();
      testAbortRef.current = null;
    }
    if (testAudioRef.current) {
      try {
        testAudioRef.current.onended = null;
        testAudioRef.current.onerror = null;
        testAudioRef.current.pause();
        testAudioRef.current.removeAttribute("src");
        testAudioRef.current.load();
      } catch { /* Ignore cleanup error */ }
      testAudioRef.current = null;
    }
    if (testUrlRef.current) {
      try { URL.revokeObjectURL(testUrlRef.current); } catch { /* Ignore */ }
      testUrlRef.current = null;
    }
    setTestingTts(false);
  };
  useEffect(() => () => {
    stopTtsTest();
    voiceFetchAbortRef.current?.abort();
  }, []);
  const patchTts = (patch: Partial<PocketTtsSettings>) => {
    return onTtsChange({ ...ttsSettings, ...patch });
  };
  const refreshPresetVoices = async (targetProvider: "indextts" | "breeze", rawUrl = apiUrlDraft, silent = false) => {
    const label = targetProvider === "breeze" ? "Breeze TTS" : "IndexTTS";
    const normalizedUrl = normalizeTtsApiUrl(rawUrl);
    if (!normalizedUrl) {
      if (!silent) setTtsFeedback(`请先填写 ${label} API 基地址。`);
      return;
    }
    voiceFetchAbortRef.current?.abort();
    const controller = new AbortController();
    voiceFetchAbortRef.current = controller;
    setFetchingPresetVoices(true);
    if (!silent) setTtsFeedback("正在读取预设音色…");
    try {
      const voices = targetProvider === "breeze"
        ? await fetchBreezeTtsVoices(normalizedUrl, controller.signal)
        : await fetchIndexTtsVoices(normalizedUrl, controller.signal);
      if (controller.signal.aborted) return;
      const existingActiveId = targetProvider === "breeze"
        ? ttsSettings.breezeActiveVoiceId
        : ttsSettings.indexTtsActiveVoiceId;
      const activeId = existingActiveId && voices.some(v => v.id === existingActiveId)
        ? existingActiveId
        : (voices[0]?.id ?? "");
      const warning = targetProvider === "breeze"
        ? onTtsChange({
          ...ttsSettings,
          provider: targetProvider,
          breezeApiUrl: normalizedUrl,
          breezeVoices: voices,
          breezeActiveVoiceId: activeId,
        })
        : onTtsChange({
          ...ttsSettings,
          provider: targetProvider,
          indexTtsApiUrl: normalizedUrl,
          indexTtsVoices: voices,
          indexTtsActiveVoiceId: activeId,
        });
      setTtsFeedback(warning || (voices.length ? `已加载 ${voices.length} 个预设音色。` : "未找到已保存的预设音色。"));
    } catch (error) {
      if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
      setTtsFeedback(error instanceof Error ? error.message : "读取预设音色失败。");
    } finally {
      if (voiceFetchAbortRef.current === controller) {
        voiceFetchAbortRef.current = null;
        setFetchingPresetVoices(false);
      }
    }
  };
  const saveVoiceDraft = () => {
    if (!voiceDraft) return;
    const cleaned: PocketGptSovitsVoice = {
      id: voiceDraft.id || (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Date.now())),
      name: voiceDraft.name.trim(),
      gptPath: voiceDraft.gptPath.trim(),
      sovitsPath: voiceDraft.sovitsPath.trim(),
      refAudioPath: voiceDraft.refAudioPath.trim(),
      promptText: voiceDraft.promptText.trim(),
      promptLang: voiceDraft.promptLang,
    };
    if (!cleaned.name || !cleaned.gptPath || !cleaned.sovitsPath || !cleaned.refAudioPath) {
      setTtsFeedback("请填写音色名称、GPT/SoVITS 模型路径及参考音频路径。");
      return;
    }
    const existingIndex = ttsSettings.voices.findIndex(voice => voice.id === cleaned.id);
    const voices = existingIndex >= 0
      ? ttsSettings.voices.map((voice, index) => index === existingIndex ? cleaned : voice)
      : [...ttsSettings.voices, cleaned];
    const activeVoiceId = ttsSettings.activeVoiceId || cleaned.id;
    resetLoadedGptSovitsVoice();
    const warning = patchTts({ voices, activeVoiceId });
    setVoiceDraft(null);
    setTtsFeedback(warning || `已保存音色「${cleaned.name}」。`);
  };
  const deleteVoice = (voiceId: string) => {
    const target = ttsSettings.voices.find(voice => voice.id === voiceId);
    const voices = ttsSettings.voices.filter(voice => voice.id !== voiceId);
    const activeVoiceId = ttsSettings.activeVoiceId === voiceId ? (voices[0]?.id ?? "") : ttsSettings.activeVoiceId;
    resetLoadedGptSovitsVoice();
    const warning = patchTts({ voices, activeVoiceId });
    if (voiceDraft?.id === voiceId) setVoiceDraft(null);
    setTtsFeedback(warning || (target ? `已删除音色「${target.name}」。` : ""));
  };
  const toggleTestTts = async () => {
    if (testingTts) {
      stopTtsTest();
      setTtsFeedback("");
      return;
    }
    const normalizedUrl = normalizeTtsApiUrl(apiUrlDraft);
    const engineLabel = isBreeze ? "Breeze TTS" : isIndexTts ? "IndexTTS" : "GPT-SoVITS";
    if (!normalizedUrl) {
      setTtsFeedback(`请先填写 ${engineLabel} API 基地址。`);
      return;
    }
    const nextSettings: PocketTtsSettings = isIndexTts
      ? { ...ttsSettings, indexTtsApiUrl: normalizedUrl }
      : isBreeze
        ? { ...ttsSettings, breezeApiUrl: normalizedUrl }
        : { ...ttsSettings, apiUrl: normalizedUrl };
    const sampleText = isIndexTts
      ? (resolvePocketIndexTtsVoice(nextSettings) ? TTS_SAMPLE_TEXT.zh : "")
      : isBreeze
        ? (resolvePocketBreezeVoice(nextSettings) ? "你好，[轻笑] 语音通话测试成功。" : "")
        : (() => {
          const voice = resolvePocketTtsVoice(nextSettings);
          return voice ? TTS_SAMPLE_TEXT[voice.promptLang] : "";
        })();
    if (!sampleText) {
      setTtsFeedback(isPresetEngine ? "请先拉取并选择预设音色。" : "请先添加一个音色。");
      return;
    }
    if (normalizedUrl !== currentApiUrl) {
      patchTts(isIndexTts ? { indexTtsApiUrl: normalizedUrl } : isBreeze ? { breezeApiUrl: normalizedUrl } : { apiUrl: normalizedUrl });
    }
    stopTtsTest();
    const controller = new AbortController();
    testAbortRef.current = controller;
    setTestingTts(true);
    setTtsFeedback("正在合成…");
    try {
      const blob = await synthesizePocketSpeech(sampleText, nextSettings, undefined, controller.signal);
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      testUrlRef.current = url;
      testAudioRef.current = audio;
      audio.onended = () => {
        stopTtsTest();
        setTtsFeedback("测试播放完成。");
      };
      audio.onerror = () => {
        stopTtsTest();
        setTtsFeedback("音频播放失败。");
      };
      setTtsFeedback("正在播放…");
      await audio.play();
    } catch (error) {
      if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
      stopTtsTest();
      setTtsFeedback(error instanceof Error ? error.message : "测试播放失败。");
    }
  };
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
        <button className="pocket-setting-toggle" type="button" role="switch" aria-label="角色自主生活" aria-checked={!!settings.lifeAuto} onClick={() => onChange({ lifeAuto: !settings.lifeAuto })}>
          <span><strong>角色自主生活</strong></span>
          <i className={settings.lifeAuto ? "is-on" : ""} />
        </button>
        {settings.lifeAuto && <div className="pocket-settings-proactive-box">
          <div className="pocket-settings-group">
            <label htmlFor="pocket-life-interval">生活推进间隔</label>
            <select id="pocket-life-interval" value={String(settings.lifeIntervalMin ?? 60)} onChange={event => onChange({ lifeIntervalMin: Number(event.target.value) })}>
              <option value="15">15 分钟</option>
              <option value="30">30 分钟</option>
              <option value="60">60 分钟</option>
              <option value="120">120 分钟</option>
            </select>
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
    <SettingsCard title="语音合成 (TTS)" icon={<Volume2 size={20} />}>
      <button
        className="pocket-setting-toggle"
        type="button"
        role="switch"
        aria-label="开启语音合成"
        aria-checked={ttsSettings.enabled}
        onClick={() => patchTts({ enabled: !ttsSettings.enabled })}
      >
        <span><strong>通话与语音条自动播报</strong></span>
        <i className={ttsSettings.enabled ? "is-on" : ""} />
      </button>
      <div className="pocket-settings-group">
        <label htmlFor="pocket-tts-provider">语音引擎</label>
        <select
          id="pocket-tts-provider"
          value={ttsSettings.provider}
          onChange={event => {
            const nextProvider = event.target.value as PocketTtsProvider;
            stopTtsTest();
            voiceFetchAbortRef.current?.abort();
            setVoiceDraft(null);
            setTtsFeedback("");
            const nextUrl = nextProvider === "indextts"
              ? ttsSettings.indexTtsApiUrl
              : nextProvider === "breeze"
                ? ttsSettings.breezeApiUrl
                : ttsSettings.apiUrl;
            setApiUrlDraft(nextUrl);
            patchTts({ provider: nextProvider });
            if (nextProvider === "indextts" && ttsSettings.indexTtsApiUrl && !ttsSettings.indexTtsVoices.length) {
              void refreshPresetVoices("indextts", ttsSettings.indexTtsApiUrl, true);
            } else if (nextProvider === "breeze" && ttsSettings.breezeApiUrl && !ttsSettings.breezeVoices.length) {
              void refreshPresetVoices("breeze", ttsSettings.breezeApiUrl, true);
            }
          }}
        >
          <option value="gptsovits">GPT-SoVITS</option>
          <option value="indextts">IndexTTS</option>
          <option value="breeze">Breeze TTS</option>
        </select>
        <label htmlFor="pocket-tts-api-url">API 基地址</label>
        <input
          id="pocket-tts-api-url"
          className="pocket-input"
          type="text"
          placeholder={isBreeze ? "http://127.0.0.1:9883" : isIndexTts ? "http://127.0.0.1:9881" : "http://127.0.0.1:9880"}
          value={apiUrlDraft}
          onChange={event => {
            const raw = event.target.value;
            setApiUrlDraft(raw);
            patchTts(isIndexTts ? { indexTtsApiUrl: raw } : isBreeze ? { breezeApiUrl: raw } : { apiUrl: raw });
          }}
          onBlur={() => {
            const normalized = normalizeTtsApiUrl(apiUrlDraft);
            setApiUrlDraft(normalized);
            if (isPresetEngine) {
              const targetProvider = isBreeze ? "breeze" : "indextts";
              const urlChanged = normalized !== currentApiUrl;
              if (urlChanged) {
                patchTts(isBreeze ? { breezeApiUrl: normalized } : { indexTtsApiUrl: normalized });
              }
              if (normalized && (urlChanged || !currentPresetVoices.length)) {
                void refreshPresetVoices(targetProvider, normalized, true);
              }
            } else if (normalized !== ttsSettings.apiUrl) {
              resetLoadedGptSovitsVoice();
              patchTts({ apiUrl: normalized });
            }
          }}
        />
        <label htmlFor="pocket-tts-active-voice" className="pocket-tts-field-label">默认音色</label>
        {isPresetEngine ? (
          <select
            id="pocket-tts-active-voice"
            disabled={!currentPresetVoices.length}
            value={currentPresetActiveId}
            onChange={event => patchTts(isBreeze
              ? { breezeActiveVoiceId: event.target.value }
              : { indexTtsActiveVoiceId: event.target.value })}
          >
            {currentPresetVoices.length
              ? currentPresetVoices.map(voice => <option key={voice.id} value={voice.id}>{voice.name}</option>)
              : <option value="">暂无预设</option>}
          </select>
        ) : (
          <select
            id="pocket-tts-active-voice"
            disabled={!ttsSettings.voices.length}
            value={ttsSettings.activeVoiceId}
            onChange={event => {
              resetLoadedGptSovitsVoice();
              patchTts({ activeVoiceId: event.target.value });
            }}
          >
            {ttsSettings.voices.length
              ? ttsSettings.voices.map(voice => <option key={voice.id} value={voice.id}>{voice.name}</option>)
              : <option value="">暂无音色</option>}
          </select>
        )}
        <div className="pocket-tts-actions">
          <button type="button" onClick={() => void toggleTestTts()}>
            {testingTts ? <><Square size={12} fill="currentColor" />停止播放</> : <><Play size={12} fill="currentColor" />测试播放</>}
          </button>
          {isPresetEngine ? (
            <button type="button" disabled={fetchingPresetVoices} onClick={() => void refreshPresetVoices(isBreeze ? "breeze" : "indextts")}>
              <RefreshCw size={13} />刷新预设
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setTtsFeedback("");
                setVoiceDraft(emptyVoiceDraft());
              }}
            >
              <Plus size={13} />添加音色
            </button>
          )}
        </div>
      </div>
      {!isPresetEngine && ttsSettings.voices.length > 0 && (
        <ul className="pocket-tts-voice-list">
          {ttsSettings.voices.map(voice => (
            <li key={voice.id} className={voice.id === ttsSettings.activeVoiceId ? "is-active" : ""}>
              <span>{voice.name}</span>
              <div>
                <button
                  type="button"
                  aria-label={`编辑音色 ${voice.name}`}
                  onClick={() => {
                    setTtsFeedback("");
                    setVoiceDraft({ ...voice });
                  }}
                >
                  <Pencil size={13} />
                </button>
                <button
                  type="button"
                  aria-label={`删除音色 ${voice.name}`}
                  onClick={() => deleteVoice(voice.id)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {!isPresetEngine && voiceDraft && (
        <div className="pocket-tts-voice-editor">
          <label htmlFor="pocket-tts-voice-name">音色名称</label>
          <input
            id="pocket-tts-voice-name"
            className="pocket-input"
            placeholder="例如: 派蒙"
            value={voiceDraft.name}
            onChange={event => setVoiceDraft(prev => prev ? { ...prev, name: event.target.value } : null)}
          />
          <label htmlFor="pocket-tts-gpt-path">GPT 模型路径 (.ckpt)</label>
          <input
            id="pocket-tts-gpt-path"
            className="pocket-input"
            placeholder="服务端 .ckpt 路径"
            value={voiceDraft.gptPath}
            onChange={event => setVoiceDraft(prev => prev ? { ...prev, gptPath: event.target.value } : null)}
          />
          <label htmlFor="pocket-tts-sovits-path">SoVITS 模型路径 (.pth)</label>
          <input
            id="pocket-tts-sovits-path"
            className="pocket-input"
            placeholder="服务端 .pth 路径"
            value={voiceDraft.sovitsPath}
            onChange={event => setVoiceDraft(prev => prev ? { ...prev, sovitsPath: event.target.value } : null)}
          />
          <label htmlFor="pocket-tts-ref-audio">参考音频路径</label>
          <input
            id="pocket-tts-ref-audio"
            className="pocket-input"
            placeholder="服务端参考音频路径"
            value={voiceDraft.refAudioPath}
            onChange={event => setVoiceDraft(prev => prev ? { ...prev, refAudioPath: event.target.value } : null)}
          />
          <label htmlFor="pocket-tts-prompt-text">参考音频文本</label>
          <textarea
            id="pocket-tts-prompt-text"
            className="pocket-input"
            rows={2}
            value={voiceDraft.promptText}
            onChange={event => setVoiceDraft(prev => prev ? { ...prev, promptText: event.target.value } : null)}
          />
          <label htmlFor="pocket-tts-prompt-lang">参考音频语言</label>
          <select
            id="pocket-tts-prompt-lang"
            value={voiceDraft.promptLang}
            onChange={event => setVoiceDraft(prev => prev ? { ...prev, promptLang: event.target.value as PocketGptSovitsLang } : null)}
          >
            <option value="zh">中文 (zh)</option>
            <option value="en">英文 (en)</option>
            <option value="ja">日文 (ja)</option>
          </select>
          <div className="pocket-prompt-actions">
            <button type="button" className="pocket-primary" onClick={saveVoiceDraft}>保存音色</button>
            <button type="button" onClick={() => setVoiceDraft(null)}>取消</button>
          </div>
        </div>
      )}
      {!isPresetEngine && (
        <div className="pocket-tts-sliders">
          <label className="pocket-tts-slider-row" htmlFor="pocket-tts-speed">
            <span>语速</span>
            <input id="pocket-tts-speed" type="range" min="0.5" max="2.0" step="0.1" value={ttsSettings.speedFactor} onChange={event => patchTts({ speedFactor: Number(event.target.value) })} />
            <output>{ttsSettings.speedFactor.toFixed(1)}</output>
          </label>
          <label className="pocket-tts-slider-row" htmlFor="pocket-tts-top-k">
            <span>Top_k</span>
            <input id="pocket-tts-top-k" type="range" min="1" max="20" step="1" value={ttsSettings.topK} onChange={event => patchTts({ topK: Number(event.target.value) })} />
            <output>{ttsSettings.topK}</output>
          </label>
          <label className="pocket-tts-slider-row" htmlFor="pocket-tts-top-p">
            <span>Top_p</span>
            <input id="pocket-tts-top-p" type="range" min="0.5" max="1.0" step="0.05" value={ttsSettings.topP} onChange={event => patchTts({ topP: Number(event.target.value) })} />
            <output>{ttsSettings.topP.toFixed(2)}</output>
          </label>
          <label className="pocket-tts-slider-row" htmlFor="pocket-tts-temperature">
            <span>Temperature</span>
            <input id="pocket-tts-temperature" type="range" min="0.5" max="1.0" step="0.05" value={ttsSettings.temperature} onChange={event => patchTts({ temperature: Number(event.target.value) })} />
            <output>{ttsSettings.temperature.toFixed(2)}</output>
          </label>
        </div>
      )}
      {ttsFeedback && <p className="pocket-tts-feedback" role="status">{ttsFeedback}</p>}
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
