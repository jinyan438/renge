import assert from "node:assert/strict";
import test from "node:test";
import { emptyPocketState, getPocketConversations, getPocketPendingMessages, makePocketContact, normalizePocketState, POCKET_FEMALE_AVATARS, POCKET_MALE_AVATARS } from "../src/pocketPhoneState.ts";
import { characterPhoneView, commitCharacterPhoneView } from "../src/pocketCharacterPhone.ts";
import {
  applyPocketCharacterLifeGeneration,
  applyPocketLifeChanges,
  characterLifePriority,
  collectPocketUserNames,
  formatPocketCharacterLifePromptContext,
  normalizePocketCharacterLife,
  pocketCharacterLifeGenerationPrompt,
  pocketLifeContextId,
  pocketLifeDateKey,
  resolvePocketCurrentLifeStatus,
  resolvePocketScheduleSlots,
  schedulePocketIdleLife,
  schedulePocketLifeOnTimeAdvance,
} from "../src/pocketCharacterLife.ts";
import { buildSharedPocketConversation, filterPocketConversationHistory, syncPocketContext } from "../src/pocketPhoneContext.ts";
import { applyPocketContextChanges } from "../src/pocketPhoneSync.ts";
import { buildMainChatPocketEmotionPrompt } from "../src/pocketMainEmotionSync.ts";
import { updatePocketStoryClock } from "../src/pocketWechatClock.ts";
import { clearPocketPhoneRuntimeSession, getPocketSessionRuntime, registerPocketRuntimeHost } from "../src/pocketPhoneRuntime.ts";
import { clearPocketSessionStorage, readPocketSessionState, writePocketSessionState } from "../src/pocketPhoneStorage.ts";

const user = { nickname: "小月", bio: "爱画画", avatarImage: "/touxiang/20.png" };
const localIso = (y, m, d, h, min = 0) => new Date(y, m - 1, d, h, min, 0, 0).toISOString();

function sampleLifePayload(extra = {}) {
  return {
    scheduleSummary: "早班理花、午后外送、傍晚收摊",
    schedule: [
      { startTime: "07:40", endTime: "08:30", title: "洗漱与早餐", location: "家里", detail: "喝豆浆吃包子" },
      { startTime: "09:00", endTime: "12:00", title: "修剪鲜花", location: "北街花店", detail: "处理早市送来的玫瑰与洋桔梗" },
      { startTime: "12:00", endTime: "13:30", title: "午饭休息", location: "巷口面馆", detail: "吃牛肉面刷会儿手机" },
      { startTime: "14:00", endTime: "18:00", title: "包扎预订花束", location: "北街花店", detail: "准备下午三点的婚礼订单", status: "changed" },
      { startTime: "19:00", endTime: "21:30", title: "回家看书", location: "公寓", detail: "泡热茶整理账本" },
    ],
    currentActivity: { status: "给香槟玫瑰剪枝", location: "北街花店" },
    episodes: [
      {
        time: "10:15",
        title: "早市花材到货",
        location: "北街花店",
        activity: "整理玫瑰花桶",
        story: "早上十点一刻，早市的香槟玫瑰刚送到，有几支带露水特别精神，奶糖和同事阿禾一起挑出花瓣边缘磕碰的枝条。",
        mood: "充实",
      },
      {
        time: "12:20",
        title: "巷口吃面避暑",
        location: "巷口面馆",
        activity: "吃午饭",
        story: "中午太阳晒得厉害，奶糖在巷口面馆点了一碗番茄鸡蛋面，顺手查了下冷链保鲜技巧，又在值班群里喊阿林下午多带两卷丝带。",
        mood: "放松",
      },
    ],
    phone: {
      contacts: [
        {
          name: "阿禾（花店同事）",
          nickname: "禾禾子",
          gender: "女",
          age: 21,
          birthday: "08-09",
          signature: "今天也要早起剪花",
          personality: "花店早班同事，活泼爱拍照",
          avatarIndex: 3,
          time: "10:25",
          messages: [
            { from: "ta", text: "今天的香槟玫瑰状态超好" },
            { from: "them", text: "哇我刚进门就闻到了" },
          ],
        },
        {
          name: "小月",
          nickname: "小月",
          gender: "女",
          personality: "禁止生成的真实用户",
          messages: [{ from: "them", text: "不该出现" }],
        },
      ],
      groups: [
        {
          name: "花店值班群",
          members: [
            { name: "阿禾" },
            { name: "阿林（店长）", nickname: "林叔", gender: "男", personality: "负责排班与进货", avatarIndex: 2 },
            { name: "奶糖", gender: "女", personality: "禁止加入的手机主人" },
          ],
          time: "12:30",
          messages: [
            { from: "ta", text: "下午丝带快不够啦" },
            { from: "them", name: "阿林（店长）", text: "收到，我两点带两卷过去" },
            { from: "them", name: "未知路人", text: "无效发言人应跳过" },
          ],
        },
      ],
      notes: [{ title: "明日补货清单", body: "- 香槟玫瑰 2 扎\n- 米白丝带 2 卷", time: "12:40" }],
      searches: [{ query: "夏季切花怎么保鲜更久", note: "斜剪45度换冰水", time: "12:25" }],
      moment: { text: "早上的玫瑰还带着露水，店里一整天都是香的。", pic: "摆在木桌上的香槟玫瑰", location: "北街花店", visibility: "public", time: "10:40" },
    },
    innerMonologue: "今天活虽然多，但玫瑰开得真好看，心情跟着亮起来了。",
    hormones: { dopamine: 62, serotonin: 68, endorphins: 52, oxytocin: 58, cortisol: 18, norepinephrine: 34, gaba: 60, sexHormones: 46, thyroid: 64 },
    bodyDelta: { stamina: -8, sleepiness: 4, hunger: -12, health: 0 },
    trigger: "花店早晨理花顺畅",
    ...extra,
  };
}

