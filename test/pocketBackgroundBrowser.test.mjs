import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, _electron as electron } from "playwright";
import { startRengeServer } from "../server.mjs";
import { emptyPocketState, makePocketContact, pocketStorageKey } from "../src/pocketPhoneState.ts";
import { fixtureWechatTurn } from "./pocketPhoneInnerFixture.mjs";

async function setup(t, ids) {
  const root = await mkdtemp(join(tmpdir(), "renge-pocket-background-"));
  const dataDir = join(root, "data");
  const now = new Date().toISOString();
  const provider = { id: "fixture", name: "测试", apiBaseUrl: "http://127.0.0.1:1/v1", apiKey: "fixture",
    apiType: "chat-completions", modelId: "fixture", models: ["fixture"], updatedAt: now };
  const sessions = ["off", ...ids].map(id => {
    const phone = emptyPocketState();
    phone.settings.proactiveAuto = id !== "off";
    phone.settings.proactiveIntervalMin = 5;
    phone.wechatClock = { initialTime: new Date(2026, 4, 1, 14).toISOString(), initialRealTime: Date.now() };
    phone.contacts.push({
      ...makePocketContact({ name: "奶糖", personality: "热情黏人", greeting: "", sourceLabel: "朋友" }),
      // Ten minutes is enough for a timed nudge, but not for a story jump.
      id: `friend-${id}`, wechatCreatedAt: new Date(2026, 4, 1, 13, 50).toISOString(), emotionProfile: { proactiveLevel: 2 },
    });
    return { id, title: `来信会话${id}`, mode: "ai", workspaceKey: "default", workspaceName: "默认工作区",
      messages: [{ id: `seed-${id}`, role: "user", content: `仅属于会话${id}`, createdAt: now }],
      createdAt: now, updatedAt: now, pocketPhone: phone };
  });
  await mkdir(dataDir);
  await writeFile(join(dataDir, "app-data.json"), JSON.stringify({ version: 1, chatMode: "ai",
    activeProviderId: provider.id, providers: [provider], llmPushNotificationsEnabled: false, chatSessions: sessions }));
  const requests = [], errors = [];
  const intercept = async page => {
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/api/chat/completions", route => {
      requests.push(JSON.stringify(route.request().postDataJSON().request.messages));
      const content = fixtureWechatTurn("刚刚想到你了", requests.length);
      return route.fulfill({ json: { choices: [{ message: { content } }] } });
    });
  };
  t.after(async () => {
    assert.ok(root.startsWith(join(tmpdir(), "renge-pocket-background-")));
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    assert.deepEqual(errors, []);
  });
  return { root, dataDir, requests, intercept };
}

test("Electron sends an idle message while minimized and opens the corresponding chat without waking home", async t => {
  const { root, dataDir, requests, intercept } = await setup(t, ["A"]);
  const env = { ...process.env, RENGE_DATA_DIR: dataDir, RENGE_ELECTRON_SESSION_DATA_DIR: join(root, "session"),
    RENGE_ELECTRON_CACHE_DIR: join(root, "cache") };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ args: [resolve("electron/main.mjs"), `--user-data-dir=${join(root, "profile")}`], env });
  try {
    const home = await app.firstWindow();
    await intercept(home);
    await home.getByRole("button", { name: "开始对话", exact: true }).waitFor();
    await app.evaluate(({ Notification, BrowserWindow }) => {
      globalThis.toasts = [];
      Notification.isSupported = () => true;
      Notification.prototype.show = function () { globalThis.toasts.push(this); };
      BrowserWindow.getAllWindows()[0].minimize();
    });
    // Wait for the real 30-second interval without foregrounding or opening the phone.
    const deadline = Date.now() + 45_000;
    while (Date.now() < deadline && !await app.evaluate(() => globalThis.toasts.length)) await delay(200);
    assert.equal(requests.length, 1);
    assert.match(requests[0], /仅属于会话A/);
    assert.doesNotMatch(requests[0], /仅属于会话off/);
    assert.equal(await home.evaluate(key => JSON.parse(localStorage.getItem(key)).contacts[0].messages[0].unread,
      pocketStorageKey("A")), true);
    assert.deepEqual(await app.evaluate(({ BrowserWindow }) => [
      BrowserWindow.getAllWindows()[0].isMinimized(), ...globalThis.toasts.map(toast => [toast.title, toast.body]),
    ]), [true, ["奶糖 · 微信新消息", "刚刚想到你了"]]);
    await home.waitForFunction(async () => {
      const { data } = await (await fetch("/api/app-data")).json();
      const session = data.chatSessions.find(session => session.id === "A");
      return session.pocketPhone.contacts[0].messages[0]?.unread &&
        session.messages.some(message => message.content.includes("刚刚想到你了"));
    }, undefined, { polling: 250, timeout: 10_000 });
    const opening = app.waitForEvent("window");
    await app.evaluate(() => globalThis.toasts[0].emit("click"));
    const chat = await opening;
    await chat.locator(".chat-session-item.active").filter({ hasText: "来信会话A" }).waitFor();
    assert.equal(await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().find(win => !win.webContents.getURL().endsWith("/desktop-window.html")).isMinimized()), true);
  } finally {
    await app.close();
  }
});

test("Android bridge ticks reach enabled sessions, keep sender identities and honor cooldown on resume", async t => {
  const { dataDir, requests, intercept } = await setup(t, ["A", "B"]);
  const server = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await intercept(page);
    await page.addInitScript(() => {
      const timeout = window.setTimeout.bind(window);
      const interval = window.setInterval.bind(window);
      const timers = new Map();
      window.notices = [];
      window.permissions = 0;
      window.idleTimers = new Set();
      window.RengeAndroidNative = {
        requestNotificationPermission() { window.permissions++; },
        notifyPocketMessage(...args) { window.notices.push(args); },
        takePocketNotificationSession() {
          const pending = window.pendingSession;
          window.pendingSession = null;
          return pending;
        },
        scheduleBackgroundTimer(id, delay, repeating) {
          if (repeating && delay === 30_000) { window.idleTimers.add(id); return; }
          timers.set(id, (repeating ? interval : timeout)(() => window.__rengeDispatchBackgroundTimer(id), delay));
        },
        cancelBackgroundTimer(id) {
          window.idleTimers.delete(id);
          window.clearTimeout(timers.get(id));
          timers.delete(id);
        },
      };
    });
    await page.goto(server.url);
    await page.waitForFunction(() => window.permissions && window.idleTimers.size);
    assert.equal(await page.evaluate(() => window.permissions), 1);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { value: true, configurable: true });
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    const tick = () => page.evaluate(() => window.idleTimers.forEach(id => window.__rengeDispatchBackgroundTimer(id)));
    await tick();
    await page.waitForFunction(() => window.notices.length === 1);
    await tick();
    await page.waitForFunction(() => window.notices.length === 2);
    await page.evaluate(() => {
      delete document.hidden;
      delete document.visibilityState;
      document.dispatchEvent(new Event("visibilitychange"));
      window.pendingSession = "B";
      window.dispatchEvent(new Event("renge:pocket-notification"));
    });
    await page.locator(".chat-session-item.active").filter({ hasText: "来信会话B" }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.notices), [
      ["奶糖 · 微信新消息", "刚刚想到你了", "A", "friend-A"],
      ["奶糖 · 微信新消息", "刚刚想到你了", "B", "friend-B"],
    ]);
    assert.equal(requests.length, 2);
  } finally {
    await browser.close();
    server.server.closeAllConnections();
    await new Promise(resolve => server.server.close(resolve));
  }
});
