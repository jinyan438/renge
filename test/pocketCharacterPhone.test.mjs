import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_POCKET_USER_AVATAR, emptyPocketState, makePocketContact, normalizePocketState, getPocketConversations, getPocketGenerationMode, getPocketConversationBubbles, POCKET_FEMALE_AVATARS, POCKET_MALE_AVATARS } from "../src/pocketPhoneState.ts";
import { characterPhoneView, commitCharacterPhoneView, applyCharacterPhoneGeneration, characterPhoneGenerationPrompt, syncCharacterPhoneWallets } from "../src/pocketCharacterPhone.ts";
import { buildPocketHistoryMessage, buildSharedPocketConversation, formatPocketContextMessage, syncPocketContext } from "../src/pocketPhoneContext.ts";
import { applyPocketContextChanges, recordPocketContextDeletions } from "../src/pocketPhoneSync.ts";
import { appendPocketAttachment, settlePocketTransfer, pocketReplyMessages } from "../src/pocketWechatMedia.ts";

const user = { nickname: "小月", bio: "喜欢画画", avatarImage: "/touxiang/20.png" };
const actor = name => makePocketContact({ name, personality: "{{char}}是{{user}}的朋友", avatar: "/touxiang/9.png", greeting: "", sourceLabel: "角色卡", sourceCharacterCardId: `card-${name}` });
const message = (id, role, extra = {}) => ({ id, role, content: id, createdAt: "2026-10-08T10:00:00Z", ...extra });
const seed = () => ({ ...emptyPocketState(), contacts: [{ ...actor("奶糖"), messages: [message("用户消息", "user"), message("角色消息", "assistant")] }, actor("薄荷")] });
const generated = (name = "同事") => JSON.stringify({ contacts: [{ name, personality: "喜欢烘焙的同事", avatarIndex: 2, messages: [{ from: "ta", text: "明天一起值班" }, { from: "them", text: "好呀" }] }] });
const generatedWithGroup = () => ({ ...JSON.parse(generated()), groups: [{ name: "花店值班群", members: [{ name: "同事" }, { name: "阿林", personality: "花店店长，负责排班", avatarIndex: 3 }], messages: [{ from: "ta", text: "大家确认明天排班" }, { from: "them", name: "同事", text: "我明天早班" }, { from: "them", name: "阿林", text: "值班表发到群里了" }] }] });

test("synchronized views retain original reply segmentation, manual line breaks and single attachment/code bubbles after reload", () => {
  const root = seed(); const owner = root.contacts[0];
  owner.messages = [message("manual", "user", { content: "学校门口\n我在这边" }),
    message("reply", "assistant", { content: "你发校门口做什么？\n这个点你怎么跑出去的，下午还有课。\n上课前回来。\n别当没听见。" }),
    message("code", "assistant", { content: "代码：\n```js\nconsole.log(1)\n```" }),
    message("location", "assistant", { content: "[位置：学校门口]", attachment: { kind: "location", name: "学校门口", address: "南门" } })];
  const restored = normalizePocketState(JSON.parse(JSON.stringify(root)));
  const original = restored.contacts[0]; const mirror = characterPhoneView(restored, owner.id, user).contacts[0];
  original.messages.forEach((item, index) => assert.deepEqual(getPocketConversationBubbles(mirror, mirror.messages[index]), getPocketConversationBubbles(original, item)));
  assert.equal(getPocketConversationBubbles(mirror, mirror.messages[0]).length, 1);
  assert.equal(getPocketConversationBubbles(mirror, mirror.messages[1]).length, 4);
  assert.equal(getPocketConversationBubbles(mirror, mirror.messages[2]).length, 1);
  assert.equal(getPocketConversationBubbles(mirror, mirror.messages[3]).length, 1);
  const npc = actor("同事"); npc.messages = [message("npc-reply", "assistant", { content: "好呀\n明天见" })];
  assert.equal(getPocketConversationBubbles(npc, npc.messages[0]).length, 2);
});

