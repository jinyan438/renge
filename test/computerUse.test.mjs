import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { createInterface } from "node:readline";
import { PassThrough, Writable } from "node:stream";
import test from "node:test";

import {
  computeDisplayCoordinateSpace,
  createComputerUseManager,
  createWindowsComputerUseDriver,
  generateHumanMousePath,
  interpolateDragPoints,
  mapLogicalToPhysicalPoint,
  mapPhysicalToLogicalPoint,
  parseKeyChord,
  parseModifierKeys,
} from "../electron/computer-use.mjs";
import { parsePiSkillMetadata, startRengeServer } from "../server.mjs";
import { parseToolProgressContent } from "../src/chatToolProgressUtils.ts";
import {
  buildComputerUseToolsSystemPrompt,
  computerUseToolDefinitions,
  executeComputerUseTool,
  formatComputerUseToolSummary,
  isComputerUseAvailable,
  isComputerUseToolName,
  subscribeComputerUseCancellation,
} from "../src/computerUseRuntime.ts";

test("exposes complete Codex-style computer-use tool definitions and prompt", () => {
  const names = computerUseToolDefinitions.map((tool) => tool.function.name);
  assert.equal(new Set(names).size, names.length);
  assert.deepEqual(names, [
    "computer_screenshot",
    "computer_screen_info",
    "computer_click",
    "computer_move",
    "computer_drag",
    "computer_scroll",
    "computer_type",
    "computer_keypress",
    "computer_wait",
  ]);
  assert.equal(names.every(isComputerUseToolName), true);
  assert.equal(isComputerUseToolName("terminal_list"), false);

  const visionPrompt = buildComputerUseToolsSystemPrompt(true);
  assert.match(visionPrompt, /Observe -> Orient -> Act -> Verify/);
  assert.match(visionPrompt, /computer_screenshot/);
  assert.doesNotMatch(visionPrompt, /未开启图像视觉输入/);
  assert.match(visionPrompt, /实体键盘 Esc/);
  assert.match(visionPrompt, /后续新任务仍可正常调用工具/);

  const nonVisionPrompt = buildComputerUseToolsSystemPrompt(false);
  assert.match(nonVisionPrompt, /未开启图像视觉输入/);

  assert.equal(
    formatComputerUseToolSummary("computer_click", { x: 420, y: 310, doubleClick: true }),
    "左键双击 (420, 310)",
  );
});

test("parses computer-use progress blocks in chat timeline", () => {
  const actionBlock = parseToolProgressContent("点击电脑屏幕：左键单击 (300, 200)");
  assert.equal(actionBlock?.variant, "action");
  assert.equal(actionBlock?.title, "鼠标点击");

  const resultBlock = parseToolProgressContent("已执行鼠标左键单击：(300, 200) [displayId=0]。");
  assert.equal(resultBlock?.variant, "success");
  assert.equal(resultBlock?.title, "鼠标点击");

  const shotBlock = parseToolProgressContent("已截取显示器 0 全屏画面：坐标空间 1920x1080。");
  assert.equal(shotBlock?.variant, "success");
  assert.equal(shotBlock?.title, "屏幕截图");
});

