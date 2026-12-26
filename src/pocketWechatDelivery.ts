import { characterPhoneView, type PocketPhoneUser } from "./pocketCharacterPhone";
import { computePocketEmotionSnapshot, effectiveEmotionProfileForGender, finalizePocketEmotionTurn, isRoutineNight, pocketIdleTiming, POCKET_HORMONE_REST } from "./pocketEmotionEngine";
import { requestPocketWechatTurn, resolvePocketModel, type PocketProvider } from "./pocketPhoneChat";
import type { PocketConversationBuilder } from "./pocketPhoneContext";
import { resolvePocketGroup } from "./pocketPhoneGroup";
import { applyPocketInnerTurns, PocketWechatFormatError, type PocketInnerEntry, type PocketInnerState } from "./pocketPhoneInner";
import { loadGlobalPocketPrompts } from "./pocketPhonePromptStorage";
import type { PocketPromptOverrides } from "./pocketPhonePrompts";
import { abortPocketTask, commitPocketRootState, getPocketSessionRuntime, notifyPocketProactiveMessage, runPocketTask, setPocketGroupRoundProgress, setPocketRuntimeError } from "./pocketPhoneRuntime";
import { getPocketGenerationMode, getPocketPendingMessages, isPocketGroup, pocketDisplayName, pocketId, pocketStorageKey, resolvePocketGender, resolvePocketUid, zodiacFromBirthday, type PocketContact, type PocketConversation, type PocketGroupMember, type PocketMessage, type PocketPromptUser, type PocketRequestMessage, type PocketState } from "./pocketPhoneState";
import { readPocketSessionState } from "./pocketPhoneStorage";
import { pocketLastRound, replacePocketRound } from "./pocketWechatActions";
import { ensurePocketWechatClock, pocketWechatNow, pocketWechatTimePrompt, type PocketWechatClock } from "./pocketWechatClock";
import { applyPocketTransferReplies, pocketAttachmentContent, pocketMessagePreview, pocketReplyMessages } from "./pocketWechatMedia";
import { analyzePocketWavBlob, isPocketTtsReady, loadGlobalPocketTts, resolveContactTtsVoiceId, synthesizePocketSpeechWithPauses } from "./pocketTts";
import { cachePocketVoiceAudio, playPocketVoiceMessage, type PocketCachedVoiceAudio } from "./pocketVoiceAudio";

type WechatHost = {
  sessionId: string;
  providers: PocketProvider[];
  activeProviderId: string;
  userProfile: PocketPhoneUser;
  onBuildConversation: PocketConversationBuilder;
};
type Delivery = { speaker: PocketGroupMember; innerState: PocketInnerState; replies: PocketMessage[]; delay: number };

export function withWechatTime(messages: PocketRequestMessage[], clock: PocketWechatClock, prompts: PocketPromptOverrides, realNow = Date.now()): PocketRequestMessage[] {
  const prompt = pocketWechatTimePrompt(clock, realNow, prompts);
  return messages[0]?.role === "system" ? [{ ...messages[0], content: `${messages[0].content}\n\n${prompt}` }, ...messages.slice(1)] : [{ role: "system", content: prompt }, ...messages];
}

function snapshot(person: PocketGroupMember, now: string, inner = person.innerState) {
  const gender = resolvePocketGender(person.gender, person.personality, person.avatar);
  return computePocketEmotionSnapshot(inner?.hormones || POCKET_HORMONE_REST, inner?.emotion, effectiveEmotionProfileForGender(person.emotionProfile, gender),
    now, person.personality, inner?.emotion?.lastAt || inner?.updatedAt);
}

function proactiveCount(contact: PocketContact, now: string) {
  const sent = contact.proactive;
  return sent && new Date(sent.lastAt).toDateString() === new Date(now).toDateString() ? sent.count : 0;
}

