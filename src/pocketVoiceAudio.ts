import {
  analyzePocketWavBlob,
  isPocketTtsReady,
  synthesizePocketSpeechWithPauses,
  type PocketTtsSettings,
} from "./pocketTts.ts";

export type PocketCachedVoiceAudio = {
  mergedBlob: Blob | null;
  segments: Array<{ blob: Blob; pauseAfterMs: number }>;
  durationSeconds?: number;
  waveform?: number[];
};

export type PocketVoicePlaybackStatus = "idle" | "loading" | "playing" | "error";

export type PocketVoicePlaybackState = {
  messageId: string | null;
  status: PocketVoicePlaybackStatus;
  progress: number;
  currentTime: number;
  duration: number;
  errorMessageId?: string;
  error?: string;
};

type StoredClipRecord = {
  messageId: string;
  blob: Blob;
  durationSeconds?: number;
  waveform?: number[];
  updatedAt: number;
};

const DB_NAME = "renge_pocket_voice_audio_v1";
const DB_VERSION = 1;
const STORE_NAME = "clips";
const MAX_MEMORY_ENTRIES = 60;
const MAX_IDB_ENTRIES = 100;

const IDLE_STATE: PocketVoicePlaybackState = {
  messageId: null,
  status: "idle",
  progress: 0,
  currentTime: 0,
  duration: 0,
};

const memoryCache = new Map<string, PocketCachedVoiceAudio>();
const listeners = new Set<() => void>();

let state: PocketVoicePlaybackState = IDLE_STATE;
let dbPromise: Promise<IDBDatabase | null> | null = null;
let playSeq = 0;
let activeAbort: AbortController | null = null;
let activeAudio: HTMLAudioElement | null = null;
let activeUrl: string | null = null;
let pauseTimer: ReturnType<typeof setTimeout> | null = null;
let rafId: number | null = null;
let resolveActivePlay: ((result: "played" | "aborted" | "error") => void) | null = null;

function emitState(next: PocketVoicePlaybackState) {
  state = next;
  for (const listener of [...listeners]) {
    listener();
  }
}

export function getPocketVoicePlaybackState(): PocketVoicePlaybackState {
  return state;
}

export function subscribePocketVoicePlayback(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function setMemoryCache(messageId: string, audio: PocketCachedVoiceAudio) {
  if (!messageId) return;
  if (memoryCache.has(messageId)) {
    memoryCache.delete(messageId);
  }
  memoryCache.set(messageId, audio);
  while (memoryCache.size > MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey === undefined) break;
    memoryCache.delete(oldestKey);
  }
}

function openVoiceDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase | null>(resolve => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        try {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            const store = db.createObjectStore(STORE_NAME, { keyPath: "messageId" });
            store.createIndex("updatedAt", "updatedAt", { unique: false });
          }
        } catch {
          // Ignore upgrade errors in restricted browsers.
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function pruneOldIdbClips(db: IDBDatabase): Promise<void> {
  try {
    await new Promise<void>(resolve => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const countReq = store.count();
      countReq.onsuccess = () => {
        const excess = countReq.result - MAX_IDB_ENTRIES;
        if (excess <= 0) return;
        const index = store.index("updatedAt");
        let deleted = 0;
        const cursorReq = index.openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor || deleted >= excess) return;
          cursor.delete();
          deleted += 1;
          cursor.continue();
        };
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Best-effort cleanup.
  }
}

export function hasMemoryPocketVoiceAudio(messageId: string): boolean {
  return Boolean(messageId && memoryCache.has(messageId));
}

export async function cachePocketVoiceAudio(
  messageId: string,
  audio: PocketCachedVoiceAudio,
): Promise<void> {
  if (!messageId) return;
  setMemoryCache(messageId, audio);
  if (!audio.mergedBlob) return;
  try {
    const db = await openVoiceDb();
    if (!db) return;
    const record: StoredClipRecord = {
      messageId,
      blob: audio.mergedBlob,
      ...(typeof audio.durationSeconds === "number" && Number.isFinite(audio.durationSeconds)
        ? { durationSeconds: audio.durationSeconds }
        : {}),
      ...(audio.waveform?.length ? { waveform: audio.waveform } : {}),
      updatedAt: Date.now(),
    };
    await new Promise<void>(resolve => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
    void pruneOldIdbClips(db);
  } catch {
    // Memory cache still keeps the audio playable during this session.
  }
}

export async function getCachedPocketVoiceAudio(
  messageId: string,
): Promise<PocketCachedVoiceAudio | null> {
  if (!messageId) return null;
  const cached = memoryCache.get(messageId);
  if (cached) {
    // Refresh LRU position.
    memoryCache.delete(messageId);
    memoryCache.set(messageId, cached);
    return cached;
  }
  try {
    const db = await openVoiceDb();
    if (!db) return null;
    const record = await new Promise<StoredClipRecord | null>(resolve => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(messageId);
      req.onsuccess = () => resolve((req.result as StoredClipRecord | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
    if (!record || !(record.blob instanceof Blob) || !record.blob.size) return null;
    const restored: PocketCachedVoiceAudio = {
      mergedBlob: record.blob,
      segments: [{ blob: record.blob, pauseAfterMs: 0 }],
      ...(typeof record.durationSeconds === "number" ? { durationSeconds: record.durationSeconds } : {}),
      ...(Array.isArray(record.waveform) && record.waveform.length ? { waveform: record.waveform } : {}),
    };
    setMemoryCache(messageId, restored);
    return restored;
  } catch {
    return null;
  }
}

export async function deletePocketVoiceAudio(messageId: string): Promise<void> {
  if (!messageId) return;
  memoryCache.delete(messageId);
  if (state.messageId === messageId || state.errorMessageId === messageId) {
    stopPocketVoicePlayback();
  }
  try {
    const db = await openVoiceDb();
    if (!db) return;
    await new Promise<void>(resolve => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(messageId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Ignore storage cleanup failures.
  }
}

function stopProgressLoop() {
  if (rafId !== null) {
    try { cancelAnimationFrame(rafId); } catch { /* Ignore */ }
    rafId = null;
  }
}

function cleanupActiveAudio() {
  stopProgressLoop();
  if (pauseTimer !== null) {
    clearTimeout(pauseTimer);
    pauseTimer = null;
  }
  const audio = activeAudio;
  const url = activeUrl;
  activeAudio = null;
  activeUrl = null;
  if (audio) {
    try {
      audio.onended = null;
      audio.onerror = null;
      audio.ontimeupdate = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    } catch {
      // Ignore cleanup errors.
    }
  }
  if (url) {
    try { URL.revokeObjectURL(url); } catch { /* Ignore */ }
  }
}

function settleActivePlay(result: "played" | "aborted" | "error") {
  const resolver = resolveActivePlay;
  resolveActivePlay = null;
  resolver?.(result);
}

export function stopPocketVoicePlayback() {
  playSeq += 1;
  if (activeAbort) {
    const controller = activeAbort;
    activeAbort = null;
    try { controller.abort(); } catch { /* Ignore */ }
  }
  cleanupActiveAudio();
  settleActivePlay("aborted");
  if (state !== IDLE_STATE) {
    emitState(IDLE_STATE);
  }
}

export type PlayPocketVoiceOptions = {
  text: string;
  durationHint: number;
  tts?: PocketTtsSettings;
  preferredVoiceId?: string;
  cached?: PocketCachedVoiceAudio | null;
  autoPlay?: boolean;
  signal?: AbortSignal;
  onSynthesized?: (meta: { seconds: number; waveform?: number[] }) => void;
  onPlayStart?: () => void;
};

export async function playPocketVoiceMessage(
  messageId: string,
  options: PlayPocketVoiceOptions,
): Promise<"played" | "aborted" | "error"> {
  stopPocketVoicePlayback();
  const seq = ++playSeq;
  const controller = new AbortController();
  activeAbort = controller;

  const callerSignal = options.signal;
  const onCallerAbort = () => {
    if (seq !== playSeq) return;
    stopPocketVoicePlayback();
  };
  if (callerSignal?.aborted) {
    if (activeAbort === controller) activeAbort = null;
    return "aborted";
  }
  callerSignal?.addEventListener("abort", onCallerAbort, { once: true });

  const finish = (result: "played" | "aborted" | "error", errorMessage?: string) => {
    callerSignal?.removeEventListener("abort", onCallerAbort);
    if (activeAbort === controller) activeAbort = null;
    if (seq !== playSeq) return result;
    cleanupActiveAudio();
    if (result === "error" && !options.autoPlay) {
      emitState({
        messageId: null,
        status: "error",
        progress: 0,
        currentTime: 0,
        duration: 0,
        errorMessageId: messageId,
        error: errorMessage || "语音播放失败。",
      });
    } else if (state !== IDLE_STATE) {
      emitState(IDLE_STATE);
    }
    settleActivePlay(result);
    return result;
  };

  try {
    let audioData: PocketCachedVoiceAudio | null = options.cached || null;
    if (!audioData) {
      audioData = await getCachedPocketVoiceAudio(messageId);
      if (seq !== playSeq || controller.signal.aborted) return finish("aborted");
    }

    if (!audioData) {
      if (!options.tts || !isPocketTtsReady(options.tts, options.preferredVoiceId)) {
        return finish("aborted");
      }
      emitState({
        messageId,
        status: "loading",
        progress: 0,
        currentTime: 0,
        duration: Math.max(1, options.durationHint || 1),
      });
      const synth = await synthesizePocketSpeechWithPauses(
        options.text,
        options.tts,
        options.preferredVoiceId,
        controller.signal,
      );
      if (seq !== playSeq || controller.signal.aborted) return finish("aborted");
      const analysis = synth.mergedBlob ? await analyzePocketWavBlob(synth.mergedBlob) : null;
      if (seq !== playSeq || controller.signal.aborted) return finish("aborted");
      const seconds = analysis?.durationSeconds
        ? Math.max(1, Math.min(60, Math.round(analysis.durationSeconds)))
        : Math.max(1, Math.min(60, Math.round(options.durationHint || 1)));
      audioData = {
        mergedBlob: synth.mergedBlob,
        segments: synth.segments,
        durationSeconds: analysis?.durationSeconds ?? seconds,
        ...(analysis?.waveform ? { waveform: analysis.waveform } : {}),
      };
      await cachePocketVoiceAudio(messageId, audioData);
      options.onSynthesized?.({ seconds, waveform: analysis?.waveform });
    }

    const totalHint = Math.max(
      0.2,
      audioData.durationSeconds || options.durationHint || 1,
    );
    const items = audioData.mergedBlob
      ? [{ blob: audioData.mergedBlob, pauseAfterMs: 0 }]
      : audioData.segments;
    if (!items.length) return finish("aborted");

    return await new Promise<"played" | "aborted" | "error">(resolve => {
      resolveActivePlay = resolve;
      let startedNotified = false;

      const playSegmentAt = (index: number) => {
        if (seq !== playSeq || controller.signal.aborted) {
          finish("aborted");
          return;
        }
        const segment = items[index];
        if (!segment) {
          finish("played");
          return;
        }
        const blobUrl = URL.createObjectURL(segment.blob);
        const element = new Audio(blobUrl);
        activeAudio = element;
        activeUrl = blobUrl;

        const computeProgress = () => {
          const duration = Number.isFinite(element.duration) && element.duration > 0
            ? element.duration
            : totalHint;
          const currentTime = Math.max(0, element.currentTime || 0);
          const progress = items.length === 1
            ? Math.max(0, Math.min(1, currentTime / duration))
            : Math.max(0, Math.min(1, (index + Math.min(1, currentTime / duration)) / items.length));
          return { duration: items.length === 1 ? duration : totalHint, currentTime, progress };
        };

        const syncProgress = () => {
          if (seq !== playSeq || activeAudio !== element) return;
          const { duration, currentTime, progress } = computeProgress();
          emitState({
            messageId,
            status: "playing",
            progress,
            currentTime,
            duration,
          });
        };

        const startProgressLoop = () => {
          stopProgressLoop();
          if (typeof requestAnimationFrame !== "function") return;
          const tick = () => {
            if (seq !== playSeq || activeAudio !== element || element.paused || element.ended) {
              rafId = null;
              return;
            }
            syncProgress();
            rafId = requestAnimationFrame(tick);
          };
          rafId = requestAnimationFrame(tick);
        };

        element.ontimeupdate = syncProgress;
        element.onended = () => {
          if (seq !== playSeq) return;
          cleanupActiveAudio();
          const nextIndex = index + 1;
          if (nextIndex >= items.length) {
            finish("played");
            return;
          }
          const delay = Math.max(0, segment.pauseAfterMs || 0);
          pauseTimer = setTimeout(() => {
            pauseTimer = null;
            playSegmentAt(nextIndex);
          }, delay);
        };
        element.onerror = () => {
          if (seq !== playSeq) return;
          finish("error", "语音播放失败，请检查音频格式。");
        };

        void element.play().then(() => {
          if (seq !== playSeq || controller.signal.aborted) {
            cleanupActiveAudio();
            finish("aborted");
            return;
          }
          if (!startedNotified) {
            startedNotified = true;
            options.onPlayStart?.();
          }
          syncProgress();
          startProgressLoop();
        }).catch(err => {
          if (seq !== playSeq || controller.signal.aborted) {
            finish("aborted");
            return;
          }
          if (options.autoPlay) {
            finish("aborted");
            return;
          }
          finish("error", err instanceof Error ? err.message : "语音播放失败。");
        });
      };

      playSegmentAt(0);
    });
  } catch (err) {
    if (seq !== playSeq || controller.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) {
      return finish("aborted");
    }
    if (options.autoPlay) {
      return finish("aborted");
    }
    return finish("error", err instanceof Error ? err.message : "语音合成失败。");
  }
}

export async function clearPocketVoiceAudioCacheForTests(): Promise<void> {
  stopPocketVoicePlayback();
  memoryCache.clear();
  try {
    const db = await openVoiceDb();
    if (!db) return;
    await new Promise<void>(resolve => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Ignore.
  }
}
