import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { startRengeServer } from "../server.mjs";
import { emptyPocketState, makePocketContact } from "../src/pocketPhoneState.ts";
import { POCKET_HORMONES } from "../src/pocketPhoneInner.ts";
import { POCKET_TTS_STORAGE_KEY } from "../src/pocketTts.ts";
const fixtureHormones = (round = 1) => Object.fromEntries(POCKET_HORMONES.map((item, index) => [item.key, 40 + index * 3 + (round % 10)]));
function makeSilentWav(durationMs = 80, sampleRate = 8000) {
  const samples = Math.floor((sampleRate * durationMs) / 1000);
  const dataSize = samples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

// Built client, isolated storage, local fixture model; captures visual screenshots in .runtime/.
const root = await mkdtemp(join(tmpdir(), "renge-wechat-call-browser-"));
let server;
let browser;
let page;
const requests = [];
const errors = [];
let nextReply = { speech: "喂？听得到吗，我刚坐下来呢。", hangUp: false, delayMs: 900 };
const key = "renge_pocket_phone_v1:wechat-call-fixture";

try {
  await mkdir(".runtime", { recursive: true });
  server = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir: join(root, "data") });
  const now = new Date().toISOString();
  const provider = {
    id: "fixture",
    name: "本地测试",
    apiBaseUrl: "http://127.0.0.1:1/v1",
    apiKey: "fixture-key",
    apiType: "chat-completions",
    modelId: "fixture",
    models: ["fixture"],
    updatedAt: now,
  };
  const seed = {
    version: 1,
    chatMode: "ai",
    activeProviderId: provider.id,
    providers: [provider],
    userProfile: { nickname: "小月", bio: "喜欢夜里散步", avatarImage: "/touxiang/3.png" },
    chatSessions: [
      {
        id: "wechat-call-fixture",
        title: "语音通话测试",
        mode: "ai",
        workspaceKey: "default",
        workspaceName: "默认工作区",
        messages: [],
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
  assert.equal(
    (
      await fetch(`${server.url}/api/app-data`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data: seed }),
      })
    ).ok,
    true,
  );

  const contact = makePocketContact({
    name: "奶糖",
    avatar: "/touxiang/9.png",
    personality: "小月的好朋友，语气自然软糯，爱吐槽日常",
    greeting: "在干嘛呢？",
    sourceLabel: "自定义角色",
  });
  contact.innerState = {
    monologue: "刚泡好一杯热牛奶，有点想找小月聊聊。",
    hormones: fixtureHormones(0),
    updatedAt: now,
  };
  const state = { ...emptyPocketState(), contacts: [contact] };

  browser = await chromium.launch({ headless: true });
  page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.setDefaultTimeout(15000);
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(
    ({ key, state }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(state));
    },
    { key, state },
  );

  await page.route("**/api/chat/completions", async route => {
    const body = route.request().postDataJSON();
    requests.push(body);
    const current = { ...nextReply };
    if (current.delayMs > 0) await new Promise(resolve => setTimeout(resolve, current.delayMs));
    const payload = JSON.stringify({
      speech: current.speech,
      hangUp: current.hangUp,
      innerMonologue: `第 ${requests.length} 句电话内心想法`,
      hormones: fixtureHormones(requests.length),
    });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ choices: [{ message: { role: "assistant", content: payload } }] }),
    });
  });

  const phone = page.locator(".pocket-panel");
  const read = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);

  await page.goto(server.url);
  await page.getByRole("button", { name: "打开Agent Chat", exact: true }).click();
  const maximize = page.getByRole("button", { name: "最大化窗口", exact: true });
  if (await maximize.isVisible()) await maximize.click();
  await page.getByRole("button", { name: "展开右侧栏", exact: true }).click();
  await page.getByRole("button", { name: "手机", exact: true }).click();
  await phone.getByRole("button", { name: "打开微信", exact: true }).click();
  await phone.locator(".pocket-contact-row").filter({ hasText: "奶糖" }).click();

  // Verify call button sits directly to the left of the three-dots button.
  const callBtn = phone.locator(".pocket-wechat-header").getByRole("button", { name: "语音通话", exact: true });
  const moreBtn = phone.locator(".pocket-wechat-header").getByRole("button", { name: "编辑联系人", exact: true });
  await callBtn.waitFor();
  const callBox = await callBtn.boundingBox();
  const moreBox = await moreBtn.boundingBox();
  assert.ok(callBox && moreBox && callBox.x < moreBox.x, "语音通话按钮应位于右上角三个点左边");
  await phone.screenshot({ path: ".runtime/call-header.png", animations: "disabled" });

  // 1. Start call and capture dialing state.
  await callBtn.click();
  const overlay = phone.getByRole("dialog", { name: "与奶糖的语音通话", exact: true });
  await overlay.waitFor();
  await overlay.getByText("正在呼叫…", { exact: true }).waitFor();
  await phone.screenshot({ path: ".runtime/call-dialing.png", animations: "disabled" });

  // Wait for pickup response.
  await overlay.getByText("喂？听得到吗，我刚坐下来呢。", { exact: true }).waitFor();
  assert.match(requests[0].request.messages.at(-1).content, /刚接通/);
  assert.match(requests[0].request.messages.at(-1).content, /真实打电话说话方式/);

  // 2. Send a spoken message & receive character's reply.
  nextReply = { speech: "哎，真巧！我刚煮了热牛奶呢，你要不要也倒一杯？", hangUp: false, delayMs: 50 };
  await overlay.getByLabel("对TA说话", { exact: true }).fill("我刚下楼吹风，突然好想听听你声音。");
  await overlay.getByRole("button", { name: "发送语音内容", exact: true }).click();
  await overlay.getByText("哎，真巧！我刚煮了热牛奶呢，你要不要也倒一杯？", { exact: true }).waitFor();
  assert.match(requests[1].request.messages.at(-1).content, /通话进行中/);

  // 3. Test mute, speaker & TTS toggles.
  await overlay.getByRole("button", { name: "静音", exact: true }).click();
  assert.equal(await overlay.getByRole("button", { name: "取消静音", exact: true }).getAttribute("aria-pressed"), "true");
  await overlay.getByRole("button", { name: "免提", exact: true }).click();
  assert.equal(await overlay.getByRole("button", { name: "关闭免提", exact: true }).getAttribute("aria-pressed"), "true");
  await overlay.getByRole("button", { name: "开启语音朗读", exact: true }).click();
  assert.equal(await overlay.getByRole("button", { name: "关闭语音朗读", exact: true }).getAttribute("aria-pressed"), "true");

  await page.waitForTimeout(1100);
  await phone.screenshot({ path: ".runtime/call-connected.png", animations: "disabled" });

  // 4. Test silence continue.
  nextReply = { speech: "喂？还在听吗，怎么不说话啦。", hangUp: false, delayMs: 40 };
  await overlay.getByRole("button", { name: "让对方继续说", exact: true }).click();
  await overlay.getByText("喂？还在听吗，怎么不说话啦。", { exact: true }).waitFor();
  assert.match(requests[2].request.messages.at(-1).content, /对方沉默/);

  // 5. Test minimize to floating pill and restore.
  await overlay.getByRole("button", { name: "最小化语音通话", exact: true }).click();
  const pill = phone.getByRole("button", { name: "返回与奶糖的语音通话", exact: true });
  await pill.waitFor();
  await phone.screenshot({ path: ".runtime/call-pill.png", animations: "disabled" });
  await pill.click();
  await overlay.waitFor();

  // 6. Hang up & inspect call record bubble + transcript modal.
  await overlay.getByRole("button", { name: "挂断", exact: true }).click();
  await overlay.waitFor({ state: "detached" });
  const callBubble = phone.locator(".pocket-wx-call-bubble.is-clickable").last();
  await callBubble.waitFor();
  await phone.screenshot({ path: ".runtime/call-bubble.png", animations: "disabled" });

  await callBubble.click();
  const transcriptDialog = phone.getByRole("dialog", { name: "语音通话记录", exact: true });
  await transcriptDialog.waitFor();
  await transcriptDialog.getByText("我刚下楼吹风，突然好想听听你声音。", { exact: true }).waitFor();
  await phone.screenshot({ path: ".runtime/call-transcript.png", animations: "disabled" });
  await transcriptDialog.getByRole("button", { name: "关闭通话记录", exact: true }).click();

  const saved = await read();
  const lastMsg = saved.contacts[0].messages.at(-1);
  assert.equal(lastMsg.attachment.kind, "call");
  assert.equal(lastMsg.attachment.status, "completed");
  assert.equal(lastMsg.attachment.transcript.length, 4);
  assert.ok(saved.contacts[0].innerHistory.length >= 3);

  // 7. Cancel while dialing produces cancelled bubble.
  nextReply = { speech: "喂？", hangUp: false, delayMs: 2500 };
  await callBtn.click();
  await overlay.waitFor();
  await overlay.getByRole("button", { name: "挂断", exact: true }).click();
  await phone.locator(".pocket-wx-call-bubble.is-cancelled").waitFor();

  // 8. Peer hang-up ends the call cleanly and saves ended_by_peer status.
  nextReply = { speech: "我这边快递到了，先挂啦，晚点打给你。", hangUp: true, delayMs: 50 };
  await callBtn.click();
  await overlay.getByText("对方已挂断", { exact: true }).waitFor();
  await overlay.getByRole("button", { name: "返回聊天", exact: true }).click();
  const afterPeer = await read();
  assert.equal(afterPeer.contacts[0].messages.at(-1).attachment.status, "ended_by_peer");

  // 9. Configure & enable GPT-SoVITS via settings UI, verify text waits for TTS playback.
  const ttsCalls = [];
  const silentWav = makeSilentWav();
  let releaseTts = null;
  let gateTts = false;
  await page.route("**/api/pocket/tts", async route => {
    const body = route.request().postDataJSON();
    ttsCalls.push(body);
    if (body.action === "voices") {
      const isBreezeUrl = String(body.apiUrl || "").includes("9883");
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(isBreezeUrl
          ? {
            provider: "breeze",
            voices: [
              { id: "蓓蓓", name: "蓓蓓", provider: "breeze" },
              { id: "温柔女声", name: "温柔女声", provider: "breeze" },
            ],
          }
          : {
            provider: "indextts",
            voices: [
              { id: "冰糖", name: "冰糖", provider: "indextts" },
              { id: "沐小语", name: "沐小语", provider: "indextts" },
            ],
          }),
      });
      return;
    }
    if (body.action === "tts") {
      if (gateTts) {
        await new Promise(resolve => { releaseTts = resolve; });
        releaseTts = null;
      }
      await route.fulfill({ status: 200, contentType: "audio/wav", body: silentWav });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
  });
  await phone.getByRole("button", { name: "回到手机桌面", exact: true }).click();
  await phone.getByRole("button", { name: "打开手机设置", exact: true }).click();
  await phone.getByText("语音合成 (TTS)", { exact: true }).click();
  await phone.getByLabel("API 基地址", { exact: true }).fill("http://127.0.0.1:9880");
  await phone.getByRole("button", { name: "添加音色", exact: true }).click();
  await phone.getByLabel("音色名称", { exact: true }).fill("奶糖");
  await phone.getByLabel("GPT 模型路径 (.ckpt)", { exact: true }).fill("gpt/naitang.ckpt");
  await phone.getByLabel("SoVITS 模型路径 (.pth)", { exact: true }).fill("sovits/naitang.pth");
  await phone.getByLabel("参考音频路径", { exact: true }).fill("refs/naitang.wav");
  await phone.getByLabel("参考音频文本", { exact: true }).fill("你好呀。");
  await phone.getByRole("button", { name: "保存音色", exact: true }).click();
  await phone.getByRole("switch", { name: "开启语音合成" }).click();
  assert.equal(await page.evaluate(k => JSON.parse(localStorage.getItem(k)).settings.enabled, POCKET_TTS_STORAGE_KEY), true);
  await phone.getByRole("button", { name: "回到手机桌面", exact: true }).click();
  await phone.getByRole("button", { name: "打开微信", exact: true }).click();
  await phone.locator(".pocket-contact-row").filter({ hasText: "奶糖" }).click();

  const waitTts = async expected => {
    const deadline = Date.now() + 5000;
    while (ttsCalls.length < expected && Date.now() < deadline) {
      await page.waitForTimeout(40);
    }
    assert.ok(ttsCalls.length >= expected, `Expected >= ${expected} TTS requests, got ${ttsCalls.length}`);
  };

  gateTts = true;
  nextReply = { speech: "喂？刚看到你的消息呢。", hangUp: false, delayMs: 40 };
  await callBtn.click();
  await overlay.waitFor();
  assert.equal(await overlay.getByRole("button", { name: "关闭语音朗读", exact: true }).getAttribute("aria-pressed"), "true");
  await waitTts(3);
  // While first TTS segment is still pending, peer text must stay hidden.
  assert.equal(await overlay.getByText("喂？刚看到你的消息呢。", { exact: true }).count(), 0);
  gateTts = false;
  releaseTts?.();
  await overlay.getByText("喂？刚看到你的消息呢。", { exact: true }).waitFor();
  await waitTts(4);
  assert.deepEqual(ttsCalls.map(c => c.action), ["set_gpt_weights", "set_sovits_weights", "tts", "tts"]);
  assert.equal(ttsCalls[0].weightsPath, "gpt/naitang.ckpt");
  assert.equal(ttsCalls[1].weightsPath, "sovits/naitang.pth");
  assert.equal(ttsCalls[2].payload.text, "喂？");
  assert.equal(ttsCalls[3].payload.text, "刚看到你的消息呢。");
  assert.equal(ttsCalls[2].payload.ref_audio_path, "refs/naitang.wav");
  assert.equal(ttsCalls[2].payload.prompt_text, "你好呀。");
  assert.equal(ttsCalls[2].payload.media_type, "wav");
  assert.equal(ttsCalls[2].payload.streaming_mode, false);

  // Second turn reuses cached weights and calls only tts.
  nextReply = { speech: "嗯，我一直在听呢。", hangUp: false, delayMs: 40 };
  await overlay.getByLabel("对TA说话", { exact: true }).fill("在忙吗？");
  await overlay.getByRole("button", { name: "发送语音内容", exact: true }).click();
  await overlay.getByText("嗯，我一直在听呢。", { exact: true }).waitFor();
  await waitTts(5);
  assert.deepEqual(ttsCalls.map(c => c.action), ["set_gpt_weights", "set_sovits_weights", "tts", "tts", "tts"]);
  assert.equal(ttsCalls[4].payload.text, "嗯，我一直在听呢。");
  await overlay.getByRole("button", { name: "挂断", exact: true }).click();

  // 10. Switch to IndexTTS preset library and verify text stays hidden until playback starts.
  ttsCalls.length = 0;
  await phone.getByRole("button", { name: "回到手机桌面", exact: true }).click();
  await phone.getByRole("button", { name: "打开手机设置", exact: true }).click();
  await phone.getByText("语音合成 (TTS)", { exact: true }).click();
  await phone.getByLabel("语音引擎", { exact: true }).selectOption("indextts");
  await phone.getByLabel("API 基地址", { exact: true }).fill("http://127.0.0.1:9881");
  await phone.getByLabel("API 基地址", { exact: true }).blur();
  await phone.getByText("已加载 2 个预设音色。", { exact: true }).waitFor();
  await phone.getByRole("button", { name: "回到手机桌面", exact: true }).click();
  await phone.getByRole("button", { name: "打开微信", exact: true }).click();
  await phone.locator(".pocket-contact-row").filter({ hasText: "奶糖" }).click();

  gateTts = true;
  nextReply = { speech: "你好呀，我是冰糖！", hangUp: false, delayMs: 40 };
  await callBtn.click();
  await overlay.waitFor();
  await waitTts(2);
  assert.equal(await overlay.getByText("你好呀，我是冰糖！", { exact: true }).count(), 0);
  releaseTts?.();
  await overlay.getByText("你好呀，我是冰糖！", { exact: true }).waitFor();
  assert.deepEqual(ttsCalls.map(c => c.action), ["voices", "tts"]);
  assert.deepEqual(ttsCalls[1].payload, { text: "你好呀，我是冰糖！", preset_name: "冰糖" });
  await overlay.getByRole("button", { name: "挂断", exact: true }).click();

  // 11. Switch to Breeze TTS, verify vocal tag prompt injection and tag-safe paused synthesis.
  ttsCalls.length = 0;
  await phone.getByRole("button", { name: "回到手机桌面", exact: true }).click();
  await phone.getByRole("button", { name: "打开手机设置", exact: true }).click();
  await phone.getByText("语音合成 (TTS)", { exact: true }).click();
  await phone.getByLabel("语音引擎", { exact: true }).selectOption("breeze");
  await phone.getByLabel("API 基地址", { exact: true }).fill("http://127.0.0.1:9883");
  await phone.getByLabel("API 基地址", { exact: true }).blur();
  await phone.getByText("已加载 2 个预设音色。", { exact: true }).waitFor();
  await phone.getByRole("button", { name: "回到手机桌面", exact: true }).click();
  await phone.getByRole("button", { name: "打开微信", exact: true }).click();
  await phone.locator(".pocket-contact-row").filter({ hasText: "奶糖" }).click();

  gateTts = true;
  nextReply = { speech: "已经很晚了。[打哈欠] 我先睡了。", hangUp: false, delayMs: 40 };
  await callBtn.click();
  await overlay.waitFor();
  await waitTts(2);
  assert.match(requests.at(-1).request.messages.at(-1).content, /Breeze TTS 声音标签/);
  assert.match(requests.at(-1).request.messages.at(-1).content, /\[打哈欠\]/);
  assert.equal(await overlay.getByText("已经很晚了。[打哈欠] 我先睡了。", { exact: true }).count(), 0);
  gateTts = false;
  releaseTts?.();
  await overlay.getByText("已经很晚了。[打哈欠] 我先睡了。", { exact: true }).waitFor();
  await waitTts(3);
  assert.deepEqual(ttsCalls.map(c => c.action), ["voices", "tts", "tts"]);
  assert.deepEqual(ttsCalls[1].payload, { text: "已经很晚了。", preset_name: "蓓蓓" });
  assert.deepEqual(ttsCalls[2].payload, { text: "[打哈欠] 我先睡了。", preset_name: "蓓蓓" });
  await overlay.getByRole("button", { name: "挂断", exact: true }).click();

  assert.deepEqual(errors, []);
  console.log("pocketWechatCallBrowser.test.mjs passed!");
} finally {
  await browser?.close();
  if (server) await new Promise(resolve => server.server.close(resolve));
  await rm(root, { recursive: true, force: true });
}