test("generated user replies split in both phones immediately and after reload, with compatibility for older generation markers", () => {
  const root = seed(); const owner = root.contacts[0];
  const view = characterPhoneView(root, owner.id, user);
  const texts = ["是，真的", "我什么时候拿这种事逗过你", "你不信的话我可以再说一遍", "你先把月考考完，我不走"];
  const replies = pocketReplyMessages(texts, new Date().toISOString(), "角色消息");
  view.contacts[0].messages.push(...replies);
  assert.deepEqual(getPocketConversationBubbles(view.contacts[0], replies[0]), texts);
  const saved = commitCharacterPhoneView(root, owner.id, view);
  assert.equal(saved.contacts[0].messages.at(-1).role, "user");
  assert.deepEqual(getPocketConversationBubbles(saved.contacts[0], saved.contacts[0].messages.at(-1)), texts);
  const legacy = message("legacy", "user", { content: texts.join("\n"), replyContextMessageId: "" });
  saved.contacts[0].messages.push(legacy);
  const restored = normalizePocketState(JSON.parse(JSON.stringify(saved)));
  const mirror = characterPhoneView(restored, owner.id, user).contacts[0];
  for (const item of restored.contacts[0].messages.slice(-2)) {
    assert.equal(item.generated, true);
    assert.deepEqual(getPocketConversationBubbles(restored.contacts[0], item), texts);
    assert.deepEqual(getPocketConversationBubbles(mirror, mirror.messages.find(message => message.id === item.id)), texts);
  }
  const edited = applyPocketContextChanges(restored, [{ contactId: owner.id, messageId: legacy.id, content: "修改第一段\n修改第二段" }]);
  assert.deepEqual(getPocketConversationBubbles(edited.contacts[0], edited.contacts[0].messages.at(-1)), ["修改第一段", "修改第二段"]);
});

test("owner phone projects a single canonical user chat and writes both directions without duplicate records", () => {
  const root = seed(); const owner = root.contacts[0];
  const view = characterPhoneView(root, owner.id, user);
  assert.deepEqual(view.contacts[0].messages.map(item => item.role), ["assistant", "user"]);
  view.contacts[0].messages.push(message("角色手动发送", "user"), message("用户模拟回复", "assistant", { replyContextMessageId: "角色手动发送" }));
  const next = commitCharacterPhoneView(root, owner.id, view);
  assert.deepEqual(next.contacts[0].messages.map(item => item.role), ["user", "assistant", "assistant", "user"]);
  assert.equal(next.characterPhones[owner.id].contacts.length, 0);
  assert.equal(next.contacts[1], root.contacts[1]);
  const reloaded = normalizePocketState(JSON.parse(JSON.stringify(next)));
  assert.equal(reloaded.contacts[0].messages.at(-1).replyContextMessageId, "角色手动发送");
  assert.equal(getPocketGenerationMode(characterPhoneView(reloaded, owner.id, user).contacts[0]), "continue");
  const records = syncPocketContext([], null, getPocketConversations(next), user.nickname);
  assert.equal(records.length, 4);
  assert.match(formatPocketContextMessage(records[2]), /奶糖 → 小月/);
  assert.match(formatPocketContextMessage(records[3]), /小月 → 奶糖/);
  assert.deepEqual(buildPocketHistoryMessage(records[2], owner.id, "", undefined, true), { role: "user", content: "角色手动发送" });
});

