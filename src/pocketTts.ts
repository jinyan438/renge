import { dispatchPocketStorageUpdate, isPocketPersistentStoreReady, markPocketGlobalPending } from "./pocketPhoneStorage.ts";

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

export type PocketTtsSettings = {
  enabled: boolean;
  apiUrl: string;
  voices: PocketGptSovitsVoice[];
  activeVoiceId: string;
  speedFactor: number;
  topK: number;
  topP: number;
  temperature: number;
};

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
    apiUrl: "",
    voices: [],
    activeVoiceId: "",
    speedFactor: 1.0,
    topK: 5,
    topP: 1.0,
    temperature: 1.0,
  };
}

export function normalizeGptSovitsApiUrl(value: unknown): string {
  let url = String(value ?? "").trim().replace(/\/+$/, "").replace(/\/(?:tts|voices|docs)$/i, "");
  if (url && !/^[a-z][a-z\d+.-]*:\/\//i.test(url)) url = `http://${url}`;
  return url;
}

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

  return {
    enabled: value.enabled === true,
    apiUrl: normalizeGptSovitsApiUrl(value.apiUrl),
    voices,
    activeVoiceId,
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

export function isPocketGptSovitsVoiceValid(voice: PocketGptSovitsVoice | null | undefined): voice is PocketGptSovitsVoice {
  return Boolean(voice && voice.gptPath.trim() && voice.sovitsPath.trim() && voice.refAudioPath.trim());
}

export function isPocketGptSovitsReady(settings: PocketTtsSettings, preferredVoiceId?: string): boolean {
  return (
    settings.enabled &&
    Boolean(normalizeGptSovitsApiUrl(settings.apiUrl)) &&
    isPocketGptSovitsVoiceValid(resolvePocketTtsVoice(settings, preferredVoiceId))
  );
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
    if (!text) return `GPT-SoVITS 请求失败（HTTP ${response.status}）`;
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed.error === "string" && parsed.error.trim()) {
        return parsed.error.trim();
      }
    } catch {
      // Plain text error body.
    }
    return `GPT-SoVITS HTTP ${response.status}: ${text.slice(0, 300)}`;
  } catch {
    return `GPT-SoVITS 请求失败（HTTP ${response.status}）`;
  }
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
