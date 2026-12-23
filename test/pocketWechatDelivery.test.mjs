import test from "node:test";
import assert from "node:assert/strict";
import { computePocketEmotionSnapshot, normalizePocketEmotionProfile, pocketIdleTiming, POCKET_HORMONE_REST, POCKET_RELATION_REST } from "../src/pocketEmotionEngine.ts";
import { addPocketMomentComment, applyPocketMomentFeedback, makePocketMoment, pocketMomentActors, togglePocketMomentLike } from "../src/pocketMomentsState.ts";
import { makePocketGroup } from "../src/pocketPhoneGroup.ts";
import { emptyPocketState, getPocketPendingMessages, makePocketContact, normalizePocketState, pocketTotalUnread } from "../src/pocketPhoneState.ts";
import { changePocketBubble, describePocketBubble, pocketLastRound, readPocketChat, replacePocketRound } from "../src/pocketWechatActions.ts";
import { proactivePriority, schedulePocketProactive } from "../src/pocketWechatDelivery.ts";
import { clearPocketSessionStorage, readPocketSessionState, setPocketPersistentStoreReady, writePocketSessionState } from "../src/pocketPhoneStorage.ts";
import { abortPocketTask, clearPocketPhoneRuntimeSession, getPocketSessionRuntime } from "../src/pocketPhoneRuntime.ts";
import { fixtureWechatTurn } from "./pocketPhoneInnerFixture.mjs";
import { pocketReplyMessages, settlePocketTransfer } from "../src/pocketWechatMedia.ts";

const local = (hour, day = 3) => new Date(2025, 1, day, hour).toISOString();
const friend = name => makePocketContact({ name, personality: "朋友", greeting: "", sourceLabel: "自定义角色" });
const stateWith = (...contacts) => ({ ...emptyPocketState(), contacts, groups: [makePocketGroup("花店", contacts, "我")] });
const user = (id, content = id) => ({ id, content, role: "user", createdAt: local(8) });
const generated = (id, roundId, anchor) => ({ id, role: "assistant", content: id, generated: true, roundId, replyContextMessageId: anchor, createdAt: local(12) });

test("proactive windows use story days, routine, level, gap, pending messages and successful round count", () => {
  const a = { ...friend("小荷"), wechatCreatedAt: local(6), emotionProfile: { sleepTime: "21:00", wakeTime: "07:00", proactiveLevel: 1 } };
  const now = local(13);
  const daily = proactivePriority(a, now);
  assert.ok(daily > 0);
  assert.ok(proactivePriority({ ...a, emotionProfile: { proactiveLevel: 2 } }, now) > daily);
  assert.equal(proactivePriority({ ...a, emotionProfile: { proactiveLevel: 0 } }, now), 0);
  assert.equal(proactivePriority(a, local(21)), 0);
  assert.equal(proactivePriority(a, local(5, 4)), 0);
  assert.equal(proactivePriority({ ...a, messages: [user("待回复")] }, now), 0);
  assert.equal(proactivePriority({ ...a, messages: [{ ...generated("刚聊过", "r", ""), wechatTime: local(12) }] }, now), 0);
  const { gapMin, cap } = computePocketEmotionSnapshot(POCKET_HORMONE_REST, undefined, a.emotionProfile, now, a.personality).proactive;
  const earlier = mins => new Date(Date.parse(now) - mins * 60000).toISOString();
  assert.equal(proactivePriority({ ...a, wechatCreatedAt: earlier(gapMin - 1) }, now), 0);
  assert.ok(proactivePriority({ ...a, wechatCreatedAt: earlier(gapMin) }, now));
  const full = normalizePocketState(stateWith({ ...a, proactive: { lastAt: local(7), count: cap } })).contacts[0];
  assert.equal(proactivePriority(full, now), 0);
  assert.ok(proactivePriority(full, local(13, 4)));
  assert.equal(proactivePriority(full, local(13, 2)), 0);
});