test("generated contacts remain owner-specific, survive reload and inject the owner as sender", () => {
  const root = seed(); const owner = root.contacts[0];
  const view = applyCharacterPhoneGeneration(characterPhoneView(root, owner.id, user), generated(), [user.nickname], owner);
  const next = commitCharacterPhoneView(root, owner.id, view);
  assert.equal(next.contacts.length, 2);
  assert.equal(characterPhoneView(next, root.contacts[1].id, user).contacts.length, 1);
  const restored = normalizePocketState(next);
  const npc = characterPhoneView(restored, owner.id, user).contacts[1];
  assert.equal(npc.messages.length, 2);
  assert.ok(npc.contextCharacterCardIds.includes(owner.sourceCharacterCardId));
  const records = syncPocketContext([], null, getPocketConversations(restored), user.nickname);
  const npcRecords = records.filter(item => item.extra.pocketPhone.contactId === npc.id);
  assert.match(formatPocketContextMessage(npcRecords[0]), /奶糖 → 同事/);
  assert.match(formatPocketContextMessage(npcRecords[1]), /同事 → 奶糖/);
  const prompt = buildSharedPocketConversation(npc, { nickname: owner.name, bio: owner.personality }, [], [], [])[0].content;
  assert.match(prompt, /奶糖是小月的朋友/);
  assert.match(prompt, /只以当前联系人或群成员身份回复手机主人/);
});

test("generation excludes the real user and owner, appends existing histories and rejects partial invalid responses atomically", () => {
  const root = seed(); const owner = root.contacts[0]; const base = characterPhoneView(root, owner.id, user);
  assert.throws(() => applyCharacterPhoneGeneration(base, generated("小月"), [user.nickname], owner), /同步联系人/);
  assert.throws(() => applyCharacterPhoneGeneration(base, generated("奶糖"), [user.nickname], owner), /同步联系人/);
  const once = applyCharacterPhoneGeneration(base, generated(), [user.nickname], owner);
  const twice = applyCharacterPhoneGeneration(once, generated(), [user.nickname], owner);
  assert.equal(twice.contacts.length, 2); assert.equal(twice.contacts[1].id, once.contacts[1].id); assert.equal(twice.contacts[1].messages.length, 4);
  const invalid = JSON.parse(generated()); invalid.contacts.push({ name: "坏格式", personality: "同学", messages: [{ from: "user", text: "错误" }] });
  assert.throws(() => applyCharacterPhoneGeneration(once, JSON.stringify(invalid), [user.nickname], owner), /聊天记录格式/);
  assert.equal(once.contacts[1].messages.length, 2);
  const only = applyCharacterPhoneGeneration(base, generated(), [user.nickname], owner, true);
  assert.equal(only.contacts[1].messages.length, 0);
  assert.match(characterPhoneGenerationPrompt(owner, base, user), /绝对不要生成用户/);
});

test("main edits and deletions reach nested chats and both synchronized perspectives without resurrection", () => {
  const root = seed(); const owner = root.contacts[0];
  const generatedView = applyCharacterPhoneGeneration(characterPhoneView(root, owner.id, user), generated(), [user.nickname], owner);
  const saved = commitCharacterPhoneView(root, owner.id, generatedView); const npc = saved.characterPhones[owner.id].contacts[0];
  const edited = applyPocketContextChanges(saved, [{ contactId: npc.id, messageId: npc.messages[0].id, content: "改过的消息" }, { contactId: owner.id, messageId: "用户消息", content: null }]);
  assert.equal(edited.characterPhones[owner.id].contacts[0].messages[0].content, "改过的消息");
  assert.equal(characterPhoneView(edited, owner.id, user).contacts[0].messages.length, 1);
  const cleared = recordPocketContextDeletions(edited, { ...edited, characterPhones: { ...edited.characterPhones, [owner.id]: { ...edited.characterPhones[owner.id], contacts: [] } } });
  const stale = syncPocketContext([], null, getPocketConversations(edited), user.nickname);
  const fresh = syncPocketContext(stale, getPocketConversations(edited), getPocketConversations(cleared), user.nickname, cleared.deletedContextMessages);
  assert.equal(fresh.length, 1);
});

