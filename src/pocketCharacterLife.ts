import { createInitialPocketEmotionProfile, effectiveEmotionProfileForGender, effectivePocketPersonality, finalizePocketEmotionTurn, isRoutineNight } from "./pocketEmotionEngine.ts";
import { makePocketBrowserEntry } from "./pocketBrowserState.ts";
import { stripIdentityFromName } from "./pocketFriendGeneration.ts";
import { makePocketMoment, pocketMomentActors, type MomentVisibility } from "./pocketMomentsState.ts";
import { makePocketNote } from "./pocketNotesState.ts";
import { requestPocketReply, resolvePocketModel, type PocketProvider } from "./pocketPhoneChat.ts";
import type { PocketConversationBuilder } from "./pocketPhoneContext.ts";
import { makePocketGroup, pocketGroupMember } from "./pocketPhoneGroup.ts";
import { extractPocketJsonCandidates, parsePocketHormoneFields, parsePocketSemanticEmotionDelta, pocketHormoneUpdatePrompt, type PocketInnerState } from "./pocketPhoneInner.ts";
import { loadGlobalPocketPrompts } from "./pocketPhonePromptStorage.ts";
import { renderPocketPrompt, type PocketPromptOverrides } from "./pocketPhonePrompts.ts";
import { abortPocketTask, commitPocketRootState, getPocketSessionRuntime, runPocketTask, setPocketRuntimeError } from "./pocketPhoneRuntime.ts";
import { generatePocketUid, makePocketContact, normalizePocketAge, normalizePocketBirthday, normalizePocketSignature, normalizePocketZodiac, pickPocketAvatarForGender, pocketDisplayName, pocketGenderLabel, pocketId, pocketStorageKey, POCKET_FEMALE_AVATARS, POCKET_MALE_AVATARS, resolvePocketGender, type PocketCharacterPhone, type PocketContact, type PocketGroupMember, type PocketMessage, type PocketRequestMessage, type PocketState } from "./pocketPhoneState.ts";
import { readPocketSessionState } from "./pocketPhoneStorage.ts";
import { ensurePocketWechatClock, formatPocketWechatTime, pocketWechatNow, pocketWechatTimePrompt, type PocketWechatClock } from "./pocketWechatClock.ts";
import type { PocketPhoneUser } from "./pocketCharacterPhone.ts";
import {
  MAX_EPISODES,
  MAX_SLOTS,
  normalizeClockString,
  pocketLifeDateKey,
  pocketLifeConversation,
  resolveWindowIso,
  type PocketCharacterLife,
  type PocketLifeEpisode,
  type PocketLifeTrace,
  type PocketScheduleSlot,
  type PocketScheduleSlotStatus,
} from "./pocketCharacterLifeState.ts";

export * from "./pocketCharacterLifeState.ts";

export class PocketLifeFormatError extends Error {}

export type PocketLifeHost = {
  sessionId: string;
  providers: PocketProvider[];
  activeProviderId: string;
  userProfile: PocketPhoneUser;
  onBuildConversation: PocketConversationBuilder;
};

const DEFAULT_LIFE_INTERVAL_MIN = 60;
const ADVANCE_MIN_GAP_MIN = 45;

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const validIso = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));
const identity = (name: string) => name.normalize("NFKC").trim().toLocaleLowerCase();

function daySegment(iso: string): string {
  const hour = new Date(Number.isFinite(Date.parse(iso)) ? iso : Date.now()).getHours();
  if (hour < 6) return "late-night";
  if (hour < 9) return "early-morning";
  if (hour < 12) return "morning";
  if (hour < 14) return "noon";
  if (hour < 18) return "afternoon";
  if (hour < 21) return "evening";
  return "night";
}

export function pocketCharacterLifeGenerationPrompt(
  owner: PocketContact,
  view: PocketState,
  life: PocketCharacterLife | undefined,
  userNames: string[],
  options: { fromIso: string; nowIso: string; prompts?: PocketPromptOverrides },
): string {
  const { fromIso, nowIso, prompts } = options;
  const elapsedMin = Math.max(0, Math.round((Date.parse(nowIso) - Date.parse(fromIso)) / 60_000));
  const gender = pocketGenderLabel(resolvePocketGender(owner.gender, owner.personality, owner.avatar));
  const todayKey = pocketLifeDateKey(nowIso);
  const existingSchedule = life?.schedule?.dateKey === todayKey
    ? JSON.stringify({ summary: life.schedule.summary, slots: life.schedule.slots })
    : "今日尚未生成，请生成 5~7 段覆盖起床至入睡的完整作息表";
  const episodeCountHint = elapsedMin >= 240 ? "请生成 2 至 4 条连贯的侧剧情 episodes，覆盖本窗口内的关键时段。" : elapsedMin >= 90 ? "请生成 1 至 3 条具体的侧剧情 episodes。" : "请生成 1 至 2 条当下鲜活的侧剧情 episodes。";
  const episodeGuide = `时间跨度约 ${elapsedMin} 分钟。${episodeCountHint}`;
  const recentEpisodes = JSON.stringify((life?.episodes || []).slice(-6).map(ep => ({
    time: formatPocketWechatTime(ep.wechatTime || ep.createdAt),
    title: ep.title,
    location: ep.location,
    story: ep.story,
  })));
  const contacts = JSON.stringify(view.contacts.filter(contact => !contact.syncedOwnerId).map(contact => ({
    id: contact.id,
    name: contact.name,
    nickname: contact.nickname,
    gender: pocketGenderLabel(resolvePocketGender(contact.gender, contact.personality, contact.avatar)),
    personality: contact.personality,
    recent: contact.messages.slice(-4).map(m => ({ from: m.role === "user" ? "ta" : "them", text: m.content })),
  })));
  const groups = JSON.stringify(view.groups.map(group => ({
    id: group.id,
    name: group.name,
    members: group.members.map(m => ({ id: m.id, name: m.name, nickname: m.nickname, personality: m.personality })),
    recent: group.messages.slice(-4).map(m => ({ from: m.role === "user" ? "ta" : "them", name: m.speaker?.name, text: m.content })),
  })));
  const notes = JSON.stringify((view.notes || []).slice(-6).map(n => ({ title: n.title, body: n.body.slice(0, 120) })));
  const searches = JSON.stringify((view.browserHistory || []).slice(-6).map(s => ({ query: s.query, note: s.note })));
  const timeWindow = `${formatPocketWechatTime(fromIso)} → ${formatPocketWechatTime(nowIso)}`;

  return renderPocketPrompt("life.task", prompts, {
    char: owner.name,
    gender,
    timeWindow,
    nowTime: formatPocketWechatTime(nowIso),
    episodeGuide,
    existingSchedule,
    recentEpisodes,
    userNames: JSON.stringify(userNames.filter(Boolean)),
    contacts,
    groups,
    notes,
    searches,
    hormones: pocketHormoneUpdatePrompt(owner.innerState, prompts),
    femaleAvatarCount: POCKET_FEMALE_AVATARS.length,
    maleAvatarCount: POCKET_MALE_AVATARS.length,
  });
}

