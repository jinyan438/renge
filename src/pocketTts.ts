import { dispatchPocketStorageUpdate, isPocketPersistentStoreReady, markPocketGlobalPending } from "./pocketPhoneStorage.ts";

export type PocketTtsProvider = "gptsovits" | "indextts" | "breeze";
export type PocketGptSovitsLang = "zh" | "en" | "ja";

export type PocketGptSovitsVoice = {
  id: string;
  name: string;
  gptPath: string;
  sovitsPath: string;
  refAudioPath: string;
  promptText: string;
  promptLang: PocketGptSovitsLang;
};

export type PocketPresetTtsVoice = {
  id: string;
  name: string;
  presetName: string;
};

export type PocketIndexTtsVoice = PocketPresetTtsVoice;
export type PocketBreezeVoice = PocketPresetTtsVoice;

export type PocketTtsSettings = {
  enabled: boolean;
  provider: PocketTtsProvider;
  apiUrl: string;
  voices: PocketGptSovitsVoice[];
  activeVoiceId: string;
  indexTtsApiUrl: string;
  indexTtsVoices: PocketIndexTtsVoice[];
  indexTtsActiveVoiceId: string;
  breezeApiUrl: string;
  breezeVoices: PocketBreezeVoice[];
  breezeActiveVoiceId: string;
  speedFactor: number;
  topK: number;
  topP: number;
  temperature: number;
};

// Exact official Breeze inline vocal events from breeze-tts-gui/vocal_tags.py.
export const BREEZE_VOCAL_TAG_GROUPS: ReadonlyArray<{
  label: string;
  tags: ReadonlyArray<{ zh: string; en: string }>;
}> = [
  { label: "笑声", tags: [{ zh: "笑", en: "laughs" }, { zh: "轻笑", en: "chuckles" }, { zh: "咯咯笑", en: "giggles" }] },
  { label: "哭声与疼痛", tags: [{ zh: "哭声", en: "crying" }, { zh: "抽泣", en: "sobs" }, { zh: "呜咽", en: "whimpers" }, { zh: "呻吟", en: "groans" }, { zh: "哀号", en: "moans" }] },
  { label: "呼吸", tags: [{ zh: "叹气", en: "sighs" }, { zh: "惊呼", en: "gasps" }, { zh: "吸气", en: "inhales" }, { zh: "呼气", en: "exhales" }, { zh: "喘息", en: "breathing heavily" }] },
  { label: "发声方式", tags: [{ zh: "耳语", en: "whispers" }, { zh: "喊叫", en: "shouts" }, { zh: "惨叫", en: "screams" }, { zh: "唱歌", en: "singing" }, { zh: "哼歌", en: "humming" }, { zh: "结巴", en: "stutters" }, { zh: "停顿", en: "pause" }] },
  { label: "咽喉与鼻音", tags: [{ zh: "清嗓", en: "clears throat" }, { zh: "咳嗽", en: "coughs" }, { zh: "吸鼻子", en: "sniffs" }] },
  { label: "口腔动作", tags: [{ zh: "咂嘴", en: "smacks lips" }, { zh: "啧嘴", en: "clicks tongue" }] },
  { label: "生理反应", tags: [{ zh: "打哈欠", en: "yawns" }, { zh: "打喷嚏", en: "sneezes" }, { zh: "打嗝", en: "hiccups" }, { zh: "打饱嗝", en: "burps" }, { zh: "吞咽", en: "gulps" }, { zh: "干呕", en: "gags" }] },
  { label: "情绪反应", tags: [{ zh: "闷哼", en: "grunts" }, { zh: "冷笑", en: "scoffs" }, { zh: "哼鼻子", en: "snorts" }] },
];

const BREEZE_SHORTCUT_ALIASES: ReadonlyArray<{ zh: string; en: string }> = [
  { zh: "笑", en: "laugh" },
  { zh: "叹气", en: "sigh" },
  { zh: "咳嗽", en: "cough" },
  { zh: "清嗓子", en: "clears throat" },
];

export const BREEZE_VOCAL_TAGS: readonly string[] = BREEZE_VOCAL_TAG_GROUPS.flatMap(group =>
  group.tags.map(tag => `[${tag.zh}]`),
);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const BREEZE_VOCAL_TAG_PATTERN = new RegExp(
  [
    ...BREEZE_VOCAL_TAG_GROUPS.flatMap(group => group.tags),
    ...BREEZE_SHORTCUT_ALIASES,
  ]
    .flatMap(tag => [`[${tag.zh}]`, `(${tag.en})`])
    .filter((token, index, arr) => arr.indexOf(token) === index)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join("|"),
  "g",
);

export function stripBreezeVocalTags(text: string): string {
  return String(text ?? "").replace(BREEZE_VOCAL_TAG_PATTERN, " ");
}

export function buildBreezeVocalTagPrompt(): string {
  const lines = BREEZE_VOCAL_TAG_GROUPS.map(
    group => `- ${group.label}：${group.tags.map(tag => `[${tag.zh}]`).join(" ")}`,
  );
  return [
    "【Breeze TTS 声音标签（当前已启用）】",
    "本次允许在 speech 中穿插以下官方 `[标签]` 声音事件（仅限下面列出的准确写法，用于真实发声效果；其余 `*动作*`、`（心理/神态）`、`[旁白]` 或自造标签依然严格禁止）：",
    ...lines,
    "使用要求：自然克制、点到为止，只在情绪、呼吸或反应确实贴合时插入 0~2 个标签（例如：`已经很晚了。[打哈欠] 你还不睡啊？` 或 `[轻笑] 喂？怎么突然打过来了。`），不要每句硬塞，也不要单独只输出一个标签。",
  ].join("\n");
}

export type PocketTtsStoreResult = {
  settings: PocketTtsSettings;
  storageWarning: string;
};

export const POCKET_TTS_STORAGE_KEY = "renge_pocket_tts_v1";
const TTS_CHANGED = "renge-pocket-tts-changed";
const STORAGE_WARNING = "语音设置存储不可用，改动暂未保存。请保留当前页面。";
type TtsStorage = Pick<Storage, "getItem" | "setItem">;

let unsavedTts: PocketTtsStoreResult | undefined;
let hydratedTts: PocketTtsSettings | undefined;
let loadedVoiceSignature = "";

export function defaultPocketTtsSettings(): PocketTtsSettings {
  return {
    enabled: false,
    provider: "gptsovits",
    apiUrl: "",
    voices: [],
    activeVoiceId: "",
    indexTtsApiUrl: "",
    indexTtsVoices: [],
    indexTtsActiveVoiceId: "",
    breezeApiUrl: "",
    breezeVoices: [],
    breezeActiveVoiceId: "",
    speedFactor: 1.0,
    topK: 5,
    topP: 1.0,
    temperature: 1.0,
  };
}