export function proactivePriority(contact: PocketContact, now: string, idleTiming?: ReturnType<typeof pocketIdleTiming>) {
  if (contact.app || contact.syncedOwnerId || getPocketPendingMessages(contact).length) return 0;
  const { proactive, tone } = snapshot(contact, now);
  const { cap, level, night } = proactive;
  if (night || !level || proactiveCount(contact, now) >= cap) return 0;
  const gapMin = idleTiming ? idleTiming.gaps[level][tone] : proactive.gapMin;
  const last = contact.messages.at(-1)?.wechatTime || contact.wechatCreatedAt;
  if (!last) return 0;
  const since = Math.max(Date.parse(last), contact.proactive ? Date.parse(contact.proactive.lastAt) : -Infinity);
  const minutes = (Date.parse(now) - since) / 60000;
  return minutes >= gapMin ? minutes / gapMin * level : 0;
}

export function isPocketQuietHours(nowIso: string, quietStart?: string, quietEnd?: string): boolean {
  if (!quietStart || !quietEnd || quietStart === quietEnd) return false;
  const date = new Date(Number.isFinite(Date.parse(nowIso)) ? nowIso : Date.now());
  return isRoutineNight(date, quietStart, quietEnd);
}

// One nudge per forward clock change, even when a jump spans many days.
// A clock key is stable across rerenders, context writes and calendar retries.
export function schedulePocketProactive(host: WechatHost, storyKey: string) {
  const state = readPocketSessionState(host.sessionId);
  const runtime = getPocketSessionRuntime(host.sessionId);
  if (!state.wechatClock || !storyKey || state.wechatClock.storyKey !== storyKey || runtime.lastProactiveKey === storyKey) return false;
  runtime.lastProactiveKey = storyKey;
  const now = pocketWechatNow(state.wechatClock);
  if (isPocketQuietHours(now, state.settings.proactiveQuietStart, state.settings.proactiveQuietEnd)) return false;
  let best = 0;
  let target: PocketContact | undefined;
  for (const contact of state.contacts) {
    if (runtime.tasks.has(contact.id) || runtime.drafts[contact.id]?.trim()) continue;
    const priority = proactivePriority(contact, now);
    if (priority > best) { best = priority; target = contact; }
  }
  if (!target) return false;
  return startPocketReply(host, target, { storyKey });
}

// Optional real-time idle proactive check controlled by user phone settings.
// Runs in both foreground and background (Desktop Electron & Android native timer bridge).
export function schedulePocketIdleProactive(host: WechatHost, realNow = Date.now()) {
  const state = ensurePocketWechatClock(readPocketSessionState(host.sessionId), realNow);
  if (!state.settings.proactiveAuto) return false;
  const runtime = getPocketSessionRuntime(host.sessionId);
  if (runtime.activeOwnerId) return false;
  if (Array.from(runtime.tasks.keys()).some(key => !key.startsWith("xhs:"))) return false;
  const timing = pocketIdleTiming(state.settings.proactiveIntervalMin);
  const intervalMs = timing.intervalMin * 60_000;
  if (runtime.lastIdleProactiveAt !== undefined && realNow - runtime.lastIdleProactiveAt < intervalMs) return false;
  const now = pocketWechatNow(state.wechatClock!, realNow);
  if (isPocketQuietHours(now, state.settings.proactiveQuietStart, state.settings.proactiveQuietEnd)) return false;
  let best = 0;
  let target: PocketContact | undefined;
  for (const contact of state.contacts) {
    if (runtime.tasks.has(contact.id) || runtime.drafts[contact.id]?.trim()) continue;
    const priority = proactivePriority(contact, now, timing);
    if (priority > best) { best = priority; target = contact; }
  }
  if (!target) return false;
  const started = startPocketReply(host, target, { idle: true });
  // Bound paid retries even if the provider returns an invalid turn.
  if (started) runtime.lastIdleProactiveAt = realNow;
  return started;
}

function waitForBubble(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const stop = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", stop); resolve(); }, ms);
    signal.addEventListener("abort", stop, { once: true });
  });
}

