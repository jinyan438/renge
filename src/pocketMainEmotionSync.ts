import {
  computePocketEmotionSnapshot,
  effectiveEmotionProfileForGender,
  effectivePocketPersonality,
  finalizePocketEmotionTurn,
  formatPocketMainStoryEmotionContext,
  POCKET_HORMONE_REST,
  type PocketEmotionBody,
  type PocketEmotionRelation,
} from "./pocketEmotionEngine.ts";
import { formatPocketMainStoryLifeContext } from "./pocketCharacterLifeState.ts";
import { requestPocketReply, resolvePocketModel, type PocketProvider } from "./pocketPhoneChat.ts";
import {
  extractPocketJsonCandidates,
  parsePocketHormoneFields,
  parsePocketSemanticEmotionDelta,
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
import { ensurePocketWechatClock, formatPocketWechatTime, pocketWechatNow, updatePocketStoryClock, type PocketStoryMessage } from "./pocketWechatClock.ts";

export const POCKET_MAIN_EMOTION_CONTEXT_MARKER = "【手机人物情绪引擎与底色状态】";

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
  fear?: { value: number; why: string } | null;
  trigger?: string;
};

const ABSENCE_CUE_RE = /(?:别让|不要让|不能让|别告诉|不要告诉|不能告诉|没告诉|不敢告诉|千万别让|千万别告诉|别被|不要被|瞒着|背着|避开|躲着|别提给|不能被)\s*$/;

const inFlightControllers = new Map<string, AbortController>();
const lastSyncedSignatures = new Map<string, string>();

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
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
    "主聊天刚刚完成了一轮剧情互动。请站在「" + charName + "」的视角，完全基于语义语境、角色设定、现有关系态度与真实感受，更新本人的内心独白、9 项激素以及必要的关系/身体/惊惧/触因变化。切勿按字面关键词机械加减分——例如当角色讨厌、排斥或不信任对方时，听到“抱抱”“喜欢你”等亲昵话语反而会觉得冒犯、恶心或防备，应拉高皮质醇并给出负向 relationDelta。只依据角色亲身经历或明确知晓的内容，不编造未发生的事实。",
    pocketEmotionPrompt(contact.innerState, prompts, {
      profile,
      personalityText: contact.personality,
      nowIso: context.nowIso,
    }),
    pocketHormoneUpdatePrompt(contact.innerState, prompts),
    "输出规则：只输出合法 JSON，不要附带解释或 Markdown。格式示例：{\"innerMonologue\":\"简短的第一人称私密心理活动\",\"hormones\":{\"dopamine\":45,\"serotonin\":52,\"endorphins\":40,\"oxytocin\":50,\"cortisol\":20,\"norepinephrine\":25,\"gaba\":55,\"sexHormones\":45,\"thyroid\":50},\"relationDelta\":{\"affection\":0,\"trust\":0,\"security\":0,\"dependence\":0,\"rapport\":0},\"bodyDelta\":{\"stamina\":0,\"sleepiness\":0,\"hunger\":0,\"health\":0},\"fear\":{\"value\":0,\"why\":\"\"},\"trigger\":\"简短情绪触因\"}。\n要求：hormones 必须包含全部 9 项 0~100 数字；示例数值禁止照抄。relationDelta（各项 -8~8，可选）、bodyDelta（体力/困倦/饥饿 -25~25，健康 -8~8，可选）、fear（{\"value\":0~100,\"why\":\"原因\"} 或 null 清除惊惧，可选）和 trigger（不超过 40 字的简短语义触因，可选）仅在有明确依据时填写。",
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

    const emotionUpdate = parsePocketSemanticEmotionDelta(candidate);

    return {
      monologue,
      hormones,
      ...(previous?.monologue ? { previousHormones: previous.hormones } : {}),
      ...(emotionUpdate?.relationDelta ? { relationDelta: emotionUpdate.relationDelta } : {}),
      ...(emotionUpdate?.bodyDelta ? { bodyDelta: emotionUpdate.bodyDelta } : {}),
      ...(emotionUpdate?.fear !== undefined ? { fear: emotionUpdate.fear } : {}),
      ...(emotionUpdate?.trigger ? { trigger: emotionUpdate.trigger } : {}),
    };
  }
  return null;
}

