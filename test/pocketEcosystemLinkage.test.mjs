import assert from "node:assert/strict";
import test from "node:test";
import { emptyPocketState, getPocketConversations, makePocketContact, normalizePocketState } from "../src/pocketPhoneState.ts";
import { characterPhoneView, commitCharacterPhoneView } from "../src/pocketCharacterPhone.ts";
import { appendPocketAttachment, normalizePocketAttachment, pocketAttachmentContent, pocketMessagePreview } from "../src/pocketWechatMedia.ts";
import { applyPocketBrowserChanges, applyPocketBrowserGeneration, makePocketBrowserEntry, pocketBrowserContextId, pocketBrowserConversation } from "../src/pocketBrowserState.ts";
import { buildSharedPocketConversation, filterPocketConversationHistory, syncPocketContext } from "../src/pocketPhoneContext.ts";
import { applyPocketContextChanges } from "../src/pocketPhoneSync.ts";
import { isPocketQuietHours } from "../src/pocketWechatDelivery.ts";

const user = { nickname: "小月", bio: "爱画画", avatarImage: "" };

test("Xiaohongshu note forwarding creates a normalized red_note attachment with readable LLM context and preview", () => {
  const alice = makePocketContact({ name: "奶糖", avatar: "/touxiang/1.png", personality: "开朗", greeting: "", sourceLabel: "自定义" });
  const base = { ...emptyPocketState(), contacts: [alice] };
  const next = appendPocketAttachment(base, alice.id, {
    kind: "red_note",
    noteId: "note-123",
    title: "周末探店｜藏在巷子里的焦糖布丁",
    author: "橘子汽水",
    excerpt: "下午三点去刚好不用排队，布丁超滑嫩",
    coverUrl: "https://example.com/pudding.jpg",
  });
  const msg = next.contacts[0].messages.at(-1);
  assert.ok(msg);
  assert.equal(msg.attachment?.kind, "red_note");
  assert.equal(msg.attachment?.noteId, "note-123");
  assert.equal(pocketMessagePreview(msg), "[小红书] 周末探店｜藏在巷子里的焦糖布丁");
  assert.match(msg.content, /小红书分享：《周末探店｜藏在巷子里的焦糖布丁》/);

  const reloaded = normalizePocketState(JSON.parse(JSON.stringify(next)));
  assert.deepEqual(reloaded.contacts[0].messages.at(-1)?.attachment, msg.attachment);
  assert.equal(normalizePocketAttachment({ kind: "red_note", title: "   " }), undefined);
  assert.equal(
    pocketAttachmentContent({ kind: "red_note", noteId: "n1", title: "测试", author: "作者", excerpt: "" }, "id"),
    "[小红书分享：《测试》 · 作者：作者]",
  );
});

test("character phone browser history persists, deduplicates, reverse-syncs, and stays epistemically isolated", () => {
  const alice = makePocketContact({ name: "爱丽丝", avatar: "/touxiang/1.png", personality: "细腻", greeting: "", sourceLabel: "自定义" });
  const bob = makePocketContact({ name: "鲍勃", avatar: "/touxiang/2.png", personality: "直爽", greeting: "", sourceLabel: "自定义" });
  const root = { ...emptyPocketState(), contacts: [alice, bob] };

  const view = characterPhoneView(root, alice.id, user);
  const manual = makePocketBrowserEntry("怎么挑生日礼物", "知乎高赞回答", "2026-05-01T10:00:00.000Z");
  const generated = applyPocketBrowserGeneration(
    [manual],
    JSON.stringify({
      searches: [
        { query: "怎么挑生日礼物", note: "重复词条应去重" },
        { query: "失眠怎么办", note: "深夜睡不着" },
      ],
    }),
    "2026-05-01T10:05:00.000Z",
  );
  assert.equal(generated.length, 2);
  assert.equal(generated[1].query, "失眠怎么办");

  const committed = commitCharacterPhoneView(root, alice.id, { ...view, browserHistory: generated });
  const reloaded = normalizePocketState(JSON.parse(JSON.stringify(committed)));
  assert.equal(reloaded.characterPhones?.[alice.id]?.browserHistory?.length, 2);

  // Context sync and epistemic isolation: Alice sees her own browser history, Bob must not.
  const synced = syncPocketContext([], null, getPocketConversations(reloaded), user.nickname);
  const browserRecords = synced.filter(item => item.source === "browser");
  assert.equal(browserRecords.length, 2);

  const bobHistory = filterPocketConversationHistory(synced, bob, { state: reloaded });
  assert.equal(bobHistory.some(item => item.source === "browser"), false);

  const aliceHistory = filterPocketConversationHistory(synced, alice, { state: reloaded });
  assert.equal(aliceHistory.filter(item => item.source === "browser").length, 2);

  // Prompt builder handles browser virtual conversation cleanly.
  const browserTask = pocketBrowserConversation(alice, generated);
  const promptMessages = buildSharedPocketConversation(browserTask, user, [], [], [], "reply");
  assert.match(promptMessages[0].content, /私密浏览器搜索记录/);

  // Reverse sync from main timeline edits/deletes browser history.
  const edited = applyPocketContextChanges(reloaded, [
    { contactId: pocketBrowserContextId(alice.id), messageId: generated[1].id, content: "半夜睡不着听什么白噪音\n助眠歌单" },
    { contactId: pocketBrowserContextId(alice.id), messageId: generated[0].id, content: null },
  ]);
  assert.equal(edited.characterPhones?.[alice.id]?.browserHistory?.length, 1);
  assert.equal(edited.characterPhones?.[alice.id]?.browserHistory?.[0].query, "半夜睡不着听什么白噪音");
  assert.equal(edited.characterPhones?.[alice.id]?.browserHistory?.[0].note, "助眠歌单");

  assert.equal(applyPocketBrowserChanges(generated, []).length, 2);
});

test("proactive settings normalize safely and quiet hours check handles overnight spans", () => {
  const normalized = normalizePocketState({
    ...emptyPocketState(),
    settings: {
      theme: "rose",
      nickname: "小月",
      providerId: "",
      modelId: "",
      largeText: false,
      proactiveAuto: true,
      proactiveIntervalMin: 30,
      proactiveQuietStart: "23:00",
      proactiveQuietEnd: "07:30",
    },
  });
  assert.equal(normalized.settings.proactiveAuto, true);
  assert.equal(normalized.settings.proactiveIntervalMin, 30);
  assert.equal(normalized.settings.proactiveQuietStart, "23:00");
  assert.equal(normalized.settings.proactiveQuietEnd, "07:30");

  // Local time helper using explicit Date construction so timezone does not affect test.
  const at = (h, m) => new Date(2026, 4, 1, h, m, 0).toISOString();
  assert.equal(isPocketQuietHours(at(23, 30), "23:00", "07:30"), true);
  assert.equal(isPocketQuietHours(at(3, 15), "23:00", "07:30"), true);
  assert.equal(isPocketQuietHours(at(12, 0), "23:00", "07:30"), false);
  assert.equal(isPocketQuietHours(at(23, 30), undefined, undefined), false);
});