test("routes frontend computer-use calls through Electron desktop contract", async () => {
  const previousWindow = globalThis.window;
  const calls = [];
  try {
    delete globalThis.window;
    assert.equal(isComputerUseAvailable(), false);
    await assert.rejects(
      () => executeComputerUseTool("computer_screen_info", "{}"),
      /Electron 桌面端/,
    );

    globalThis.window = {
      rengeDesktop: {
        isElectron: true,
        async computerUseExecute(payload) {
          calls.push(payload);
          return { ok: true, payload };
        },
      },
    };
    assert.equal(isComputerUseAvailable(), true);
    const res = await executeComputerUseTool(
      "computer_click",
      JSON.stringify({ x: 120, y: 240, button: "right", screenshot: true }),
    );
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], {
      action: "click",
      x: 120,
      y: 240,
      button: "right",
      screenshot: true,
    });
    assert.equal(res.ok, true);

    await assert.rejects(
      () => executeComputerUseTool("computer_click", "not-json"),
      /不是有效 JSON/,
    );

    // Local PC browser mode (run_server.bat on 127.0.0.1 without Electron, non-webdriver)
    globalThis.window = {
      location: { hostname: "127.0.0.1" },
      navigator: { webdriver: false },
    };
    assert.equal(isComputerUseAvailable(), true);

    // Automated headless browser (webdriver=true) keeps computer-use disabled by default
    globalThis.window = {
      location: { hostname: "127.0.0.1" },
      navigator: { webdriver: true },
    };
    assert.equal(isComputerUseAvailable(), false);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("maps HiDPI and multi-monitor coordinates accurately", () => {
  const fhdDisplay = {
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    coordinateSpace: computeDisplayCoordinateSpace({ width: 1920, height: 1080 }, 1920),
  };
  assert.deepEqual(
    { width: fhdDisplay.coordinateSpace.width, height: fhdDisplay.coordinateSpace.height },
    { width: 1920, height: 1080 },
  );
  const exact = mapLogicalToPhysicalPoint({ x: 640, y: 480 }, fhdDisplay, 1920);
  assert.equal(exact.physicalX, 640);
  assert.equal(exact.physicalY, 480);
  assert.deepEqual(mapPhysicalToLogicalPoint({ x: 640, y: 480 }, fhdDisplay, 1920), {
    x: 640,
    y: 480,
    inside: true,
  });

  // Secondary 4K display positioned to the right of FHD primary monitor
  const uhdSecondary = {
    bounds: { x: 1920, y: -200, width: 3840, height: 2160 },
    coordinateSpace: computeDisplayCoordinateSpace({ width: 3840, height: 2160 }, 1920),
  };
  assert.equal(uhdSecondary.coordinateSpace.width, 1920);
  assert.equal(uhdSecondary.coordinateSpace.height, 1080);

  const mapped4k = mapLogicalToPhysicalPoint({ x: 960, y: 540 }, uhdSecondary, 1920);
  assert.equal(mapped4k.physicalX, 1920 + 1921);
  assert.equal(mapped4k.physicalY, -200 + 1081);
  const backMapped = mapPhysicalToLogicalPoint(
    { x: mapped4k.physicalX, y: mapped4k.physicalY },
    uhdSecondary,
    1920,
  );
  assert.deepEqual(backMapped, { x: 960, y: 540, inside: true });
});

test("parses key chords, modifiers, and drag interpolation", () => {
  const chord = parseKeyChord({ key: "Ctrl+Shift+P" });
  assert.deepEqual(chord.map((item) => item.name), ["Ctrl", "Shift", "P"]);

  const arrow = parseKeyChord({ keys: ["alt", "ArrowLeft"] });
  assert.equal(arrow[1].extended, true);
  assert.equal(arrow[1].name, "ArrowLeft");

  const mods = parseModifierKeys(["ctrl", "win"]);
  assert.deepEqual(mods.map((m) => m.name), ["Ctrl", "Win"]);

  const dragPts = interpolateDragPoints([
    { x: 0, y: 0 },
    { x: 100, y: 200 },
  ], 10);
  assert.equal(dragPts.length, 11);
  assert.deepEqual(dragPts[0], { x: 0, y: 0 });
  assert.deepEqual(dragPts.at(-1), { x: 100, y: 200 });

  const humanPath = generateHumanMousePath({ x: 100, y: 100 }, { x: 900, y: 500 });
  assert.ok(humanPath.durationMs >= 350 && humanPath.durationMs <= 850);
  assert.ok(humanPath.points.length >= 30);
  assert.deepEqual(humanPath.points[0], { x: 100, y: 100 });
  assert.deepEqual(humanPath.points.at(-1), { x: 900, y: 500 });
  // Verify natural wrist arc deviates off the straight line in mid-flight
  const mid = humanPath.points[Math.floor(humanPath.points.length * 0.45)];
  const crossError = Math.abs((900 - 100) * (mid.y - 100) - (500 - 100) * (mid.x - 100))
    / Math.hypot(800, 400);
  assert.ok(crossError > 5, "human path should follow a natural curved arc rather than a straight line");
  // Verify minimum-jerk deceleration: final step delta is smaller than peak mid-flight step delta
  const stepDeltas = humanPath.points.slice(1).map((pt, idx) =>
    Math.hypot(pt.x - humanPath.points[idx].x, pt.y - humanPath.points[idx].y),
  );
  const peakStep = Math.max(...stepDeltas);
  const tailStep = stepDeltas.at(-1) ?? 0;
  assert.ok(peakStep > tailStep, "human path should accelerate in mid-flight and decelerate near target");
});

test("executes full computer-use loop with mock driver", async () => {
  const log = [];
  let cursor = { x: 100, y: 100 };
  const mockDriver = {
    platform: "mock",
    async getState() {
      return {
        cursor,
        activeWindow: { title: "Mock Editor", bounds: { x: 0, y: 0, width: 1200, height: 800 } },
        displays: [
          {
            id: "0",
            name: "Primary",
            primary: true,
            scaleFactor: 1.5,
            bounds: { x: 0, y: 0, width: 2880, height: 1800 },
            workArea: { x: 0, y: 0, width: 2880, height: 1740 },
          },
        ],
      };
    },
    async capture(params) {
      log.push({ op: "capture", ...params });
      return { ...(await this.getState()), data: "ZmFrZS1pbWFnZQ==" };
    },
    async move(params) {
      cursor = { x: params.x, y: params.y };
      log.push({ op: "move", ...params });
      return this.getState();
    },
    async click(params) {
      if (params.x !== null && params.y !== null) cursor = { x: params.x, y: params.y };
      log.push({ op: "click", ...params });
      return this.getState();
    },
    async drag(params) {
      cursor = params.points.at(-1);
      log.push({ op: "drag", count: params.points.length, button: params.button });
      return this.getState();
    },
    async scroll(params) {
      log.push({ op: "scroll", ...params });
      return this.getState();
    },
    async type(params) {
      log.push({ op: "type", ...params });
      return this.getState();
    },
    async keypress(params) {
      log.push({ op: "keypress", keys: params.chord.map((k) => k.name), repeat: params.repeat });
      return this.getState();
    },
  };

  const manager = createComputerUseManager({ driver: mockDriver, maxScreenshotWidth: 1920 });
  const shot = await manager.execute({ action: "screenshot" });
  assert.equal(shot.width, 1920);
  assert.equal(shot.height, 1200);
  assert.equal(shot.content[1].type, "image");
  assert.equal(shot.content[1].data, "ZmFrZS1pbWFnZQ==");

  const clickRes = await manager.execute({
    action: "click",
    x: 960,
    y: 600,
    doubleClick: true,
    delayMs: 0,
    screenshot: true,
  });
  assert.equal(clickRes.action, "click");
  assert.equal(clickRes.content[1].type, "image");
  const recordedClick = log.find((item) => item.op === "click");
  assert.equal(recordedClick.clickCount, 2);
  assert.equal(recordedClick.x, 1440);
  assert.equal(recordedClick.y, 900);

  await manager.execute({ action: "type", text: "你好 Codex", submit: true, delayMs: 0 });
  assert.equal(log.find((item) => item.op === "type").submit, true);

  await manager.execute({ action: "scroll", x: 500, y: 400, direction: "down", clicks: 4, delayMs: 0 });
  assert.equal(log.find((item) => item.op === "scroll").verticalDelta, -480);

  await manager.execute({ action: "keypress", key: "Ctrl+S", delayMs: 0 });
  assert.deepEqual(log.find((item) => item.op === "keypress").keys, ["Ctrl", "S"]);
});

test("forwards physical Escape events and ignores stale responses after cancellation", async () => {
  const requests = [];
  const worker = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    killed: false,
    exitCode: null,
    kill() { this.killed = true; },
    stdin: new Writable({ write(chunk, _encoding, callback) {
      requests.push(JSON.parse(Buffer.from(chunk.toString().trim(), "base64").toString("utf8")));
      callback();
    } }),
  });
  const driver = createWindowsComputerUseDriver({ spawnWorker: () => worker });
  const write = (prefix, payload) => worker.stdout.write(`${prefix}${Buffer.from(JSON.stringify(payload)).toString("base64")}\n`);
  const respond = (request, result = {}) => write("RENGE_CU:", { id: request.id, ok: true, result });
  let cancellations = 0;
  const unsubscribe = driver.onPermissionRevoked(() => { cancellations += 1; });
  try {
    const escape = driver.keypress({ chord: [{ vk: 0x1B, extended: false }] });
    respond(requests.at(-1));
    await escape;
    assert.equal(cancellations, 0);

    const current = driver.getState();
    const oldRequest = requests.at(-1);
    write("RENGE_CU_EVENT:", { type: "esc_cancelled", reason: "physical_escape" });
    await assert.rejects(current, { code: "USER_PHYSICAL_ESC_CANCELLED" });
    assert.equal(cancellations, 1);

    const rearmed = driver.rearm();
    // The old command can finish after its cancellation event; it must not cancel the new call.
    respond(oldRequest, { cancelledByUserEsc: true });
    respond(requests.at(-1), { cancelledByUserEsc: false });
    await rearmed;
    const next = driver.keypress({ chord: [{ vk: 0x1B, extended: false }] });
    respond(requests.at(-1));
    await next;
    assert.equal(cancellations, 1);

    const fallback = driver.getState();
    respond(requests.at(-1), { cancelledByUserEsc: true, permissionRevoked: true });
    await assert.rejects(fallback, { code: "USER_PHYSICAL_ESC_CANCELLED" });
    assert.equal(cancellations, 2);
  } finally {
    unsubscribe();
    driver.dispose();
  }
});