test("contact generation also creates empty groups, reuses friend identities and preserves group-only members", () => {
  const root = seed(); const owner = root.contacts[0]; const base = characterPhoneView(root, owner.id, user);
  const once = applyCharacterPhoneGeneration(base, JSON.stringify(generatedWithGroup()), [user.nickname], owner, true);
  assert.equal(once.contacts.length, 2); assert.equal(once.groups.length, 1); assert.equal(once.groups[0].messages.length, 0);
  assert.equal(once.groups[0].members[0].id, once.contacts[1].id); assert.equal(once.groups[0].members[1].name, "阿林");
  assert.equal(once.contacts.some(contact => contact.name === "阿林"), false);
  const twice = applyCharacterPhoneGeneration(once, JSON.stringify(generatedWithGroup()), [user.nickname], owner, true);
  assert.equal(twice.groups.length, 1); assert.equal(twice.groups[0].id, once.groups[0].id); assert.deepEqual(twice.groups[0].members, once.groups[0].members);
  const restored = normalizePocketState(JSON.parse(JSON.stringify(commitCharacterPhoneView(root, owner.id, twice))));
  assert.deepEqual(restored.characterPhones[owner.id].groups[0].members, once.groups[0].members); assert.equal(characterPhoneView(restored, root.contacts[1].id, user).groups.length, 0);
  assert.match(characterPhoneGenerationPrompt(owner, base, user, true), /通讯录和群聊/);
  const fullPrompt = characterPhoneGenerationPrompt(owner, base, user);
  assert.match(fullPrompt, /"groups"/);
  assert.match(fullPrompt, /女角色 avatarIndex 为 1 至 17/);
  assert.match(fullPrompt, /男角色 avatarIndex 为 1 至 15/);
});

test("generated contacts and group members enforce independent female and male avatar pools", () => {
  const root = seed(); const owner = root.contacts[0]; const base = characterPhoneView(root, owner.id, user);
  const payload = {
    contacts: [
      { name: "林姐", gender: "女", personality: "开朗的花艺师", avatarIndex: 5, messages: [] },
      { name: "阿峰", gender: "男", personality: "话不多的快递员", avatarIndex: 2, messages: [] },
    ],
    groups: [{
      name: "邻里群",
      members: [
        { name: "小满", gender: "女", personality: "爱养猫的邻居", avatarIndex: 17 },
        { name: "周哥", gender: "男", personality: "修车店老板", avatarIndex: 5 },
      ],
      messages: [],
    }],
  };
  const next = applyCharacterPhoneGeneration(base, JSON.stringify(payload), [user.nickname], owner, true);
  const female = next.contacts.find(c => c.name === "林姐");
  const male = next.contacts.find(c => c.name === "阿峰");
  assert.equal(female.gender, "female"); assert.equal(female.avatar, POCKET_FEMALE_AVATARS[4]);
  assert.equal(male.gender, "male"); assert.equal(male.avatar, POCKET_MALE_AVATARS[1]);
  const groupFemale = next.groups[0].members.find(m => m.name === "小满");
  const groupMale = next.groups[0].members.find(m => m.name === "周哥");
  assert.equal(groupFemale.gender, "female"); assert.equal(groupFemale.avatar, POCKET_FEMALE_AVATARS[16]);
  assert.equal(groupMale.gender, "male"); assert.ok(POCKET_MALE_AVATARS.includes(groupMale.avatar));
});