export function normalizeTtsApiUrl(value: unknown): string {
  let url = String(value ?? "").trim().replace(/\/+$/, "").replace(/\/(?:v1\/(?:voices|audio\/speech)|tts|voices|presets|docs|health)$/i, "");
  if (url && !/^[a-z][a-z\d+.-]*:\/\//i.test(url)) url = `http://${url}`;
  return url;
}

export const normalizeGptSovitsApiUrl = normalizeTtsApiUrl;

function clampRounded(value: unknown, min: number, max: number, fallback: number, decimals: number): number {
  const num = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(max, Math.max(min, num));
  const factor = 10 ** decimals;
  return Math.round(clamped * factor) / factor;
}

function normalizeLang(value: unknown): PocketGptSovitsLang {
  return value === "en" || value === "ja" ? value : "zh";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function normalizePresetVoiceList(value: unknown): PocketPresetTtsVoice[] {
  if (!Array.isArray(value)) return [];
  const seenIds = new Set<string>();
  const result: PocketPresetTtsVoice[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const rawId = typeof item.id === "string" ? item.id.trim() : "";
    const rawName = typeof item.name === "string" ? item.name.trim() : "";
    const rawPreset = typeof item.presetName === "string"
      ? item.presetName.trim()
      : typeof item.preset_name === "string"
        ? item.preset_name.trim()
        : "";
    const id = rawId || rawName || rawPreset;
    const name = rawName || rawId || rawPreset;
    const presetName = rawPreset || rawName || rawId;
    if (!id || !name || seenIds.has(id)) continue;
    seenIds.add(id);
    result.push({
      id,
      name: name.slice(0, 64),
      presetName: presetName.slice(0, 64),
    });
  }
  return result;
}

export function normalizePocketTtsSettings(value: unknown): PocketTtsSettings {
  const defaults = defaultPocketTtsSettings();
  if (!isRecord(value)) return defaults;

  const seenIds = new Set<string>();
  const voices: PocketGptSovitsVoice[] = [];
  if (Array.isArray(value.voices)) {
    for (const item of value.voices) {
      if (!isRecord(item)) continue;
      const id = typeof item.id === "string" ? item.id.trim() : "";
      const name = typeof item.name === "string" ? item.name.trim() : "";
      if (!id || !name || seenIds.has(id)) continue;
      seenIds.add(id);
      voices.push({
        id,
        name: name.slice(0, 48),
        gptPath: typeof item.gptPath === "string" ? item.gptPath.trim() : "",
        sovitsPath: typeof item.sovitsPath === "string" ? item.sovitsPath.trim() : "",
        refAudioPath: typeof item.refAudioPath === "string" ? item.refAudioPath.trim() : "",
        promptText: typeof item.promptText === "string" ? item.promptText.trim() : "",
        promptLang: normalizeLang(item.promptLang),
      });
    }
  }

  const rawActiveId = typeof value.activeVoiceId === "string" ? value.activeVoiceId.trim() : "";
  const activeVoiceId = rawActiveId && voices.some(voice => voice.id === rawActiveId)
    ? rawActiveId
    : (voices[0]?.id ?? "");

  const indexTtsVoices = normalizePresetVoiceList(value.indexTtsVoices);
  const rawIndexActiveId = typeof value.indexTtsActiveVoiceId === "string" ? value.indexTtsActiveVoiceId.trim() : "";
  const indexTtsActiveVoiceId = rawIndexActiveId && indexTtsVoices.some(voice => voice.id === rawIndexActiveId)
    ? rawIndexActiveId
    : (indexTtsVoices[0]?.id ?? "");

  const breezeVoices = normalizePresetVoiceList(value.breezeVoices);
  const rawBreezeActiveId = typeof value.breezeActiveVoiceId === "string" ? value.breezeActiveVoiceId.trim() : "";
  const breezeActiveVoiceId = rawBreezeActiveId && breezeVoices.some(voice => voice.id === rawBreezeActiveId)
    ? rawBreezeActiveId
    : (breezeVoices[0]?.id ?? "");

  const provider: PocketTtsProvider =
    value.provider === "indextts" || value.provider === "breeze" ? value.provider : "gptsovits";

  return {
    enabled: value.enabled === true,
    provider,
    apiUrl: normalizeTtsApiUrl(value.apiUrl),
    voices,
    activeVoiceId,
    indexTtsApiUrl: normalizeTtsApiUrl(value.indexTtsApiUrl),
    indexTtsVoices,
    indexTtsActiveVoiceId,
    breezeApiUrl: normalizeTtsApiUrl(value.breezeApiUrl),
    breezeVoices,
    breezeActiveVoiceId,
    speedFactor: clampRounded(value.speedFactor, 0.5, 2.0, defaults.speedFactor, 1),
    topK: clampRounded(value.topK, 1, 20, defaults.topK, 0),
    topP: clampRounded(value.topP, 0.5, 1.0, defaults.topP, 2),
    temperature: clampRounded(value.temperature, 0.5, 1.0, defaults.temperature, 2),
  };
}

export function resolvePocketTtsVoice(settings: PocketTtsSettings, preferredVoiceId?: string): PocketGptSovitsVoice | null {
  if (!settings.voices.length) return null;
  if (preferredVoiceId) {
    const preferred = settings.voices.find(voice => voice.id === preferredVoiceId);
    if (preferred) return preferred;
  }
  if (settings.activeVoiceId) {
    const active = settings.voices.find(voice => voice.id === settings.activeVoiceId);
    if (active) return active;
  }
  return settings.voices[0] ?? null;
}

export function resolvePocketIndexTtsVoice(settings: PocketTtsSettings, preferredVoiceId?: string): PocketIndexTtsVoice | null {
  if (!settings.indexTtsVoices.length) return null;
  if (preferredVoiceId) {
    const preferred = settings.indexTtsVoices.find(voice => voice.id === preferredVoiceId);
    if (preferred) return preferred;
  }
  if (settings.indexTtsActiveVoiceId) {
    const active = settings.indexTtsVoices.find(voice => voice.id === settings.indexTtsActiveVoiceId);
    if (active) return active;
  }
  return settings.indexTtsVoices[0] ?? null;
}

export function resolvePocketBreezeVoice(settings: PocketTtsSettings, preferredVoiceId?: string): PocketBreezeVoice | null {
  if (!settings.breezeVoices.length) return null;
  if (preferredVoiceId) {
    const preferred = settings.breezeVoices.find(voice => voice.id === preferredVoiceId);
    if (preferred) return preferred;
  }
  if (settings.breezeActiveVoiceId) {
    const active = settings.breezeVoices.find(voice => voice.id === settings.breezeActiveVoiceId);
    if (active) return active;
  }
  return settings.breezeVoices[0] ?? null;
}

export function isPocketGptSovitsVoiceValid(voice: PocketGptSovitsVoice | null | undefined): voice is PocketGptSovitsVoice {
  return Boolean(voice && voice.gptPath.trim() && voice.sovitsPath.trim() && voice.refAudioPath.trim());
}

export function isPocketGptSovitsReady(settings: PocketTtsSettings, preferredVoiceId?: string): boolean {
  return (
    settings.enabled &&
    Boolean(normalizeTtsApiUrl(settings.apiUrl)) &&
    isPocketGptSovitsVoiceValid(resolvePocketTtsVoice(settings, preferredVoiceId))
  );
}

export function isPocketTtsReady(settings: PocketTtsSettings, preferredVoiceId?: string): boolean {
  if (!settings.enabled) return false;
  if (settings.provider === "indextts") {
    return Boolean(normalizeTtsApiUrl(settings.indexTtsApiUrl)) && Boolean(resolvePocketIndexTtsVoice(settings, preferredVoiceId));
  }
  if (settings.provider === "breeze") {
    return Boolean(normalizeTtsApiUrl(settings.breezeApiUrl)) && Boolean(resolvePocketBreezeVoice(settings, preferredVoiceId));
  }
  return isPocketGptSovitsReady(settings, preferredVoiceId);
}

export function isPocketBreezeTtsActive(settings: PocketTtsSettings, preferredVoiceId?: string): boolean {
  return settings.provider === "breeze" && isPocketTtsReady(settings, preferredVoiceId);
}

export function resolveContactTtsVoiceId(
  contact: { ttsVoiceId?: string; indexTtsVoiceId?: string; breezeTtsVoiceId?: string } | null | undefined,
  settings: PocketTtsSettings,
): string | undefined {
  if (!contact) return undefined;
  if (settings.provider === "indextts") return contact.indexTtsVoiceId;
  if (settings.provider === "breeze") return contact.breezeTtsVoiceId;
  return contact.ttsVoiceId;
}

export function buildBreezeVoiceBarTagHint(): string {
  return [
    "【Breeze 语音条声音标签（当前已启用）】",
    "发送 `[语音:秒数:内容]` 语音条时，可在语音内容里自然穿插 0~2 个以下官方 `[标签]`（如 `[轻笑]` `[笑]` `[叹气]` `[打哈欠]` `[耳语]` `[吸气]` `[哼歌]` `[咳嗽]` `[清嗓]` `[惊呼]`）；普通文字气泡中严禁使用这些标签。",
  ].join("\n");
}

export function estimatePocketVoiceSeconds(text: string): number {
  const raw = String(text ?? "");
  const vocalMatches = raw.match(BREEZE_VOCAL_TAG_PATTERN);
  const vocalTagCount = vocalMatches ? vocalMatches.length : 0;
  const cleaned = stripBreezeVocalTags(raw);
  const cjkCount = (cleaned.match(/[\u3400-\u9fff\uf900-\ufaff]/g) || []).length;
  const wordCount = (cleaned.match(/[a-zA-Z0-9]+/g) || []).length;
  const pauseCount = (cleaned.match(/[，,、。？！?!；;…—\n]+/g) || []).length;
  const total = cjkCount / 4.0 + wordCount / 2.4 + pauseCount * 0.32 + vocalTagCount * 0.55;
  return Math.max(1, Math.min(60, Math.round(total)));
}

export function buildPocketVoiceWaveformFallback(seed: string, barCount = 20): number[] {
  const count = Math.max(6, Math.min(28, Math.round(barCount)));
  let hash = 2166136261;
  const source = String(seed ?? "voice");
  for (let i = 0; i < source.length; i += 1) {
    hash = Math.imul(hash ^ source.charCodeAt(i), 16777619);
  }
  const nextRand = () => {
    hash ^= hash << 13;
    hash ^= hash >>> 17;
    hash ^= hash << 5;
    return (hash >>> 0) / 4294967295;
  };
  const bars: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const pos = count <= 1 ? 0.5 : i / (count - 1);
    const envelope = 0.45 + 0.55 * Math.sin(Math.PI * pos);
    const syllabic = 0.58 + 0.42 * Math.abs(Math.sin(pos * Math.PI * (2.6 + (nextRand() * 1.4))));
    const jitter = 0.65 + nextRand() * 0.65;
    const height = Math.round(20 + 76 * Math.min(1, envelope * syllabic * jitter));
    bars.push(Math.max(20, Math.min(96, height)));
  }
  return bars;
}

export function buildGptSovitsTtsPayload(
  text: string,
  voice: PocketGptSovitsVoice,
  settings: PocketTtsSettings,
) {
  return {
    text: text.trim(),
    text_lang: voice.promptLang,
    ref_audio_path: voice.refAudioPath,
    prompt_text: voice.promptText,
    prompt_lang: voice.promptLang,
    top_k: settings.topK,
    top_p: settings.topP,
    temperature: settings.temperature,
    speed_factor: settings.speedFactor,
    media_type: "wav",
    streaming_mode: false,
  };
}

export function buildIndexTtsPayload(text: string, voice: PocketIndexTtsVoice) {
  return {
    text: text.trim(),
    preset_name: voice.presetName || voice.name || voice.id,
  };
}

export function buildBreezeTtsPayload(text: string, voice: PocketBreezeVoice, seed?: number) {
  const payload: { text: string; preset_name: string; seed?: number } = {
    text: text.trim(),
    preset_name: voice.presetName || voice.name || voice.id,
  };
  if (typeof seed === "number" && Number.isInteger(seed) && seed >= 0 && seed <= 2147483647) {
    payload.seed = seed;
  }
  return payload;
}

function parseGlobalTtsSettings(raw: string): PocketTtsSettings {
  const value = JSON.parse(raw);
  if (!isRecord(value) || value.version !== 1 || !isRecord(value.settings)) {
    throw new Error("语音设置数据格式有误。");
  }
  return normalizePocketTtsSettings(value.settings);
}

export function writePocketTtsSettings(storage: TtsStorage, settings: PocketTtsSettings): PocketTtsStoreResult {
  const normalized = normalizePocketTtsSettings(settings);
  try {
    storage.setItem(POCKET_TTS_STORAGE_KEY, JSON.stringify({ version: 1, settings: normalized }));
    return { settings: normalized, storageWarning: "" };
  } catch {
    return { settings: normalized, storageWarning: STORAGE_WARNING };
  }
}

export function readPocketTtsSettings(storage: TtsStorage): PocketTtsStoreResult {
  try {
    const raw = storage.getItem(POCKET_TTS_STORAGE_KEY);
    if (raw === null) return { settings: defaultPocketTtsSettings(), storageWarning: "" };
    return { settings: parseGlobalTtsSettings(raw), storageWarning: "" };
  } catch {
    return { settings: defaultPocketTtsSettings(), storageWarning: "语音设置读取失败，已暂用默认配置。" };
  }
}

export function hydrateGlobalPocketTts(raw: unknown): PocketTtsSettings {
  hydratedTts = normalizePocketTtsSettings(raw);
  unsavedTts = undefined;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(POCKET_TTS_STORAGE_KEY, JSON.stringify({ version: 1, settings: hydratedTts }));
    }
  } catch {
    // Authoritative copy remains in RengeAppData.
  }
  return hydratedTts;
}

