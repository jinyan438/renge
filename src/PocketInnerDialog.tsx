import { useState, type CSSProperties, type RefObject } from "react";
import { Activity, Heart, SlidersHorizontal, Sparkles, X } from "lucide-react";
import { POCKET_HORMONES } from "./pocketPhoneInner";
import { pocketDisplayName, safePocketAvatar, type PocketGroupMember } from "./pocketPhoneState";
import {
  computePocketEmotionSnapshot,
  effectivePocketPersonality,
  POCKET_EMOTION_AXES,
  POCKET_EMOTION_EVENT_LABELS,
  POCKET_ZODIACS,
  type PocketEmotionCurvePoint,
  type PocketEmotionProfile,
  type PocketZodiac,
} from "./pocketEmotionEngine";

function EmotionCurve({ points }: { points: PocketEmotionCurvePoint[] }) {
  if (points.length < 2) return null;
  const w = 240;
  const h = 56;
  const pad = 4;
  const toPath = (values: number[]) => values.map((v, i) => {
    const x = pad + (i / (values.length - 1)) * (w - pad * 2);
    const y = h - pad - (Math.max(0, Math.min(100, v)) / 100) * (h - pad * 2);
    return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
  return (
    <div className="pocket-emotion-curve">
      <div className="pocket-emotion-curve-head">
        <span><Activity size={11} />情绪曲线</span>
        <span className="pocket-emotion-curve-legend"><i>愉悦</i><b>唤醒</b></span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
        <line x1={pad} y1={h / 2} x2={w - pad} y2={h / 2} className="is-mid" />
        <path d={toPath(points.map(p => p.arousal))} className="is-arousal" />
        <path d={toPath(points.map(p => p.valence))} className="is-valence" />
      </svg>
    </div>
  );
}

export function PocketPhoneInner({
  person,
  dialogRef,
  nowIso,
  onUpdateProfile,
  onClose,
}: {
  person: PocketGroupMember;
  dialogRef: RefObject<HTMLDivElement | null>;
  nowIso?: string;
  onUpdateProfile?: (profile: PocketEmotionProfile) => void;
  onClose: () => void;
}) {
  const [view, setView] = useState<"state" | "profile">("state");
  const state = person.innerState;
  const snapshot = state?.hormones
    ? computePocketEmotionSnapshot(state.hormones, state.emotion, person.emotionProfile, nowIso, person.personality)
    : undefined;
  const effective = effectivePocketPersonality(person.emotionProfile, person.personality);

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
          {snapshot ? (
            <div className="pocket-mood-tags">
              <span className="pocket-mood-pill is-outer">{snapshot.outer}</span>
              {snapshot.masked && <span className="pocket-mood-pill is-inner">内心 · {snapshot.inner}</span>}
              {snapshot.cycle.stage && <span className="pocket-mood-pill is-cycle">{snapshot.cycle.stage}</span>}
              {snapshot.fear && <span className="pocket-mood-pill is-fear">{snapshot.fear.why}</span>}
            </div>
          ) : <span>此刻的心事</span>}
        </div>
        {onUpdateProfile && (
          <button
            type="button"
            className={view === "profile" ? "is-active" : ""}
            aria-label="性格底色设置"
            aria-pressed={view === "profile"}
            onClick={() => setView(current => current === "state" ? "profile" : "state")}
          >
            <SlidersHorizontal size={14} />
          </button>
        )}
        <button type="button" aria-label="关闭内心独白" onClick={onClose}><X size={17} /></button>
      </header>

      <div className="pocket-inner-scroll">
        {view === "profile" && onUpdateProfile ? (
          <section className="pocket-emotion-profile">
            <h4><SlidersHorizontal size={13} />性格底色</h4>
            <div className="pocket-emotion-row">
              <label htmlFor="pocket-emotion-zodiac">星座</label>
              <select
                id="pocket-emotion-zodiac"
                value={person.emotionProfile?.zodiac || ""}
                onChange={event => patchProfile({ zodiac: (event.target.value || undefined) as PocketZodiac | undefined })}
              >
                <option value="">自动（{effective.zodiac || "默认"}）</option>
                {POCKET_ZODIACS.map(sign => <option key={sign} value={sign}>{sign}</option>)}
              </select>
            </div>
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
                <span>胆量<b>{person.emotionProfile?.courage ?? 45}</b></span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={person.emotionProfile?.courage ?? 45}
                  onChange={event => patchProfile({ courage: Number(event.target.value) })}
                />
              </label>
            </div>
            <div className="pocket-emotion-row">
              <label htmlFor="pocket-emotion-cycle">生理周期起始</label>
              <input
                id="pocket-emotion-cycle"
                type="date"
                value={person.emotionProfile?.cycleStart || ""}
                onChange={event => patchProfile({ cycleStart: event.target.value || undefined })}
              />
            </div>
          </section>
        ) : (
          <>
            <section className="pocket-inner-monologue"><h4><Heart size={13} />内心独白</h4><p>{state?.monologue || "…"}</p></section>
            {snapshot && (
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
                <EmotionCurve points={snapshot.curve} />
                <div className="pocket-emotion-chips">
                  <span>体力 <b>{Math.round(snapshot.body.stamina)}</b></span>
                  <span>困倦 <b>{Math.round(snapshot.body.sleepiness)}</b></span>
                  <span>饥饿 <b>{Math.round(snapshot.body.hunger)}</b></span>
                  <span>好感 <b>{Math.round(snapshot.relation.affection)}</b></span>
                  <span>信任 <b>{Math.round(snapshot.relation.trust)}</b></span>
                  <span>安全感 <b>{Math.round(snapshot.relation.security)}</b></span>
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
            )}
            <section className="pocket-inner-hormones"><h4>激素状态</h4>{POCKET_HORMONES.map(item => {
              const value = state?.hormones[item.key];
              const before = state?.previousHormones?.[item.key];
              const delta = value !== undefined && before !== undefined ? Math.round((value - before) * 10) / 10 : 0;
              return <div className="pocket-hormone" key={item.key} style={{ "--hormone-color": item.color } as CSSProperties}>
                <div><span>{item.name}</span><span>{delta !== 0 && <small className={delta > 0 ? "is-up" : "is-down"}>{delta > 0 ? "+" : ""}{delta}</small>}<b>{value ?? "—"}</b></span></div>
                <div className="pocket-hormone-track" role="progressbar" aria-label={item.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-valuetext={value === undefined ? "尚未生成" : `${value} / 100`}><i style={{ width: `${value ?? 0}%` }} /></div>
              </div>;
            })}</section>
          </>
        )}
      </div>
    </div>
  </div>;
}
