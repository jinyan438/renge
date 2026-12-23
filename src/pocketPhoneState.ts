import { normalizePocketPromptOverrides, renderPocketPrompt, type PocketPromptOverrides } from "./pocketPhonePrompts.ts";
import { normalizePocketInnerHistory, normalizePocketInnerState, type PocketInnerEntry, type PocketInnerState } from "./pocketPhoneInner.ts";
import { createInitialPocketEmotionProfile, effectiveEmotionProfileForGender, normalizePocketEmotionProfile, type PocketEmotionProfile } from "./pocketEmotionEngine.ts";
import { normalizePocketAttachment, normalizePocketWallet, safePocketImageUrl, type PocketAttachment, type PocketWallet } from "./pocketWechatMedia.ts";
import { normalizePocketWechatClock, type PocketWechatClock } from "./pocketWechatClock.ts";
import { normalizePocketNotes, pocketNotesConversation, type PocketNote } from "./pocketNotesState.ts";
import { normalizePocketBrowserEntries, pocketBrowserConversation, type PocketBrowserEntry } from "./pocketBrowserState.ts";
import { normalizePocketMoments, pocketMomentsConversation, type PocketMoment, type PocketMomentContext } from "./pocketMomentsState.ts";

export type PocketQuote = { id: string; name: string; text: string };
export type PocketFavorite = PocketQuote & { createdAt: string; chat: string; imageUrl?: string };
export type PocketMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  wechatTime?: string;
  replyContextMessageId?: string;
  generated?: true;
  roundId?: string;
  unread?: true;
  recalled?: true;
  quote?: PocketQuote;
  speaker?: Pick<PocketContact, "id" | "name" | "avatar">;
  attachment?: PocketAttachment;
  moment?: PocketMomentContext;
};

export type PocketGender = "female" | "male";

export type PocketContact = {
  id: string;
  name: string;
  nickname?: string;
  gender?: PocketGender;
  avatar: string;
  personality: string;
  greeting: string;
  sourceLabel: string;
  wechatCreatedAt?: string;
  proactive?: { lastAt: string; count: number };
  sourceCharacterCardId?: string;
  sourceXiaohongshuActorId?: string;
  messages: PocketMessage[];
  createdAt: string;
  app?: "xiaohongshu" | "notes" | "moments" | "browser";
  momentViewerIds?: string[];
  allowedActorIds?: string[];
  contextCharacterCardIds?: string[];
  innerState?: PocketInnerState;
  innerHistory?: PocketInnerEntry[];
  emotionProfile?: PocketEmotionProfile;
  phoneOwner?: PocketPhoneOwner;
  syncedOwnerId?: string;
};

export type PocketPhoneOwner = Pick<PocketContact, "id" | "name" | "nickname" | "gender" | "avatar" | "personality" | "sourceCharacterCardId" | "innerState" | "emotionProfile"> & { userName?: string };
export type PocketCharacterPhone = { favorites?: PocketFavorite[]; contacts: PocketContact[]; groups: PocketGroup[]; wallet: PocketWallet; notes?: PocketNote[]; browserHistory?: PocketBrowserEntry[]; userInnerState?: PocketInnerState; userInnerHistory?: PocketInnerEntry[] };

export type PocketGroupMember = Pick<PocketContact, "id" | "name" | "nickname" | "gender" | "avatar" | "personality" | "sourceCharacterCardId" | "innerState" | "emotionProfile">;
export function pocketDisplayName(person: { name: string; nickname?: string }) { return person.nickname?.trim() || person.name; }
export type PocketGroup = {
  id: string;
  name: string;
  members: PocketGroupMember[];
  messages: PocketMessage[];
  createdAt: string;
  replyContextMessageId?: string;
  innerHistory?: PocketInnerEntry[];
  phoneOwner?: PocketPhoneOwner;
};
export type PocketConversation = PocketContact | PocketGroup;
export function isPocketGroup(conversation: PocketConversation): conversation is PocketGroup { return "members" in conversation; }
export function pocketSpeakerName(conversation: PocketConversation, message: Pick<PocketMessage, "speaker">) {
  const member = isPocketGroup(conversation) ? conversation.members.find(member => member.id === message.speaker?.id) : undefined;
  return member?.nickname?.trim() || message.speaker?.name || pocketDisplayName(conversation);
}
export function getPocketConversations(state: PocketState): PocketConversation[] {
  return [...state.contacts, ...state.groups, ...(state.moments ? [pocketMomentsConversation(state.moments)] : []), ...Object.entries(state.characterPhones || {}).flatMap(([id, phone]) => {
    const owner = state.contacts.find(contact => contact.id === id);
    return owner ? [...[...phone.contacts, ...phone.groups].map(contact => ({ ...contact, phoneOwner: owner })), pocketNotesConversation(owner, phone.notes || []), pocketBrowserConversation(owner, phone.browserHistory || [])] : [];
  })];
}