test("timed gaps scale with the selected minutes, mood and initiative, independently of story jumps", () => {
  const now = local(14);
  const earlier = ms => new Date(Date.parse(now) - ms).toISOString();
  assert.equal(pocketIdleTiming().intervalMin, 15);
  for (const minutes of [5, 15, 30, 60]) {
    const timing = pocketIdleTiming(minutes);
    for (const [proactiveLevel, base] of [[2, minutes], [1, minutes * 2]]) {
      for (const [mood, multiplier] of [[{ dopamine: 90 }, 1], [{}, 1.5], [{ dopamine: 18 }, 2], [{ cortisol: 80 }, 2]]) {
        const contact = { ...friend("小荷"), wechatCreatedAt: local(6), emotionProfile: { proactiveLevel },
          innerState: { hormones: { ...POCKET_HORMONE_REST, ...mood }, updatedAt: now } };
        const wait = base * multiplier * 60_000;
        const sinceReply = ms => ({ ...contact, messages: [{ ...generated("上次回复", "r", ""), wechatTime: earlier(ms) }] });
        assert.equal(proactivePriority(sinceReply(wait - 1), now, timing), 0);
        assert.ok(proactivePriority(sinceReply(wait), now, timing) > 0);
        if (minutes === 5) assert.equal(proactivePriority(sinceReply(wait), now), 0);
      }
    }
  }
});

test("the short timer still respects passive contacts, sleep, pending input, last nudge and daily limits", () => {
  const timing = pocketIdleTiming(5);
  const contact = { ...friend("奶糖"), wechatCreatedAt: local(7), emotionProfile: { proactiveLevel: 2 } };
  const now = local(14);
  assert.ok(proactivePriority(contact, now, timing) > 0);
  assert.equal(proactivePriority({ ...contact, emotionProfile: { proactiveLevel: 0 } }, now, timing), 0);
  assert.equal(proactivePriority(contact, local(2, 4), timing), 0);
  assert.equal(proactivePriority({ ...contact, messages: [user("等回复")] }, now, timing), 0);
  assert.equal(proactivePriority({ ...contact, proactive: { lastAt: now, count: 1 } }, now, timing), 0);
  assert.equal(proactivePriority({ ...contact, proactive: { lastAt: local(9), count: 8 } }, now, timing), 0);
});

test("automatic delivery rechecks pending input and scene, charges once, and cancels remaining bubbles", async t => {
  const sessionId = "automatic-test";
  const profile = { nickname: "小月", bio: "", avatarImage: "" };
  const host = { sessionId, providers: [{ id: "test", modelId: "test", apiBaseUrl: "/test", apiType: "chat-completions" }],
    activeProviderId: "test", userProfile: profile, onBuildConversation: () => [] };
  setPocketPersistentStoreReady(true);
  t.after(() => {
    clearPocketPhoneRuntimeSession(sessionId);
    clearPocketSessionStorage(sessionId);
    setPocketPersistentStoreReady(false);
  });
  const contact = { ...friend("小荷"), wechatCreatedAt: local(6), emotionProfile: { proactiveLevel: 1 } };
  const prepare = storyKey => writePocketSessionState(sessionId, {
    ...emptyPocketState(), contacts: [contact],
    wechatClock: { initialTime: local(6), initialRealTime: Date.now(), storyKey, storyTime: local(13), storyRealTime: Date.now() },
  });
  const runtime = getPocketSessionRuntime(sessionId);
  const read = () => readPocketSessionState(sessionId).contacts[0];
  const flush = () => new Promise(resolve => setImmediate(resolve));
  const content = fixtureWechatTurn(JSON.stringify({ texts: ["第一条", "第二条"] }));
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ choices: [{ message: { content } }] }));
  prepare("first");
  runtime.drafts[contact.id] = "草稿";
  assert.equal(schedulePocketProactive(host, "first"), false);
  delete runtime.drafts[contact.id];
  prepare("second");
  assert.equal(schedulePocketProactive(host, "second"), true);
  assert.equal(schedulePocketProactive(host, "second"), false);
  prepare("third");
  await flush();
  assert.equal(read().proactive, undefined);
  assert.equal(schedulePocketProactive(host, "third"), true);
  writePocketSessionState(sessionId, { ...readPocketSessionState(sessionId), contacts: [{ ...contact, messages: [user("插话")] }] });
  await flush();
  assert.equal(read().proactive, undefined);
  assert.deepEqual(read().messages.map(m => m.content), ["插话"]);
  prepare("fourth");
  assert.equal(schedulePocketProactive(host, "fourth"), true);
  await flush();
  assert.equal(read().proactive.count, 1);
  assert.equal(read().innerHistory.length, 1);
  assert.equal(abortPocketTask(sessionId, contact.id), true);
  await flush();
  assert.deepEqual(read().messages.map(m => m.content), ["第一条"]);
  assert.equal(read().messages[0].unread, true);
  assert.equal(runtime.tasks.size, 0);
  assert.equal(runtime.errors[contact.id], undefined);
  assert.equal(fetch.mock.callCount(), 3);
});