function markVoiceMessagePlayed(
  sessionId: string,
  conversationId: string,
  messageId: string,
  ownerId: string,
  userProfile: PocketPhoneUser,
) {
  const current = readPocketSessionState(sessionId);
  const view = ownerId ? characterPhoneView(current, ownerId, userProfile) : current;
  const chat = [...view.contacts, ...view.groups].find(item => item.id === conversationId);
  const target = chat?.messages.find(item => item.id === messageId);
  if (!target || target.attachment?.kind !== "voice" || !target.attachment.unplayed) return;
  commitPocketRootState(sessionId, latestView => {
    const update = <T extends PocketConversation>(item: T): T => item.id !== conversationId ? item : {
      ...item,
      messages: item.messages.map(entry => {
        if (entry.id !== messageId || entry.attachment?.kind !== "voice" || !entry.attachment.unplayed) return entry;
        const { unplayed: _unplayed, ...rest } = entry.attachment;
        return { ...entry, attachment: rest };
      }),
    };
    return { ...latestView, contacts: latestView.contacts.map(update), groups: latestView.groups.map(update) };
  }, { ownerId, userProfile });
}

export function startPocketReply(host: WechatHost, original: PocketConversation, options: {
  ownerId?: string; storyKey?: string; idle?: boolean; regenerate?: boolean; prompts?: PocketPromptOverrides;
} = {}) {
  const { sessionId, userProfile, onBuildConversation } = host;
  const { ownerId = "", storyKey, idle } = options;
  const automatic = idle || storyKey;
  const runtime = getPocketSessionRuntime(sessionId);
  const id = original.id;
  if (runtime.tasks.has(id)) return false;
  const readRoot = () => ensurePocketWechatClock(readPocketSessionState(sessionId));
  const viewOf = (root: PocketState) => ownerId ? characterPhoneView(root, ownerId, userProfile) : root;
  const round = options.regenerate ? pocketLastRound(original) : undefined;
  if (options.regenerate && !round) return false;
  // Retrying a failed regeneration should replace the same round, even after
  // leaving and reopening the phone. A new message invalidates this target.
  if (round) runtime.regenerationTargets.set(id, original.messages.at(-1)!.id);
  else runtime.regenerationTargets.delete(id);
  const root = readRoot();
  const { provider, modelId } = resolvePocketModel(host.providers, host.activeProviderId, root.settings.providerId, root.settings.modelId);
  const setError = (message: string) => setPocketRuntimeError(sessionId, id, message);
  if (!provider?.apiBaseUrl.trim() || !modelId.trim()) {
    if (!automatic) setError("先到手机设置选择聊天模型，就可以收到 TA 的回复啦。");
    return false;
  }
  const owner = root.contacts.find(person => person.id === ownerId);
  const userPub = root.settings.userProfile;
  const user: PocketPromptUser = owner ? {
    nickname: pocketDisplayName(owner),
    bio: owner.personality,
    uid: resolvePocketUid(owner.id, owner.uid),
    gender: resolvePocketGender(owner.gender, owner.personality, owner.avatar),
    age: owner.age,
    birthday: owner.birthday,
    zodiac: owner.zodiac ?? owner.emotionProfile?.zodiac,
    signature: owner.signature,
  } : {
    nickname: root.settings.nickname.trim() || userProfile.nickname.trim() || "小小的我",
    bio: userProfile.bio,
    sendAppBio: userProfile.sendToAi,
    uid: resolvePocketUid("pocket:real-user", userPub?.uid),
    gender: userPub?.gender,
    age: userPub?.age,
    birthday: userPub?.birthday,
    zodiac: userPub?.zodiac ?? zodiacFromBirthday(userPub?.birthday),
    signature: userPub?.signature,
  };
  const prompts = options.prompts || loadGlobalPocketPrompts(pocketStorageKey(sessionId)).prompts;
  const base = round?.context || original;
  const chat = isPocketGroup(base) ? resolvePocketGroup(base, viewOf(root).contacts) : base;
  const group = isPocketGroup(chat);
  const pending = getPocketPendingMessages(chat);
  const mode = automatic ? "proactive" : getPocketGenerationMode(chat, pending);
  let lastWechatTime: string | undefined;
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    const message = chat.messages[i];
    if (message.recalled || message.role !== "assistant") continue;
    lastWechatTime = message.wechatTime;
    break;
  }
  const anchor = pending.at(-1)?.id || chat.messages.at(-1)?.id || "";
  const snapshotIds = new Set(chat.messages.map(message => message.id));
  const progress = group && !round ? runtime.groupRoundProgress[id] : undefined;
  const resumed = progress?.anchorMessageId === anchor ? progress : undefined;
  const completed = new Set(resumed?.completedMemberIds);
  const roundId = resumed?.roundId || pocketId();
  const participants = group ? chat.members : [chat];
  setError("");

  return runPocketTask(sessionId, id, { ownerId }, async ({ signal, setPendingSpeaker, setPendingActivity }) => {
    let hadReply = !!resumed?.hadReply;
    let firstDelivery = true;
    const replies: PocketMessage[] = [];
    const entries: PocketInnerEntry[] = [];
    const buffered: Delivery[] = [];

    async function request(speaker: PocketGroupMember) {
      const latest = readRoot();
      const clock = latest.wechatClock!;
      const excluded = [...round?.excluded || []];
      // Later group members see this round's replies, but not text typed while
      // generation is running. Do not filter unrelated restored history.
      if (group) {
        const current = viewOf(latest).groups.find(item => item.id === id);
        for (const message of current?.messages || []) if (!snapshotIds.has(message.id)) excluded.push(message.id);
      }
      const conversation = group ? { ...chat, messages: [...chat.messages, ...replies], innerHistory: [...chat.innerHistory || [], ...entries] } : chat;
      const realNow = Date.now();
      const nowIso = pocketWechatNow(clock, realNow);
      const built = onBuildConversation(sessionId, conversation, user, mode, group ? speaker : undefined, excluded, prompts, nowIso);
      const messages = withWechatTime(built, clock, prompts, realNow);
      const visibleMessages = conversation.messages.filter(message => !message.recalled && message.content.trim());
      const trailingSelfTexts: string[] = [];
      let lastUserText: string | undefined;
      let collectingSelf = true;
      for (let i = visibleMessages.length - 1; i >= 0; i -= 1) {
        const message = visibleMessages[i];
        const isSelf = message.role === "assistant" && (!group || message.speaker?.id === speaker.id);
        if (collectingSelf && isSelf) {
          if (trailingSelfTexts.length < 8) trailingSelfTexts.push(message.content.trim().slice(0, 200));
          continue;
        }
        collectingSelf = false;
        if (message.role === "user") {
          lastUserText = message.content.trim().slice(0, 200);
          break;
        }
      }
      trailingSelfTexts.reverse();
      const timeout = setTimeout(() => abortPocketTask(sessionId, id, new Error("等待有点久，点重试再发送一次吧。")), 120000);
      try {
        return await requestPocketWechatTurn(provider, modelId, messages, signal, speaker.innerState, group, prompts, {
          mode,
          nowIso,
          lastWechatTime,
          charName: pocketDisplayName(speaker),
          userName: user.nickname,
          lastUserText,
          trailingSelfTexts,
        });
      } catch (error) {
        if (group && error instanceof PocketWechatFormatError) throw new Error(`${speaker.name}的群聊回复格式有误，请重试。`);
        throw error;
      } finally { clearTimeout(timeout); }
    }

    async function deliver({ speaker, innerState, replies: parts, delay }: Delivery, finalMember: boolean) {
      // A silent group member still records one thought. A multi-text turn
      // applies the thought and its relationship changes only once.
      for (let i = 0; i < Math.max(1, parts.length); i++) {
        if (i) await waitForBubble(Math.round(delay * 1000), signal);
        signal.throwIfAborted();
        const message = parts[i];
        let preparedAudio: PocketCachedVoiceAudio | null = null;
        if (message?.attachment?.kind === "voice") {
          const tts = loadGlobalPocketTts().settings;
          const voiceContact = viewOf(readRoot()).contacts.find(c => c.id === speaker.id) || speaker;
          const preferredVoiceId = resolveContactTtsVoiceId(voiceContact, tts);
          if (isPocketTtsReady(tts, preferredVoiceId)) {
            setPendingActivity("voice");
            try {
              const synth = await synthesizePocketSpeechWithPauses(message.attachment.text, tts, preferredVoiceId, signal);
              signal.throwIfAborted();
              const analysis = synth.mergedBlob ? await analyzePocketWavBlob(synth.mergedBlob) : null;
              signal.throwIfAborted();
              const seconds = analysis?.durationSeconds
                ? Math.max(1, Math.min(60, Math.round(analysis.durationSeconds)))
                : message.attachment.seconds;
              preparedAudio = {
                mergedBlob: synth.mergedBlob,
                segments: synth.segments,
                durationSeconds: analysis?.durationSeconds ?? seconds,
                ...(analysis?.waveform ? { waveform: analysis.waveform } : {}),
              };
              await cachePocketVoiceAudio(message.id, preparedAudio);
              message.attachment = {
                ...message.attachment,
                seconds,
                hasAudio: true,
                unplayed: true,
                ...(analysis?.waveform ? { waveform: analysis.waveform } : {}),
              };
              message.content = pocketAttachmentContent(message.attachment, message.id);
            } catch (error) {
              if (signal.aborted || (error instanceof DOMException && error.name === "AbortError")) throw error;
              // Degrade gracefully: keep the voice bar with estimated duration if TTS fails.
            } finally {
              setPendingActivity(null);
            }
          }
        }
        const batch = message ? [message] : [];
        if (message) {
          message.createdAt = new Date().toISOString();
          if (runtime.visibleChat !== `${ownerId}:${id}` && (group || !chat.syncedOwnerId)) message.unread = true;
        }
        commitPocketRootState(sessionId, (view, latest) => {
          const now = pocketWechatNow(latest.wechatClock!);
          if (storyKey && latest.wechatClock?.storyKey !== storyKey) throw new DOMException("剧情时间已改变", "AbortError");
          if (automatic && firstDelivery) {
            if (idle && (!latest.settings.proactiveAuto || runtime.activeOwnerId ||
              isPocketQuietHours(now, latest.settings.proactiveQuietStart, latest.settings.proactiveQuietEnd))) {
              throw new DOMException("定时来信已暂停", "AbortError");
            }
            const current = view.contacts.find(person => person.id === id);
            const timing = idle ? pocketIdleTiming(latest.settings.proactiveIntervalMin) : undefined;
            if (!current || !proactivePriority(current, now, timing) || runtime.drafts[id]?.trim()) {
              throw new DOMException("已错过主动消息时机", "AbortError");
            }
            view = { ...view, contacts: view.contacts.map(person => person.id === id
              ? { ...person, proactive: { lastAt: now, count: proactiveCount(person, now) + 1 } } : person) };
          }
          if (round && firstDelivery) view = replacePocketRound(view, id, round);
          const previousAnchor = group ? view.groups.find(item => item.id === id)?.replyContextMessageId || "" : "";
          const nextAnchor = finalMember && i >= parts.length - 1 ? anchor : previousAnchor;
          return applyPocketInnerTurns(applyPocketTransferReplies(view, id, batch), id,
            i === 0 ? [{ speaker, innerState }] : [], batch, nextAnchor, roundId);
        }, { ownerId, userProfile });
        if (firstDelivery) {
          runtime.regenerationTargets.delete(id);
          if (idle && message) runtime.lastIdleProactiveAt = Date.now();
          if (idle && message?.unread) {
            notifyPocketProactiveMessage({
              sessionId,
              senderId: speaker.id,
              senderName: pocketDisplayName(speaker),
              preview: pocketMessagePreview(message),
            });
          }
        }
        firstDelivery = false;
        if (message?.attachment?.kind === "voice" && preparedAudio && runtime.visibleChat === `${ownerId}:${id}` && !signal.aborted) {
          setPendingActivity("playing");
          try {
            await playPocketVoiceMessage(message.id, {
              text: message.attachment.text,
              durationHint: message.attachment.seconds,
              cached: preparedAudio,
              autoPlay: true,
              signal,
              onPlayStart: () => markVoiceMessagePlayed(sessionId, id, message.id, ownerId, userProfile),
            });
          } finally {
            setPendingActivity(null);
          }
          signal.throwIfAborted();
        }
      }
      if (group) {
        completed.add(speaker.id);
        setPocketGroupRoundProgress(sessionId, id, { anchorMessageId: anchor, completedMemberIds: [...completed], hadReply, roundId });
      }
    }

    try {
      for (const speaker of participants) {
        if (completed.has(speaker.id)) continue;
        if (group) setPendingSpeaker(speaker);
        const turn = await request(speaker);
        signal.throwIfAborted();
        const latest = readRoot();
        const view = viewOf(latest);
        const actor = view.contacts.find(item => item.id === speaker.id)
          || view.groups.find(item => item.id === id)?.members.find(item => item.id === speaker.id) || speaker;
        const actorGender = resolvePocketGender(actor.gender, actor.personality, actor.avatar);
        const innerState = {
          ...turn.innerState,
          emotion: finalizePocketEmotionTurn(actor.innerState?.emotion, turn.innerState.hormones, {
            nowIso: pocketWechatNow(latest.wechatClock!),
            profile: effectiveEmotionProfileForGender(actor.emotionProfile, actorGender),
            personalityText: actor.personality,
            previousHormones: actor.innerState?.monologue ? actor.innerState.hormones : undefined,
            relationDelta: turn.emotionUpdate?.relationDelta,
            bodyDelta: turn.emotionUpdate?.bodyDelta,
            fear: turn.emotionUpdate?.fear,
            trigger: turn.emotionUpdate?.trigger,
          }),
        };
        // Parse each text independently. Multi-line text inside one item stays intact.
        const parts = turn.texts.flatMap(text => pocketReplyMessages([text], innerState.updatedAt, anchor, group ? speaker : undefined));
        for (const part of parts) { part.roundId = roundId; snapshotIds.add(part.id); }
        replies.push(...parts);
        if (parts.length) hadReply = true;
        entries.push({ id: pocketId(), content: innerState.monologue, createdAt: innerState.updatedAt, speaker: { id: speaker.id, name: pocketDisplayName(speaker), avatar: speaker.avatar } });
        const delivery = { speaker, innerState, replies: parts, delay: snapshot(actor, innerState.emotion.updatedAt, innerState).outbound.delay };
        // Keep the original round intact on a failed regeneration. Ordinary
        // group turns retain incremental commits and member-level retry.
        if (round) buffered.push(delivery);
        else await deliver(delivery, speaker === participants.at(-1));
      }
      if (round && !hadReply) {
        setError("本轮暂无新消息，已保留原回复。");
        return;
      }
      for (const delivery of buffered) {
        if (group) setPendingSpeaker(delivery.speaker);
        await deliver(delivery, delivery === buffered.at(-1));
      }
      if (group) setPocketGroupRoundProgress(sessionId, id, null);
      if (!hadReply) setError("本轮暂无新消息。");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (!signal.aborted || signal.reason instanceof Error && signal.reason.name !== "AbortError") {
        setError(error instanceof Error ? error.message : "暂时没有连接上，请重试。");
      }
    }
  });
}