function parseLifePayload(raw: string): Record<string, unknown> {
  const candidates = extractPocketJsonCandidates(raw);
  for (const candidate of candidates) {
    if (!isObject(candidate)) continue;
    const hasEpisodes = Array.isArray(candidate.episodes) && candidate.episodes.length > 0;
    const hasSchedule = Array.isArray(candidate.schedule) && candidate.schedule.length > 0;
    if (hasEpisodes || hasSchedule) return candidate;
  }
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (isObject(parsed) && (Array.isArray(parsed.episodes) && parsed.episodes.length > 0 || Array.isArray(parsed.schedule) && parsed.schedule.length > 0)) {
      return parsed;
    }
  } catch { /* Throw format error below. */ }
  throw new PocketLifeFormatError("角色日常生成格式有误，请重试。");
}

function assignStaggeredTimestamps(startIso: string, count: number, capIso: string): string[] {
  const startMs = Date.parse(startIso);
  const capMs = Date.parse(capIso);
  if (!Number.isFinite(startMs) || count <= 0) return [];
  const safeCap = Number.isFinite(capMs) && capMs >= startMs ? capMs : startMs;
  const maxStep = count > 1 ? Math.min(60_000, Math.floor((safeCap - startMs) / (count - 1))) : 0;
  const step = Math.max(0, maxStep);
  return Array.from({ length: count }, (_, idx) => new Date(Math.min(safeCap, startMs + idx * step)).toISOString());
}