test("unread flags survive normalization, stay per conversation, and never mark existing greetings unread", () => {
  const a = friend("小荷"), b = friend("小溪");
  a.messages.push(generated("旧消息", "r1", ""), { ...generated("新消息", "r2", ""), unread: true });
  b.messages.push({ ...user("我的消息"), unread: true });
  const state = stateWith(a, b);
  state.groups[0].messages.push({ ...generated("群消息", "r3", ""), speaker: b, unread: true });
  const restored = normalizePocketState(state);
  assert.equal(pocketTotalUnread(restored), 2);
  const read = readPocketChat(restored, a.id);
  assert.equal(pocketTotalUnread(read), 1);
  assert.equal(pocketTotalUnread(readPocketChat(read, read.groups[0].id)), 0);
  assert.equal(pocketTotalUnread(restored), 2);
});

test("editing or removing one legacy paragraph preserves its siblings, favorites, and the response cursor", () => {
  const a = friend("小荷");
  const reply = { ...generated("m", "r", "first"), content: "甲\n乙\n丙" };
  a.messages = [user("first"), user("later"), reply];
  const part = { message: reply, index: 1 };
  const { favorite, quote } = describePocketBubble(a, part, "小月");
  let state = changePocketBubble(stateWith(a), a.id, part, { kind: "edit", text: "改" });
  assert.equal(state.contacts[0].messages.at(-1).content, "甲\n改\n丙");
  state = changePocketBubble(state, a.id, { message: state.contacts[0].messages.at(-1), index: 1 }, { kind: "delete" });
  assert.equal(state.contacts[0].messages.at(-1).content, "甲\n丙");
  state = changePocketBubble(state, a.id, { message: a.messages[0], index: 0 }, { kind: "delete" });
  assert.equal(state.contacts[0].messages.at(-1).replyContextMessageId, "");
  assert.deepEqual(getPocketPendingMessages(state.contacts[0]).map(m => m.id), ["later"]);
  state.contacts[0].messages.push({ ...user("quote"), quote });
  const restored = normalizePocketState({ ...state, favorites: [favorite] });
  assert.equal(restored.favorites[0].text, "乙");
  assert.deepEqual(restored.contacts[0].messages.at(-1).quote, quote);
  const recalled = changePocketBubble(restored, a.id, { message: restored.contacts[0].messages.at(-1), index: 0 }, { kind: "recall" });
  assert.deepEqual(getPocketPendingMessages(recalled.contacts[0]).map(m => m.id), ["later"]);
  assert.equal(recalled.contacts[0].messages.at(-1).quote, undefined);
});

test("regeneration excludes exactly one round and its thoughts, retaining input sent in flight", () => {
  const a = friend("小荷");
  a.messages = [user("one"), generated("first", "r1", "one"), user("two"), generated("second", "r2", "two"), user("late"), generated("third", "r2", "two")];
  a.innerHistory = ["r1", "r2"].map(roundId => ({ id: roundId, roundId, speaker: a, createdAt: local(12), content: "想法" }));
  const state = normalizePocketState(stateWith(a));
  const round = pocketLastRound(state.contacts[0]);
  assert.deepEqual(getPocketPendingMessages(round.context).map(m => m.id), ["two"]);
  assert.deepEqual(round.excluded.sort(), ["inner:r2", "late", "second", "third"]);
  const replaced = replacePocketRound(state, a.id, round);
  assert.deepEqual(replaced.contacts[0].messages.map(m => m.id), ["one", "first", "two", "late"]);
  assert.deepEqual(replaced.contacts[0].innerHistory.map(entry => entry.id), ["r1"]);
  assert.equal(state.contacts[0].messages.length, 6);
  const legacy = { ...a, messages: [generated("older"), user("question"), generated("newest")] };
  assert.deepEqual([...pocketLastRound(legacy).messageIds], ["newest"]);
});

