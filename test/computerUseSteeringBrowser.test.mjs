import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { chromium, _electron as electron } from "playwright";
import { startRengeServer } from "../server.mjs";

// Exercise real Pi steering with a deterministic model; no desktop input is injected.
const desktop = process.argv.includes("--desktop");
const root = await mkdtemp(join(tmpdir(), "renge-computer-steering-"));
const modelRequests = [], controlRequests = [], eventStreams = [], steering = [], toolResults = [];
let heldControl, heldThinking, heldBackground;
const text = (response, content) => finish(response, { role: "assistant", content });
function finish(response, delta) {
  for (const choice of [
    { index: 0, delta, finish_reason: null },
    { index: 0, delta: {}, finish_reason: delta.tool_calls ? "tool_calls" : "stop" },
  ]) response.write(`data: ${JSON.stringify({ id: "fixture", object: "chat.completion.chunk", model: "fixture", created: 0, choices: [choice] })}\n\n`);
  response.end("data: [DONE]\n\n");
}
const calls = (...names) => ({ role: "assistant", tool_calls: names.map((name, index) => ({
  index, id: `tool-${crypto.randomUUID()}`, type: "function",
  function: { name, arguments: JSON.stringify(name === "computer_screen_info" ? {} : { x: 100, y: 100 }) },
})) });
const fixture = createServer(async (request, response) => {
  if (request.url === "/events") {
    response.writeHead(200, { "Content-Type": "text/event-stream", "Access-Control-Allow-Origin": "*" });
    response.write(": connected\n\n"); eventStreams.push(response); return;
  }
  let raw = ""; for await (const chunk of request) raw += chunk;
  const body = JSON.parse(raw);
  if (request.url === "/control") {
    controlRequests.push(body);
    response.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
    if (body.action === "move") { heldControl = response; return; }
    response.end(JSON.stringify({ ok: true, action: body.action, displays: [], cursor: { x: 0, y: 0 } }));
    return;
  }
  modelRequests.push(body);
  response.writeHead(200, { "Content-Type": "text/event-stream" });
  const latestUserIndex = body.messages.findLastIndex(message => message.role === "user");
  const userText = JSON.stringify(body.messages[latestUserIndex]?.content ?? "");
  if (userText.includes("后台任务")) { heldBackground = response; return; }
  if (userText.includes("实体键盘 Esc")) { text(response, "已停止本次电脑操控，等待你的新指示。"); return; }
  if (body.messages.slice(latestUserIndex + 1).some(message => message.role === "tool")) {
    if (userText.includes("间歇测试")) heldThinking = response;
    else text(response, "新任务已完成。");
    return;
  }
  finish(response, userText.includes("连续操控")
    ? calls("computer_move", "computer_click") : calls("computer_screen_info"));
});
async function waitFor(predicate, message) {
  const deadline = Date.now() + 20_000;
  while (!await predicate() && Date.now() < deadline) await delay(20);
  assert.ok(await predicate(), message);
}
let server, browser, app, page;
try {
  await new Promise(resolve => fixture.listen(0, "127.0.0.1", resolve));
  const fixtureUrl = `http://127.0.0.1:${fixture.address().port}`;
  const now = new Date().toISOString();
  const dataDir = join(root, "data");
  await mkdir(dataDir);
  await writeFile(join(dataDir, "app-data.json"), JSON.stringify({
    version: 1, chatMode: "ai", activeProviderId: "fixture",
    providers: [{ id: "fixture", name: "Fixture", apiBaseUrl: `${fixtureUrl}/v1`, apiKey: "fixture",
      apiType: "chat-completions", modelId: "fixture", models: ["fixture"], updatedAt: now }],
    llmContextSettings: { ai: { skills: false, workspaceTools: false, browserTools: false, terminalTools: false, computerUseTools: true, mcpTools: false } },
    chatSessions: ["A", "B"].map(id => ({ id, title: `会话${id}`, mode: "ai", workspaceKey: "default", workspaceName: "默认工作区",
      messages: [{ id: `seed-${id}`, role: "user", content: `会话${id}`, createdAt: now }], createdAt: now, updatedAt: now })),
  }));
  if (desktop) {
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== "ELECTRON_RUN_AS_NODE"));
    Object.assign(env, { RENGE_DATA_DIR: dataDir, RENGE_ELECTRON_SESSION_DATA_DIR: join(root, "session"), RENGE_ELECTRON_CACHE_DIR: join(root, "cache") });
    const launcher = join(root, "launch.mjs");
    await writeFile(launcher, `import { app } from "electron";\napp.setPath("userData", ${JSON.stringify(join(root, "user-data"))});\nawait import(${JSON.stringify(pathToFileURL(join(process.cwd(), "electron/main.mjs")).href)});\n`);
    app = await electron.launch({ args: [launcher], env });
    const home = await app.firstWindow();
    const opened = app.waitForEvent("window");
    await home.getByRole("button", { name: "开始对话", exact: true }).click();
    page = await opened;
    await app.evaluate(({ ipcMain }, url) => {
      ipcMain.removeHandler("computer-use:execute");
      ipcMain.handle("computer-use:execute", async (_event, options) => {
        const response = await fetch(`${url}/control`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(options) });
        return response.json();
      });
    }, fixtureUrl);
  } else {
    server = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir });
    browser = await chromium.launch({ headless: true });
    page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
    await page.route("**/api/computer-use/events", route => route.continue({ url: `${fixtureUrl}/events` }));
    await page.route("**/api/computer-use", route => route.continue({ url: `${fixtureUrl}/control` }));
  }
  page.setDefaultTimeout(20_000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  let releaseSteering;
  let holdSteering = true;
  await page.context().route("**/api/pi/input", async route => {
    steering.push(route.request().postDataJSON());
    if (holdSteering) await new Promise(resolve => { releaseSteering = resolve; });
    await route.continue();
  });
  page.context().on("request", request => {
    if (request.url().endsWith("/api/pi/tool-result")) toolResults.push(request.postDataJSON());
  });
  if (!desktop) {
    await page.goto(server.url);
    await page.getByRole("button", { name: "打开Agent Chat", exact: true }).click();
    await waitFor(() => eventStreams.length > 0, "browser subscribes to physical cancellation events");
  }
  const select = id => page.locator(".chat-session-item").filter({ hasText: `会话${id}` }).locator("button").first().click();
  const input = page.getByPlaceholder("输入消息，可粘贴图片");
  const send = async content => {
    await input.fill(content);
    await page.getByRole("button", { name: "发送", exact: true }).click();
  };
  const pushCancellation = async event => {
    if (desktop) await app.evaluate(({ BrowserWindow }, value) => {
      for (const window of BrowserWindow.getAllWindows()) window.webContents.send("computer-use:cancelled", value);
    }, event);
    else for (const stream of eventStreams) stream.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  await select("A");
  await send("连续操控测试");
  await waitFor(() => heldControl, "first computer action waits for cancellation");
  const owner = controlRequests[0].controlContext;
  assert.equal(owner.sessionId, "A"); assert.ok(owner.runId);
  await select("B");
  await send("后台任务");
  await waitFor(() => heldBackground, "another conversation is independently running");
  await input.fill("保留B的草稿");
  const cancellation = { id: "escape-once", reason: "physical_escape", ...owner };
  await pushCancellation(cancellation);
  await waitFor(() => steering.length === 1 && releaseSteering, "one physical Escape uses immediate steering");
  heldControl.end(JSON.stringify({ ok: false, permissionRevoked: true, cancelledByUserEsc: true, cancellation,
    summary: "用户按下实体键盘 Esc，已撤销本次电脑操控权。", content: [{ type: "text", text: "本次操作已由用户取消。" }] }));
  await delay(100);
  assert.equal(toolResults.length, 0, "cancelled tool result waits for the correction to be accepted");
  assert.equal(steering[0].mode, "steer");
  assert.equal(steering[0].sessionId, "A"); assert.equal(steering[0].runId, owner.runId);
  assert.match(steering[0].content, /立即停止.*不要重试/);
  holdSteering = false; releaseSteering();
  await waitFor(() => modelRequests.some(body => JSON.stringify(body.messages).includes("实体键盘 Esc")), "next model request receives the cancellation correction");
  await pushCancellation(cancellation);
  await delay(100);
  assert.equal(steering.length, 1, "push, tool result, and duplicate events deliver exactly one correction");
  assert.equal(controlRequests.length, 1, "steering skips the remaining click in the original tool batch");
  assert.equal(await input.inputValue(), "保留B的草稿");
  assert.equal(heldBackground.destroyed, false, "B remains running");
  assert.doesNotMatch(await page.locator(".chat-composer .chat-status-message").textContent(), /回复已生成/);
  text(heldBackground, "后台任务正常完成。");
  await select("A");
  await page.locator(".chat-message.assistant").filter({ hasText: "已停止本次电脑操控" }).waitFor();
  await page.locator(".chat-composer .chat-status").getByText("回复已生成。", { exact: true }).waitFor();

  await send("间歇测试");
  await waitFor(() => heldThinking, "model is thinking between computer actions");
  const idleOwner = controlRequests.at(-1).controlContext;
  await pushCancellation({ id: "escape-between-actions", reason: "physical_escape", ...idleOwner });
  await waitFor(() => steering.length === 2, "Escape steers even with no computer tool in flight");
  finish(heldThinking, calls("computer_click"));
  await page.locator(".chat-message.assistant").filter({ hasText: "已停止本次电脑操控" }).nth(1).waitFor();
  await page.locator(".chat-composer .chat-status").getByText("回复已生成。", { exact: true }).waitFor();
  assert.equal(controlRequests.length, 2, "a preplanned click is skipped after cancellation during thinking");

  await send("新任务继续");
  await page.locator(".chat-message.assistant").filter({ hasText: "新任务已完成" }).waitFor();
  assert.equal(controlRequests.length, 3, "future user tasks can still use computer controls");
  assert.equal(controlRequests.at(-1).action, "screen_info");
  const settings = await page.evaluate(async () => (await (await fetch("/api/app-data")).json()).data.llmContextSettings);
  assert.equal(settings.ai.computerUseTools, true, "Escape leaves the computer-use switch enabled");
  assert.deepEqual(errors, []);
  console.log(`Computer-use steering ${desktop ? "desktop" : "browser"} passed: one Escape, remaining tools skipped, idle cancellation, owning run, deduplication, draft preservation, future tasks, unchanged switch.`);
} finally {
  await browser?.close(); await app?.close();
  fixture.closeAllConnections(); server?.server.closeAllConnections();
  await Promise.all([new Promise(resolve => fixture.close(resolve)), server ? new Promise(resolve => server.server.close(resolve)) : Promise.resolve()]);
  await rm(root, { recursive: true, force: true });
}
