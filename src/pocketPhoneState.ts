import { normalizePocketPromptOverrides, renderPocketPrompt, type PocketPromptOverrides } from "./pocketPhonePrompts.ts";
import { normalizePocketInnerHistory, normalizePocketInnerState, type PocketInnerEntry, type PocketInnerState } from "./pocketPhoneInner.ts";
import { createInitialPocketEmotionProfile, effectiveEmotionProfileForGender, normalizePocketEmotionProfile, POCKET_ZODIACS, zodiacFromMonthDay, type PocketEmotionProfile, type PocketZodiac } from "./pocketEmotionEngine.ts";
export { POCKET_ZODIACS, type PocketZodiac };
import { normalizePocketAttachment, normalizePocketWallet, safePocketImageUrl, type PocketAttachment, type PocketWallet } from "./pocketWechatMedia.ts";
import { normalizePocketWechatClock, type PocketWechatClock } from "./pocketWechatClock.ts";
import { normalizePocketNotes, pocketNotesConversation, type PocketNote } from "./pocketNotesState.ts";
import { normalizePocketBrowserEntries, pocketBrowserConversation, type PocketBrowserEntry } from "./pocketBrowserState.ts";
import { normalizePocketCharacterLife, pocketLifeConversation, type PocketCharacterLife } from "./pocketCharacterLifeState.ts";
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

export type PocketPublicProfile = {
  uid?: string;
  age?: number;
  birthday?: string;
  zodiac?: PocketZodiac;
  signature?: string;
};

export type PocketUserProfileSettings = PocketPublicProfile & {
  gender?: PocketGender;
};

export type PocketPromptUser = {
  nickname: string;
  bio: string;
  uid?: string;
  gender?: PocketGender;
  age?: number;
  birthday?: string;
  zodiac?: PocketZodiac;
  signature?: string;
  sendAppBio?: boolean;
};

export type PocketContact = {
  id: string;
  uid?: string;
  name: string;
  nickname?: string;
  gender?: PocketGender;
  age?: number;
  birthday?: string;
  zodiac?: PocketZodiac;
  signature?: string;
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
  app?: "xiaohongshu" | "notes" | "moments" | "browser" | "life";
  momentViewerIds?: string[];
  allowedActorIds?: string[];
  contextCharacterCardIds?: string[];
  ttsVoiceId?: string;
  indexTtsVoiceId?: string;
  breezeTtsVoiceId?: string;
  innerState?: PocketInnerState;
  innerHistory?: PocketInnerEntry[];
  emotionProfile?: PocketEmotionProfile;
  phoneOwner?: PocketPhoneOwner;
  syncedOwnerId?: string;
};

export type PocketPhoneOwner = Pick<PocketContact, "id" | "uid" | "name" | "nickname" | "gender" | "age" | "birthday" | "zodiac" | "signature" | "avatar" | "personality" | "sourceCharacterCardId" | "innerState" | "emotionProfile"> & { userName?: string };
export type PocketCharacterPhone = { favorites?: PocketFavorite[]; contacts: PocketContact[]; groups: PocketGroup[]; wallet: PocketWallet; notes?: PocketNote[]; browserHistory?: PocketBrowserEntry[]; life?: PocketCharacterLife; userInnerState?: PocketInnerState; userInnerHistory?: PocketInnerEntry[] };

export type PocketGroupMember = Pick<PocketContact, "id" | "uid" | "name" | "nickname" | "gender" | "age" | "birthday" | "zodiac" | "signature" | "avatar" | "personality" | "sourceCharacterCardId" | "ttsVoiceId" | "indexTtsVoiceId" | "breezeTtsVoiceId" | "innerState" | "emotionProfile">;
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
    return owner ? [...[...phone.contacts, ...phone.groups].map(contact => ({ ...contact, phoneOwner: owner })), pocketNotesConversation(owner, phone.notes || []), pocketBrowserConversation(owner, phone.browserHistory || []), pocketLifeConversation(owner, phone.life)] : [];
  })];
}

