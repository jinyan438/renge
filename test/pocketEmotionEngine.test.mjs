import assert from "node:assert/strict";
import test from "node:test";
import {
  applyEmotionEventToHormones,
  applyHormonesToEmotionState,
  applyPocketEmotionEvent,
  computeCycleInfo,
  computeDecayedHormoneHint,
  computePocketEmotionSnapshot,
  createDefaultEmotionState,
  createInitialPocketEmotionProfile,
  decayEmotionState,
  describePocketCycleSymptoms,
  effectivePocketPersonality,
  finalizePocketEmotionTurn,
  formatPocketEmotionPromptContext,
  formatPocketMainStoryEmotionContext,
  isRoutineNight,
  normalizePocketCycleStart,
  normalizePocketEmotionProfile,
  normalizePocketEmotionState,
  POCKET_HORMONE_REST,
  POCKET_ZODIAC_COURAGE,
  POCKET_ZODIACS,
  rollPocketZodiacTraits,
  zodiacFromMonthDay,
} from "../src/pocketEmotionEngine.ts";
import { applyPocketInteraction } from "../src/pocketPhoneInner.ts";
import { emptyPocketState, makePocketContact, normalizePocketState } from "../src/pocketPhoneState.ts";
import { buildSharedPocketConversation } from "../src/pocketPhoneContext.ts";
import { pocketNotesConversation } from "../src/pocketNotesState.ts";
import { pocketMomentActors } from "../src/pocketMomentsState.ts";

test("persona text auto-infers zodiac from birthday, stubbornness, courage, and night-owl routine", () => {
  assert.equal(zodiacFromMonthDay(6, 15), "双子座");
  assert.equal(zodiacFromMonthDay(12, 25), "摩羯座");
  const resolved = effectivePocketPersonality(undefined, "生日：11月8日，典型傲娇嘴硬，其实很黏人，胆小怕打雷，是个夜猫子");
  assert.equal(resolved.zodiac, "天蝎座");
  assert.ok(resolved.personality.stubbornness > 0.7);
  assert.equal(resolved.courage, 24);
  assert.equal(resolved.sleepTime, "02:00");
  assert.equal(resolved.wakeTime, "10:00");
  assert.equal(resolved.proactiveLevel, 2);

  // Night owl at 00:30 local is NOT in sleep window, whereas standard 23:30~07:30 is
  const midnight = new Date(2026, 9, 8, 0, 30, 0);
  assert.equal(isRoutineNight(midnight, "02:00", "10:00"), false);
  assert.equal(isRoutineNight(midnight, "23:30", "07:30"), true);
});

test("9-hormone emotion synthesis computes 3D coordinates, layered labels, stubborn masking, and live decay", () => {
  const now = "2026-10-08T14:00:00Z";
  const happy = computePocketEmotionSnapshot(
    { ...POCKET_HORMONE_REST, dopamine: 88, oxytocin: 78, serotonin: 80, endorphins: 68, cortisol: 10, gaba: 65 },
    createDefaultEmotionState(now),
    { personality: { stubbornness: 0.2 } },
    now,
  );
  assert.ok(happy.valence > 75);
  assert.equal(happy.masked, false);
  assert.match(happy.outer, /开心|想你|心软/);

  const hurtStubborn = computePocketEmotionSnapshot(
    { ...POCKET_HORMONE_REST, dopamine: 22, oxytocin: 30, serotonin: 25, cortisol: 68, norepinephrine: 30, gaba: 48 },
    createDefaultEmotionState(now),
    { personality: { stubbornness: 0.85 } },
    now,
  );
  assert.ok(hurtStubborn.valence < 42);
  assert.equal(hurtStubborn.inner, "委屈");
  assert.equal(hurtStubborn.outer, "别扭");
  assert.equal(hurtStubborn.masked, true);

  const angryStubborn = computePocketEmotionSnapshot(
    { ...POCKET_HORMONE_REST, dopamine: 22, oxytocin: 30, serotonin: 25, cortisol: 68, norepinephrine: 60, gaba: 25 },
    createDefaultEmotionState(now),
    { personality: { stubbornness: 0.85 } },
    now,
  );
  assert.equal(angryStubborn.inner, "生气");
  assert.equal(angryStubborn.outer, "别扭");

  // Live story-clock metabolism decays acute norepinephrine/cortisol without mutating raw saved hormones
  const later = "2026-10-08T17:00:00Z";
  const metabolized = computePocketEmotionSnapshot(
    { ...POCKET_HORMONE_REST, norepinephrine: 92, cortisol: 78 },
    createDefaultEmotionState(now),
    undefined,
    later,
    undefined,
    now,
  );
  assert.equal(metabolized.elapsedMinutes, 180);
  assert.equal(metabolized.hormones.norepinephrine, 92);
  assert.ok(metabolized.effectiveHormones.norepinephrine < 40);
  assert.match(formatPocketEmotionPromptContext(metabolized), /生理代谢参考/);
});