function cancellationFixture(overrides = {}) {
  const state = { cursor: { x: 100, y: 100 }, displays: [{
    id: "0", primary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  }] };
  let cancel;
  let rearmed = 0;
  const driver = {
    onPermissionRevoked(listener) { cancel = listener; return () => { cancel = undefined; }; },
    async rearm() { rearmed += 1; },
    async getState() { return state; },
    async type() { return state; },
    async keypress() { return state; },
    async capture() { return { ...state, data: "aW1hZ2U=" }; },
    ...overrides,
  };
  const manager = createComputerUseManager({ driver });
  return { manager, driver, cancel: () => cancel(), rearmed: () => rearmed, state };
}

test("publishes one scoped cancellation event, including between tool calls", async () => {
  const fixture = cancellationFixture();
  const events = [];
  const unsubscribe = fixture.manager.onControlCancelled(event => events.push(event));
  const controlContext = { sessionId: "owning-session", runId: "owning-run" };
  try {
    await fixture.manager.execute({ action: "screen_info", controlContext });
    fixture.cancel();
    fixture.cancel();
    assert.equal(events.length, 1, "one physical cancellation produces one steering input");
    assert.equal(events[0].sessionId, controlContext.sessionId);
    assert.equal(events[0].runId, controlContext.runId);
    assert.equal(events[0].reason, "physical_escape");
    assert.ok(events[0].id);
    await fixture.manager.execute({ action: "screen_info", controlContext: { sessionId: "next", runId: "new-run" } });
    fixture.cancel();
    assert.equal(events.length, 2);
    assert.equal(events[1].sessionId, "next");
    assert.notEqual(events[1].id, events[0].id);
    unsubscribe();
  } finally {
    fixture.manager.dispose();
  }
});

