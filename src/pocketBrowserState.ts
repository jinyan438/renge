import { renderPocketPrompt, type PocketPromptOverrides } from "./pocketPhonePrompts.ts";
import type { PocketContact, PocketPhoneOwner } from "./pocketPhoneState.ts";

export type PocketBrowserEntry = {
  id: string;
  query: string;
  note?: string;
  createdAt: string;
  wechatTime?: string;
};

const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export function normalizePocketBrowserEntries(value: unknown): PocketBrowserEntry[] {
  const ids = new Set<string>();
  return (Array.isArray(value) ? value : []).flatMap(entry => {
    if (!object(entry) || typeof entry.id !== "string" || !entry.id || ids.has(entry.id) || typeof entry.query !== "string" || !entry.query.trim()) return [];
    ids.add(entry.id);
    const note = typeof entry.note === "string" ? entry.note.trim().slice(0, 200) : "";
    return [{
      id: entry.id,
      query: entry.query.replace(/\r?\n/g, " ").trim().slice(0, 120),
      ...(note ? { note } : {}),
      createdAt: typeof entry.createdAt === "string" ? entry.createdAt : "",
      ...(typeof entry.wechatTime === "string" && Number.isFinite(Date.parse(entry.wechatTime)) ? { wechatTime: entry.wechatTime } : {}),
    }];
  });
}

export function makePocketBrowserEntry(query: string, note = "", wechatTime?: string): PocketBrowserEntry {
  const cleanQuery = query.replace(/\r?\n/g, " ").trim();
  const cleanNote = note.replace(/\r?\n/g, " ").trim();
  if (!cleanQuery) throw new Error("请输入搜索词条。");
  if (cleanQuery.length > 120 || cleanNote.length > 200) throw new Error("搜索词条最多 120 字，浏览备注最多 200 字。");
  return {
    id: crypto.randomUUID(),
    query: cleanQuery,
    ...(cleanNote ? { note: cleanNote } : {}),
    createdAt: new Date().toISOString(),
    ...(wechatTime ? { wechatTime } : {}),
  };
}

export const pocketBrowserContextId = (ownerId: string) => `browser:${ownerId}`;
export const pocketBrowserEntryContent = (entry: Pick<PocketBrowserEntry, "query" | "note">) =>
  entry.note ? `${entry.query}\n${entry.note}` : entry.query;

// Virtual conversation lets browser search history reuse WeChat's ordered
// context injection, tombstones and epistemic isolation without appearing in chats.
export function pocketBrowserConversation(owner: PocketPhoneOwner, entries: PocketBrowserEntry[]): PocketContact {
  return {
    id: pocketBrowserContextId(owner.id),
    name: owner.name,
    nickname: owner.nickname,
    ...(owner.gender ? { gender: owner.gender } : {}),
    avatar: owner.avatar,
    personality: owner.personality,
    sourceCharacterCardId: owner.sourceCharacterCardId,
    phoneOwner: owner,
    app: "browser",
    greeting: "",
    sourceLabel: "浏览器记录",
    createdAt: entries[0]?.createdAt || "",
    contextCharacterCardIds: owner.sourceCharacterCardId ? [owner.sourceCharacterCardId] : [],
    messages: entries.map(entry => ({
      id: entry.id,
      role: "assistant",
      content: pocketBrowserEntryContent(entry),
      createdAt: entry.createdAt,
      ...(entry.wechatTime ? { wechatTime: entry.wechatTime } : {}),
    })),
  };
}

export function pocketBrowserGenerationPrompt(
  owner: PocketPhoneOwner,
  entries: PocketBrowserEntry[],
  user: { nickname: string; bio: string },
  prompts?: PocketPromptOverrides,
) {
  return renderPocketPrompt("browser.task", prompts, {
    char: owner.name,
    userProfile: JSON.stringify(user),
    history: JSON.stringify(entries.slice(-30).map(entry => ({ query: entry.query, ...(entry.note ? { note: entry.note } : {}) }))),
  });
}

export function applyPocketBrowserGeneration(entries: PocketBrowserEntry[], raw: string, wechatTime: string): PocketBrowserEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
  } catch {
    throw new Error("搜索记录生成格式有误，请重试。");
  }
  const items = object(parsed) && Array.isArray(parsed.searches) ? parsed.searches : null;
  if (!items || !items.length || items.length > 10) {
    throw new Error("没有生成有效搜索记录，请重试。");
  }
  const added = items.map(value => {
    if (!object(value) || typeof value.query !== "string") throw new Error("搜索记录格式有误，请重试。");
    const note = typeof value.note === "string" ? value.note : "";
    return makePocketBrowserEntry(value.query, note, wechatTime);
  });
  const seen = new Set(entries.map(item => item.query.toLocaleLowerCase()));
  const unique = added.filter(item => {
    const key = item.query.toLocaleLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!unique.length) throw new Error("生成的搜索记录与已有内容重复，请重试。");
  return [...entries, ...unique];
}

export function applyPocketBrowserChanges(
  entries: PocketBrowserEntry[],
  changes: { messageId: string; content: string | null }[],
): PocketBrowserEntry[] {
  const byId = new Map(changes.map(change => [change.messageId, change.content]));
  let changed = false;
  const next = entries.flatMap(entry => {
    if (!byId.has(entry.id) || byId.get(entry.id) === pocketBrowserEntryContent(entry)) return [entry];
    changed = true;
    const content = byId.get(entry.id);
    if (content == null || !content.trim()) return [];
    const [query, ...rest] = content.replace(/\r\n?/g, "\n").split("\n");
    const note = rest.join(" ").trim().slice(0, 200);
    return [{ ...entry, query: query.trim().slice(0, 120), ...(note ? { note } : { note: undefined }) }];
  });
  return changed ? next : entries;
}