test("habituation, fear decay, physiological cycle, and curve recording behave deterministically", () => {
  const t0 = "2026-10-08T22:00:00Z";
  const state = createDefaultEmotionState(t0);
  const first = applyPocketEmotionEvent(state, "praise", 1.0, "好看", t0);
  const delta1 = first.relation.affection - state.relation.affection;
  const second = applyPocketEmotionEvent(first, "praise", 1.0, "好看", "2026-10-08T22:05:00Z");
  const delta2 = second.relation.affection - first.relation.affection;
  assert.ok(delta1 > 0 && delta2 > 0 && delta2 < delta1);

  const scared = applyPocketEmotionEvent(second, "horror", 1.0, "鬼片", "2026-10-08T22:10:00Z", { courage: 20 });
  assert.ok(scared.fear && scared.fear.value > 50);
  const after90m = decayEmotionState(scared, "2026-10-08T23:40:00Z");
  assert.ok(after90m.fear && after90m.fear.value < scared.fear.value * 0.6);
  const after10h = decayEmotionState(scared, "2026-10-09T08:10:00Z");
  assert.equal(after10h.fear, undefined);

  const period = computeCycleInfo("2026-10-06", "2026-10-08T10:00:00Z");
  assert.equal(period.day, 3);
  assert.equal(period.stage, "经期");
  const ovulation = computeCycleInfo("2026-09-25", "2026-10-08T10:00:00Z");
  assert.equal(ovulation.stage, "排卵前后");

  const decayedHormones = computeDecayedHormoneHint({ ...POCKET_HORMONE_REST, norepinephrine: 90, cortisol: 85 }, 120, 0.7);
  assert.ok(decayedHormones.norepinephrine < 40);
  assert.ok(decayedHormones.cortisol < 60);
});

