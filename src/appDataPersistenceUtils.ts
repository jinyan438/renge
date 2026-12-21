export function createShallowReferencePatch<T extends object>(
  current: T,
  previous: T | null,
  omittedKeys: ReadonlySet<keyof T> = new Set(),
): Partial<T> {
  const patch: Partial<T> = {};
  for (const key of Object.keys(current) as Array<keyof T>) {
    if (omittedKeys.has(key)) continue;
    if (previous && current[key] === previous[key]) continue;
    patch[key] = current[key];
  }
  return patch;
}

export function createPersistentReferenceBaseline<T extends object>(
  current: T,
  persisted: Partial<T>,
  dirtyKeys: ReadonlySet<keyof T> = new Set(),
) {
  const baseline = { ...current };
  for (const key of Object.keys(baseline) as Array<keyof T>) {
    if (
      dirtyKeys.has(key) ||
      !Object.prototype.hasOwnProperty.call(persisted, key) ||
      !areJsonValuesEqual(current[key], persisted[key])
    ) {
      delete baseline[key];
    }
  }
  return baseline;
}

export function areJsonValuesEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (
    (typeof left === "number" && !Number.isFinite(left) && right === null) ||
    (typeof right === "number" && !Number.isFinite(right) && left === null)
  ) {
    return true;
  }
  if (typeof left !== typeof right || !left || !right) return false;
  if (typeof left !== "object") return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    const normalizeArrayValue = (value: unknown) =>
      value === undefined || typeof value === "function" || typeof value === "symbol"
        ? null
        : value;
    for (let index = 0; index < left.length; index += 1) {
      if (
        !areJsonValuesEqual(
          normalizeArrayValue(left[index]),
          normalizeArrayValue(right[index]),
        )
      ) {
        return false;
      }
    }
    return true;
  }
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const isPersistedObjectValue = (value: unknown) =>
    value !== undefined && typeof value !== "function" && typeof value !== "symbol";
  const leftKeys = Object.keys(leftRecord).filter((key) =>
    isPersistedObjectValue(leftRecord[key]),
  );
  const rightKeys = Object.keys(rightRecord).filter((key) =>
    isPersistedObjectValue(rightRecord[key]),
  );
  return leftKeys.length === rightKeys.length && leftKeys.every(
    (key) =>
      Object.prototype.hasOwnProperty.call(rightRecord, key) &&
      areJsonValuesEqual(leftRecord[key], rightRecord[key]),
  );
}

export function hasMeaningfulPatchChanges<T extends object>(
  patch: Partial<T>,
  ignoredKeys: ReadonlySet<keyof T>,
) {
  return (Object.keys(patch) as Array<keyof T>).some((key) => !ignoredKeys.has(key));
}

export type ChatSessionPatch<T> = {
  upserts: Array<{ session: T; expectedVersion: string | null; messagesPatch?: { order: string[]; upserts: Array<{ id: string }> } }>;
  deletes: Array<{ id: string; expectedVersion: string | null }>;
};

export function createChatSessionPatch<T extends { id: string }>(
  current: readonly T[],
  previous: readonly T[],
  versions: Readonly<Record<string, string>>,
  { messageDeltas = false } = {},
): ChatSessionPatch<T> {
  const oldById = new Map(previous.map((session) => [session.id, session]));
  const currentIds = new Set(current.map((session) => session.id));
  return {
    upserts: current.filter((session) => !areJsonValuesEqual(session, oldById.get(session.id)))
      .map((session) => {
        const change: ChatSessionPatch<T>["upserts"][number] = { session, expectedVersion: versions[session.id] ?? null };
        const messages = (session as { messages?: unknown }).messages;
        const previousMessages = (oldById.get(session.id) as { messages?: unknown } | undefined)?.messages;
        // Existing messages keep stable IDs and references. Send just additions,
        // edits and ordering; never clone a 136 MB history to save one new line.
        const hasIds = (items: unknown): items is Array<{ id: string }> => Array.isArray(items) &&
          items.every((item) => item && typeof item.id === "string" && item.id) && new Set(items.map((item) => item.id)).size === items.length;
        if (messageDeltas && hasIds(messages) && hasIds(previousMessages)) {
          const previousById = new Map(previousMessages.map((message) => [message.id, message]));
          change.session = { ...session, messages: [] };
          change.messagesPatch = { order: messages.map((message) => message.id), upserts: messages.filter((message) => !areJsonValuesEqual(message, previousById.get(message.id))) };
        }
        return change;
      }),
    deletes: previous.filter((session) => !currentIds.has(session.id))
      .map((session) => ({ id: session.id, expectedVersion: versions[session.id] ?? null })),
  };
}

export async function persistAppImageDataUrl(dataUrl: string): Promise<string> {
  if (!dataUrl.startsWith("data:image/") || typeof fetch !== "function") return dataUrl;
  // Both the desktop and Android asset endpoints accept at most 8 MiB.
  if (dataUrl.length > Math.ceil(8 * 1024 * 1024 / 3) * 4 + 64) return dataUrl;
  try {
    const response = await fetch("/api/app-data/assets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dataUrl }),
    });
    if (!response.ok) return dataUrl;
    const payload = (await response.json()) as { url?: unknown };
    if (typeof payload.url === "string" && /^\/api\/app-data\/assets\/[\w-][\w.-]*$/.test(payload.url)) {
      return payload.url;
    }
  } catch {
    // Offline fallback keeps the original image in app data.
  }
  return dataUrl;
}

type StoredCover = { source: string; url: string };

export async function persistCharacterCardCovers<Card extends { id: string; avatarDataUrl: string }>(
  cards: readonly Card[],
  cache: Map<string, StoredCover>,
): Promise<Card[]> {
  // The app-data save queue serializes calls. Keep only current covers and
  // upload one at a time so a large library doesn't duplicate all images at once.
  const next = new Map<string, StoredCover>();
  const result: Card[] = [];
  for (const card of cards) {
    const source = card.avatarDataUrl;
    if (!source.startsWith("data:image/")) {
      result.push(card);
      continue;
    }
    const previous = cache.get(card.id);
    const url = previous?.source === source ? previous.url : await persistAppImageDataUrl(source);
    if (url !== source) next.set(card.id, { source, url });
    result.push(url === source ? card : { ...card, avatarDataUrl: url });
  }
  cache.clear();
  for (const [id, cover] of next) cache.set(id, cover);
  return result;
}