export type PocketTheme = "rose" | "mint" | "lavender";
export type PocketSettings = {
  theme: PocketTheme;
  nickname: string;
  avatar?: string;
  userProfile?: PocketUserProfileSettings;
  providerId: string;
  modelId: string;
  largeText: boolean;
  proactiveAuto?: boolean;
  proactiveIntervalMin?: number;
  proactiveQuietStart?: string;
  proactiveQuietEnd?: string;
  lifeAuto?: boolean;
  lifeIntervalMin?: number;
  /** Legacy session value, retained only for migration to global prompt settings. */
  promptOverrides?: PocketPromptOverrides;
};
export type PocketContextDeletion = { contactId: string; messageId: string };
export type PocketState = { version: 1; favorites?: PocketFavorite[]; contacts: PocketContact[]; groups: PocketGroup[]; settings: PocketSettings; wallet: PocketWallet; notes?: PocketNote[]; browserHistory?: PocketBrowserEntry[]; life?: PocketCharacterLife; moments?: PocketMoment[]; momentCovers?: Record<string, string>; deletedContextMessages: PocketContextDeletion[]; characterPhones?: Record<string, PocketCharacterPhone>; wechatClock?: PocketWechatClock };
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

const POCKET_ZODIAC_ALIASES: Record<string, PocketZodiac> = {
  山羊座: "摩羯座",
  山羊: "摩羯座",
  宝瓶座: "水瓶座",
  宝瓶: "水瓶座",
  人马座: "射手座",
  人马: "射手座",
  天平座: "天秤座",
  天平: "天秤座",
  牡羊座: "白羊座",
  牡羊: "白羊座",
};

export function normalizePocketUid(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return /^[a-zA-Z0-9_-]{4,24}$/.test(trimmed) ? trimmed : undefined;
}

export function generatePocketUid(seed: string, used?: ReadonlySet<string>): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619);
  }
  let numeric = 10000000 + ((hash >>> 0) % 90000000);
  if (used) {
    while (used.has(String(numeric))) {
      numeric = numeric >= 99999999 ? 10000000 : numeric + 1;
    }
  }
  return String(numeric);
}

export function resolvePocketUid(actorId: string, existingUid?: string, used?: ReadonlySet<string>): string {
  const valid = normalizePocketUid(existingUid);
  if (valid && (!used || !used.has(valid))) return valid;
  return generatePocketUid(actorId || "pocket-user", used);
}

export function normalizePocketAge(value: unknown): number | undefined {
  let num: number | undefined;
  if (typeof value === "number" && Number.isFinite(value)) num = Math.trunc(value);
  else if (typeof value === "string") {
    const match = value.normalize("NFKC").trim().match(/^(\d{1,3})\s*(?:岁|周岁)?$/);
    if (match) num = Number(match[1]);
  }
  if (num === undefined || !Number.isInteger(num) || num < 1 || num > 150) return undefined;
  return num;
}