test("finalizePocketEmotionTurn, normalization, and cross-app Notes/Moments sync round-trip cleanly", () => {
  const contact = makePocketContact({
    name: "奶糖",
    avatar: "/touxiang/1.png",
    personality: "双子座，喜欢画画，嘴硬心软",
    greeting: "",
    sourceLabel: "自定义",
  });
  const profile = normalizePocketEmotionProfile({
    zodiac: "天蝎座",
    courage: 35,
    cycleStart: "2026-10-01",
    sleepTime: "01:00",
    wakeTime: "09:00",
    proactiveLevel: 2,
    personality: { stubbornness: 0.85 },
  });
  const hurtHormones = { ...POCKET_HORMONE_REST, dopamine: 22, oxytocin: 30, serotonin: 25, cortisol: 68, norepinephrine: 30, gaba: 48 };
  const emotion = finalizePocketEmotionTurn(undefined, hurtHormones, {
    nowIso: "2026-10-08T15:00:00Z",
    profile,
    personalityText: contact.personality,
    trigger: "冷淡敷衍",
  });
  assert.equal(emotion.events.length, 1);
  assert.equal(emotion.events[0].kind, "semantic");
  assert.equal(emotion.events[0].why, "冷淡敷衍");
  assert.equal(emotion.curve.length, 1);
  assert.deepEqual(normalizePocketEmotionState(JSON.parse(JSON.stringify(emotion))), emotion);

  const saved = {
    ...emptyPocketState(),
    contacts: [{ ...contact, emotionProfile: profile, innerState: { monologue: "其实很难过", hormones: hurtHormones, emotion, updatedAt: "2026-10-08T15:00:00Z" } }],
  };
  assert.deepEqual(normalizePocketState(JSON.parse(JSON.stringify(saved))), saved);

  // WeChat prompt includes emotion engine state
  const wechatConv = buildSharedPocketConversation(saved.contacts[0], { nickname: "小月", bio: "" }, [], [], [], "reply", undefined, undefined, "2026-10-08T15:00:00Z");
  assert.match(wechatConv[0].content, /【当前情绪引擎状态】/);
  assert.match(wechatConv[0].content, /外显表情「别扭」，内心真实情绪「委屈」/);

  // Private Notes prompt receives inner mood cue without leaking WeChat output rules
  const notesTask = pocketNotesConversation(saved.contacts[0], []);
  const notesConv = buildSharedPocketConversation(notesTask, { nickname: "小月", bio: "" }, [], [], [], "reply", undefined, undefined, "2026-10-08T15:00:00Z");
  assert.match(notesConv[0].content, /手机主人当前私密心绪：内心真实情绪「委屈」（外显「别扭」）/);
  assert.doesNotMatch(notesConv[0].content, /9 项激素|微信回复规则/);

  // Moments actors carry currentMood summary and metabolize when story clock advances
  const circle = pocketMomentActors(saved, "", { nickname: "小月", bio: "", avatarImage: "" });
  assert.equal(circle.friends[0].currentMood, "外显「别扭」/内心「委屈」");
  const nextDaySaved = { ...saved, wechatClock: { initialTime: "2026-10-09T15:00:00Z", initialRealTime: Date.now() } };
  const nextDayCircle = pocketMomentActors(nextDaySaved, "", { nickname: "小月", bio: "", avatarImage: "" });
  assert.notEqual(nextDayCircle.friends[0].currentMood, "外显「别扭」/内心「委屈」");
});

test("every zodiac distributes the 7 base traits sharply and sets distinct courage when persona does not override it", () => {
  const courages = new Set();
  for (const sign of POCKET_ZODIACS) {
    const resolved = effectivePocketPersonality({ zodiac: sign }, "普通朋友");
    const values = [
      ...Object.values(resolved.personality).map(v => Math.round(v * 100)),
      resolved.courage,
    ];
    const spread = Math.max(...values) - Math.min(...values);
    assert.ok(spread >= 50, `${sign} expected spread >= 50, got ${spread} (${values.join(", ")})`);
    assert.equal(resolved.courage, POCKET_ZODIAC_COURAGE[sign]);
    courages.add(resolved.courage);
  }
  assert.equal(courages.size, POCKET_ZODIACS.length);
  assert.equal(effectivePocketPersonality({ zodiac: "白羊座" }, "胆小怕打雷").courage, 24);
});

test("initial emotion profile auto-matches or randomizes zodiac and proactive level and defaults female cycle to random MM-DD", () => {
  // Explicit birthday & proactive keywords take precedence
  const explicit = createInitialPocketEmotionProfile("生日：11月8日，很黏人", "female", undefined, () => 0.25);
  assert.equal(explicit.zodiac, "天蝎座");
  assert.equal(explicit.proactiveLevel, 2);
  assert.equal(explicit.cycleEnabled, true);
  assert.match(explicit.cycleStart || "", /^\d{2}-\d{2}$/);

  // Trait-based zodiac matching
  const coldStubborn = createInitialPocketEmotionProfile("高冷寡言，理性克制，沉稳抗压", "male", undefined, () => 0);
  assert.ok(["摩羯座", "天蝎座", "处女座", "金牛座"].includes(coldStubborn.zodiac));
  assert.equal(coldStubborn.proactiveLevel, 0);
  assert.equal(coldStubborn.cycleEnabled, undefined);
  assert.equal(coldStubborn.cycleStart, undefined);

  // Neutral persona falls back to random zodiac across all 12 signs & proactive levels 0..2
  const pickedZodiacs = new Set();
  const pickedLevels = new Set();
  for (let i = 0; i < 12; i++) {
    const r = (i + 0.1) / 12;
    const p = createInitialPocketEmotionProfile("普通邻居", "female", undefined, () => r);
    pickedZodiacs.add(p.zodiac);
    pickedLevels.add(p.proactiveLevel);
    assert.equal(p.cycleEnabled, true);
    assert.match(p.cycleStart || "", /^\d{2}-\d{2}$/);
  }
  assert.equal(pickedZodiacs.size, 12);
  assert.deepEqual([...pickedLevels].sort(), [0, 1, 2]);
});