test("a first Moments interaction changes only the recipient and persists without a fake monologue", () => {
  const state = stateWith(friend("小荷"), friend("小溪"));
  const { viewer, friends } = pocketMomentActors(state, "", { nickname: "我", bio: "", avatarImage: "" });
  const post = makePocketMoment(friends[0], { text: "花开了", images: [], pic: "", location: "", visibility: "public", visibleTo: [] }, [viewer, friends[1]], local(9));
  const liked = togglePocketMomentLike(post, viewer, local(10));
  const after = normalizePocketState(applyPocketMomentFeedback(state, post, liked));
  const inner = after.contacts[0].innerState;
  assert.equal(inner.monologue, "");
  assert.equal(inner.emotion.events[0].kind, "momentLike");
  assert.ok(inner.emotion.relation.affection > POCKET_RELATION_REST.affection);
  assert.deepEqual(after.groups[0].members[0].innerState, inner);
  assert.equal(after.contacts[1].innerState, undefined);
  assert.equal(applyPocketMomentFeedback(after, liked, togglePocketMomentLike(liked, viewer, local(11))), after);
  const reply = addPocketMomentComment(liked, viewer, "真好看", local(12), friends[1]);
  const commented = applyPocketMomentFeedback(after, liked, reply);
  assert.equal(commented.contacts[1].innerState.emotion.events[0].kind, "momentComment");
  assert.ok(commented.contacts[1].innerState.emotion.relation.security > POCKET_RELATION_REST.security);
  assert.equal(commented.contacts[0].innerState, inner);
});

test("group transfers update the sender once, with no wallet mutations from bubble actions", () => {
  const state = stateWith(friend("小荷"), friend("小溪"));
  const group = state.groups[0];
  const [card] = pocketReplyMessages(["[转账:8:花茶]"], local(12), "", group.members[1]);
  group.messages.push(card);
  assert.equal(changePocketBubble(state, group.id, { message: card, index: 0 }, { kind: "delete" }), state);
  assert.equal(pocketLastRound(group), undefined);
  const received = settlePocketTransfer(state, group.id, card.id, "received", "user");
  assert.equal(received.wallet.balance, 8);
  assert.equal(received.contacts[0].innerState, undefined);
  assert.ok(received.contacts[1].innerState.emotion.relation.security > POCKET_RELATION_REST.security);
  assert.equal(settlePocketTransfer(received, group.id, card.id, "returned", "user"), received);
  const returned = settlePocketTransfer(state, group.id, card.id, "returned", "user");
  assert.equal(returned.wallet.balance, 0);
  assert.ok(returned.contacts[1].innerState.emotion.relation.security < POCKET_RELATION_REST.security);
});

test("cycle switch preserves the chosen month-day, normalizes legacy dates, keeps legacy dates active, and disables all cycle effects", () => {
  const date = { cycleStart: "02-03" };
  const legacy = { cycleStart: "2025-02-03" };
  const snap = profile => computePocketEmotionSnapshot(POCKET_HORMONE_REST, undefined, normalizePocketEmotionProfile(profile), local(12));
  const off = { ...date, cycleEnabled: false };
  assert.deepEqual(normalizePocketEmotionProfile(legacy), date);
  assert.deepEqual(normalizePocketEmotionProfile(off), off);
  assert.ok(snap(date).cycle.stage);
  assert.deepEqual(snap(legacy), snap(date));
  assert.deepEqual(snap(off), snap({}));
  assert.deepEqual(snap({ ...date, cycleEnabled: true }), snap(date));
});