export function loadGlobalPocketTts(): PocketTtsStoreResult {
  if (hydratedTts && isPocketPersistentStoreReady()) return { settings: hydratedTts, storageWarning: "" };
  if (unsavedTts) return unsavedTts;
  let result: PocketTtsStoreResult;
  try {
    result = readPocketTtsSettings(localStorage);
  } catch {
    result = { settings: defaultPocketTtsSettings(), storageWarning: STORAGE_WARNING };
  }
  if (result.storageWarning && isPocketPersistentStoreReady()) {
    hydratedTts ??= result.settings;
    return { settings: hydratedTts, storageWarning: "" };
  }
  if (result.storageWarning) unsavedTts = result;
  return result;
}

export function saveGlobalPocketTts(settings: PocketTtsSettings): PocketTtsStoreResult {
  const normalized = normalizePocketTtsSettings(settings);
  hydratedTts = normalized;
  let result: PocketTtsStoreResult;
  try {
    result = writePocketTtsSettings(localStorage, normalized);
  } catch {
    result = { settings: normalized, storageWarning: STORAGE_WARNING };
  }
  if (result.storageWarning && isPocketPersistentStoreReady()) {
    result = { settings: normalized, storageWarning: "" };
  }
  unsavedTts = result.storageWarning ? result : undefined;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<PocketTtsStoreResult>(TTS_CHANGED, { detail: result }));
  }
  markPocketGlobalPending("tts");
  dispatchPocketStorageUpdate({ kind: "tts", settings: normalized });
  return result;
}

export function subscribeGlobalPocketTts(receive: (result: PocketTtsStoreResult) => void) {
  if (typeof window === "undefined") return () => {};
  const changed = (event: Event) => receive((event as CustomEvent<PocketTtsStoreResult>).detail);
  const stored = (event: StorageEvent) => {
    if (event.storageArea !== localStorage || (event.key !== POCKET_TTS_STORAGE_KEY && event.key !== null)) return;
    try {
      const settings = event.newValue === null ? defaultPocketTtsSettings() : parseGlobalTtsSettings(event.newValue);
      unsavedTts = undefined;
      receive({ settings, storageWarning: "" });
    } catch {
      // Preserve current edits when another window writes malformed data.
    }
  };
  window.addEventListener(TTS_CHANGED, changed);
  window.addEventListener("storage", stored);
  return () => {
    window.removeEventListener(TTS_CHANGED, changed);
    window.removeEventListener("storage", stored);
  };
}