test("cycle start normalizes MM-DD and legacy YYYY-MM-DD and rolls cleanly across year boundaries and Feb 29", () => {
  assert.equal(normalizePocketCycleStart("05-04"), "05-04");
  assert.equal(normalizePocketCycleStart("2025-05-04"), "05-04");
  assert.equal(normalizePocketCycleStart("02-29"), "02-29");
  assert.equal(normalizePocketCycleStart("02-30"), undefined);
  assert.equal(normalizePocketCycleStart("04-31"), undefined);
  assert.equal(normalizePocketCycleStart("13-01"), undefined);
  assert.equal(normalizePocketCycleStart("bad"), undefined);

  assert.equal(computeCycleInfo("12-30", "2026-12-30T10:00:00Z").day, 1);
  assert.equal(computeCycleInfo("12-30", "2026-12-31T10:00:00Z").day, 2);
  assert.equal(computeCycleInfo("12-30", "2027-01-01T10:00:00Z").day, 3);
  assert.equal(computeCycleInfo("2025-12-30", "2027-01-01T10:00:00Z").day, 3);
  // Non-leap year clamps Feb 29 to Feb 28 cleanly
  assert.equal(computeCycleInfo("02-29", "2025-02-28T10:00:00Z").day, 1);
  assert.equal(computeCycleInfo("02-29", "2025-03-01T10:00:00Z").day, 2);
});

test("rollPocketZodiacTraits jitters all 7 traits within ±10, clamps cleanly, and keeps existing overrides", () => {
  const low = rollPocketZodiacTraits("白羊座", "普通朋友", () => 0);
  const mid = rollPocketZodiacTraits("白羊座", "普通朋友", () => 0.5);
  const high = rollPocketZodiacTraits("白羊座", "普通朋友", () => 0.999);
  assert.equal(low.personality.warmth, 0.78);
  assert.equal(low.courage, 78);
  assert.equal(mid.personality.warmth, 0.88);
  assert.equal(mid.courage, 88);
  assert.equal(high.personality.warmth, 0.98);
  assert.equal(high.courage, 98);

  // Clamping at boundaries
  const piscesHigh = rollPocketZodiacTraits("双鱼座", "敏感", () => 0.999);
  assert.equal(piscesHigh.personality.sensitivity, 1);
  const capricornLow = rollPocketZodiacTraits("摩羯座", "高冷", () => 0);
  assert.equal(capricornLow.personality.warmth, 0);

  // Same zodiac produces different 7-trait rolls within ±10 while preserving explicit overrides
  let idxA = 0;
  const seqA = [0.05, 0.9, 0.2, 0.8, 0.1, 0.7, 0.95];
  const a = createInitialPocketEmotionProfile("普通朋友", "female", { zodiac: "白羊座" }, () => seqA[idxA++ % seqA.length]);
  let idxB = 0;
  const seqB = [0.85, 0.1, 0.75, 0.15, 0.9, 0.2, 0.05];
  const b = createInitialPocketEmotionProfile("普通朋友", "female", { zodiac: "白羊座" }, () => seqB[idxB++ % seqB.length]);
  assert.notDeepEqual(a.personality, b.personality);
  assert.notEqual(a.courage, b.courage);

  const base = effectivePocketPersonality({ zodiac: "白羊座" }, "普通朋友");
  for (const profile of [a, b]) {
    for (const key of Object.keys(base.personality)) {
      const diff = Math.abs(Math.round(profile.personality[key] * 100) - Math.round(base.personality[key] * 100));
      assert.ok(diff <= 10, `${key} diff ${diff} > 10`);
    }
    assert.ok(Math.abs(profile.courage - base.courage) <= 10);
  }

  const overridden = createInitialPocketEmotionProfile(
    "普通朋友",
    "female",
    { zodiac: "白羊座", personality: { warmth: 0.3 }, courage: 20 },
    () => 0.999,
  );
  assert.equal(overridden.personality.warmth, 0.3);
  assert.equal(overridden.courage, 20);
  assert.equal(overridden.personality.optimism, 0.92);
});