export function applyPocketCharacterLifeGeneration(
  view: PocketState,
  raw: string,
  options: {
    owner: PocketContact;
    userNames: string[];
    fromIso: string;
    nowIso: string;
    storyKey?: string;
    rootMoments?: PocketState["moments"];
    userProfile?: PocketPhoneUser;
    rootForMomentActors?: PocketState;
  },
): {
  nextView: PocketState;
  updatedOwnerInnerState?: PocketInnerState;
  addedEpisodes: PocketLifeEpisode[];
  traces: PocketLifeTrace[];
} {
  const { owner, userNames, fromIso, nowIso, storyKey } = options;
  const data = parseLifePayload(raw);
  const createdAt = new Date().toISOString();
  const todayKey = pocketLifeDateKey(nowIso);
  const previousLife = view.life || { episodes: [] };

  const excludedUsers = new Set(
    [...userNames, "我", "用户", "user", "{{user}}", ...view.contacts.filter(c => c.syncedOwnerId).flatMap(c => [c.name, c.nickname || ""])]
      .filter(Boolean)
      .map(identity),
  );
  const ownerNames = new Set([owner.name, owner.nickname || "", "{{char}}"].filter(Boolean).map(identity));
  const excluded = new Set([...excludedUsers, ...ownerNames]);

  // 1. Schedule
  let schedule = previousLife.schedule;
  if (Array.isArray(data.schedule) && data.schedule.length) {
    const slots: PocketScheduleSlot[] = data.schedule.flatMap(rawSlot => {
      if (!isObject(rawSlot)) return [];
      const startTime = normalizeClockString(rawSlot.startTime);
      const endTime = normalizeClockString(rawSlot.endTime);
      const title = typeof rawSlot.title === "string" ? rawSlot.title.trim().slice(0, 60) : "";
      if (!startTime || !endTime || !title) return [];
      const status = typeof rawSlot.status === "string" && ["planned", "active", "done", "changed"].includes(rawSlot.status)
        ? rawSlot.status as PocketScheduleSlotStatus
        : undefined;
      return [{
        id: pocketId(),
        startTime,
        endTime,
        title,
        location: typeof rawSlot.location === "string" ? rawSlot.location.trim().slice(0, 60) : "",
        detail: typeof rawSlot.detail === "string" ? rawSlot.detail.trim().slice(0, 160) : "",
        ...(status === "changed" ? { status } : {}),
      }];
    }).slice(0, MAX_SLOTS);
    if (slots.length) {
      const summary = typeof data.scheduleSummary === "string" && data.scheduleSummary.trim()
        ? data.scheduleSummary.trim().slice(0, 120)
        : (previousLife.schedule?.dateKey === todayKey ? previousLife.schedule.summary : undefined);
      schedule = {
        dateKey: todayKey,
        ...(summary ? { summary } : {}),
        slots,
        updatedAt: nowIso,
      };
    }
  }

  // 2. Episodes
  const rawEpisodes = Array.isArray(data.episodes) ? data.episodes.slice(0, 5) : [];
  const addedEpisodes: PocketLifeEpisode[] = rawEpisodes.flatMap((rawEp, index) => {
    if (!isObject(rawEp)) return [];
    const title = typeof rawEp.title === "string" ? rawEp.title.trim().slice(0, 80) : "";
    const story = typeof rawEp.story === "string" ? rawEp.story.trim().slice(0, 1200) : "";
    if (!title && !story) return [];
    const ratio = rawEpisodes.length > 1 ? (index + 0.5) / rawEpisodes.length : 0.7;
    const wechatTime = resolveWindowIso(rawEp.time, ratio, fromIso, nowIso);
    const mood = typeof rawEp.mood === "string" && rawEp.mood.trim() ? rawEp.mood.trim().slice(0, 30) : undefined;
    return [{
      id: pocketId(),
      wechatTime,
      createdAt,
      title: title || "日常片段",
      location: typeof rawEp.location === "string" ? rawEp.location.trim().slice(0, 60) : "",
      activity: typeof rawEp.activity === "string" ? rawEp.activity.trim().slice(0, 80) : (title || ""),
      story: story || title,
      ...(mood ? { mood } : {}),
    }];
  }).sort((a, b) => Date.parse(a.wechatTime) - Date.parse(b.wechatTime));

  // 3. Current activity
  let currentActivity = previousLife.currentActivity;
  if (isObject(data.currentActivity) && typeof data.currentActivity.status === "string" && data.currentActivity.status.trim()) {
    currentActivity = {
      status: data.currentActivity.status.trim().slice(0, 80),
      location: typeof data.currentActivity.location === "string" ? data.currentActivity.location.trim().slice(0, 60) : "",
      updatedAt: nowIso,
    };
  } else if (addedEpisodes.length) {
    const last = addedEpisodes.at(-1)!;
    currentActivity = {
      status: last.activity || last.title,
      location: last.location,
      updatedAt: nowIso,
    };
  }

  // 4. Phone footprints (contacts, groups, notes, searches, moment)
  const phoneData = isObject(data.phone) ? data.phone : {};
  const usedUids = new Set<string>();
  if (owner.uid) usedUids.add(owner.uid);
  for (const person of view.contacts) if (person.uid) usedUids.add(person.uid);
  for (const group of view.groups) for (const member of group.members) if (member.uid) usedUids.add(member.uid);

  const traceEntries: Array<{ wechatTime: string; trace: PocketLifeTrace }> = [];
  const contacts = [...view.contacts];
  const groups = [...view.groups];
  let notes = [...(view.notes || [])];
  let browserHistory = [...(view.browserHistory || [])];
  let moments = [...(view.moments || [])];

  // Contacts & private chats
  const rawContacts = Array.isArray(phoneData.contacts) ? phoneData.contacts.slice(0, 6) : [];
  for (let cIndex = 0; cIndex < rawContacts.length; cIndex += 1) {
    const entry = rawContacts[cIndex];
    if (!isObject(entry)) continue;
    const rawName = typeof entry.name === "string" ? entry.name : "";
    const strippedName = stripIdentityFromName(rawName);
    const name = strippedName.name.slice(0, 30);
    if (!name) continue;
    const strippedNick = typeof entry.nickname === "string" ? stripIdentityFromName(entry.nickname) : undefined;
    const nickname = strippedNick ? strippedNick.name.slice(0, 30) : "";
    if (excluded.has(identity(name)) || (nickname && excluded.has(identity(nickname)))) continue;

    const existingIndex = typeof entry.id === "string" && entry.id
      ? contacts.findIndex(c => !c.syncedOwnerId && c.id === entry.id)
      : contacts.findIndex(c => !c.syncedOwnerId && [c.name, c.nickname || ""].some(v => identity(v) === identity(name)));

    const rawMessages = Array.isArray(entry.messages) ? entry.messages.slice(0, 12) : [];
    const baseTime = resolveWindowIso(entry.time, (cIndex + 0.5) / Math.max(1, rawContacts.length), fromIso, nowIso);
    const validRawMsgs = rawMessages.filter((item): item is { from: "ta" | "them"; text: string } => (
      isObject(item) && (item.from === "ta" || item.from === "them") && typeof item.text === "string" && !!item.text.trim()
    ));
    const timestamps = assignStaggeredTimestamps(baseTime, validRawMsgs.length, nowIso);
    const newMessages: PocketMessage[] = validRawMsgs.map((msg, idx) => ({
      id: pocketId(),
      role: msg.from === "ta" ? "user" as const : "assistant" as const,
      content: msg.text.trim().slice(0, 2000),
      createdAt,
      wechatTime: timestamps[idx],
      generated: true as const,
    }));

    let target: PocketContact;
    if (existingIndex >= 0) {
      target = { ...contacts[existingIndex], messages: [...contacts[existingIndex].messages, ...newMessages] };
      contacts[existingIndex] = target;
    } else {
      let personality = typeof entry.personality === "string" && entry.personality.trim() ? entry.personality.trim() : `${owner.name}的朋友`;
      for (const label of [strippedName.extractedIdentity, strippedNick?.extractedIdentity]) {
        if (label && !personality.includes(label)) personality = `${label}，${personality}`;
      }
      const gender = resolvePocketGender(entry.gender, personality);
      const age = normalizePocketAge(entry.age);
      const birthday = normalizePocketBirthday(entry.birthday);
      const zodiac = normalizePocketZodiac(entry.zodiac, birthday);
      const signature = normalizePocketSignature(entry.signature ?? entry.bio);
      const avatarIndex = typeof entry.avatarIndex === "number" && Number.isInteger(entry.avatarIndex) && entry.avatarIndex >= 1 ? entry.avatarIndex - 1 : cIndex;
      const created = makePocketContact({ name, nickname, gender, age, birthday, zodiac, signature, avatar: pickPocketAvatarForGender(gender, avatarIndex), personality, greeting: "", sourceLabel: `${owner.name}的联系人` });
      const uniqueUid = created.uid && !usedUids.has(created.uid) ? created.uid : generatePocketUid(created.id, usedUids);
      usedUids.add(uniqueUid);
      target = { ...created, uid: uniqueUid, phoneOwner: owner, wechatCreatedAt: baseTime, messages: newMessages };
      contacts.push(target);
    }

    if (newMessages.length) {
      traceEntries.push({
        wechatTime: timestamps.at(-1) || baseTime,
        trace: {
          kind: "chat",
          targetId: target.id,
          targetName: pocketDisplayName(target),
          preview: newMessages.at(-1)!.content.slice(0, 60),
          count: newMessages.length,
        },
      });
    }
  }

  // Groups
  const rawGroups = Array.isArray(phoneData.groups) ? phoneData.groups.slice(0, 3) : [];
  for (let gIndex = 0; gIndex < rawGroups.length; gIndex += 1) {
    const entry = rawGroups[gIndex];
    if (!isObject(entry)) continue;
    const rawGroupName = typeof entry.name === "string" ? entry.name.trim().slice(0, 30) : "";
    const existingIndex = typeof entry.id === "string" && entry.id
      ? groups.findIndex(g => g.id === entry.id)
      : rawGroupName ? groups.findIndex(g => identity(g.name) === identity(rawGroupName)) : -1;
    const existing = existingIndex >= 0 ? groups[existingIndex] : undefined;
    const groupName = existing?.name || rawGroupName;
    if (!groupName) continue;

    const members: PocketGroupMember[] = [...(existing?.members || [])];
    const memberIds = new Set(members.map(m => m.id));
    for (const rawMember of Array.isArray(entry.members) ? entry.members.slice(0, 10) : []) {
      const mObj = typeof rawMember === "string" ? { name: rawMember } : (isObject(rawMember) ? rawMember : null);
      if (!mObj || typeof mObj.name !== "string" || !mObj.name.trim()) continue;
      const strippedMemberName = stripIdentityFromName(mObj.name);
      const memberName = strippedMemberName.name.slice(0, 30);
      const strippedMemberNick = typeof mObj.nickname === "string" ? stripIdentityFromName(mObj.nickname) : undefined;
      const nickname = strippedMemberNick ? strippedMemberNick.name.slice(0, 30) : "";
      if (!memberName || excluded.has(identity(memberName)) || (nickname && excluded.has(identity(nickname)))) continue;

      const people = [...contacts.filter(c => !c.syncedOwnerId), ...groups.flatMap(g => g.members), ...members];
      const known = typeof mObj.id === "string" && mObj.id
        ? people.find(p => p.id === mObj.id)
        : people.find(p => [p.name, p.nickname || ""].some(n => identity(n) === identity(memberName)));
      if (known && (excluded.has(identity(known.name)) || (known.nickname && excluded.has(identity(known.nickname))))) continue;

      let profile: PocketGroupMember;
      if (known) {
        profile = pocketGroupMember(known);
      } else {
        let personality = typeof mObj.personality === "string" && mObj.personality.trim() ? mObj.personality.trim() : `${owner.name}的群友`;
        for (const label of [strippedMemberName.extractedIdentity, strippedMemberNick?.extractedIdentity]) {
          if (label && !personality.includes(label)) personality = `${label}，${personality}`;
        }
        const gender = resolvePocketGender(mObj.gender, personality);
        const age = normalizePocketAge(mObj.age);
        const birthday = normalizePocketBirthday(mObj.birthday);
        const zodiac = normalizePocketZodiac(mObj.zodiac, birthday);
        const signature = normalizePocketSignature(mObj.signature ?? mObj.bio);
        const avatarIndex = typeof mObj.avatarIndex === "number" && Number.isInteger(mObj.avatarIndex) && mObj.avatarIndex >= 1 ? mObj.avatarIndex - 1 : members.length;
        const memberId = pocketId();
        const uid = generatePocketUid(memberId, usedUids);
        usedUids.add(uid);
        profile = {
          id: memberId,
          uid,
          name: memberName,
          gender,
          ...(age !== undefined ? { age } : {}),
          ...(birthday ? { birthday } : {}),
          ...(zodiac ? { zodiac } : {}),
          ...(signature ? { signature } : {}),
          ...(nickname ? { nickname } : {}),
          personality,
          avatar: pickPocketAvatarForGender(gender, avatarIndex),
          emotionProfile: createInitialPocketEmotionProfile(personality, gender, zodiac ? { zodiac } : undefined),
        };
      }
      if (!memberIds.has(profile.id)) {
        memberIds.add(profile.id);
        members.push(profile);
      }
    }
    if (!members.length) continue;

    const baseTime = resolveWindowIso(entry.time, (gIndex + 0.6) / Math.max(1, rawGroups.length), fromIso, nowIso);
    const rawMessages = Array.isArray(entry.messages) ? entry.messages.slice(0, 16) : [];
    const parsedMsgs: Array<{ role: "user" | "assistant"; text: string; speaker?: PocketGroupMember }> = [];
    for (const rawMsg of rawMessages) {
      if (!isObject(rawMsg) || (rawMsg.from !== "ta" && rawMsg.from !== "them") || typeof rawMsg.text !== "string" || !rawMsg.text.trim()) continue;
      if (rawMsg.from === "ta") {
        parsedMsgs.push({ role: "user", text: rawMsg.text.trim().slice(0, 2000) });
      } else {
        const speakerName = typeof rawMsg.name === "string" ? stripIdentityFromName(rawMsg.name).name : "";
        const matches = speakerName ? members.filter(m => [m.name, m.nickname || ""].some(n => identity(n) === identity(speakerName))) : [];
        if (matches.length !== 1) continue;
        parsedMsgs.push({ role: "assistant", text: rawMsg.text.trim().slice(0, 2000), speaker: matches[0] });
      }
    }
    const timestamps = assignStaggeredTimestamps(baseTime, parsedMsgs.length, nowIso);
    const newMessages: PocketMessage[] = parsedMsgs.map((msg, idx) => ({
      id: pocketId(),
      role: msg.role,
      content: msg.text,
      createdAt,
      wechatTime: timestamps[idx],
      generated: true as const,
      ...(msg.speaker ? { speaker: { id: msg.speaker.id, name: pocketDisplayName(msg.speaker), avatar: msg.speaker.avatar } } : {}),
    }));

    const existingMsgs = existing?.messages || [];
    const prevKeys = new Set(existingMsgs.map(m => JSON.stringify([m.role, m.speaker?.id || "", m.content])));
    const addedMsgs = newMessages.filter(m => {
      const key = JSON.stringify([m.role, m.speaker?.id || "", m.content]);
      if (prevKeys.has(key)) return false;
      prevKeys.add(key);
      return true;
    });
    const mergedMsgs = [...existingMsgs, ...addedMsgs];
    const lastIncoming = mergedMsgs.map(m => m.role).lastIndexOf("assistant");
    const answeredId = (lastIncoming >= 0 ? mergedMsgs.slice(0, lastIncoming).reverse().find(m => m.role === "user")?.id : undefined) || existing?.replyContextMessageId;
    const savedGroup = {
      ...(existing || makePocketGroup(groupName, members, owner.name)),
      members,
      messages: mergedMsgs,
      phoneOwner: owner,
      ...(addedMsgs.length ? { replyContextMessageId: answeredId || "" } : {}),
    };
    if (existing) groups[existingIndex] = savedGroup;
    else groups.push(savedGroup);

    if (addedMsgs.length) {
      traceEntries.push({
        wechatTime: addedMsgs.at(-1)!.wechatTime || baseTime,
        trace: {
          kind: "chat",
          targetId: savedGroup.id,
          targetName: savedGroup.name,
          isGroup: true,
          preview: addedMsgs.at(-1)!.content.slice(0, 60),
          count: addedMsgs.length,
        },
      });
    }
  }

  // Notes
  const seenNoteKeys = new Set(notes.map(n => `${n.title}\n${n.body}`));
  for (const rawNote of Array.isArray(phoneData.notes) ? phoneData.notes.slice(0, 3) : []) {
    if (!isObject(rawNote) || typeof rawNote.title !== "string" || typeof rawNote.body !== "string") continue;
    try {
      const wechatTime = resolveWindowIso(rawNote.time, 0.75, fromIso, nowIso);
      const note = makePocketNote(rawNote.title, rawNote.body, wechatTime);
      const key = `${note.title}\n${note.body}`;
      if (seenNoteKeys.has(key)) continue;
      seenNoteKeys.add(key);
      notes.push(note);
      traceEntries.push({ wechatTime, trace: { kind: "note", noteId: note.id, title: note.title } });
    } catch { /* Skip invalid optional note. */ }
  }

  // Browser searches
  const seenSearchKeys = new Set(browserHistory.map(item => item.query.toLocaleLowerCase()));
  for (const rawSearch of Array.isArray(phoneData.searches) ? phoneData.searches.slice(0, 4) : []) {
    if (!isObject(rawSearch) || typeof rawSearch.query !== "string" || !rawSearch.query.trim()) continue;
    try {
      const wechatTime = resolveWindowIso(rawSearch.time, 0.65, fromIso, nowIso);
      const entry = makePocketBrowserEntry(rawSearch.query, typeof rawSearch.note === "string" ? rawSearch.note : "", wechatTime);
      const key = entry.query.toLocaleLowerCase();
      if (seenSearchKeys.has(key)) continue;
      seenSearchKeys.add(key);
      browserHistory.push(entry);
      traceEntries.push({ wechatTime, trace: { kind: "browser", entryId: entry.id, query: entry.query } });
    } catch { /* Skip invalid optional search entry. */ }
  }

  // Moment (optional, at most 1)
  if (isObject(phoneData.moment) && typeof phoneData.moment.text === "string" && phoneData.moment.text.trim()) {
    const visibility: MomentVisibility = ["public", "private", "part"].includes(String(phoneData.moment.visibility))
      ? String(phoneData.moment.visibility) as MomentVisibility
      : "public";
    const text = phoneData.moment.text.trim().slice(0, 1000);
    const pic = typeof phoneData.moment.pic === "string" ? phoneData.moment.pic.trim().slice(0, 400) : "";
    const location = typeof phoneData.moment.location === "string" ? phoneData.moment.location.trim().slice(0, 80) : "";
    const wechatTime = resolveWindowIso(phoneData.moment.time, 0.85, fromIso, nowIso);
    const dup = moments.some(m => m.author.id === owner.id && m.text === text);
    if (!dup) {
      try {
        const baseRoot = options.rootForMomentActors || { ...view, contacts: [owner] };
        const tempRoot: PocketState = {
          ...baseRoot,
          characterPhones: {
            ...baseRoot.characterPhones,
            [owner.id]: {
              ...(baseRoot.characterPhones?.[owner.id] || { wallet: view.wallet }),
              contacts: contacts.filter(c => !c.syncedOwnerId),
              groups,
              notes,
              browserHistory,
            },
          },
        };
        const circle = pocketMomentActors(tempRoot, owner.id, options.userProfile || { nickname: userNames[0] || "用户", bio: "", avatarImage: "" });
        const safeVis: MomentVisibility = visibility === "part" && !circle.friends.length ? "private" : visibility;
        const post = makePocketMoment(
          circle.viewer,
          { text, pic, images: [], location, visibility: safeVis, visibleTo: safeVis === "part" ? circle.friends.slice(0, 2).map(f => f.id) : [] },
          circle.friends,
          wechatTime,
        );
        moments.push(post);
        traceEntries.push({ wechatTime, trace: { kind: "moment", postId: post.id, preview: text.slice(0, 60) } });
      } catch { /* Skip invalid optional moment. */ }
    }
  }

  // Attach traces to the nearest added episode in time.
  const episodesWithTraces = addedEpisodes.map(ep => ({ ...ep, traces: [...(ep.traces || [])] }));
  if (episodesWithTraces.length && traceEntries.length) {
    for (const item of traceEntries) {
      const targetMs = Date.parse(item.wechatTime);
      let bestIdx = episodesWithTraces.length - 1;
      let bestDiff = Infinity;
      episodesWithTraces.forEach((ep, idx) => {
        const diff = Math.abs(Date.parse(ep.wechatTime) - targetMs);
        if (diff < bestDiff) { bestDiff = diff; bestIdx = idx; }
      });
      episodesWithTraces[bestIdx].traces!.push(item.trace);
    }
  }
  const finalizedAdded = episodesWithTraces.map(ep => ep.traces?.length ? ep : { ...ep, traces: undefined });
  if (!finalizedAdded.length && !schedule) {
    throw new PocketLifeFormatError("角色日常返回缺少有效剧情或日程。");
  }

  // Deduplicate episodes by time+title
  const existingEpisodeKeys = new Set(previousLife.episodes.map(ep => `${pocketLifeDateKey(ep.wechatTime)}:${ep.title}`));
  const uniqueAdded = finalizedAdded.filter(ep => {
    const key = `${pocketLifeDateKey(ep.wechatTime)}:${ep.title}`;
    if (existingEpisodeKeys.has(key)) return false;
    existingEpisodeKeys.add(key);
    return true;
  });

  const nextLife: PocketCharacterLife = {
    ...(schedule ? { schedule } : {}),
    ...(currentActivity ? { currentActivity } : {}),
    episodes: [...previousLife.episodes, ...uniqueAdded].slice(-MAX_EPISODES),
    lastSimulatedAt: nowIso,
    ...(storyKey ? { lastStoryKey: storyKey } : previousLife.lastStoryKey ? { lastStoryKey: previousLife.lastStoryKey } : {}),
  };

  // 5. Hormone & body state update
  let updatedOwnerInnerState: PocketInnerState | undefined;
  const hormones = parsePocketHormoneFields(data.hormones);
  const monologue = typeof data.innerMonologue === "string" ? data.innerMonologue.trim().slice(0, 1600) : "";
  if (hormones && monologue) {
    const delta = parsePocketSemanticEmotionDelta(data);
    const gender = resolvePocketGender(owner.gender, owner.personality, owner.avatar);
    const profile = effectiveEmotionProfileForGender(owner.emotionProfile, gender);
    updatedOwnerInnerState = {
      monologue,
      hormones,
      ...(owner.innerState?.monologue ? { previousHormones: owner.innerState.hormones } : {}),
      emotion: finalizePocketEmotionTurn(owner.innerState?.emotion, hormones, {
        nowIso,
        profile,
        personalityText: owner.personality,
        previousHormones: owner.innerState?.monologue ? owner.innerState.hormones : undefined,
        bodyDelta: delta?.bodyDelta,
        fear: delta?.fear,
        trigger: delta?.trigger,
      }),
      updatedAt: nowIso,
    };
  }

  return {
    nextView: {
      ...view,
      contacts,
      groups,
      notes,
      browserHistory,
      moments,
      life: nextLife,
    },
    updatedOwnerInnerState,
    addedEpisodes: uniqueAdded,
    traces: traceEntries.map(item => item.trace),
  };
}

