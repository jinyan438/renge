import assert from "node:assert/strict";
import test from "node:test";
import { emptyPocketState, makePocketContact, normalizePocketState } from "../src/pocketPhoneState.ts";
import { makePocketGroup } from "../src/pocketPhoneGroup.ts";
import { appendPocketAttachment, applyPocketTransferReplies, editPocketBalance, normalizePocketAttachment, parsePocketMoney, pocketMediaPrompt, pocketMessagePreview, pocketReplyMessages, settlePocketTransfer } from "../src/pocketWechatMedia.ts";
import { applyPocketContextChanges } from "../src/pocketPhoneSync.ts";
import { syncPocketContext } from "../src/pocketPhoneContext.ts";

const contact = name => makePocketContact({ name, avatar: "/touxiang/1.png", personality: "朋友", greeting: "", sourceLabel: "" });
const fixture = () => ({ ...emptyPocketState(), contacts: [contact("奶糖"), contact("薄荷")] });
const transfer = amount => ({ kind: "transfer", amount, note: "午饭钱", status: "pending" });

test("old phone data starts at zero and edits survive normalization", () => {
  const old = fixture(); delete old.wallet;
  const restored = normalizePocketState(old);
  assert.deepEqual(restored.wallet, { balance: 0, bills: [] });
  const edited = editPocketBalance(restored, 100.12);
  assert.equal(edited.wallet.balance, 100.12); assert.equal(edited.wallet.bills[0].amount, 100.12);
  assert.deepEqual(normalizePocketState(JSON.parse(JSON.stringify(edited))), edited);
  assert.equal(normalizePocketState({ ...edited, wallet: { balance: Infinity, bills: [null] } }).wallet.balance, 0);
  for (const value of ["", "-1", "NaN", "1e2", "1.001", "0", "9999999999"]) assert.throws(() => parsePocketMoney(value));
  assert.equal(parsePocketMoney("0", true), 0); assert.equal(parsePocketMoney("5.20"), 5.2);
});

test("outgoing debits, insufficient funds and refunds have atomic, idempotent balances", () => {
  const state = editPocketBalance(fixture(), .3); const id = state.contacts[0].id;
  const sent = appendPocketAttachment(state, id, { ...transfer(.1), recipientId: id });
  assert.equal(sent.wallet.balance, .2); assert.equal(state.wallet.balance, .3);
  assert.throws(() => appendPocketAttachment(sent, id, transfer(.21)), /余额不足/);
  assert.equal(sent.contacts[0].messages.length, 1);
  const mid = sent.contacts[0].messages[0].id;
  const refunded = settlePocketTransfer(sent, id, mid, "returned", "assistant");
  assert.equal(refunded.wallet.balance, .3); assert.equal(refunded.contacts[0].messages[0].attachment.status, "returned");
  assert.equal(settlePocketTransfer(refunded, id, mid, "returned", "assistant"), refunded);
  assert.equal(settlePocketTransfer(sent, id, mid, "received", "user"), sent);
});

test("incoming transfers add money only when accepted, exactly once; refusals do not add money", () => {
  const state = fixture(); const id = state.contacts[0].id;
  const incoming = pocketReplyMessages(["[转账:5.20:奶茶钱]"], new Date().toISOString(), "");
  state.contacts[0].messages = incoming;
  assert.equal(state.wallet.balance, 0);
  const received = settlePocketTransfer(state, id, incoming[0].id, "received", "user");
  assert.equal(received.wallet.balance, 5.2); assert.equal(received.wallet.bills.length, 1);
  assert.equal(settlePocketTransfer(received, id, incoming[0].id, "received", "user"), received);
  const declined = settlePocketTransfer(state, id, incoming[0].id, "returned", "user");
  assert.equal(declined.wallet.balance, 0); assert.equal(declined.wallet.bills.length, 0);
});

