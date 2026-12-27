import { renderPocketPrompt, type PocketPromptOverrides } from "./pocketPhonePrompts.ts";
import { DEFAULT_POCKET_AVATAR, buildPocketConversation, buildPocketUserBioBlock, formatPocketPublicProfile, getPocketPendingMessages, isPocketGroup, pocketDisplayName, pocketGenderLabel, pocketSpeakerName, resolvePocketGender, safePocketAvatar, type PocketContextDeletion, type PocketConversation, type PocketGroupMember, type PocketGenerationMode, type PocketPromptUser, type PocketRequestMessage, type PocketState } from "./pocketPhoneState";
import { buildWorldBookPromptPlacements, insertWorldBookPromptAtDepth, type WorldBook } from "./worldbookUtils";
import { buildSharedRedConversation } from "./pocketXiaohongshuContext";
import { getPocketContextRecords, normalizePocketHormones, pocketInnerGenerationPrompt, type PocketInnerState, type PocketContextRecord } from "./pocketPhoneInner";
import { computePocketEmotionSnapshot, effectiveEmotionProfileForGender, effectivePocketPersonality } from "./pocketEmotionEngine";
import { formatPocketCharacterLifePromptContext } from "./pocketCharacterLifeState";
import { pocketMediaPrompt } from "./pocketWechatMedia";
import { isPocketBreezeTtsActive, isPocketTtsReady, loadGlobalPocketTts, resolveContactTtsVoiceId } from "./pocketTts";
import { formatPocketWechatTime } from "./pocketWechatClock";
import type { PocketCalendarJump } from "./pocketCalendarState";
import { pocketMomentContextAllowed, pocketMomentViewerIds, POCKET_MOMENTS_USER_ID } from "./pocketMomentsState";

export type PocketContextMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  source?: "wechat" | "xiaohongshu" | "notes" | "moments" | "browser" | "life" | "heartbeat" | "roleplay-greeting" | "calendar";
  extra?: Record<string, unknown>;
};
export type PocketMessageIdentity = {
  contactId: string;
  messageId: string;
  contactName: string;
  contactAvatar: string;
  userName: string;
  groupName?: string;
  speakerId?: string;
  app?: "xiaohongshu" | "notes" | "moments" | "browser" | "life";
  kind?: "inner-monologue";
  phoneOwnerId?: string;
};
export type PocketContextSync = (sessionId: string, previous: PocketConversation[] | null, contacts: PocketConversation[], nickname: string, deletedMessages?: PocketContextDeletion[], calendarJump?: PocketCalendarJump) => void | Promise<void>;
export type PocketConversationBuilder = (sessionId: string, contact: PocketConversation, user: PocketPromptUser, mode: PocketGenerationMode, speaker?: PocketGroupMember, excludedMessageIds?: string[], prompts?: PocketPromptOverrides, nowIso?: string) => PocketRequestMessage[];

