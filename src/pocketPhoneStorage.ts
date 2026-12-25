import type { PocketPromptOverrides } from "./pocketPhonePrompts.ts";
import type { PocketTtsSettings } from "./pocketTts.ts";
import { emptyPocketState, normalizePocketState, pocketStorageKey, type PocketState } from "./pocketPhoneState.ts";
import type { PocketLibraryCharacter } from "./pocketFriendLibrary.ts";
import { ensurePocketWechatClock, stampPocketWechatTimes } from "./pocketWechatClock.ts";
import { emptyRedState, normalizeRedState, redStorageKey, type RedState } from "./pocketXiaohongshuState.ts";

export const POCKET_STORAGE_UPDATED = "renge:pocket-storage-updated";

export type PocketStorageUpdateDetail =
  | { kind: "phone"; sessionId: string; state: PocketState }
  | { kind: "red"; sessionId: string; state: RedState }
  | { kind: "prompts"; prompts: PocketPromptOverrides }
  | { kind: "library"; characters: PocketLibraryCharacter[] }
  | { kind: "tts"; settings: PocketTtsSettings };

let persistentStoreReady = false;
const hydratedPhoneSessions = new Map<string, PocketState>();
const hydratedRedSessions = new Map<string, RedState>();
const POCKET_PHONE_PENDING_PREFIX = "renge_pocket_phone_pending_v1:";
const POCKET_RED_PENDING_PREFIX = "renge_pocket_red_pending_v1:";
const POCKET_PROMPTS_PENDING_KEY = "renge_pocket_prompts_pending_v1";
const POCKET_LIBRARY_PENDING_KEY = "renge_pocket_library_pending_v1";
const POCKET_TTS_PENDING_KEY = "renge_pocket_tts_pending_v1";
const phonePendingRevisions = new Map<string, string>();
const redPendingRevisions = new Map<string, string>();
let promptsPendingRevision: string | null = null;
let libraryPendingRevision: string | null = null;
let ttsPendingRevision: string | null = null;
let pocketPendingSeq = 0;

function markPocketSessionPending(kind: "phone" | "red", sessionId: string) {
  if (!sessionId) return;
  const revision = `${Date.now()}:${++pocketPendingSeq}`;
  const map = kind === "phone" ? phonePendingRevisions : redPendingRevisions;
  const prefix = kind === "phone" ? POCKET_PHONE_PENDING_PREFIX : POCKET_RED_PENDING_PREFIX;
  map.set(sessionId, revision);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(`${prefix}${sessionId}`, revision);
    }
  } catch {
    // Ignore when localStorage is unavailable or full.
  }
}

export function markPocketGlobalPending(kind: "prompts" | "library" | "tts") {
  const revision = `${Date.now()}:${++pocketPendingSeq}`;
  if (kind === "prompts") promptsPendingRevision = revision;
  else if (kind === "library") libraryPendingRevision = revision;
  else ttsPendingRevision = revision;
  try {
    if (typeof localStorage !== "undefined") {
      const key = kind === "prompts" ? POCKET_PROMPTS_PENDING_KEY : kind === "library" ? POCKET_LIBRARY_PENDING_KEY : POCKET_TTS_PENDING_KEY;
      localStorage.setItem(key, revision);
    }
  } catch {
    // Ignore when localStorage is unavailable or full.
  }
}

export function hasPocketGlobalPending(kind: "prompts" | "library" | "tts"): boolean {
  try {
    if (typeof localStorage !== "undefined") {
      const key = kind === "prompts" ? POCKET_PROMPTS_PENDING_KEY : kind === "library" ? POCKET_LIBRARY_PENDING_KEY : POCKET_TTS_PENDING_KEY;
      const rev = localStorage.getItem(key);
      if (rev) {
        if (kind === "prompts") promptsPendingRevision = rev;
        else if (kind === "library") libraryPendingRevision = rev;
        else ttsPendingRevision = rev;
        return true;
      }
    }
  } catch {
    // Ignore localStorage read errors.
  }
  return kind === "prompts" ? Boolean(promptsPendingRevision) : kind === "library" ? Boolean(libraryPendingRevision) : Boolean(ttsPendingRevision);
}

export type PocketPendingRevisions = {
  phone: Map<string, string>;
  red: Map<string, string>;
  prompts: string | null;
  library: string | null;
  tts: string | null;
};

export function capturePocketPendingRevisions(): PocketPendingRevisions {
  return {
    phone: new Map(phonePendingRevisions),
    red: new Map(redPendingRevisions),
    prompts: promptsPendingRevision,
    library: libraryPendingRevision,
    tts: ttsPendingRevision,
  };
}

