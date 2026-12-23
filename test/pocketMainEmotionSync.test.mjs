import assert from "node:assert/strict";
import test from "node:test";
import { createDefaultEmotionState, POCKET_HORMONE_REST } from "../src/pocketEmotionEngine.ts";
import {
  applyMainChatEmotionUpdateToState,
  buildMainChatPocketEmotionPrompt,
  injectPocketEmotionConversationContext,
  parseMainChatEmotionSyncPayload,
  POCKET_MAIN_EMOTION_CONTEXT_MARKER,
  resetMainChatEmotionSyncTracking,
  resolveMainChatEmotionTargets,
  syncPocketEmotionFromMainChat,
} from "../src/pocketMainEmotionSync.ts";
import { makePocketGroup } from "../src/pocketPhoneGroup.ts";
import { emptyPocketState, makePocketContact } from "../src/pocketPhoneState.ts";
import { clearPocketPhoneRuntimeSession, getPocketSessionRuntime } from "../src/pocketPhoneRuntime.ts";
import {
  clearPocketSessionStorage,
  POCKET_STORAGE_UPDATED,
  readPocketSessionState,
  setPocketPersistentStoreReady,
  writePocketSessionState,
} from "../src/pocketPhoneStorage.ts";

function installMockStorageAndWindow() {
  const store = new Map();
  const events = [];
  const origStorage = globalThis.localStorage;
  const origWindow = globalThis.window;
  const target = new EventTarget();
  const listener = event => events.push(event.detail);
  target.addEventListener(POCKET_STORAGE_UPDATED, listener);

  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    writable: true,
    value: {
      get length() { return store.size; },
      key: i => Array.from(store.keys())[i] ?? null,
      getItem: k => store.has(k) ? store.get(k) : null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
      clear: () => store.clear(),
    },
  });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    writable: true,
    value: target,
  });

  return {
    events,
    restore() {
      target.removeEventListener(POCKET_STORAGE_UPDATED, listener);
      if (origStorage === undefined) delete globalThis.localStorage;
      else Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: origStorage });
      if (origWindow === undefined) delete globalThis.window;
      else Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: origWindow });
    },
  };
}

test("resolveMainChatEmotionTargets respects mode gating, card binding, name mentions, absence cues, and XHS isolation", () => {
  const hero = makePocketContact({ name: "林月", nickname: "阿月", personality: "主角", greeting: "", sourceLabel: "角色卡", sourceCharacterCardId: "card-1" });
  const friend = makePocketContact({ name: "周晴", personality: "朋友", greeting: "", sourceLabel: "自定义" });
  const xhsOnly = { ...makePocketContact({ name: "橘子网友", personality: "网友", greeting: "", sourceLabel: "小红书" }), sourceXiaohongshuActorId: "xhs-1" };
  const state = { ...emptyPocketState(), contacts: [hero, friend, xhsOnly] };

  assert.deepEqual(
    resolveMainChatEmotionTargets(state, { mode: "ai", roleplayCharacterCardId: "card-1", latestUser: "林月你好", finalAssistant: "林月笑了笑" }),
    [],
  );

  const matched = resolveMainChatEmotionTargets(state, {
    mode: "roleplay",
    roleplayCharacterCardId: "card-1",
    roleplayCharacterNames: ["林月"],
    latestUser: "我们别告诉周晴，今天先找橘子网友聊聊",
    finalAssistant: "林月点点头。",
  });
  assert.deepEqual(matched.map(c => c.id), [hero.id]);

  const withFriend = resolveMainChatEmotionTargets(state, {
    mode: "roleplay",
    roleplayCharacterCardId: "card-1",
    latestUser: "周晴在旁边看着",
    finalAssistant: "林月和周晴一起笑了。",
  });
  assert.deepEqual(withFriend.map(c => c.id), [hero.id, friend.id]);

  const soloState = { ...emptyPocketState(), contacts: [hero, xhsOnly] };
  assert.deepEqual(
    resolveMainChatEmotionTargets(soloState, { mode: "roleplay", latestUser: "下雨了", finalAssistant: "撑伞回家。" }).map(c => c.id),
    [hero.id],
  );

  assert.deepEqual(
    resolveMainChatEmotionTargets(state, { mode: "persona", assistantSpeakerNames: ["周晴"], latestUser: "hi", finalAssistant: "hey" }).map(c => c.id),
    [friend.id],
  );
  assert.deepEqual(
    resolveMainChatEmotionTargets(state, { mode: "multi", assistantSpeakerNames: ["阿月", "周晴"], latestUser: "hi", finalAssistant: "hey" }).map(c => c.id),
    [hero.id, friend.id],
  );
});

