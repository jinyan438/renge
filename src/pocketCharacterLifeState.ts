import { isRoutineNight } from "./pocketEmotionEngine.ts";
import { pocketDisplayName, pocketId, type PocketContact, type PocketPhoneOwner } from "./pocketPhoneState.ts";

export type PocketScheduleSlotStatus = "planned" | "active" | "done" | "changed";

export type PocketScheduleSlot = {
  id: string;
  startTime: string;
  endTime: string;
  title: string;
  location: string;
  detail: string;
  status?: PocketScheduleSlotStatus;
};

export type PocketDailySchedule = {
  dateKey: string;
  summary?: string;
  slots: PocketScheduleSlot[];
  updatedAt: string;
};

export type PocketLifeTrace =
  | { kind: "chat"; targetId: string; targetName: string; isGroup?: true; preview: string; count: number }
  | { kind: "note"; noteId: string; title: string }
  | { kind: "browser"; entryId: string; query: string }
  | { kind: "moment"; postId: string; preview: string };

export type PocketLifeEpisode = {
  id: string;
  wechatTime: string;
  createdAt: string;
  title: string;
  location: string;
  activity: string;
  story: string;
  mood?: string;
  traces?: PocketLifeTrace[];
};

export type PocketCurrentActivity = {
  status: string;
  location: string;
  updatedAt: string;
};

export type PocketCharacterLife = {
  schedule?: PocketDailySchedule;
  currentActivity?: PocketCurrentActivity;
  episodes: PocketLifeEpisode[];
  lastSimulatedAt?: string;
  lastStoryKey?: string;
};

export const CLOCK_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
export const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_EPISODES = 60;
export const MAX_SLOTS = 12;

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const validIso = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));
const pad = (value: number) => String(value).padStart(2, "0");

export function pocketLifeDateKey(iso: string): string {
  const date = new Date(Number.isFinite(Date.parse(iso)) ? iso : Date.now());
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function pocketLifeClockMinutes(hhmm: string): number | undefined {
  const match = CLOCK_RE.exec(hhmm.trim());
  if (!match) return undefined;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function normalizeClockString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.normalize("NFKC").trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!match) return undefined;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return undefined;
  return `${pad(hour)}:${pad(minute)}`;
}