test("schedule slots resolve statuses by time of day and sleeping status activates during night routine", () => {
  const dateKey = "2026-05-01";
  const schedule = {
    dateKey,
    slots: [
      { id: "s1", startTime: "08:00", endTime: "09:00", title: "吃早餐", location: "家里", detail: "" },
      { id: "s2", startTime: "09:00", endTime: "12:00", title: "剪花", location: "花店", detail: "" },
      { id: "s3", startTime: "14:00", endTime: "17:00", title: "临时外送", location: "东街", detail: "", status: "changed" },
      { id: "s4", startTime: "19:00", endTime: "21:00", title: "看书", location: "家里", detail: "" },
    ],
    updatedAt: localIso(2026, 5, 1, 8, 0),
  };

  const at10 = resolvePocketScheduleSlots(schedule, localIso(2026, 5, 1, 10, 30));
  assert.deepEqual(at10.map(slot => slot.resolvedStatus), ["done", "active", "changed", "planned"]);

  const life = { schedule, episodes: [] };
  const activeStatus = resolvePocketCurrentLifeStatus(life, localIso(2026, 5, 1, 10, 30), "23:30", "07:30");
  assert.equal(activeStatus?.sleeping, false);
  assert.equal(activeStatus?.status, "剪花");
  assert.equal(activeStatus?.location, "花店");

  const sleepStatus = resolvePocketCurrentLifeStatus(life, localIso(2026, 5, 1, 2, 15), "23:30", "07:30");
  assert.equal(sleepStatus?.sleeping, true);
  assert.equal(sleepStatus?.status, "睡眠休息中");

  // Normalization leaves empty/missing life undefined so old saves remain identical.
  assert.equal(normalizePocketCharacterLife(undefined), undefined);
  assert.equal(normalizePocketCharacterLife({ episodes: [] }), undefined);
});

