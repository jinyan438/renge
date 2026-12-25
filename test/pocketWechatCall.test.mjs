import assert from "node:assert/strict";
import test from "node:test";
import { emptyPocketState, makePocketContact, normalizePocketState } from "../src/pocketPhoneState.ts";
import { reversePocketMessage } from "../src/pocketCharacterPhone.ts";
import { syncPocketContext } from "../src/pocketPhoneContext.ts";
import {
  formatPocketCallDuration,
  normalizePocketAttachment,
  pocketAttachmentContent,
  pocketMessagePreview,
} from "../src/pocketWechatMedia.ts";
import {
  buildPocketVoiceCallMessages,
  buildPocketVoiceCallTaskPrompt,
  parsePocketVoiceCallTurn,
  requestPocketVoiceCallTurn,
} from "../src/pocketWechatCall.ts";
import { changePocketBubble } from "../src/pocketWechatActions.ts";
import { POCKET_HORMONES } from "../src/pocketPhoneInner.ts";
const fixtureHormones = (round = 1) => Object.fromEntries(POCKET_HORMONES.map((item, index) => [item.key, 40 + index * 3 + (round % 10)]));

const validCallJson = (overrides = {}) =>
  JSON.stringify({
    speech: "喂？刚忙完，怎么这时候给我打电话呀？",
    hangUp: false,
    innerMonologue: "接到他的电话有点小开心，嘴角没忍住扬起来了。",
    hormones: fixtureHormones(1),
    ...overrides,
  });

test("call duration formatting handles seconds, minutes, hours and invalid input", () => {
  assert.equal(formatPocketCallDuration(0), "00:00");
  assert.equal(formatPocketCallDuration(9), "00:09");
  assert.equal(formatPocketCallDuration(75), "01:15");
  assert.equal(formatPocketCallDuration(3661), "1:01:01");
  assert.equal(formatPocketCallDuration(-5), "00:00");
  assert.equal(formatPocketCallDuration(Number.NaN), "00:00");
});