export function resetLoadedGptSovitsVoice() {
  loadedVoiceSignature = "";
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

async function postPocketTtsProxy(
  body: Record<string, unknown>,
  signal?: AbortSignal,
  accept = "application/json",
  timeoutMs = 120000,
): Promise<{ response: Response; cleanup: () => void }> {
  const controller = new AbortController();
  const onCallerAbort = () => controller.abort(signal?.reason);
  if (signal?.aborted) {
    controller.abort(signal.reason);
  } else if (signal) {
    signal.addEventListener("abort", onCallerAbort, { once: true });
  }
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error("TTS 请求超时，请检查 GPT-SoVITS 服务状态。"));
  }, timeoutMs);
  const cleanup = () => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onCallerAbort);
  };
  try {
    const response = await fetch("/api/pocket/tts", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: accept,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    return { response, cleanup };
  } catch (error) {
    cleanup();
    if (timedOut) {
      throw new Error("TTS 请求超时，请检查 GPT-SoVITS 服务状态。");
    }
    throw error;
  }
}

async function readProxyError(response: Response): Promise<string> {
  try {
    const text = await response.text();
    if (!text) return `TTS 请求失败（HTTP ${response.status}）`;
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed.error === "string" && parsed.error.trim()) {
        return parsed.error.trim();
      }
      if (parsed && typeof parsed.detail === "string" && parsed.detail.trim()) {
        return parsed.detail.trim();
      }
    } catch {
      // Plain text error body.
    }
    return `TTS HTTP ${response.status}: ${text.slice(0, 300)}`;
  } catch {
    return `TTS 请求失败（HTTP ${response.status}）`;
  }
}

async function fetchPresetTtsVoices(apiUrl: string, label: string, signal?: AbortSignal): Promise<PocketPresetTtsVoice[]> {
  const normalizedUrl = normalizeTtsApiUrl(apiUrl);
  if (!normalizedUrl) throw new Error(`请先填写 ${label} API 基地址。`);
  const { response, cleanup } = await postPocketTtsProxy(
    { apiUrl: normalizedUrl, action: "voices" },
    signal,
    "application/json",
    30000,
  );
  try {
    if (!response.ok) throw new Error(await readProxyError(response));
    const data = await response.json();
    const list = Array.isArray(data) ? data : (isRecord(data) && Array.isArray(data.voices) ? data.voices : []);
    return normalizePresetVoiceList(list);
  } finally {
    cleanup();
  }
}

export function fetchIndexTtsVoices(apiUrl: string, signal?: AbortSignal): Promise<PocketIndexTtsVoice[]> {
  return fetchPresetTtsVoices(apiUrl, "IndexTTS", signal);
}

export function fetchBreezeTtsVoices(apiUrl: string, signal?: AbortSignal): Promise<PocketBreezeVoice[]> {
  return fetchPresetTtsVoices(apiUrl, "Breeze TTS", signal);
}

export async function ensureGptSovitsVoiceLoaded(
  apiUrl: string,
  voice: PocketGptSovitsVoice,
  signal?: AbortSignal,
): Promise<void> {
  const normalizedUrl = normalizeGptSovitsApiUrl(apiUrl);
  if (!normalizedUrl) throw new Error("请先配置 GPT-SoVITS API 基地址。");
  if (!voice.gptPath.trim() || !voice.sovitsPath.trim()) {
    throw new Error(`音色 "${voice.name}" 缺少 GPT 或 SoVITS 模型路径。`);
  }
  const signature = `${normalizedUrl}\0${voice.gptPath.trim()}\0${voice.sovitsPath.trim()}`;
  if (loadedVoiceSignature === signature) return;

  try {
    const gpt = await postPocketTtsProxy(
      { apiUrl: normalizedUrl, action: "set_gpt_weights", weightsPath: voice.gptPath.trim() },
      signal,
    );
    try {
      if (!gpt.response.ok) throw new Error(await readProxyError(gpt.response));
    } finally {
      gpt.cleanup();
    }

    const sovits = await postPocketTtsProxy(
      { apiUrl: normalizedUrl, action: "set_sovits_weights", weightsPath: voice.sovitsPath.trim() },
      signal,
    );
    try {
      if (!sovits.response.ok) throw new Error(await readProxyError(sovits.response));
    } finally {
      sovits.cleanup();
    }

    loadedVoiceSignature = signature;
  } catch (error) {
    if (!isAbortError(error) && !signal?.aborted) {
      loadedVoiceSignature = "";
    }
    throw error;
  }
}

export async function synthesizeGptSovitsSpeech(
  text: string,
  settings: PocketTtsSettings,
  voice: PocketGptSovitsVoice,
  signal?: AbortSignal,
): Promise<Blob> {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("没有可合成的语音文本。");
  const normalizedUrl = normalizeGptSovitsApiUrl(settings.apiUrl);
  if (!normalizedUrl) throw new Error("请先配置 GPT-SoVITS API 基地址。");
  const voiceName = voice?.name || "未知";
  if (!isPocketGptSovitsVoiceValid(voice)) {
    throw new Error(`音色 "${voiceName}" 配置不完整。`);
  }

  await ensureGptSovitsVoiceLoaded(normalizedUrl, voice, signal);

  const { response, cleanup } = await postPocketTtsProxy(
    {
      apiUrl: normalizedUrl,
      action: "tts",
      payload: buildGptSovitsTtsPayload(trimmed, voice, settings),
    },
    signal,
    "audio/wav",
  );
  try {
    if (!response.ok) {
      loadedVoiceSignature = "";
      throw new Error(await readProxyError(response));
    }
    const contentType = response.headers.get("content-type") || "audio/wav";
    if (/json|text\/|html/i.test(contentType)) {
      const message = (await response.text()).slice(0, 200);
      loadedVoiceSignature = "";
      throw new Error(`服务端未返回音频：${message}`);
    }
    const blob = await response.blob();
    if (!blob.size) throw new Error("服务端返回了空音频。");
    return blob;
  } catch (error) {
    if (!isAbortError(error) && !signal?.aborted) {
      loadedVoiceSignature = "";
    }
    throw error;
  } finally {
    cleanup();
  }
}

export async function synthesizeIndexTtsSpeech(
  text: string,
  settings: PocketTtsSettings,
  voice: PocketIndexTtsVoice,
  signal?: AbortSignal,
): Promise<Blob> {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("没有可合成的语音文本。");
  const normalizedUrl = normalizeTtsApiUrl(settings.indexTtsApiUrl);
  if (!normalizedUrl) throw new Error("请先配置 IndexTTS API 基地址。");
  if (!voice?.presetName?.trim() && !voice?.name?.trim() && !voice?.id?.trim()) {
    throw new Error("请先选择一个 IndexTTS 预设音色。");
  }

  const { response, cleanup } = await postPocketTtsProxy(
    {
      apiUrl: normalizedUrl,
      action: "tts",
      payload: buildIndexTtsPayload(trimmed, voice),
    },
    signal,
    "audio/wav",
    600000,
  );
  try {
    if (!response.ok) {
      throw new Error(await readProxyError(response));
    }
    const contentType = response.headers.get("content-type") || "audio/wav";
    if (/json|text\/|html/i.test(contentType)) {
      const message = (await response.text()).slice(0, 200);
      throw new Error(`服务端未返回音频：${message}`);
    }
    const blob = await response.blob();
    if (!blob.size) throw new Error("服务端返回了空音频。");
    return blob;
  } finally {
    cleanup();
  }
}

