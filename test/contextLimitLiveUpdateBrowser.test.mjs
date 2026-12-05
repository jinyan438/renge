import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { startRengeServer } from "../server.mjs";

// Run after npm run build. All data and streamed model events are isolated.
const root = await mkdtemp(join(tmpdir(), "renge-context-limit-live-"));
const streams = [];
const requests = [];
const fixture = createServer(async (request, response) => {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  requests.push(JSON.parse(raw));
  response.writeHead(200, { "Content-Type": "text/event-stream", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-cache" });
  response.flushHeaders();
  streams.push(response);
});
let server, browser, page;
try {
  await mkdir(".runtime", { recursive: true });
  await new Promise(resolve => fixture.listen(0, "127.0.0.1", resolve));
  server = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir: join(root, "data") });
  const now = new Date().toISOString();
  const provider = { id: "fixture", name: "Fixture", apiBaseUrl: "http://127.0.0.1/v1", apiKey: "fixture-key", apiType: "chat-completions", modelId: "fixture-model", models: ["fixture-model"], updatedAt: now };
  const seeded = await fetch(`${server.url}/api/app-data`, {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data: {
      version: 1, chatMode: "ai", activeProviderId: provider.id, providers: [provider],
      contextCompressionSettings: { enabled: true, modelLimits: [
        { id: "limit", modelId: provider.modelId, maxContextTokens: 2_000_000 },
        { id: "other", modelId: "other-model", maxContextTokens: 128_000 },
      ] },
      chatSessions: [{ id: "fixture-chat", title: "上下文上限即时更新", mode: "ai", workspaceKey: "default", workspaceName: "默认工作区", messages: [{ id: "seed", role: "user", content: "上下文上限即时更新", createdAt: now }], createdAt: now, updatedAt: now }],
    } }),
  });
  assert.equal(seeded.status, 200);
  browser = await chromium.launch({ headless: true });
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/pi/chat", route => route.continue({ url: `http://127.0.0.1:${fixture.address().port}/chat` }));
  await page.route("**/api/pi/set-auto-compaction", route => route.fulfill({ json: { ok: true } }));
  await page.route("**/api/pi/session", route => route.fulfill({ json: { ok: true } }));
  let compactRequest;
  await page.route("**/api/pi/compact", route => {
    compactRequest = route.request().postDataJSON();
    return route.fulfill({ json: { ok: true, contextUsage: { tokens: 10_000, contextWindow: 2_000_000, percent: 0.5, breakdown: [{ label: "助手消息", tokens: 10_000 }] } } });
  });
  await page.goto(server.url);
  await page.getByRole("button", { name: "打开Agent Chat", exact: true }).click();
  await page.locator(".chat-session-item").filter({ hasText: "上下文上限即时更新" }).click();
  const input = page.getByRole("textbox", { name: "上下文上限（K Token）", exact: true }).first();
  const write = payload => streams.at(-1).write(`data: ${JSON.stringify(payload)}\n\n`);
  const usage = (tokens, contextWindow = 2_000_000) => write({ pi: { type: "context_usage", usage: { tokens, contextWindow, percent: tokens / contextWindow * 100, breakdown: [{ label: "助手消息", tokens }] } } });
  async function send(text) {
    const previous = streams.length;
    await page.getByPlaceholder("输入消息，可粘贴图片").fill(text);
    await page.getByRole("button", { name: "发送", exact: true }).click();
    const deadline = Date.now() + 15_000;
    while (streams.length === previous && Date.now() < deadline) await delay(10);
    assert.equal(streams.length, previous + 1);
  }
  async function expectMeter(tokens, limit) {
    const text = `${tokens.toLocaleString("zh-CN")} / ${limit.toLocaleString("zh-CN")} Token`;
    await page.waitForFunction(expected => document.querySelector(".context-token-panel > header > span")?.textContent === expected, text);
    assert.equal(await page.locator(".context-token-ring").textContent(), `${Math.round(tokens / limit * 100)}%`);
    assert.match(await page.locator(".context-token-trigger").getAttribute("title"), new RegExp(`上下文上限 ${limit.toLocaleString("zh-CN")} Token`));
    assert.equal(await page.locator(".context-token-breakdown dd").first().textContent(), `~${tokens.toLocaleString("zh-CN")}`);
  }
  async function openSettings() {
    await page.locator(".context-token-trigger").click();
    await page.getByRole("button", { name: "上下文设置", exact: true }).click();
  }
  async function finish() {
    write({ choices: [{ index: 0, delta: { content: "验证完成。" }, finish_reason: "stop" }] });
    streams.at(-1).end("data: [DONE]\n\n");
    await page.getByRole("button", { name: "停止输出", exact: true }).waitFor({ state: "hidden" });
  }

  await send("验证即时应用");
  assert.equal(requests[0].contextWindow, 2_000_000);
  usage(17_881);
  await expectMeter(17_881, 2_000_000);
  await openSettings();
  await input.fill("50000");
  await expectMeter(17_881, 50_000_000);
  await input.fill("50");
  await expectMeter(17_881, 50_000);
  await input.fill("invalid");
  await expectMeter(17_881, 50_000);
  await input.fill("50");
  usage(25_000);
  await expectMeter(25_000, 50_000);
  await page.getByRole("textbox", { name: "上下文上限（K Token）", exact: true }).nth(1).fill("1");
  await expectMeter(25_000, 50_000);
  await page.getByRole("checkbox", { name: "自动压缩上下文", exact: true }).uncheck();
  await input.fill("100");
  await expectMeter(25_000, 100_000);
  usage(30_000);
  await expectMeter(30_000, 100_000);
  assert.equal(requests.length, 1, "settings apply without sending another model request");
  await page.getByRole("button", { name: "关闭设置窗口", exact: true }).click();
  await finish();
  await expectMeter(30_000, 100_000);
  await page.locator(".context-token-trigger").click();
  await page.getByRole("button", { name: "立即压缩", exact: true }).click();
  await expectMeter(10_000, 100_000);
  assert.equal(compactRequest.contextWindow, 100_000, "manual compaction sends the edited model limit");
  await page.locator(".context-token-trigger").click();

  await send("验证后续请求");
  assert.equal(requests[1].contextWindow, 100_000, "the next request uses the edited Token limit even with auto compaction disabled");
  usage(40_000);
  await expectMeter(40_000, 100_000);
  await openSettings();
  await page.getByRole("button", { name: "删除 fixture-model 的上下文上限", exact: true }).click();
  await expectMeter(40_000, 2_000_000);
  usage(45_000, 1_000_000);
  await expectMeter(45_000, 1_000_000);
  await page.getByRole("button", { name: "关闭设置窗口", exact: true }).click();
  await finish();
  const lastAssistant = page.locator(".chat-message.assistant").last();
  await lastAssistant.locator(".chat-message-more").click();
  await page.locator(".chat-message-menu").getByRole("button", { name: "删除", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".context-token-panel")?.textContent?.includes("发送前估算"));
  assert.doesNotMatch(await page.locator(".context-token-panel > header > span").textContent(), /^45,000 /, "history changes invalidate native usage from before the session reset");
  assert.deepEqual(errors, []);
  console.log("PASS: immediate limits, stale live events, model isolation, disabled compression, manual compaction, next request, native fallback, and usage invalidation after history edits.");
} catch (error) {
  if (page && !page.isClosed()) await page.screenshot({ path: ".runtime/context-limit-live-failure.png" });
  throw error;
} finally {
  for (const stream of streams) stream.destroy();
  await browser?.close();
  server?.server.closeAllConnections(); fixture.closeAllConnections();
  if (server) await new Promise(resolve => server.server.close(resolve));
  await new Promise(resolve => fixture.close(resolve));
  const resolvedRoot = resolve(root);
  assert.ok(resolvedRoot.startsWith(resolve(tmpdir(), "renge-context-limit-live-")));
  await rm(resolvedRoot, { recursive: true, force: true });
}
