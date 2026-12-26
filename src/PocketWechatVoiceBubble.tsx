import { useMemo, useSyncExternalStore, type CSSProperties } from "react";
import { Loader2, Play, Square } from "lucide-react";
import type { PocketMessage } from "./pocketPhoneState";
import type { PocketAttachment } from "./pocketWechatMedia";
import { buildPocketVoiceWaveformFallback } from "./pocketTts";
import {
  getPocketVoicePlaybackState,
  subscribePocketVoicePlayback,
  type PocketVoicePlaybackState,
} from "./pocketVoiceAudio";

const IDLE_VIEW: PocketVoicePlaybackState = {
  messageId: null,
  status: "idle",
  progress: 0,
  currentTime: 0,
  duration: 0,
};

function resampleWaveform(source: number[], targetCount: number): number[] {
  if (source.length === targetCount) return source;
  const result: number[] = [];
  for (let i = 0; i < targetCount; i += 1) {
    const start = (i * source.length) / targetCount;
    const end = ((i + 1) * source.length) / targetCount;
    const from = Math.floor(start);
    const to = Math.min(source.length, Math.max(from + 1, Math.ceil(end)));
    let maxVal = 0;
    for (let j = from; j < to; j += 1) {
      if (source[j] > maxVal) maxVal = source[j];
    }
    result.push(Math.max(16, Math.min(100, Math.round(maxVal))));
  }
  return result;
}

export function PocketWechatVoiceBubble({
  message,
  attachment,
  canPlayAudio,
  onPlay,
  onToggleTranscript,
}: {
  message: PocketMessage;
  attachment: Extract<PocketAttachment, { kind: "voice" }>;
  canPlayAudio: boolean;
  onPlay: () => void;
  onToggleTranscript: () => void;
}) {
  const playback = useSyncExternalStore(
    subscribePocketVoicePlayback,
    () => {
      const current = getPocketVoicePlaybackState();
      if (current.messageId === message.id || current.errorMessageId === message.id) {
        return current;
      }
      return IDLE_VIEW;
    },
    () => IDLE_VIEW,
  );

  const outgoing = message.role === "user";
  const isActive = playback.messageId === message.id;
  const isPlaying = isActive && playback.status === "playing";
  const isLoading = isActive && playback.status === "loading";
  const error = playback.errorMessageId === message.id ? playback.error : "";
  const status = isActive ? playback.status : error ? "error" : "idle";
  const progress = isPlaying ? Math.max(0, Math.min(1, playback.progress)) : 0;

  const barCount = Math.max(12, Math.min(22, Math.round(11 + Math.sqrt(Math.max(1, attachment.seconds)) * 1.6)));
  const bars = useMemo(() => {
    if (attachment.waveform && attachment.waveform.length >= 6) {
      return resampleWaveform(attachment.waveform, barCount);
    }
    return buildPocketVoiceWaveformFallback(`${message.id}:${attachment.text}`, barCount);
  }, [attachment.waveform, attachment.text, barCount, message.id]);

  const capsuleWidth = Math.round(Math.min(204, 118 + Math.sqrt(Math.max(1, attachment.seconds)) * 11.5));
  const effectiveDuration = isPlaying && playback.duration > 0 ? playback.duration : attachment.seconds;
  const displaySeconds = isPlaying
    ? Math.max(1, Math.ceil(Math.max(0, effectiveDuration - playback.currentTime)))
    : attachment.seconds;
  const playable = Boolean(attachment.hasAudio || canPlayAudio);

  return (
    <div
      className={`pocket-wx-voice${outgoing ? " is-outgoing" : ""}${isPlaying ? " is-playing" : ""}${isLoading ? " is-loading" : ""}`}
      data-voice-status={status}
    >
      <div className="pocket-wx-voice-row">
        <button
          type="button"
          className={`pocket-wx-voice-bar${playable ? " has-audio" : ""}`}
          style={{ width: capsuleWidth, "--voice-progress": String(progress) } as CSSProperties}
          onClick={onPlay}
          aria-label={isPlaying ? "停止播放语音" : isLoading ? "正在合成语音" : playable ? `播放语音 ${attachment.seconds}秒` : `${attachment.seconds}秒语音`}
          aria-pressed={isPlaying}
        >
          <span className="pocket-wx-voice-fill" aria-hidden="true" />
          <span className="pocket-wx-voice-orb" aria-hidden="true">
            {isLoading ? (
              <Loader2 size={12} className="pocket-wx-voice-spin" />
            ) : isPlaying ? (
              <Square size={8} fill="currentColor" />
            ) : (
              <Play size={10} fill="currentColor" />
            )}
          </span>
          <span className="pocket-wx-voice-wave" aria-hidden="true">
            {bars.map((height, idx) => {
              const ratio = (idx + 0.5) / bars.length;
              const lit = isPlaying && ratio <= progress;
              return (
                <i
                  key={idx}
                  className={lit ? "is-lit" : undefined}
                  style={{ "--bar-h": `${height}%`, "--bar-i": idx } as CSSProperties}
                />
              );
            })}
          </span>
          <span className="pocket-wx-voice-duration">{displaySeconds}″</span>
        </button>
        {!outgoing && attachment.unplayed && !isPlaying && (
          <span className="pocket-wx-voice-dot" aria-hidden="true" />
        )}
        <button
          type="button"
          className={`pocket-wx-voice-text-btn${attachment.shown ? " is-open" : ""}`}
          onClick={onToggleTranscript}
          aria-label={attachment.shown ? "收起语音文字" : "展开语音文字"}
          aria-expanded={!!attachment.shown}
          title={attachment.shown ? "收起文字" : "转文字"}
        >
          文
        </button>
      </div>
      {error && <div className="pocket-wx-voice-error" role="status">{error}</div>}
      {attachment.shown && <p className="pocket-wx-voice-transcript">{attachment.text}</p>}
    </div>
  );
}