export async function synthesizeBreezeTtsSpeech(
  text: string,
  settings: PocketTtsSettings,
  voice: PocketBreezeVoice,
  signal?: AbortSignal,
): Promise<Blob> {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("没有可合成的语音文本。");
  const normalizedUrl = normalizeTtsApiUrl(settings.breezeApiUrl);
  if (!normalizedUrl) throw new Error("请先配置 Breeze TTS API 基地址。");
  if (!voice?.presetName?.trim() && !voice?.name?.trim() && !voice?.id?.trim()) {
    throw new Error("请先选择一个 Breeze TTS 预设音色。");
  }

  const { response, cleanup } = await postPocketTtsProxy(
    {
      apiUrl: normalizedUrl,
      action: "tts",
      payload: buildBreezeTtsPayload(trimmed, voice),
    },
    signal,
    "audio/wav",
    600000,
  );
  try {
    if (!response.ok) {
      throw new Error(await readProxyError(response));
    }
    const contentType = response.headers.get("content-type") || "audio/wav";
    if (/json|text\/|html/i.test(contentType)) {
      const message = (await response.text()).slice(0, 200);
      throw new Error(`服务端未返回音频：${message}`);
    }
    const blob = await response.blob();
    if (!blob.size) throw new Error("服务端返回了空音频。");
    return blob;
  } finally {
    cleanup();
  }
}

export async function synthesizePocketSpeech(
  text: string,
  settings: PocketTtsSettings,
  preferredVoiceId?: string,
  signal?: AbortSignal,
): Promise<Blob> {
  if (settings.provider === "indextts") {
    const voice = resolvePocketIndexTtsVoice(settings, preferredVoiceId);
    if (!voice) throw new Error("请先拉取并选择 IndexTTS 预设音色。");
    return synthesizeIndexTtsSpeech(text, settings, voice, signal);
  }
  if (settings.provider === "breeze") {
    const voice = resolvePocketBreezeVoice(settings, preferredVoiceId);
    if (!voice) throw new Error("请先拉取并选择 Breeze TTS 预设音色。");
    return synthesizeBreezeTtsSpeech(text, settings, voice, signal);
  }
  const voice = resolvePocketTtsVoice(settings, preferredVoiceId);
  if (!voice) throw new Error("请先添加并选择 GPT-SoVITS 音色。");
  return synthesizeGptSovitsSpeech(text, settings, voice, signal);
}

export type PocketTtsSegment = {
  text: string;
  pauseAfterMs: number;
};

export type SynthesizedPocketTtsResult = {
  mergedBlob: Blob | null;
  segments: Array<{ blob: Blob; pauseAfterMs: number }>;
};

const MAX_TTS_SEGMENTS = 8;
const SPEAKABLE_RE = /[\p{L}\p{N}]/gu;
const HAS_SPEAKABLE_RE = /[\p{L}\p{N}]/u;
const INTERJECTION_END_RE = /(?:[？?！!…—]|\.{3,})[”’」』）)\]]*$/;

function countSpeakable(text: string): number {
  return (stripBreezeVocalTags(text).match(SPEAKABLE_RE) || []).length;
}

function hasSpokenWords(text: string): boolean {
  return HAS_SPEAKABLE_RE.test(stripBreezeVocalTags(text));
}

function hasBreezeVocalTag(text: string): boolean {
  BREEZE_VOCAL_TAG_PATTERN.lastIndex = 0;
  return BREEZE_VOCAL_TAG_PATTERN.test(text);
}

function pauseForDelimiter(delim: string): number {
  let pause = 0;
  if (/(?:……|\.{3,}|…+|——+|—+)/.test(delim)) pause = Math.max(pause, 600);
  if (/[？?]/.test(delim)) pause = Math.max(pause, 500);
  if (/[！!]/.test(delim)) pause = Math.max(pause, 450);
  if (/[。.]/.test(delim)) pause = Math.max(pause, 480);
  if (/[；;]/.test(delim)) pause = Math.max(pause, 360);
  if (delim.includes("\n")) pause = Math.max(pause, 540);
  return pause || 420;
}

function splitLongClauseAtComma(text: string, finalPauseMs: number): PocketTtsSegment[] {
  if (countSpeakable(text) <= 14) {
    return [{ text, pauseAfterMs: finalPauseMs }];
  }
  const mid = text.length / 2;
  let bestSplit = -1;
  let bestDist = Infinity;
  const commaRe = /[，,、][”’」』）)\]]*/g;
  let match: RegExpExecArray | null;
  while ((match = commaRe.exec(text))) {
    const splitPos = match.index + match[0].length;
    const left = text.slice(0, splitPos).trim();
    const right = text.slice(splitPos).trim();
    if (countSpeakable(left) >= 6 && countSpeakable(right) >= 6) {
      const dist = Math.abs(splitPos - mid);
      if (dist < bestDist) {
        bestDist = dist;
        bestSplit = splitPos;
      }
    }
  }
  if (bestSplit < 0) {
    return [{ text, pauseAfterMs: finalPauseMs }];
  }
  const left = text.slice(0, bestSplit).trim();
  const right = text.slice(bestSplit).trim();
  return [
    ...splitLongClauseAtComma(left, 260),
    ...splitLongClauseAtComma(right, finalPauseMs),
  ];
}

export function splitPocketTtsSegments(text: string): PocketTtsSegment[] {
  const normalized = String(text ?? "").replace(/\r\n?/g, "\n").trim();
  if (!hasSpokenWords(normalized)) return [];

  // Primary split on major punctuation, hesitation markers, and newlines.
  // English periods only split before whitespace or end-of-string so decimals like 0.1.7 stay intact.
  const delimRe = /(?:……|\.{3,}|…+|——+|—+|[。？！?!；;]+|\.(?=\s|$)|[ \t]*\n+)[”’」』）)\]]*(?:\s*\n+)*/g;
  const raw: PocketTtsSegment[] = [];
  let pendingPrefix = "";
  let cursor = 0;
  let match: RegExpExecArray | null;

  while ((match = delimRe.exec(normalized))) {
    const delim = match[0];
    const end = match.index + delim.length;
    const body = normalized.slice(cursor, match.index).trim();
    const trailingPunct = delim.replace(/\n+/g, "").trim();
    const piece = `${body}${trailingPunct}`.trim();
    const pauseAfterMs = pauseForDelimiter(delim);

    if (hasSpokenWords(piece)) {
      raw.push({ text: pendingPrefix ? `${pendingPrefix} ${piece}` : piece, pauseAfterMs });
      pendingPrefix = "";
    } else if (hasBreezeVocalTag(piece)) {
      // Never emit a tag-only segment; attach to the upcoming or preceding spoken segment.
      pendingPrefix = pendingPrefix ? `${pendingPrefix} ${piece}` : piece;
    } else if (raw.length > 0) {
      if (trailingPunct) raw[raw.length - 1].text += trailingPunct;
      raw[raw.length - 1].pauseAfterMs = Math.max(raw[raw.length - 1].pauseAfterMs, pauseAfterMs);
    }
    cursor = end;
  }

  const tail = normalized.slice(cursor).trim();
  if (tail) {
    if (hasSpokenWords(tail)) {
      raw.push({ text: pendingPrefix ? `${pendingPrefix} ${tail}` : tail, pauseAfterMs: 0 });
      pendingPrefix = "";
    } else if (hasBreezeVocalTag(tail)) {
      pendingPrefix = pendingPrefix ? `${pendingPrefix} ${tail}` : tail;
    } else if (raw.length > 0) {
      raw[raw.length - 1].text += tail;
    }
  }
  if (pendingPrefix && raw.length > 0) {
    raw[raw.length - 1].text = `${raw[raw.length - 1].text} ${pendingPrefix}`;
  }

  if (!raw.length) return [];

  // Merge non-interjection single-character fragments into a neighbor to avoid TTS glitches.
  const merged: PocketTtsSegment[] = [];
  for (let i = 0; i < raw.length; i++) {
    const current = raw[i];
    const isTinyNonInterjection = countSpeakable(current.text) <= 1 && !INTERJECTION_END_RE.test(current.text);
    if (isTinyNonInterjection && raw.length > 1) {
      if (i < raw.length - 1) {
        raw[i + 1] = {
          text: `${current.text}${raw[i + 1].text}`,
          pauseAfterMs: raw[i + 1].pauseAfterMs,
        };
      } else if (merged.length > 0) {
        merged[merged.length - 1].text += current.text;
        merged[merged.length - 1].pauseAfterMs = current.pauseAfterMs;
      } else {
        merged.push(current);
      }
    } else {
      merged.push(current);
    }
  }

  // Secondary split for long clauses at internal commas to add natural breath pauses.
  let segments = merged.flatMap(seg => splitLongClauseAtComma(seg.text, seg.pauseAfterMs));

  // Cap segment count so very long turns don't trigger excessive API round trips.
  if (segments.length > MAX_TTS_SEGMENTS) {
    const head = segments.slice(0, MAX_TTS_SEGMENTS - 1);
    const overflow = segments.slice(MAX_TTS_SEGMENTS - 1);
    head.push({
      text: overflow.map(item => item.text).join(""),
      pauseAfterMs: 0,
    });
    segments = head;
  }

  // Subtle length-aware breath scaling for non-final clauses.
  for (let i = 0; i < segments.length - 1; i++) {
    if (countSpeakable(segments[i].text) > 14) {
      segments[i].pauseAfterMs += 60;
    }
  }

  if (segments.length > 0) {
    segments[segments.length - 1].pauseAfterMs = 0;
  }
  return segments;
}