export function applySleepingLifeState(state: PocketState, ownerId: string, nowIso: string): PocketState {
  const phone = state.characterPhones?.[ownerId];
  const life = phone?.life;
  if (life?.currentActivity?.status === "睡眠休息中" && life.currentActivity.updatedAt === nowIso) return state;
  const nextLife: PocketCharacterLife = {
    ...(life || { episodes: [] }),
    currentActivity: { status: "睡眠休息中", location: "卧室", updatedAt: nowIso },
    lastSimulatedAt: nowIso,
  };
  const nextPhone: PocketCharacterPhone = {
    contacts: phone?.contacts || [],
    groups: phone?.groups || [],
    wallet: phone?.wallet || { balance: 0, bills: [] },
    ...(phone?.favorites ? { favorites: phone.favorites } : {}),
    ...(phone?.notes ? { notes: phone.notes } : {}),
    ...(phone?.browserHistory ? { browserHistory: phone.browserHistory } : {}),
    ...(phone?.userInnerState ? { userInnerState: phone.userInnerState } : {}),
    ...(phone?.userInnerHistory ? { userInnerHistory: phone.userInnerHistory } : {}),
    life: nextLife,
  };
  return {
    ...state,
    characterPhones: { ...state.characterPhones, [ownerId]: nextPhone },
  };
}

