import { useState, type CSSProperties, type RefObject } from "react";
import { Activity, Heart, History, MapPin, RotateCcw, SlidersHorizontal, Sparkles, X } from "lucide-react";
import { resolvePocketCurrentLifeStatus, type PocketCharacterLife } from "./pocketCharacterLifeState";
import { POCKET_HORMONES, type PocketInnerEntry } from "./pocketPhoneInner";
import { pocketDisplayName, resolvePocketGender, safePocketAvatar, type PocketGroupMember } from "./pocketPhoneState";
import {
  computePocketEmotionSnapshot,
  createInitialPocketEmotionProfile,
  daysInPocketCycleMonth,
  effectiveEmotionProfileForGender,
  effectivePocketPersonality,
  inferTraitsFromPersonalityText,
  normalizePocketCycleStart,
  POCKET_EMOTION_AXES,
  POCKET_EMOTION_EVENT_LABELS,
  POCKET_HORMONE_REST,
  POCKET_ZODIACS,
  randomPocketCycleStart,
  rollPocketZodiacTraits,
  type PocketEmotionCurvePoint,
  type PocketEmotionProfile,
  type PocketProactiveLevel,
  type PocketZodiac,
} from "./pocketEmotionEngine";

function formatElapsed(mins: number): string {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

function EmotionCurve({ points }: { points: PocketEmotionCurvePoint[] }) {
  if (points.length < 2) return null;
  const w = 240;
  const h = 56;
  const pad = 4;
  const coords = (values: number[]) => values.map((v, i) => ({
    x: pad + (i / (values.length - 1)) * (w - pad * 2),
    y: h - pad - (Math.max(0, Math.min(100, v)) / 100) * (h - pad * 2),
  }));
  const valencePts = coords(points.map(p => p.valence));
  const arousalPts = coords(points.map(p => p.arousal));
  const toLine = (pts: { x: number; y: number }[]) => pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const areaPath = `${toLine(valencePts)} L${valencePts.at(-1)!.x.toFixed(1)},${h - pad} L${valencePts[0].x.toFixed(1)},${h - pad} Z`;
  const first = points[0];
  const last = points.at(-1)!;
  return (
    <div className="pocket-emotion-curve">
      <div className="pocket-emotion-curve-head">
        <span><Activity size={11} />情绪曲线</span>
        <span className="pocket-emotion-curve-legend"><i>愉悦</i><b>唤醒</b></span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
        <line x1={pad} y1={h / 2} x2={w - pad} y2={h / 2} className="is-mid" />
        <path d={areaPath} className="is-valence-area" />
        <path d={toLine(arousalPts)} className="is-arousal" />
        <path d={toLine(valencePts)} className="is-valence" />
      </svg>
      {first.outer !== last.outer && (
        <div className="pocket-emotion-curve-foot">
          <span>{first.outer}</span>
          <span>→ {last.outer}</span>
        </div>
      )}
    </div>
  );
}

export function PocketPhoneInner({
  person,
  history,
  dialogRef,
  nowIso,
  life,
  onUpdateProfile,
  onClose,
}: {
  person: PocketGroupMember;
  history: (PocketInnerEntry & { group?: string })[];
  dialogRef: RefObject<HTMLDivElement | null>;
  nowIso?: string;
  life?: PocketCharacterLife;
  onUpdateProfile?: (profile: PocketEmotionProfile | undefined) => void;
  onClose: () => void;
}) {
  const [view, setView] = useState<"state" | "profile" | "history">("state");
  const state = person.innerState;
  const gender = resolvePocketGender(person.gender, person.personality, person.avatar);
  const emotionProfile = effectiveEmotionProfileForGender(person.emotionProfile, gender);
  const snapshot = computePocketEmotionSnapshot(
    state?.hormones || POCKET_HORMONE_REST,
    state?.emotion,
    emotionProfile,
    nowIso || state?.updatedAt,
    person.personality,
    state?.emotion?.lastAt || state?.updatedAt,
  );
  const effective = effectivePocketPersonality(emotionProfile, person.personality);
  const lifeStatus = life ? resolvePocketCurrentLifeStatus(life, nowIso || state?.updatedAt || new Date().toISOString(), effective.sleepTime, effective.wakeTime) : undefined;
  const normalizedCycleStart = normalizePocketCycleStart(emotionProfile?.cycleStart);
  const cycleEnabled = gender !== "male" && (emotionProfile?.cycleEnabled ?? !!normalizedCycleStart);
  const cycleParts = normalizedCycleStart ? normalizedCycleStart.split("-") : ["", ""];
  const cycleMonth = cycleParts[0];
  const cycleDay = cycleParts[1];
  const maxCycleDay = daysInPocketCycleMonth(Number(cycleMonth) || 1);
  const inferred = inferTraitsFromPersonalityText(person.personality);

  const patchProfile = (patch: Partial<PocketEmotionProfile>) => {
    if (!onUpdateProfile) return;
    onUpdateProfile({
      ...person.emotionProfile,
      ...patch,
    });
  };

  return <div className="pocket-inner-backdrop" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="pocket-inner-dialog" ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="pocket-inner-title">
      <header>
        <img src={safePocketAvatar(person.avatar)} alt="" />
        <div>
          <h3 id="pocket-inner-title">{pocketDisplayName(person)}</h3>
          <div className="pocket-mood-tags">
            <span className="pocket-mood-pill is-outer">{snapshot.outer}</span>
            {snapshot.masked && <span className="pocket-mood-pill is-inner">内心 · {snapshot.inner}</span>}
            {snapshot.cycle.stage && <span className="pocket-mood-pill is-cycle">{snapshot.cycle.stage}</span>}
            {snapshot.fear && <span className="pocket-mood-pill is-fear">{snapshot.fear.why}</span>}
            {!state && snapshot.zodiac && <span className="pocket-mood-pill is-zodiac">{snapshot.zodiac}</span>}
          </div>
        </div>
        <button type="button" aria-label="关闭内心独白" onClick={onClose}><X size={17} /></button>
      </header>

      {(onUpdateProfile || history.length > 0) && (
        <div className="pocket-inner-tabs" role="tablist" aria-label="心绪面板">
          <button type="button" role="tab" aria-selected={view === "state"} className={view === "state" ? "is-active" : ""} onClick={() => setView("state")}>
            <Sparkles size={12} />此刻
          </button>
          <button type="button" role="tab" aria-selected={view === "history"} className={view === "history" ? "is-active" : ""} onClick={() => setView("history")}>
            <History size={12} />心路历程
          </button>
          {onUpdateProfile && <button type="button" role="tab" aria-selected={view === "profile"} className={view === "profile" ? "is-active" : ""} onClick={() => setView("profile")}>
            <SlidersHorizontal size={12} />底色
          </button>}
        </div>
      )}

      <div className="pocket-inner-scroll" key={view}>
        {view === "history" ? (
          <ol className="pocket-inner-history">
            {!history.length && <li>还没有内心独白</li>}
            {history.map(entry => {
              const time = entry.wechatTime || entry.createdAt;
              return <li key={entry.id}>
                <time>{Number.isFinite(Date.parse(time)) && new Date(time).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}{entry.group && ` · ${entry.group}`}</time>
                <p>{entry.content}</p>
              </li>;
            })}
          </ol>
        ) : view === "profile" && onUpdateProfile ? (
          <section className="pocket-emotion-profile">
            <div className="pocket-emotion-row">
              <label htmlFor="pocket-emotion-zodiac">星座</label>
              <select
                id="pocket-emotion-zodiac"
                value={person.emotionProfile?.zodiac || ""}
                onChange={event => {
                  const nextZodiac = (event.target.value || undefined) as PocketZodiac | undefined;
                  if (!nextZodiac) {
                    patchProfile({ zodiac: undefined, personality: undefined, courage: undefined });
                    return;
                  }
                  const rolled = rollPocketZodiacTraits(nextZodiac, person.personality);
                  patchProfile({ zodiac: nextZodiac, personality: rolled.personality, courage: rolled.courage });
                }}
              >
                <option value="">自动（{inferred.zodiac || "默认"}）</option>
                {POCKET_ZODIACS.map(sign => <option key={sign} value={sign}>{sign}</option>)}
              </select>
            </div>
            {snapshot.zodiacNote && <div className="pocket-zodiac-note">{snapshot.zodiac} · {snapshot.zodiacNote}</div>}

            <div className="pocket-emotion-sliders">
              {POCKET_EMOTION_AXES.map(axis => {
                const pct = Math.round(effective.personality[axis.key] * 100);
                return (
                  <label key={axis.key} className="pocket-emotion-slider">
                    <span>{axis.label}<b>{pct}</b></span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={pct}
                      onChange={event => patchProfile({
                        personality: {
                          ...(person.emotionProfile?.personality || {}),
                          [axis.key]: Number(event.target.value) / 100,
                        },
                      })}
                    />
                  </label>
                );
              })}
              <label className="pocket-emotion-slider">
                <span>胆量<b>{effective.courage}</b></span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={effective.courage}
                  onChange={event => patchProfile({ courage: Number(event.target.value) })}
                />
              </label>
            </div>

            <div className="pocket-emotion-row">
              <span>作息</span>
              <div className="pocket-routine-inputs">
                <input
                  type="time"
                  aria-label="入睡时间"
                  value={effective.sleepTime}
                  onChange={event => patchProfile({ sleepTime: event.target.value || undefined })}
                />
                <span>~</span>
                <input
                  type="time"
                  aria-label="起床时间"
                  value={effective.wakeTime}
                  onChange={event => patchProfile({ wakeTime: event.target.value || undefined })}
                />
              </div>
            </div>

            <div className="pocket-emotion-row">
              <span>主动度</span>
              <div className="pocket-proactive-pills">
                {([
                  { level: 0 as PocketProactiveLevel, label: "被动" },
                  { level: 1 as PocketProactiveLevel, label: "日常" },
                  { level: 2 as PocketProactiveLevel, label: "黏人" },
                ]).map(item => (
                  <button
                    key={item.level}
                    type="button"
                    className={effective.proactiveLevel === item.level ? "is-active" : ""}
                    onClick={() => patchProfile({ proactiveLevel: item.level })}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {gender !== "male" && <>
            <div className="pocket-emotion-row">
              <label htmlFor="pocket-cycle-enabled">生理周期</label>
              <input
                id="pocket-cycle-enabled"
                type="checkbox"
                role="switch"
                checked={cycleEnabled}
                onChange={event => {
                  const checked = event.target.checked;
                  patchProfile(checked && !normalizedCycleStart
                    ? { cycleEnabled: true, cycleStart: randomPocketCycleStart() }
                    : { cycleEnabled: checked });
                }}
              />
            </div>
            {cycleEnabled && <div className="pocket-emotion-row">
              <label htmlFor="pocket-emotion-cycle-month">周期起始{snapshot.cycle.day > 0 ? ` · 第${snapshot.cycle.day}天` : ""}</label>
              <div className="pocket-cycle-inputs">
                <select
                  id="pocket-emotion-cycle-month"
                  aria-label="周期起始月份"
                  value={cycleMonth}
                  onChange={event => {
                    const nextMonth = event.target.value;
                    if (!nextMonth) {
                      patchProfile({ cycleStart: undefined });
                      return;
                    }
                    const nextMax = daysInPocketCycleMonth(Number(nextMonth));
                    const nextDay = String(Math.min(Number(cycleDay) || 1, nextMax)).padStart(2, "0");
                    patchProfile({ cycleStart: `${nextMonth}-${nextDay}` });
                  }}
                >
                  {Array.from({ length: 12 }, (_, idx) => {
                    const value = String(idx + 1).padStart(2, "0");
                    return <option key={value} value={value}>{idx + 1}月</option>;
                  })}
                </select>
                <select
                  id="pocket-emotion-cycle-day"
                  aria-label="周期起始日期"
                  value={cycleDay}
                  onChange={event => {
                    const nextDay = event.target.value;
                    if (!nextDay) {
                      patchProfile({ cycleStart: undefined });
                      return;
                    }
                    const nextMonth = cycleMonth || "01";
                    patchProfile({ cycleStart: `${nextMonth}-${nextDay}` });
                  }}
                >
                  {Array.from({ length: maxCycleDay }, (_, idx) => {
                    const value = String(idx + 1).padStart(2, "0");
                    return <option key={value} value={value}>{idx + 1}日</option>;
                  })}
                </select>
              </div>
            </div>}
            </>}

            {person.emotionProfile && (
              <button type="button" className="pocket-emotion-reset" onClick={() => onUpdateProfile(createInitialPocketEmotionProfile(person.personality, gender))}>
                <RotateCcw size={12} />恢复自动推断底色
              </button>
            )}
          </section>
        ) : (
          <>
            {lifeStatus && (
              <div className="pocket-inner-life-pill">
                <MapPin size={12} />
                <span>{lifeStatus.location ? `${lifeStatus.location} · ` : ""}{lifeStatus.status}</span>
              </div>
            )}
            <section className="pocket-inner-monologue"><h4><Heart size={13} />内心独白</h4><p>{state?.monologue || "…"}</p></section>
            <section className="pocket-inner-emotion">
              <h4><Sparkles size={13} />情绪引擎</h4>
              <div className="pocket-emotion-dims">
                {([
                  { label: "愉悦", value: snapshot.valence, color: "#d98ca3" },
                  { label: "唤醒", value: snapshot.arousal, color: "#a693cc" },
                  { label: "掌控", value: snapshot.control, color: "#82ae98" },
                ] as const).map(dim => (
                  <div className="pocket-emotion-dim" key={dim.label} style={{ "--dim-color": dim.color } as CSSProperties}>
                    <div><span>{dim.label}</span><b>{Math.round(dim.value)}</b></div>
                    <span className="pocket-emotion-bar"><i style={{ width: `${dim.value}%` }} /></span>
                  </div>
                ))}
              </div>
              <div className="pocket-emotion-rhythm">
                <span>回速 <b>×{snapshot.outbound.speed}</b></span>
                <span>话量 <b>×{snapshot.outbound.verbosity}</b></span>
                <span>黏人 <b>×{snapshot.outbound.cling}</b></span>
                <span>主动 <b>{snapshot.proactive.cap}</b></span>
              </div>
              <EmotionCurve points={snapshot.curve} />
              <div className="pocket-emotion-chips">
                <span>体力 <b>{Math.round(snapshot.body.stamina)}</b></span>
                <span>困倦 <b>{Math.round(snapshot.body.sleepiness)}</b></span>
                <span>饥饿 <b>{Math.round(snapshot.body.hunger)}</b></span>
                <span>健康 <b>{Math.round(snapshot.body.health)}</b></span>
                <span>好感 <b>{Math.round(snapshot.relation.affection)}</b></span>
                <span>信任 <b>{Math.round(snapshot.relation.trust)}</b></span>
                <span>安全感 <b>{Math.round(snapshot.relation.security)}</b></span>
                <span>依赖 <b>{Math.round(snapshot.relation.dependence)}</b></span>
                <span>默契 <b>{Math.round(snapshot.relation.rapport)}</b></span>
              </div>
              {snapshot.influences.length > 0 && (
                <ul className="pocket-emotion-influences">
                  {snapshot.influences.slice(0, 3).map((item, idx) => <li key={idx}>{item}</li>)}
                </ul>
              )}
              {snapshot.events.length > 0 && (
                <div className="pocket-emotion-events">
                  {snapshot.events.slice(-4).reverse().map((event, idx) => (
                    <span key={`${event.at}:${idx}`}>{event.kind === "semantic" && event.why ? event.why : `${POCKET_EMOTION_EVENT_LABELS[event.kind]}${event.why ? ` · ${event.why}` : ""}`}</span>
                  ))}
                </div>
              )}
            </section>
            <section className="pocket-inner-hormones">
              <h4>
                <span>激素状态</span>
                {state && snapshot.elapsedMinutes >= 15 && <em>代谢 {formatElapsed(snapshot.elapsedMinutes)}</em>}
              </h4>
              {POCKET_HORMONES.map(item => {
                const value = state?.monologue ? state.hormones[item.key] : undefined;
                const before = state?.previousHormones?.[item.key];
                const delta = value !== undefined && before !== undefined ? Math.round((value - before) * 10) / 10 : 0;
                return <div className="pocket-hormone" key={item.key} style={{ "--hormone-color": item.color } as CSSProperties}>
                  <div><span>{item.name}</span><span>{delta !== 0 && <small className={delta > 0 ? "is-up" : "is-down"}>{delta > 0 ? "+" : ""}{delta}</small>}<b>{value ?? "—"}</b></span></div>
                  <div className="pocket-hormone-track" role="progressbar" aria-label={item.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-valuetext={value === undefined ? "尚未生成" : `${value} / 100`}><i style={{ width: `${value ?? 0}%` }} /></div>
                </div>;
              })}
            </section>
          </>
        )}
      </div>
    </div>
  </div>;
}