type ParsedPcmWav = {
  audioFormat: number;
  numChannels: number;
  sampleRate: number;
  bitsPerSample: number;
  blockAlign: number;
  data: Uint8Array;
};

function readAscii4(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
}

function writeAscii4(bytes: Uint8Array, offset: number, value: string): void {
  for (let i = 0; i < 4; i++) bytes[offset + i] = value.charCodeAt(i);
}

function parsePcmWav(buffer: ArrayBuffer): ParsedPcmWav | null {
  if (buffer.byteLength < 44) return null;
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  if (readAscii4(bytes, 0) !== "RIFF" || readAscii4(bytes, 8) !== "WAVE") return null;

  let audioFormat = 0;
  let numChannels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let blockAlign = 0;
  let hasFmt = false;
  let dataSlice: Uint8Array | null = null;

  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const chunkId = readAscii4(bytes, offset);
    const chunkSize = view.getUint32(offset + 4, true);
    const chunkStart = offset + 8;

    if (chunkId === "fmt ") {
      if (chunkSize < 16 || chunkStart + 16 > bytes.length) return null;
      audioFormat = view.getUint16(chunkStart, true);
      numChannels = view.getUint16(chunkStart + 2, true);
      sampleRate = view.getUint32(chunkStart + 4, true);
      blockAlign = view.getUint16(chunkStart + 12, true);
      bitsPerSample = view.getUint16(chunkStart + 14, true);
      hasFmt = true;
    } else if (chunkId === "data") {
      const clampedEnd = chunkSize === 0xffffffff
        ? bytes.length
        : Math.min(bytes.length, chunkStart + chunkSize);
      if (clampedEnd < chunkStart) return null;
      dataSlice = bytes.subarray(chunkStart, clampedEnd);
    }

    if (chunkSize === 0xffffffff) break;
    offset = chunkStart + chunkSize + (chunkSize % 2);
  }

  if (!hasFmt || !dataSlice) return null;
  if ((audioFormat !== 1 && audioFormat !== 3) || bitsPerSample < 16) return null;
  if (numChannels < 1 || sampleRate < 8000 || blockAlign < 2) return null;

  const alignedLength = dataSlice.length - (dataSlice.length % blockAlign);
  if (alignedLength <= 0) return null;
  return {
    audioFormat,
    numChannels,
    sampleRate,
    bitsPerSample,
    blockAlign,
    data: dataSlice.subarray(0, alignedLength),
  };
}

export async function mergeWavBlobsWithPauses(
  items: Array<{ blob: Blob; pauseAfterMs: number }>,
): Promise<Blob | null> {
  if (items.length === 0) return null;
  if (items.length === 1) return items[0].blob;

  const parsed: ParsedPcmWav[] = [];
  for (const item of items) {
    const wav = parsePcmWav(await item.blob.arrayBuffer());
    if (!wav) return null;
    parsed.push(wav);
  }

  const fmt = parsed[0];
  for (let i = 1; i < parsed.length; i++) {
    const cur = parsed[i];
    if (
      cur.audioFormat !== fmt.audioFormat ||
      cur.numChannels !== fmt.numChannels ||
      cur.sampleRate !== fmt.sampleRate ||
      cur.bitsPerSample !== fmt.bitsPerSample ||
      cur.blockAlign !== fmt.blockAlign
    ) {
      return null;
    }
  }

  const silenceBytesList = parsed.map((_, index) => {
    if (index === parsed.length - 1) return 0;
    const ms = Math.max(0, items[index].pauseAfterMs || 0);
    return Math.round((fmt.sampleRate * ms) / 1000) * fmt.blockAlign;
  });

  let totalDataBytes = 0;
  for (let i = 0; i < parsed.length; i++) {
    totalDataBytes += parsed[i].data.length + silenceBytesList[i];
  }

  const out = new Uint8Array(44 + totalDataBytes);
  const view = new DataView(out.buffer);
  writeAscii4(out, 0, "RIFF");
  view.setUint32(4, 36 + totalDataBytes, true);
  writeAscii4(out, 8, "WAVE");
  writeAscii4(out, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, fmt.audioFormat, true);
  view.setUint16(22, fmt.numChannels, true);
  view.setUint32(24, fmt.sampleRate, true);
  view.setUint32(28, fmt.sampleRate * fmt.blockAlign, true);
  view.setUint16(32, fmt.blockAlign, true);
  view.setUint16(34, fmt.bitsPerSample, true);
  writeAscii4(out, 36, "data");
  view.setUint32(40, totalDataBytes, true);

  let writeOffset = 44;
  for (let i = 0; i < parsed.length; i++) {
    out.set(parsed[i].data, writeOffset);
    writeOffset += parsed[i].data.length + silenceBytesList[i];
  }

  return new Blob([out], { type: "audio/wav" });
}

function countInternalPauseBreaks(text: string): number {
  const cleaned = stripBreezeVocalTags(text)
    .replace(/\r\n?/g, "\n")
    .trim()
    .replace(/(?:……|\.{3,}|…+|——+|—+|[。？！?!；;，,、.\s])+$/g, "");
  if (!cleaned) return 0;
  const matches = cleaned.match(/(?:……|\.{3,}|…+|——+|—+|[。？！?!；;，,、]+|\.(?=\s)|[ \t]*\n+)/g);
  return matches ? matches.length : 0;
}

