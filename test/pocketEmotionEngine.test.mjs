import assert from "node:assert/strict";
import test from "node:test";
import {
  applyPocketEmotionEvent,
  classifyPocketEmotionEvent,
  computeCycleInfo,
  computeDecayedHormoneHint,
  computePocketEmotionSnapshot,
  createDefaultEmotionState,
  decayEmotionState,
  effectivePocketPersonality,
  finalizePocketEmotionTurn,
  formatPocketEmotionPromptContext,
  isRoutineNight,
  normalizePocketEmotionProfile,
  normalizePocketEmotionState,
  POCKET_HORMONE_REST,
  triggerPocketEmotionStimulus,
  zodiacFromMonthDay,
} from "../src/pocketEmotionEngine.ts";
import { emptyPocketState, makePocketContact, normalizePocketState } from "../src/pocketPhoneState.ts";
import { buildSharedPocketConversation } from "../src/pocketPhoneContext.ts";
import { pocketNotesConversation } from "../src/pocketNotesState.ts";
import { pocketMomentActors } from "../src/pocketMomentsState.ts";

test("event classifier handles CN/EN triggers, attachments, voice transcripts, and weak-word subject guard", () => {
  assert.equal(classifyPocketEmotionEvent("你今天真好看")?.kind, "praise");
  assert.equal(classifyPocketEmotionEvent("我好想你，抱抱")?.kind, "hug");
  assert.equal(classifyPocketEmotionEvent("今天天气不错"), null);
  assert.equal(classifyPocketEmotionEvent("你今天真不错")?.kind, "praise");
  assert.equal(classifyPocketEmotionEvent("外面打雷了")?.kind, "thunder");
  assert.equal(classifyPocketEmotionEvent("goodnight, off to bed")?.kind, "goodnight");
  assert.equal(classifyPocketEmotionEvent("watching a scary movie")?.kind, "horror");
  assert.deepEqual(classifyPocketEmotionEvent("[转账:520:给你买奶茶]"), { kind: "hug", intensity: 1, why: "转账", label: "亲近" });
  assert.equal(classifyPocketEmotionEvent("[语音:8:你今天真温柔]")?.kind, "praise");
  assert.equal(classifyPocketEmotionEvent("[位置:花店门口:梧桐街12号]")?.kind, "miss");
});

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

test("interactive 9-hormone stimulus applies soft saturation, habituation, previousHormones, and curve points", () => {
  const t0 = "2026-10-08T20:00:00Z";
  const s1 = triggerPocketEmotionStimulus(undefined, "praise", { intensity: 1.0, nowIso: t0 });
  assert.ok(s1.hormones.dopamine > POCKET_HORMONE_REST.dopamine);
  assert.ok(s1.hormones.cortisol < POCKET_HORMONE_REST.cortisol);
  assert.equal(s1.previousHormones, undefined);
  assert.equal(s1.emotion.curve.length, 1);

  const s2 = triggerPocketEmotionStimulus(s1, "praise", { intensity: 1.0, nowIso: "2026-10-08T20:05:00Z" });
  assert.deepEqual(s2.previousHormones, s1.hormones);
  const gain1 = s1.hormones.dopamine - POCKET_HORMONE_REST.dopamine;
  const gain2 = s2.hormones.dopamine - s1.hormones.dopamine;
  assert.ok(gain2 > 0 && gain2 < gain1);
  assert.equal(s2.emotion.curve.length, 2);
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
    incomingTexts: ["随便你"],
  });
  assert.equal(emotion.events.length, 1);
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
