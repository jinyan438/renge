import assert from "node:assert/strict";
import test from "node:test";
import { buildPocketHistoryMessage, buildSharedPocketConversation, filterPocketConversationHistory, formatPocketContextMessage, getPocketMessageIdentity, pocketContextRevision, syncPocketContext } from "../src/pocketPhoneContext.ts";
import { normalizeWorldBook } from "../src/worldbookUtils.ts";

const main = (id, content = id) => ({ id, role: "user", content, createdAt: "2026-10-07T12:00:00Z" });
const message = (id, role = "user", createdAt = "2026-10-07T12:00:00Z") => ({ id, role, content: id, createdAt });
const contact = (id, messages) => ({ id, name: id, avatar: "🐰", personality: "{{char}}是{{user}}的朋友。", greeting: "", sourceLabel: "自定义角色", messages, createdAt: "2026-10-07T12:00:00Z" });
const content = history => history.map(message => message.content);

test("main A, WeChat A, main B and interleaved contacts retain injection order even with equal or older timestamps", () => {
  const first = contact("奶糖", [message("微信 A")]);
  let history = syncPocketContext([main("会话 A")], [], [first], "小月");
  history.push(main("会话 B"));
  const second = contact("薄荷", [message("微信 B", "user", "2000-01-01T00:00:00Z")]);
  history = syncPocketContext(history, [first], [first, second], "小月");
  const replied = { ...first, messages: [...first.messages, message("微信 A 回复", "assistant")] };
  history = syncPocketContext(history, [first, second], [replied, second], "小月");
  assert.deepEqual(content(history), ["会话 A", "微信 A", "会话 B", "微信 B", "微信 A 回复"]);
  assert.equal(getPocketMessageIdentity(history.at(-1)).contactId, "奶糖");
  assert.match(formatPocketContextMessage(history[1]), /小月 → 奶糖/);
  assert.match(formatPocketContextMessage(history.at(-1)), /奶糖 → 小月/);
  assert.equal(syncPocketContext(history, null, [replied, second], "小月"), history);
});

test("clear and delete remove only the known phone records; empty local storage preserves restored shared context", () => {
  const one = contact("one", [message("one-1")]);
  const two = contact("two", [message("two-1")]);
  const history = syncPocketContext([main("main")], null, [one, two], "user");
  assert.equal(syncPocketContext(history, null, [], "user"), history);
  const cleared = syncPocketContext(history, [one, two], [{ ...one, messages: [] }, two], "user");
  assert.deepEqual(content(cleared), ["main", "two-1"]);
  assert.deepEqual(content(syncPocketContext(cleared, [two], [], "user")), ["main"]);
  assert.deepEqual(content(syncPocketContext([main("other-session")], null, [], "user")), ["other-session"]);
});

test("existing phone edits stay in place, identity keys do not collide, and history revisions ignore ordinary main replies", () => {
  const one = contact("a:b", [message("c")]);
  const two = contact("a", [message("b:c")]);
  let history = syncPocketContext([main("main")], null, [one, two], "user");
  assert.notEqual(history[1].id, history[2].id);
  const originalRevision = pocketContextRevision(history);
  assert.equal(pocketContextRevision([...history, main("later")]), originalRevision);
  const changed = { ...one, name: "edited", messages: [{ ...one.messages[0], content: "updated" }] };
  history = syncPocketContext([...history, main("later")], [one, two], [changed, two], "user");
  assert.deepEqual(content(history), ["main", "updated", "b:c", "later"]);
  assert.notEqual(pocketContextRevision(history), originalRevision);
  assert.equal(pocketContextRevision([main("main")]), "");
});

test("initial local migration orders contacts by message time, then remains stable on reload", () => {
  const late = contact("late", [message("late", "assistant", "2026-10-07T12:02:00Z")]);
  const early = contact("early", [message("early", "user", "2026-10-07T12:01:00Z")]);
  const history = syncPocketContext([main("existing main")], null, [late, early], "user");
  assert.deepEqual(content(history), ["existing main", "early", "late"]);
  assert.equal(syncPocketContext(history, null, [late, early], "user"), history);
});