test("forwards trusted control ownership and receives native cancellation events", async () => {
  const previousWindow = globalThis.window;
  let receive;
  let unsubscribed = false;
  let payload;
  try {
    globalThis.window = { rengeDesktop: {
      isElectron: true,
      computerUseExecute: async options => { payload = options; return { ok: true }; },
      onComputerUseCancelled: listener => { receive = listener; return () => { unsubscribed = true; }; },
    } };
    const context = { sessionId: "session", runId: "run" };
    await executeComputerUseTool("computer_screenshot", JSON.stringify({ controlContext: { sessionId: "spoofed" } }), undefined, context);
    assert.deepEqual(payload.controlContext, context);
    const events = [];
    const unsubscribe = subscribeComputerUseCancellation(event => events.push(event));
    receive({ id: "wrong", reason: "injected_escape", ...context });
    receive({ id: "right", reason: "physical_escape", ...context });
    assert.equal(events.length, 1);
    assert.equal(events[0].id, "right");
    unsubscribe();
    assert.equal(unsubscribed, true);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("serves the local cancellation event stream without starting desktop control", async () => {
  const root = await mkdtemp(join(tmpdir(), "renge-computer-events-"));
  const server = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir: root });
  const controller = new AbortController();
  try {
    const response = await fetch(`${server.url}/api/computer-use/events`, { signal: controller.signal });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /text\/event-stream/);
    const reader = response.body.getReader();
    const first = await reader.read();
    assert.match(new TextDecoder().decode(first.value), /connected/);
    await reader.cancel();
  } finally {
    controller.abort();
    server.server.closeAllConnections();
    await server.disposePiHost?.();
    await new Promise(resolve => server.server.close(resolve));
    await rm(root, { recursive: true, force: true });
  }
});

