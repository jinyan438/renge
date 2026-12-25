import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  ArrowUp,
  AudioLines,
  ChevronRight,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneMissed,
  PhoneOff,
  Speech,
  Square,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { DEFAULT_POCKET_AVATAR, safePocketAvatar } from "./pocketPhoneState";
import { formatPocketCallDuration, type PocketAttachment } from "./pocketWechatMedia";
import type { PocketVoiceCallState } from "./pocketWechatCall";
import "./pocket-wechat-call.css";

const WAVE_BARS = [
  { h: 8, d: "0s" },
  { h: 12, d: "0.08s" },
  { h: 16, d: "0.16s" },
  { h: 20, d: "0.24s" },
  { h: 14, d: "0.12s" },
  { h: 22, d: "0.28s" },
  { h: 18, d: "0.04s" },
  { h: 22, d: "0.2s" },
  { h: 17, d: "0.32s" },
  { h: 21, d: "0.1s" },
  { h: 14, d: "0.22s" },
  { h: 19, d: "0.14s" },
  { h: 15, d: "0.26s" },
  { h: 11, d: "0.06s" },
  { h: 8, d: "0.18s" },
] as const;

type PocketWechatCallOverlayProps = {
  call: PocketVoiceCallState;
  contactName: string;
  contactAvatar: string;
  moodLabel?: string;
  moodTone?: "warm" | "tense" | "low" | "calm";
  canChat: boolean;
  onMinimize: () => void;
  onToggleMute: () => void;
  onToggleSpeaker: () => void;
  onToggleTts: () => void;
  onHangUp: () => void;
  onSend: (text: string) => void;
  onNudgeSilence: () => void;
  onStopTurn: () => void;
  onRetry: () => void;
  onRetryTts?: () => void;
  onOpenSettings: () => void;
  onInspectInner: () => void;
  onCloseEnded: () => void;
};

