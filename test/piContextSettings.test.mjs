import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { startRengeServer } from "./piTestServer.mjs";

function reply(response, text, finish = true) {
  response.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: null }] })}\n\n`);
  if (finish) {
    response.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })}\n\n`);
    response.end("data: [DONE]\n\n");
  }
}

async function fixture(t, handleRequest) {
  const root = await mkdtemp(join(tmpdir(), "renge-pi-context-settings-"));
  const upstream = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    handleRequest(JSON.parse(raw), response);
  });
  await new Promise(resolve => upstream.listen(0, "127.0.0.1", resolve));
  const server = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir: root });
  t.after(async () => {
    server.server.closeAllConnections(); upstream.closeAllConnections();
    await new Promise(resolve => server.server.close(resolve));
    await new Promise(resolve => upstream.close(resolve));
    const absoluteRoot = resolve(root);
    assert.ok(absoluteRoot.startsWith(resolve(tmpdir(), "renge-pi-context-settings-")));
    await rm(absoluteRoot, { recursive: true, force: true });
  });
  const post = (path, body) => fetch(`${server.url}/api/pi/${path}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  return {
    post,
    chat: overrides => post("chat", {
      sessionId: "context-settings", apiBaseUrl: `http://127.0.0.1:${upstream.address().port}/v1`, apiKey: "fixture-key",
      contextWindow: 8_000, modelMaxOutputTokens: 1_024,
      workspace: { kind: "electron", cwd: root },
      piCompaction: { enabled: true, reserveTokens: 1_000, keepRecentTokens: 1_000 },
      request: { model: "fixture", stream: true, messages: [{ role: "user", content: "Inspect this context." }] },
      ...overrides,
    }),
  };
}

test("auto compaction toggles reach running sessions and stay disabled at task completion", { timeout: 30_000 }, async t => {
  let modelResponse;
  let ready;
  const started = new Promise(resolve => { ready = resolve; });
  let summaryRequests = 0;
  const { post, chat } = await fixture(t, (body, response) => {
    if (!body.tools?.length) {
      summaryRequests += 1;
      reply(response, "Checkpoint.");
    } else {
      modelResponse = response;
      reply(response, "Task is running.", false);
      ready();
    }
  });
  const response = await chat();
  assert.equal(response.status, 200);
  const completed = response.text();
  await started;
  const unrelated = await post("set-auto-compaction", { sessionId: "other-session", enabled: false });
  assert.equal(unrelated.status, 404, "another session must not change the active task");
  const otherScope = await post("set-auto-compaction", { sessionId: "context-settings", piSessionScope: "sub-other", enabled: false });
  assert.equal(otherScope.status, 404, "another scope must not change the active task");
  for (const enabled of [false, true, false]) {
    const changed = await post("set-auto-compaction", { sessionId: "context-settings", piSessionScope: "main-text", enabled });
    assert.equal(changed.status, 200, "settings must find a session while its response is streaming");
    assert.deepEqual(await changed.json(), { ok: true, enabled });
  }
  reply(modelResponse, "x".repeat(40_000));
  const events = await completed;
  assert.doesNotMatch(events, /"error":/);
  assert.equal(summaryRequests, 0, "completion must use the current setting instead of the original enabled flag");
  assert.doesNotMatch(events, /"type":"compaction_start"/);
});

test("manual compaction uses the latest window and preserves it after freezing", { timeout: 30_000 }, async t => {
  const { post, chat } = await fixture(t, (_body, response) => reply(response, "Checkpoint."));
  for (const frozen of [false, true]) {
    const sessionId = `context-settings-${frozen ? "cold" : "idle"}`;
    const response = await chat({
      sessionId,
      contextWindow: 2_000_000,
      piCompaction: { enabled: false, reserveTokens: 1_000, keepRecentTokens: 1_000 },
      request: { model: "fixture", stream: true, messages: [
        ...Array.from({ length: 8 }, (_, index) => [
          { role: "user", content: `old question ${index} ${"question ".repeat(300)}` },
          { role: "assistant", content: `old answer ${index} ${"answer ".repeat(300)}` },
        ]).flat(),
        { role: "user", content: "Keep the important context." },
      ] },
    });
    assert.equal(response.status, 200);
    assert.doesNotMatch(await response.text(), /"error":/);
    if (frozen) {
      const activity = await post("session-activity", { sessionId, frozen: true });
      assert.equal(activity.status, 200);
    }
    const changed = await post("set-auto-compaction", { sessionId, enabled: false });
    assert.equal(changed.status, 200, "settings resolve idle and cold sessions");
    const compacted = await post("compact", {
      sessionId, contextWindow: 32_000,
      piCompaction: { enabled: false, reserveTokens: 1_000, keepRecentTokens: 1_000 },
    });
    assert.equal(compacted.status, 200);
    assert.equal((await compacted.json()).contextUsage.contextWindow, 32_000, "manual compaction must use the newly configured window");
  }
});