test("reports user cancellation instead of success and allows the next control call", async () => {
  const fixture = cancellationFixture();
  let captures = 0;
  fixture.driver.capture = async () => { captures += 1; return { ...fixture.state, data: "aW1hZ2U=" }; };
  fixture.driver.type = async () => {
    fixture.cancel();
    return fixture.state;
  };
  try {
    const events = [];
    fixture.manager.onControlCancelled(event => events.push(event));
    const cancelled = await fixture.manager.execute({ action: "type", text: "hello", delayMs: 0, screenshot: true });
    assert.equal(cancelled.ok, false);
    assert.equal(cancelled.permissionRevoked, true);
    assert.equal(cancelled.cancelledByUserEsc, true);
    assert.equal(cancelled.cancellation.id, events[0].id, "push event and tool result share the same deduplication id");
    assert.match(cancelled.content[0].text, /用户.*实体键盘 Esc.*撤销.*本次电脑操控权/);
    assert.match(cancelled.summary, /开关保持不变/);
    assert.equal(captures, 0, "an interrupted action must skip its follow-up screenshot");

    const next = await fixture.manager.execute({ action: "keypress", key: "Escape", delayMs: 0 });
    assert.equal(next.ok, true);
    assert.equal(fixture.rearmed(), 1);
  } finally {
    fixture.manager.dispose();
  }
});

test("interrupts waits immediately and preserves cancellation of concurrent old calls", async () => {
  const fixture = cancellationFixture();
  try {
    const waiting = fixture.manager.execute({ action: "wait", ms: 15_000, screenshot: false });
    const secondWaiting = fixture.manager.execute({ action: "wait", ms: 15_000, screenshot: false });
    fixture.cancel();
    // A new invocation is allowed before older operations have finished unwinding.
    const next = fixture.manager.execute({ action: "screen_info" });
    assert.equal((await waiting).cancelledByUserEsc, true);
    assert.equal((await secondWaiting).cancelledByUserEsc, true);
    assert.equal((await next).ok, true);
    assert.equal(fixture.rearmed(), 1);
  } finally {
    fixture.manager.dispose();
  }
});

test("cancellation never falls back to another screenshot backend", async () => {
  let usedFallback = false;
  let cancel;
  const manager = createComputerUseManager({
    driver: {
      onPermissionRevoked(listener) { cancel = listener; },
      async getState() { return { cursor: { x: 0, y: 0 }, displays: [{
        id: "0", bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      }] }; },
      async capture() {
        cancel();
        throw Object.assign(new Error("cancelled"), { code: "USER_PHYSICAL_ESC_CANCELLED" });
      },
    },
    desktopCapturer: { async getSources() { usedFallback = true; throw new Error("unexpected fallback"); } },
  });
  try {
    const result = await manager.execute({ action: "screenshot" });
    assert.equal(result.permissionRevoked, true);
    assert.equal(usedFallback, false);
    assert.equal(result.content.some(item => item.type === "image"), false);
  } finally {
    manager.dispose();
  }
});

test("rejects cancelled native result snapshots without claiming an action succeeded", async () => {
  const fixture = cancellationFixture({
    async type() { return { ok: false, cancelledByUserEsc: true, permissionRevoked: true }; },
  });
  try {
    const result = await fixture.manager.execute({ action: "type", text: "hello", delayMs: 0, screenshot: true });
    assert.equal(result.ok, false);
    assert.equal(result.permissionRevoked, true);
    assert.equal(result.content.length, 1);
    assert.equal((await fixture.manager.execute({ action: "screen_info" })).ok, true);
  } finally {
    fixture.manager.dispose();
  }
});