export function characterLifePriority(
  contact: PocketContact,
  phone: PocketCharacterPhone | undefined,
  _clock: PocketWechatClock,
  nowIso: string,
  minGapMin = ADVANCE_MIN_GAP_MIN,
): { priority: number; fromIso: string; elapsedMin: number; sleepingOnly: boolean } {
  if (contact.app || contact.syncedOwnerId) {
    return { priority: 0, fromIso: nowIso, elapsedMin: 0, sleepingOnly: false };
  }
  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(nowMs)) return { priority: 0, fromIso: nowIso, elapsedMin: 0, sleepingOnly: false };

  const lastSim = phone?.life?.lastSimulatedAt;
  const lastSimMs = lastSim ? Date.parse(lastSim) : NaN;
  let fromMs: number;
  if (Number.isFinite(lastSimMs) && lastSimMs <= nowMs) {
    fromMs = lastSimMs;
  } else if (Number.isFinite(lastSimMs) && lastSimMs > nowMs) {
    // Clock jumped backward; anchor to 2h before now (clamped to start of today).
    const startOfDay = new Date(nowMs);
    startOfDay.setHours(0, 0, 0, 0);
    fromMs = Math.max(startOfDay.getTime(), nowMs - 2 * 3600_000);
  } else {
    const lastChat = contact.messages.at(-1)?.wechatTime || contact.wechatCreatedAt;
    const lastChatMs = lastChat ? Date.parse(lastChat) : NaN;
    fromMs = Number.isFinite(lastChatMs) && lastChatMs <= nowMs
      ? Math.max(nowMs - 3 * 3600_000, lastChatMs - 90 * 60_000)
      : nowMs - 2 * 3600_000;
  }
  const fromIso = new Date(Math.min(fromMs, nowMs)).toISOString();
  const elapsedMin = Math.max(0, (nowMs - Date.parse(fromIso)) / 60_000);

  const gender = resolvePocketGender(contact.gender, contact.personality, contact.avatar);
  const { sleepTime, wakeTime } = effectivePocketPersonality(effectiveEmotionProfileForGender(contact.emotionProfile, gender), contact.personality);
  const midMs = (Date.parse(fromIso) + nowMs) / 2;
  const sleepingOnly = elapsedMin > 0 && elapsedMin < 10 * 60
    && isRoutineNight(new Date(fromIso), sleepTime, wakeTime)
    && isRoutineNight(new Date(midMs), sleepTime, wakeTime)
    && isRoutineNight(new Date(nowMs), sleepTime, wakeTime);

  const crossedDay = pocketLifeDateKey(fromIso) !== pocketLifeDateKey(nowIso);
  const crossedSegment = daySegment(fromIso) !== daySegment(nowIso);
  const needsTodaySchedule = phone?.life?.schedule?.dateKey !== pocketLifeDateKey(nowIso);

  if (sleepingOnly) {
    return { priority: 0, fromIso, elapsedMin, sleepingOnly: true };
  }
  if (!crossedDay && !crossedSegment && !needsTodaySchedule && elapsedMin < minGapMin) {
    return { priority: 0, fromIso, elapsedMin, sleepingOnly: false };
  }

  let weight = 1;
  if (contact.sourceCharacterCardId) weight += 1.2;
  if (contact.messages.length) weight += 0.8;
  if (contact.sourceXiaohongshuActorId) weight *= 0.4;
  const priority = (crossedDay ? 4 : crossedSegment ? 2.2 : 1) * weight + Math.min(3, elapsedMin / 180);
  return { priority, fromIso, elapsedMin, sleepingOnly: false };
}

