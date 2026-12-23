import {
  applyEmotionEventsToHormones,
  classifyPocketEmotionEvents,
  effectiveEmotionProfileForGender,
  finalizePocketEmotionTurn,
  POCKET_EMOTION_EVENT_LABELS,
  POCKET_HORMONE_REST,
  type PocketEmotionBody,
  type PocketEmotionEventKind,
  type PocketEmotionRelation,
} from "./pocketEmotionEngine.ts";
import { requestPocketReply, resolvePocketModel, type PocketProvider } from "./pocketPhoneChat.ts";
import {
  extractPocketJsonCandidates,
  parsePocketHormoneFields,
  pocketEmotionPrompt,
  pocketHormoneUpdatePrompt,
  type PocketHormones,
  type PocketInnerState,
} from "./pocketPhoneInner.ts";
import { loadGlobalPocketPrompts } from "./pocketPhonePromptStorage.ts";
import type { PocketPromptOverrides } from "./pocketPhonePrompts.ts";
import { getPocketSessionRuntime } from "./pocketPhoneRuntime.ts";
import {
  pocketStorageKey,
  resolvePocketGender,
  type PocketContact,
  type PocketGroupMember,
  type PocketRequestMessage,
  type PocketState,
} from "./pocketPhoneState.ts";
import { hasPocketSessionState, readPocketSessionState, writePocketSessionState } from "./pocketPhoneStorage.ts";
import { ensurePocketWechatClock, pocketWechatNow } from "./pocketWechatClock.ts";

export type MainChatEmotionContext = {
  mode: string;
  roleplayCharacterCardId?: string;
  roleplayCharacterNames?: string[];
  assistantSpeakerNames?: string[];
  assistantMessageId: string;
  latestUser: string;
  finalAssistant: string;
  recentHistory?: Array<{ role: "user" | "assistant"; speaker?: string; content: string }>;
  userNickname?: string;
  nowIso?: string;
  prompts?: PocketPromptOverrides;
  maxTargets?: number;
};

export type MainChatEmotionSyncHost = MainChatEmotionContext & {
  sessionId: string;
  providers: PocketProvider[];
  activeProviderId: string;
};

export type ParsedMainChatEmotionUpdate = {
  monologue: string;
  hormones: PocketHormones;
  previousHormones?: PocketHormones;
  relationDelta?: Partial<PocketEmotionRelation>;
  bodyDelta?: Partial<PocketEmotionBody>;
  event?: { kind: PocketEmotionEventKind; intensity?: number; why?: string };
};

const ABSENCE_CUE_RE = /(?:别让|不要让|不能让|别告诉|不要告诉|不能告诉|没告诉|不敢告诉|千万别让|千万别告诉|别被|不要被|瞒着|背着|避开|躲着|别提给|不能被)\s*$/;
const RELATION_KEYS: ReadonlyArray<keyof PocketEmotionRelation> = ["affection", "trust", "dependence", "security", "rapport"];
const BODY_KEYS: ReadonlyArray<keyof PocketEmotionBody> = ["stamina", "sleepiness", "hunger", "health"];

const inFlightControllers = new Map<string, AbortController>();
const lastSyncedSignatures = new Map<string, string>();

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const normalizeToken = (value: string) => value.normalize("NFKC").trim().toLocaleLowerCase();