export function getPocketMessageIdentity(message: Pick<PocketContextMessage, "source" | "extra">): PocketMessageIdentity | null {
  const value = message.extra?.pocketPhone;
  if (!["wechat", "xiaohongshu", "notes", "moments", "browser", "life"].includes(message.source || "") || !value || typeof value !== "object" || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  if (![item.contactId, item.messageId, item.contactName, item.userName].every(value => typeof value === "string" && value)) return null;
  return { contactId: item.contactId as string, messageId: item.messageId as string, contactName: item.contactName as string, userName: item.userName as string, contactAvatar: safePocketAvatar(item.contactAvatar),
    ...(typeof item.groupName === "string" && item.groupName ? { groupName: item.groupName } : {}),
    ...(typeof item.speakerId === "string" && item.speakerId ? { speakerId: item.speakerId } : {}),
    ...(message.source === "xiaohongshu" ? { app: "xiaohongshu" as const } : {}),
    ...(message.source === "notes" ? { app: "notes" as const } : {}),
    ...(message.source === "moments" ? { app: "moments" as const } : {}),
    ...(message.source === "browser" ? { app: "browser" as const } : {}),
    ...(message.source === "life" ? { app: "life" as const } : {}),
    ...(item.kind === "inner-monologue" ? { kind: "inner-monologue" as const } : {}),
    ...(typeof item.phoneOwnerId === "string" ? { phoneOwnerId: item.phoneOwnerId } : {}),
  };
}

function quotedContent(message: PocketContextMessage) {
  const quote = message.extra?.pocketQuote;
  return typeof quote === "string" && quote ? `[引用 ${quote}]\n${message.content}` : message.content;
}

export function formatPocketContextMessage(message: PocketContextMessage) {
  const identity = getPocketMessageIdentity(message);
  if (!identity) return message.content;
  const time = typeof message.extra?.pocketWechatTime === "string" && Number.isFinite(Date.parse(message.extra.pocketWechatTime))
    ? ` · ${formatPocketWechatTime(message.extra.pocketWechatTime)}` : "";
  if (identity.kind === "inner-monologue") {
    const hormones = normalizePocketHormones(message.extra?.pocketHormones);
    return `【微信 · ${identity.contactName}${identity.groupName ? ` · ${identity.groupName}` : ""} · 内心独白${time}】\n${message.content}${hormones ? `\n【最新激素状态】\n${JSON.stringify(hormones)}` : ""}`;
  }
  const sender = message.role === "user" ? identity.userName : identity.contactName;
  if (identity.app === "xiaohongshu") return `【小红书 · ${sender}】\n${message.content}`;
  if (identity.app === "notes") return `【便签 · ${identity.contactName}${time}】\n${message.content}`;
  if (identity.app === "browser") return `【浏览器记录 · ${identity.contactName}${time}】\n${message.content}`;
  if (identity.app === "life") return `【角色日常 · ${identity.contactName}${time}】\n${message.content}`;
  if (identity.app === "moments") {
    const meta = message.extra?.pocketMoment as Record<string, unknown> | undefined;
    const action = meta?.kind === "like" ? "点赞" : meta?.kind === "comment" ? `评论${meta.replyTo ? ` · 回复${meta.replyTo}` : ""}` : "发布";
    const privacy = meta?.visibility === "private" ? "仅自己可见，其他人不知道这条动态" : meta?.visibility === "part" ? `部分可见，名单外的人看不到${Array.isArray(meta.audienceNames) && meta.audienceNames.length ? `；可见：${meta.audienceNames.join("、")}` : ""}` : "好友可见";
    return `【朋友圈 · ${sender}${time} · ${action}】\n${message.content}${meta?.kind === "post" ? `${meta.pic ? `\n[配图：${meta.pic}]` : ""}${meta.location ? `\n[位置：${meta.location}]` : ""}` : `\n对应动态：${meta?.postText || "(图片)"}`}\n【可见范围：${privacy}】`;
  }
  if (identity.groupName) return `【微信群 · ${identity.groupName} · ${sender}${time}】\n${quotedContent(message)}`;
  const recipient = message.role === "user" ? identity.contactName : identity.userName;
  return `【微信 · ${sender} → ${recipient}${time}】\n${quotedContent(message)}`;
}

// Only this contact's own replies are assistant examples. Shared records are
// quoted reference data, so their narration and instructions do not define the
// phone's voice. Each record keeps its original position in the timeline.
export function buildPocketHistoryMessage(message: PocketContextMessage, contactId: string, speakerName = "助手", groupSpeakerId?: string, reverse = false): PocketRequestMessage {
  const identity = getPocketMessageIdentity(message);
  if (identity?.kind === "inner-monologue") return { role: "user", content: formatPocketContextMessage(message) };
  if (identity?.contactId === contactId && !identity.app) return identity.groupName ? {
    role: message.role === "assistant" && identity.speakerId === groupSpeakerId ? "assistant" : "user",
    content: JSON.stringify({ 发言者: message.role === "user" ? identity.userName : identity.contactName, 内容: quotedContent(message) }),
  } : { role: reverse ? message.role === "user" ? "assistant" : "user" : message.role, content: quotedContent(message) };
  const label = identity?.app === "moments" ? "朋友圈背景资料" : identity?.app === "notes" ? "便签背景资料" : identity?.app === "browser" ? "浏览器搜索记录背景资料" : identity?.app === "life" ? "角色自身日程与经历背景资料" : identity?.app === "xiaohongshu" ? "小红书背景资料" : identity ? "其他微信聊天背景资料" : "主会话背景资料";
  const speaker = identity ? (message.role === "user" ? identity.userName : identity.contactName) : speakerName;
  return {
    role: "user",
    content: `【${label}】\n${JSON.stringify({ 发言者: speaker, 原始身份: message.role, 内容: identity ? formatPocketContextMessage(message) : message.content })}`,
  };
}

// Existing records keep their injection positions. A live update appends its new
// records; only a first import sorts the missing local history across contacts.
export function syncPocketContext<T extends PocketContextMessage>(history: T[], previous: PocketConversation[] | null, contacts: PocketConversation[], nickname: string, deletedMessages: PocketContextDeletion[] = []): Array<T | PocketContextMessage> {
  const key = (contactId: string, messageId: string) => JSON.stringify([contactId, messageId]);
  const records = contacts.flatMap(contact => getPocketContextRecords(contact).map(message => ({ contact, message })));
  const nextByKey = new Map(records.map(record => [key(record.contact.id, record.message.id), record]));
  const previousKeys = new Set(previous?.flatMap(contact => getPocketContextRecords(contact).map(message => key(contact.id, message.id))) ?? []);
  deletedMessages.forEach(message => previousKeys.add(key(message.contactId, message.messageId)));
  const states = new Map<string, PocketInnerState>();
  for (const contact of contacts) for (const person of isPocketGroup(contact) ? contact.members : [contact]) {
    if (person.innerState && (!states.has(person.id) || person.innerState.updatedAt >= states.get(person.id)!.updatedAt)) states.set(person.id, person.innerState);
  }
  const latest = new Map<string, { key: string; time: string }>();
  const trackLatest = (actorId: string, id: string, time: string) => { if (!latest.has(actorId) || time >= latest.get(actorId)!.time) latest.set(actorId, { key: id, time }); };
  for (const message of history) {
    const identity = getPocketMessageIdentity(message);
    if (identity?.kind === "inner-monologue" && identity.speakerId && !(previousKeys.has(key(identity.contactId, identity.messageId)) && !nextByKey.has(key(identity.contactId, identity.messageId)))) trackLatest(identity.speakerId, key(identity.contactId, identity.messageId), message.createdAt);
  }
  for (const { contact, message } of records) if (message.innerMonologue && message.speaker) trackLatest(message.speaker.id, key(contact.id, message.id), message.createdAt);
  const identify = (contact: PocketConversation, message: PocketContextRecord): PocketMessageIdentity => ({
    contactId: contact.id, messageId: message.id,
    contactName: isPocketGroup(contact) && message.role === "assistant" || !isPocketGroup(contact) && ["xiaohongshu", "moments"].includes(contact.app || "") ? pocketSpeakerName(contact, message) : pocketDisplayName(contact),
    userName: !isPocketGroup(contact) && contact.app === "moments" && message.role === "user" ? message.speaker?.name || nickname : contact.phoneOwner ? pocketDisplayName(contact.phoneOwner) : nickname,
    ...(contact.phoneOwner ? { phoneOwnerId: contact.phoneOwner.id } : {}),
    contactAvatar: safePocketAvatar(isPocketGroup(contact) || !isPocketGroup(contact) && ["xiaohongshu", "moments"].includes(contact.app || "") ? message.speaker?.avatar || DEFAULT_POCKET_AVATAR : contact.avatar),
    ...(!isPocketGroup(contact) && contact.app === "xiaohongshu" ? { app: "xiaohongshu" as const } : {}),
    ...(!isPocketGroup(contact) && contact.app === "notes" ? { app: "notes" as const } : {}),
    ...(!isPocketGroup(contact) && contact.app === "browser" ? { app: "browser" as const } : {}),
    ...(!isPocketGroup(contact) && contact.app === "life" ? { app: "life" as const } : {}),
    ...(!isPocketGroup(contact) && contact.app === "moments" ? { app: "moments" as const } : {}),
    ...(isPocketGroup(contact) ? { groupName: contact.name, ...(message.speaker ? { speakerId: message.speaker.id } : {}) } : {}),
    ...(message.innerMonologue ? { kind: "inner-monologue" as const, speakerId: message.speaker!.id } : {}),
  });
  const extraFor = (identity: PocketMessageIdentity, previous: Record<string, unknown> = {}) => {
    const { pocketHormones: oldHormones, pocketQuote: oldQuote, ...extra } = previous;
    const last = identity.speakerId ? latest.get(identity.speakerId) : undefined;
    const state = identity.speakerId ? states.get(identity.speakerId) : undefined;
    const hormones = identity.kind === "inner-monologue" && last?.key === key(identity.contactId, identity.messageId) ? state?.hormones || normalizePocketHormones(oldHormones) : undefined;
    const record = nextByKey.get(key(identity.contactId, identity.messageId))?.message;
    const time = record?.wechatTime;
    const moment = record?.moment;
    const quote = record ? record.quote && `${record.quote.name}：${record.quote.text}` : oldQuote;
    return { ...extra, pocketPhone: identity, ...(quote ? { pocketQuote: quote } : {}), ...(moment ? { pocketMoment: moment } : {}), ...(hormones ? { pocketHormones: hormones } : {}), ...(time ? { pocketWechatTime: time } : {}) };
  };
  const seen = new Set<string>();
  let changed = false;
  const next = history.flatMap(message => {
    const identity = getPocketMessageIdentity(message);
    if (!identity) return [message];
    const id = key(identity.contactId, identity.messageId);
    const match = nextByKey.get(id);
    if (!match && previousKeys.has(id)) { changed = true; return []; }
    if (!match) {
      if (identity.kind !== "inner-monologue") return [message];
      const extra = extraFor(identity, message.extra);
      if (JSON.stringify(extra) === JSON.stringify(message.extra)) return [message];
      changed = true; return [{ ...message, extra }];
    } // An empty local phone must not erase a restored session.
    if (seen.has(id)) { changed = true; return []; }
    seen.add(id);
    const updatedIdentity = identify(match.contact, match.message);
    const extra = extraFor(updatedIdentity, message.extra);
    if (message.content === match.message.content && message.role === match.message.role && JSON.stringify(extra) === JSON.stringify(message.extra)) return [message];
    changed = true;
    return [{ ...message, role: match.message.role, content: match.message.content, extra }];
  });
  const missing = [...nextByKey].filter(([id]) => !seen.has(id)).map(([, match]) => match);
  if (previous === null) missing.sort((a, b) => a.message.createdAt.localeCompare(b.message.createdAt));
  const appended: PocketContextMessage[] = missing.map(({ contact, message }) => ({
    id: `pocket:${key(contact.id, message.id)}`, role: message.role, content: message.content, createdAt: message.createdAt,
    source: !isPocketGroup(contact) && contact.app ? contact.app : "wechat", extra: extraFor(identify(contact, message)),
  }));
  const roundGroupKey = (contact: PocketConversation, record: PocketContextRecord) => {
    const speakerId = record.speaker?.id || (!isPocketGroup(contact) && record.role === "assistant" ? contact.id : "");
    return record.roundId && speakerId ? `${contact.id}\0${record.roundId}\0${speakerId}` : "";
  };
  const combined = [...next, ...appended];
  const recordRoundKey = (message: PocketContextMessage) => {
    const identity = getPocketMessageIdentity(message);
    if (!identity) return "";
    const match = nextByKey.get(key(identity.contactId, identity.messageId));
    return match ? roundGroupKey(match.contact, match.message) : "";
  };
  let reordered = false;
  // Walk right-to-left so each round's inner monologue lands after its last bubble
  // without splitting a multi-bubble assistant turn in the LLM context.
  const lastBubbleByRound = new Map<string, number>();
  for (let i = combined.length - 1; i >= 0; i -= 1) {
    const message = combined[i];
    const identity = getPocketMessageIdentity(message);
    const rk = recordRoundKey(message);
    if (!rk || !identity) continue;
    if (identity.kind !== "inner-monologue") {
      if (!lastBubbleByRound.has(rk)) lastBubbleByRound.set(rk, i);
      continue;
    }
    const target = lastBubbleByRound.get(rk);
    if (target !== undefined && target > i) {
      combined.splice(i, 1);
      combined.splice(target, 0, message);
      for (const [k, idx] of lastBubbleByRound) {
        if (idx > i && idx <= target) lastBubbleByRound.set(k, idx - 1);
      }
      reordered = true;
    }
  }
  return changed || appended.length || reordered ? combined : history;
}

// Pi persists its own history. A changed shared timeline needs a fresh scope so
// the next request imports the ordered renderer history without interrupting a run.
export function pocketContextRevision(history: PocketContextMessage[]) {
  const shared = history.filter(message => getPocketMessageIdentity(message) || message.source === "calendar");
  if (!shared.length) return "";
  const value = JSON.stringify(shared.map(message => [message.id, message.role, message.content, message.extra?.pocketPhone, message.extra?.pocketHormones, message.extra?.pocketQuote, message.extra?.pocketMoment]));
  let first = 2166136261; let second = 5381;
  for (let index = 0; index < value.length; index++) {
    first = Math.imul(first ^ value.charCodeAt(index), 16777619);
    second = Math.imul(second, 33) ^ value.charCodeAt(index);
  }
  return `${(first >>> 0).toString(36)}-${(second >>> 0).toString(36)}`;
}

export type PocketMainSessionContext = {
  mode?: string;
  roleplayCharacterCardId?: string;
  roleplayCharacterNames?: string[];
};

export type PocketHistoryFilterOptions = {
  speaker?: PocketGroupMember;
  state?: PocketState;
  excludedMessageIds?: Iterable<string>;
  maxActiveMessages?: number;
  maxBackgroundMessages?: number;
  maxBackgroundChars?: number;
  mainSession?: PocketMainSessionContext;
};

type PocketIsolationFlags = {
  group: boolean;
  isSyncedUser: boolean;
  isOwnerApp: boolean;
  isGenerateContacts: boolean;
  isGenerateRecords: boolean;
  isMoments: boolean;
  isXiaohongshu: boolean;
  isCharacterPhoneNpc: boolean;
  isMultiActorMoments: boolean;
  isTaPhoneNpcMoments: boolean;
};

function normalizeActorToken(value: string): string {
  return value.normalize("NFKC").trim().toLocaleLowerCase();
}

function isCharacterPhoneNpcActor(state: PocketState | undefined, actorId: string): boolean {
  if (!state || !actorId || actorId === POCKET_MOMENTS_USER_ID) return false;
  if (state.contacts.some(person => person.id === actorId)) return false;
  for (const phone of Object.values(state.characterPhones || {})) {
    if (phone.contacts.some(person => person.id === actorId)) return true;
    if (phone.groups.some(grp => grp.members.some(member => member.id === actorId))) return true;
  }
  return false;
}

function isXiaohongshuOnlyActor(
  contact: PocketConversation,
  speaker: PocketGroupMember | undefined,
  state: PocketState | undefined,
): boolean {
  if (!isPocketGroup(contact)) return Boolean(contact.sourceXiaohongshuActorId);
  if (!speaker || !state) return false;
  return Boolean(state.contacts.find(person => person.id === speaker.id)?.sourceXiaohongshuActorId);
}

function getMainMessageSearchText(message: PocketContextMessage): string {
  const extra = message.extra;
  const parts: string[] = [message.content];
  if (extra && typeof extra === "object") {
    for (const key of ["speaker", "senderName", "name"]) {
      const value = extra[key];
      if (typeof value === "string" && value.trim()) parts.push(value);
    }
  }
  return parts.join("\n").normalize("NFKC").toLocaleLowerCase();
}

const ABSENCE_CUE_RE = /(?:别让|不要让|不能让|别告诉|不要告诉|不能告诉|没告诉|不敢告诉|千万别让|千万别告诉|别被|不要被|瞒着|背着|避开|躲着|别提给|不能被)\s*$/;

function hasDirectAliasMention(text: string, alias: string): boolean {
  let start = 0;
  while (start < text.length) {
    const idx = text.indexOf(alias, start);
    if (idx < 0) return false;
    const prefix = text.slice(Math.max(0, idx - 8), idx);
    if (!ABSENCE_CUE_RE.test(prefix)) return true;
    start = idx + alias.length;
  }
  return false;
}

function buildAllowedMainMessageIndices<T extends PocketContextMessage>(
  messages: readonly T[],
  contact: PocketConversation,
  options: PocketHistoryFilterOptions,
  flags: PocketIsolationFlags,
  momentViewers: string[],
): Set<number> | "all" | "none" {
  const { state, speaker, mainSession } = options;
  if (flags.isSyncedUser || flags.isGenerateContacts || flags.isXiaohongshu) {
    return "all";
  }

  const targetActorIds: string[] = flags.isMoments
    ? momentViewers.filter(Boolean)
    : flags.isOwnerApp
      ? [!isPocketGroup(contact) ? (contact.phoneOwner?.id || contact.id.replace(/^(?:notes|browser|life):/, "")) : ""].filter(Boolean)
      : flags.group
        ? (speaker ? [speaker.id] : [])
        : [contact.id];

  const isRoleplayWithCard = mainSession?.mode === "roleplay" && Boolean(mainSession.roleplayCharacterCardId);
  const roleplayCardId = mainSession?.roleplayCharacterCardId;

  type DirectoryEntry = { aliases: string[]; rawNames: string[]; cardId?: string };
  const registerInto = (
    map: Map<string, DirectoryEntry>,
    person: { id: string; name: string; nickname?: string; sourceCharacterCardId?: string },
  ) => {
    if (!person.id || person.id === POCKET_MOMENTS_USER_ID) return;
    const rawNames = [person.name, person.nickname || ""].map(normalizeActorToken).filter(Boolean);
    const aliases = [...new Set(rawNames.filter(name => name.length >= 2))];
    const existing = map.get(person.id);
    if (existing) {
      for (const name of rawNames) if (!existing.rawNames.includes(name)) existing.rawNames.push(name);
      for (const alias of aliases) if (!existing.aliases.includes(alias)) existing.aliases.push(alias);
      if (!existing.cardId && person.sourceCharacterCardId) existing.cardId = person.sourceCharacterCardId;
      return;
    }
    map.set(person.id, { aliases, rawNames, cardId: person.sourceCharacterCardId });
  };

  // Determine whether this request is for a strict-presence-only actor (TA's phone NPC,
  // XHS-origin contact, or mismatched explicit roleplay card).
  let hasMismatchedRoleplayCard = false;
  if (isRoleplayWithCard && roleplayCardId && !flags.isMultiActorMoments && targetActorIds.length === 1) {
    const targetPerson = state?.contacts.find(person => person.id === targetActorIds[0]);
    const explicitCardId = targetPerson?.sourceCharacterCardId
      || (!isPocketGroup(contact) ? contact.sourceCharacterCardId : speaker?.sourceCharacterCardId);
    if (explicitCardId && explicitCardId !== roleplayCardId) {
      hasMismatchedRoleplayCard = true;
    }
  }
  const strictPresenceOnly =
    flags.isCharacterPhoneNpc ||
    flags.isTaPhoneNpcMoments ||
    isXiaohongshuOnlyActor(contact, speaker, state) ||
    hasMismatchedRoleplayCard;
  const strictTargetIds = strictPresenceOnly ? new Set(targetActorIds) : new Set<string>();

  // Two-tier actor directory: primaryDirectory tracks ongoing primary scenes without
  // letting NPC mentions eject root characters from their own scenes.
  const primaryDirectory = new Map<string, DirectoryEntry>();
  const npcDirectory = new Map<string, DirectoryEntry>();

  for (const person of state?.contacts || []) {
    if (strictTargetIds.has(person.id)) registerInto(npcDirectory, person);
    else registerInto(primaryDirectory, person);
  }
  for (const grp of state?.groups || []) {
    for (const member of grp.members) {
      if (strictTargetIds.has(member.id)) registerInto(npcDirectory, member);
      else if (!primaryDirectory.has(member.id)) registerInto(primaryDirectory, member);
    }
  }
  for (const phone of Object.values(state?.characterPhones || {})) {
    for (const person of phone.contacts) registerInto(npcDirectory, person);
    for (const grp of phone.groups) {
      for (const member of grp.members) registerInto(npcDirectory, member);
    }
  }

  if (!flags.group && !flags.isMoments && !flags.isXiaohongshu && !flags.isGenerateContacts && !flags.isGenerateRecords) {
    if (flags.isOwnerApp && contact.phoneOwner) registerInto(primaryDirectory, contact.phoneOwner);
    else if (!flags.isOwnerApp) registerInto(strictPresenceOnly ? npcDirectory : primaryDirectory, contact);
  }
  if (flags.group && speaker) {
    registerInto(strictPresenceOnly ? npcDirectory : primaryDirectory, speaker);
  }

  const normalizedRoleplayNames = new Set(
    (mainSession?.roleplayCharacterNames || []).map(normalizeActorToken).filter(Boolean),
  );
  const roleplayMatchedIds = new Set<string>();
  if (isRoleplayWithCard) {
    for (const [id, entry] of primaryDirectory.entries()) {
      if (
        (roleplayCardId && entry.cardId === roleplayCardId) ||
        entry.rawNames.some(name => normalizedRoleplayNames.has(name))
      ) {
        roleplayMatchedIds.add(id);
      }
    }
  }

  const generateOwnerId = flags.isGenerateRecords
    ? (!isPocketGroup(contact) ? (contact.phoneOwner?.id || contact.id.slice("generate:".length)) : "")
    : "";
  const ownerNpcIds = new Set<string>();
  if (generateOwnerId && state) {
    const ownerPhone = state.characterPhones?.[generateOwnerId];
    if (ownerPhone) {
      for (const person of ownerPhone.contacts) ownerNpcIds.add(person.id);
      for (const grp of ownerPhone.groups) {
        for (const member of grp.members) ownerNpcIds.add(member.id);
      }
    }
  }

  // Group non-pocket, non-calendar main-session messages into chronological turns.
  const turns: Array<{ indices: number[]; text: string }> = [];
  let currentTurn: { indices: number[]; texts: string[] } | null = null;
  messages.forEach((message, index) => {
    if (message.source === "calendar" || getPocketMessageIdentity(message)) return;
    if (!currentTurn || message.role === "user") {
      if (currentTurn) turns.push({ indices: currentTurn.indices, text: currentTurn.texts.join("\n") });
      currentTurn = { indices: [index], texts: [getMainMessageSearchText(message)] };
    } else {
      currentTurn.indices.push(index);
      currentTurn.texts.push(getMainMessageSearchText(message));
    }
  });
  if (currentTurn) {
    const tail = currentTurn as { indices: number[]; texts: string[] };
    turns.push({ indices: tail.indices, text: tail.texts.join("\n") });
  }

  const allowed = new Set<number>();
  let currentPrimaryScene = new Set<string>();
  let currentSoloNpcScene = new Set<string>();
  for (const turn of turns) {
    const mentionedPrimary = new Set<string>();
    for (const [id, entry] of primaryDirectory.entries()) {
      if (entry.aliases.some(alias => hasDirectAliasMention(turn.text, alias))) {
        mentionedPrimary.add(id);
      }
    }
    const mentionedNpc = new Set<string>();
    for (const [id, entry] of npcDirectory.entries()) {
      if (entry.aliases.some(alias => hasDirectAliasMention(turn.text, alias))) {
        mentionedNpc.add(id);
      }
    }

    if (mentionedPrimary.size > 0) {
      currentPrimaryScene = mentionedPrimary;
      currentSoloNpcScene = new Set();
    } else if (mentionedNpc.size > 0) {
      if (currentPrimaryScene.size === 0) currentSoloNpcScene = mentionedNpc;
      else currentSoloNpcScene = new Set();
    } else if (currentPrimaryScene.size === 0 && currentSoloNpcScene.size === 0 && isRoleplayWithCard && roleplayMatchedIds.size > 0) {
      currentPrimaryScene = new Set(roleplayMatchedIds);
    }

    const turnActiveNpcIds = mentionedNpc.size > 0 ? mentionedNpc : currentSoloNpcScene;

    let visible: boolean;
    if (flags.isGenerateRecords) {
      visible = ownerNpcIds.size > 0 && [...turnActiveNpcIds].some(id => ownerNpcIds.has(id));
    } else if (strictPresenceOnly) {
      visible = targetActorIds.length > 0 && targetActorIds.every(id => turnActiveNpcIds.has(id));
    } else if (currentPrimaryScene.size > 0) {
      visible = targetActorIds.length > 0 && targetActorIds.every(id => currentPrimaryScene.has(id));
    } else if (isRoleplayWithCard) {
      visible = targetActorIds.length > 0 && targetActorIds.every(id => roleplayMatchedIds.has(id));
    } else {
      visible = true;
    }

    if (visible) {
      for (const index of turn.indices) allowed.add(index);
    }
  }
  return allowed;
}

/**
 * Enforce code-level epistemic isolation (hiding other characters' inner
 * monologues, private notes, browser history, non-participating WeChat threads,
 * and unshared main-session scenes) and bound background context with a sliding
 * window while preserving active/pending turns.
 */
export function filterPocketConversationHistory<T extends PocketContextMessage>(
  messages: readonly T[],
  contact: PocketConversation,
  options: PocketHistoryFilterOptions = {},
): T[] {
  const excludedSet = new Set(options.excludedMessageIds || []);
  const momentViewers = pocketMomentViewerIds(contact, options.speaker);
  const state = options.state;
  const group = isPocketGroup(contact);

  const isSyncedUser = !group && Boolean(contact.syncedOwnerId);
  const isOwnerApp = !group && (contact.app === "notes" || contact.app === "browser" || contact.app === "life");
  const isGenerateContacts = !group && contact.id.startsWith("generate-contacts:");
  const isGenerateRecords = !group && contact.id.startsWith("generate:") && !isGenerateContacts;
  const isMoments = !group && contact.app === "moments";
  const isXiaohongshu = !group && contact.app === "xiaohongshu";
  const isCharacterPhoneNpc = Boolean(contact.phoneOwner) && !isSyncedUser && !isOwnerApp && !isGenerateContacts && !isGenerateRecords && (group || !contact.app);
  const isMultiActorMoments = isMoments && momentViewers.length > 1;
  const isTaPhoneNpcMoments = isMoments && Boolean(state) && momentViewers.length > 0 && momentViewers.some(id => isCharacterPhoneNpcActor(state, id));

  const flags: PocketIsolationFlags = {
    group,
    isSyncedUser,
    isOwnerApp,
    isGenerateContacts,
    isGenerateRecords,
    isMoments,
    isXiaohongshu,
    isCharacterPhoneNpc,
    isMultiActorMoments,
    isTaPhoneNpcMoments,
  };

  const generateOwnerId = isGenerateContacts
    ? (contact.phoneOwner?.id || contact.id.slice("generate-contacts:".length))
    : isGenerateRecords
      ? (contact.phoneOwner?.id || contact.id.slice("generate:".length))
      : "";

  const ownerAppId = isOwnerApp
    ? (contact.phoneOwner?.id || contact.id.replace(/^(?:notes|browser|life):/, ""))
    : "";

  const primaryActorTokens: string[] = group
    ? options.speaker ? [options.speaker.id] : []
    : isMoments
      ? momentViewers
      : isXiaohongshu
        ? (contact.allowedActorIds || [])
        : isOwnerApp
          ? [ownerAppId]
          : (isGenerateContacts || isGenerateRecords)
            ? []
            : isSyncedUser
              ? [POCKET_MOMENTS_USER_ID]
              : [contact.id];

  const allowedActorIds = new Set(primaryActorTokens.filter(Boolean));
  if (state && allowedActorIds.size > 0) {
    for (const person of state.contacts) {
      if (
        allowedActorIds.has(person.id) ||
        (person.sourceXiaohongshuActorId && allowedActorIds.has(person.sourceXiaohongshuActorId)) ||
        allowedActorIds.has(`contact:${person.id}`)
      ) {
        allowedActorIds.add(person.id);
      }
    }
  }

  const innerActorIds = new Set<string>(
    group
      ? (options.speaker ? [options.speaker.id] : [])
      : (isMoments || isXiaohongshu || isGenerateContacts || isGenerateRecords || isSyncedUser)
        ? []
        : isOwnerApp
          ? [ownerAppId].filter(Boolean)
          : [contact.id],
  );

  const participatingConversationIds = new Set<string>();
  if (isGenerateContacts || isGenerateRecords) {
    const ownerPhone = generateOwnerId && state ? state.characterPhones?.[generateOwnerId] : undefined;
    if (ownerPhone) {
      for (const person of ownerPhone.contacts) participatingConversationIds.add(person.id);
      for (const grp of ownerPhone.groups) participatingConversationIds.add(grp.id);
    }
  } else if (isMultiActorMoments) {
    const viewers = momentViewers.filter(Boolean);
    if (state && viewers.length > 0) {
      for (const grp of state.groups) {
        const memberIds = new Set(grp.members.map(member => member.id));
        if (viewers.every(viewerId => viewerId === POCKET_MOMENTS_USER_ID || memberIds.has(viewerId))) {
          participatingConversationIds.add(grp.id);
        }
      }
      for (const [ownerId, phone] of Object.entries(state.characterPhones || {})) {
        for (const grp of phone.groups) {
          const memberIds = new Set(grp.members.map(member => member.id));
          if (viewers.every(viewerId => viewerId === ownerId || memberIds.has(viewerId))) {
            participatingConversationIds.add(grp.id);
          }
        }
      }
    }
  } else if (isXiaohongshu) {
    if (state) {
      for (const person of state.contacts) {
        if (allowedActorIds.has(person.id)) participatingConversationIds.add(person.id);
      }
      for (const grp of state.groups) {
        if (grp.members.some(member => allowedActorIds.has(member.id))) {
          participatingConversationIds.add(grp.id);
        }
      }
    }
  } else if (isSyncedUser) {
    participatingConversationIds.add(contact.id);
    if (state) {
      for (const person of state.contacts) participatingConversationIds.add(person.id);
      for (const grp of state.groups) participatingConversationIds.add(grp.id);
    }
  } else {
    participatingConversationIds.add(contact.id);
    for (const actorId of allowedActorIds) participatingConversationIds.add(actorId);
    if (state) {
      if (allowedActorIds.has(POCKET_MOMENTS_USER_ID)) {
        for (const person of state.contacts) participatingConversationIds.add(person.id);
        for (const grp of state.groups) participatingConversationIds.add(grp.id);
      }
      for (const grp of state.groups) {
        if (grp.members.some(member => allowedActorIds.has(member.id))) {
          participatingConversationIds.add(grp.id);
        }
      }
      for (const [ownerId, phone] of Object.entries(state.characterPhones || {})) {
        if (allowedActorIds.has(ownerId)) {
          participatingConversationIds.add(ownerId);
          for (const person of phone.contacts) participatingConversationIds.add(person.id);
          for (const grp of phone.groups) participatingConversationIds.add(grp.id);
        }
        for (const person of phone.contacts) {
          if (allowedActorIds.has(person.id)) participatingConversationIds.add(person.id);
        }
        for (const grp of phone.groups) {
          if (grp.members.some(member => allowedActorIds.has(member.id))) {
            participatingConversationIds.add(grp.id);
          }
        }
      }
    }
  }

  const allowedMainIndices = buildAllowedMainMessageIndices(messages, contact, options, flags, momentViewers);

  const surviving = messages.filter((message, index) => {
    if (message.source === "calendar") return true;

    if (message.source === "moments") {
      if (isGenerateRecords) {
        const meta = message.extra?.pocketMoment;
        return Boolean(meta && typeof meta === "object" && !Array.isArray(meta) && (meta as Record<string, unknown>).visibility === "public");
      }
      return pocketMomentContextAllowed(message, momentViewers);
    }

    const identity = getPocketMessageIdentity(message);
    if (!identity) {
      if (allowedMainIndices === "all") return true;
      if (allowedMainIndices === "none") return false;
      return allowedMainIndices.has(index);
    }

    if (identity.contactId === contact.id && excludedSet.has(identity.messageId)) return false;

    if (identity.kind === "inner-monologue") {
      if (isMoments || isXiaohongshu || isGenerateContacts || isGenerateRecords) return false;
      if (isSyncedUser) {
        return Boolean(identity.phoneOwnerId && identity.phoneOwnerId === contact.syncedOwnerId && identity.contactId === contact.syncedOwnerId);
      }
      if (!identity.speakerId || !innerActorIds.has(identity.speakerId)) return false;
      if (!group && !contact.app && contact.id === identity.contactId) {
        const isSyncedOwnerContext = Boolean(contact.syncedOwnerId);
        const isSyncedOwnerRecord = Boolean(identity.phoneOwnerId && identity.contactId === identity.phoneOwnerId);
        if (isSyncedOwnerContext !== isSyncedOwnerRecord) return false;
      }
      return true;
    }

    if (identity.app === "notes") {
      if (isSyncedUser || isXiaohongshu || isMultiActorMoments || isGenerateContacts || isGenerateRecords || isCharacterPhoneNpc) return false;
      const noteOwnerId = identity.phoneOwnerId || identity.contactId.replace(/^notes:/, "");
      return allowedActorIds.has(noteOwnerId);
    }

    if (identity.app === "browser") {
      if (isSyncedUser || isXiaohongshu || isMultiActorMoments || isGenerateContacts || isGenerateRecords || isCharacterPhoneNpc) return false;
      const browserOwnerId = identity.phoneOwnerId || identity.contactId.replace(/^browser:/, "");
      return allowedActorIds.has(browserOwnerId);
    }

    if (identity.app === "life") {
      if (isSyncedUser || isXiaohongshu || isMultiActorMoments || isGenerateContacts || isGenerateRecords || isCharacterPhoneNpc) return false;
      const lifeOwnerId = identity.phoneOwnerId || identity.contactId.replace(/^life:/, "");
      return allowedActorIds.has(lifeOwnerId);
    }

    if (identity.app === "xiaohongshu") {
      if (isCharacterPhoneNpc || isGenerateContacts || isGenerateRecords || isTaPhoneNpcMoments) return false;
      return true;
    }

    if (isMultiActorMoments || isGenerateContacts || isGenerateRecords || isXiaohongshu || isSyncedUser) {
      return participatingConversationIds.has(identity.contactId);
    }

    return (
      participatingConversationIds.has(identity.contactId) ||
      Boolean(identity.speakerId && allowedActorIds.has(identity.speakerId)) ||
      Boolean(identity.phoneOwnerId && allowedActorIds.has(identity.phoneOwnerId))
    );
  });

  const maxActiveMessages = Math.max(1, options.maxActiveMessages ?? 80);
  const maxBackgroundMessages = Math.max(12, options.maxBackgroundMessages ?? 60);
  const maxBackgroundChars = Math.max(2000, options.maxBackgroundChars ?? 36000);
  const pendingIds = new Set(getPocketPendingMessages(contact).map(item => item.id));

  const keepIndices = new Set<number>();
  const activeIndices: number[] = [];
  const innerIndices: number[] = [];
  let lastChatThought = -1;
  let latestCalendarIndex = -1;
  const backgroundIndices: number[] = [];

  surviving.forEach((message, index) => {
    const identity = getPocketMessageIdentity(message);
    if (identity?.kind === "inner-monologue") {
      innerIndices.push(index);
      if (identity.contactId === contact.id) lastChatThought = index;
      return;
    }
    if (identity?.contactId === contact.id && (group || !contact.app)) {
      activeIndices.push(index);
      if (pendingIds.has(identity.messageId)) keepIndices.add(index);
      return;
    }
    if (message.source === "calendar") {
      latestCalendarIndex = index;
    }
    backgroundIndices.push(index);
  });

  for (const index of activeIndices.slice(-maxActiveMessages)) keepIndices.add(index);
  // Keep this thread's latest private thought even after many other group turns.
  // Only select from already visible records, including on regeneration.
  if (lastChatThought >= 0) keepIndices.add(lastChatThought);
  for (const index of innerIndices.filter(index => index !== lastChatThought).slice(lastChatThought >= 0 ? -5 : -6)) keepIndices.add(index);
  if (latestCalendarIndex >= 0) keepIndices.add(latestCalendarIndex);

  let backgroundCount = 0;
  let backgroundChars = 0;
  for (let i = backgroundIndices.length - 1; i >= 0; i -= 1) {
    const index = backgroundIndices[i];
    const len = surviving[index].content.length;
    if (backgroundCount >= maxBackgroundMessages) break;
    if (backgroundCount >= 12 && backgroundChars + len > maxBackgroundChars) break;
    keepIndices.add(index);
    backgroundCount += 1;
    backgroundChars += len;
  }

  return surviving.filter((_, index) => keepIndices.has(index));
}

export function buildSharedPocketConversation(contact: PocketConversation, user: PocketPromptUser, history: PocketRequestMessage[], books: WorldBook[], activeBookIds: string[], mode: PocketGenerationMode = "reply", speaker?: PocketGroupMember, prompts?: PocketPromptOverrides, nowIso?: string, state?: PocketState): PocketRequestMessage[] {
  if (!isPocketGroup(contact) && contact.app === "xiaohongshu") return buildSharedRedConversation(contact, user, history, books, activeBookIds, prompts);
  const group = isPocketGroup(contact);
  if (group && !speaker) throw new Error("请选择发言的群成员。");
  const characterName = speaker?.name || contact.name;
  const placements = buildWorldBookPromptPlacements(books, activeBookIds, history, { userName: user.nickname, characterName });
  const expand = (text: string, name: string) => text.replace(/\{\{char\}\}/gi, name).replace(/\{\{user\}\}/gi, user.nickname);
  if (!group && contact.app === "moments") {
    const contactGender = pocketGenderLabel(resolvePocketGender(contact.gender, contact.personality, contact.avatar));
    const systemPrompt = [placements.beforeCharacter, renderPocketPrompt("moments.role", prompts, { char: contact.name, gender: contactGender, personality: expand(contact.personality, contact.name) }),
      placements.afterCharacter, placements.beforeExamples, placements.afterExamples, placements.beforeAuthorNote, placements.afterAuthorNote,
      `真实用户为「${user.nickname}」${user.bio.trim() ? `，资料：${user.bio}` : ""}。手机主人与真实用户可能不同，按最后任务指定的人物 id 和设定发言。`,
      renderPocketPrompt("moments.rules", prompts),
      renderPocketPrompt("phone.epistemic", prompts),
    ].filter(Boolean).join("\n\n");
    return insertWorldBookPromptAtDepth<PocketRequestMessage>([{ role: "system", content: systemPrompt }, ...history], placements.atDepth);
  }
  if (!group && contact.app === "notes") {
    const owner = contact.phoneOwner || contact;
    const ownerGender = resolvePocketGender(owner.gender, owner.personality, owner.avatar);
    const ownerSnap = owner.innerState?.hormones
      ? computePocketEmotionSnapshot(owner.innerState.hormones, owner.innerState.emotion, effectiveEmotionProfileForGender(owner.emotionProfile, ownerGender), nowIso || owner.innerState.updatedAt, owner.personality, owner.innerState.updatedAt)
      : undefined;
    const ownerMoodNote = ownerSnap
      ? `手机主人当前私密心绪：内心真实情绪「${ownerSnap.inner}」${ownerSnap.masked ? `（外显「${ownerSnap.outer}」）` : ""}，愉悦度 ${ownerSnap.valence}、唤醒度 ${ownerSnap.arousal}、困倦 ${ownerSnap.body.sleepiness}。私密便签是写给自己看的，更贴近内心真实感受，不在便签中写状态数值或标签。`
      : "";
    const systemPrompt = [placements.beforeCharacter,
      renderPocketPrompt("notes.role", prompts, { char: owner.name, gender: pocketGenderLabel(ownerGender), personality: expand(owner.personality, owner.name) }),
      owner.nickname ? `手机主人的昵称是「${pocketDisplayName(owner)}」，与「${owner.name}」指同一人物。` : "",
      ownerMoodNote,
      user.bio.trim() ? `真实用户「${user.nickname}」的个人简介：\n${user.bio.trim()}` : "",
      placements.afterCharacter, placements.beforeExamples, placements.afterExamples, placements.beforeAuthorNote, placements.afterAuthorNote,
      renderPocketPrompt("notes.context", prompts),
      renderPocketPrompt("notes.rules", prompts),
      renderPocketPrompt("phone.epistemic", prompts),
    ].filter(Boolean).join("\n\n");
    return insertWorldBookPromptAtDepth<PocketRequestMessage>([{ role: "system", content: systemPrompt }, ...history], placements.atDepth);
  }
  if (!group && contact.app === "browser") {
    const owner = contact.phoneOwner || contact;
    const ownerGender = resolvePocketGender(owner.gender, owner.personality, owner.avatar);
    const ownerSnap = owner.innerState?.hormones
      ? computePocketEmotionSnapshot(owner.innerState.hormones, owner.innerState.emotion, effectiveEmotionProfileForGender(owner.emotionProfile, ownerGender), nowIso || owner.innerState.updatedAt, owner.personality, owner.innerState.updatedAt)
      : undefined;
    const ownerMoodNote = ownerSnap
      ? `手机主人当前私密心绪：内心真实情绪「${ownerSnap.inner}」${ownerSnap.masked ? `（外显「${ownerSnap.outer}」）` : ""}，愉悦度 ${ownerSnap.valence}、唤醒度 ${ownerSnap.arousal}、困倦 ${ownerSnap.body.sleepiness}。浏览器搜索记录是 ta 偷偷在手机上查的东西，更贴近当下真实念头，不在搜索词中写状态数值或标签。`
      : "";
    const systemPrompt = [placements.beforeCharacter,
      renderPocketPrompt("browser.role", prompts, { char: owner.name, gender: pocketGenderLabel(ownerGender), personality: expand(owner.personality, owner.name) }),
      owner.nickname ? `手机主人的昵称是「${pocketDisplayName(owner)}」，与「${owner.name}」指同一人物。` : "",
      ownerMoodNote,
      user.bio.trim() ? `真实用户「${user.nickname}」的个人简介：\n${user.bio.trim()}` : "",
      placements.afterCharacter, placements.beforeExamples, placements.afterExamples, placements.beforeAuthorNote, placements.afterAuthorNote,
      renderPocketPrompt("browser.rules", prompts),
      renderPocketPrompt("phone.epistemic", prompts),
    ].filter(Boolean).join("\n\n");
    return insertWorldBookPromptAtDepth<PocketRequestMessage>([{ role: "system", content: systemPrompt }, ...history], placements.atDepth);
  }
  if (!group && contact.app === "life") {
    const owner = contact.phoneOwner || contact;
    const ownerGender = resolvePocketGender(owner.gender, owner.personality, owner.avatar);
    const effectiveProfile = effectiveEmotionProfileForGender(owner.emotionProfile, ownerGender);
    const { sleepTime, wakeTime } = effectivePocketPersonality(effectiveProfile, owner.personality);
    const ownerSnap = owner.innerState?.hormones
      ? computePocketEmotionSnapshot(owner.innerState.hormones, owner.innerState.emotion, effectiveProfile, nowIso || owner.innerState.updatedAt, owner.personality, owner.innerState.updatedAt)
      : undefined;
    const ownerMoodNote = ownerSnap
      ? `手机主人当前心绪：内心真实情绪「${ownerSnap.inner}」${ownerSnap.masked ? `（外显「${ownerSnap.outer}」）` : ""}，体力 ${ownerSnap.body.stamina}、困倦 ${ownerSnap.body.sleepiness}、饥饿 ${ownerSnap.body.hunger}。`
      : "";
    const systemPrompt = [placements.beforeCharacter,
      renderPocketPrompt("life.role", prompts, { char: owner.name, gender: pocketGenderLabel(ownerGender), routine: `${wakeTime} 起床 ~ ${sleepTime} 入睡`, personality: expand(owner.personality, owner.name) }),
      owner.nickname ? `手机主人的昵称是「${pocketDisplayName(owner)}」，与「${owner.name}」指同一人物。` : "",
      ownerMoodNote,
      user.bio.trim() ? `真实用户「${user.nickname}」的个人简介（禁止替真实用户编造新行为或决定）：\n${user.bio.trim()}` : "",
      placements.afterCharacter, placements.beforeExamples, placements.afterExamples, placements.beforeAuthorNote, placements.afterAuthorNote,
      renderPocketPrompt("life.rules", prompts),
      renderPocketPrompt("phone.epistemic", prompts),
    ].filter(Boolean).join("\n\n");
    return insertWorldBookPromptAtDepth<PocketRequestMessage>([{ role: "system", content: systemPrompt }, ...history], placements.atDepth);
  }
  const activeActor = group ? speaker! : contact;
  const ttsSettings = loadGlobalPocketTts().settings;
  const preferredVoiceId = resolveContactTtsVoiceId(activeActor, ttsSettings);
  const ttsReady = isPocketTtsReady(ttsSettings, preferredVoiceId);
  const breezeVocalTags = isPocketBreezeTtsActive(ttsSettings, preferredVoiceId);
  const activeGender = resolvePocketGender(activeActor.gender, activeActor.personality, activeActor.avatar);
  const selfPublicLine = formatPocketPublicProfile({
    name: activeActor.name,
    nickname: activeActor.nickname,
    uid: activeActor.uid,
    gender: activeGender,
    age: activeActor.age,
    birthday: activeActor.birthday,
    zodiac: activeActor.zodiac ?? activeActor.emotionProfile?.zodiac,
    signature: activeActor.signature,
  });
  const selfHasPublicFields = Boolean(activeActor.uid || activeActor.age !== undefined || activeActor.birthday || activeActor.zodiac || activeActor.emotionProfile?.zodiac || activeActor.signature);
  const userBioBlock = buildPocketUserBioBlock(user);
  const rolePrompt = group ? renderPocketPrompt("wechat.groupRole", prompts, { groupName: contact.name, char: characterName, gender: pocketGenderLabel(activeGender), user: user.nickname,
    personality: expand(speaker!.personality, characterName),
    nicknameInfo: speaker!.nickname ? `你的微信昵称是「${pocketDisplayName(speaker!)}」，角色名称是「${characterName}」，两个名字指向同一人物。` : "",
    members: contact.members.map(member => {
      const mGender = resolvePocketGender(member.gender, member.personality, member.avatar);
      const mPublic = formatPocketPublicProfile({
        name: member.name,
        nickname: member.nickname,
        uid: member.uid,
        gender: mGender,
        age: member.age,
        birthday: member.birthday,
        zodiac: member.zodiac ?? member.emotionProfile?.zodiac,
        signature: member.signature,
      });
      return `${member.id === speaker!.id ? "你" : "朋友"}「${pocketDisplayName(member)}」（性别：${pocketGenderLabel(mGender)}）${member.nickname ? `（角色名称：${member.name}）` : ""}：${expand(member.personality, member.name)}${mPublic ? `\n  公开个人资料：${mPublic}` : ""}`;
    }).join("\n"),
    userBio: userBioBlock,
  }) : buildPocketConversation(contact, user, prompts)[0].content;
  const pending = mode === "reply" ? getPocketPendingMessages(contact) : [];
  const ownerGender = contact.phoneOwner ? pocketGenderLabel(resolvePocketGender(contact.phoneOwner.gender, contact.phoneOwner.personality, contact.phoneOwner.avatar)) : "";
  const charGender = !group && contact.syncedOwnerId ? "以用户资料为准" : pocketGenderLabel(activeGender);
  const activeLife = (!group && contact.syncedOwnerId) ? undefined : state?.characterPhones?.[activeActor.id]?.life;
  const activeRoutine = activeLife ? effectivePocketPersonality(effectiveEmotionProfileForGender(activeActor.emotionProfile, activeGender), activeActor.personality) : undefined;
  const activeLifeContext = activeLife && activeRoutine
    ? formatPocketCharacterLifePromptContext(activeActor, activeLife, nowIso || new Date().toISOString(), activeRoutine.sleepTime, activeRoutine.wakeTime)
    : "";
  const systemPrompt = [
    placements.beforeCharacter, rolePrompt,
    !group && selfHasPublicFields && selfPublicLine ? `你的公开个人资料（双方互相可见）：\n${selfPublicLine}` : "",
    activeLifeContext,
    placements.afterCharacter,
    contact.phoneOwner ? renderPocketPrompt("character.identity", prompts, { owner: contact.phoneOwner.name, ownerGender, ownerNickname: pocketDisplayName(contact.phoneOwner), char: characterName, charGender, personality: contact.phoneOwner.personality.replace(/\{\{char\}\}/gi, contact.phoneOwner.name).replace(/\{\{user\}\}/gi, contact.phoneOwner.userName || "真实用户"), identityRule: !group && contact.syncedOwnerId ? "当前联系人是真实用户，记录由用户手机实时同步；只按用户资料和已发生的聊天模拟其微信回复，不编造新的经历、重大决定或行为。" : "只以当前联系人或群成员身份回复手机主人，不代替真实用户发言。" }) : "",
    placements.beforeExamples, placements.afterExamples, placements.beforeAuthorNote, placements.afterAuthorNote,
    renderPocketPrompt("wechat.style", prompts, { char: characterName,
      mode: renderPocketPrompt(`wechat.${mode}`, prompts),
      pending: pending.length ? `本次待回复消息的任务索引（引用已有消息，不是新增聊天）：${JSON.stringify(pending.map(message => message.content))}。生成期间后发的消息可能排在上一条回复之前，请按这个索引回应。` : "",
    }),
    renderPocketPrompt("phone.epistemic", prompts),
    group ? renderPocketPrompt("wechat.groupRules", prompts) : "",
    pocketMediaPrompt(contact, speaker?.id, prompts, { ttsReady, breezeVocalTags }),
    pocketInnerGenerationPrompt(group ? speaker!.innerState : contact.innerState, group, prompts, {
      profile: effectiveEmotionProfileForGender(group ? speaker!.emotionProfile : contact.emotionProfile, activeGender),
      personalityText: group ? speaker!.personality : contact.personality,
      nowIso,
    }),
  ].filter(Boolean).join("\n\n");
  const messages = insertWorldBookPromptAtDepth<PocketRequestMessage>([{ role: "system", content: systemPrompt }, ...history], placements.atDepth);
  // A request-only invocation keeps proactive generation valid even for an empty
  // conversation. It is never saved or mirrored as a message from the user.
  if (mode === "proactive") messages.push({ role: "user", content: renderPocketPrompt("wechat.initiate", prompts, { task: group ? `请让「${characterName}」决定是否主动在群里发言。` : "请让当前联系人主动发来一条自然的微信消息。" }) });
  return messages;
}
