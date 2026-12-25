import { requestPocketReply, type PocketProvider } from "./pocketPhoneChat";
import {
  extractPocketJsonCandidates,
  parsePocketHormoneFields,
  parsePocketSemanticEmotionDelta,
  pocketHormoneUpdatePrompt,
  PocketWechatFormatError,
  type PocketInnerState,
  type PocketSemanticEmotionDelta,
} from "./pocketPhoneInner";
import { renderPocketPrompt, type PocketPromptOverrides } from "./pocketPhonePrompts.ts";
import type { PocketGender, PocketRequestMessage } from "./pocketPhoneState";
import { formatPocketWechatTime } from "./pocketWechatClock";
import { formatPocketCallDuration, type PocketCallTranscriptEntry } from "./pocketWechatMedia";
import { buildBreezeVocalTagPrompt, synthesizePocketSpeechWithPauses, type PocketTtsSettings } from "./pocketTts";

export type PocketVoiceCallPhase = "dialing" | "connected" | "ended";
export type PocketVoiceCallTurnMode = "pickup" | "reply" | "silence";
export type PocketVoiceCallTtsStatus = "idle" | "loading" | "playing" | "error";

export type PocketVoiceCallTurn = {
  speech: string;
  hangUp: boolean;
  innerState: PocketInnerState;
  emotionUpdate?: PocketSemanticEmotionDelta;
};

export type PocketVoiceCallState = {
  callId: string;
  contactId: string;
  ownerId: string;
  phase: PocketVoiceCallPhase;
  startedAt: string;
  connectedAt?: number;
  durationSeconds: number;
  muted: boolean;
  speaker: boolean;
  ttsEnabled: boolean;
  ttsStatus?: PocketVoiceCallTtsStatus;
  ttsError?: string;
  minimized: boolean;
  busy: boolean;
  error: string;
  endedReason?: "user" | "peer" | "cancelled";
  transcript: Array<PocketCallTranscriptEntry & { id: string }>;
  pendingMode?: PocketVoiceCallTurnMode;
};

