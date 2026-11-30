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
  normalizePocketEmotionProfile,
  normalizePocketEmotionState,
  POCKET_HORMONE_REST,
} from "../src/pocketEmotionEngine.ts";
import { emptyPocketState, makePocketContact, normalizePocketState } from "../src/pocketPhoneState.ts";
import { buildSharedPocketConversation } from "../src/pocketPhoneContext.ts";

test("event classifier handles CN/EN triggers and weak-word subject guard", () => {
  assert.equal(classifyPocketEmotionEvent("你今天真好看")?.kind, "praise");
  assert.equal(classifyPocketEmotionEvent("我好想你，抱抱")?.kind, "hug");
  assert.equal(classifyPocketEmotionEvent("今天天气不错"), null);
  assert.equal(classifyPocketEmotionEvent("你今天真不错")?.kind, "praise");
  assert.equal(classifyPocketEmotionEvent("外面打雷了")?.kind, "thunder");
  assert.equal(classifyPocketEmotionEvent("goodnight, off to bed")?.kind, "goodnight");
  assert.equal(classifyPocketEmotionEvent("watching a scary movie")?.kind, "horror");
});

test("9-hormone emotion synthesis computes 3D coordinates, layered labels, and stubborn masking", () => {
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
  assert.equal(angryStubborn.masked, true);
});

test("habituation, fear decay, physiological cycle, and curve recording behave deterministically", () => {
  const t0 = "2026-10-08T22:00:00Z";
  let state = createDefaultEmotionState(t0);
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

test("finalizePocketEmotionTurn, normalization, and prompt injection round-trip cleanly", () => {
  const contact = makePocketContact({
    name: "奶糖",
    avatar: "/touxiang/1.png",
    personality: "双子座，喜欢画画，嘴硬心软",
    greeting: "",
    sourceLabel: "自定义",
  });
  const effective = effectivePocketPersonality(undefined, contact.personality);
  assert.equal(effective.zodiac, "双子座");

  const profile = normalizePocketEmotionProfile({ zodiac: "天蝎座", courage: 35, cycleStart: "2026-10-01", personality: { stubbornness: 0.8 } });
  const emotion = finalizePocketEmotionTurn(undefined, { ...POCKET_HORMONE_REST, oxytocin: 78, dopamine: 72 }, {
    nowIso: "2026-10-08T15:00:00Z",
    profile,
    personalityText: contact.personality,
    incomingTexts: ["你今天真好看"],
  });
  assert.equal(emotion.events.length, 1);
  assert.equal(emotion.curve.length, 1);
  assert.deepEqual(normalizePocketEmotionState(JSON.parse(JSON.stringify(emotion))), emotion);

  const saved = {
    ...emptyPocketState(),
    contacts: [{ ...contact, emotionProfile: profile, innerState: { monologue: "有点开心", hormones: POCKET_HORMONE_REST, emotion, updatedAt: "2026-10-08T15:00:00Z" } }],
  };
  assert.deepEqual(normalizePocketState(JSON.parse(JSON.stringify(saved))), saved);

  const promptText = formatPocketEmotionPromptContext(computePocketEmotionSnapshot(POCKET_HORMONE_REST, emotion, profile, "2026-10-08T15:00:00Z"));
  assert.match(promptText, /愉悦度/);
  const conversation = buildSharedPocketConversation(saved.contacts[0], { nickname: "小月", bio: "" }, [], [], []);
  assert.match(conversation[0].content, /【当前情绪引擎状态】/);
});