test("bidirectional emotion engine <-> hormone coupling updates relation, body, hormones, snapshot, and curve coherently", () => {
  const t0 = "2026-10-08T14:00:00Z";
  const baseState = createDefaultEmotionState(t0);

  // Positive hormone surge increases relation & stamina and reduces sleepiness
  const positiveHormones = {
    ...POCKET_HORMONE_REST,
    oxytocin: 75,
    dopamine: 72,
    serotonin: 74,
    endorphins: 60,
    thyroid: 66,
    norepinephrine: 55,
    cortisol: 10,
  };
  const afterPositive = finalizePocketEmotionTurn(baseState, positiveHormones, {
    nowIso: t0,
    previousHormones: POCKET_HORMONE_REST,
  });
  assert.ok(afterPositive.relation.affection > baseState.relation.affection);
  assert.ok(afterPositive.relation.trust > baseState.relation.trust);
  assert.ok(afterPositive.relation.security > baseState.relation.security);
  assert.ok(afterPositive.relation.dependence > baseState.relation.dependence);
  assert.ok(afterPositive.relation.rapport > baseState.relation.rapport);
  assert.ok(afterPositive.body.stamina > baseState.body.stamina);
  assert.ok(afterPositive.body.sleepiness < baseState.body.sleepiness);

  // Negative stress spike lowers security, trust, and affection
  const stressedHormones = {
    ...POCKET_HORMONE_REST,
    cortisol: 65,
    serotonin: 28,
    oxytocin: 30,
    gaba: 30,
  };
  const afterStress = finalizePocketEmotionTurn(baseState, stressedHormones, {
    nowIso: t0,
    previousHormones: POCKET_HORMONE_REST,
  });
  assert.ok(afterStress.relation.security < baseState.relation.security);
  assert.ok(afterStress.relation.trust < baseState.relation.trust);
  assert.ok(afterStress.relation.affection < baseState.relation.affection);

  // Zero hormone delta causes zero hormone-driven drift
  const unchanged = applyHormonesToEmotionState(baseState, POCKET_HORMONE_REST, POCKET_HORMONE_REST);
  assert.equal(unchanged, baseState);

  // Disliked person hearing "抱抱/喜欢你": pure AI-semantic repulsion lowers relation without keyword boost
  const dislikedBase = {
    ...baseState,
    relation: { affection: 28, trust: 30, security: 35, dependence: 18, rapport: 22 },
  };
  const repulsion = finalizePocketEmotionTurn(dislikedBase, {
    ...POCKET_HORMONE_REST,
    cortisol: 72,
    norepinephrine: 62,
    oxytocin: 22,
    serotonin: 26,
    dopamine: 25,
    gaba: 28,
  }, {
    nowIso: t0,
    previousHormones: POCKET_HORMONE_REST,
    relationDelta: { affection: -6, trust: -5, security: -5, dependence: -3, rapport: -4 },
    trigger: "被反感的人说喜欢，感到恶心",
  });
  assert.ok(repulsion.relation.affection < dislikedBase.relation.affection);
  assert.ok(repulsion.relation.trust < dislikedBase.relation.trust);
  assert.ok(repulsion.relation.security < dislikedBase.relation.security);
  assert.ok(repulsion.relation.dependence < dislikedBase.relation.dependence);
  assert.ok(repulsion.relation.rapport < dislikedBase.relation.rapport);
  assert.equal(repulsion.events[0].kind, "semantic");
  assert.equal(repulsion.events[0].why, "被反感的人说喜欢，感到恶心");

  // Semantic relationDelta wins on opposing direction (e.g. external danger raises cortisol yet trust rises)
  const dangerBonded = finalizePocketEmotionTurn(baseState, {
    ...POCKET_HORMONE_REST,
    cortisol: 75,
    norepinephrine: 70,
  }, {
    nowIso: t0,
    previousHormones: POCKET_HORMONE_REST,
    relationDelta: { trust: 5 },
    fear: { value: 64, why: "暗巷异响" },
    trigger: "一起躲开危险",
  });
  assert.equal(dangerBonded.relation.trust, baseState.relation.trust + 5);
  assert.equal(dangerBonded.fear?.why, "暗巷异响");
  assert.equal(dangerBonded.fear?.value, 64);

  // fear: null clears active fear
  const relieved = finalizePocketEmotionTurn(dangerBonded, POCKET_HORMONE_REST, {
    nowIso: "2026-10-08T14:02:00Z",
    previousHormones: { ...POCKET_HORMONE_REST, cortisol: 75, norepinephrine: 70 },
    fear: null,
  });
  assert.equal(relieved.fear, undefined);

  // Structured fear hormone delta scales with courage
  const timidScared = applyEmotionEventToHormones(POCKET_HORMONE_REST, "horror", 1.0, { courage: 15 });
  const braveScared = applyEmotionEventToHormones(POCKET_HORMONE_REST, "horror", 1.0, { courage: 85 });
  assert.ok(timidScared.norepinephrine > braveScared.norepinephrine);
  assert.ok(timidScared.cortisol > braveScared.cortisol);

  // applyPocketInteraction updates both hormones and curve when monologue baseline already exists
  const contact = makePocketContact({ name: "奶糖", avatar: "/touxiang/1.png", personality: "热情", greeting: "", sourceLabel: "自定义" });
  const initializedState = {
    ...emptyPocketState(),
    contacts: [{ ...contact, innerState: { monologue: "刚才还在想她", hormones: { ...POCKET_HORMONE_REST }, emotion: baseState, updatedAt: t0 } }],
  };
  const afterComment = applyPocketInteraction(initializedState, contact.id, "momentComment", "2026-10-08T14:05:00Z");
  const updatedInner = afterComment.contacts[0].innerState;
  assert.ok(updatedInner.hormones.dopamine > POCKET_HORMONE_REST.dopamine);
  assert.ok(updatedInner.hormones.oxytocin > POCKET_HORMONE_REST.oxytocin);
  assert.equal(updatedInner.previousHormones.dopamine, POCKET_HORMONE_REST.dopamine);
  assert.equal(updatedInner.emotion.curve.length, 1);

  // Relation feeds back into computePocketEmotionSnapshot valence & control
  const highRel = { ...baseState, relation: { affection: 90, trust: 90, security: 90, dependence: 75, rapport: 90 } };
  const lowRel = { ...baseState, relation: { affection: 25, trust: 25, security: 25, dependence: 20, rapport: 25 } };
  const snapHigh = computePocketEmotionSnapshot(POCKET_HORMONE_REST, highRel, undefined, t0);
  const snapLow = computePocketEmotionSnapshot(POCKET_HORMONE_REST, lowRel, undefined, t0);
  assert.ok(snapHigh.valence > snapLow.valence);
  assert.ok(snapHigh.control > snapLow.control);

  // Sleepiness > 80 no longer masks strong emotions, while calm sleepy state stays "困到走神"
  const sleepyState = { ...baseState, body: { ...baseState.body, sleepiness: 88 } };
  const sleepyHurt = computePocketEmotionSnapshot(
    { ...POCKET_HORMONE_REST, dopamine: 22, oxytocin: 30, serotonin: 25, cortisol: 68, norepinephrine: 30, gaba: 48 },
    sleepyState,
    { personality: { stubbornness: 0.2 } },
    t0,
  );
  assert.equal(sleepyHurt.inner, "委屈");
  const sleepyCalm = computePocketEmotionSnapshot(
    { ...POCKET_HORMONE_REST, dopamine: 48, serotonin: 55, oxytocin: 50, cortisol: 20, norepinephrine: 20, gaba: 60 },
    sleepyState,
    undefined,
    t0,
  );
  assert.equal(sleepyCalm.inner, "困到走神");
  const promptCtx = formatPocketEmotionPromptContext(sleepyCalm);
  assert.match(promptCtx, /情绪与激素联动参考/);

  const semanticCtx = formatPocketEmotionPromptContext(computePocketEmotionSnapshot(POCKET_HORMONE_REST, repulsion, undefined, t0));
  assert.match(semanticCtx, /近期情绪触因：被反感的人说喜欢，感到恶心/);
  assert.doesNotMatch(semanticCtx, /情绪触因\(/);
});

test("cycle symptom descriptions and main-story emotion formatter expose zodiac, 7 traits, hormones, mood, and menstrual symptoms", () => {
  assert.equal(describePocketCycleSymptoms({ day: 0, stage: "", estrogen: 50, progesterone: 50 }), "");
  const earlyPeriod = describePocketCycleSymptoms({ day: 1, stage: "经期", estrogen: 20, progesterone: 18 });
  assert.match(earlyPeriod, /经血排出/);
  assert.match(earlyPeriod, /卫生用品/);
  assert.match(earlyPeriod, /痛经|小腹坠胀/);
  assert.match(earlyPeriod, /虚弱/);
  assert.match(earlyPeriod, /不稳定/);
  const latePeriod = describePocketCycleSymptoms({ day: 4, stage: "经期", estrogen: 25, progesterone: 20 });
  assert.match(latePeriod, /仍有经血排出/);
  assert.match(describePocketCycleSymptoms({ day: 25, stage: "经前", estrogen: 35, progesterone: 40 }), /PMS|经前/);
  assert.match(describePocketCycleSymptoms({ day: 13, stage: "排卵前后", estrogen: 95, progesterone: 25 }), /排卵前后/);
  assert.match(describePocketCycleSymptoms({ day: 18, stage: "黄体期", estrogen: 50, progesterone: 80 }), /黄体期/);
  assert.match(describePocketCycleSymptoms({ day: 7, stage: "经期后", estrogen: 40, progesterone: 25 }), /经期后/);

  const now = "2026-10-08T15:00:00Z";
  const snapshot = computePocketEmotionSnapshot(
    { ...POCKET_HORMONE_REST, cortisol: 68, serotonin: 30, oxytocin: 38, dopamine: 28, norepinephrine: 34, gaba: 40 },
    createDefaultEmotionState(now),
    {
      zodiac: "天蝎座",
      courage: 22,
      cycleEnabled: true,
      cycleStart: "10-08",
      proactiveLevel: 2,
      personality: { warmth: 0.72, sensitivity: 0.84, resilience: 0.25, optimism: 0.30, openness: 0.45, stubbornness: 0.88 },
    },
    now,
  );
  const block = formatPocketMainStoryEmotionContext(
    { name: "苏晚", nickname: "晚晚" },
    snapshot,
    { latestMonologue: "肚子疼得厉害，不想让他看出来。" },
  );
  assert.match(block, /角色「苏晚」（昵称：晚晚）/);
  assert.match(block, /天蝎座/);
  for (const label of ["热情 72", "敏感 84", "韧性 25", "乐观 30", "开放 45", "嘴硬 88", "胆量 22"]) {
    assert.ok(block.includes(label), `expected ${label} in main story block`);
  }
  assert.match(block, /嘴硬口是心非/);
  assert.match(block, /胆小怕惊/);
  assert.match(block, /经血排出/);
  assert.match(block, /痛经|小腹坠胀/);
  assert.match(block, /多巴胺|血清素|催产素|皮质醇|去甲肾上腺素|GABA|性激素|甲状腺素/);
  assert.match(block, /肚子疼得厉害/);
  assert.match(block, /外显「.*」\/ 内心真实「.*」/);
});
