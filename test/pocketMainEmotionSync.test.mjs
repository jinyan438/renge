import assert from "node:assert/strict";
import test from "node:test";
import { POCKET_HORMONE_REST } from "../src/pocketEmotionEngine.ts";
import {
  applyMainChatEmotionUpdateToState,
  parseMainChatEmotionSyncPayload,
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

  // ai mode never updates contacts
  assert.deepEqual(
    resolveMainChatEmotionTargets(state, { mode: "ai", roleplayCharacterCardId: "card-1", latestUser: "林月你好", finalAssistant: "林月笑了笑" }),
    [],
  );

  // roleplay matches cardId + direct mention (ignoring absence cue "别告诉")
  const matched = resolveMainChatEmotionTargets(state, {
    mode: "roleplay",
    roleplayCharacterCardId: "card-1",
    roleplayCharacterNames: ["林月"],
    latestUser: "我们别告诉周晴，今天先找橘子网友聊聊",
    finalAssistant: "林月点点头。",
  });
  assert.deepEqual(matched.map(c => c.id), [hero.id]);

  // Direct mention of friend includes them; XHS-only contact is excluded from mention matching
  const withFriend = resolveMainChatEmotionTargets(state, {
    mode: "roleplay",
    roleplayCharacterCardId: "card-1",
    latestUser: "周晴在旁边看着",
    finalAssistant: "林月和周晴一起笑了。",
  });
  assert.deepEqual(withFriend.map(c => c.id), [hero.id, friend.id]);

  // Fallback to single non-XHS contact when roleplay has no explicit match
  const soloState = { ...emptyPocketState(), contacts: [hero, xhsOnly] };
  assert.deepEqual(
    resolveMainChatEmotionTargets(soloState, { mode: "roleplay", latestUser: "下雨了", finalAssistant: "撑伞回家。" }).map(c => c.id),
    [hero.id],
  );

  // persona / multi match by assistantSpeakerNames
  assert.deepEqual(
    resolveMainChatEmotionTargets(state, { mode: "persona", assistantSpeakerNames: ["周晴"], latestUser: "hi", finalAssistant: "hey" }).map(c => c.id),
    [friend.id],
  );
  assert.deepEqual(
    resolveMainChatEmotionTargets(state, { mode: "multi", assistantSpeakerNames: ["阿月", "周晴"], latestUser: "hi", finalAssistant: "hey" }).map(c => c.id),
    [hero.id, friend.id],
  );
});

test("parseMainChatEmotionSyncPayload handles clean/wrapped JSON, clamping, fallback monologue, and rejects invalid hormones", () => {
  const prev = { monologue: "之前的想法", hormones: { ...POCKET_HORMONE_REST }, updatedAt: "2026-10-08T10:00:00Z" };
  const validRaw = JSON.stringify({
    innerMonologue: "听他这么说心里一暖",
    hormones: { ...POCKET_HORMONE_REST, dopamine: 70, oxytocin: 68, serotonin: 65, cortisol: 12 },
    relationDelta: { affection: 12, trust: -99, unknown: 5 },
    bodyDelta: { stamina: -40, health: -20 },
    event: { kind: "praise", why: "夸奖" },
  });
  const parsed = parseMainChatEmotionSyncPayload(`<think>reasoning</think>\n\`\`\`json\n${validRaw}\n\`\`\``, prev);
  assert.ok(parsed);
  assert.equal(parsed.monologue, "听他这么说心里一暖");
  assert.equal(parsed.hormones.dopamine, 70);
  assert.equal(parsed.previousHormones?.dopamine, POCKET_HORMONE_REST.dopamine);
  assert.equal(parsed.relationDelta?.affection, 6);
  assert.equal(parsed.relationDelta?.trust, -6);
  assert.equal(parsed.bodyDelta?.stamina, -25);
  assert.equal(parsed.bodyDelta?.health, -8);
  assert.deepEqual(parsed.event, { kind: "praise", intensity: 1, why: "夸奖" });

  // Missing monologue falls back safely when 9 hormones are valid
  const noMono = parseMainChatEmotionSyncPayload(JSON.stringify({ hormones: { ...POCKET_HORMONE_REST, dopamine: 60 } }), prev);
  assert.equal(noMono?.monologue, "之前的想法");

  // Incomplete hormones are rejected
  const bad = { ...POCKET_HORMONE_REST };
  delete bad.gaba;
  assert.equal(parseMainChatEmotionSyncPayload(JSON.stringify({ innerMonologue: "x", hormones: bad })), null);
});