export function PocketWechatCallOverlay(props: PocketWechatCallOverlayProps) {
  const { call, contactName, contactAvatar, moodLabel, moodTone, canChat } = props;
  const [text, setText] = useState("");
  const streamRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const safeAvatar = safePocketAvatar(contactAvatar);

  useEffect(() => {
    const node = streamRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [call.transcript.length, call.busy, call.error, call.phase]);

  const statusText =
    call.phase === "dialing"
      ? "正在呼叫…"
      : call.phase === "ended"
        ? call.endedReason === "peer"
          ? "对方已挂断"
          : "通话已结束"
        : formatPocketCallDuration(call.durationSeconds);

  const isSpeaking = (call.phase === "connected" && (call.busy || call.ttsStatus === "playing")) || (call.phase === "ended" && call.ttsStatus === "playing");
  const toneClass = moodTone && moodTone !== "calm" ? ` is-tone-${moodTone}` : "";
  const classes = [
    "pocket-call-overlay",
    `is-${call.phase}`,
    isSpeaking ? "is-speaking" : "",
    toneClass.trim(),
  ]
    .filter(Boolean)
    .join(" ");

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (call.phase !== "connected") return;
    const trimmed = text.trim();
    if (!trimmed) {
      if (!call.busy) props.onNudgeSilence();
      return;
    }
    if (call.busy) return;
    props.onSend(trimmed);
    setText("");
    inputRef.current?.focus();
  }

  const lastAssistantId = [...call.transcript].reverse().find(item => item.role === "assistant")?.id;

  return (
    <div className={classes} role="dialog" aria-modal="true" aria-label={`与${contactName}的语音通话`}>
      <div className="pocket-call-backdrop" aria-hidden="true">
        <img
          className="pocket-call-backdrop-img"
          src={safeAvatar}
          alt=""
          onError={event => {
            if (event.currentTarget.getAttribute("src") !== DEFAULT_POCKET_AVATAR) {
              event.currentTarget.src = DEFAULT_POCKET_AVATAR;
            }
          }}
        />
        <span className="pocket-call-backdrop-orb is-one" />
        <span className="pocket-call-backdrop-orb is-two" />
        <span className="pocket-call-backdrop-scrim" />
        <span className="pocket-call-backdrop-sheen" />
      </div>

      <header className="pocket-call-topbar">
        <button
          type="button"
          className="pocket-call-top-btn"
          aria-label="最小化语音通话"
          title="最小化"
          onClick={props.onMinimize}
        >
          <Minimize2 size={16} />
        </button>
        <div className="pocket-call-status-pill" aria-live="polite">
          <i className="pocket-call-live-dot" aria-hidden="true" />
          <span>{statusText}</span>
        </div>
        <button
          type="button"
          className={`pocket-call-top-btn${call.ttsEnabled ? " is-active" : ""}${call.ttsStatus === "loading" ? " is-loading" : ""}`}
          aria-label={call.ttsEnabled ? "关闭语音朗读" : "开启语音朗读"}
          aria-pressed={call.ttsEnabled}
          title={call.ttsEnabled ? "关闭语音朗读" : "开启语音朗读"}
          onClick={props.onToggleTts}
        >
          {call.ttsEnabled ? <Speech size={16} /> : <VolumeX size={16} />}
        </button>
      </header>

      <div className="pocket-call-hero">
        <div className="pocket-call-avatar-stage">
          <span className="pocket-call-ring is-one" aria-hidden="true" />
          <span className="pocket-call-ring is-two" aria-hidden="true" />
          <span className="pocket-call-ring is-three" aria-hidden="true" />
          <button
            type="button"
            className="pocket-call-avatar-btn"
            aria-label={`查看${contactName}的内心独白`}
            onClick={props.onInspectInner}
          >
            <img
              src={safeAvatar}
              alt={contactName}
              onError={event => {
                if (event.currentTarget.getAttribute("src") !== DEFAULT_POCKET_AVATAR) {
                  event.currentTarget.src = DEFAULT_POCKET_AVATAR;
                }
              }}
            />
          </button>
        </div>
        <div className="pocket-call-identity">
          <h3>{contactName}</h3>
          {moodLabel && (
            <span className="pocket-call-mood">
              <i aria-hidden="true" />
              {moodLabel}
            </span>
          )}
        </div>
        <div className="pocket-call-wave" aria-hidden="true">
          {WAVE_BARS.map((bar, index) => (
            <i
              key={index}
              style={{ "--bar-h": `${bar.h}px`, "--bar-d": bar.d } as CSSProperties}
            />
          ))}
        </div>
      </div>

      <div className="pocket-call-stream" ref={streamRef} role="log" aria-live="polite">
        {call.phase === "dialing" && !call.transcript.length && !call.error && (
          <div className="pocket-call-dial-space" aria-hidden="true" />
        )}
        {call.transcript.map(entry => (
          <div
            key={entry.id}
            className={`pocket-call-line ${entry.role}${entry.id === lastAssistantId ? " is-latest" : ""}`}
          >
            <div>{entry.text}</div>
          </div>
        ))}
        {call.phase === "connected" && call.busy && (
          <div className="pocket-call-line assistant">
            <div className="pocket-call-speaking-bubble" aria-label="对方正在说话">
              <i />
              <i />
              <i />
              <i />
            </div>
          </div>
        )}
        {call.error && (
          <div className="pocket-call-error" role="alert">
            <span>{call.error}</span>
            <div>
              {canChat && call.phase !== "ended" && (
                <button type="button" onClick={props.onRetry}>重试</button>
              )}
              <button type="button" onClick={props.onOpenSettings}>手机设置</button>
            </div>
          </div>
        )}
        {!call.error && call.ttsError && (
          <div className="pocket-call-error" role="alert">
            <span>{call.ttsError}</span>
            <div>
              {props.onRetryTts && (
                <button type="button" onClick={props.onRetryTts}>重试播报</button>
              )}
              <button type="button" onClick={props.onOpenSettings}>手机设置</button>
            </div>
          </div>
        )}
      </div>

      <footer className="pocket-call-footer">
        {call.phase === "connected" && (
          <form className="pocket-call-composer" onSubmit={handleSubmit}>
            <input
              ref={inputRef}
              type="text"
              aria-label="对TA说话"
              placeholder={call.muted ? "已静音，输入发送将自动解除…" : "说点什么…"}
              value={text}
              onChange={event => setText(event.target.value)}
            />
            {call.busy ? (
              <button
                type="button"
                className="pocket-call-composer-btn is-stop"
                aria-label="停止回复"
                onClick={props.onStopTurn}
              >
                <Square size={12} fill="currentColor" />
              </button>
            ) : text.trim() ? (
              <button
                type="submit"
                className="pocket-call-composer-btn is-send"
                aria-label="发送语音内容"
              >
                <ArrowUp size={16} strokeWidth={2.4} />
              </button>
            ) : (
              <button
                type="submit"
                className="pocket-call-composer-btn"
                aria-label="让对方继续说"
                title="沉默几秒"
              >
                <AudioLines size={15} />
              </button>
            )}
          </form>
        )}

        {call.phase === "ended" ? (
          <div className="pocket-call-ended-bar">
            <button type="button" className="pocket-call-close-btn" onClick={props.onCloseEnded}>
              返回聊天
            </button>
          </div>
        ) : (
          <div className="pocket-call-dock">
            <button
              type="button"
              className={`pocket-call-action${call.muted ? " is-active" : ""}`}
              aria-label={call.muted ? "取消静音" : "静音"}
              aria-pressed={call.muted}
              onClick={props.onToggleMute}
            >
              <span>{call.muted ? <MicOff size={22} /> : <Mic size={22} />}</span>
              <small>静音</small>
            </button>
            <button
              type="button"
              className="pocket-call-action is-hangup"
              aria-label="挂断"
              onClick={props.onHangUp}
            >
              <span><PhoneOff size={24} /></span>
              <small>挂断</small>
            </button>
            <button
              type="button"
              className={`pocket-call-action${call.speaker ? " is-active" : ""}`}
              aria-label={call.speaker ? "关闭免提" : "免提"}
              aria-pressed={call.speaker}
              onClick={props.onToggleSpeaker}
            >
              <span><Volume2 size={22} /></span>
              <small>免提</small>
            </button>
          </div>
        )}
      </footer>
    </div>
  );
}