test("parseMainChatEmotionSyncPayload handles clean/wrapped JSON, clamping, fear, trigger, fallback monologue, and rejects invalid hormones", () => {
  const prev = { monologue: "之前的想法", hormones: { ...POCKET_HORMONE_REST }, updatedAt: "2026-10-08T10:00:00Z" };
  const validRaw = JSON.stringify({
    innerMonologue: "听他这么说一阵反胃",
    hormones: { ...POCKET_HORMONE_REST, dopamine: 22, oxytocin: 18, serotonin: 20, cortisol: 78, norepinephrine: 65 },
    relationDelta: { affection: -14, trust: -9, unknown: 5 },
    bodyDelta: { stamina: -40, health: -20 },
    fear: { value: 120, why: "让人不适的逼近" },
    trigger: "被讨厌的人示爱",
  });
  const parsed = parseMainChatEmotionSyncPayload(`<think>reasoning</think>\n\`\`\`json\n${validRaw}\n\`\`\``, prev);
  assert.ok(parsed);
  assert.equal(parsed.monologue, "听他这么说一阵反胃");
  assert.equal(parsed.hormones.cortisol, 78);
  assert.equal(parsed.previousHormones?.dopamine, POCKET_HORMONE_REST.dopamine);
  assert.equal(parsed.relationDelta?.affection, -8);
  assert.equal(parsed.relationDelta?.trust, -8);
  assert.equal(parsed.bodyDelta?.stamina, -25);
  assert.equal(parsed.bodyDelta?.health, -8);
  assert.deepEqual(parsed.fear, { value: 100, why: "让人不适的逼近" });
  assert.equal(parsed.trigger, "被讨厌的人示爱");

  const noMono = parseMainChatEmotionSyncPayload(JSON.stringify({ hormones: { ...POCKET_HORMONE_REST, dopamine: 60 } }), prev);
  assert.equal(noMono?.monologue, "之前的想法");

  const bad = { ...POCKET_HORMONE_REST };
  delete bad.gaba;
  assert.equal(parseMainChatEmotionSyncPayload(JSON.stringify({ innerMonologue: "x", hormones: bad })), null);
});