export function clearPocketPendingRevisions(captured: PocketPendingRevisions) {
  for (const [sessionId, revision] of captured.phone) {
    if (phonePendingRevisions.get(sessionId) === revision) {
      phonePendingRevisions.delete(sessionId);
      try {
        if (typeof localStorage !== "undefined" && localStorage.getItem(`${POCKET_PHONE_PENDING_PREFIX}${sessionId}`) === revision) {
          localStorage.removeItem(`${POCKET_PHONE_PENDING_PREFIX}${sessionId}`);
        }
      } catch {
        // Ignore cleanup failure.
      }
    }
  }
  for (const [sessionId, revision] of captured.red) {
    if (redPendingRevisions.get(sessionId) === revision) {
      redPendingRevisions.delete(sessionId);
      try {
        if (typeof localStorage !== "undefined" && localStorage.getItem(`${POCKET_RED_PENDING_PREFIX}${sessionId}`) === revision) {
          localStorage.removeItem(`${POCKET_RED_PENDING_PREFIX}${sessionId}`);
        }
      } catch {
        // Ignore cleanup failure.
      }
    }
  }
  if (captured.prompts && promptsPendingRevision === captured.prompts) {
    promptsPendingRevision = null;
    try {
      if (typeof localStorage !== "undefined" && localStorage.getItem(POCKET_PROMPTS_PENDING_KEY) === captured.prompts) {
        localStorage.removeItem(POCKET_PROMPTS_PENDING_KEY);
      }
    } catch {
      // Ignore cleanup failure.
    }
  }
  if (captured.library && libraryPendingRevision === captured.library) {
    libraryPendingRevision = null;
    try {
      if (typeof localStorage !== "undefined" && localStorage.getItem(POCKET_LIBRARY_PENDING_KEY) === captured.library) {
        localStorage.removeItem(POCKET_LIBRARY_PENDING_KEY);
      }
    } catch {
      // Ignore cleanup failure.
    }
  }
  if (captured.tts && ttsPendingRevision === captured.tts) {
    ttsPendingRevision = null;
    try {
      if (typeof localStorage !== "undefined" && localStorage.getItem(POCKET_TTS_PENDING_KEY) === captured.tts) {
        localStorage.removeItem(POCKET_TTS_PENDING_KEY);
      }
    } catch {
      // Ignore cleanup failure.
    }
  }
}

export function setPocketPersistentStoreReady(ready: boolean) {
  persistentStoreReady = ready;
}

export function isPocketPersistentStoreReady() {
  return persistentStoreReady;
}

export function dispatchPocketStorageUpdate(detail: PocketStorageUpdateDetail) {
  if (typeof window === "undefined" || typeof CustomEvent !== "function") return;
  window.dispatchEvent(new CustomEvent<PocketStorageUpdateDetail>(POCKET_STORAGE_UPDATED, { detail }));
}

export function subscribePocketStorageUpdates(listener: (detail: PocketStorageUpdateDetail) => void) {
  if (typeof window === "undefined") return () => {};
  const handler = (event: Event) => {
    listener((event as CustomEvent<PocketStorageUpdateDetail>).detail);
  };
  window.addEventListener(POCKET_STORAGE_UPDATED, handler);
  return () => window.removeEventListener(POCKET_STORAGE_UPDATED, handler);
}

export function hasPocketSessionState(sessionId: string): boolean {
  if (!sessionId) return false;
  if (hydratedPhoneSessions.has(sessionId)) return true;
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(pocketStorageKey(sessionId)) !== null;
  } catch {
    return false;
  }
}

export function readPocketSessionState(sessionId: string): PocketState {
  if (sessionId && hydratedPhoneSessions.has(sessionId)) {
    return hydratedPhoneSessions.get(sessionId)!;
  }
  try {
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem(pocketStorageKey(sessionId)) : null;
    if (saved !== null) return normalizePocketState(JSON.parse(saved));
  } catch {
    // Fall back to empty state when local storage is missing or malformed.
  }
  return emptyPocketState();
}

export function writePocketSessionState(
  sessionId: string,
  state: PocketState,
  options: { notifyAppData?: boolean; warningMessage?: string } = {},
): string {
  if (persistentStoreReady && sessionId) {
    hydratedPhoneSessions.set(sessionId, state);
  }
  let warning = "";
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(pocketStorageKey(sessionId), JSON.stringify(state));
    }
  } catch {
    if (!persistentStoreReady) {
      warning = options.warningMessage || "手机存储空间不足或不可用，这次改动暂未保存。请保留当前页面。";
    }
  }
  if (options.notifyAppData !== false && sessionId) {
    markPocketSessionPending("phone", sessionId);
    dispatchPocketStorageUpdate({ kind: "phone", sessionId, state });
  }
  return warning;
}

export function readRedSessionState(sessionId: string): RedState {
  if (sessionId && hydratedRedSessions.has(sessionId)) {
    return hydratedRedSessions.get(sessionId)!;
  }
  try {
    const saved = typeof localStorage !== "undefined" ? localStorage.getItem(redStorageKey(sessionId)) : null;
    if (saved !== null) return normalizeRedState(JSON.parse(saved));
  } catch {
    // Fall back to empty state when local storage is missing or malformed.
  }
  return emptyRedState();
}

