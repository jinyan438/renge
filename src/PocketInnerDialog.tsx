import { useState, type CSSProperties, type RefObject } from "react";
import { Activity, Heart, RotateCcw, SlidersHorizontal, Sparkles, X, Zap } from "lucide-react";
import { POCKET_HORMONES } from "./pocketPhoneInner";
import { pocketDisplayName, safePocketAvatar, type PocketGroupMember } from "./pocketPhoneState";
import {
  computePocketEmotionSnapshot,
  effectivePocketPersonality,
  inferTraitsFromPersonalityText,
  POCKET_EMOTION_AXES,
  POCKET_EMOTION_EVENT_GROUPS,
  POCKET_EMOTION_EVENT_LABELS,
  POCKET_HORMONE_REST,
  POCKET_ZODIACS,
  type PocketEmotionCurvePoint,
  type PocketEmotionEventKind,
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
  dialogRef,
  nowIso,
  onStimulus,
  onResetEmotion,
  onUpdateProfile,
  onClose,
}: {
  person: PocketGroupMember;
  dialogRef: RefObject<HTMLDivElement | null>;
  nowIso?: string;
  onStimulus?: (kind: PocketEmotionEventKind, intensity: number) => void;
  onResetEmotion?: () => void;
  onUpdateProfile?: (profile: PocketEmotionProfile | undefined) => void;
  onClose: () => void;
}) {
  const [view, setView] = useState<"state" | "interact" | "profile">("state");
  const [intensity, setIntensity] = useState<number>(1.0);
  const state = person.innerState;
  const snapshot = computePocketEmotionSnapshot(
    state?.hormones || POCKET_HORMONE_REST,
    state?.emotion,
    person.emotionProfile,
    nowIso || state?.updatedAt,
    person.personality,
    state?.updatedAt,
  );
  const effective = effectivePocketPersonality(person.emotionProfile, person.personality);
  const inferred = inferTraitsFromPersonalityText(person.personality);
  const hasTools = Boolean(onStimulus || onUpdateProfile);

  const patchProfile = (patch: Partial<PocketEmotionProfile>) => {
    if (!onUpdateProfile) return;
    onUpdateProfile({
      ...person.emotionProfile,
      ...patch,
    });
  };

  const topDeltas = state?.previousHormones
    ? POCKET_HORMONES.map(item => ({
      name: item.name,
      delta: Math.round((state.hormones[item.key] - state.previousHormones![item.key]) * 10) / 10,
    })).filter(item => Math.abs(item.delta) >= 0.5).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 3)
    : [];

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

      {hasTools && (
        <div className="pocket-inner-tabs" role="tablist" aria-label="心绪面板">
          <button type="button" role="tab" aria-selected={view === "state"} className={view === "state" ? "is-active" : ""} onClick={() => setView("state")}>
            <Sparkles size={12} />此刻
          </button>
          {onStimulus && (
            <button type="button" role="tab" aria-selected={view === "interact"} className={view === "interact" ? "is-active" : ""} onClick={() => setView("interact")}>
              <Zap size={12} />互动
            </button>
          )}
          {onUpdateProfile && (
            <button type="button" role="tab" aria-selected={view === "profile"} className={view === "profile" ? "is-active" : ""} onClick={() => setView("profile")}>
              <SlidersHorizontal size={12} />底色
            </button>
          )}
        </div>
      )}

      <div className="pocket-inner-scroll">
        {view === "interact" && onStimulus ? (
          <section className="pocket-emotion-interact">
            <div className="pocket-interact-bar">
              <div className="pocket-interact-intensity">
                {([
                  { value: 0.6, label: "轻 0.6×" },
                  { value: 1.0, label: "常 1.0×" },
                  { value: 1.5, label: "强 1.5×" },
                ] as const).map(opt => (
                  <button
                    key={opt.value}
                    type="button"
                    className={intensity === opt.value ? "is-active" : ""}
                    onClick={() => setIntensity(opt.value)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {topDeltas.length > 0 && (
                <div className="pocket-interact-deltas">
                  {topDeltas.map(item => (
                    <span key={item.name} className={item.delta > 0 ? "is-up" : "is-down"}>
                      {item.name} {item.delta > 0 ? "+" : ""}{item.delta}
                    </span>
                  ))}
                </div>
              )}
            </div>
            {POCKET_EMOTION_EVENT_GROUPS.map(group => (
              <div key={group.title} className="pocket-interact-group">
                <h5>{group.title}</h5>
                <div className="pocket-interact-grid">
                  {group.kinds.map(kind => (
                    <button key={kind} type="button" onClick={() => onStimulus(kind, intensity)}>
                      {POCKET_EMOTION_EVENT_LABELS[kind]}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {onResetEmotion && (
              <button type="button" className="pocket-emotion-reset" onClick={onResetEmotion}>
                <RotateCcw size={12} />平复事件与惊惧记录
              </button>
            )}
          </section>
        ) : view === "profile" && onUpdateProfile ? (
          <section className="pocket-emotion-profile">
            <div className="pocket-emotion-row">
              <label htmlFor="pocket-emotion-zodiac">星座</label>
              <select
                id="pocket-emotion-zodiac"
                value={person.emotionProfile?.zodiac || ""}
                onChange={event => patchProfile({ zodiac: (event.target.value || undefined) as PocketZodiac | undefined })}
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

            <div className="pocket-emotion-row">
              <label htmlFor="pocket-emotion-cycle">周期起始{snapshot.cycle.day > 0 ? ` · 第${snapshot.cycle.day}天` : ""}</label>
              <input
                id="pocket-emotion-cycle"
                type="date"
                value={person.emotionProfile?.cycleStart || ""}
                onChange={event => patchProfile({ cycleStart: event.target.value || undefined })}
              />
            </div>

            {person.emotionProfile && (
              <button type="button" className="pocket-emotion-reset" onClick={() => onUpdateProfile(undefined)}>
                <RotateCcw size={12} />恢复自动推断底色
              </button>
            )}
          </section>
        ) : (
          <>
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
                    <span key={`${event.at}:${idx}`}>{POCKET_EMOTION_EVENT_LABELS[event.kind]}{event.why ? ` · ${event.why}` : ""}</span>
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
                const value = state?.hormones[item.key];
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