test("native hook distinguishes injected Escape from physical Escape and survives idle cancellation", {
  skip: process.platform !== "win32", timeout: 20_000,
}, async () => {
  let worker;
  const driver = createWindowsComputerUseDriver({ spawnWorker: (command, args, options) => {
    worker = spawn(command, args, { ...options, env: { ...process.env, RENGE_COMPUTER_USE_TEST: "1" } });
    return worker;
  } });
  const manager = createComputerUseManager({ driver });
  let readline;
  let counter = 0;
  const pending = new Map();
  const rawCall = (op, params = {}) => new Promise((resolve, reject) => {
    const id = `native-test-${++counter}`;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`${op} timed out`)); }, 5000);
    pending.set(id, response => { clearTimeout(timer); resolve(response); });
    worker.stdin.write(`${Buffer.from(JSON.stringify({ id, op, ...params })).toString("base64")}\n`);
  });
  try {
    assert.equal((await manager.execute({ action: "screen_info" })).ok, true);
    readline = createInterface({ input: worker.stdout });
    readline.on("line", line => {
      if (!line.startsWith("RENGE_CU:")) return;
      const response = JSON.parse(Buffer.from(line.slice("RENGE_CU:".length), "base64").toString("utf8"));
      pending.get(response.id)?.(response);
      pending.delete(response.id);
    });
    for (const params of [
      { vkCode: 0x1B, flags: 0x10, extraInfo: 0 },
      { vkCode: 0x1B, flags: 0x02, extraInfo: 0 },
      { vkCode: 0x1B, flags: 0, extraInfo: 0x52454E47 },
      { vkCode: 0x41, flags: 0, extraInfo: 0 },
    ]) {
      const response = await rawCall("test_escape_hook", params);
      assert.equal(response.result.triggered, false);
      assert.equal(response.result.cancelledByUserEsc, false);
    }
    await rawCall("hide_cursor");
    const physical = await rawCall("test_escape_hook", { vkCode: 0x1B, flags: 0, extraInfo: 0 });
    assert.equal(physical.result.triggered, true, "physical Escape still cancels after the overlay is hidden");
    const cancelled = await rawCall("type", { text: "must never be typed", charDelayMs: 0 });
    assert.equal(cancelled.result.cancelledByUserEsc, true);
    assert.equal(cancelled.result.permissionRevoked, true);
    // The native process stays alive; the next manager invocation resets only the previous cancellation.
    assert.equal((await manager.execute({ action: "screen_info" })).ok, true);
    const state = await rawCall("state");
    assert.equal(state.result.cancelledByUserEsc, false);
  } finally {
    readline?.close();
    manager.dispose();
  }
});

test("validates and resolves built-in computer-use SKILL.md via Renge server and Pi host", async () => {
  const skillMarkdown = await readFile(
    new URL("../skills/computer-use/SKILL.md", import.meta.url),
    "utf8",
  );
  const parsed = parsePiSkillMetadata(skillMarkdown, "computer-use");
  assert.equal(parsed.name, "computer-use");
  assert.match(parsed.description, /Codex/);

  const root = await mkdtemp(join(tmpdir(), "renge-cu-skill-"));
  const upstreamRequests = [];
  const upstream = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    upstreamRequests.push(JSON.parse(raw));
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(
      `data: ${JSON.stringify({
        id: "cu-skill",
        object: "chat.completion.chunk",
        created: Math.floor(Date.now() / 1000),
        model: "test-model",
        choices: [{ index: 0, delta: { role: "assistant", content: "OK" }, finish_reason: null }],
      })}\n\n`,
    );
    res.write(
      `data: ${JSON.stringify({
        id: "cu-skill",
        object: "chat.completion.chunk",
        created: Math.floor(Date.now() / 1000),
        model: "test-model",
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      })}\n\n`,
    );
    res.end("data: [DONE]\n\n");
  });
  await new Promise((resolvePromise) => upstream.listen(0, "127.0.0.1", resolvePromise));
  const upstreamPort = upstream.address().port;
  const controller = await startRengeServer({
    host: "127.0.0.1",
    port: 0,
    dataDir: join(root, "data"),
  });

  try {
    const builtInSkill = {
      id: "builtin-skill-computer-use",
      name: "computer-use",
      description: parsed.description,
      enabled: true,
      builtIn: true,
      sourceType: "folder",
      path: "builtin:computer-use",
      entryFile: "SKILL.md",
    };

    const metaResp = await fetch(`${controller.url}/api/skills/metadata`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ skills: [builtInSkill] }),
    });
    assert.equal(metaResp.status, 200);
    const metaPayload = await metaResp.json();
    assert.equal(metaPayload.errors.length, 0);
    assert.equal(metaPayload.skills[0].name, "computer-use");
    assert.equal(metaPayload.skills[0].builtIn, true);

    const ctxResp = await fetch(`${controller.url}/api/skills/context`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ skills: [builtInSkill] }),
    });
    const ctxPayload = await ctxResp.json();
    assert.match(ctxPayload.prompt, /Computer Use（电脑操控）执行规范/);

    const piResp = await fetch(`${controller.url}/api/pi/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        runId: "cu-skill-pi-run",
        apiBaseUrl: `http://127.0.0.1:${upstreamPort}/v1`,
        apiKey: "test-key",
        apiType: "chat-completions",
        enableTools: false,
        piSkillPaths: ["builtin:computer-use/SKILL.md"],
        request: {
          model: "test-model",
          messages: [{ role: "user", content: "测试内置电脑操控技能" }],
          stream: true,
        },
      }),
    });
    assert.equal(piResp.status, 200);
    await piResp.text();
    const systemPrompt = upstreamRequests[0].messages
      .filter((m) => m.role === "system")
      .map((m) => m.content)
      .join("\n");
    assert.match(systemPrompt, /<available_skills>/);
    assert.match(systemPrompt, /computer-use/);
  } finally {
    await controller.disposePiHost?.();
    await new Promise((resolvePromise) => controller.server.close(resolvePromise));
    await new Promise((resolvePromise) => upstream.close(resolvePromise));
    await rm(root, { recursive: true, force: true });
  }
});