export function formatClockHHMM(iso: string): string {
  const date = new Date(Number.isFinite(Date.parse(iso)) ? iso : Date.now());
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function normalizeLifeTrace(value: unknown): PocketLifeTrace | undefined {
  if (!isObject(value)) return undefined;
  if (value.kind === "chat" && typeof value.targetId === "string" && value.targetId && typeof value.targetName === "string" && value.targetName.trim()) {
    const count = typeof value.count === "number" && Number.isFinite(value.count) && value.count > 0 ? Math.trunc(value.count) : 1;
    const preview = typeof value.preview === "string" ? value.preview.trim().slice(0, 120) : "";
    return {
      kind: "chat",
      targetId: value.targetId,
      targetName: value.targetName.trim().slice(0, 30),
      ...(value.isGroup === true ? { isGroup: true as const } : {}),
      preview,
      count,
    };
  }
  if (value.kind === "note" && typeof value.noteId === "string" && value.noteId && typeof value.title === "string" && value.title.trim()) {
    return { kind: "note", noteId: value.noteId, title: value.title.trim().slice(0, 80) };
  }
  if (value.kind === "browser" && typeof value.entryId === "string" && value.entryId && typeof value.query === "string" && value.query.trim()) {
    return { kind: "browser", entryId: value.entryId, query: value.query.trim().slice(0, 120) };
  }
  if (value.kind === "moment" && typeof value.postId === "string" && value.postId) {
    const preview = typeof value.preview === "string" ? value.preview.trim().slice(0, 120) : "";
    return { kind: "moment", postId: value.postId, preview };
  }
  return undefined;
}

export function normalizePocketCharacterLife(value: unknown): PocketCharacterLife | undefined {
  if (!isObject(value)) return undefined;

  let schedule: PocketDailySchedule | undefined;
  if (isObject(value.schedule) && typeof value.schedule.dateKey === "string" && DATE_KEY_RE.test(value.schedule.dateKey) && Array.isArray(value.schedule.slots)) {
    const seenSlotIds = new Set<string>();
    const slots: PocketScheduleSlot[] = value.schedule.slots.flatMap(slot => {
      if (!isObject(slot)) return [];
      const startTime = normalizeClockString(slot.startTime);
      const endTime = normalizeClockString(slot.endTime);
      const title = typeof slot.title === "string" ? slot.title.trim().slice(0, 60) : "";
      if (!startTime || !endTime || !title) return [];
      const id = typeof slot.id === "string" && slot.id && !seenSlotIds.has(slot.id) ? slot.id : pocketId();
      seenSlotIds.add(id);
      const status = typeof slot.status === "string" && ["planned", "active", "done", "changed"].includes(slot.status)
        ? slot.status as PocketScheduleSlotStatus
        : undefined;
      return [{
        id,
        startTime,
        endTime,
        title,
        location: typeof slot.location === "string" ? slot.location.trim().slice(0, 60) : "",
        detail: typeof slot.detail === "string" ? slot.detail.trim().slice(0, 160) : "",
        ...(status ? { status } : {}),
      }];
    }).slice(0, MAX_SLOTS);
    if (slots.length) {
      const summary = typeof value.schedule.summary === "string" && value.schedule.summary.trim()
        ? value.schedule.summary.trim().slice(0, 120)
        : undefined;
      schedule = {
        dateKey: value.schedule.dateKey,
        ...(summary ? { summary } : {}),
        slots,
        updatedAt: validIso(value.schedule.updatedAt) ? value.schedule.updatedAt : "",
      };
    }
  }

  let currentActivity: PocketCurrentActivity | undefined;
  if (isObject(value.currentActivity) && typeof value.currentActivity.status === "string" && value.currentActivity.status.trim()) {
    currentActivity = {
      status: value.currentActivity.status.trim().slice(0, 80),
      location: typeof value.currentActivity.location === "string" ? value.currentActivity.location.trim().slice(0, 60) : "",
      updatedAt: validIso(value.currentActivity.updatedAt) ? value.currentActivity.updatedAt : "",
    };
  }

  const seenEpisodeIds = new Set<string>();
  const episodes: PocketLifeEpisode[] = (Array.isArray(value.episodes) ? value.episodes : []).flatMap(item => {
    if (!isObject(item) || typeof item.id !== "string" || !item.id || seenEpisodeIds.has(item.id)) return [];
    const title = typeof item.title === "string" ? item.title.trim().slice(0, 80) : "";
    const story = typeof item.story === "string" ? item.story.trim().slice(0, 1200) : "";
    if (!title && !story) return [];
    seenEpisodeIds.add(item.id);
    const traces = (Array.isArray(item.traces) ? item.traces : [])
      .map(normalizeLifeTrace)
      .filter((trace): trace is PocketLifeTrace => !!trace)
      .slice(0, 12);
    const mood = typeof item.mood === "string" && item.mood.trim() ? item.mood.trim().slice(0, 30) : undefined;
    const wechatTime = validIso(item.wechatTime) ? item.wechatTime : (validIso(item.createdAt) ? item.createdAt : "");
    return [{
      id: item.id,
      wechatTime,
      createdAt: typeof item.createdAt === "string" ? item.createdAt : wechatTime,
      title: title || "日常片段",
      location: typeof item.location === "string" ? item.location.trim().slice(0, 60) : "",
      activity: typeof item.activity === "string" ? item.activity.trim().slice(0, 80) : "",
      story: story || title,
      ...(mood ? { mood } : {}),
      ...(traces.length ? { traces } : {}),
    }];
  }).slice(-MAX_EPISODES);

  const lastSimulatedAt = validIso(value.lastSimulatedAt) ? value.lastSimulatedAt : undefined;
  const lastStoryKey = typeof value.lastStoryKey === "string" && value.lastStoryKey ? value.lastStoryKey : undefined;

  if (!schedule && !currentActivity && !episodes.length && !lastSimulatedAt) return undefined;
  return {
    ...(schedule ? { schedule } : {}),
    ...(currentActivity ? { currentActivity } : {}),
    episodes,
    ...(lastSimulatedAt ? { lastSimulatedAt } : {}),
    ...(lastStoryKey ? { lastStoryKey } : {}),
  };
}

export const pocketLifeContextId = (ownerId: string) => `life:${ownerId}`;

export function pocketLifeEpisodeContent(episode: Pick<PocketLifeEpisode, "title" | "location" | "activity" | "story">): string {
  const header = `${episode.title}${episode.location ? ` @${episode.location}` : ""}`;
  const stateLine = episode.activity && episode.activity !== episode.title ? `状态：${episode.activity}\n` : "";
  return `${header}\n${stateLine}${episode.story}`.trim();
}

export function pocketLifeConversation(owner: PocketPhoneOwner, life?: PocketCharacterLife): PocketContact {
  const episodes = life?.episodes || [];
  return {
    id: pocketLifeContextId(owner.id),
    name: owner.name,
    nickname: owner.nickname,
    ...(owner.gender ? { gender: owner.gender } : {}),
    avatar: owner.avatar,
    personality: owner.personality,
    sourceCharacterCardId: owner.sourceCharacterCardId,
    phoneOwner: owner,
    app: "life",
    greeting: "",
    sourceLabel: "日常",
    createdAt: episodes[0]?.createdAt || "",
    contextCharacterCardIds: owner.sourceCharacterCardId ? [owner.sourceCharacterCardId] : [],
    messages: episodes.map(episode => ({
      id: episode.id,
      role: "assistant",
      content: pocketLifeEpisodeContent(episode),
      createdAt: episode.createdAt,
      ...(episode.wechatTime && Number.isFinite(Date.parse(episode.wechatTime)) ? { wechatTime: episode.wechatTime } : {}),
    })),
  };
}

export function applyPocketLifeChanges(
  life: PocketCharacterLife | undefined,
  changes: { messageId: string; content: string | null }[],
): PocketCharacterLife | undefined {
  if (!life || !changes.length) return life;
  const byId = new Map(changes.map(change => [change.messageId, change.content]));
  let changed = false;
  const episodes = life.episodes.flatMap(episode => {
    const current = pocketLifeEpisodeContent(episode);
    if (!byId.has(episode.id) || byId.get(episode.id) === current) return [episode];
    changed = true;
    const replacement = byId.get(episode.id);
    if (replacement == null || !replacement.trim()) return [];
    const lines = replacement.replace(/\r\n?/g, "\n").split("\n");
    const firstLine = (lines[0] || "").trim();
    const atIndex = firstLine.lastIndexOf(" @");
    const title = (atIndex > 0 ? firstLine.slice(0, atIndex) : firstLine).trim().slice(0, 80) || episode.title;
    const location = atIndex > 0 ? firstLine.slice(atIndex + 2).trim().slice(0, 60) : episode.location;
    let bodyStart = 1;
    let activity = episode.activity;
    if ((lines[1] || "").trim().startsWith("状态：")) {
      activity = lines[1].trim().slice(3).trim().slice(0, 80);
      bodyStart = 2;
    }
    const story = lines.slice(bodyStart).join("\n").trim().slice(0, 1200) || title;
    return [{ ...episode, title, location, activity, story }];
  });
  if (!changed) return life;
  return normalizePocketCharacterLife({ ...life, episodes });
}

export function resolvePocketScheduleSlots(
  schedule: PocketDailySchedule | undefined,
  nowIso: string,
): Array<PocketScheduleSlot & { resolvedStatus: PocketScheduleSlotStatus }> {
  if (!schedule?.slots.length) return [];
  const sameDay = schedule.dateKey === pocketLifeDateKey(nowIso);
  const date = new Date(Number.isFinite(Date.parse(nowIso)) ? nowIso : Date.now());
  const nowMinutes = date.getHours() * 60 + date.getMinutes();

  return schedule.slots.map(slot => {
    if (slot.status === "changed") return { ...slot, resolvedStatus: "changed" as const };
    if (!sameDay) return { ...slot, resolvedStatus: slot.status || "planned" };
    const start = pocketLifeClockMinutes(slot.startTime);
    const end = pocketLifeClockMinutes(slot.endTime);
    if (start === undefined || end === undefined) return { ...slot, resolvedStatus: slot.status || "planned" };
    const spansMidnight = end < start;
    const isDone = spansMidnight ? false : nowMinutes >= end;
    const isActive = spansMidnight
      ? (nowMinutes >= start || nowMinutes < end)
      : (nowMinutes >= start && nowMinutes < end);
    return {
      ...slot,
      resolvedStatus: isDone ? "done" as const : isActive ? "active" as const : "planned" as const,
    };
  });
}

export function resolvePocketCurrentLifeStatus(
  life: PocketCharacterLife | undefined,
  nowIso: string,
  sleepTime?: string,
  wakeTime?: string,
): { status: string; location: string; mood?: string; sleeping: boolean } | undefined {
  const nowMs = Date.parse(nowIso);
  const date = new Date(Number.isFinite(nowMs) ? nowMs : Date.now());
  const todayKey = pocketLifeDateKey(nowIso);
  const latestEpisode = life?.episodes.at(-1);
  const latestEpisodeMs = latestEpisode ? Date.parse(latestEpisode.wechatTime || latestEpisode.createdAt) : NaN;
  const recentEpisode = Number.isFinite(latestEpisodeMs) && Number.isFinite(nowMs)
    && nowMs >= latestEpisodeMs && nowMs - latestEpisodeMs <= 45 * 60_000;

  if (isRoutineNight(date, sleepTime, wakeTime) && !recentEpisode) {
    return { status: "睡眠休息中", location: "卧室", sleeping: true };
  }

  if (life?.currentActivity?.status && (!life.currentActivity.updatedAt || pocketLifeDateKey(life.currentActivity.updatedAt) === todayKey)) {
    return {
      status: life.currentActivity.status,
      location: life.currentActivity.location,
      ...(latestEpisode && pocketLifeDateKey(latestEpisode.wechatTime) === todayKey && latestEpisode.mood ? { mood: latestEpisode.mood } : {}),
      sleeping: false,
    };
  }

  const activeSlot = resolvePocketScheduleSlots(life?.schedule, nowIso).find(slot => slot.resolvedStatus === "active");
  if (activeSlot && life?.schedule?.dateKey === todayKey) {
    return {
      status: activeSlot.title,
      location: activeSlot.location,
      sleeping: false,
    };
  }

  if (latestEpisode && pocketLifeDateKey(latestEpisode.wechatTime || latestEpisode.createdAt) === todayKey) {
    return {
      status: latestEpisode.activity || latestEpisode.title,
      location: latestEpisode.location,
      ...(latestEpisode.mood ? { mood: latestEpisode.mood } : {}),
      sleeping: false,
    };
  }

  if (life?.currentActivity?.status) {
    return {
      status: life.currentActivity.status,
      location: life.currentActivity.location,
      sleeping: false,
    };
  }

  return undefined;
}

export function formatPocketCharacterLifePromptContext(
  owner: { name: string; nickname?: string },
  life: PocketCharacterLife | undefined,
  nowIso: string,
  sleepTime?: string,
  wakeTime?: string,
): string {
  if (!life) return "";
  const status = resolvePocketCurrentLifeStatus(life, nowIso, sleepTime, wakeTime);
  const todayKey = pocketLifeDateKey(nowIso);
  const resolvedSlots = life.schedule?.dateKey === todayKey
    ? resolvePocketScheduleSlots(life.schedule, nowIso).slice(0, 7)
    : [];
  const todayEpisodes = life.episodes
    .filter(episode => pocketLifeDateKey(episode.wechatTime || episode.createdAt) === todayKey)
    .slice(-3);

  const lines: string[] = [`【${pocketDisplayName(owner)}今日日程与此刻动态（仅本人知晓）】`];
  if (status) {
    const statusLabel = status.sleeping ? "睡眠休息中" : status.status;
    lines.push(`此刻状态：${status.location ? `${status.location} · ` : ""}${statusLabel}${status.mood ? `（心境：${status.mood}）` : ""}`);
  }
  if (resolvedSlots.length) {
    const statusText: Record<PocketScheduleSlotStatus, string> = {
      done: "已完成",
      active: "进行中",
      planned: "待进行",
      changed: "临时变动",
    };
    lines.push("今日作息表：");
    for (const slot of resolvedSlots) {
      lines.push(`- ${slot.startTime}-${slot.endTime} [${statusText[slot.resolvedStatus]}] ${slot.title}${slot.location ? `（${slot.location}）` : ""}${slot.detail ? `：${slot.detail}` : ""}`);
    }
  }
  if (todayEpisodes.length) {
    lines.push("今日已发生的侧剧情：");
    for (const ep of todayEpisodes) {
      lines.push(`- ${formatClockHHMM(ep.wechatTime || ep.createdAt)} ${ep.title}${ep.location ? ` @${ep.location}` : ""}：${ep.story}`);
    }
  }
  if (lines.length === 1) return "";
  lines.push("请结合手头忙碌或空闲状态自然聊天与反应；以上信息只有你本人知晓，除非你在对话中主动提及，否则对方并不知情。");
  return lines.join("\n");
}

export function formatPocketMainStoryLifeContext(
  owner: { name: string; nickname?: string },
  life: PocketCharacterLife | undefined,
  nowIso: string,
  sleepTime?: string,
  wakeTime?: string,
): string {
  if (!life) return "";
  const status = resolvePocketCurrentLifeStatus(life, nowIso, sleepTime, wakeTime);
  const todayKey = pocketLifeDateKey(nowIso);
  const recent = life.episodes
    .filter(episode => pocketLifeDateKey(episode.wechatTime || episode.createdAt) === todayKey)
    .slice(-2);
  if (!status && !recent.length) return "";
  const parts: string[] = [];
  if (status) {
    parts.push(`当前生活状态：${status.location ? `${status.location} · ` : ""}${status.status}${status.mood ? `（心境：${status.mood}）` : ""}`);
  }
  if (recent.length) {
    parts.push(`今日侧剧情：${recent.map(ep => `${formatClockHHMM(ep.wechatTime || ep.createdAt)}「${ep.title}」${ep.story.slice(0, 120)}`).join("；")}`);
  }
  return `（${pocketDisplayName(owner)}的自主日常）${parts.join("｜")}`;
}

export function resolveWindowIso(timeHint: unknown, ratio: number, fromIso: string, toIso: string): string {
  const fromMs = Date.parse(fromIso);
  const toMs = Date.parse(toIso);
  const safeFrom = Number.isFinite(fromMs) ? fromMs : Date.now();
  const safeTo = Number.isFinite(toMs) && toMs >= safeFrom ? toMs : safeFrom;
  const fallbackMs = Math.round(safeFrom + (safeTo - safeFrom) * Math.max(0, Math.min(1, ratio)));

  if (typeof timeHint === "string" && timeHint.trim()) {
    const trimmed = timeHint.trim();
    if (CLOCK_RE.test(trimmed)) {
      const [hour, minute] = trimmed.split(":").map(Number);
      const startDate = new Date(safeFrom);
      const endDate = new Date(safeTo);
      const candidates: number[] = [];
      const cursor = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
      const endDay = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate()).getTime();
      let guard = 0;
      while (cursor.getTime() <= endDay && guard < 14) {
        const candidate = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate(), hour, minute, 0, 0).getTime();
        if (candidate >= safeFrom && candidate <= safeTo) candidates.push(candidate);
        cursor.setDate(cursor.getDate() + 1);
        guard += 1;
      }
      if (candidates.length) {
        const target = fallbackMs;
        let best = candidates[0];
        for (const c of candidates) {
          if (Math.abs(c - target) < Math.abs(best - target)) best = c;
        }
        return new Date(best).toISOString();
      }
    } else if (Number.isFinite(Date.parse(trimmed))) {
      const parsed = Date.parse(trimmed);
      return new Date(Math.max(safeFrom, Math.min(safeTo, parsed))).toISOString();
    }
  }
  return new Date(fallbackMs).toISOString();
}
