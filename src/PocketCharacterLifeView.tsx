import { useState } from "react";
import { ChevronLeft, Clock, Globe, MapPin, MessageCircle, Moon, NotebookPen, Sparkles, Square, Sun, Trash2 } from "lucide-react";
import { pocketLifeDateKey, resolvePocketCurrentLifeStatus, resolvePocketScheduleSlots, type PocketCharacterLife, type PocketLifeEpisode, type PocketLifeTrace } from "./pocketCharacterLifeState";
import "./pocket-life.css";

type Props = {
  life?: PocketCharacterLife;
  nowIso: string;
  sleepTime?: string;
  wakeTime?: string;
  lifeAuto: boolean;
  pending: boolean;
  busy: boolean;
  error: string;
  onToggleAuto: () => void;
  onGenerate: () => void;
  onCancel: () => void;
  onDeleteEpisode: (id: string) => void;
  onClear: () => void;
  onOpenTrace: (trace: PocketLifeTrace) => void;
  onExit: () => void;
};

function formatHHMM(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function formatDayLabel(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) return "今天";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return dateKey;
  return `${Number(match[2])}月${Number(match[3])}日`;
}

export function PocketCharacterLifeView(props: Props) {
  const [tab, setTab] = useState<"timeline" | "schedule">("timeline");
  const todayKey = pocketLifeDateKey(props.nowIso);
  const status = resolvePocketCurrentLifeStatus(props.life, props.nowIso, props.sleepTime, props.wakeTime);
  const slots = props.life?.schedule?.dateKey === todayKey
    ? resolvePocketScheduleSlots(props.life.schedule, props.nowIso)
    : resolvePocketScheduleSlots(props.life?.schedule, props.nowIso);

  const groupedEpisodes = (() => {
    const episodes = [...(props.life?.episodes || [])].reverse();
    const groups: Array<{ dateKey: string; items: PocketLifeEpisode[] }> = [];
    for (const ep of episodes) {
      const key = pocketLifeDateKey(ep.wechatTime || ep.createdAt);
      const last = groups.at(-1);
      if (last && last.dateKey === key) last.items.push(ep);
      else groups.push({ dateKey: key, items: [ep] });
    }
    return groups;
  })();

  const hasContent = Boolean((props.life?.episodes?.length) || (props.life?.schedule?.slots?.length));

  function renderTrace(trace: PocketLifeTrace, idx: number) {
    if (trace.kind === "chat") {
      return (
        <button key={`chat:${trace.targetId}:${idx}`} type="button" className="pocket-life-trace is-chat" onClick={() => props.onOpenTrace(trace)}>
          <MessageCircle size={11} />
          <span>{trace.targetName} · {trace.count}</span>
        </button>
      );
    }
    if (trace.kind === "browser") {
      return (
        <button key={`browser:${trace.entryId}:${idx}`} type="button" className="pocket-life-trace is-browser" onClick={() => props.onOpenTrace(trace)}>
          <Globe size={11} />
          <span>{trace.query}</span>
        </button>
      );
    }
    if (trace.kind === "note") {
      return (
        <button key={`note:${trace.noteId}:${idx}`} type="button" className="pocket-life-trace is-note" onClick={() => props.onOpenTrace(trace)}>
          <NotebookPen size={11} />
          <span>{trace.title}</span>
        </button>
      );
    }
    return (
      <button key={`moment:${trace.postId}:${idx}`} type="button" className="pocket-life-trace is-moment" onClick={() => props.onOpenTrace(trace)}>
        <Sparkles size={11} />
        <span>{trace.preview || "朋友圈"}</span>
      </button>
    );
  }

  return (
    <div className="pocket-life">
      <header className="pocket-life-header">
        <button type="button" aria-label="返回手机桌面" onClick={props.onExit}>
          <ChevronLeft size={20} />
        </button>
        <strong>日常</strong>
        <button
          type="button"
          role="switch"
          aria-label="自动推进日常"
          aria-checked={props.lifeAuto}
          className={`pocket-life-auto-toggle${props.lifeAuto ? " is-on" : ""}`}
          onClick={props.onToggleAuto}
        >
          <i />
          自动
        </button>
        <button
          type="button"
          aria-label="演绎今日动态"
          title="演绎今日动态"
          disabled={props.busy}
          aria-busy={props.pending}
          onClick={props.onGenerate}
        >
          <Sparkles size={18} />
        </button>
        {hasContent && (
          <button type="button" aria-label="清空日常记录" title="清空日常记录" onClick={props.onClear}>
            <Trash2 size={16} />
          </button>
        )}
      </header>

      {props.pending && (
        <div className="pocket-life-progress" role="status">
          <span><Clock size={13} />演绎中…</span>
          <button type="button" aria-label="停止演绎日常" onClick={props.onCancel}>
            <Square size={11} fill="currentColor" />停止
          </button>
        </div>
      )}

      {props.error && <p className="pocket-life-error" role="alert">{props.error}</p>}

      <div className="pocket-life-body pocket-scroll">
        {status && (
          <section className={`pocket-life-hero${status.sleeping ? " is-sleeping" : ""}`} aria-label="此刻状态">
            <div className="pocket-life-hero-top">
              <span className="pocket-life-hero-time">
                {status.sleeping ? <Moon size={13} /> : <Sun size={13} />}
                {formatHHMM(props.nowIso)}
              </span>
              <div className="pocket-life-hero-chips">
                {status.location && (
                  <span className="pocket-life-pill">
                    <MapPin size={10} />
                    {status.location}
                  </span>
                )}
                {status.mood && <span className="pocket-life-pill">{status.mood}</span>}
              </div>
            </div>
            <p className="pocket-life-hero-status">{status.status}</p>
          </section>
        )}

        <div className="pocket-life-tabs" role="tablist" aria-label="日常视图">
          <button type="button" role="tab" aria-selected={tab === "timeline"} className={tab === "timeline" ? "is-active" : ""} onClick={() => setTab("timeline")}>
            时间轴
          </button>
          <button type="button" role="tab" aria-selected={tab === "schedule"} className={tab === "schedule" ? "is-active" : ""} onClick={() => setTab("schedule")}>
            作息表
          </button>
        </div>

        {tab === "timeline" ? (
          groupedEpisodes.length > 0 ? (
            groupedEpisodes.map(group => (
              <section className="pocket-life-day-group" key={group.dateKey}>
                <div className="pocket-life-day-label">{formatDayLabel(group.dateKey, todayKey)}</div>
                {group.items.map(ep => (
                  <article className="pocket-life-episode" key={ep.id}>
                    <header className="pocket-life-episode-head">
                      <time>{formatHHMM(ep.wechatTime || ep.createdAt)}</time>
                      <strong>{ep.title}</strong>
                      <button
                        type="button"
                        className="pocket-life-episode-delete"
                        aria-label={`删除动态：${ep.title}`}
                        onClick={() => props.onDeleteEpisode(ep.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </header>
                    {(ep.location || ep.mood) && (
                      <div className="pocket-life-episode-meta">
                        {ep.location && <span className="pocket-life-pill"><MapPin size={10} />{ep.location}</span>}
                        {ep.mood && <span className="pocket-life-pill">{ep.mood}</span>}
                      </div>
                    )}
                    <p className="pocket-life-episode-story">{ep.story}</p>
                    {ep.traces && ep.traces.length > 0 && (
                      <div className="pocket-life-traces">
                        {ep.traces.map((trace, idx) => renderTrace(trace, idx))}
                      </div>
                    )}
                  </article>
                ))}
              </section>
            ))
          ) : (
            <div className="pocket-life-empty">
              <Sun size={30} />
              <button type="button" className="pocket-primary" disabled={props.busy} onClick={props.onGenerate}>
                <Sparkles size={14} />开启今日日常
              </button>
            </div>
          )
        ) : slots.length > 0 ? (
          <>
            {props.life?.schedule?.summary && <p className="pocket-life-schedule-summary">{props.life.schedule.summary}</p>}
            <ol className="pocket-life-schedule">
              {slots.map(slot => (
                <li key={slot.id} className={`pocket-life-slot is-${slot.resolvedStatus}`}>
                  <span className="pocket-life-slot-time">
                    <strong>{slot.startTime}</strong>
                    <small>{slot.endTime}</small>
                  </span>
                  <span className="pocket-life-slot-rail" aria-hidden="true">
                    <i className="pocket-life-slot-dot" />
                  </span>
                  <div className="pocket-life-slot-card">
                    <div className="pocket-life-slot-head">
                      <strong>{slot.title}</strong>
                      {slot.location && <span className="pocket-life-pill"><MapPin size={9} />{slot.location}</span>}
                    </div>
                    {slot.detail && <p className="pocket-life-slot-detail">{slot.detail}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </>
        ) : (
          <div className="pocket-life-empty">
            <Clock size={30} />
            <button type="button" className="pocket-primary" disabled={props.busy} onClick={props.onGenerate}>
              <Sparkles size={14} />生成今日作息表
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