test("generated groups continue in place, deduplicate imports and mark only answered owner messages as covered", () => {
  const root = seed(); const owner = root.contacts[0]; const base = characterPhoneView(root, owner.id, user);
  const first = applyCharacterPhoneGeneration(base, JSON.stringify(generatedWithGroup()), [user.nickname], owner);
  const group = first.groups[0]; assert.equal(group.messages.length, 3); assert.equal(group.messages[1].speaker.id, first.contacts[1].id); assert.equal(group.messages[2].speaker.id, group.members[1].id);
  assert.equal(getPocketGenerationMode(group), "continue");
  const duplicate = applyCharacterPhoneGeneration(first, JSON.stringify({ contacts: [], groups: [{ ...generatedWithGroup().groups[0], id: group.id }] }), [user.nickname], owner);
  assert.equal(duplicate.groups.length, 1); assert.deepEqual(duplicate.groups[0].messages, group.messages);
  const continued = applyCharacterPhoneGeneration(first, JSON.stringify({ contacts: [], groups: [{ id: group.id, name: group.name, messages: [{ from: "ta", text: "今晚有谁值班" }, { from: "them", name: "阿林", text: "我来值班" }] }] }), [user.nickname], owner);
  assert.equal(continued.groups[0].id, group.id); assert.equal(continued.groups[0].messages.length, 5); assert.deepEqual(continued.groups[0].members, group.members); assert.equal(getPocketGenerationMode(continued.groups[0]), "continue");
  const pending = applyCharacterPhoneGeneration(continued, JSON.stringify({ groups: [{ id: group.id, name: group.name, messages: [{ from: "ta", text: "请把新排班表发我" }] }] }), [user.nickname], owner);
  assert.equal(getPocketGenerationMode(pending.groups[0]), "reply");
  const ownerOnly = applyCharacterPhoneGeneration(base, JSON.stringify({ groups: [{ name: "兴趣群", members: [{ name: "群友", personality: "爱养花" }], messages: [{ from: "ta", text: "有人吗" }, { from: "ta", text: "想请教一个问题" }] }] }), [user.nickname], owner);
  assert.equal(getPocketGenerationMode(ownerOnly.groups[0]), "reply"); assert.equal(ownerOnly.groups[0].replyContextMessageId, "");
});

test("invalid groups, forged speakers and real user members reject the entire contacts-and-groups batch", () => {
  const root = seed(); const owner = root.contacts[0]; const base = characterPhoneView(root, owner.id, user); const before = JSON.stringify(base);
  for (const makeInvalid of [
    data => { data.groups[0].messages[1].name = "未知发言人"; },
    data => { data.groups[0].members.push({ name: "小月", personality: "真实用户" }); },
    data => { data.groups[0].members.push({ name: "别名", nickname: "小月", personality: "真实用户" }); },
    data => { data.groups[0].members[1].id = owner.id; },
    data => { data.groups[0].members[1].personality = ""; },
    data => { data.groups[0].members.push({ name: "同事" }); },
    data => { data.groups.push(data.groups[0]); },
    data => { data.groups[0].id = "unknown-group"; },
  ]) {
    const data = generatedWithGroup(); makeInvalid(data);
    assert.throws(() => applyCharacterPhoneGeneration(base, JSON.stringify(data), [user.nickname], owner)); assert.equal(JSON.stringify(base), before);
  }
});

test("generated group messages persist, inject named speakers and synchronize main edits and deletes without touching private chats", () => {
  const root = seed(); const owner = root.contacts[0];
  const view = applyCharacterPhoneGeneration(characterPhoneView(root, owner.id, user), JSON.stringify(generatedWithGroup()), [user.nickname], owner);
  const saved = normalizePocketState(JSON.parse(JSON.stringify(commitCharacterPhoneView(root, owner.id, view))));
  const group = saved.characterPhones[owner.id].groups[0]; const npc = saved.characterPhones[owner.id].contacts[0];
  const history = syncPocketContext([], null, getPocketConversations(saved), user.nickname);
  const groupHistory = history.filter(message => message.extra?.pocketPhone?.groupName === group.name);
  assert.equal(groupHistory.length, 3); assert.match(formatPocketContextMessage(groupHistory[0]), /微信群 · 花店值班群 · 奶糖/); assert.match(formatPocketContextMessage(groupHistory[2]), /微信群 · 花店值班群 · 阿林/);
  assert.match(buildPocketHistoryMessage(groupHistory[2], npc.id).content, /其他微信聊天背景资料[\s\S]*阿林/);
  assert.equal(syncPocketContext(history, null, getPocketConversations(saved), user.nickname), history);
  const changed = applyPocketContextChanges(saved, [{ contactId: group.id, messageId: group.messages[0].id, content: "主会话改过的排班" }, { contactId: group.id, messageId: group.messages[2].id, content: null }]);
  assert.equal(changed.characterPhones[owner.id].groups[0].messages[0].content, "主会话改过的排班"); assert.equal(changed.characterPhones[owner.id].groups[0].messages.length, 2);
  assert.deepEqual(changed.characterPhones[owner.id].contacts[0].messages, npc.messages);
  const after = syncPocketContext(history, getPocketConversations(saved), getPocketConversations(changed), user.nickname, changed.deletedContextMessages);
  assert.equal(after.filter(message => message.extra?.pocketPhone?.groupName === group.name).length, 2);
});