function isValidMonthDay(month: number, day: number, year?: number): boolean {
  if (!Number.isInteger(month) || !Number.isInteger(day) || month < 1 || month > 12 || day < 1) return false;
  const maxDay = [31, year !== undefined ? ((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28) : 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return day <= maxDay;
}

export function normalizePocketBirthday(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.normalize("NFKC").trim();
  if (!normalized) return undefined;
  const full = normalized.match(/^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?$/);
  if (full) {
    const year = Number(full[1]);
    const month = Number(full[2]);
    const day = Number(full[3]);
    if (year < 1800 || year > 2200 || !isValidMonthDay(month, day, year)) return undefined;
    return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  const md = normalized.match(/^(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?$/);
  if (md) {
    const month = Number(md[1]);
    const day = Number(md[2]);
    if (!isValidMonthDay(month, day)) return undefined;
    return `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  return undefined;
}

export function formatPocketBirthday(birthday?: string): string {
  const normalized = normalizePocketBirthday(birthday);
  if (!normalized) return "";
  const full = normalized.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (full) return `${Number(full[1])}年${Number(full[2])}月${Number(full[3])}日`;
  const md = normalized.match(/^(\d{2})-(\d{2})$/);
  if (md) return `${Number(md[1])}月${Number(md[2])}日`;
  return "";
}

export function zodiacFromBirthday(birthday?: string): PocketZodiac | undefined {
  const normalized = normalizePocketBirthday(birthday);
  if (!normalized) return undefined;
  const parts = normalized.split("-");
  const month = Number(parts.length === 3 ? parts[1] : parts[0]);
  const day = Number(parts.length === 3 ? parts[2] : parts[1]);
  return zodiacFromMonthDay(month, day);
}

export function normalizePocketZodiac(value: unknown, birthday?: string): PocketZodiac | undefined {
  if (typeof value === "string") {
    const trimmed = value.normalize("NFKC").trim();
    if (trimmed) {
      if ((POCKET_ZODIACS as readonly string[]).includes(trimmed)) return trimmed as PocketZodiac;
      if (POCKET_ZODIAC_ALIASES[trimmed]) return POCKET_ZODIAC_ALIASES[trimmed];
      const withSuffix = `${trimmed}座`;
      if ((POCKET_ZODIACS as readonly string[]).includes(withSuffix)) return withSuffix as PocketZodiac;
      if (POCKET_ZODIAC_ALIASES[withSuffix]) return POCKET_ZODIAC_ALIASES[withSuffix];
    }
  }
  return zodiacFromBirthday(birthday);
}

export function normalizePocketSignature(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().slice(0, 200);
  return trimmed || undefined;
}

export function normalizePocketUserProfileSettings(value: unknown): PocketUserProfileSettings | undefined {
  if (!record(value)) return undefined;
  const uid = normalizePocketUid(value.uid);
  const gender = normalizePocketGender(value.gender);
  const age = normalizePocketAge(value.age);
  const birthday = normalizePocketBirthday(value.birthday);
  const zodiac = normalizePocketZodiac(value.zodiac, birthday);
  const signature = normalizePocketSignature(value.signature);
  if (!uid && !gender && age === undefined && !birthday && !zodiac && !signature) return undefined;
  return {
    ...(uid ? { uid } : {}),
    ...(gender ? { gender } : {}),
    ...(age !== undefined ? { age } : {}),
    ...(birthday ? { birthday } : {}),
    ...(zodiac ? { zodiac } : {}),
    ...(signature ? { signature } : {}),
  };
}

export function formatPocketPublicProfile(person: {
  name?: string;
  nickname?: string;
  uid?: string;
  gender?: PocketGender;
  age?: number;
  birthday?: string;
  zodiac?: PocketZodiac;
  signature?: string;
}): string {
  const parts: string[] = [];
  const displayName = person.nickname?.trim() || person.name?.trim() || "";
  if (displayName) parts.push(`昵称：${displayName}`);
  const uid = normalizePocketUid(person.uid);
  if (uid) parts.push(`UID：${uid}`);
  if (person.gender) parts.push(`性别：${pocketGenderLabel(person.gender)}`);
  const age = normalizePocketAge(person.age);
  if (age !== undefined) parts.push(`年龄：${age}岁`);
  const bday = formatPocketBirthday(person.birthday);
  if (bday) parts.push(`生日：${bday}`);
  const zodiac = normalizePocketZodiac(person.zodiac, person.birthday);
  if (zodiac) parts.push(`星座：${zodiac}`);
  const signature = normalizePocketSignature(person.signature);
  if (signature) parts.push(`个性简介：${signature}`);
  return parts.join("｜");
}

export function buildPocketUserBioBlock(user: PocketPromptUser): string {
  const sections: string[] = [];
  const publicLine = formatPocketPublicProfile({
    name: user.nickname,
    nickname: user.nickname,
    uid: user.uid,
    gender: user.gender,
    age: user.age,
    birthday: user.birthday,
    zodiac: user.zodiac,
    signature: user.signature,
  });
  const hasExplicitPublicFields = Boolean(user.uid || user.gender || user.age !== undefined || user.birthday || user.zodiac || user.signature);
  if (hasExplicitPublicFields && publicLine) {
    sections.push(`对方的公开个人资料（双方互相可见）：\n${publicLine}`);
  }
  if (user.sendAppBio !== false && user.bio.trim()) {
    sections.push(`对方的个人简介：\n${user.bio.trim()}`);
  }
  return sections.join("\n\n");
}

export function ensurePocketStateUids(state: PocketState): PocketState {
  const used = new Set<string>();
  const actorUid = new Map<string, string>();
  let changed = false;

  const claim = (actorId: string, existing?: string): string => {
    const known = actorUid.get(actorId);
    if (known) return known;
    const valid = normalizePocketUid(existing);
    const chosen = valid && !used.has(valid) ? valid : generatePocketUid(actorId, used);
    used.add(chosen);
    actorUid.set(actorId, chosen);
    return chosen;
  };

  // Seed already-valid unique UIDs first so newly generated UIDs never collide with them.
  const preseed = (actorId: string, existing?: string) => {
    const valid = normalizePocketUid(existing);
    if (valid && !used.has(valid) && !actorUid.has(actorId)) {
      used.add(valid);
      actorUid.set(actorId, valid);
    }
  };
  preseed("pocket:real-user", state.settings.userProfile?.uid);
  for (const person of state.contacts) preseed(person.id, person.uid);
  for (const group of state.groups) for (const member of group.members) preseed(member.id, member.uid);
  for (const phone of Object.values(state.characterPhones || {})) {
    for (const person of phone.contacts) preseed(person.id, person.uid);
    for (const group of phone.groups) for (const member of group.members) preseed(member.id, member.uid);
  }

  const userUid = claim("pocket:real-user", state.settings.userProfile?.uid);
  let settings = state.settings;
  if (state.settings.userProfile?.uid !== userUid) {
    changed = true;
    settings = { ...state.settings, userProfile: { ...state.settings.userProfile, uid: userUid } };
  }

  const stampPerson = <T extends PocketGroupMember>(person: T): T => {
    const uid = claim(person.id, person.uid);
    if (person.uid === uid) return person;
    changed = true;
    return { ...person, uid };
  };

  const contacts = state.contacts.map(stampPerson);
  const groups = state.groups.map(group => {
    const members = group.members.map(stampPerson);
    return members.every((m, i) => m === group.members[i]) ? group : { ...group, members };
  });

  let characterPhones = state.characterPhones;
  if (state.characterPhones) {
    let phonesChanged = false;
    const nextPhones: Record<string, PocketCharacterPhone> = {};
    for (const [ownerId, phone] of Object.entries(state.characterPhones)) {
      const pContacts = phone.contacts.map(stampPerson);
      const pGroups = phone.groups.map(group => {
        const members = group.members.map(stampPerson);
        return members.every((m, i) => m === group.members[i]) ? group : { ...group, members };
      });
      const same = pContacts.every((c, i) => c === phone.contacts[i]) && pGroups.every((g, i) => g === phone.groups[i]);
      if (!same) phonesChanged = true;
      nextPhones[ownerId] = same ? phone : { ...phone, contacts: pContacts, groups: pGroups };
    }
    if (phonesChanged) characterPhones = nextPhones;
  }

  if (!changed) return state;
  return { ...state, settings, contacts, groups, ...(characterPhones ? { characterPhones } : {}) };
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
    const lifeInterval = typeof settings.lifeIntervalMin === "number" && Number.isFinite(settings.lifeIntervalMin) && settings.lifeIntervalMin >= 5 && settings.lifeIntervalMin <= 240 ? Math.round(settings.lifeIntervalMin) : undefined;
    const quietStart = validClock(settings.proactiveQuietStart);
    const quietEnd = validClock(settings.proactiveQuietEnd);
    const avatar = normalizePocketUserAvatar(settings.avatar);
    const userProfile = normalizePocketUserProfileSettings(settings.userProfile);
    state.settings = {
      theme: POCKET_THEMES.some(theme => theme.id === settings.theme) ? settings.theme as PocketTheme : "rose",
      nickname: text(settings.nickname).slice(0, 24),
      ...(avatar ? { avatar } : {}),
      ...(userProfile ? { userProfile } : {}),
      providerId: text(settings.providerId), modelId: text(settings.modelId), largeText: settings.largeText === true,
      ...(settings.proactiveAuto === true ? { proactiveAuto: true } : {}),
      ...(interval !== undefined ? { proactiveIntervalMin: interval } : {}),
      ...(quietStart ? { proactiveQuietStart: quietStart } : {}),
      ...(quietEnd ? { proactiveQuietEnd: quietEnd } : {}),
      ...(settings.lifeAuto === true ? { lifeAuto: true } : {}),
      ...(lifeInterval !== undefined ? { lifeIntervalMin: lifeInterval } : {}),
      ...(Object.keys(promptOverrides).length ? { promptOverrides } : {}),
    };
  }
  const contactIds = new Set<string>();
  const usedUids = new Set<string>();
  const actorUidById = new Map<string, string>();
  const dedupeExplicitUid = (actorId: string, rawUid: unknown): string | undefined => {
    const valid = normalizePocketUid(rawUid);
    if (!valid) return undefined;
    const known = actorUidById.get(actorId);
    if (known) return known;
    if (!usedUids.has(valid)) {
      usedUids.add(valid);
      actorUidById.set(actorId, valid);
      return valid;
    }
    const fresh = generatePocketUid(actorId, usedUids);
    usedUids.add(fresh);
    actorUidById.set(actorId, fresh);
    return fresh;
  };
  if (state.settings.userProfile?.uid) {
    usedUids.add(state.settings.userProfile.uid);
    actorUidById.set("pocket:real-user", state.settings.userProfile.uid);
  }
  for (const contact of Array.isArray(value.contacts) ? value.contacts : []) {
    if (!record(contact) || !text(contact.id) || !text(contact.name).trim() || contactIds.has(text(contact.id))) continue;
    contactIds.add(text(contact.id));
    const personality = text(contact.personality);
    const gender = resolvePocketGender(contact.gender, personality, contact.avatar);
    const uid = dedupeExplicitUid(text(contact.id), contact.uid);
    const age = normalizePocketAge(contact.age);
    const birthday = normalizePocketBirthday(contact.birthday);
    const zodiac = normalizePocketZodiac(contact.zodiac, birthday);
    const signature = normalizePocketSignature(contact.signature);
    const messages = normalizeMessages(contact.messages);
    const innerState = normalizePocketInnerState(contact.innerState);
    const innerHistory = normalizePocketInnerHistory(contact.innerHistory, safePocketAvatar);
    const emotionProfile = normalizePocketEmotionProfile(contact.emotionProfile);
    state.contacts.push({
      id: text(contact.id), ...(uid ? { uid } : {}), name: text(contact.name).trim().slice(0, 30), gender,
      ...(age !== undefined ? { age } : {}),
      ...(birthday ? { birthday } : {}),
      ...(zodiac ? { zodiac } : {}),
      ...(signature ? { signature } : {}),
      avatar: safePocketAvatar(contact.avatar, gender),
      personality, greeting: text(contact.greeting), sourceLabel: text(contact.sourceLabel),
      ...(text(contact.nickname).trim() ? { nickname: text(contact.nickname).trim().slice(0, 30) } : {}),
      ...(text(contact.sourceCharacterCardId) ? { sourceCharacterCardId: text(contact.sourceCharacterCardId) } : {}),
      ...(text(contact.sourceXiaohongshuActorId) ? { sourceXiaohongshuActorId: text(contact.sourceXiaohongshuActorId) } : {}),
      ...(Array.isArray(contact.contextCharacterCardIds) ? { contextCharacterCardIds: contact.contextCharacterCardIds.filter((id): id is string => typeof id === "string" && !!id) } : {}),
      ...(text(contact.ttsVoiceId).trim() ? { ttsVoiceId: text(contact.ttsVoiceId).trim() } : {}),
      ...(text(contact.indexTtsVoiceId).trim() ? { indexTtsVoiceId: text(contact.indexTtsVoiceId).trim() } : {}),
      ...(text(contact.breezeTtsVoiceId).trim() ? { breezeTtsVoiceId: text(contact.breezeTtsVoiceId).trim() } : {}),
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
      const uid = dedupeExplicitUid(text(member.id), member.uid);
      const age = normalizePocketAge(member.age);
      const birthday = normalizePocketBirthday(member.birthday);
      const zodiac = normalizePocketZodiac(member.zodiac, birthday);
      const signature = normalizePocketSignature(member.signature);
      const innerState = normalizePocketInnerState(member.innerState);
      const emotionProfile = normalizePocketEmotionProfile(member.emotionProfile);
      return [{ id: text(member.id), ...(uid ? { uid } : {}), name: text(member.name).trim().slice(0, 30), gender,
        ...(age !== undefined ? { age } : {}),
        ...(birthday ? { birthday } : {}),
        ...(zodiac ? { zodiac } : {}),
        ...(signature ? { signature } : {}),
        avatar: safePocketAvatar(member.avatar, gender), personality,
        ...(text(member.nickname).trim() ? { nickname: text(member.nickname).trim().slice(0, 30) } : {}),
        ...(innerState ? { innerState } : {}),
        ...(emotionProfile ? { emotionProfile } : {}),
        ...(text(member.sourceCharacterCardId) ? { sourceCharacterCardId: text(member.sourceCharacterCardId) } : {}),
        ...(text(member.ttsVoiceId).trim() ? { ttsVoiceId: text(member.ttsVoiceId).trim() } : {}),
        ...(text(member.indexTtsVoiceId).trim() ? { indexTtsVoiceId: text(member.indexTtsVoiceId).trim() } : {}),
        ...(text(member.breezeTtsVoiceId).trim() ? { breezeTtsVoiceId: text(member.breezeTtsVoiceId).trim() } : {}),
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
      const life = normalizePocketCharacterLife(phone.life);
      state.characterPhones[ownerId] = { contacts: unique(normalized.contacts), groups: unique(normalized.groups), wallet: normalized.wallet, favorites: normalized.favorites, notes: normalizePocketNotes(phone.notes), browserHistory: normalizePocketBrowserEntries(phone.browserHistory), ...(life ? { life } : {}),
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

export function makePocketContact(input: Pick<PocketContact, "name" | "nickname" | "gender" | "avatar" | "personality" | "greeting" | "sourceLabel" | "sourceCharacterCardId"> & { uid?: string; age?: number; birthday?: string; zodiac?: PocketZodiac; signature?: string; ttsVoiceId?: string; indexTtsVoiceId?: string; breezeTtsVoiceId?: string; emotionProfile?: PocketEmotionProfile }): PocketContact {
  if (!input.name.trim()) throw new Error("给这位朋友起个名字吧。");
  if (!input.personality.trim()) throw new Error("写一点角色设定，让 TA 更了解自己吧。");
  const createdAt = new Date().toISOString();
  const id = pocketId();
  const { nickname, uid: rawUid, age: rawAge, birthday: rawBirthday, zodiac: rawZodiac, signature: rawSignature, ttsVoiceId: rawTtsVoiceId, indexTtsVoiceId: rawIndexTtsVoiceId, breezeTtsVoiceId: rawBreezeTtsVoiceId, emotionProfile: rawEmotionProfile, ...details } = input;
  const gender = resolvePocketGender(input.gender, input.personality, input.avatar);
  const personality = input.personality.trim();
  const uid = normalizePocketUid(rawUid) ?? generatePocketUid(id);
  const age = normalizePocketAge(rawAge);
  const birthday = normalizePocketBirthday(rawBirthday);
  const explicitZodiac = normalizePocketZodiac(rawZodiac, birthday);
  const signature = normalizePocketSignature(rawSignature);
  const ttsVoiceId = typeof rawTtsVoiceId === "string" ? rawTtsVoiceId.trim() : "";
  const indexTtsVoiceId = typeof rawIndexTtsVoiceId === "string" ? rawIndexTtsVoiceId.trim() : "";
  const breezeTtsVoiceId = typeof rawBreezeTtsVoiceId === "string" ? rawBreezeTtsVoiceId.trim() : "";
  const baseEmotion = normalizePocketEmotionProfile(rawEmotionProfile) ?? (explicitZodiac ? { zodiac: explicitZodiac } : undefined);
  const emotionProfile = effectiveEmotionProfileForGender(
    createInitialPocketEmotionProfile(personality, gender, explicitZodiac ? { ...baseEmotion, zodiac: explicitZodiac } : baseEmotion),
    gender,
  );
  const zodiac = explicitZodiac ?? emotionProfile?.zodiac;
  return {
    ...details, id, uid, name: input.name.trim().slice(0, 30), gender,
    ...(age !== undefined ? { age } : {}),
    ...(birthday ? { birthday } : {}),
    ...(zodiac ? { zodiac } : {}),
    ...(signature ? { signature } : {}),
    ...(ttsVoiceId ? { ttsVoiceId } : {}),
    ...(indexTtsVoiceId ? { indexTtsVoiceId } : {}),
    ...(breezeTtsVoiceId ? { breezeTtsVoiceId } : {}),
    avatar: safePocketAvatar(input.avatar, gender),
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

export function buildPocketConversation(contact: PocketContact, user: PocketPromptUser, prompts?: PocketPromptOverrides): PocketRequestMessage[] {
  const nickname = user.nickname.trim() || "我";
  const expand = (value: string) => value.replace(/\{\{char\}\}/gi, contact.name).replace(/\{\{user\}\}/gi, nickname);
  const gender = pocketGenderLabel(resolvePocketGender(contact.gender, contact.personality, contact.avatar));
  return [
    { role: "system", content: renderPocketPrompt("wechat.role", prompts, { char: contact.name, gender, user: nickname,
      nicknameInfo: contact.nickname ? `你的微信昵称是「${pocketDisplayName(contact)}」，角色名称是「${contact.name}」。两个名字指向同一人物，保持原有身份、人设与关系。` : "",
      personality: expand(contact.personality), userBio: buildPocketUserBioBlock(user) }) },
    ...contact.messages.slice(-60).map(message => ({ role: message.role, content: expand(message.content) })),
  ];
}