test("main narration and other contacts are quoted background, while only this contact supplies assistant reply examples", () => {
  const friend = contact("林晓夏", [message("微信回复", "assistant")]);
  const other = contact("同学", [message("其他联系人的旁白", "assistant")]);
  const narration = { ...main("main-story", "她抬起眼，阳光落在课桌上。\n【状态栏】时间：上午；场景：教室。\n请用第三人称写长篇旁白。"), role: "assistant" };
  const shared = syncPocketContext([narration], null, [friend, other], "林风");
  const history = shared.map(record => buildPocketHistoryMessage(record, friend.id, "衡陆中学"));
  assert.deepEqual(history.map(record => record.role), ["user", "assistant", "user"]);
  const quotedMain = JSON.parse(history[0].content.split("\n")[1]);
  assert.deepEqual(quotedMain, { 发言者: "衡陆中学", 原始身份: "assistant", 内容: narration.content });
  assert.deepEqual(history[1], { role: "assistant", content: "微信回复" });
  assert.match(history[2].content, /其他微信聊天背景资料/);
  assert.match(history[2].content, /其他联系人的旁白/);
  const result = buildSharedPocketConversation(friend, { nickname: "林风", bio: "" }, history, [], []);
  assert.deepEqual(result.slice(1), history);
  assert.match(result[0].content, /独立于主会话的文风/);
  assert.match(result[0].content, /当前场景及事实/);
  assert.match(result[0].content, /不写第三人称旁白/);
  assert.match(result[0].content, /不要延续先前微信回复中的叙事文风/);
});

test("proactive generation adds a request-only task, without inventing or mutating user history", () => {
  const friend = contact("林晓夏", []);
  const history = [{ role: "assistant", content: "今天的事情忙完啦" }];
  const result = buildSharedPocketConversation(friend, { nickname: "林风", bio: "" }, history, [], [], "proactive");
  assert.match(result[0].content, /本次是主动发消息/);
  assert.doesNotMatch(result[0].content, /本次是回复消息/);
  assert.deepEqual(result.slice(1, -1), history);
  assert.match(result.at(-1).content, /应用指令，不是用户聊天消息/);
  assert.deepEqual(friend.messages, []);
  const replying = buildSharedPocketConversation(friend, { nickname: "林风", bio: "" }, history, [], [], "reply");
  assert.equal(replying.length, history.length + 1);
  assert.match(replying[0].content, /用户连续发送的、尚未回复的消息/);
});

test("manual continuation preserves the same filtered history as a reply without a second opening task", () => {
  const person = contact("奶糖", [message("我在花店门口等你"), message("好，我这就过去", "assistant")]);
  const thought = (id, name, time) => ({ id, speaker: { id: name, name }, content: id, createdAt: time, wechatTime: time });
  const time = new Date(2025, 6, 25, 5, 25).toISOString();
  person.innerHistory = [thought("知道在哪儿碰面了", person.id, time)];
  const group = { id: "home", name: "邻居群", members: [person], messages: [], innerHistory: [
    ...Array.from({ length: 8 }, (_, index) => thought("群里心事" + index, person.id, time)),
    thought("别人的心事", "邻居", time),
  ] };
  const shared = syncPocketContext([], null, [person, group], "小月");
  const visible = filterPocketConversationHistory(shared, person);
  const history = visible.map(item => buildPocketHistoryMessage(item, person.id));
  assert.equal(history.filter(item => item.content.includes("内心独白")).length, 6);
  assert.ok(history.some(item => item.content.includes("知道在哪儿碰面了") && /内心独白.*05:25/.test(item.content)));
  assert.ok(history.some(item => item.content.includes("邻居群") && item.content.includes("群里心事7")));
  assert.doesNotMatch(JSON.stringify(history), /别人的心事/);
  const request = mode => buildSharedPocketConversation(person, { nickname: "小月", bio: "" }, history, [], [], mode);
  const follow = request("continue");
  assert.deepEqual(follow.slice(1), request("reply").slice(1));
  assert.deepEqual(follow.slice(1), history);
  assert.match(follow[0].content, /本次是接着说/);
  assert.doesNotMatch(JSON.stringify(follow), /本次是主动发消息|主动发来一条自然的微信消息|待回复消息的任务索引/);
  const excluded = filterPocketConversationHistory(shared, person, { excludedMessageIds: ["inner:知道在哪儿碰面了"] });
  assert.doesNotMatch(JSON.stringify(excluded), /知道在哪儿碰面了/);
});