export function splitBreezeTtsChunks(text: string, maxChars = 900): PocketTtsSegment[] {
  let remaining = String(text ?? "").replace(/\r\n?/g, "\n").trim();
  if (!hasSpokenWords(remaining)) return [];
  if (remaining.length <= maxChars) {
    return [{ text: remaining, pauseAfterMs: 0 }];
  }

  const chunks: PocketTtsSegment[] = [];
  const minSplit = Math.floor(maxChars / 3);
  while (remaining) {
    if (remaining.length <= maxChars) {
      chunks.push({ text: remaining, pauseAfterMs: 0 });
      break;
    }

    let stop = maxChars;
    for (const chars of ["\n。！？!?…；;", "，、,：:", " \t"]) {
      let best = -1;
      for (const ch of chars) {
        const idx = remaining.lastIndexOf(ch, maxChars - 1);
        if (idx >= minSplit && idx > best) best = idx;
      }
      if (best >= 0) {
        stop = best + 1;
        break;
      }
    }

    for (const [open, close] of [["[", "]"], ["(", ")"]] as const) {
      const start = remaining.lastIndexOf(open, stop - 1);
      const lastClose = remaining.lastIndexOf(close, stop - 1);
      if (
        start >= Math.max(1, stop - 30) &&
        start > lastClose &&
        remaining.slice(stop, stop + 30).includes(close)
      ) {
        stop = start;
      }
    }

    const piece = remaining.slice(0, stop).trim();
    remaining = remaining.slice(stop).trimStart();
    if (piece) {
      chunks.push({
        text: piece,
        pauseAfterMs: remaining ? pauseForDelimiter(piece.slice(-2)) : 0,
      });
    }
  }

  if (chunks.length > 0) {
    chunks[chunks.length - 1].pauseAfterMs = 0;
  }
  return chunks;
}

export async function enhanceWavNaturalPauses(
  blob: Blob,
  options?: {
    minValleyMs?: number;
    targetPauseMs?: number;
    maxExtendMs?: number;
    maxPauses?: number;
  },
): Promise<Blob> {
  const minValleyMs = options?.minValleyMs ?? 100;
  const targetPauseMs = options?.targetPauseMs ?? 380;
  const maxExtendMs = options?.maxExtendMs ?? 220;
  const maxPauses = options?.maxPauses ?? 12;

  if (maxPauses <= 0) return blob;
  const wav = parsePcmWav(await blob.arrayBuffer());
  if (!wav || wav.audioFormat !== 1 || wav.bitsPerSample !== 16) return blob;

  const { sampleRate, numChannels, blockAlign, data } = wav;
  const totalFrames = Math.floor(data.length / blockAlign);
  if (totalFrames < sampleRate * 0.4) return blob;

  const frameSamples = Math.max(1, Math.round(sampleRate * 0.01));
  const numWindows = Math.floor(totalFrames / frameSamples);
  if (numWindows < 4) return blob;

  const srcView = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const rms: number[] = new Array(numWindows);
  for (let w = 0; w < numWindows; w++) {
    let sumSq = 0;
    const baseSample = w * frameSamples;
    for (let s = 0; s < frameSamples; s++) {
      const sampleOffset = (baseSample + s) * blockAlign;
      for (let ch = 0; ch < numChannels; ch++) {
        const sample = srcView.getInt16(sampleOffset + ch * 2, true) / 32768;
        sumSq += sample * sample;
      }
    }
    rms[w] = Math.sqrt(sumSq / (frameSamples * numChannels));
  }

  const sortedRms = [...rms].sort((a, b) => a - b);
  const p90 = sortedRms[Math.min(sortedRms.length - 1, Math.floor(sortedRms.length * 0.9))];
  if (p90 < 0.015) return blob;

  const quietThreshold = Math.max(0.01, p90 * 0.06);
  let speechStart = -1;
  let speechEnd = -1;
  for (let i = 0; i < numWindows; i++) {
    if (rms[i] >= quietThreshold) {
      if (speechStart < 0) speechStart = i;
      speechEnd = i;
    }
  }
  if (speechStart < 0 || speechEnd <= speechStart + 1) return blob;

  type Valley = {
    startFrame: number;
    endFrame: number;
    durMs: number;
    minFrame: number;
    minRms: number;
  };
  const candidates: Valley[] = [];
  let runStart = -1;
  for (let i = speechStart + 1; i < speechEnd; i++) {
    if (rms[i] < quietThreshold) {
      if (runStart < 0) runStart = i;
    } else if (runStart >= 0) {
      const len = i - runStart;
      const durMs = (len * frameSamples * 1000) / sampleRate;
      if (durMs >= minValleyMs && durMs < targetPauseMs) {
        const midStart = runStart + Math.floor(len * 0.2);
        const midEnd = Math.max(midStart + 1, i - Math.floor(len * 0.2));
        let minFrame = midStart;
        let minRms = rms[midStart];
        for (let f = midStart + 1; f < midEnd; f++) {
          if (rms[f] < minRms) {
            minRms = rms[f];
            minFrame = f;
          }
        }
        candidates.push({ startFrame: runStart, endFrame: i, durMs, minFrame, minRms });
      }
      runStart = -1;
    }
  }
  if (runStart >= 0) {
    const len = speechEnd - runStart;
    const durMs = (len * frameSamples * 1000) / sampleRate;
    if (durMs >= minValleyMs && durMs < targetPauseMs) {
      const midStart = runStart + Math.floor(len * 0.2);
      const midEnd = Math.max(midStart + 1, speechEnd - Math.floor(len * 0.2));
      let minFrame = midStart;
      let minRms = rms[midStart];
      for (let f = midStart + 1; f < midEnd; f++) {
        if (rms[f] < minRms) {
          minRms = rms[f];
          minFrame = f;
        }
      }
      candidates.push({ startFrame: runStart, endFrame: speechEnd, durMs, minFrame, minRms });
    }
  }

  if (!candidates.length) return blob;

  const selected = candidates.length > maxPauses
    ? candidates
      .sort((a, b) => b.durMs - a.durMs || a.minRms - b.minRms)
      .slice(0, maxPauses)
      .sort((a, b) => a.startFrame - b.startFrame)
    : candidates;

  const splices: Array<{ spliceSample: number; silenceSamples: number }> = [];
  for (const valley of selected) {
    const extendMs = Math.min(maxExtendMs, targetPauseMs - valley.durMs);
    if (extendMs < 20) continue;
    const spliceSample = Math.min(
      totalFrames,
      valley.minFrame * frameSamples + Math.floor(frameSamples / 2),
    );
    const silenceSamples = Math.round((sampleRate * extendMs) / 1000);
    if (silenceSamples > 0) {
      splices.push({ spliceSample, silenceSamples });
    }
  }
  if (!splices.length) return blob;

  let totalAddedBytes = 0;
  for (const s of splices) totalAddedBytes += s.silenceSamples * blockAlign;
  const totalDataBytes = totalFrames * blockAlign + totalAddedBytes;
  const out = new Uint8Array(44 + totalDataBytes);
  const outView = new DataView(out.buffer);
  writeAscii4(out, 0, "RIFF");
  outView.setUint32(4, 36 + totalDataBytes, true);
  writeAscii4(out, 8, "WAVE");
  writeAscii4(out, 12, "fmt ");
  outView.setUint32(16, 16, true);
  outView.setUint16(20, 1, true);
  outView.setUint16(22, numChannels, true);
  outView.setUint32(24, sampleRate, true);
  outView.setUint32(28, sampleRate * blockAlign, true);
  outView.setUint16(32, blockAlign, true);
  outView.setUint16(34, 16, true);
  writeAscii4(out, 36, "data");
  outView.setUint32(40, totalDataBytes, true);

  const maxFadeSamples = Math.round(sampleRate * 0.008);
  let prevSample = 0;
  let writeOffset = 44;
  for (let i = 0; i <= splices.length; i++) {
    const nextSample = i < splices.length ? splices[i].spliceSample : totalFrames;
    const sliceFrames = nextSample - prevSample;
    const sliceStartByte = writeOffset;
    if (sliceFrames > 0) {
      out.set(data.subarray(prevSample * blockAlign, nextSample * blockAlign), writeOffset);
      writeOffset += sliceFrames * blockAlign;

      if (i > 0) {
        const fadeIn = Math.min(maxFadeSamples, sliceFrames);
        for (let k = 0; k < fadeIn; k++) {
          const gain = k / fadeIn;
          const pos = sliceStartByte + k * blockAlign;
          for (let ch = 0; ch < numChannels; ch++) {
            const val = outView.getInt16(pos + ch * 2, true);
            outView.setInt16(pos + ch * 2, Math.round(val * gain), true);
          }
        }
      }
      if (i < splices.length) {
        const fadeOut = Math.min(maxFadeSamples, sliceFrames);
        const fadeStart = sliceFrames - fadeOut;
        for (let k = 0; k < fadeOut; k++) {
          const gain = (fadeOut - 1 - k) / fadeOut;
          const pos = sliceStartByte + (fadeStart + k) * blockAlign;
          for (let ch = 0; ch < numChannels; ch++) {
            const val = outView.getInt16(pos + ch * 2, true);
            outView.setInt16(pos + ch * 2, Math.round(val * gain), true);
          }
        }
      }
    }

    if (i < splices.length) {
      writeOffset += splices[i].silenceSamples * blockAlign;
    }
    prevSample = nextSample;
  }

  return new Blob([out], { type: "audio/wav" });
}