export function PocketWechatCallPill({
  call,
  contactName,
  contactAvatar,
  onRestore,
}: {
  call: PocketVoiceCallState;
  contactName: string;
  contactAvatar: string;
  onRestore: () => void;
}) {
  const label =
    call.phase === "dialing"
      ? "呼叫中"
      : call.phase === "ended"
        ? "已结束"
        : formatPocketCallDuration(call.durationSeconds);

  return (
    <button
      type="button"
      className="pocket-call-pill"
      aria-label={`返回与${contactName}的语音通话`}
      onClick={onRestore}
    >
      <img src={safePocketAvatar(contactAvatar)} alt="" />
      <i className="pocket-call-live-dot" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

export function PocketWechatCallBubble({
  attachment,
  outgoing,
}: {
  attachment: Extract<PocketAttachment, { kind: "call" }>;
  outgoing: boolean;
}) {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const hasTranscript = attachment.transcript.length > 0;

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    return () => {
      if (previous?.isConnected) previous.focus();
    };
  }, [open]);

  const label =
    attachment.status === "cancelled"
      ? "已取消"
      : `通话时长 ${formatPocketCallDuration(attachment.durationSeconds)}`;

  const Icon = attachment.status === "cancelled" ? PhoneMissed : Phone;
  const content = (
    <>
      <Icon size={15} strokeWidth={2} />
      <span>{label}</span>
      {hasTranscript && <ChevronRight className="pocket-wx-call-chevron" size={13} />}
    </>
  );

  return (
    <>
      {hasTranscript ? (
        <button
          type="button"
          className={`pocket-wx-call-bubble is-clickable${outgoing ? " is-outgoing" : ""}${attachment.status === "cancelled" ? " is-cancelled" : ""}`}
          aria-label={`查看语音通话记录：${label}`}
          onClick={() => setOpen(true)}
        >
          {content}
        </button>
      ) : (
        <div
          className={`pocket-wx-call-bubble${outgoing ? " is-outgoing" : ""}${attachment.status === "cancelled" ? " is-cancelled" : ""}`}
        >
          {content}
        </div>
      )}
      {open && (
        <div
          className="pocket-call-transcript-backdrop"
          onClick={event => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <div
            className="pocket-call-transcript-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="语音通话记录"
            onKeyDown={event => {
              if (event.key === "Escape") {
                event.preventDefault();
                setOpen(false);
              }
              if (event.key === "Tab") {
                event.preventDefault();
                closeRef.current?.focus();
              }
            }}
          >
            <header>
              <div className="pocket-call-transcript-title">
                <strong>语音通话记录</strong>
                <span className={`pocket-call-transcript-badge${attachment.status === "ended_by_peer" ? " is-peer" : ""}`}>
                  {formatPocketCallDuration(attachment.durationSeconds)}
                  {attachment.status === "ended_by_peer" ? " · 对方挂断" : ""}
                </span>
              </div>
              <button
                ref={closeRef}
                type="button"
                aria-label="关闭通话记录"
                onClick={() => setOpen(false)}
              >
                <X size={16} />
              </button>
            </header>
            <div className="pocket-call-transcript-list">
              {attachment.transcript.map((entry, index) => (
                <div key={index} className={`pocket-call-transcript-item ${entry.role}`}>
                  <small>{entry.role === "user" ? attachment.callerName || "我" : attachment.calleeName || "对方"}</small>
                  <p>{entry.text}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