function withClockTime(messages: PocketRequestMessage[], clock: PocketWechatClock, prompts: PocketPromptOverrides, realNow = Date.now()): PocketRequestMessage[] {
  const prompt = pocketWechatTimePrompt(clock, realNow, prompts);
  return messages[0]?.role === "system"
    ? [{ ...messages[0], content: `${messages[0].content}\n\n${prompt}` }, ...messages.slice(1)]
    : [{ role: "system", content: prompt }, ...messages];
}

export async function runSinglePocketCharacterLife(
  host: PocketLifeHost,
  ownerId: string,
  signal: AbortSignal,
  options: { fromIso?: string; storyKey?: string; prompts?: PocketPromptOverrides; manual?: boolean } = {},
): Promise<boolean> {
  const root = ensurePocketWechatClock(readPocketSessionState(host.sessionId));
  const owner = root.contacts.find(c => c.id === ownerId);
  if (!owner || owner.app || owner.syncedOwnerId) return false;
  const { provider, modelId } = resolvePocketModel(host.providers, host.activeProviderId, root.settings.providerId, root.settings.modelId);
  if (!provider?.apiBaseUrl.trim() || !modelId.trim()) {
    if (options.manual) setPocketRuntimeError(host.sessionId, `life:${ownerId}`, "先到手机设置选择聊天模型，就可以演绎角色日常啦。");
    return false;
  }

  const clock = root.wechatClock!;
  const nowIso = pocketWechatNow(clock);
  const phone = root.characterPhones?.[ownerId];
  const info = characterLifePriority(owner, phone, clock, nowIso, options.manual ? 0 : ADVANCE_MIN_GAP_MIN);
  const fromIso = options.fromIso && validIso(options.fromIso) ? options.fromIso : info.fromIso;
  const prompts = options.prompts || loadGlobalPocketPrompts(pocketStorageKey(host.sessionId)).prompts;

  const view: PocketState = {
    ...root,
    contacts: [
      { ...owner, syncedOwnerId: owner.id, name: root.settings.nickname.trim() || host.userProfile.nickname.trim() || "小小的我", messages: [] },
      ...(phone?.contacts || []).map(c => ({ ...c, phoneOwner: owner })),
    ],
    groups: (phone?.groups || []).map(g => ({ ...g, phoneOwner: owner })),
    notes: phone?.notes || [],
    browserHistory: phone?.browserHistory || [],
    wallet: phone?.wallet || { balance: 0, bills: [] },
    life: phone?.life,
  };

  const realUser = { nickname: root.settings.nickname.trim() || host.userProfile.nickname, bio: host.userProfile.bio };
  const virtualConversation = pocketLifeConversation(owner, phone?.life);
  const contextMessages = withClockTime(
    host.onBuildConversation(host.sessionId, virtualConversation, realUser, "reply", undefined, [], prompts, nowIso),
    clock,
    prompts,
  );
  const userNames = [host.userProfile.nickname, root.settings.nickname].filter(Boolean);
  const promptBody = pocketCharacterLifeGenerationPrompt(owner, view, phone?.life, userNames, { fromIso, nowIso, prompts });
  const requestMessages: PocketRequestMessage[] = [...contextMessages, { role: "user", content: promptBody }];

  const raw = await requestPocketReply(provider, modelId, requestMessages, signal, 6144);
  signal.throwIfAborted();

  let finalRaw = raw;
  let parsedResult: ReturnType<typeof applyPocketCharacterLifeGeneration> | undefined;
  try {
    parsedResult = applyPocketCharacterLifeGeneration(view, finalRaw, { owner, userNames, fromIso, nowIso, storyKey: options.storyKey, userProfile: host.userProfile, rootForMomentActors: root });
  } catch (error) {
    if (!(error instanceof PocketLifeFormatError)) throw error;
    signal.throwIfAborted();
    finalRaw = await requestPocketReply(
      provider,
      modelId,
      [...requestMessages, { role: "user", content: `上次返回未通过格式检查：${error.message}。请严格重新输出完整合法 JSON 对象（不含解释或 Markdown），保留有效内容并确保包含 episodes 或 schedule。\n待修复返回：${JSON.stringify(raw.slice(0, 4000))}` }],
      signal,
      6144,
    );
    signal.throwIfAborted();
    parsedResult = applyPocketCharacterLifeGeneration(view, finalRaw, { owner, userNames, fromIso, nowIso, storyKey: options.storyKey, userProfile: host.userProfile, rootForMomentActors: root });
  }

  let latestInnerState = parsedResult.updatedOwnerInnerState;
  commitPocketRootState(host.sessionId, (latestView, latestRoot) => {
    const latestOwner = latestRoot.contacts.find(c => c.id === ownerId);
    if (!latestOwner) return latestView;
    const latestApplied = applyPocketCharacterLifeGeneration(latestView, finalRaw, {
      owner: latestOwner,
      userNames: [host.userProfile.nickname, latestRoot.settings.nickname].filter(Boolean),
      fromIso,
      nowIso,
      storyKey: options.storyKey,
      userProfile: host.userProfile,
      rootForMomentActors: latestRoot,
    });
    if (latestApplied.updatedOwnerInnerState) latestInnerState = latestApplied.updatedOwnerInnerState;
    return latestApplied.nextView;
  }, {
    ownerId,
    userProfile: host.userProfile,
    rootTransform: (latestRoot) => {
      if (!latestInnerState) return latestRoot;
      const nextInner = latestInnerState;
      return {
        ...latestRoot,
        contacts: latestRoot.contacts.map(c => c.id === ownerId ? { ...c, innerState: nextInner } : c),
        groups: latestRoot.groups.map(g => ({ ...g, members: g.members.map(m => m.id === ownerId ? { ...m, innerState: nextInner } : m) })),
      };
    },
  });

  return true;
}