test(
  "captures real Windows screen_info and screenshot (with desktopCapturer fallback in non-interactive sessions)",
  { skip: process.platform !== "win32" },
  async () => {
    const fakePng = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAE/wJ/l4eKXwAAAABJRU5ErkJggg==",
      "base64",
    );
    const fakeJpeg = Buffer.from([0xFF, 0xD8, 0xFF, 0xD9]);
    let fallbackUsed = false;
    const mockDesktopCapturer = {
      async getSources({ thumbnailSize }) {
        fallbackUsed = true;
        const makeImg = (w, h) => ({
          isEmpty: () => false,
          getSize: () => ({ width: w, height: h }),
          crop: (rect) => makeImg(rect.width, rect.height),
          resize: (opts) => makeImg(opts.width, opts.height),
          toPNG: () => fakePng,
          toJPEG: () => fakeJpeg,
        });
        return [{ id: "screen:0:0", thumbnail: makeImg(thumbnailSize.width, thumbnailSize.height) }];
      },
    };
    const manager = createComputerUseManager({ desktopCapturer: mockDesktopCapturer });
    try {
      const info = await manager.execute({ action: "screen_info" });
      assert.equal(info.ok, true);
      assert.ok(Array.isArray(info.displays) && info.displays.length >= 1);
      assert.ok(info.displays[0].coordinateSpace.width >= 320);

      // Exercise multi-sample PlayTrajectory + BlackCursorOverlay and restore exact cursor position
      const nudgeX = Math.min(info.displays[0].coordinateSpace.width - 1, info.cursor.x + 4);
      const movedNudge = await manager.execute({
        action: "move",
        x: nudgeX,
        y: info.cursor.y,
        displayId: info.cursor.displayId,
        durationMs: 60,
        delayMs: 0,
      });
      assert.equal(movedNudge.ok, true);
      const movedBack = await manager.execute({
        action: "move",
        x: info.cursor.x,
        y: info.cursor.y,
        displayId: info.cursor.displayId,
        durationMs: 60,
        delayMs: 0,
      });
      assert.equal(movedBack.ok, true);

      const shot = await manager.execute({ action: "screenshot" });
      assert.equal(shot.ok, true);
      assert.equal(shot.mimeType, "image/jpeg");
      const jpegBytes = Buffer.from(shot.content[1].data, "base64");
      assert.equal(jpegBytes[0], 0xFF);
      assert.equal(jpegBytes[1], 0xD8);

      const regionShot = await manager.execute({
        action: "screenshot",
        region: { x: 0, y: 0, width: 120, height: 90 },
      });
      assert.equal(regionShot.mimeType, "image/png");
      const pngBytes = Buffer.from(regionShot.content[1].data, "base64");
      assert.equal(pngBytes[0], 0x89);
      assert.equal(pngBytes[1], 0x50);
      assert.equal(typeof fallbackUsed, "boolean");

      const hidden = await manager.execute({ action: "hide_cursor" });
      assert.equal(hidden.ok, true);
      assert.equal(hidden.overlayVisible, false);
    } finally {
      manager.dispose();
    }
  },
);