export type PocketTheme = "rose" | "mint" | "lavender";
export type PocketSettings = {
  theme: PocketTheme;
  nickname: string;
  avatar?: string;
  providerId: string;
  modelId: string;
  largeText: boolean;
  proactiveAuto?: boolean;
  proactiveIntervalMin?: number;
  proactiveQuietStart?: string;
  proactiveQuietEnd?: string;
  /** Legacy session value, retained only for migration to global prompt settings. */
  promptOverrides?: PocketPromptOverrides;
};
export type PocketContextDeletion = { contactId: string; messageId: string };
export type PocketState = { version: 1; favorites?: PocketFavorite[]; contacts: PocketContact[]; groups: PocketGroup[]; settings: PocketSettings; wallet: PocketWallet; notes?: PocketNote[]; browserHistory?: PocketBrowserEntry[]; moments?: PocketMoment[]; momentCovers?: Record<string, string>; deletedContextMessages: PocketContextDeletion[]; characterPhones?: Record<string, PocketCharacterPhone>; wechatClock?: PocketWechatClock };
export type PocketGenerationMode = "reply" | "continue" | "proactive";
export type PocketRequestMessage = Pick<PocketMessage, "role" | "content"> | { role: "system"; content: string };

export const POCKET_FEMALE_AVATARS = [...Array.from({ length: 16 }, (_, index) => `/touxiang/${index + 1}.png`), "/touxiang/20.png"];
export const POCKET_MALE_AVATARS = [
  "/touxiang/17.png",
  "/touxiang/18.png",
  "/touxiang/19.png",
  ...Array.from({ length: 12 }, (_, index) => `/touxiang/male-${index + 1}.jpg`),
];
export const POCKET_AVATARS = [...POCKET_FEMALE_AVATARS, ...POCKET_MALE_AVATARS];
export const DEFAULT_POCKET_FEMALE_AVATAR = POCKET_FEMALE_AVATARS[0];
export const DEFAULT_POCKET_MALE_AVATAR = POCKET_MALE_AVATARS[0];
export const DEFAULT_POCKET_AVATAR = DEFAULT_POCKET_FEMALE_AVATAR;
export const DEFAULT_POCKET_USER_AVATAR = "/touxiang/20.png";
const LEGACY_POCKET_AVATARS = ["🐰", "🐱", "🐻", "🦊", "🐼", "🐶", "🌷", "🍓", "🌙", "🧸", "🦋", "🍑"];

export function pocketAvatarsForGender(gender: PocketGender): readonly string[] {
  return gender === "male" ? POCKET_MALE_AVATARS : POCKET_FEMALE_AVATARS;
}

export function defaultPocketAvatarForGender(gender: PocketGender): string {
  return gender === "male" ? DEFAULT_POCKET_MALE_AVATAR : DEFAULT_POCKET_FEMALE_AVATAR;
}

export function pickPocketAvatarForGender(gender: PocketGender, index = 0): string {
  const pool = pocketAvatarsForGender(gender);
  return pool[((Math.trunc(index) % pool.length) + pool.length) % pool.length];
}

export function pocketGenderLabel(gender: PocketGender): "女" | "男" {
  return gender === "male" ? "男" : "女";
}

export function normalizePocketGender(value: unknown): PocketGender | undefined {
  if (typeof value !== "string") return;
  const normalized = value.normalize("NFKC").trim().toLowerCase();
  if (["female", "女", "女性", "f", "girl", "woman", "♀"].includes(normalized)) return "female";
  if (["male", "男", "男性", "m", "boy", "man", "♂"].includes(normalized)) return "male";
  return;
}