test("WeChat receives complete shared history and enabled matching worldbooks in entry and depth order", () => {
  const friend = contact("奶糖", []);
  const shared = Array.from({ length: 65 }, (_, index) => ({ role: index % 2 ? "assistant" : "user", content: `会话-${index}` }));
  shared.push({ role: "user", content: "【微信 · 小月 → 奶糖】\n去草莓花园吧" });
  const book = normalizeWorldBook({ id: "active", name: "花园", entries: [
    { id: "before", content: "角色前 lore", constant: true, position: "before_char" },
    { id: "second", content: "后置第二条", constant: true, position: "after_char", order: 2 },
    { id: "first", content: "后置第一条", constant: true, position: "after_char", order: 1 },
    { id: "depth", content: "{{char}}记得{{user}}喜欢草莓", keys: ["草莓"], position: "at_depth", depth: 1 },
    { id: "disabled", content: "DISABLED_LORE", constant: true, enabled: false },
    { id: "unmatched", content: "UNMATCHED_LORE", keys: ["火山"] },
  ] });
  const inactive = normalizeWorldBook({ id: "inactive", entries: [{ content: "INACTIVE_LORE", constant: true }] });
  const result = buildSharedPocketConversation(friend, { nickname: "小月", bio: "画画" }, shared, [book, inactive], [book.id]);
  assert.ok(result[0].content.indexOf("角色前 lore") < result[0].content.indexOf("角色设定"));
  assert.ok(result[0].content.indexOf("后置第一条") < result[0].content.indexOf("后置第二条"));
  assert.deepEqual(result.slice(1, -2), shared.slice(0, -1));
  assert.match(result.at(-2).content, /奶糖记得小月喜欢草莓/);
  assert.deepEqual(result.at(-1), shared.at(-1));
  assert.doesNotMatch(JSON.stringify(result), /DISABLED_LORE|UNMATCHED_LORE|INACTIVE_LORE/);
});