export function writeRedSessionState(
  sessionId: string,
  state: RedState,
  options: { notifyAppData?: boolean; warningMessage?: string } = {},
): string {
  if (persistentStoreReady && sessionId) {
    hydratedRedSessions.set(sessionId, state);
  }
  let warning = "";
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(redStorageKey(sessionId), JSON.stringify(state));
    }
  } catch {
    if (!persistentStoreReady) {
      warning = options.warningMessage || "手机存储空间不足，这次改动暂未保存，请保留当前页面。";
    }
  }
  if (options.notifyAppData !== false && sessionId) {
    markPocketSessionPending("red", sessionId);
    dispatchPocketStorageUpdate({ kind: "red", sessionId, state });
  }
  return warning;
}

export function hydratePocketSessionStates(
  sessions: ReadonlyArray<{ id: string; pocketPhone?: unknown; pocketXiaohongshu?: unknown }>,
  persistentReady: boolean,
) {
  persistentStoreReady = persistentReady;
  hydratedPhoneSessions.clear();
  hydratedRedSessions.clear();
  const migratedPhones = new Map<string, PocketState>();
  const migratedReds = new Map<string, RedState>();

  for (const session of sessions) {
    if (!session.id) continue;
    let hasPendingPhone = false;
    let hasPendingRed = false;
    try {
      if (typeof localStorage !== "undefined") {
        const pendingPhoneRev = localStorage.getItem(`${POCKET_PHONE_PENDING_PREFIX}${session.id}`);
        if (pendingPhoneRev) {
          hasPendingPhone = true;
          phonePendingRevisions.set(session.id, pendingPhoneRev);
        }
        const pendingRedRev = localStorage.getItem(`${POCKET_RED_PENDING_PREFIX}${session.id}`);
        if (pendingRedRev) {
          hasPendingRed = true;
          redPendingRevisions.set(session.id, pendingRedRev);
        }
      }
    } catch {
      // Ignore localStorage read errors.
    }

    if (!hasPendingPhone && session.pocketPhone !== undefined && session.pocketPhone !== null) {
      const normalized = stampPocketWechatTimes(ensurePocketWechatClock(normalizePocketState(session.pocketPhone)));
      hydratedPhoneSessions.set(session.id, normalized);
      try {
        localStorage.setItem(pocketStorageKey(session.id), JSON.stringify(normalized));
      } catch {
        // Authoritative copy remains in RengeAppData.
      }
    } else {
      let restoredFromLocal = false;
      try {
        const raw = localStorage.getItem(pocketStorageKey(session.id));
        if (raw !== null) {
          const normalized = stampPocketWechatTimes(ensurePocketWechatClock(normalizePocketState(JSON.parse(raw))));
          hydratedPhoneSessions.set(session.id, normalized);
          migratedPhones.set(session.id, normalized);
          restoredFromLocal = true;
        }
      } catch {
        // Ignore malformed legacy localStorage entry.
      }
      if (!restoredFromLocal && session.pocketPhone !== undefined && session.pocketPhone !== null) {
        const normalized = stampPocketWechatTimes(ensurePocketWechatClock(normalizePocketState(session.pocketPhone)));
        hydratedPhoneSessions.set(session.id, normalized);
      }
    }

    if (!hasPendingRed && session.pocketXiaohongshu !== undefined && session.pocketXiaohongshu !== null) {
      const normalized = normalizeRedState(session.pocketXiaohongshu);
      hydratedRedSessions.set(session.id, normalized);
      try {
        localStorage.setItem(redStorageKey(session.id), JSON.stringify(normalized));
      } catch {
        // Authoritative copy remains in RengeAppData.
      }
    } else {
      let restoredFromLocal = false;
      try {
        const raw = localStorage.getItem(redStorageKey(session.id));
        if (raw !== null) {
          const normalized = normalizeRedState(JSON.parse(raw));
          hydratedRedSessions.set(session.id, normalized);
          migratedReds.set(session.id, normalized);
          restoredFromLocal = true;
        }
      } catch {
        // Ignore malformed legacy localStorage entry.
      }
      if (!restoredFromLocal && session.pocketXiaohongshu !== undefined && session.pocketXiaohongshu !== null) {
        const normalized = normalizeRedState(session.pocketXiaohongshu);
        hydratedRedSessions.set(session.id, normalized);
      }
    }
  }

  return { migratedPhones, migratedReds };
}

export function clearPocketSessionStorage(sessionId: string) {
  if (!sessionId) return;
  hydratedPhoneSessions.delete(sessionId);
  hydratedRedSessions.delete(sessionId);
  phonePendingRevisions.delete(sessionId);
  redPendingRevisions.delete(sessionId);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(pocketStorageKey(sessionId));
      localStorage.removeItem(redStorageKey(sessionId));
      localStorage.removeItem(`${POCKET_PHONE_PENDING_PREFIX}${sessionId}`);
      localStorage.removeItem(`${POCKET_RED_PENDING_PREFIX}${sessionId}`);
    }
  } catch {
    // Ignore localStorage cleanup failure when authoritative state is cleared.
  }
}

export { persistAppImageDataUrl as persistPocketPhotoDataUrl } from "./appDataPersistenceUtils.ts";