test("shared attachments reverse sides and transfer settlement credits the correct wallet once", () => {
  const root = seed(); const owner = root.contacts[0]; root.wallet.balance = 100;
  let view = characterPhoneView(root, owner.id, user); view.wallet.balance = 50;
  view = appendPocketAttachment(view, owner.id, { kind: "transfer", amount: 10, note: "请吃甜点", status: "pending" });
  let saved = commitCharacterPhoneView(root, owner.id, view);
  const transfer = saved.contacts[0].messages.at(-1);
  assert.equal(transfer.role, "assistant"); assert.equal(saved.wallet.balance, 100); assert.equal(saved.characterPhones[owner.id].wallet.balance, 40);
  view = characterPhoneView(saved, owner.id, user);
  view = settlePocketTransfer(view, owner.id, transfer.id, "received", "assistant");
  saved = commitCharacterPhoneView(saved, owner.id, view);
  assert.equal(saved.wallet.balance, 110);
  assert.equal(commitCharacterPhoneView(saved, owner.id, characterPhoneView(saved, owner.id, user)).wallet.balance, 110);
});

test("accepting a user's transfer from either phone credits the owner once", () => {
  let root = seed(); root.wallet.balance = 100; const owner = root.contacts[0];
  root = appendPocketAttachment(root, owner.id, { kind: "transfer", amount: 20, note: "请吃饭", status: "pending" });
  const id = root.contacts[0].messages.at(-1).id;
  const accepted = settlePocketTransfer(root, owner.id, id, "received", "assistant");
  const synced = syncCharacterPhoneWallets(root, accepted);
  assert.equal(synced.wallet.balance, 80); assert.equal(synced.characterPhones[owner.id].wallet.balance, 20);
  assert.equal(syncCharacterPhoneWallets(root, synced).characterPhones[owner.id].wallet.balance, 20);
  const view = characterPhoneView(root, owner.id, user);
  const settledView = settlePocketTransfer(view, owner.id, id, "received", "user");
  const committed = syncCharacterPhoneWallets(root, commitCharacterPhoneView(root, owner.id, settledView));
  assert.equal(committed.characterPhones[owner.id].wallet.balance, 20);
});

test("character phone mirrored user contact follows protagonist avatar override, app avatar, or default", () => {
  const root = seed(); const owner = root.contacts[0];
  assert.equal(characterPhoneView(root, owner.id, user).contacts[0].avatar, user.avatarImage);
  assert.equal(characterPhoneView(root, owner.id, { ...user, avatarImage: "" }).contacts[0].avatar, DEFAULT_POCKET_USER_AVATAR);
  const custom = { ...root, settings: { ...root.settings, avatar: "/touxiang/male-1.jpg" } };
  assert.equal(characterPhoneView(custom, owner.id, user).contacts[0].avatar, "/touxiang/male-1.jpg");
});