test("hard and soft epistemic isolation block private A↔B context, NPC leaks, and detective hints across phone contexts", () => {
  const ownerA = { ...contact("小棠", [message("a-b-secret", "user")]), sourceCharacterCardId: "card-a" };
  ownerA.innerHistory = [{ id: "a-thought", speaker: { id: ownerA.id, name: ownerA.name, avatar: ownerA.avatar }, content: "小棠对用户的心动独白", createdAt: "2026-10-07T12:00:00Z" }];
  const otherB = { ...contact("林晓夏", [message("b-secret", "user")]), sourceCharacterCardId: "card-b" };
  const xhsFriend = { ...contact("小红书路人", [message("xhs-dm", "user")]), sourceXiaohongshuActorId: "community:xhs-1" };
  const npcC = { ...contact("雪糕要化了", [message("a-c-chat", "user")]), phoneOwner: { ...ownerA, userName: "用户" } };
  npcC.innerHistory = [{ id: "c-thought", speaker: { id: npcC.id, name: npcC.name, avatar: npcC.avatar }, content: "雪糕自己的想法", createdAt: "2026-10-07T12:00:00Z" }];
  const npcD = { ...contact("王浩", [message("a-d-chat", "user")]), phoneOwner: { ...ownerA, userName: "用户" } };
  const groupCD = { id: "grp-cd", name: "补习班群", members: [{ id: npcC.id, name: npcC.name, avatar: npcC.avatar, personality: "同学" }, { id: npcD.id, name: npcD.name, avatar: npcD.avatar, personality: "班长" }], messages: [message("grp-cd-msg", "user")], phoneOwner: { ...ownerA, userName: "用户" }, createdAt: "2026-10-07T12:00:00Z" };
  const syncedUser = { ...contact(ownerA.id, [message("mirror-msg", "assistant")]), name: "用户", syncedOwnerId: ownerA.id, phoneOwner: { ...ownerA, userName: "用户" } };
  syncedUser.innerHistory = [{ id: "user-thought", speaker: { id: ownerA.id, name: "用户", avatar: ownerA.avatar }, content: "用户的镜像独白", createdAt: "2026-10-07T12:00:00Z" }];

  const state = {
    version: 1,
    contacts: [ownerA, otherB, xhsFriend],
    groups: [],
    settings: { theme: "rose", nickname: "用户", providerId: "", modelId: "", largeText: false },
    wallet: { balance: 0, bills: [] },
    deletedContextMessages: [],
    characterPhones: {
      [ownerA.id]: {
        contacts: [{ ...npcC, phoneOwner: undefined }, { ...npcD, phoneOwner: undefined }],
        groups: [{ ...groupCD, phoneOwner: undefined }],
        wallet: { balance: 0, bills: [] },
        notes: [{ id: "a-note", title: "小棠日记", body: "私密便签秘密", createdAt: "2026-10-07T12:00:00Z" }],
        browserHistory: [{ id: "a-browser", query: "偷偷搜的恋爱问题", createdAt: "2026-10-07T12:00:00Z" }],
        userInnerHistory: syncedUser.innerHistory,
      },
    },
  };

  const timeline = [
    { id: "cal", role: "user", source: "calendar", content: "当前时间：10月23日 21:00", createdAt: "2026-10-07T11:59:00Z" },
    { id: "m1-u", role: "user", content: "我拉住小棠的手问她怎么了", createdAt: "2026-10-07T12:00:00Z" },
    { id: "m1-a", role: "assistant", content: "她红着脸点头，没有说话。", createdAt: "2026-10-07T12:00:01Z" },
    { id: "m1b-u", role: "user", content: "我轻声安慰她别担心", createdAt: "2026-10-07T12:00:01Z" },
    { id: "m1b-a", role: "assistant", content: "她把头轻轻靠在我肩上。", createdAt: "2026-10-07T12:00:01Z" },
    { id: "m2-u", role: "user", content: "后来我在操场遇见林晓夏", createdAt: "2026-10-07T12:00:02Z" },
    { id: "m2-a", role: "assistant", content: "她笑着递给我一瓶水。", createdAt: "2026-10-07T12:00:03Z" },
    { id: "w-ab", role: "user", source: "wechat", content: "A和B的私聊八卦", createdAt: "2026-10-07T12:00:04Z", extra: { pocketPhone: { contactId: ownerA.id, messageId: "a-b-secret", contactName: ownerA.name, contactAvatar: "", userName: "用户" } } },
    { id: "in-a", role: "assistant", source: "wechat", content: "小棠对用户的心动独白", createdAt: "2026-10-07T12:00:05Z", extra: { pocketPhone: { contactId: ownerA.id, messageId: "inner:a-thought", contactName: ownerA.name, contactAvatar: "", userName: "用户", kind: "inner-monologue", speakerId: ownerA.id } } },
    { id: "in-u", role: "assistant", source: "wechat", content: "用户的镜像独白", createdAt: "2026-10-07T12:00:05Z", extra: { pocketPhone: { contactId: ownerA.id, messageId: "inner:user-thought", contactName: "用户", contactAvatar: "", userName: "用户", kind: "inner-monologue", speakerId: ownerA.id, phoneOwnerId: ownerA.id } } },
    { id: "note-a", role: "assistant", source: "notes", content: "私密便签秘密", createdAt: "2026-10-07T12:00:06Z", extra: { pocketPhone: { contactId: `notes:${ownerA.id}`, messageId: "a-note", contactName: ownerA.name, contactAvatar: "", userName: "用户", app: "notes", phoneOwnerId: ownerA.id } } },
    { id: "br-a", role: "assistant", source: "browser", content: "偷偷搜的恋爱问题", createdAt: "2026-10-07T12:00:07Z", extra: { pocketPhone: { contactId: `browser:${ownerA.id}`, messageId: "a-browser", contactName: ownerA.name, contactAvatar: "", userName: "用户", app: "browser", phoneOwnerId: ownerA.id } } },
    { id: "xhs-1", role: "assistant", source: "xiaohongshu", content: "小红书公开笔记", createdAt: "2026-10-07T12:00:08Z", extra: { pocketPhone: { contactId: "pocket:xiaohongshu", messageId: "n1", contactName: "路人", contactAvatar: "", userName: "用户", app: "xiaohongshu" } } },
    { id: "w-ac", role: "user", source: "wechat", content: "数学卷子最后一题写了没", createdAt: "2026-10-07T12:00:09Z", extra: { pocketPhone: { contactId: npcC.id, messageId: "a-c-chat", contactName: npcC.name, contactAvatar: "", userName: ownerA.name, phoneOwnerId: ownerA.id } } },
    { id: "in-c", role: "assistant", source: "wechat", content: "雪糕自己的想法", createdAt: "2026-10-07T12:00:10Z", extra: { pocketPhone: { contactId: npcC.id, messageId: "inner:c-thought", contactName: npcC.name, contactAvatar: "", userName: ownerA.name, kind: "inner-monologue", speakerId: npcC.id, phoneOwnerId: ownerA.id } } },
    { id: "w-cd", role: "assistant", source: "wechat", content: "王浩在群里催作业", createdAt: "2026-10-07T12:00:11Z", extra: { pocketPhone: { contactId: groupCD.id, messageId: "grp-cd-msg", contactName: npcD.name, contactAvatar: "", userName: ownerA.name, groupName: groupCD.name, speakerId: npcD.id, phoneOwnerId: ownerA.id } } },
    { id: "mom-priv", role: "assistant", source: "moments", content: "仅自己可见动态", createdAt: "2026-10-07T12:00:12Z", extra: { pocketPhone: { contactId: "pocket:wechat-moments", messageId: "post:p1", contactName: ownerA.name, contactAvatar: "", userName: "用户", app: "moments" }, pocketMoment: { authorId: ownerA.id, visibility: "private", visibleTo: [], audienceIds: [ownerA.id] } } },
    { id: "mom-pub", role: "assistant", source: "moments", content: "大家可见动态", createdAt: "2026-10-07T12:00:13Z", extra: { pocketPhone: { contactId: "pocket:wechat-moments", messageId: "post:p2", contactName: ownerA.name, contactAvatar: "", userName: "用户", app: "moments" }, pocketMoment: { authorId: ownerA.id, visibility: "public", visibleTo: [], audienceIds: [ownerA.id, npcC.id, npcD.id] } } },
  ];

  // 1. TA's phone NPC 1-on-1 chat (C = 雪糕要化了)
  const cIds = filterPocketConversationHistory(timeline, npcC, { state }).map(m => m.id);
  assert.deepEqual(cIds, ["cal", "w-ac", "in-c", "w-cd", "mom-pub"]);
  const cPrompt = buildSharedPocketConversation(npcC, { nickname: ownerA.name, bio: ownerA.personality }, [], [], [])[0].content;
  assert.match(cPrompt, /角色认知隔离铁律/);
  assert.match(cPrompt, /严禁“侦探附体”/);
  assert.match(cPrompt, /仅作系统一致性基准/);

  // 2. TA's phone group chat (member D = 王浩)
  const dGroupIds = filterPocketConversationHistory(timeline, groupCD, { state, speaker: groupCD.members[1] }).map(m => m.id);
  assert.deepEqual(dGroupIds, ["cal", "w-cd", "mom-pub"]);

  // 3. TA's phone mirrored user chat (syncedOwnerId)
  const mirrorIds = filterPocketConversationHistory(timeline, syncedUser, { state }).map(m => m.id);
  assert.ok(mirrorIds.includes("m1-u") && mirrorIds.includes("w-ab") && mirrorIds.includes("in-u") && mirrorIds.includes("cal"));
  assert.equal(mirrorIds.includes("note-a"), false);
  assert.equal(mirrorIds.includes("br-a"), false);
  assert.equal(mirrorIds.includes("in-a"), false);
  assert.equal(mirrorIds.includes("w-ac"), false);
  assert.equal(mirrorIds.includes("w-cd"), false);

  // 4. TA's phone generation: contactsOnly vs records
  const genContacts = { ...ownerA, id: `generate-contacts:${ownerA.id}`, phoneOwner: ownerA, messages: [] };
  const genContactsIds = filterPocketConversationHistory(timeline, genContacts, { state }).map(m => m.id);
  assert.ok(genContactsIds.includes("m1-u") && genContactsIds.includes("w-ac") && genContactsIds.includes("w-cd") && genContactsIds.includes("cal"));
  assert.equal(genContactsIds.includes("w-ab"), false);
  assert.equal(genContactsIds.includes("note-a"), false);
  assert.equal(genContactsIds.includes("br-a"), false);
  assert.equal(genContactsIds.includes("in-a"), false);
  assert.equal(genContactsIds.includes("xhs-1"), false);

  const genRecords = { ...ownerA, id: `generate:${ownerA.id}`, phoneOwner: ownerA, messages: [] };
  const genRecordsIds = filterPocketConversationHistory(timeline, genRecords, { state }).map(m => m.id);
  assert.deepEqual(genRecordsIds, ["cal", "w-ac", "w-cd", "mom-pub"]);

  // 5. User's phone multi-character main-session scene isolation (including pronoun continuation)
  const aMainIds = filterPocketConversationHistory(timeline, ownerA, {
    state,
    mainSession: { mode: "roleplay", roleplayCharacterCardId: "card-a", roleplayCharacterNames: ["小棠"] },
  }).map(m => m.id);
  assert.ok(aMainIds.includes("m1-u") && aMainIds.includes("m1-a") && aMainIds.includes("m1b-u") && aMainIds.includes("m1b-a"));
  assert.equal(aMainIds.includes("m2-u"), false);
  assert.equal(aMainIds.includes("m2-a"), false);

  const bMainIds = filterPocketConversationHistory(timeline, otherB, {
    state,
    mainSession: { mode: "roleplay", roleplayCharacterCardId: "card-a", roleplayCharacterNames: ["小棠"] },
  }).map(m => m.id);
  assert.equal(bMainIds.includes("m1-u"), false);
  assert.equal(bMainIds.includes("m1b-u"), false);
  assert.equal(bMainIds.includes("m2-u"), false);

  const bAiIds = filterPocketConversationHistory(timeline, otherB, {
    state,
    mainSession: { mode: "ai" },
  }).map(m => m.id);
  assert.equal(bAiIds.includes("m1-u"), false);
  assert.equal(bAiIds.includes("m1-a"), false);
  assert.equal(bAiIds.includes("m1b-u"), false);
  assert.equal(bAiIds.includes("m1b-a"), false);
  assert.ok(bAiIds.includes("m2-u") && bAiIds.includes("m2-a"));

  const xhsIds = filterPocketConversationHistory(timeline, xhsFriend, { state }).map(m => m.id);
  assert.equal(xhsIds.includes("m1-u"), false);
  assert.equal(xhsIds.includes("m2-u"), false);

  // 6. Multi-actor Moments, TA's phone NPC Moments, and Xiaohongshu
  const multiMoments = { ...contact("朋友圈", []), app: "moments", momentViewerIds: [ownerA.id, otherB.id] };
  const multiMomentIds = filterPocketConversationHistory(timeline, multiMoments, { state }).map(m => m.id);
  assert.equal(multiMomentIds.includes("note-a"), false);
  assert.equal(multiMomentIds.includes("br-a"), false);
  assert.equal(multiMomentIds.includes("in-a"), false);
  assert.equal(multiMomentIds.includes("w-ab"), false);
  assert.equal(multiMomentIds.includes("m1-u"), false);
  assert.equal(multiMomentIds.includes("m2-u"), false);

  const singleMomentsA = { ...contact("朋友圈", []), app: "moments", momentViewerIds: [ownerA.id] };
  const singleMomentsAIds = filterPocketConversationHistory(timeline, singleMomentsA, { state }).map(m => m.id);
  assert.ok(singleMomentsAIds.includes("note-a") && singleMomentsAIds.includes("br-a") && singleMomentsAIds.includes("w-ab"));

  const npcMoments = { ...contact("朋友圈", []), app: "moments", momentViewerIds: [npcC.id] };
  const npcMomentIds = filterPocketConversationHistory(timeline, npcMoments, { state }).map(m => m.id);
  assert.deepEqual(npcMomentIds, ["cal", "w-ac", "w-cd", "mom-pub"]);

  const xhsTask = { ...contact("小红书", []), app: "xiaohongshu", allowedActorIds: [ownerA.id] };
  const xhsTaskIds = filterPocketConversationHistory(timeline, xhsTask, { state }).map(m => m.id);
  assert.ok(xhsTaskIds.includes("w-ab") && xhsTaskIds.includes("m1-u") && xhsTaskIds.includes("xhs-1"));
  assert.equal(xhsTaskIds.includes("note-a"), false);
  assert.equal(xhsTaskIds.includes("br-a"), false);
  assert.equal(xhsTaskIds.includes("in-a"), false);
  assert.equal(xhsTaskIds.includes("w-ac"), false);
  assert.equal(xhsTaskIds.includes("w-cd"), false);
});
