import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { startRengeServer } from "../server.mjs";
import { emptyPocketState, makePocketContact } from "../src/pocketPhoneState.ts";
import { POCKET_TTS_STORAGE_KEY } from "../src/pocketTts.ts";
import { fixtureWechatTurn } from "./pocketPhoneInnerFixture.mjs";

function makeToneWav(durationMs = 2600, sampleRate = 8000) {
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
  for (let i = 0; i < samples; i += 1) {
    const t = i / sampleRate;
    const mod = 0.25 + 0.75 * Math.abs(Math.sin(t * Math.PI * 3.1)) * Math.sin((Math.PI * i) / samples);
    const sample = Math.round(Math.sin(2 * Math.PI * 330 * t) * 14000 * mod);
    buf.writeInt16LE(sample, 44 + i * 2);
  }
  return buf;
}

const root = await mkdtemp(join(tmpdir(), "renge-wechat-voice-browser-"));
let server;
let browser;
let page;
const errors = [];
const ttsRequests = [];
const chatRequests = [];
let gateTts = true;
let failTts = false;
let releaseTts = null;
let replyTexts = ["[语音:4:这么晚了还没睡呀，[轻笑] 是不是在想我？]"];
const key = "renge_pocket_phone_v1:wechat-voice-fixture";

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
    userProfile: { nickname: "小月", bio: "喜欢喝热牛奶", avatarImage: "/touxiang/3.png" },
    chatSessions: [
      {
        id: "wechat-voice-fixture",
        title: "语音条测试",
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
    personality: "小月的好朋友，语气自然软糯，喜欢发语音条",
    greeting: "",
    sourceLabel: "自定义角色",
  });
  const state = { ...emptyPocketState(), contacts: [contact] };
  const ttsState = {
    version: 1,
    settings: {
      enabled: true,
      provider: "breeze",
      apiUrl: "",
      voices: [],
      activeVoiceId: "",
      indexTtsApiUrl: "",
      indexTtsVoices: [],
      indexTtsActiveVoiceId: "",
      breezeApiUrl: "http://127.0.0.1:9883",
      breezeVoices: [{ id: "蓓蓓", name: "蓓蓓", presetName: "蓓蓓" }],
      breezeActiveVoiceId: "蓓蓓",
      speedFactor: 1,
      topK: 5,
      topP: 1,
      temperature: 1,
    },
  };

  const wavBytes = makeToneWav(2600, 8000);
  browser = await chromium.launch({
    headless: true,
    args: ["--autoplay-policy=no-user-gesture-required"],
  });
  page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.setDefaultTimeout(15000);
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(
    ({ key, state, ttsKey, ttsState }) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(state));
      if (!localStorage.getItem(ttsKey)) localStorage.setItem(ttsKey, JSON.stringify(ttsState));
    },
    { key, state, ttsKey: POCKET_TTS_STORAGE_KEY, ttsState },
  );

  await page.route("**/api/chat/completions", async route => {
    chatRequests.push(route.request().postDataJSON());
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        choices: [{ message: { role: "assistant", content: fixtureWechatTurn(JSON.stringify({ texts: replyTexts }), chatRequests.length) } }],
      }),
    });
  });

  await page.route("**/api/pocket/tts", async route => {
    const body = route.request().postDataJSON();
    ttsRequests.push(body);
    if (gateTts) {
      await new Promise(resolve => { releaseTts = resolve; });
    }
    if (failTts) {
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "TTS 离线" }) });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "audio/wav",
      body: wavBytes,
    });
  });

  const phone = page.locator(".pocket-panel");
  const read = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);

  async function openChat() {
    await page.getByRole("button", { name: "打开Agent Chat", exact: true }).click();
    const maximize = page.getByRole("button", { name: "最大化窗口", exact: true });
    if (await maximize.isVisible()) await maximize.click();
    await page.getByRole("button", { name: "展开右侧栏", exact: true }).click();
    await page.getByRole("button", { name: "手机", exact: true }).click();
    await phone.getByRole("button", { name: "打开微信", exact: true }).click();
    await phone.locator(".pocket-contact-row").filter({ hasText: "奶糖" }).click();
  }

  await page.goto(server.url);
  await openChat();

  // 1. Send user text message, then request AI voice bar reply while TTS is gated.
  await phone.locator(".pocket-composer textarea").fill("睡了吗？想听你说话");
  await phone.getByRole("button", { name: "发送消息", exact: true }).click();
  await phone.getByRole("button", { name: "发送消息", exact: true }).click();

  // Verify recording-wave indicator appears and voice bar is hidden while TTS synthesizes.
  await phone.locator(".pocket-typing.is-voice").waitFor();
  await phone.locator(".pocket-wechat-header small").filter({ hasText: "正在讲话…" }).waitFor();
  assert.equal(await phone.locator(".pocket-wx-voice").count(), 0, "voice bar must wait for TTS synthesis");
  assert.match(chatRequests[0].request.messages[0].content, /Breeze 语音条声音标签/);
  await phone.screenshot({ path: ".runtime/wechat-voice-recording.png", animations: "disabled" });

  // Release TTS -> voice bar appears with real WAV duration (3″) and auto-plays.
  gateTts = false;
  releaseTts?.();
  const voiceBubble = phone.locator(".pocket-message.assistant .pocket-wx-voice").first();
  await voiceBubble.waitFor();
  await page.waitForFunction(
    () => document.querySelector(".pocket-message.assistant .pocket-wx-voice")?.getAttribute("data-voice-status") === "playing",
  );
  await voiceBubble.locator(".pocket-wx-voice-duration").filter({ hasText: "3″" }).waitFor();
  assert.equal(await phone.locator(".pocket-typing").count(), 0, "no phantom typing bubble while voice bar is playing");
  await page.waitForTimeout(350);
  await phone.screenshot({ path: ".runtime/wechat-voice-playing.png", animations: "disabled" });

  // 2. Wait for playback to finish -> idle, then click to replay from memory cache (zero extra TTS calls).
  await page.waitForFunction(
    () => document.querySelector(".pocket-message.assistant .pocket-wx-voice")?.getAttribute("data-voice-status") === "idle",
    undefined,
    { timeout: 6000 },
  );
  const ttsCountAfterFirst = ttsRequests.length;
  assert.equal(ttsCountAfterFirst, 1);

  await voiceBubble.locator(".pocket-wx-voice-bar").click();
  await page.waitForFunction(
    () => document.querySelector(".pocket-message.assistant .pocket-wx-voice")?.getAttribute("data-voice-status") === "playing",
  );
  assert.equal(ttsRequests.length, ttsCountAfterFirst, "replay must hit memory cache");

  // 3. Click while playing -> stops immediately.
  await voiceBubble.locator(".pocket-wx-voice-bar").click();
  await page.waitForFunction(
    () => document.querySelector(".pocket-message.assistant .pocket-wx-voice")?.getAttribute("data-voice-status") === "idle",
  );

  // 4. Toggle transcript independently.
  await voiceBubble.getByRole("button", { name: "展开语音文字", exact: true }).click();
  await voiceBubble.locator("p").filter({ hasText: "这么晚了还没睡呀" }).waitFor();

  // Add an outgoing user voice bar for visual comparison.
  await phone.getByRole("button", { name: "更多聊天功能", exact: true }).click();
  await phone.locator(".pocket-wx-attach-panel").getByRole("button", { name: "语音", exact: true }).click();
  const dialog = phone.getByRole("dialog");
  await dialog.getByLabel("语音内容", { exact: true }).fill("嗯嗯，刚洗完澡躺下了");
  await dialog.getByRole("button", { name: "发送", exact: true }).click();
  await phone.locator(".pocket-message.user .pocket-wx-voice").waitFor();

  await phone.screenshot({ path: ".runtime/wechat-voice-rose.png", animations: "disabled" });

  // 5. Reload page -> replay from IndexedDB cache without calling TTS again.
  await page.reload();
  await openChat();
  const reloadedVoice = phone.locator(".pocket-message.assistant .pocket-wx-voice").first();
  await reloadedVoice.waitFor();
  const ttsBeforeReloadReplay = ttsRequests.length;
  await reloadedVoice.locator(".pocket-wx-voice-bar").click();
  await page.waitForFunction(
    () => document.querySelector(".pocket-message.assistant .pocket-wx-voice")?.getAttribute("data-voice-status") === "playing",
  );
  assert.equal(ttsRequests.length, ttsBeforeReloadReplay, "reloaded replay must hit IndexedDB cache");
  await reloadedVoice.locator(".pocket-wx-voice-bar").click();

  // 6. Test theme screenshots (mint & lavender) via settings UI and narrow sidebar layout.
  async function switchTheme(label) {
    await phone.getByRole("button", { name: "回到手机桌面", exact: true }).click();
    await phone.getByRole("button", { name: "打开手机设置", exact: true }).click();
    await phone.getByText("手机主题", { exact: true }).click();
    await phone.getByRole("button", { name: label, exact: true }).click();
    await phone.getByRole("button", { name: "回到手机桌面", exact: true }).click();
    await phone.getByRole("button", { name: "打开微信", exact: true }).click();
    await phone.locator(".pocket-contact-row").filter({ hasText: "奶糖" }).click();
  }
  await switchTheme("薄荷布丁");
  await phone.screenshot({ path: ".runtime/wechat-voice-mint.png", animations: "disabled" });

  await switchTheme("芋泥云朵");
  await phone.screenshot({ path: ".runtime/wechat-voice-lavender.png", animations: "disabled" });

  const handle = page.locator(".right-sidebar-resize-handle");
  const bounds = await handle.boundingBox();
  if (bounds) {
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await page.mouse.down();
    await page.mouse.move(bounds.x + 150, bounds.y + bounds.height / 2, { steps: 10 });
    await page.mouse.up();
  }
  assert.equal(
    await phone.locator(".pocket-conversation").evaluate(node => node.scrollWidth <= node.clientWidth + 1),
    true,
    "voice bars must not overflow horizontally in narrow sidebar",
  );
  await phone.screenshot({ path: ".runtime/wechat-voice-narrow.png", animations: "disabled" });

  // 7. Verify graceful degradation when TTS fails, then on-demand synthesis on click when recovered.
  failTts = true;
  replyTexts = ["[语音:3:网络抖了一下，再点我一次试试]"];
  await phone.getByRole("button", { name: "发送消息", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelectorAll(".pocket-message.assistant .pocket-wx-voice").length === 2,
  );
  const fallbackVoice = phone.locator(".pocket-message.assistant .pocket-wx-voice").nth(1);
  assert.equal((await read()).contacts[0].messages.at(-1).attachment.hasAudio, undefined);

  failTts = false;
  const beforeOnDemand = ttsRequests.length;
  await fallbackVoice.locator(".pocket-wx-voice-bar").click();
  await page.waitForFunction(
    () => {
      const nodes = document.querySelectorAll(".pocket-message.assistant .pocket-wx-voice");
      return nodes[1]?.getAttribute("data-voice-status") === "playing";
    },
  );
  assert.equal(ttsRequests.length, beforeOnDemand + 1, "uncached fallback voice should synthesize on demand");
  await fallbackVoice.locator(".pocket-wx-voice-bar").click();

  assert.deepEqual(errors, []);
  console.log("PASS: voice bar waits for TTS synthesis, shows recording wave, displays exact WAV duration/waveform, auto-plays, replays from memory & IndexedDB cache, stops cleanly, toggles transcript, handles themes & narrow sidebar, degrades gracefully on TTS failure and synthesizes on demand");
} catch (error) {
  if (page && !page.isClosed()) await page.screenshot({ path: ".runtime/wechat-voice-failure.png" });
  throw error;
} finally {
  await browser?.close();
  server?.server.closeAllConnections();
  if (server) await new Promise(resolve => server.server.close(resolve));
  assert.ok(root.startsWith(join(tmpdir(), "renge-wechat-voice-browser-")));
  await rm(root, { recursive: true, force: true });
}