test("syncPocketEmotionFromMainChat uses pure AI semantics (including repulsion on unwanted affection), skips regex fallback on failure, and honors concurrency guards", async (t) => {
  const sessionId = "main-sync-test";
  const env = installMockStorageAndWindow();
  const originalFetch = globalThis.fetch;
  setPocketPersistentStoreReady(true);
  t.after(() => {
    resetMainChatEmotionSyncTracking(sessionId);
    clearPocketPhoneRuntimeSession(sessionId);
    clearPocketSessionStorage(sessionId);
    setPocketPersistentStoreReady(false);
    globalThis.fetch = originalFetch;
    env.restore();
  });

  const nowIso = "2026-10-08T15:00:00Z";
  const dislikedBase = {
    ...createDefaultEmotionState(nowIso),
    relation: { affection: 25, trust: 28, dependence: 15, security: 32, rapport: 20 },
  };
  const hero = {
    ...makePocketContact({ name: "奶糖", personality: "界限感极强，极度反感不熟的人强行亲近", greeting: "", sourceLabel: "角色卡", sourceCharacterCardId: "card-hero" }),
    innerState: { monologue: "希望别再来烦我", hormones: { ...POCKET_HORMONE_REST }, emotion: dislikedBase, updatedAt: nowIso },
  };
  const group = makePocketGroup("小群", [hero], "小月");
  const initialState = {
    ...emptyPocketState(),
    contacts: [hero],
    groups: [group],
    wechatClock: { initialTime: nowIso, initialRealTime: Date.now() },
  };
  writePocketSessionState(sessionId, initialState, { notifyAppData: false });

  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return Response.json({
      choices: [{
        message: {
          content: JSON.stringify({
            innerMonologue: "好恶心，根本不想被他碰",
            hormones: { ...POCKET_HORMONE_REST, dopamine: 20, oxytocin: 18, serotonin: 22, cortisol: 76, norepinephrine: 64, gaba: 26 },
            relationDelta: { affection: -6, trust: -5, security: -6 },
            trigger: "被讨厌的人说喜欢和抱抱",
          }),
        },
      }],
    });
  };

  const baseHost = {
    sessionId,
    providers: [{ id: "p1", name: "测试", apiBaseUrl: "http://fixture", apiKey: "", apiType: "chat-completions", modelId: "m1", models: ["m1"] }],
    activeProviderId: "p1",
    mode: "roleplay",
    roleplayCharacterCardId: "card-hero",
    roleplayCharacterNames: ["奶糖"],
    assistantMessageId: "msg-1",
    latestUser: "抱抱，我好喜欢你",
    finalAssistant: "奶糖冷冷退开一步。",
    nowIso: "2026-10-08T15:02:00Z",
  };

  const didSync = await syncPocketEmotionFromMainChat(baseHost);
  assert.equal(didSync, true);
  assert.equal(calls, 1);

  const after = readPocketSessionState(sessionId);
  const updatedHero = after.contacts[0];
  assert.equal(updatedHero.innerState?.monologue, "好恶心，根本不想被他碰");
  assert.equal(updatedHero.innerState?.hormones.cortisol, 76);
  assert.ok(updatedHero.innerState.emotion.relation.affection < 25);
  assert.ok(updatedHero.innerState.emotion.relation.trust < 28);
  assert.ok(updatedHero.innerState.emotion.relation.security < 32);
  assert.equal(updatedHero.innerState.emotion.events.at(-1)?.kind, "semantic");
  assert.equal(updatedHero.innerState.emotion.events.at(-1)?.why, "被讨厌的人说喜欢和抱抱");
  assert.equal(updatedHero.innerState.emotion.curve.length, 1);
  assert.equal(updatedHero.innerHistory, undefined);
  assert.deepEqual(after.groups[0].members[0].innerState, updatedHero.innerState);
  assert.ok(env.events.some(e => e?.kind === "phone" && e?.sessionId === sessionId));

  // Duplicate turn signature does not trigger a second call
  assert.equal(await syncPocketEmotionFromMainChat(baseHost), false);
  assert.equal(calls, 1);

  // LLM failure must NOT fall back to keyword regex mutation
  globalThis.fetch = async () => { throw new Error("network down"); };
  const snapshotBeforeFailure = JSON.parse(JSON.stringify(readPocketSessionState(sessionId).contacts[0].innerState));
  const failedOk = await syncPocketEmotionFromMainChat({
    ...baseHost,
    assistantMessageId: "msg-2",
    latestUser: "想你了，抱抱，你真好看",
    finalAssistant: "奶糖没有说话。",
    nowIso: "2026-10-08T15:05:00Z",
  });
  assert.equal(failedOk, false);
  assert.deepEqual(readPocketSessionState(sessionId).contacts[0].innerState, snapshotBeforeFailure);

  // Busy WeChat task guard skips overwriting
  const runtime = getPocketSessionRuntime(sessionId);
  runtime.tasks.set(hero.id, { taskKey: hero.id, ownerId: "", controller: new AbortController(), pendingSpeaker: null });
  const beforeBusy = readPocketSessionState(sessionId).contacts[0].innerState.updatedAt;
  assert.equal(await syncPocketEmotionFromMainChat({
    ...baseHost,
    assistantMessageId: "msg-3",
    latestUser: "喜欢你",
    finalAssistant: "滚开。",
    nowIso: "2026-10-08T15:10:00Z",
  }), false);
  assert.equal(readPocketSessionState(sessionId).contacts[0].innerState.updatedAt, beforeBusy);
  runtime.tasks.delete(hero.id);

  // Stale overwrite guard: if WeChat updates innerState mid-flight, main-chat sync discards its write
  globalThis.fetch = async () => {
    const mid = readPocketSessionState(sessionId);
    const wechatInner = { ...mid.contacts[0].innerState, monologue: "微信最新独白", updatedAt: "2026-10-08T15:20:00Z" };
    writePocketSessionState(sessionId, {
      ...mid,
      contacts: mid.contacts.map(c => c.id === hero.id ? { ...c, innerState: wechatInner } : c),
    }, { notifyAppData: false });
    return Response.json({
      choices: [{ message: { content: JSON.stringify({ innerMonologue: "过期同步", hormones: { ...POCKET_HORMONE_REST, dopamine: 11 } }) } }],
    });
  };
  assert.equal(await syncPocketEmotionFromMainChat({
    ...baseHost,
    assistantMessageId: "msg-4",
    latestUser: "夸夸你",
    finalAssistant: "别碰我。",
    nowIso: "2026-10-08T15:15:00Z",
  }), false);
  assert.equal(readPocketSessionState(sessionId).contacts[0].innerState.monologue, "微信最新独白");

  // Direct helper test for applyMainChatEmotionUpdateToState
  const direct = applyMainChatEmotionUpdateToState(initialState, hero.id, {
    monologue: "直接更新",
    hormones: { ...POCKET_HORMONE_REST, oxytocin: 80 },
    trigger: "坦诚相待",
  }, { nowIso });
  assert.equal(direct.contacts[0].innerState.monologue, "直接更新");
  assert.equal(direct.groups[0].members[0].innerState.hormones.oxytocin, 80);
});