test("applyPocketCharacterLifeGeneration atomically creates episodes, contacts, groups, notes, browser, moment, traces, and hormones", () => {
  const owner = makePocketContact({ name: "奶糖", gender: "female", avatar: "/touxiang/9.png", personality: "在北街花店工作，温柔细腻", greeting: "", sourceLabel: "自定义" });
  const root = { ...emptyPocketState(), contacts: [owner] };
  const view = characterPhoneView(root, owner.id, user);
  const fromIso = localIso(2026, 5, 1, 9, 0);
  const nowIso = localIso(2026, 5, 1, 13, 0);

  const result = applyPocketCharacterLifeGeneration(view, JSON.stringify(sampleLifePayload()), {
    owner,
    userNames: [user.nickname],
    fromIso,
    nowIso,
    userProfile: user,
    rootForMomentActors: root,
  });

  // Schedule & episodes
  assert.equal(result.nextView.life?.schedule?.dateKey, pocketLifeDateKey(nowIso));
  assert.equal(result.nextView.life?.schedule?.slots.length, 5);
  assert.equal(result.nextView.life?.currentActivity?.location, "北街花店");
  assert.equal(result.addedEpisodes.length, 2);

  // Contacts: strips identity label, excludes real user, uses independent gender avatar pools
  const npcContacts = result.nextView.contacts.filter(c => !c.syncedOwnerId);
  assert.equal(npcContacts.length, 1);
  assert.equal(npcContacts[0].name, "阿禾");
  assert.equal(npcContacts[0].nickname, "禾禾子");
  assert.match(npcContacts[0].personality, /花店同事/);
  assert.ok(POCKET_FEMALE_AVATARS.includes(npcContacts[0].avatar));
  assert.equal(npcContacts[0].messages.length, 2);
  assert.ok(npcContacts[0].messages.every(m => Date.parse(m.wechatTime) >= Date.parse(fromIso) && Date.parse(m.wechatTime) <= Date.parse(nowIso)));

  // Groups: reuses contact id, strips identity, skips unknown speaker, excludes owner
  assert.equal(result.nextView.groups.length, 1);
  const group = result.nextView.groups[0];
  assert.equal(group.members.length, 2);
  assert.equal(group.members[0].id, npcContacts[0].id);
  assert.equal(group.members[1].name, "阿林");
  assert.equal(group.members[1].nickname, "林叔");
  assert.ok(POCKET_MALE_AVATARS.includes(group.members[1].avatar));
  assert.equal(group.messages.length, 2);
  assert.equal(group.messages[1].speaker?.id, group.members[1].id);

  // Notes, browser searches, moment, traces
  assert.equal(result.nextView.notes?.length, 1);
  assert.equal(result.nextView.browserHistory?.length, 1);
  assert.equal(result.nextView.moments?.length, 1);
  assert.equal(result.nextView.moments?.[0].author.id, owner.id);
  assert.ok(result.nextView.moments?.[0].audienceIds.includes(npcContacts[0].id));
  assert.equal(result.traces.length, 5);
  assert.ok(result.nextView.life?.episodes.some(ep => (ep.traces || []).some(t => t.kind === "chat")));
  assert.ok(result.nextView.life?.episodes.some(ep => (ep.traces || []).some(t => t.kind === "browser")));
  assert.ok(result.nextView.life?.episodes.some(ep => (ep.traces || []).some(t => t.kind === "note")));
  assert.ok(result.nextView.life?.episodes.some(ep => (ep.traces || []).some(t => t.kind === "moment")));

  // Unique UIDs across owner, user, NPCs, group members
  const allUids = [owner.uid, npcContacts[0].uid, group.members[1].uid].filter(Boolean);
  assert.equal(new Set(allUids).size, allUids.length);

  // Hormones & emotion state
  assert.ok(result.updatedOwnerInnerState);
  assert.equal(result.updatedOwnerInnerState?.hormones.dopamine, 62);
  assert.match(result.updatedOwnerInnerState?.monologue || "", /玫瑰/);

  // Round-trip persistence is idempotent
  const committed = commitCharacterPhoneView(root, owner.id, result.nextView);
  const reloaded = normalizePocketState(JSON.parse(JSON.stringify(committed)));
  assert.deepEqual(reloaded.characterPhones?.[owner.id]?.life, committed.characterPhones?.[owner.id]?.life);
  assert.deepEqual(normalizePocketState(JSON.parse(JSON.stringify(reloaded))), reloaded);
});