export function applyMainChatEmotionUpdateToState(
  state: PocketState,
  contactId: string,
  update: ParsedMainChatEmotionUpdate,
  options: { nowIso?: string } = {},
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
    previousHormones: update.previousHormones,
    relationDelta: update.relationDelta,
    bodyDelta: update.bodyDelta,
    fear: update.fear,
    trigger: update.trigger,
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

export function buildMainChatPocketEmotionPrompt(
  state: PocketState,
  context: {
    mode: string;
    roleplayCharacterCardId?: string;
    roleplayCharacterNames?: string[];
    assistantSpeakerNames?: string[];
    recentStoryText?: string;
    storyMessages?: PocketStoryMessage[];
    nowIso?: string;
    realNow?: number;
  },
): string {
  const targets = resolveMainChatEmotionTargets(state, {
    mode: context.mode,
    roleplayCharacterCardId: context.roleplayCharacterCardId,
    roleplayCharacterNames: context.roleplayCharacterNames,
    assistantSpeakerNames: context.assistantSpeakerNames,
    latestUser: context.recentStoryText || "",
    finalAssistant: "",
    maxTargets: 3,
  });
  if (!targets.length) return "";

  const realNow = context.realNow ?? Date.now();
  const initializedClock = ensurePocketWechatClock(state, realNow).wechatClock!;
  const clock = context.storyMessages?.length
    ? updatePocketStoryClock(initializedClock, context.storyMessages, realNow)
    : initializedClock;
  const nowIso = context.nowIso && Number.isFinite(Date.parse(context.nowIso))
    ? context.nowIso
    : pocketWechatNow(clock, realNow);

  let hasActiveCycle = false;
  const blocks = targets.map(contact => {
    const gender = resolvePocketGender(contact.gender, contact.personality, contact.avatar);
    const profile = effectiveEmotionProfileForGender(contact.emotionProfile, gender);
    const inner = contact.innerState;
    const snapshot = computePocketEmotionSnapshot(
      inner?.hormones || POCKET_HORMONE_REST,
      inner?.emotion,
      profile,
      nowIso,
      contact.personality,
      inner?.emotion?.lastAt || inner?.updatedAt,
    );
    if (snapshot.cycle.day > 0 && snapshot.cycle.stage) hasActiveCycle = true;
    const emotionText = formatPocketMainStoryEmotionContext(
      { name: contact.name, nickname: contact.nickname },
      snapshot,
      { latestMonologue: inner?.monologue },
    );
    const { sleepTime, wakeTime } = effectivePocketPersonality(profile, contact.personality);
    const lifeText = formatPocketMainStoryLifeContext(
      { name: contact.name, nickname: contact.nickname },
      state.characterPhones?.[contact.id]?.life,
      nowIso,
      sleepTime,
      wakeTime,
    );
    return lifeText ? `${emotionText}\n${lifeText}` : emotionText;
  });

  const cycleHint = hasActiveCycle
    ? "生理周期状态（例如经期时的出血与卫生照料意识、小腹不适/痛经、身体虚弱怕冷、情绪不稳定）；"
    : "";

  return [
    `${POCKET_MAIN_EMOTION_CONTEXT_MARKER}（当前剧情时间：${formatPocketWechatTime(nowIso)}）`,
    `以下为对应人物当前的实时情绪引擎、9 项激素、星座底色（7 项性格数值）与作息状态${hasActiveCycle ? "及生理周期状态" : ""}。请在主线剧情的对白语气、肢体动作、表情细节、生理感受与情绪反应中自然体现这些状态（${cycleHint}嘴硬角色外显与内心反差；高皮质醇/低安全感带来的敏感防备等）。不要在正文中生硬报出数值、维度名或系统提示。`,
    blocks.join("\n\n"),
  ].join("\n\n");
}

function messageTextForMarker(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map(part => (typeof part === "string" ? part : isRecord(part) && typeof part.text === "string" ? part.text : ""))
      .join("");
  }
  return "";
}