test("buildMainChatPocketEmotionPrompt injects full trait, zodiac, hormone, and menstrual symptoms for matching characters while respecting gender and cycle toggle", () => {
  const heroine = {
    ...makePocketContact({ name: "苏晚", gender: "female", personality: "傲娇嘴硬", greeting: "", sourceLabel: "角色卡", sourceCharacterCardId: "card-su" }),
    emotionProfile: {
      zodiac: "天蝎座",
      courage: 25,
      cycleEnabled: true,
      cycleStart: "05-10",
      proactiveLevel: 1,
      personality: { warmth: 0.4, sensitivity: 0.85, resilience: 0.3, optimism: 0.35, openness: 0.5, stubbornness: 0.88 },
    },
  };
  const maleFriend = {
    ...makePocketContact({ name: "周远", gender: "male", personality: "冷静", greeting: "", sourceLabel: "自定义" }),
    emotionProfile: { zodiac: "摩羯座", courage: 80, cycleEnabled: true, cycleStart: "05-10" },
  };
  const cycleOffHero = {
    ...makePocketContact({ name: "林夏", gender: "female", personality: "温柔", greeting: "", sourceLabel: "角色卡", sourceCharacterCardId: "card-lin" }),
    emotionProfile: { zodiac: "双鱼座", cycleEnabled: false, cycleStart: "05-10" },
  };
  const state = {
    ...emptyPocketState(),
    contacts: [heroine, maleFriend, cycleOffHero],
    wechatClock: { initialTime: "2026-05-01T08:00:00Z", initialRealTime: Date.now() },
  };

  // ai mode returns empty prompt
  assert.equal(buildMainChatPocketEmotionPrompt(state, { mode: "ai", roleplayCharacterCardId: "card-su" }), "");

  // Story date jumps to May 10 (period day 1) even with no prior innerState / WeChat chat
  const prompt = buildMainChatPocketEmotionPrompt(state, {
    mode: "roleplay",
    roleplayCharacterCardId: "card-su",
    roleplayCharacterNames: ["苏晚"],
    recentStoryText: "周远也坐在客厅里。",
    storyMessages: [{ id: "s1", role: "assistant", content: "当前时间：2026年5月10日中午12:00。", createdAt: "2026-05-01T08:00:00Z" }],
  });
  assert.ok(prompt.startsWith(POCKET_MAIN_EMOTION_CONTEXT_MARKER));
  assert.match(prompt, /角色「苏晚」/);
  assert.match(prompt, /天蝎座/);
  assert.match(prompt, /敏感 85/);
  assert.match(prompt, /嘴硬 88/);
  assert.match(prompt, /胆量 25/);
  assert.match(prompt, /经期第 1 天/);
  assert.match(prompt, /经血排出/);
  assert.match(prompt, /虚弱/);
  assert.match(prompt, /情绪明显不稳定/);
  assert.match(prompt, /9 项激素：/);
  // Male contact included because mentioned in scene, without menstrual symptoms
  assert.match(prompt, /角色「周远」/);
  const zhouSection = prompt.split("### 角色「周远」")[1] || "";
  assert.doesNotMatch(zhouSection, /生理周期症状|经血|经期/);

  // Female contact with cycleEnabled: false emits no cycle symptoms
  const linPrompt = buildMainChatPocketEmotionPrompt(state, {
    mode: "roleplay",
    roleplayCharacterCardId: "card-lin",
    roleplayCharacterNames: ["林夏"],
    nowIso: "2026-05-10T04:00:00Z",
  });
  assert.match(linPrompt, /角色「林夏」/);
  assert.doesNotMatch(linPrompt, /生理周期症状|经血|经期/);

  // Injector inserts after leading system messages, replaces stale marker, and clears on empty prompt
  const base = [
    { role: "system", content: "主设定" },
    { role: "user", content: "你好" },
  ];
  const injected = injectPocketEmotionConversationContext(base, prompt, content => ({ role: "system", content }));
  assert.equal(injected.length, 3);
  assert.equal(injected[0].content, "主设定");
  assert.equal(injected[1].role, "system");
  assert.ok(injected[1].content.startsWith(POCKET_MAIN_EMOTION_CONTEXT_MARKER));
  assert.equal(injected[2].role, "user");

  const replaced = injectPocketEmotionConversationContext(injected, `${POCKET_MAIN_EMOTION_CONTEXT_MARKER}新内容`, content => ({ role: "system", content }));
  assert.equal(replaced.length, 3);
  assert.equal(replaced[1].content, `${POCKET_MAIN_EMOTION_CONTEXT_MARKER}新内容`);

  const cleared = injectPocketEmotionConversationContext(replaced, "", content => ({ role: "system", content }));
  assert.deepEqual(cleared, base);
});