test("a group transfer can be accepted only by its named recipient", () => {
  const state = editPocketBalance(fixture(), 10);
  const group = makePocketGroup("午饭群", state.contacts, "我"); state.groups.push(group);
  const sent = appendPocketAttachment(state, group.id, { ...transfer(2), recipientId: state.contacts[0].id, recipientName: "奶糖" });
  const mid = sent.groups[0].messages[0].id;
  assert.equal(settlePocketTransfer(sent, group.id, mid, "received", "assistant", state.contacts[1].id), sent);
  const received = settlePocketTransfer(sent, group.id, mid, "received", "assistant", state.contacts[0].id);
  assert.equal(received.groups[0].messages[0].attachment.status, "received"); assert.equal(received.wallet.balance, 8);
  assert.doesNotMatch(pocketMediaPrompt(sent.groups[0], state.contacts[1].id), new RegExp(mid));
});

test("validated model tokens settle only existing outgoing cards", () => {
  const state = editPocketBalance(fixture(), 10); const id = state.contacts[0].id;
  const sent = appendPocketAttachment(state, id, { ...transfer(2), recipientId: id }); const mid = sent.contacts[0].messages[0].id;
  assert.match(pocketMediaPrompt(sent.contacts[0]), new RegExp(mid));
  const replies = pocketReplyMessages([`[收款:${mid}]`, "谢谢"], new Date().toISOString(), mid);
  const received = applyPocketTransferReplies(sent, id, replies);
  assert.equal(received.wallet.balance, 8); assert.equal(received.contacts[0].messages[0].attachment.status, "received");
  assert.equal(replies[0].content, "[已收款]"); assert.equal(applyPocketTransferReplies(received, id, pocketReplyMessages([`[收款:${mid}]`], "", "")), received);
});

