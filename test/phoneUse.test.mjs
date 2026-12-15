import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPhoneUsePrompt, executePhoneUseTool, finishPhoneUse, formatPhoneUseSummary,
  getPhoneUseStatus, getPhoneUseTools, installPhoneUseBridge,
} from "../src/phoneUseRuntime.ts";
import { parseToolProgressContent } from "../src/chatToolProgressUtils.ts";

test("phone actions need a trusted top-level channel and both permissions", async t => {
  const messages = [];
  const port = { postMessage: data => messages.push(JSON.parse(data)) };
  const deliver = message => port.onmessage({ target: port, data: JSON.stringify(message) });
  const handlers = {};
  const host = { RengeAndroidNative: {}, setTimeout, clearTimeout, addEventListener(name, fn) { handlers[name] = fn; } };
  globalThis.window = host;
  t.after(() => { delete globalThis.window; });
  installPhoneUseBridge(host);
  assert.equal(handlers.message, undefined);
  host.top = host;
  installPhoneUseBridge(host);
  const event = { data: "renge-phone-use", ports: [port], source: null, isTrusted: true };
  handlers.message({ ...event, isTrusted: false });
  handlers.message({ ...event, source: host });
  assert.equal(getPhoneUseStatus(), null);
  assert.deepEqual(getPhoneUseTools(true, true), []);
  assert.deepEqual(messages, []);
  handlers.message(event);
  assert.deepEqual(messages.pop(), { type: "status" });
  const status = { type: "status", accessibility: true, notifications: true, screenshot: true };
  for (const permission of ["accessibility", "notifications"]) {
    deliver({ ...status, [permission]: false });
    assert.deepEqual(getPhoneUseTools(true, true), []);
    assert.equal(buildPhoneUsePrompt(true, true), "");
  }
  deliver({ ...status, screenshot: false });
  assert.doesNotMatch(buildPhoneUsePrompt(true, true), /phone_screenshot/);
  deliver(status);
  assert.deepEqual(getPhoneUseTools(false, true), []);
  assert.ok(getPhoneUseTools(true, false).every(tool => tool.function.name !== "phone_screenshot"));
  assert.equal(getPhoneUseTools(true, true).length, 9);
  assert.match(buildPhoneUsePrompt(true, true), /phone_screenshot/);

  const a = new AbortController(), b = new AbortController();
  const stops = [];
  const call = (signal, args = "{}") => executePhoneUseTool("phone_snapshot", args, signal, reason => stops.push(reason));
  const pending = call(a.signal, '{"run":"spoof","tool":"phone_key"}');
  const first = messages.at(-1);
  assert.notEqual(first.run, "spoof");
  assert.equal(first.tool, "phone_snapshot");
  await assert.rejects(call(b.signal), /正在执行/);
  finishPhoneUse(b.signal);
  deliver({ id: "unrelated", result: {} });
  deliver({ id: first.id, result: { summary: "observed" } });
  assert.deepEqual(await pending, { summary: "observed" });
  const next = call(a.signal);
  assert.equal(messages.at(-1).run, first.run);
  deliver({ type: "stopped", run: first.run, error: "用户已停止手机操控" });
  await assert.rejects(next, { name: "AbortError" });
  assert.deepEqual(stops, ["用户已停止手机操控"]);
  await assert.rejects(call(a.signal), /不可用/);
  const nextRun = call(b.signal);
  const second = messages.at(-1);
  assert.notEqual(first.run, second.run);
  deliver({ type: "stopped", run: first.run });
  assert.equal(stops.length, 1);
  b.abort();
  await assert.rejects(nextRun, { name: "AbortError" });
  assert.deepEqual(messages.at(-1), { type: "finish", run: second.run });
});

test("timeline matches phone actions and results without echoing text input", () => {
  assert.equal(formatPhoneUseSummary("phone_type", { text: "private" }), "7 个字符");
  const action = parseToolProgressContent("点击手机屏幕：(10, 15)");
  const result = parseToolProgressContent("手机操作完成：点击手机屏幕\n已点击");
  assert.equal(action.variant, "action");
  assert.equal(action.title, result.title);
  assert.equal(result.variant, "success");
});