export function startPocketCharacterLife(
  host: PocketLifeHost,
  ownerId: string,
  options: { fromIso?: string; storyKey?: string; prompts?: PocketPromptOverrides; manual?: boolean } = {},
): boolean {
  const taskKey = `life:${ownerId}`;
  const runtime = getPocketSessionRuntime(host.sessionId);
  if (runtime.tasks.has(taskKey)) return false;
  setPocketRuntimeError(host.sessionId, taskKey, "");

  return runPocketTask(host.sessionId, taskKey, { ownerId }, async ({ signal }) => {
    const timeout = setTimeout(() => abortPocketTask(host.sessionId, taskKey, new Error("日常推演等待超时，请重试。")), 120_000);
    try {
      await runSinglePocketCharacterLife(host, ownerId, signal, options);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (!signal.aborted || (signal.reason instanceof Error && signal.reason.name !== "AbortError")) {
        setPocketRuntimeError(host.sessionId, taskKey, error instanceof Error ? error.message : "日常推演失败，请重试。");
      }
    } finally {
      clearTimeout(timeout);
    }
  });
}

export function schedulePocketLifeOnTimeAdvance(
  host: PocketLifeHost,
  storyKey: string,
  onComplete?: () => void,
): boolean {
  const state = ensurePocketWechatClock(readPocketSessionState(host.sessionId));
  if (!state.settings.lifeAuto) {
    onComplete?.();
    return false;
  }
  const runtime = getPocketSessionRuntime(host.sessionId);
  if (!storyKey || runtime.lastLifeStoryKey === storyKey) {
    onComplete?.();
    return false;
  }
  runtime.lastLifeStoryKey = storyKey;
  const clock = state.wechatClock!;
  const nowIso = pocketWechatNow(clock);

  // Locally stamp sleeping-only characters without spending API calls.
  const sleepingIds: string[] = [];
  const candidates: Array<{ ownerId: string; priority: number; fromIso: string }> = [];
  for (const contact of state.contacts) {
    const phone = state.characterPhones?.[contact.id];
    const info = characterLifePriority(contact, phone, clock, nowIso, ADVANCE_MIN_GAP_MIN);
    if (info.sleepingOnly) sleepingIds.push(contact.id);
    else if (info.priority > 0 && !runtime.tasks.has(`life:${contact.id}`)) {
      candidates.push({ ownerId: contact.id, priority: info.priority, fromIso: info.fromIso });
    }
  }
  if (sleepingIds.length) {
    commitPocketRootState(host.sessionId, view => view, {
      userProfile: host.userProfile,
      rootTransform: latestRoot => {
        let next = latestRoot;
        for (const id of sleepingIds) next = applySleepingLifeState(next, id, nowIso);
        return next;
      },
    });
  }

  candidates.sort((a, b) => b.priority - a.priority);
  const selected = candidates.slice(0, 2);
  if (!selected.length) {
    onComplete?.();
    return false;
  }

  const started = runPocketTask(host.sessionId, "life:advance", {}, async ({ signal }) => {
    try {
      for (const item of selected) {
        if (signal.aborted) break;
        const latest = readPocketSessionState(host.sessionId);
        if (!latest.settings.lifeAuto) break;
        try {
          await runSinglePocketCharacterLife(host, item.ownerId, signal, { fromIso: item.fromIso, storyKey });
        } catch (error) {
          if (signal.aborted || (error instanceof DOMException && error.name === "AbortError")) break;
        }
      }
    } finally {
      onComplete?.();
    }
  });
  if (!started) {
    onComplete?.();
    return false;
  }
  return true;
}