test("call attachments normalize cleanly, persist, format context/preview, mirror roles and forbid recall", () => {
  const raw = {
    kind: "call",
    status: "completed",
    durationSeconds: 83.9,
    callerName: "小月",
    calleeName: "奶糖",
    transcript: [
      { role: "assistant", text: "喂？", createdAt: "2026-10-08T12:00:01Z" },
      { role: "user", text: "在干嘛呢？", createdAt: "2026-10-08T12:00:05Z" },
      { role: "assistant", text: "   ", createdAt: "2026-10-08T12:00:06Z" },
      { role: "invalid", text: "bad", createdAt: "" },
    ],
  };
  const attachment = normalizePocketAttachment(raw);
  assert.deepEqual(attachment, {
    kind: "call",
    status: "completed",
    durationSeconds: 83,
    callerName: "小月",
    calleeName: "奶糖",
    transcript: [
      { role: "assistant", text: "喂？", createdAt: "2026-10-08T12:00:01Z" },
      { role: "user", text: "在干嘛呢？", createdAt: "2026-10-08T12:00:05Z" },
    ],
  });

  const cancelled = normalizePocketAttachment({
    kind: "call",
    status: "cancelled",
    durationSeconds: 0,
    transcript: [],
  });
  assert.equal(pocketAttachmentContent(cancelled, "c1"), "[微信语音通话 · 已取消]");
  assert.equal(pocketMessagePreview({ id: "c1", role: "user", content: "", createdAt: "", attachment: cancelled }), "[语音通话] 已取消");

  const peerEnded = normalizePocketAttachment({
    kind: "call",
    status: "ended_by_peer",
    durationSeconds: 42,
    callerName: "小月",
    calleeName: "奶糖",
    transcript: [{ role: "assistant", text: "我先去开会啦，晚点打给你。", createdAt: "" }],
  });
  const peerText = pocketAttachmentContent(peerEnded, "c2");
  assert.match(peerText, /时长 00:42 · 对方已挂断/);
  assert.match(peerText, /奶糖：我先去开会啦，晚点打给你。/);
  assert.equal(pocketMessagePreview({ id: "c2", role: "user", content: "", createdAt: "", attachment: peerEnded }), "[语音通话] 00:42");

  const state = {
    ...emptyPocketState(),
    contacts: [makePocketContact({ name: "奶糖", avatar: "/touxiang/9.png", personality: "朋友", greeting: "", sourceLabel: "" })],
  };
  const msg = {
    id: "call-1",
    role: "user",
    content: pocketAttachmentContent(attachment, "call-1"),
    attachment,
    createdAt: "2026-10-08T12:01:23Z",
  };
  state.contacts[0].messages.push(msg);

  const restored = normalizePocketState(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(restored.contacts[0].messages[0].attachment, attachment);

  const synced = syncPocketContext([], null, state.contacts, "小月");
  assert.match(synced[0].content, /微信语音通话 · 时长 01:23/);
  assert.match(synced[0].content, /奶糖：喂？/);
  assert.match(synced[0].content, /小月：在干嘛呢？/);

  const mirrored = reversePocketMessage(msg);
  assert.equal(mirrored.role, "assistant");
  assert.equal(mirrored.attachment.transcript[0].role, "user");
  assert.equal(mirrored.attachment.transcript[1].role, "assistant");
  assert.equal(mirrored.attachment.callerName, "小月");
  assert.equal(mirrored.attachment.calleeName, "奶糖");

  // Call records cannot be recalled.
  const recallAttempt = changePocketBubble(state, state.contacts[0].id, { message: msg, index: 0 }, { kind: "recall" });
  assert.equal(recallAttempt, state);
});

test("buildPocketVoiceCallMessages formats live phone phases and custom prompt overrides", () => {
  const base = [{ role: "system", content: "role context" }];
  const nowIso = "2026-10-08T20:15:00.000Z";
  const pickup = buildPocketVoiceCallTaskPrompt({ userName: "小月", charName: "奶糖", mode: "pickup", durationSeconds: 0, nowIso });
  assert.match(pickup, /刚接通/);
  assert.match(pickup, /真实打电话说话方式/);
  assert.match(pickup, /严禁任何打字或小说痕迹/);

  const silence = buildPocketVoiceCallTaskPrompt({ userName: "小月", charName: "奶糖", mode: "silence", durationSeconds: 65, nowIso });
  assert.match(silence, /对方沉默/);
  assert.match(silence, /01:05/);

  const messages = buildPocketVoiceCallMessages(
    base,
    [
      { role: "assistant", text: "喂？", createdAt: "" },
      { role: "user", text: "你睡了吗？", createdAt: "" },
    ],
    {
      userName: "小月",
      charName: "奶糖",
      mode: "reply",
      durationSeconds: 18,
      nowIso,
      prompts: { "wechat.voiceCall": "自定义电话提示 {{user}} {{char}} {{phaseRule}}" },
    },
  );
  assert.equal(messages.length, 4);
  assert.match(messages[1].content, /^\[当前微信语音通话实况\]\n喂？$/);
  assert.equal(messages[2].content, "你睡了吗？");
  assert.match(messages[3].content, /自定义电话提示 小月 奶糖/);
  assert.match(messages[3].content, /00:18/);
  assert.doesNotMatch(messages[3].content, /Breeze TTS 声音标签/);

  const breezePrompt = buildPocketVoiceCallTaskPrompt({
    userName: "小月",
    charName: "奶糖",
    mode: "reply",
    durationSeconds: 18,
    nowIso,
    breezeVocalTags: true,
  });
  assert.match(breezePrompt, /Breeze TTS 声音标签/);
  assert.match(breezePrompt, /\[轻笑\]/);
  assert.match(breezePrompt, /\[叹气\]/);
  assert.match(breezePrompt, /\[打哈欠\]/);
  assert.match(breezePrompt, /\[停顿\]/);
});

test("parsePocketVoiceCallTurn handles speech, hangUp, texts fallback and emotion updates", () => {
  const parsed = parsePocketVoiceCallTurn(validCallJson({
    speech: "嗯……行吧，那你早点睡啊，明天见。",
    hangUp: true,
    relationDelta: { affection: 2 },
    trigger: "睡前打电话哄她",
  }));
  assert.equal(parsed.speech, "嗯……行吧，那你早点睡啊，明天见。");
  assert.equal(parsed.hangUp, true);
  assert.deepEqual(parsed.emotionUpdate?.relationDelta, { affection: 2 });
  assert.equal(parsed.emotionUpdate?.trigger, "睡前打电话哄她");

  const fallback = parsePocketVoiceCallTurn(validCallJson({ speech: undefined, texts: ["哎，", "等我一下啊。"] }));
  assert.equal(fallback.speech, "哎， 等我一下啊。");
  assert.equal(fallback.hangUp, false);

  assert.throws(() => parsePocketVoiceCallTurn("not json at all"));
  assert.throws(() => parsePocketVoiceCallTurn(validCallJson({ speech: "   " })));
  assert.throws(() => parsePocketVoiceCallTurn(validCallJson({ hormones: {} })));
});

test("requestPocketVoiceCallTurn repairs one malformed model reply before succeeding", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  let calls = 0;
  globalThis.fetch = async (_url, init) => {
    requests.push(JSON.parse(init.body).request.messages);
    calls += 1;
    const content = calls === 1 ? "喂？我刚听到啦" : validCallJson({ speech: "喂？我刚听到啦。" });
    return Response.json({ choices: [{ message: { content } }] });
  };
  try {
    const turn = await requestPocketVoiceCallTurn(
      { id: "fixture", name: "测试", apiBaseUrl: "http://fixture", apiKey: "k", apiType: "chat-completions", modelId: "fixture", models: ["fixture"] },
      "fixture",
      [{ role: "system", content: "ctx" }],
      new AbortController().signal,
    );
    assert.equal(calls, 2);
    assert.equal(turn.speech, "喂？我刚听到啦。");
    assert.match(requests[1].at(-1).content, /微信语音通话格式补全任务/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