test("life records obey epistemic isolation, inject into owner chat/main prompt, ignore story clock calibration, and reverse-sync edits/deletes", () => {
  const alice = makePocketContact({ name: "奶糖", gender: "female", avatar: "/touxiang/9.png", personality: "在北街花店工作", greeting: "", sourceLabel: "自定义" });
  const bob = makePocketContact({ name: "薄荷", gender: "female", avatar: "/touxiang/10.png", personality: "喜欢园艺", greeting: "", sourceLabel: "自定义" });
  const root = { ...emptyPocketState(), contacts: [alice, bob] };
  const fromIso = localIso(2026, 5, 1, 9, 0);
  const nowIso = localIso(2026, 5, 1, 13, 0);

  const view = characterPhoneView(root, alice.id, user);
  const applied = applyPocketCharacterLifeGeneration(view, JSON.stringify(sampleLifePayload()), {
    owner: alice,
    userNames: [user.nickname],
    fromIso,
    nowIso,
    userProfile: user,
    rootForMomentActors: root,
  });
  const saved = commitCharacterPhoneView(root, alice.id, applied.nextView);
  const npc = saved.characterPhones[alice.id].contacts[0];

  const synced = syncPocketContext([], null, getPocketConversations(saved), user.nickname);
  const lifeRecords = synced.filter(item => item.source === "life");
  assert.equal(lifeRecords.length, 2);

  // Story clock must ignore life records so "早上十点一刻" never overrides the main clock.
  const baseClock = { initialTime: nowIso, initialRealTime: Date.parse(nowIso) };
  assert.equal(updatePocketStoryClock(baseClock, lifeRecords, Date.parse(nowIso)).storyKey, undefined);

  // Alice sees her own life records; Bob, Alice's NPC, and mirrored user must not.
  assert.equal(filterPocketConversationHistory(synced, alice, { state: saved }).filter(m => m.source === "life").length, 2);
  assert.equal(filterPocketConversationHistory(synced, bob, { state: saved }).some(m => m.source === "life"), false);
  assert.equal(filterPocketConversationHistory(synced, { ...npc, phoneOwner: alice }, { state: saved }).some(m => m.source === "life"), false);
  assert.equal(filterPocketConversationHistory(synced, { ...alice, syncedOwnerId: alice.id, phoneOwner: alice }, { state: saved }).some(m => m.source === "life"), false);

  // Owner chat prompt includes schedule & current activity.
  const chatPrompt = buildSharedPocketConversation(alice, user, [], [], [], "reply", undefined, undefined, nowIso, saved);
  assert.match(chatPrompt[0].content, /今日日程与此刻动态/);
  assert.match(chatPrompt[0].content, /给香槟玫瑰剪枝/);
  assert.match(chatPrompt[0].content, /早市花材到货/);

  // Main story prompt includes autonomous life summary for matching character.
  const mainPrompt = buildMainChatPocketEmotionPrompt(saved, { mode: "roleplay", roleplayCharacterNames: ["奶糖"], nowIso });
  assert.match(mainPrompt, /奶糖的自主日常/);
  assert.match(mainPrompt, /北街花店/);

  // Formatted context helper
  assert.match(formatPocketCharacterLifePromptContext(alice, saved.characterPhones[alice.id].life, nowIso, "23:30", "07:30"), /北街花店/);

  // Reverse sync edits and deletes episodes from main timeline.
  const ep0 = saved.characterPhones[alice.id].life.episodes[0];
  const ep1 = saved.characterPhones[alice.id].life.episodes[1];
  const edited = applyPocketContextChanges(saved, [
    { contactId: pocketLifeContextId(alice.id), messageId: ep0.id, content: "改写标题 @西街市场\n状态：采购\n更新后的故事正文" },
    { contactId: pocketLifeContextId(alice.id), messageId: ep1.id, content: null },
  ]);
  assert.equal(edited.characterPhones[alice.id].life.episodes.length, 1);
  assert.equal(edited.characterPhones[alice.id].life.episodes[0].title, "改写标题");
  assert.equal(edited.characterPhones[alice.id].life.episodes[0].location, "西街市场");
  assert.equal(edited.characterPhones[alice.id].life.episodes[0].activity, "采购");
  assert.equal(edited.characterPhones[alice.id].life.episodes[0].story, "更新后的故事正文");

  assert.equal(applyPocketLifeChanges(undefined, []), undefined);
});

