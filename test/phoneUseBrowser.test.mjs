import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { startRengeServer } from "../server.mjs";

// Exercise the Android-compatible streaming loop with a model fixture and a WebMessagePort.
const root = await mkdtemp(join(tmpdir(), "renge-phone-"));
const image = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const requests = [];
let server, browser;
try {
  const now = new Date().toISOString();
  await writeFile(join(root, "app-data.json"), JSON.stringify({
    version: 1, chatMode: "ai", activeProviderId: "fixture",
    providers: [{ id: "fixture", name: "Fixture", apiBaseUrl: "http://127.0.0.1/v1", apiKey: "fixture",
      apiType: "chat-completions", modelId: "vision", models: ["vision"], modelInputModes: { vision: ["text", "image"] }, updatedAt: now }],
    llmContextSettings: { ai: { skills: false, workspaceTools: false, browserTools: false, terminalTools: false, phoneUseTools: true, mcpTools: false } },
    chatSessions: [{ id: "mobile", title: "手机测试", mode: "ai", workspaceKey: "default", workspaceName: "默认工作区",
      messages: [{ id: "seed", role: "user", content: "手机测试", createdAt: now }], createdAt: now, updatedAt: now }],
  }));
  server = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir: root });
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(image => {
    window.RengeAndroidNative = {};
    window.phoneCalls = [];
    const add = window.addEventListener.bind(window);
    window.addEventListener = (name, listener, ...options) => {
      add(name, listener, ...options);
      if (name !== "message" || window.sentPort) return;
      window.sentPort = true;
      const channel = new MessageChannel();
      const send = message => channel.port1.postMessage(JSON.stringify(message));
      window.reportPermissions = (accessibility, notifications) => send({ type: "status", accessibility, notifications, screenshot: true });
      channel.port1.onmessage = event => {
        const call = JSON.parse(event.data);
        if (call.type === "status") return send({ type: "status", accessibility: true, notifications: true, screenshot: true });
        window.phoneCalls.push(call);
        if (call.type !== "execute") return;
        if (call.tool === "phone_key") return send({ type: "stopped", run: call.run, error: "用户已停止手机操控" });
        const result = call.tool === "phone_screenshot"
          ? { summary: "已截图", content: [{ type: "image", data: image, mimeType: "image/png" }] }
          : { summary: "已点击" };
        send({ id: call.id, result });
      };
      queueMicrotask(() => listener({ source: null, isTrusted: true, data: "renge-phone-use", ports: [channel.port2] }));
    };
  }, image);
  await page.route("**/api/pi/chat", route => {
    const request = route.request().postDataJSON().request;
    requests.push(request);
    const action = ["phone_screenshot", "phone_tap", null, "phone_key"][requests.length - 1];
    const delta = action ? { role: "assistant", tool_calls: [{
      index: 0, id: "call-" + requests.length, type: "function",
      function: { name: action, arguments: JSON.stringify(action === "phone_tap" ? { x: 10, y: 20 } : action === "phone_key" ? { key: "home" } : {}) },
    }] } : { role: "assistant", content: "手机测试完成" };
    const chunk = (delta, finish_reason) => "data: " + JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] }) + "\n\n";
    return route.fulfill({ contentType: "text/event-stream", body:
      chunk(delta, null) + chunk({}, action ? "tool_calls" : "stop") + "data: [DONE]\n\n" });
  });
  await page.goto(server.url);
  await page.getByRole("button", { name: "打开Agent Chat", exact: true }).click();
  await page.locator(".chat-session-item").filter({ hasText: "手机测试" }).locator("button").first().click();
  async function send(text) {
    await page.getByPlaceholder("输入消息，可粘贴图片").fill(text);
    await page.getByRole("button", { name: "发送", exact: true }).click();
  }
  await send("截图并点击");
  await page.getByText("手机测试完成", { exact: true }).first().waitFor();
  const names = requests[0].tools.map(tool => tool.function.name);
  assert.ok(names.includes("phone_screenshot") && names.includes("phone_tap"));
  assert.ok(!names.some(name => name.startsWith("computer_")));
  assert.match(JSON.stringify(requests[0].messages), /phone_snapshot/);
  const toolResult = requests[1].messages.find(message => message.role === "tool");
  assert.ok(toolResult && !JSON.stringify(toolResult).includes(image));
  assert.ok(requests[1].messages.some(message => message.role === "user" && JSON.stringify(message.content).includes(image)));
  await page.waitForFunction(() => window.phoneCalls.some(call => call.type === "finish"));
  const calls = await page.evaluate(() => window.phoneCalls);
  assert.deepEqual(calls.map(call => call.tool ?? call.type), ["phone_screenshot", "phone_tap", "finish"]);
  assert.equal(new Set(calls.map(call => call.run)).size, 1);
  await send("停止操控测试");
  await page.getByText("用户已停止手机操控", { exact: true }).first().waitFor();
  const stopped = await page.evaluate(() => window.phoneCalls.at(-1));
  assert.equal(stopped.type, "finish");
  assert.notEqual(stopped.run, calls[0].run);
  assert.equal(requests.length, 4);
  await page.getByRole("region", { name: "Renge 对话工作区" }).getByRole("button", { name: "最小化窗口" }).click();
  await page.getByRole("button", { name: "打开系统设置", exact: true }).click();
  await page.locator(".settings-nav").getByRole("button", { name: "LLM", exact: true }).click();
  const checkbox = page.locator("#context-phoneUseTools");
  assert.equal(await checkbox.isChecked(), true);
  assert.equal(await page.locator("#context-computerUseTools").count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.reportPermissions(false, false));
  const setup = page.getByRole("button", { name: "开启通知", exact: true });
  await setup.click();
  await page.waitForFunction(() => window.phoneCalls.at(-1)?.type === "setup");
  await page.evaluate(() => window.reportPermissions(false, true));
  const access = page.getByRole("button", { name: "开启无障碍服务", exact: true });
  await access.waitFor();
  await access.scrollIntoViewIfNeeded();
  const row = page.locator(".llm-context-source-row").filter({ has: checkbox });
  assert.ok(await row.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth));
  await checkbox.uncheck();
  await access.waitFor({ state: "hidden" });
  assert.deepEqual(errors, []);
  console.log("Android chat passed: phone tools, image forwarding, round ownership and notification stop.");
} finally {
  await browser?.close();
  server?.server.closeAllConnections();
  if (server) await new Promise(resolve => server.server.close(resolve));
  await rm(root, { recursive: true, force: true });
}