export async function synthesizePocketSpeechWithPauses(
  text: string,
  settings: PocketTtsSettings,
  preferredVoiceId?: string,
  signal?: AbortSignal,
): Promise<SynthesizedPocketTtsResult> {
  if (settings.provider === "breeze") {
    const chunks = splitBreezeTtsChunks(text);
    if (!chunks.length) throw new Error("没有可合成的语音文本。");
    const voice = resolvePocketBreezeVoice(settings, preferredVoiceId);
    if (!voice) throw new Error("请先拉取并选择 Breeze TTS 预设音色。");

    if (chunks.length === 1) {
      const rawBlob = await synthesizeBreezeTtsSpeech(chunks[0].text, settings, voice, signal);
      const enhancedBlob = await enhanceWavNaturalPauses(rawBlob, {
        maxPauses: countInternalPauseBreaks(chunks[0].text),
      });
      return { mergedBlob: enhancedBlob, segments: [{ blob: enhancedBlob, pauseAfterMs: 0 }] };
    }

    const synthesized: Array<{ blob: Blob; pauseAfterMs: number }> = [];
    for (const chunk of chunks) {
      signal?.throwIfAborted();
      const rawBlob = await synthesizeBreezeTtsSpeech(chunk.text, settings, voice, signal);
      const enhancedBlob = await enhanceWavNaturalPauses(rawBlob, {
        maxPauses: countInternalPauseBreaks(chunk.text),
      });
      synthesized.push({ blob: enhancedBlob, pauseAfterMs: chunk.pauseAfterMs });
    }
    const mergedBlob = await mergeWavBlobsWithPauses(synthesized);
    return { mergedBlob, segments: synthesized };
  }

  const parts = splitPocketTtsSegments(text);
  if (!parts.length) throw new Error("没有可合成的语音文本。");
  if (parts.length === 1) {
    const blob = await synthesizePocketSpeech(parts[0].text, settings, preferredVoiceId, signal);
    return { mergedBlob: blob, segments: [{ blob, pauseAfterMs: 0 }] };
  }

  const synthesized: Array<{ blob: Blob; pauseAfterMs: number }> = [];
  for (const part of parts) {
    signal?.throwIfAborted();
    const blob = await synthesizePocketSpeech(part.text, settings, preferredVoiceId, signal);
    synthesized.push({ blob, pauseAfterMs: part.pauseAfterMs });
  }
  const mergedBlob = await mergeWavBlobsWithPauses(synthesized);
  return { mergedBlob, segments: synthesized };
}

export async function analyzePocketWavBlob(
  blob: Blob,
  barCount = 20,
): Promise<{ durationSeconds: number; waveform: number[] } | null> {
  const wav = parsePcmWav(await blob.arrayBuffer());
  if (!wav) return null;
  const { audioFormat, numChannels, sampleRate, bitsPerSample, blockAlign, data } = wav;
  const bytesPerSample = Math.floor(bitsPerSample / 8);
  const isFloat32 = audioFormat === 3 && bitsPerSample === 32;
  const isPcm16 = audioFormat === 1 && bitsPerSample === 16;
  const isPcm24 = audioFormat === 1 && bitsPerSample === 24;
  const isPcm32 = audioFormat === 1 && bitsPerSample === 32;
  if (!isFloat32 && !isPcm16 && !isPcm24 && !isPcm32) return null;

  const totalFrames = Math.floor(data.length / blockAlign);
  if (totalFrames <= 0 || sampleRate <= 0) return null;
  const durationSeconds = totalFrames / sampleRate;
  const count = Math.max(6, Math.min(28, Math.round(barCount)));
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const rmsValues: number[] = new Array(count).fill(0);

  for (let i = 0; i < count; i += 1) {
    const startFrame = Math.floor((i * totalFrames) / count);
    const endFrame = Math.max(startFrame + 1, Math.floor(((i + 1) * totalFrames) / count));
    const frameCount = Math.min(totalFrames, endFrame) - startFrame;
    if (frameCount <= 0) continue;
    const stride = Math.max(1, Math.floor(frameCount / 512));
    let sumSq = 0;
    let samples = 0;
    for (let f = startFrame; f < startFrame + frameCount; f += stride) {
      const base = f * blockAlign;
      for (let ch = 0; ch < numChannels; ch += 1) {
        const offset = base + ch * bytesPerSample;
        if (offset + bytesPerSample > data.byteLength) continue;
        let sample = 0;
        if (isFloat32) {
          sample = view.getFloat32(offset, true);
        } else if (isPcm16) {
          sample = view.getInt16(offset, true) / 32768;
        } else if (isPcm24) {
          const b0 = data[offset];
          const b1 = data[offset + 1];
          const b2 = data[offset + 2];
          let val = (b2 << 16) | (b1 << 8) | b0;
          if (val & 0x800000) val |= ~0xffffff;
          sample = val / 8388608;
        } else if (isPcm32) {
          sample = view.getInt32(offset, true) / 2147483648;
        }
        if (Number.isFinite(sample)) {
          sumSq += sample * sample;
          samples += 1;
        }
      }
    }
    rmsValues[i] = samples > 0 ? Math.sqrt(sumSq / samples) : 0;
  }

  const sorted = [...rmsValues].sort((a, b) => a - b);
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
  const maxRms = sorted[sorted.length - 1] ?? 0;
  const ref = p95 > 0 ? p95 : maxRms;
  if (ref < 0.001) {
    const gentle = Array.from({ length: count }, (_, i) => {
      const pos = count <= 1 ? 0.5 : i / (count - 1);
      return Math.round(22 + 12 * Math.sin(Math.PI * pos));
    });
    return { durationSeconds, waveform: gentle };
  }

  const waveform = rmsValues.map(value => {
    const norm = Math.pow(Math.min(1, value / ref), 0.72);
    return Math.max(16, Math.min(100, Math.round(16 + norm * 84)));
  });
  return { durationSeconds, waveform };
}