test("time-advance and idle life schedulers skip when disabled, avoid API calls during sleep, and trigger onComplete after running", async (t) => {
  const sessionId = "life-scheduler-test";
  const originalFetch = globalThis.fetch;
  const originalStorage = globalThis.localStorage;
  const store = new Map();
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
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return Response.json({ choices: [{ message: { content: JSON.stringify(sampleLifePayload()) } }] });
  };
  registerPocketRuntimeHost({ syncContext: () => {}, getUserNickname: () => user.nickname });
  t.after(() => {
    clearPocketPhoneRuntimeSession(sessionId);
    clearPocketSessionStorage(sessionId);
    registerPocketRuntimeHost(null);
    globalThis.fetch = originalFetch;
    if (originalStorage === undefined) delete globalThis.localStorage;
    else Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: originalStorage });
  });

  const morningMs = new Date(2026, 4, 1, 10, 0, 0).getTime();
  const alice = {
    ...makePocketContact({ name: "奶糖", gender: "female", avatar: "/touxiang/9.png", personality: "在北街花店工作", greeting: "", sourceLabel: "自定义" }),
    emotionProfile: { sleepTime: "23:30", wakeTime: "07:30", proactiveLevel: 1 },
    wechatCreatedAt: new Date(2026, 4, 1, 7, 30, 0).toISOString(),
  };
  const baseState = {
    ...emptyPocketState(),
    contacts: [alice],
    settings: { theme: "rose", nickname: "小月", providerId: "p1", modelId: "m1", largeText: false },
    wechatClock: { initialTime: new Date(morningMs).toISOString(), initialRealTime: morningMs },
  };
  const host = {
    sessionId,
    providers: [{ id: "p1", name: "测试", apiBaseUrl: "http://fixture", apiKey: "", apiType: "chat-completions", modelId: "m1", models: ["m1"] }],
    activeProviderId: "p1",
    userProfile: user,
    onBuildConversation: () => [{ role: "system", content: "ctx" }],
  };

  // Disabled lifeAuto triggers onComplete immediately with zero requests.
  writePocketSessionState(sessionId, baseState, { notifyAppData: false });
  let completed = false;
  assert.equal(schedulePocketLifeOnTimeAdvance(host, "story-disabled", () => { completed = true; }), false);
  assert.equal(completed, true);
  assert.equal(fetchCount, 0);

  // Sleeping-only window updates sleeping status locally with zero API calls.
  const nightFrom = localIso(2026, 5, 1, 1, 0);
  const nightNow = localIso(2026, 5, 1, 4, 0);
  const sleepInfo = characterLifePriority(alice, { contacts: [], groups: [], wallet: { balance: 0, bills: [] }, life: { episodes: [], lastSimulatedAt: nightFrom } }, baseState.wechatClock, nightNow);
  assert.equal(sleepInfo.sleepingOnly, true);

  // Enabled lifeAuto runs generation and invokes onComplete afterwards.
  const enabledState = { ...baseState, settings: { ...baseState.settings, lifeAuto: true, lifeIntervalMin: 30 } };
  writePocketSessionState(sessionId, enabledState, { notifyAppData: false });
  let doneCalled = false;
  const donePromise = new Promise(resolve => {
    assert.equal(schedulePocketLifeOnTimeAdvance(host, "story-morning", () => { doneCalled = true; resolve(); }), true);
  });
  await donePromise;
  assert.equal(doneCalled, true);
  assert.equal(fetchCount, 1);
  const after = readPocketSessionState(sessionId);
  assert.equal(after.characterPhones?.[alice.id]?.life?.episodes.length, 2);
  assert.equal(after.characterPhones?.[alice.id]?.contacts.length, 1);
  assert.equal(after.contacts[0].innerState?.hormones.dopamine, 62);

  // Idle scheduler respects interval cooldown.
  getPocketSessionRuntime(sessionId).lastIdleLifeAt = Date.now();
  assert.equal(schedulePocketIdleLife(host, Date.now()), false);
});