export function schedulePocketIdleLife(host: PocketLifeHost, realNow = Date.now()): boolean {
  const state = ensurePocketWechatClock(readPocketSessionState(host.sessionId), realNow);
  if (!state.settings.lifeAuto) return false;
  const runtime = getPocketSessionRuntime(host.sessionId);
  if (Array.from(runtime.tasks.keys()).some(key => !key.startsWith("xhs:"))) return false;

  const intervalMin = state.settings.lifeIntervalMin ?? DEFAULT_LIFE_INTERVAL_MIN;
  const intervalMs = intervalMin * 60_000;
  if (runtime.lastIdleLifeAt !== undefined && realNow - runtime.lastIdleLifeAt < intervalMs) return false;

  const clock = state.wechatClock!;
  const nowIso = pocketWechatNow(clock, realNow);
  const sleepingIds: string[] = [];
  let best: { ownerId: string; priority: number; fromIso: string } | undefined;

  for (const contact of state.contacts) {
    const phone = state.characterPhones?.[contact.id];
    const info = characterLifePriority(contact, phone, clock, nowIso, intervalMin);
    if (info.sleepingOnly) sleepingIds.push(contact.id);
    else if (info.priority > 0 && (!best || info.priority > best.priority)) {
      best = { ownerId: contact.id, priority: info.priority, fromIso: info.fromIso };
    }
  }
  if (sleepingIds.length) {
    commitPocketRootState(host.sessionId, view => view, {
      userProfile: host.userProfile,
      rootTransform: latestRoot => {
        let next = latestRoot;
        for (const id of sleepingIds) next = applySleepingLifeState(next, id, nowIso);
        return next;
      },
    });
  }
  if (!best) return false;
  const started = startPocketCharacterLife(host, best.ownerId, { fromIso: best.fromIso });
  if (started) runtime.lastIdleLifeAt = realNow;
  return started;
}