test("character phone generation assigns unique UIDs and parses public profile fields for contacts and group members", () => {
  const root = seed();
  root.settings.userProfile = { uid: "11223344", gender: "male", age: 30, birthday: "03-18", zodiac: "双鱼座", signature: "慢生活" };
  const owner = root.contacts[0];
  const view = characterPhoneView(root, owner.id, user);
  assert.equal(view.contacts[0].uid, "11223344");
  assert.equal(view.contacts[0].age, 30);
  assert.equal(view.contacts[0].birthday, "03-18");
  assert.equal(view.contacts[0].zodiac, "双鱼座");
  assert.equal(view.contacts[0].signature, "慢生活");

  const payload = {
    contacts: [{ name: "阿禾", gender: "女", age: 21, birthday: "08-09", signature: "早班花艺师", personality: "开朗同事", avatarIndex: 1, messages: [] }],
    groups: [{ name: "值班群", members: [{ name: "阿林", gender: "男", age: 26, birthday: "12-01", zodiac: "射手座", signature: "排班找我", personality: "店长", avatarIndex: 2 }], messages: [] }],
  };
  const next = applyCharacterPhoneGeneration(view, JSON.stringify(payload), [user.nickname], owner, true);
  const npc = next.contacts.find(c => c.name === "阿禾");
  const member = next.groups[0].members.find(m => m.name === "阿林");
  assert.match(npc.uid, /^\d{8}$/);
  assert.equal(npc.age, 21);
  assert.equal(npc.birthday, "08-09");
  assert.equal(npc.zodiac, "狮子座");
  assert.equal(npc.signature, "早班花艺师");
  assert.match(member.uid, /^\d{8}$/);
  assert.equal(member.age, 26);
  assert.equal(member.zodiac, "射手座");
  assert.equal(member.signature, "排班找我");
  assert.equal(new Set([owner.uid, view.contacts[0].uid, npc.uid, member.uid]).size, 4);
});

test("character phone generation prompt enforces pure names and strips attached identity labels across contacts, groups and speakers", () => {
  const root = seed();
  const owner = root.contacts[0];
  const view = characterPhoneView(root, owner.id, user);
  const prompt = characterPhoneGenerationPrompt(owner, view, user);
  assert.match(prompt, /命名规则：.*严禁把“高一女生”/);
  assert.match(prompt, /生成一个自然的纯姓名（name）和微信昵称（nickname）/);
  assert.match(prompt, /"members":\[\{"id":"已有人物可填原id，新人物不填","name":"纯姓名（不含身份名）","nickname":"微信昵称（必填，无则按人设生成）"/);

  const payload = {
    contacts: [{ name: "苏晚（高一女生）", nickname: "晚晚（高一女生）", gender: "女", personality: "有点胆小。", avatarIndex: 1, messages: [] }],
    groups: [{
      name: "白空间小队",
      members: [
        { name: "苏晚（高一女生）" },
        { name: "周明（班主任）", nickname: "老周（班主任）", gender: "男", personality: "冷静可靠。", avatarIndex: 2 },
      ],
      messages: [
        { from: "ta", text: "大家还在吗" },
        { from: "them", name: "苏晚（高一女生）", text: "我在" },
        { from: "them", name: "周明（班主任）", text: "别慌" },
      ],
    }],
  };
  const next = applyCharacterPhoneGeneration(view, JSON.stringify(payload), [user.nickname], owner);
  const contact = next.contacts.find(item => item.name === "苏晚");
  assert.ok(contact);
  assert.equal(contact.nickname, "晚晚");
  assert.match(contact.personality, /高一女生/);
  const group = next.groups[0];
  assert.equal(group.members[0].id, contact.id);
  assert.equal(group.members[1].name, "周明");
  assert.equal(group.members[1].nickname, "老周");
  assert.match(group.members[1].personality, /班主任/);
  assert.equal(group.messages[1].speaker.id, contact.id);
  assert.equal(group.messages[2].speaker.id, group.members[1].id);
});