test("life generation blocks every user contact variant without falsely filtering NPCs, drops fabricated replies, and routes unilateral proactive messages to the synced chat", () => {
  const owner = makePocketContact({ name: "奶糖", gender: "female", avatar: "/touxiang/9.png", personality: "花店店员", greeting: "", sourceLabel: "自定义" });
  owner.messages = [
    { id: "u-old", role: "user", content: "中午好", createdAt: localIso(2026, 5, 1, 12, 0), wechatTime: localIso(2026, 5, 1, 12, 0) },
    { id: "a-old", role: "assistant", content: "中午好呀", createdAt: localIso(2026, 5, 1, 12, 1), wechatTime: localIso(2026, 5, 1, 12, 1), replyContextMessageId: "u-old" },
    { id: "u-pending", role: "user", content: "晚上想吃什么", createdAt: localIso(2026, 5, 1, 12, 5), wechatTime: localIso(2026, 5, 1, 12, 5) },
  ];
  const root = { ...emptyPocketState(), contacts: [owner] };
  const legacyDupUser = {
    ...makePocketContact({ name: "小月（备注）", gender: "female", avatar: "/touxiang/2.png", personality: "真实用户", greeting: "", sourceLabel: "奶糖的联系人" }),
    phoneOwner: owner,
  };
  const viewBase = characterPhoneView(root, owner.id, user);
  const view = { ...viewBase, contacts: [...viewBase.contacts, legacyDupUser] };
  const collected = collectPocketUserNames({
    userProfile: { nickname: "User", bio: "姓名：林风，性格温柔" },
    settingsNickname: "小月",
    view,
    owner,
    contextMessages: [
      { role: "user", content: `【主会话背景资料】\n${JSON.stringify({ 发言者: "阿辰", 原始身份: "user", 内容: "你好" })}` },
    ],
  });
  assert.ok(collected.includes("林风"));
  assert.ok(collected.includes("小月"));
  assert.ok(collected.includes("阿辰"));

  const prompt = pocketCharacterLifeGenerationPrompt(owner, view, undefined, collected, {
    fromIso: localIso(2026, 5, 1, 12, 0),
    nowIso: localIso(2026, 5, 1, 14, 0),
    rootOwner: owner,
  });
  assert.match(prompt, /晚上想吃什么/);
  assert.match(prompt, /proactiveToUser/);

  const raw = JSON.stringify(sampleLifePayload({
    proactiveToUser: {
      time: "13:50",
      texts: [
        "刚忙完花束，歇口气",
        { from: "them", text: "不该出现的代回对象" },
        "你下午别太累啦",
      ],
    },
    phone: {
      contacts: [
        { name: "小月（备注）", personality: "温柔", messages: [{ from: "ta", text: "早" }, { from: "them", text: "假回复1" }] },
        { name: "{{user}}", personality: "开朗", messages: [{ from: "them", text: "假回复2" }] },
        { name: "陈屿", personality: "即真实用户本人，与奶糖双向同步", messages: [{ from: "them", text: "假回复3" }] },
        { name: "林风", nickname: "风哥", personality: "大学同学", messages: [{ from: "them", text: "假回复4" }] },
        { name: "沈枝", nickname: "枝枝", gender: "女", personality: "真实用户的邻居，常来花店买花", messages: [{ from: "ta", text: "今天有洋桔梗" }, { from: "them", text: "给我留一束" }] },
        { name: "阿禾", nickname: "禾禾", gender: "女", personality: "花店同事，有个异地男朋友", messages: [{ from: "ta", text: "下午见" }, { from: "them", text: "好哒" }] },
      ],
      groups: [
        {
          name: "花店小群",
          members: [
            { name: "阿禾", personality: "同事" },
            { name: "小月（user）", personality: "真实用户" },
          ],
          messages: [
            { from: "ta", text: "大家好" },
            { from: "them", name: "小月（user）", text: "绝不该进群的发言" },
            { from: "them", name: "阿禾", text: "收到" },
          ],
        },
      ],
      notes: [],
      searches: [],
      moment: null,
    },
  }));

  const res = applyPocketCharacterLifeGeneration(view, raw, {
    owner,
    userNames: collected,
    fromIso: localIso(2026, 5, 1, 12, 0),
    nowIso: localIso(2026, 5, 1, 14, 0),
    userProfile: user,
    rootOwner: owner,
    rootForMomentActors: root,
  });

  // Only legitimate NPC contacts remain; legacy duplicate user contact is pruned.
  const npcs = res.nextView.contacts.filter(c => !c.syncedOwnerId);
  assert.deepEqual(npcs.map(c => c.name), ["沈枝", "阿禾"]);
  // Group excludes user member and message.
  assert.deepEqual(res.nextView.groups[0].members.map(m => m.name), ["阿禾"]);
  assert.equal(res.nextView.groups[0].messages.some(m => m.content.includes("绝不该进群")), false);
  // Proactive messages are unilateral assistant turns and preserve the pending user message anchor.
  assert.equal(res.proactiveMessages.length, 2);
  assert.ok(res.proactiveMessages.every(m => m.role === "assistant" && m.generated === true));
  assert.deepEqual(res.proactiveMessages.map(m => m.content), ["刚忙完花束，歇口气", "你下午别太累啦"]);
  assert.ok(res.proactiveMessages.every(m => m.replyContextMessageId === "u-old"));
  const mergedOwner = { ...owner, messages: [...owner.messages, ...res.proactiveMessages] };
  assert.deepEqual(getPocketPendingMessages(mergedOwner).map(m => m.id), ["u-pending"]);
  // Trace points to the real synced owner chat ID.
  assert.ok(res.traces.some(t => t.kind === "chat" && t.targetId === owner.id && t.count === 2));

  // Fallback salvage: if proactiveToUser is absent and a blocked user contact starts with unilateral "ta" messages, salvage only those leading "ta" lines.
  const salvaged = applyPocketCharacterLifeGeneration(viewBase, JSON.stringify(sampleLifePayload({
    proactiveToUser: null,
    phone: {
      contacts: [
        {
          name: "小月（user）",
          personality: "真实用户",
          time: "13:45",
          messages: [
            { from: "ta", text: "我刚剪完玫瑰" },
            { from: "ta", text: "给你留了一支" },
            { from: "them", text: "绝不该挽救的代回" },
            { from: "ta", text: "代回之后也不挽救" },
          ],
        },
        { name: "用户", personality: "开朗", messages: [{ from: "them", text: "假回复" }] },
      ],
      groups: [],
      notes: [],
      searches: [],
      moment: null,
    },
  })), {
    owner,
    userNames: ["小月"],
    fromIso: localIso(2026, 5, 1, 12, 0),
    nowIso: localIso(2026, 5, 1, 14, 0),
    userProfile: user,
    rootOwner: owner,
    rootForMomentActors: root,
  });
  assert.equal(salvaged.nextView.contacts.filter(c => !c.syncedOwnerId).length, 0);
  assert.deepEqual(salvaged.proactiveMessages.map(m => m.content), ["我刚剪完玫瑰", "给你留了一支"]);
});