export type PocketVoiceCallPromptOptions = {
  userName: string;
  charName: string;
  mode: PocketVoiceCallTurnMode;
  durationSeconds: number;
  nowIso: string;
  previousInnerState?: PocketInnerState;
  prompts?: PocketPromptOverrides;
  breezeVocalTags?: boolean;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

function voiceCallPhaseRule(mode: PocketVoiceCallTurnMode, userName: string, durationSeconds: number): string {
  if (mode === "pickup") {
    return `【当前通话阶段：刚接通】「${userName}」刚给你打来微信语音电话，铃声刚停，你刚刚按下接听。像现实里接起电话那样自然开口（比如先应一声“喂？”、问怎么了或接上之前的事）。`;
  }
  if (mode === "silence") {
    return `【当前通话阶段：对方沉默】已经通话 ${formatPocketCallDuration(durationSeconds)}，「${userName}」刚才有几秒钟没说话。像现实里打电话那样自然反应（比如轻轻喂一声确认信号、打趣、关心或顺着刚才的话题补一句）。`;
  }
  return `【当前通话阶段：通话进行中】已经通话 ${formatPocketCallDuration(durationSeconds)}。请直接回应「${userName}」刚才在电话里说的最后一句话。`;
}

export function buildPocketVoiceCallTaskPrompt(options: PocketVoiceCallPromptOptions): string {
  const { userName, charName, mode, durationSeconds, nowIso, previousInnerState, prompts, breezeVocalTags } = options;
  const base = renderPocketPrompt("wechat.voiceCall", prompts, {
    user: userName,
    char: charName,
    time: formatPocketWechatTime(nowIso),
    phaseRule: voiceCallPhaseRule(mode, userName, durationSeconds),
    hormones: pocketHormoneUpdatePrompt(previousInnerState, prompts),
  });
  return breezeVocalTags ? `${base}\n\n${buildBreezeVocalTagPrompt()}` : base;
}

export function buildPocketVoiceCallMessages(
  baseMessages: PocketRequestMessage[],
  transcript: PocketCallTranscriptEntry[],
  taskOptions: PocketVoiceCallPromptOptions,
): PocketRequestMessage[] {
  const callMessages: PocketRequestMessage[] = transcript.map((entry, index) => ({
    role: entry.role,
    content: index === 0 ? `[当前微信语音通话实况]\n${entry.text}` : entry.text,
  }));
  return [
    ...baseMessages,
    ...callMessages,
    { role: "user", content: buildPocketVoiceCallTaskPrompt(taskOptions) },
  ];
}

function parseVoiceCallPayload(value: unknown, previous?: PocketInnerState): PocketVoiceCallTurn {
  if (!isObject(value)) {
    throw new PocketWechatFormatError("语音通话回复格式有误，请重试。");
  }
  const inner = isObject(value.innerState) ? value.innerState : {};
  const rawSpeech = value.speech ?? value.text ?? value.reply ?? value["台词"] ?? value["说话内容"];
  const fallbackTexts = Array.isArray(value.texts)
    ? value.texts.filter((item): item is string => typeof item === "string" && !!item.trim()).join(" ")
    : "";
  const speech = (typeof rawSpeech === "string" && rawSpeech.trim() ? rawSpeech : fallbackTexts).trim();
  if (!speech) {
    throw new PocketWechatFormatError("这次没有生成通话台词，请重试。");
  }
  const rawMonologue = value.innerMonologue ?? value.inner_monologue ?? value.monologue ?? value["内心独白"] ?? inner.monologue;
  const rawHormones = value.hormones ?? value.hormoneLevels ?? value.hormone_levels ?? value.hormoneState ?? value.hormone_state ?? value["激素状态"] ?? inner.hormones;
  const hormones = parsePocketHormoneFields(rawHormones);
  if (!hormones || typeof rawMonologue !== "string" || !rawMonologue.trim()) {
    throw new PocketWechatFormatError("这次缺少内心独白或完整的 9 项激素状态，请重试。");
  }
  const emotionUpdate = parsePocketSemanticEmotionDelta(value);
  return {
    speech: speech.slice(0, 2000),
    hangUp: value.hangUp === true || value.hang_up === true,
    innerState: {
      monologue: rawMonologue.trim().slice(0, 1600),
      hormones,
      updatedAt: new Date().toISOString(),
      ...(previous?.monologue ? { previousHormones: previous.hormones } : {}),
    },
    ...(emotionUpdate ? { emotionUpdate } : {}),
  };
}

export function parsePocketVoiceCallTurn(raw: string, previous?: PocketInnerState): PocketVoiceCallTurn {
  const candidates = extractPocketJsonCandidates(raw);
  let error = new PocketWechatFormatError("语音通话回复格式有误，请重试。");
  for (const candidate of candidates) {
    try {
      return parseVoiceCallPayload(candidate, previous);
    } catch (cause) {
      if (cause instanceof PocketWechatFormatError) error = cause;
      else throw cause;
    }
  }
  throw error;
}

export async function requestPocketVoiceCallTurn(
  provider: PocketProvider | undefined,
  modelId: string,
  messages: PocketRequestMessage[],
  signal: AbortSignal,
  previous?: PocketInnerState,
  prompts?: PocketPromptOverrides,
  options?: { breezeVocalTags?: boolean },
): Promise<PocketVoiceCallTurn> {
  const raw = await requestPocketReply(provider, modelId, messages, signal, 4096);
  try {
    return parsePocketVoiceCallTurn(raw, previous);
  } catch (error) {
    if (!(error instanceof PocketWechatFormatError)) throw error;
    signal.throwIfAborted();
    const hormoneUpdate = pocketHormoneUpdatePrompt(previous, prompts);
    const tagRule = options?.breezeVocalTags
      ? "保留原回复中合法的 Breeze `[标签]` 声音事件，不要添加动作旁白、表情符号或多余解释。"
      : "不要添加动作旁白、表情符号或多余解释。";
    const repairPrompt = [
      "【微信语音通话格式补全任务：应用指令，不是用户说话】",
      `上次生成未通过格式检查。请将下方待整理返回整理为严格合法的 JSON，保留实际口语台词与内心独白，${tagRule}`,
      `待整理返回：${JSON.stringify(raw)}`,
      hormoneUpdate,
      '只输出严格 JSON：{"speech":"角色亲口说出的口语回复","hangUp":false,"innerMonologue":"第一人称私密心理活动","hormones":{"dopamine":40,"serotonin":43,"endorphins":46,"oxytocin":49,"cortisol":52,"norepinephrine":55,"gaba":58,"sexHormones":61,"thyroid":64}}。',
    ].join("\n");
    const repaired = await requestPocketReply(
      provider,
      modelId,
      [...messages, { role: "user", content: repairPrompt }],
      signal,
      4096,
    );
    return parsePocketVoiceCallTurn(repaired, previous);
  }
}

export type PocketCallAudioController = {
  startRingback: (speaker: boolean) => void;
  setSpeaker: (speaker: boolean) => void;
  stopRingback: () => void;
  playConnectTone: (speaker: boolean) => void;
  playHangupTone: (speaker: boolean) => void;
  speak: (text: string, gender: PocketGender) => void;
  speakGptSovits?: never;
  speakTts: (
    text: string,
    settings: PocketTtsSettings,
    preferredVoiceId: string | undefined,
    callbacks?: {
      signal?: AbortSignal;
      onStatus?: (status: PocketVoiceCallTtsStatus, error?: string) => void;
      onPlayStart?: () => void;
      onPlayEnd?: () => void;
    },
  ) => Promise<"played" | "aborted" | "error">;
  stopSpeech: () => void;
  dispose: () => void;
};

type AudioContextCtor = typeof AudioContext;

export function createPocketCallAudio(): PocketCallAudioController {
  let ctx: AudioContext | null = null;
  let ringTimer: ReturnType<typeof setInterval> | null = null;
  let activeGain: GainNode | null = null;
  let activeOsc: OscillatorNode | null = null;
  let activeToneTimer: ReturnType<typeof setTimeout> | null = null;
  let currentSpeaker = false;
  let speechSeq = 0;
  let speechAbort: AbortController | null = null;
  let activeAudio: HTMLAudioElement | null = null;
  let activeAudioUrl: string | null = null;
  let pauseTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const ensureContext = (): AudioContext | null => {
    if (typeof window === "undefined") return null;
    try {
      if (!ctx) {
        const Ctor = (window.AudioContext || (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext);
        if (!Ctor) return null;
        ctx = new Ctor();
      }
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
      }
      return ctx;
    } catch {
      return null;
    }
  };

  const volumeFor = (speaker: boolean) => (speaker ? 0.068 : 0.032);

  const stopActiveOsc = () => {
    if (activeToneTimer) {
      clearTimeout(activeToneTimer);
      activeToneTimer = null;
    }
    const osc = activeOsc;
    const gain = activeGain;
    activeOsc = null;
    activeGain = null;
    if (gain && ctx) {
      try {
        const now = ctx.currentTime;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setTargetAtTime(0.0001, now, 0.025);
      } catch { /* Ignore closed context */ }
    }
    if (osc) {
      try {
        osc.stop((ctx?.currentTime ?? 0) + 0.08);
      } catch { /* Already stopped */ }
    }
  };

  const playSoftTone = (freq: number, durationMs: number, peak: number, startOffsetSec = 0) => {
    const audio = ensureContext();
    if (!audio) return;
    try {
      const now = audio.currentTime + startOffsetSec;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), now + 0.03);
      gain.gain.setValueAtTime(Math.max(0.0002, peak), now + durationMs / 1000 - 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(now);
      osc.stop(now + durationMs / 1000 + 0.02);
    } catch { /* Audio blocked or unsupported */ }
  };

  const ringOnce = () => {
    const audio = ensureContext();
    if (!audio) return;
    stopActiveOsc();
    try {
      const now = audio.currentTime;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      const peak = volumeFor(currentSpeaker);
      osc.type = "sine";
      osc.frequency.setValueAtTime(450, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(peak, now + 0.04);
      gain.gain.setValueAtTime(peak, now + 0.92);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.0);
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start(now);
      osc.stop(now + 1.04);
      activeOsc = osc;
      activeGain = gain;
      activeToneTimer = setTimeout(() => {
        if (activeOsc === osc) {
          activeOsc = null;
          activeGain = null;
        }
        activeToneTimer = null;
      }, 1060);
    } catch { /* Ignore */ }
  };

  const stopRingback = () => {
    if (ringTimer) {
      clearInterval(ringTimer);
      ringTimer = null;
    }
    stopActiveOsc();
  };

  const cleanupActiveAudio = () => {
    if (pauseTimer) {
      clearTimeout(pauseTimer);
      pauseTimer = null;
    }
    const audio = activeAudio;
    const url = activeAudioUrl;
    activeAudio = null;
    activeAudioUrl = null;
    if (audio) {
      try {
        audio.onended = null;
        audio.onerror = null;
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      } catch { /* Ignore audio cleanup errors */ }
    }
    if (url) {
      try { URL.revokeObjectURL(url); } catch { /* Ignore */ }
    }
  };

  const stopSpeech = () => {
    speechSeq += 1;
    if (speechAbort) {
      const controller = speechAbort;
      speechAbort = null;
      try { controller.abort(); } catch { /* Ignore */ }
    }
    cleanupActiveAudio();
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
    } catch { /* Ignore */ }
  };

  return {
    startRingback(speaker) {
      currentSpeaker = speaker;
      stopRingback();
      ringOnce();
      ringTimer = setInterval(ringOnce, 3600);
    },
    setSpeaker(speaker) {
      currentSpeaker = speaker;
      if (activeAudio) {
        try {
          activeAudio.volume = speaker ? 1 : 0.72;
        } catch { /* Ignore */ }
      }
      if (activeGain && ctx) {
        try {
          activeGain.gain.setTargetAtTime(volumeFor(speaker), ctx.currentTime, 0.04);
        } catch { /* Ignore */ }
      }
    },
    stopRingback,
    playConnectTone(speaker) {
      const peak = volumeFor(speaker) * 0.95;
      playSoftTone(523.25, 110, peak, 0);
      playSoftTone(659.25, 150, peak, 0.11);
    },
    playHangupTone(speaker) {
      const peak = volumeFor(speaker) * 0.8;
      playSoftTone(450, 120, peak, 0);
      playSoftTone(450, 140, peak, 0.22);
    },
    speak(text, gender) {
      if (typeof window === "undefined" || !("speechSynthesis" in window) || !text.trim()) return;
      try {
        stopSpeech();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = "zh-CN";
        utterance.rate = 1.03;
        utterance.pitch = gender === "male" ? 0.9 : 1.06;
        const voices = window.speechSynthesis.getVoices?.() || [];
        const zhVoice = voices.find(v => /^zh[-_]CN/i.test(v.lang)) || voices.find(v => /^zh/i.test(v.lang));
        if (zhVoice) utterance.voice = zhVoice;
        window.speechSynthesis.speak(utterance);
      } catch { /* Ignore TTS errors */ }
    },
    async speakTts(text, settings, preferredVoiceId, callbacks) {
      if (!text.trim()) return "aborted";
      stopSpeech();
      const seq = ++speechSeq;
      const controller = new AbortController();
      speechAbort = controller;
      const callerSignal = callbacks?.signal;
      const onCallerAbort = () => controller.abort(callerSignal?.reason);
      if (callerSignal?.aborted) {
        controller.abort(callerSignal.reason);
      } else if (callerSignal) {
        callerSignal.addEventListener("abort", onCallerAbort, { once: true });
      }
      callbacks?.onStatus?.("loading");
      try {
        const { mergedBlob, segments } = await synthesizePocketSpeechWithPauses(
          text,
          settings,
          preferredVoiceId,
          controller.signal,
        );
        if (disposed || seq !== speechSeq || controller.signal.aborted) return "aborted";

        const playBlob = async (blob: Blob, isFirst: boolean, onDone: () => void) => {
          const blobUrl = URL.createObjectURL(blob);
          const audio = new Audio(blobUrl);
          audio.volume = currentSpeaker ? 1 : 0.72;
          activeAudio = audio;
          activeAudioUrl = blobUrl;
          audio.onended = () => {
            if (seq !== speechSeq) return;
            cleanupActiveAudio();
            onDone();
          };
          audio.onerror = () => {
            if (seq !== speechSeq) return;
            cleanupActiveAudio();
            callbacks?.onStatus?.("error", "语音播放失败，请检查音频格式。");
          };
          await audio.play();
          if (disposed || seq !== speechSeq || controller.signal.aborted) {
            cleanupActiveAudio();
            return false;
          }
          if (isFirst) {
            callbacks?.onStatus?.("playing");
            callbacks?.onPlayStart?.();
          }
          return true;
        };

        if (mergedBlob) {
          const started = await playBlob(mergedBlob, true, () => {
            callbacks?.onStatus?.("idle");
            callbacks?.onPlayEnd?.();
          });
          return started ? "played" : "aborted";
        }

        const playSegmentAt = (index: number): Promise<boolean> => {
          const seg = segments[index];
          if (!seg || disposed || seq !== speechSeq || controller.signal.aborted) {
            return Promise.resolve(false);
          }
          return playBlob(seg.blob, index === 0, () => {
            const nextIndex = index + 1;
            if (nextIndex >= segments.length) {
              callbacks?.onStatus?.("idle");
              callbacks?.onPlayEnd?.();
              return;
            }
            const delay = Math.max(0, seg.pauseAfterMs || 0);
            pauseTimer = setTimeout(() => {
              pauseTimer = null;
              if (disposed || seq !== speechSeq || controller.signal.aborted) return;
              void playSegmentAt(nextIndex).catch(err => {
                if (disposed || seq !== speechSeq || controller.signal.aborted) return;
                if (err instanceof DOMException && err.name === "AbortError") return;
                cleanupActiveAudio();
                callbacks?.onStatus?.("error", err instanceof Error ? err.message : "语音播放失败。");
              });
            }, delay);
          });
        };

        const started = await playSegmentAt(0);
        return started ? "played" : "aborted";
      } catch (error) {
        if (disposed || seq !== speechSeq || controller.signal.aborted) {
          cleanupActiveAudio();
          return "aborted";
        }
        if (error instanceof DOMException && error.name === "AbortError") {
          cleanupActiveAudio();
          return "aborted";
        }
        cleanupActiveAudio();
        callbacks?.onStatus?.("error", error instanceof Error ? error.message : "语音合成失败。");
        return "error";
      } finally {
        callerSignal?.removeEventListener("abort", onCallerAbort);
        if (speechAbort === controller) speechAbort = null;
      }
    },
    stopSpeech,
    dispose() {
      disposed = true;
      stopRingback();
      stopSpeech();
      if (ctx) {
        const old = ctx;
        ctx = null;
        try { void old.close().catch(() => {}); } catch { /* Ignore */ }
      }
    },
  };
}