export function injectPocketEmotionConversationContext<T extends { role: string; content: unknown }>(
  messages: T[],
  prompt: string,
  createSystemMessage: (content: string) => T,
): T[] {
  const cleaned = messages.filter(
    message => !(message.role === "system" && messageTextForMarker(message.content).trimStart().startsWith(POCKET_MAIN_EMOTION_CONTEXT_MARKER)),
  );
  if (!prompt.trim()) {
    return cleaned.length === messages.length ? messages : cleaned;
  }
  let insertionIndex = 0;
  while (cleaned[insertionIndex]?.role === "system") {
    insertionIndex += 1;
  }
  return [
    ...cleaned.slice(0, insertionIndex),
    createSystemMessage(prompt),
    ...cleaned.slice(insertionIndex),
  ];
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

export async function syncPocketEmotionFromMainChat(host: MainChatEmotionSyncHost): Promise<boolean> {
  if (!host.sessionId || !hasPocketSessionState(host.sessionId)) return false;
  if (!host.finalAssistant.trim()) return false;

  const signature = turnSignature(host.assistantMessageId, host.finalAssistant);
  if (lastSyncedSignatures.get(host.sessionId) === signature) return false;

  const initialState = ensurePocketWechatClock(readPocketSessionState(host.sessionId));
  const targets = resolveMainChatEmotionTargets(initialState, host);
  if (!targets.length) return false;

  const { provider, modelId } = resolvePocketModel(
    host.providers,
    host.activeProviderId,
    initialState.settings.providerId,
    initialState.settings.modelId,
  );
  if (!provider?.apiBaseUrl.trim() || !modelId.trim()) return false;

  cancelMainChatEmotionSync(host.sessionId);
  const controller = new AbortController();
  inFlightControllers.set(host.sessionId, controller);
  const timeout = setTimeout(() => controller.abort(), 45_000);
  lastSyncedSignatures.set(host.sessionId, signature);

  const prompts = host.prompts || loadGlobalPocketPrompts(pocketStorageKey(host.sessionId)).prompts;
  const nowIso = host.nowIso && Number.isFinite(Date.parse(host.nowIso))
    ? host.nowIso
    : pocketWechatNow(initialState.wechatClock!);
  const runtime = getPocketSessionRuntime(host.sessionId);
  let updatedAny = false;

  try {
    for (const target of targets) {
      if (controller.signal.aborted) break;
      if (runtime.tasks.has(target.id)) continue;

      const startedUpdatedAt = target.innerState?.updatedAt || "";
      let parsed: ParsedMainChatEmotionUpdate | null = null;

      try {
        const messages = buildMainChatEmotionSyncMessages(target, { ...host, prompts, nowIso });
        const raw = await requestPocketReply(provider, modelId, messages, controller.signal, 1024);
        if (controller.signal.aborted) break;
        parsed = parseMainChatEmotionSyncPayload(raw, target.innerState);
      } catch (error) {
        if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) break;
        parsed = null;
      }

      if (controller.signal.aborted || !parsed) continue;

      const latestState = readPocketSessionState(host.sessionId);
      const latestActor = latestState.contacts.find(contact => contact.id === target.id);
      if (!latestActor || runtime.tasks.has(target.id)) continue;
      if ((latestActor.innerState?.updatedAt || "") !== startedUpdatedAt) continue;

      const nextState = applyMainChatEmotionUpdateToState(latestState, target.id, parsed, { nowIso });
      if (nextState !== latestState) {
        writePocketSessionState(host.sessionId, nextState);
        updatedAny = true;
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