export function inferPocketGender(personality?: string, avatar?: unknown): PocketGender {
  const source = typeof personality === "string" ? personality.normalize("NFKC") : "";
  if (source.trim()) {
    const explicit = source.match(/(?:^|[\s,，。；;（(【\[]|角色)性别\s*[:：=]?\s*(男|女|男性|女性|male|female)/i);
    const parsedExplicit = explicit ? normalizePocketGender(explicit[1]) : undefined;
    if (parsedExplicit) return parsedExplicit;

    const cleaned = source.replace(/其他|吉他|他们|她们|他人|他乡|他日|利他|排他/g, " ");
    const count = (pattern: RegExp) => (cleaned.match(pattern) || []).length;
    const maleScore =
      count(/是[^，。；;\n]{0,8}(?:男(?:生|孩|子|人|性|青年|学生|孩子)|少年|帅哥|大叔|青年男子|男人|男士)/g) * 3 +
      count(/他/g) * 2 +
      count(/男(?:生|孩|子|人|性|主|神|王|儿|同学|同事|朋友|店员|老板|医生|老师|学长|学弟|士)|哥哥|弟弟|爸爸|父亲|爷爷|叔叔|丈夫|先生|少爷|公子|少年|大叔|帅哥|汉子|兄弟/g) +
      count(/\b(?:he|him|his|male|boy|man|gentleman|brother|father|husband)\b/gi);
    const femaleScore =
      count(/是[^，。；;\n]{0,8}(?:女(?:生|孩|子|人|性|青年|学生|孩子)|少女|姑娘|美女|萝莉|御姐|女性)/g) * 3 +
      count(/她/g) * 2 +
      count(/女(?:生|孩|子|人|性|主|神|王|儿|同学|同事|朋友|店员|老板|医生|老师|学姐|学妹|士)|姐姐|妹妹|妈妈|母亲|奶奶|阿姨|妻子|太太|夫人|未婚妻|闺蜜|少女|萝莉|御姐|姑娘|小姐|美人|美女/g) +
      count(/\b(?:she|her|hers|female|girl|woman|lady|sister|mother|wife)\b/gi);
    if (maleScore > femaleScore) return "male";
    if (femaleScore > maleScore) return "female";
  }
  if (typeof avatar === "string" && POCKET_MALE_AVATARS.includes(avatar)) return "male";
  return "female";
}

export function resolvePocketGender(value: unknown, personality?: string, avatar?: unknown): PocketGender {
  return normalizePocketGender(value) ?? inferPocketGender(personality, avatar);
}
export const POCKET_THEMES: { id: PocketTheme; name: string; color: string; note: string }[] = [
  { id: "rose", name: "草莓奶霜", color: "#efb4c6", note: "一点点甜，刚刚好" },
  { id: "mint", name: "薄荷布丁", color: "#a9cfc1", note: "把清新的风装进口袋" },
  { id: "lavender", name: "芋泥云朵", color: "#c3b4e2", note: "做一个软绵绵的梦" },
];

export function pocketId() {
  return crypto.randomUUID();
}

export function emptyPocketState(): PocketState {
  return { version: 1, contacts: [], groups: [], settings: { theme: "rose", nickname: "", providerId: "", modelId: "", largeText: false }, wallet: { balance: 0, bills: [] }, deletedContextMessages: [] };
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function text(value: unknown) { return typeof value === "string" ? value : ""; }

function normalizeQuote(value: unknown): PocketQuote | undefined {
  if (!record(value) || !text(value.id) || !text(value.name) || !text(value.text).trim()) return;
  return { id: text(value.id), name: text(value.name), text: text(value.text) };
}

function normalizeMessages(value: unknown, group = false): PocketMessage[] {
  const ids = new Set<string>();
  return (Array.isArray(value) ? value : []).flatMap(message => {
    if (!record(message) || !text(message.id) || ids.has(text(message.id)) || !text(message.content).trim() || (message.role !== "user" && message.role !== "assistant")) return [];
    const speaker = group && message.role === "assistant" && record(message.speaker) && text(message.speaker.id) && text(message.speaker.name).trim()
      ? { id: text(message.speaker.id), name: text(message.speaker.name).trim().slice(0, 30), avatar: safePocketAvatar(message.speaker.avatar) } : undefined;
    if (group && message.role === "assistant" && !speaker) return [];
    ids.add(text(message.id));
    const attachment = normalizePocketAttachment(message.attachment);
    const quote = normalizeQuote(message.quote);
    return [{ id: text(message.id), role: message.role, content: text(message.content), createdAt: text(message.createdAt),
      ...(text(message.wechatTime) && Number.isFinite(Date.parse(text(message.wechatTime))) ? { wechatTime: text(message.wechatTime) } : {}),
      ...(typeof message.replyContextMessageId === "string" ? { replyContextMessageId: message.replyContextMessageId } : {}),
      // Older simulated user replies kept their generation marker when mirrored.
      ...(message.generated === true || message.role === "user" && typeof message.replyContextMessageId === "string" ? { generated: true as const } : {}),
      ...(text(message.roundId) ? { roundId: text(message.roundId) } : {}),
      ...(message.unread === true && message.role === "assistant" ? { unread: true as const } : {}),
      ...(message.recalled === true ? { recalled: true as const } : {}),
      ...(quote ? { quote } : {}),
      ...(speaker ? { speaker } : {}),
      ...(attachment ? { attachment } : {}),
    }];
  });
}

export function normalizePocketUserAvatar(value: unknown): string | undefined {
  const avatar = text(value).trim();
  if (!avatar) return undefined;
  if (/^(?:data:image\/(?:png|jpeg|webp|gif);base64,|\/api\/app-data\/assets\/)/i.test(avatar)) return avatar;
  if (POCKET_AVATARS.includes(avatar)) return avatar;
  return undefined;
}

export function resolvePocketUserAvatar(pocketAvatar?: string, appAvatar?: string): string {
  return normalizePocketUserAvatar(pocketAvatar) || normalizePocketUserAvatar(appAvatar) || DEFAULT_POCKET_USER_AVATAR;
}

export function safePocketAvatar(value: unknown, gender?: PocketGender) {
  const avatar = text(value);
  if (/^(data:image\/(?:png|jpeg|webp|gif);base64,|\/api\/app-data\/assets\/)/i.test(avatar)) return avatar;
  if (gender) {
    const pool = pocketAvatarsForGender(gender);
    if (pool.includes(avatar)) return avatar;
    const legacyIndex = LEGACY_POCKET_AVATARS.indexOf(avatar);
    return legacyIndex >= 0 ? pool[legacyIndex % pool.length] : pool[0];
  }
  if (POCKET_AVATARS.includes(avatar)) return avatar;
  // Restore old contacts and group speakers with image avatars, preserving
  // distinct choices without displaying the retired emoji options.
  const legacyIndex = LEGACY_POCKET_AVATARS.indexOf(avatar);
  return legacyIndex >= 0 ? POCKET_FEMALE_AVATARS[legacyIndex] : DEFAULT_POCKET_AVATAR;
}

export function normalizePocketState(value: unknown): PocketState {
  const state = emptyPocketState();
  if (!record(value) || value.version !== 1) return state;
  if (Array.isArray(value.favorites)) state.favorites = value.favorites.flatMap(item => {
    const quote = normalizeQuote(item);
    if (!quote || !record(item)) return [];
    const imageUrl = safePocketImageUrl(item.imageUrl);
    return [{ ...quote, chat: text(item.chat), createdAt: text(item.createdAt), ...(imageUrl ? { imageUrl } : {}) }];
  });
  if (Array.isArray(value.moments)) state.moments = normalizePocketMoments(value.moments);
  if (record(value.momentCovers)) state.momentCovers = Object.fromEntries(Object.entries(value.momentCovers).filter(([, url]) => typeof url === "string" && /^(data:image\/(?:png|jpeg|webp|gif);base64,|\/api\/app-data\/assets\/|https?:\/\/)/i.test(url))) as Record<string, string>;
  state.wallet = normalizePocketWallet(value.wallet);
  const wechatClock = normalizePocketWechatClock(value.wechatClock);
  if (wechatClock) state.wechatClock = wechatClock;
  const deletedKeys = new Set<string>();
  state.deletedContextMessages = (Array.isArray(value.deletedContextMessages) ? value.deletedContextMessages : []).flatMap(item => {
    if (!record(item) || !text(item.contactId) || !text(item.messageId)) return [];
    const key = JSON.stringify([item.contactId, item.messageId]);
    if (deletedKeys.has(key)) return [];
    deletedKeys.add(key);
    return [{ contactId: text(item.contactId), messageId: text(item.messageId) }];
  });
  if (record(value.settings)) {
    const settings = value.settings;
    const promptOverrides = normalizePocketPromptOverrides(settings.promptOverrides);
    const validClock = (raw: unknown) => typeof raw === "string" && /^([01]\d|2[0-3]):([0-5]\d)$/.test(raw) ? raw : undefined;
    const interval = typeof settings.proactiveIntervalMin === "number" && Number.isFinite(settings.proactiveIntervalMin) && settings.proactiveIntervalMin >= 1 && settings.proactiveIntervalMin <= 240 ? Math.round(settings.proactiveIntervalMin) : undefined;
    const quietStart = validClock(settings.proactiveQuietStart);
    const quietEnd = validClock(settings.proactiveQuietEnd);
    const avatar = normalizePocketUserAvatar(settings.avatar);
    state.settings = {
      theme: POCKET_THEMES.some(theme => theme.id === settings.theme) ? settings.theme as PocketTheme : "rose",
      nickname: text(settings.nickname).slice(0, 24),
      ...(avatar ? { avatar } : {}),
      providerId: text(settings.providerId), modelId: text(settings.modelId), largeText: settings.largeText === true,
      ...(settings.proactiveAuto === true ? { proactiveAuto: true } : {}),
      ...(interval !== undefined ? { proactiveIntervalMin: interval } : {}),
      ...(quietStart ? { proactiveQuietStart: quietStart } : {}),
      ...(quietEnd ? { proactiveQuietEnd: quietEnd } : {}),
      ...(Object.keys(promptOverrides).length ? { promptOverrides } : {}),
    };
  }
  const contactIds = new Set<string>();
  for (const contact of Array.isArray(value.contacts) ? value.contacts : []) {
    if (!record(contact) || !text(contact.id) || !text(contact.name).trim() || contactIds.has(text(contact.id))) continue;
    contactIds.add(text(contact.id));
    const personality = text(contact.personality);
    const gender = resolvePocketGender(contact.gender, personality, contact.avatar);
    const messages = normalizeMessages(contact.messages);
    const innerState = normalizePocketInnerState(contact.innerState);
    const innerHistory = normalizePocketInnerHistory(contact.innerHistory, safePocketAvatar);
    const emotionProfile = normalizePocketEmotionProfile(contact.emotionProfile);
    state.contacts.push({
      id: text(contact.id), name: text(contact.name).trim().slice(0, 30), gender, avatar: safePocketAvatar(contact.avatar, gender),
      personality, greeting: text(contact.greeting), sourceLabel: text(contact.sourceLabel),
      ...(text(contact.nickname).trim() ? { nickname: text(contact.nickname).trim().slice(0, 30) } : {}),
      ...(text(contact.sourceCharacterCardId) ? { sourceCharacterCardId: text(contact.sourceCharacterCardId) } : {}),
      ...(text(contact.sourceXiaohongshuActorId) ? { sourceXiaohongshuActorId: text(contact.sourceXiaohongshuActorId) } : {}),
      ...(Array.isArray(contact.contextCharacterCardIds) ? { contextCharacterCardIds: contact.contextCharacterCardIds.filter((id): id is string => typeof id === "string" && !!id) } : {}),
      messages, createdAt: text(contact.createdAt),
      ...(Number.isFinite(Date.parse(text(contact.wechatCreatedAt))) ? { wechatCreatedAt: text(contact.wechatCreatedAt) } : {}),
      ...(record(contact.proactive) && Number.isFinite(Date.parse(text(contact.proactive.lastAt))) && typeof contact.proactive.count === "number" && Number.isSafeInteger(contact.proactive.count) && contact.proactive.count > 0
        ? { proactive: { lastAt: text(contact.proactive.lastAt), count: contact.proactive.count } } : {}),
      ...(innerState ? { innerState } : {}), ...(innerHistory.length ? { innerHistory } : {}), ...(emotionProfile ? { emotionProfile } : {}),
    });
  }
  for (const group of Array.isArray(value.groups) ? value.groups : []) {
    if (!record(group) || !text(group.id) || !text(group.name).trim() || contactIds.has(text(group.id))) continue;
    const memberIds = new Set<string>();
    const members: PocketGroupMember[] = (Array.isArray(group.members) ? group.members : []).flatMap(member => {
      if (!record(member) || !text(member.id) || !text(member.name).trim() || memberIds.has(text(member.id))) return [];
      memberIds.add(text(member.id));
      const personality = text(member.personality);
      const gender = resolvePocketGender(member.gender, personality, member.avatar);
      const innerState = normalizePocketInnerState(member.innerState);
      const emotionProfile = normalizePocketEmotionProfile(member.emotionProfile);
      return [{ id: text(member.id), name: text(member.name).trim().slice(0, 30), gender, avatar: safePocketAvatar(member.avatar, gender), personality,
        ...(text(member.nickname).trim() ? { nickname: text(member.nickname).trim().slice(0, 30) } : {}),
        ...(innerState ? { innerState } : {}),
        ...(emotionProfile ? { emotionProfile } : {}),
        ...(text(member.sourceCharacterCardId) ? { sourceCharacterCardId: text(member.sourceCharacterCardId) } : {}),
      }];
    });
    if (!members.length) continue;
    contactIds.add(text(group.id));
    const innerHistory = normalizePocketInnerHistory(group.innerHistory, safePocketAvatar);
    state.groups.push({ id: text(group.id), name: text(group.name).trim().slice(0, 30), members, messages: normalizeMessages(group.messages, true), createdAt: text(group.createdAt),
      ...(typeof group.replyContextMessageId === "string" ? { replyContextMessageId: group.replyContextMessageId } : {}),
      ...(innerHistory.length ? { innerHistory } : {}),
    });
  }
  if (record(value.characterPhones)) {
    state.characterPhones = {};
    const usedIds = new Set([...state.contacts, ...state.groups].map(contact => contact.id));
    for (const [ownerId, phone] of Object.entries(value.characterPhones)) {
      if (!record(phone) || !state.contacts.some(contact => contact.id === ownerId)) continue;
      const normalized = normalizePocketState({ version: 1, contacts: phone.contacts, groups: phone.groups, wallet: phone.wallet, favorites: phone.favorites });
      const unique = <T extends PocketConversation>(items: T[]) => items.filter(item => { if (usedIds.has(item.id)) return false; usedIds.add(item.id); return true; });
      state.characterPhones[ownerId] = { contacts: unique(normalized.contacts), groups: unique(normalized.groups), wallet: normalized.wallet, favorites: normalized.favorites, notes: normalizePocketNotes(phone.notes), browserHistory: normalizePocketBrowserEntries(phone.browserHistory),
        userInnerState: normalizePocketInnerState(phone.userInnerState), userInnerHistory: normalizePocketInnerHistory(phone.userInnerHistory, safePocketAvatar) };
    }
  }
  return state;
}

export function pocketStorageKey(sessionId: string) { return `renge_pocket_phone_v1:${sessionId || "default"}`; }

export function getPocketPendingMessages(contact: { messages: PocketMessage[]; replyContextMessageId?: string }): PocketMessage[] {
  let latestAssistant = -1;
  contact.messages.forEach((message, index) => { if (message.role === "assistant") latestAssistant = index; });
  const assistant = contact.messages[latestAssistant];
  // A message sent while generation is running was not in that reply's context.
  // Older replies without this marker covered all messages preceding them.
  const marker = "members" in contact ? contact.replyContextMessageId ?? "" : assistant?.replyContextMessageId;
  const covered = typeof marker === "string"
    ? contact.messages.findIndex(message => message.id === marker)
    : latestAssistant;
  return contact.messages.filter((message, index) => message.role === "user" && !message.recalled && index > covered);
}

export function pocketUnreadCount(conversation: PocketConversation) {
  return conversation.messages.reduce((sum, message) => sum + (message.role === "assistant" && message.unread ? 1 : 0), 0);
}

export function pocketTotalUnread(state: PocketState) {
  return [...state.contacts, ...state.groups].reduce((sum, chat) => sum + pocketUnreadCount(chat), 0);
}

// A manual tap continues an established conversation. A preset greeting alone
// is still an opening, even after clearing an old chat.
export function getPocketGenerationMode(contact: Pick<PocketConversation, "messages" | "innerHistory">, pending = getPocketPendingMessages(contact)): PocketGenerationMode {
  if (pending.length) return "reply";
  if (contact.innerHistory?.length) return "continue";
  let seenGreeting = false;
  for (const message of contact.messages) {
    if (message.recalled) continue;
    if (seenGreeting || message.role === "user" || message.generated || message.replyContextMessageId !== undefined) return "continue";
    seenGreeting = true;
  }
  return "proactive";
}

export function getPocketMessageBubbles(message: Pick<PocketMessage, "role" | "content" | "attachment" | "generated">): string[] {
  if (message.attachment) return [message.content];
  if (message.role === "user" && !message.generated || /```|~~~/.test(message.content)) return [message.content];
  const lines = message.content.replace(/\r\n?/g, "\n").split("\n").map(line => line.trim()).filter(Boolean);
  // Keep lists, tables and other structured replies together.
  if (lines.some(line => /^(#{1,6}\s|[-*+]\s|\d+\.\s|>\s|\|)/.test(line))) return [message.content];
  return lines;
}

export function getPocketConversationBubbles(conversation: PocketConversation, message: PocketMessage): string[] {
  // Mirroring changes which side sends a message, but its original formatting
  // still applies: generated replies split, while manual line breaks stay.
  const role = !isPocketGroup(conversation) && conversation.syncedOwnerId
    ? message.role === "user" ? "assistant" : "user"
    : message.role;
  return getPocketMessageBubbles({ ...message, role });
}

export function makePocketContact(input: Pick<PocketContact, "name" | "nickname" | "gender" | "avatar" | "personality" | "greeting" | "sourceLabel" | "sourceCharacterCardId"> & { emotionProfile?: PocketEmotionProfile }): PocketContact {
  if (!input.name.trim()) throw new Error("给这位朋友起个名字吧。");
  if (!input.personality.trim()) throw new Error("写一点角色设定，让 TA 更了解自己吧。");
  const createdAt = new Date().toISOString();
  const { nickname, emotionProfile: rawEmotionProfile, ...details } = input;
  const gender = resolvePocketGender(input.gender, input.personality, input.avatar);
  const personality = input.personality.trim();
  const emotionProfile = effectiveEmotionProfileForGender(
    createInitialPocketEmotionProfile(personality, gender, normalizePocketEmotionProfile(rawEmotionProfile)),
    gender,
  );
  return {
    ...details, id: pocketId(), name: input.name.trim().slice(0, 30), gender, avatar: safePocketAvatar(input.avatar, gender),
    ...(nickname?.trim() ? { nickname: nickname.trim().slice(0, 30) } : {}),
    personality, greeting: input.greeting.trim(), createdAt,
    ...(emotionProfile ? { emotionProfile } : {}),
    messages: input.greeting.trim() ? [{ id: pocketId(), role: "assistant", content: input.greeting.trim(), createdAt }] : [],
  };
}

export function resetPocketContactChat(contact: PocketContact, nickname: string): PocketContact {
  const greeting = contact.greeting.trim().replace(/\{\{char\}\}/gi, contact.name).replace(/\{\{user\}\}/gi, nickname);
  const { innerHistory: _innerHistory, innerState: _innerState, ...profile } = contact;
  return { ...profile, messages: greeting ? [{ id: pocketId(), role: "assistant", content: greeting, createdAt: new Date().toISOString() }] : [] };
}

export function buildPocketConversation(contact: PocketContact, user: { nickname: string; bio: string }, prompts?: PocketPromptOverrides): PocketRequestMessage[] {
  const nickname = user.nickname.trim() || "我";
  const expand = (value: string) => value.replace(/\{\{char\}\}/gi, contact.name).replace(/\{\{user\}\}/gi, nickname);
  const gender = pocketGenderLabel(resolvePocketGender(contact.gender, contact.personality, contact.avatar));
  return [
    { role: "system", content: renderPocketPrompt("wechat.role", prompts, { char: contact.name, gender, user: nickname,
      nicknameInfo: contact.nickname ? `你的微信昵称是「${pocketDisplayName(contact)}」，角色名称是「${contact.name}」。两个名字指向同一人物，保持原有身份、人设与关系。` : "",
      personality: expand(contact.personality), userBio: user.bio.trim() ? `对方的个人简介：\n${user.bio.trim()}` : "" }) },
    ...contact.messages.slice(-60).map(message => ({ role: message.role, content: expand(message.content) })),
  ];
}