test("syncPocketEmotionFromMainChat updates innerState and group mirrors, dedupes, falls back deterministically, and honors concurrency guards", async (t) => {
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
  const hero = makePocketContact({ name: "奶糖", personality: "热情开朗", greeting: "", sourceLabel: "角色卡", sourceCharacterCardId: "card-hero" });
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
            innerMonologue: "被他这么夸还是有点开心",
            hormones: { ...POCKET_HORMONE_REST, dopamine: 72, oxytocin: 66, serotonin: 68, cortisol: 10 },
            event: { kind: "praise", why: "主剧情夸奖" },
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
    latestUser: "你今天真好看，抱抱",
    finalAssistant: "奶糖耳尖微微发红。",
    nowIso,
  };

  const didSync = await syncPocketEmotionFromMainChat(baseHost);
  assert.equal(didSync, true);
  assert.equal(calls, 1);

  const after = readPocketSessionState(sessionId);
  const updatedHero = after.contacts[0];
  assert.equal(updatedHero.innerState?.monologue, "被他这么夸还是有点开心");
  assert.equal(updatedHero.innerState?.hormones.dopamine, 72);
  assert.ok((updatedHero.innerState?.emotion?.relation.affection ?? 0) > 65);
  assert.equal(updatedHero.innerState?.emotion?.curve.length, 1);
  assert.equal(updatedHero.innerHistory, undefined);
  assert.deepEqual(after.groups[0].members[0].innerState, updatedHero.innerState);
  assert.ok(env.events.some(e => e?.kind === "phone" && e?.sessionId === sessionId));

  // Duplicate turn signature does not trigger a second call
  assert.equal(await syncPocketEmotionFromMainChat(baseHost), false);
  assert.equal(calls, 1);

  // LLM failure falls back to deterministic event + hormone update when baseline exists
  globalThis.fetch = async () => { throw new Error("network down"); };
  const prevDopamine = updatedHero.innerState.hormones.dopamine;
  const fallbackOk = await syncPocketEmotionFromMainChat({
    ...baseHost,
    assistantMessageId: "msg-2",
    latestUser: "想你了，抱抱",
    finalAssistant: "奶糖轻轻靠了过来。",
    nowIso: "2026-10-08T15:05:00Z",
  });
  assert.equal(fallbackOk, true);
  const afterFallback = readPocketSessionState(sessionId).contacts[0];
  assert.ok(afterFallback.innerState.hormones.dopamine > prevDopamine);
  assert.equal(afterFallback.innerState.previousHormones.dopamine, prevDopamine);

  // Busy WeChat task guard skips overwriting
  const runtime = getPocketSessionRuntime(sessionId);
  runtime.tasks.set(hero.id, { taskKey: hero.id, ownerId: "", controller: new AbortController(), pendingSpeaker: null });
  const beforeBusy = readPocketSessionState(sessionId).contacts[0].innerState.updatedAt;
  assert.equal(await syncPocketEmotionFromMainChat({
    ...baseHost,
    assistantMessageId: "msg-3",
    latestUser: "喜欢你",
    finalAssistant: "嗯！",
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
    finalAssistant: "开心",
    nowIso: "2026-10-08T15:15:00Z",
  }), false);
  assert.equal(readPocketSessionState(sessionId).contacts[0].innerState.monologue, "微信最新独白");

  // Direct helper test for applyMainChatEmotionUpdateToState
  const direct = applyMainChatEmotionUpdateToState(initialState, hero.id, {
    monologue: "直接更新",
    hormones: { ...POCKET_HORMONE_REST, oxytocin: 80 },
  }, { nowIso });
  assert.equal(direct.contacts[0].innerState.monologue, "直接更新");
  assert.equal(direct.groups[0].members[0].innerState.hormones.oxytocin, 80);
});