function hasDirectAliasMention(text: string, alias: string): boolean {
  if (!alias || alias.length < 2) return false;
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

function contactNames(contact: Pick<PocketContact, "name" | "nickname">): string[] {
  return [...new Set([contact.name, contact.nickname || ""].map(normalizeToken).filter(Boolean))];
}

function turnSignature(assistantMessageId: string, finalAssistant: string): string {
  return `${assistantMessageId}:${finalAssistant.length}:${finalAssistant.slice(-64)}`;
}

function sanitizeDeltaObject<K extends string>(
  raw: unknown,
  keys: ReadonlyArray<K>,
  limits: (key: K) => number,
): Partial<Record<K, number>> | undefined {
  if (!isRecord(raw)) return undefined;
  const out: Partial<Record<K, number>> = {};
  let hasAny = false;
  for (const key of keys) {
    const value = raw[key];
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    const lim = limits(key);
    out[key] = Math.round(clamp(value, -lim, lim) * 10) / 10;
    hasAny = true;
  }
  return hasAny ? out : undefined;
}

export function resolveMainChatEmotionTargets(
  state: PocketState,
  context: Pick<MainChatEmotionContext, "mode" | "roleplayCharacterCardId" | "roleplayCharacterNames" | "assistantSpeakerNames" | "latestUser" | "finalAssistant" | "maxTargets">,
): PocketContact[] {
  const candidates = state.contacts.filter(contact => !contact.app && !contact.syncedOwnerId);
  if (!candidates.length || context.mode === "ai") return [];

  const maxTargets = Math.max(1, context.maxTargets ?? 3);
  const selected: PocketContact[] = [];
  const selectedIds = new Set<string>();
  const add = (contact: PocketContact) => {
    if (selectedIds.has(contact.id) || selected.length >= maxTargets) return;
    selectedIds.add(contact.id);
    selected.push(contact);
  };

  const roleplayNames = new Set((context.roleplayCharacterNames || []).map(normalizeToken).filter(Boolean));
  const speakerNames = new Set((context.assistantSpeakerNames || []).map(normalizeToken).filter(Boolean));
  const turnText = normalizeToken(`${context.latestUser || ""}\n${context.finalAssistant || ""}`);

  if (context.mode === "roleplay") {
    if (context.roleplayCharacterCardId) {
      for (const contact of candidates) {
        if (contact.sourceCharacterCardId && contact.sourceCharacterCardId === context.roleplayCharacterCardId) {
          add(contact);
        }
      }
    }
    const targetNames = new Set([...roleplayNames, ...speakerNames]);
    if (targetNames.size) {
      for (const contact of candidates) {
        if (contactNames(contact).some(name => targetNames.has(name))) {
          add(contact);
        }
      }
    }
    if (turnText) {
      for (const contact of candidates) {
        if (contact.sourceXiaohongshuActorId) continue;
        if (contactNames(contact).some(name => hasDirectAliasMention(turnText, name))) {
          add(contact);
        }
      }
    }
    if (!selected.length) {
      const nonXhs = candidates.filter(contact => !contact.sourceXiaohongshuActorId);
      if (nonXhs.length === 1) add(nonXhs[0]);
    }
    return selected;
  }

  if (context.mode === "persona" || context.mode === "multi") {
    if (speakerNames.size) {
      for (const contact of candidates) {
        if (contactNames(contact).some(name => speakerNames.has(name))) {
          add(contact);
        }
      }
    }
    if (!selected.length && !speakerNames.size && turnText) {
      for (const contact of candidates) {
        if (contact.sourceXiaohongshuActorId) continue;
        if (contactNames(contact).some(name => hasDirectAliasMention(turnText, name))) {
          add(contact);
        }
      }
    }
    return selected;
  }

  return [];
}

export function buildMainChatEmotionSyncMessages(
  contact: PocketContact,
  context: MainChatEmotionContext,
): PocketRequestMessage[] {
  const gender = resolvePocketGender(contact.gender, contact.personality, contact.avatar);
  const profile = effectiveEmotionProfileForGender(contact.emotionProfile, gender);
  const pendingTexts = [context.latestUser].filter(Boolean);
  const prompts = context.prompts;
  const userName = context.userNickname?.trim() || "用户";
  const charName = contact.nickname || contact.name;

  const historyLines = (context.recentHistory || [])
    .slice(-4)
    .map(item => {
      const label = item.role === "user" ? userName : (item.speaker || "剧情");
      return `${label}：${item.content.trim().slice(0, 400)}`;
    })
    .filter(Boolean);

  const systemParts = [
    `你是「${charName}」（原名：${contact.name}）的心理与生理状态同步引擎。`,
    contact.personality?.trim() ? `角色设定：\n${contact.personality.trim().slice(0, 1600)}` : "",
    "主聊天刚刚完成了一轮剧情互动。请站在「" + charName + "」的视角，结合设定、现有状态与刚刚发生的剧情，更新本人的内心独白、9 项激素以及必要的关系/身体细微变化。只依据角色亲身经历或明确知晓的内容，不编造未发生的事实。",
    pocketEmotionPrompt(contact.innerState, prompts, {
      profile,
      personalityText: contact.personality,
      pendingTexts,
      nowIso: context.nowIso,
    }),
    pocketHormoneUpdatePrompt(contact.innerState, prompts),
    `输出规则：只输出合法 JSON，不要附带解释或 Markdown。格式示例：{"innerMonologue":"简短的第一人称私密心理活动","hormones":{"dopamine":45,"serotonin":52,"endorphins":40,"oxytocin":50,"cortisol":20,"norepinephrine":25,"gaba":55,"sexHormones":45,"thyroid":50},"relationDelta":{"affection":0,"trust":0,"security":0,"dependence":0,"rapport":0},"bodyDelta":{"stamina":0,"sleepiness":0,"hunger":0,"health":0},"event":{"kind":"praise","why":"触发原因"}}。\n要求：hormones 必须包含全部 9 项 0~100 数字；示例数值禁止照抄。relationDelta（各项 -6~6，可选）、bodyDelta（体力/困倦/饥饿 -25~25，健康 -8~8，可选）和 event（可选，kind 仅限 ${Object.keys(POCKET_EMOTION_EVENT_LABELS).join("/")}）仅在有明确依据时填写非零值或省略。`,
  ].filter(Boolean);

  const userParts = [
    historyLines.length ? `【此前主剧情摘录】\n${historyLines.join("\n")}` : "",
    context.latestUser?.trim() ? `【本轮${userName}】\n${context.latestUser.trim().slice(0, 1200)}` : "",
    context.finalAssistant?.trim() ? `【本轮主剧情回复】\n${context.finalAssistant.trim().slice(0, 2400)}` : "",
    "请仅返回 JSON。",
  ].filter(Boolean);

  return [
    { role: "system", content: systemParts.join("\n\n") },
    { role: "user", content: userParts.join("\n\n") },
  ];
}

export function parseMainChatEmotionSyncPayload(
  raw: string,
  previous?: PocketInnerState,
): ParsedMainChatEmotionUpdate | null {
  const candidates = extractPocketJsonCandidates(raw);
  for (const candidate of candidates) {
    if (!isRecord(candidate)) continue;
    const innerObj = isRecord(candidate.innerState) ? candidate.innerState : {};
    const hormonesRaw = candidate.hormones
      ?? candidate.hormoneLevels
      ?? candidate.hormone_levels
      ?? candidate.hormoneState
      ?? candidate.hormone_state
      ?? candidate["激素状态"]
      ?? innerObj.hormones;
    const hormones = parsePocketHormoneFields(hormonesRaw);
    if (!hormones) continue;

    const monologueCandidate = candidate.innerMonologue
      ?? candidate.inner_monologue
      ?? candidate.monologue
      ?? candidate["内心独白"]
      ?? innerObj.monologue;
    const monologue = (typeof monologueCandidate === "string" && monologueCandidate.trim()
      ? monologueCandidate.trim()
      : previous?.monologue?.trim() || "心里泛起一点波澜。"
    ).slice(0, 1600);

    const relationDelta = sanitizeDeltaObject(candidate.relationDelta, RELATION_KEYS, () => 6);
    const bodyDelta = sanitizeDeltaObject(candidate.bodyDelta, BODY_KEYS, key => key === "health" ? 8 : 25);

    let event: ParsedMainChatEmotionUpdate["event"];
    if (isRecord(candidate.event) && typeof candidate.event.kind === "string" && candidate.event.kind in POCKET_EMOTION_EVENT_LABELS) {
      const intensity = typeof candidate.event.intensity === "number" && Number.isFinite(candidate.event.intensity)
        ? clamp(candidate.event.intensity, 0.1, 2.0)
        : 1.0;
      const why = typeof candidate.event.why === "string" && candidate.event.why.trim()
        ? candidate.event.why.trim().slice(0, 40)
        : undefined;
      event = {
        kind: candidate.event.kind as PocketEmotionEventKind,
        intensity,
        ...(why ? { why } : {}),
      };
    }

    return {
      monologue,
      hormones,
      ...(previous?.monologue ? { previousHormones: previous.hormones } : {}),
      ...(relationDelta ? { relationDelta } : {}),
      ...(bodyDelta ? { bodyDelta } : {}),
      ...(event ? { event } : {}),
    };
  }
  return null;
}

export function applyMainChatEmotionUpdateToState(
  state: PocketState,
  contactId: string,
  update: ParsedMainChatEmotionUpdate,
  options: { nowIso?: string; incomingTexts?: string[]; multiEventFromTexts?: boolean } = {},
): PocketState {
  const actor = state.contacts.find(contact => contact.id === contactId)
    || state.groups.flatMap(group => group.members).find(member => member.id === contactId);
  if (!actor) return state;

  const nowIso = options.nowIso && Number.isFinite(Date.parse(options.nowIso)) ? options.nowIso : new Date().toISOString();
  const gender = resolvePocketGender(actor.gender, actor.personality, actor.avatar);
  const profile = effectiveEmotionProfileForGender(actor.emotionProfile, gender);

  const emotion = finalizePocketEmotionTurn(actor.innerState?.emotion, update.hormones, {
    nowIso,
    profile,
    personalityText: actor.personality,
    incomingTexts: options.incomingTexts,
    previousHormones: update.previousHormones,
    explicitEvents: update.event ? [update.event] : undefined,
    relationDelta: update.relationDelta,
    bodyDelta: update.bodyDelta,
    multiEventFromTexts: options.multiEventFromTexts ?? true,
  });

  const nextInnerState: PocketInnerState = {
    monologue: update.monologue,
    hormones: update.hormones,
    ...(update.previousHormones ? { previousHormones: update.previousHormones } : {}),
    emotion,
    updatedAt: nowIso,
  };

  const applyActor = <T extends PocketGroupMember>(member: T): T => member.id === contactId
    ? { ...member, innerState: nextInnerState }
    : member;

  return {
    ...state,
    contacts: state.contacts.map(applyActor),
    groups: state.groups.map(group => ({
      ...group,
      members: group.members.map(applyActor),
    })),
  };
}

export function cancelMainChatEmotionSync(sessionId: string) {
  const controller = inFlightControllers.get(sessionId);
  if (controller) {
    controller.abort();
    inFlightControllers.delete(sessionId);
  }
}

export function resetMainChatEmotionSyncTracking(sessionId?: string) {
  if (sessionId) {
    cancelMainChatEmotionSync(sessionId);
    lastSyncedSignatures.delete(sessionId);
    return;
  }
  for (const controller of inFlightControllers.values()) controller.abort();
  inFlightControllers.clear();
  lastSyncedSignatures.clear();
}

function collectFallbackEvents(latestUser: string, finalAssistant: string) {
  const byKind = new Map<PocketEmotionEventKind, { kind: PocketEmotionEventKind; intensity: number; why: string }>();
  for (const text of [latestUser, finalAssistant]) {
    for (const hit of classifyPocketEmotionEvents(text, 3)) {
      const prev = byKind.get(hit.kind);
      if (!prev || hit.intensity > prev.intensity) {
        byKind.set(hit.kind, { kind: hit.kind, intensity: hit.intensity, why: hit.why });
      }
    }
  }
  return [...byKind.values()].slice(0, 3);
}

export async function syncPocketEmotionFromMainChat(host: MainChatEmotionSyncHost): Promise<boolean> {
  if (!host.sessionId || !hasPocketSessionState(host.sessionId)) return false;
  if (!host.finalAssistant.trim()) return false;

  const signature = turnSignature(host.assistantMessageId, host.finalAssistant);
  if (lastSyncedSignatures.get(host.sessionId) === signature) return false;

  const initialState = ensurePocketWechatClock(readPocketSessionState(host.sessionId));
  const targets = resolveMainChatEmotionTargets(initialState, host);
  if (!targets.length) return false;

  cancelMainChatEmotionSync(host.sessionId);
  const controller = new AbortController();
  inFlightControllers.set(host.sessionId, controller);
  const timeout = setTimeout(() => controller.abort(), 45_000);
  lastSyncedSignatures.set(host.sessionId, signature);

  const prompts = host.prompts || loadGlobalPocketPrompts(pocketStorageKey(host.sessionId)).prompts;
  const nowIso = host.nowIso && Number.isFinite(Date.parse(host.nowIso))
    ? host.nowIso
    : pocketWechatNow(initialState.wechatClock!);
  const { provider, modelId } = resolvePocketModel(
    host.providers,
    host.activeProviderId,
    initialState.settings.providerId,
    initialState.settings.modelId,
  );
  const canCallModel = Boolean(provider?.apiBaseUrl.trim() && modelId.trim());
  const runtime = getPocketSessionRuntime(host.sessionId);
  let updatedAny = false;

  try {
    for (const target of targets) {
      if (controller.signal.aborted) break;
      if (runtime.tasks.has(target.id)) continue;

      const startedUpdatedAt = target.innerState?.updatedAt || "";
      let parsed: ParsedMainChatEmotionUpdate | null = null;

      if (canCallModel) {
        try {
          const messages = buildMainChatEmotionSyncMessages(target, { ...host, prompts, nowIso });
          const raw = await requestPocketReply(provider, modelId, messages, controller.signal, 1024);
          if (controller.signal.aborted) break;
          parsed = parseMainChatEmotionSyncPayload(raw, target.innerState);
        } catch (error) {
          if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) break;
          parsed = null;
        }
      }

      if (controller.signal.aborted) break;

      const latestState = readPocketSessionState(host.sessionId);
      const latestActor = latestState.contacts.find(contact => contact.id === target.id);
      if (!latestActor || runtime.tasks.has(target.id)) continue;
      if ((latestActor.innerState?.updatedAt || "") !== startedUpdatedAt) continue;

      const incomingTexts = [host.latestUser, host.finalAssistant].filter(Boolean);
      if (parsed) {
        const nextState = applyMainChatEmotionUpdateToState(latestState, target.id, parsed, {
          nowIso,
          incomingTexts,
          multiEventFromTexts: true,
        });
        if (nextState !== latestState) {
          writePocketSessionState(host.sessionId, nextState);
          updatedAny = true;
        }
      } else {
        const fallbackEvents = collectFallbackEvents(host.latestUser, host.finalAssistant);
        if (!fallbackEvents.length) continue;
        const gender = resolvePocketGender(latestActor.gender, latestActor.personality, latestActor.avatar);
        const profile = effectiveEmotionProfileForGender(latestActor.emotionProfile, gender);
        const hasBaseline = Boolean(latestActor.innerState?.monologue);
        const nextHormones = hasBaseline
          ? applyEmotionEventsToHormones(latestActor.innerState!.hormones, fallbackEvents, profile, latestActor.personality)
          : POCKET_HORMONE_REST;
        const nextState = applyMainChatEmotionUpdateToState(latestState, target.id, {
          monologue: hasBaseline ? latestActor.innerState!.monologue : "",
          hormones: nextHormones,
          ...(hasBaseline ? { previousHormones: latestActor.innerState!.hormones } : {}),
        }, {
          nowIso,
          incomingTexts,
          multiEventFromTexts: true,
        });
        if (nextState !== latestState) {
          writePocketSessionState(host.sessionId, nextState);
          updatedAny = true;
        }
      }
    }
    return updatedAny;
  } finally {
    clearTimeout(timeout);
    if (inFlightControllers.get(host.sessionId) === controller) {
      inFlightControllers.delete(host.sessionId);
    }
  }
}