test("image and voice cards persist, share text context and retain wallet through edits/deletions", () => {
  let state = fixture(); const id = state.contacts[0].id;
  state = appendPocketAttachment(state, id, { kind: "image", description: "草莓蛋糕", url: "data:image/png;base64,AAAA" });
  state = appendPocketAttachment(state, id, { kind: "voice", text: "今天一起吃蛋糕", seconds: 3, shown: true });
  const restored = normalizePocketState(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(restored, state);
  const history = syncPocketContext([], null, state.contacts, "我");
  assert.match(history[0].content, /图片.*草莓蛋糕/); assert.match(history[1].content, /语音 3秒.*一起吃蛋糕/);
  const edited = applyPocketContextChanges(state, [{ contactId: id, messageId: state.contacts[0].messages[0].id, content: null }]);
  assert.deepEqual(edited.wallet, state.wallet); assert.equal(edited.contacts[0].messages.length, 1);
  assert.equal(normalizePocketAttachment({ kind: "voice", text: "好", seconds: 61 }), undefined);
  assert.equal(normalizePocketAttachment({ ...transfer(.001) }), undefined);
  assert.equal(normalizePocketAttachment({ kind: "image", description: "图", url: "javascript:alert(1)" }).url, undefined);
});

test("sent locations persist and share their name and address with the model", () => {
  const state = fixture(); const id = state.contacts[0].id;
  const sent = appendPocketAttachment(state, id, { kind: "location", name: " 学校南门 ", address: " 文华路 18 号 " });
  const message = sent.contacts[0].messages[0];
  assert.deepEqual(message.attachment, { kind: "location", name: "学校南门", address: "文华路 18 号" });
  assert.equal(message.role, "user"); assert.equal(pocketMessagePreview(message), "[位置] 学校南门");
  assert.deepEqual(normalizePocketState(JSON.parse(JSON.stringify(sent))), sent);
  assert.deepEqual(sent.wallet, state.wallet);
  assert.match(syncPocketContext([], null, sent.contacts, "我")[0].content, /位置：学校南门.*文华路 18 号/);
  assert.throws(() => appendPocketAttachment(state, id, { kind: "location", name: "  ", address: "路边" }), /消息内容/);
  const noAddress = appendPocketAttachment(state, id, { kind: "location", name: "家", address: "" });
  assert.deepEqual(noAddress.contacts[0].messages[0].attachment, { kind: "location", name: "家", address: "" });
});

test("characters can send locations alongside other media in direct and group chats", () => {
  const texts = ["在这里等你", "[位置:星光咖啡店:文华路 20 号一楼]", "[语音:3:到门口给我打电话]", "[图片:咖啡店门口]"];
  const replies = pocketReplyMessages(texts, "2026-10-08T09:00:00Z", "request");
  assert.equal(replies.length, 4); assert.equal(replies[0].content, texts[0]);
  assert.deepEqual(replies[1].attachment, { kind: "location", name: "星光咖啡店", address: "文华路 20 号一楼" });
  assert.equal(replies[2].attachment.kind, "voice"); assert.equal(replies[3].attachment.kind, "image");
  assert.equal(replies[1].replyContextMessageId, "request");
  const state = fixture(); const group = makePocketGroup("约见群", state.contacts, "我");
  group.messages = pocketReplyMessages(["【位置：学校南门】"], "2026-10-08T09:00:00Z", "request", group.members[0]);
  state.groups.push(group);
  assert.equal(group.messages[0].speaker.id, group.members[0].id);
  assert.deepEqual(group.messages[0].attachment, { kind: "location", name: "学校南门", address: "" });
  assert.deepEqual(normalizePocketState(JSON.parse(JSON.stringify(state))).groups[0].messages, group.messages);
  assert.match(pocketMediaPrompt(state.contacts[0]), /\[位置:地点名称:详细地址\]/);
  for (const token of ["[位置:]", "[位置:  :无效]", "[位置:咖啡店]还有文字"]) {
    const message = pocketReplyMessages([token], "", "")[0];
    assert.equal(message.attachment, undefined); assert.equal(message.content, token);
  }
});

test("voice replies parse flexible formats, estimate omitted duration, preserve optional metadata and add Breeze hints", () => {
  const withUnit = pocketReplyMessages(["[语音:5秒:刚到楼下啦]"], "2026-10-08T09:00:00Z", "r1")[0];
  assert.deepEqual(withUnit.attachment, { kind: "voice", seconds: 5, text: "刚到楼下啦" });
  const withShortUnit = pocketReplyMessages(["【语音： 4s ：快下来吧】"], "2026-10-08T09:00:00Z", "r1")[0];
  assert.deepEqual(withShortUnit.attachment, { kind: "voice", seconds: 4, text: "快下来吧" });
  const omittedSec = pocketReplyMessages(["[语音:这么晚了还没睡呀，是不是在想我呢]"], "2026-10-08T09:00:00Z", "r1")[0];
  assert.equal(omittedSec.attachment.kind, "voice");
  assert.ok(omittedSec.attachment.seconds >= 3 && omittedSec.attachment.seconds <= 60);
  assert.equal(omittedSec.attachment.text, "这么晚了还没睡呀，是不是在想我呢");

  const normalized = normalizePocketAttachment({
    kind: "voice",
    text: "测试",
    seconds: 3,
    waveform: [18, 45, 88, 60, 32, 20, 74, 55],
    hasAudio: true,
    unplayed: true,
  });
  assert.deepEqual(normalized, {
    kind: "voice",
    text: "测试",
    seconds: 3,
    waveform: [18, 45, 88, 60, 32, 20, 74, 55],
    hasAudio: true,
    unplayed: true,
  });
  const plain = normalizePocketAttachment({ kind: "voice", text: "普通", seconds: 2, hasAudio: false, unplayed: false });
  assert.deepEqual(plain, { kind: "voice", text: "普通", seconds: 2 });

  const state = fixture();
  const basePrompt = pocketMediaPrompt(state.contacts[0]);
  const ttsPrompt = pocketMediaPrompt(state.contacts[0], undefined, undefined, { ttsReady: true });
  const breezePrompt = pocketMediaPrompt(state.contacts[0], undefined, undefined, { ttsReady: true, breezeVocalTags: true });
  assert.match(basePrompt, /不必等对方主动要语音/);
  assert.doesNotMatch(basePrompt, /语音播报已开启/);
  assert.doesNotMatch(basePrompt, /Breeze 语音条声音标签/);
  assert.match(ttsPrompt, /语音播报已开启/);
  assert.match(breezePrompt, /语音播报已开启/);
  assert.match(breezePrompt, /Breeze 语音条声音标签/);
  assert.match(breezePrompt, /\[轻笑\]/);
});
