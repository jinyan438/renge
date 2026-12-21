import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron } from "playwright";

// Run after npm run build. Capture the real Pi worker's model requests.
const root = await realpath(await mkdtemp(join(tmpdir(), "renge-workspace-chat-")));
const requests = [];
const upstream = createServer(async (request, response) => {
  let raw = "";
  for await (const chunk of request) raw += chunk;
  const body = JSON.parse(raw);
  requests.push(body);
  const read = body.tools?.some(tool => tool.function.name === "read") &&
    !body.messages.some(message => message.role === "tool");
  const delta = read
    ? { role: "assistant", tool_calls: [{ index: 0, id: "read-marker", type: "function",
        function: { name: "read", arguments: JSON.stringify({ path: "marker.txt" }) } }] }
    : { role: "assistant", content: "fixture reply " + requests.length };
  response.writeHead(200, { "Content-Type": "text/event-stream" });
  for (const choice of [{ delta, finish_reason: null }, { delta: {}, finish_reason: read ? "tool_calls" : "stop" }]) {
    response.write("data: " + JSON.stringify({ choices: [{ index: 0, ...choice }] }) + "\n\n");
  }
  response.end("data: [DONE]\n\n");
});

let app;
try {
  await new Promise(resolve => upstream.listen(0, "127.0.0.1", resolve));
  const dataDir = join(root, "data");
  const now = new Date().toISOString();
  const provider = { id: "fixture", name: "Fixture", apiBaseUrl: "http://127.0.0.1:" + upstream.address().port + "/v1",
    apiKey: "fixture", apiType: "chat-completions", modelId: "fixture", models: ["fixture"], updatedAt: now };
  const disabled = { workspaceTools: false, skills: false, mcpTools: false, terminalTools: false, browserTools: false, computerUseTools: false };
  const chatSessions = ["togobot", "another"].map((name, index) => ({
    id: name, title: name, mode: index ? "ai" : "persona", workspaceName: name,
    workspaceKey: join(root, name), workspacePath: join(root, name), messages: [], createdAt: now, updatedAt: now,
  }));
  for (const session of chatSessions) {
    await mkdir(session.workspacePath);
    await writeFile(join(session.workspacePath, "AGENTS.md"), "PROJECT_CONTEXT_" + session.id);
    await writeFile(join(session.workspacePath, "marker.txt"), "READ_FROM_" + session.id);
  }
  await mkdir(dataDir);
  await writeFile(join(dataDir, "app-data.json"), JSON.stringify({
    version: 1, chatMode: "persona", chatSessions, activeProviderId: provider.id, providers: [provider],
    chatChoiceToolsEnabled: true, llmContextSettings: { persona: disabled, ai: { ...disabled, workspaceTools: true } },
  }));
  const env = { ...process.env, RENGE_DATA_DIR: dataDir, RENGE_ELECTRON_SESSION_DATA_DIR: join(root, "session"),
    RENGE_ELECTRON_CACHE_DIR: join(root, "cache"), PI_CODING_AGENT_DIR: join(root, "agent") };
  delete env.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({ args: [resolve("electron/main.mjs"), "--user-data-dir=" + join(root, "profile")], env });
  const home = await app.firstWindow();
  const [chat] = await Promise.all([app.waitForEvent("window"), home.getByRole("button", { name: "开始对话", exact: true }).click()]);
  chat.setDefaultTimeout(20_000);
  const workspace = name => chat.locator(".chat-workspace-item").filter({ hasText: name });
  async function send(name) {
    await workspace(name).click();
    await workspace(name).locator('[aria-label="当前工作区"]').waitFor();
    await chat.getByPlaceholder("输入消息，可粘贴图片").fill("这是在哪个工作区");
    await chat.getByRole("button", { name: "发送", exact: true }).click();
    await chat.locator(".chat-composer .chat-status").getByText("回复已生成。", { exact: true }).waitFor();
  }
  function checkWorkspace(request, name) {
    const system = request.messages.filter(message => message.role === "system").map(message => message.content).join("\n");
    assert.equal(system.match(/<cwd>\s*(.*?)\s*<\/cwd>/)?.[1], join(root, name).replaceAll("\\", "/"));
    return system;
  }

  await send("togobot");
  assert.doesNotMatch(checkWorkspace(requests[0], "togobot"), /PROJECT_CONTEXT_/);
  assert.deepEqual(requests[0].tools.map(tool => tool.function.name), ["chat_present_options"]);
  await chat.locator(".chat-message.assistant .chat-message-more").last().click();
  await chat.locator(".chat-message-menu").getByRole("button", { name: "续写", exact: true }).click();
  await chat.locator(".chat-composer .chat-status").getByText("续写已完成。", { exact: true }).waitFor();
  checkWorkspace(requests[1], "togobot");
  assert.equal(requests[1].tools?.length ?? 0, 0);
  await send("another");
  assert.match(checkWorkspace(requests[2], "another"), /PROJECT_CONTEXT_another/);
  assert.match(JSON.stringify(requests[3].messages.find(message => message.role === "tool")), /READ_FROM_another/);
  console.log("Desktop chat uses the session directory independently of workspace tools.");
} finally {
  await app?.close();
  upstream.closeAllConnections();
  await new Promise(resolve => upstream.close(resolve));
  assert.ok(root.startsWith(join(await realpath(tmpdir()), "renge-workspace-chat-")));
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
}
