import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRengeServer } from "../server.mjs";
import { emptyPocketState, makePocketContact, pocketStorageKey } from "../src/pocketPhoneState.ts";
import { makePocketGroup } from "../src/pocketPhoneGroup.ts";
import { filterPocketConversationHistory } from "../src/pocketPhoneContext.ts";
import {
  capturePocketPendingRevisions,
  clearPocketPendingRevisions,
  clearPocketSessionStorage,
  hydratePocketSessionStates,
  readPocketSessionState,
  setPocketPersistentStoreReady,
  writePocketSessionState,
} from "../src/pocketPhoneStorage.ts";
import {
  abortPocketTask,
  abortPocketTasksForOwnerSwitch,
  clearPocketPhoneRuntimeSession,
  getPocketGroupRoundProgress,
  hasActivePocketTasks,
  runPocketTask,
  setPocketGroupRoundProgress,
} from "../src/pocketPhoneRuntime.ts";

function installMockLocalStorage(options = {}) {
  const store = new Map();
  const previous = globalThis.localStorage;
  const mock = {
    get length() { return store.size; },
    key(index) { return Array.from(store.keys())[index] ?? null; },
    getItem(key) { return store.has(key) ? store.get(key) : null; },
    setItem(key, value) {
      if (options.throwOnSet) throw new Error("QuotaExceededError");
      store.set(key, String(value));
    },
    removeItem(key) { store.delete(key); },
    clear() { store.clear(); },
  };
  Object.defineProperty(globalThis, "localStorage", { value: mock, configurable: true, writable: true });
  return {
    store,
    restore() {
      if (previous === undefined) delete globalThis.localStorage;
      else Object.defineProperty(globalThis, "localStorage", { value: previous, configurable: true, writable: true });
    },
  };
}

test("POST /api/app-data/assets persists pocket images as binary assets and rejects invalid payloads", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "renge-pocket-assets-"));
  const dataDir = join(root, "data");
  const controller = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir });
  t.after(async () => {
    await new Promise(resolve => controller.server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });

  const pngBytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const dataUrl = `data:image/png;base64,${pngBytes.toString("base64")}`;

  const upload = await fetch(`${controller.url}/api/app-data/assets`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dataUrl }),
  });
  assert.equal(upload.status, 200);
  const payload = await upload.json();
  assert.match(payload.url, /^\/api\/app-data\/assets\/pocket-[a-f0-9]+\.png$/);

  const fetched = await fetch(`${controller.url}${payload.url}`);
  assert.equal(fetched.status, 200);
  assert.equal(fetched.headers.get("content-type"), "image/png");
  const fetchedBytes = Buffer.from(await fetched.arrayBuffer());
  assert.deepEqual(fetchedBytes, pngBytes);

  const invalid = await fetch(`${controller.url}/api/app-data/assets`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ dataUrl: "data:text/plain;base64,aGVsbG8=" }),
  });
  assert.equal(invalid.status, 400);
});

test("storage bridge syncs authoritative RengeAppData, protects pending local writes, and suppresses quota warnings when persistent store is ready", (t) => {
  const ls = installMockLocalStorage();
  t.after(() => {
    clearPocketSessionStorage("sess-a");
    clearPocketSessionStorage("sess-b");
    setPocketPersistentStoreReady(false);
    ls.restore();
  });

  const serverContact = makePocketContact({ name: "云端好友", personality: "来自服务端", greeting: "" });
  const serverPhone = { ...emptyPocketState(), contacts: [serverContact] };
  const legacyContact = makePocketContact({ name: "本地旧好友", personality: "来自本地", greeting: "" });
  const legacyPhone = { ...emptyPocketState(), contacts: [legacyContact] };
  ls.store.set(pocketStorageKey("sess-b"), JSON.stringify(legacyPhone));

  const { migratedPhones } = hydratePocketSessionStates(
    [{ id: "sess-a", pocketPhone: serverPhone }, { id: "sess-b" }],
    true,
  );
  assert.equal(readPocketSessionState("sess-a").contacts[0].name, "云端好友");
  assert.equal(migratedPhones.get("sess-b")?.contacts[0].name, "本地旧好友");

  // Pending local edit survives a simulated reload with stale server data until flushed.
  const updatedPhone = { ...serverPhone, contacts: [] };
  const warn = writePocketSessionState("sess-a", updatedPhone);
  assert.equal(warn, "");
  const captured = capturePocketPendingRevisions();

  const { migratedPhones: afterStaleReload } = hydratePocketSessionStates(
    [{ id: "sess-a", pocketPhone: serverPhone }],
    true,
  );
  assert.equal(readPocketSessionState("sess-a").contacts.length, 0);
  assert.equal(afterStaleReload.get("sess-a")?.contacts.length, 0);

  // Once persistent save succeeds and clears pending revisions, server copy becomes authoritative again.
  clearPocketPendingRevisions(captured);
  hydratePocketSessionStates([{ id: "sess-a", pocketPhone: serverPhone }], true);
  assert.equal(readPocketSessionState("sess-a").contacts[0].name, "云端好友");

  // LocalStorage quota failure does not trigger a storage warning when server persistent store is ready.
  ls.restore();
  const fullLs = installMockLocalStorage({ throwOnSet: true });
  t.after(() => fullLs.restore());
  setPocketPersistentStoreReady(true);
  assert.equal(writePocketSessionState("sess-a", updatedPhone), "");
  assert.equal(readPocketSessionState("sess-a").contacts.length, 0);
});

test("filterPocketConversationHistory enforces code-level epistemic isolation and sliding-window budget", () => {
  const alice = makePocketContact({ name: "爱丽丝", personality: "开朗", greeting: "" });
  const bob = makePocketContact({ name: "鲍勃", personality: "冷静", greeting: "" });
  const charlie = makePocketContact({ name: "查理", personality: "神秘", greeting: "" });
  const groupAB = makePocketGroup("双人小群", [alice, bob]);
  const groupBC = makePocketGroup("鲍勃查理群", [bob, charlie]);
  const state = { ...emptyPocketState(), contacts: [alice, bob, charlie], groups: [groupAB, groupBC] };

  const messages = [
    { id: "m-main", role: "assistant", content: "主线剧情：大家都在客厅。", createdAt: "2026-01-01T10:00:00Z" },
    {
      id: "m-alice-chat",
      role: "user",
      source: "wechat",
      content: "爱丽丝你好",
      createdAt: "2026-01-01T10:01:00Z",
      extra: { pocketPhone: { contactId: alice.id, messageId: "a1", contactName: "爱丽丝", contactAvatar: "", userName: "我" } },
    },
    {
      id: "m-alice-inner",
      role: "assistant",
      source: "wechat",
      content: "爱丽丝自己的内心独白",
      createdAt: "2026-01-01T10:01:30Z",
      extra: { pocketPhone: { contactId: alice.id, messageId: "inner:a1", contactName: "爱丽丝", contactAvatar: "", userName: "我", kind: "inner-monologue", speakerId: alice.id } },
    },
    {
      id: "m-bob-chat",
      role: "user",
      source: "wechat",
      content: "鲍勃的私密单聊消息",
      createdAt: "2026-01-01T10:02:00Z",
      extra: { pocketPhone: { contactId: bob.id, messageId: "b1", contactName: "鲍勃", contactAvatar: "", userName: "我" } },
    },
    {
      id: "m-bob-inner",
      role: "assistant",
      source: "wechat",
      content: "鲍勃的私密内心独白",
      createdAt: "2026-01-01T10:02:30Z",
      extra: { pocketPhone: { contactId: bob.id, messageId: "inner:b1", contactName: "鲍勃", contactAvatar: "", userName: "我", kind: "inner-monologue", speakerId: bob.id } },
    },
    {
      id: "m-bob-note",
      role: "assistant",
      source: "notes",
      content: "鲍勃的私密便签",
      createdAt: "2026-01-01T10:03:00Z",
      extra: { pocketPhone: { contactId: `notes:${bob.id}`, messageId: "n1", contactName: "鲍勃", contactAvatar: "", userName: "我", app: "notes", phoneOwnerId: bob.id } },
    },
    {
      id: "m-group-ab",
      role: "assistant",
      source: "wechat",
      content: "爱丽丝和鲍勃所在群的消息",
      createdAt: "2026-01-01T10:04:00Z",
      extra: { pocketPhone: { contactId: groupAB.id, messageId: "gab1", contactName: "鲍勃", contactAvatar: "", userName: "我", groupName: groupAB.name, speakerId: bob.id } },
    },
    {
      id: "m-group-bc",
      role: "assistant",
      source: "wechat",
      content: "爱丽丝不在的群消息",
      createdAt: "2026-01-01T10:05:00Z",
      extra: { pocketPhone: { contactId: groupBC.id, messageId: "gbc1", contactName: "查理", contactAvatar: "", userName: "我", groupName: groupBC.name, speakerId: charlie.id } },
    },
  ];

  const filtered = filterPocketConversationHistory(messages, alice, { state });
  const ids = filtered.map(item => item.id);
  assert.ok(ids.includes("m-main"));
  assert.ok(ids.includes("m-alice-chat"));
  assert.ok(ids.includes("m-alice-inner"));
  assert.ok(ids.includes("m-group-ab"));
  assert.equal(ids.includes("m-bob-chat"), false);
  assert.equal(ids.includes("m-bob-inner"), false);
  assert.equal(ids.includes("m-bob-note"), false);
  assert.equal(ids.includes("m-group-bc"), false);

  // Sliding window budget keeps latest calendar jump and bounds background messages.
  const longHistory = [
    { id: "cal-1", role: "user", source: "calendar", content: "当前剧情时间：2026年5月1日 09:00", createdAt: "2026-01-01T09:00:00Z" },
    ...Array.from({ length: 30 }, (_, i) => ({
      id: `bg-${i}`,
      role: "assistant",
      content: `主线长文本 ${i} ${"x".repeat(400)}`,
      createdAt: `2026-01-01T10:${String(i).padStart(2, "0")}:00Z`,
    })),
  ];
  const budgeted = filterPocketConversationHistory(longHistory, alice, {
    state,
    maxBackgroundMessages: 15,
    maxBackgroundChars: 5000,
  });
  assert.ok(budgeted.some(item => item.id === "cal-1"), "latest calendar jump is preserved");
  assert.ok(budgeted.length <= 16, "background messages obey sliding window budget");
  assert.ok(budgeted.some(item => item.id === "bg-29"), "newest background message is retained");
});

test("session-scoped background runtime manages concurrent tasks, owner switches, group round resume, and session cleanup", async () => {
  const sessionId = "runtime-test-session";
  clearPocketPhoneRuntimeSession(sessionId);

  let resolveChat;
  let resolveXhs;
  const chatStarted = runPocketTask(sessionId, "contact-1", { ownerId: "" }, async ({ signal }) => {
    await new Promise(resolve => {
      resolveChat = resolve;
      signal.addEventListener("abort", resolve, { once: true });
    });
  });
  const xhsStarted = runPocketTask(sessionId, "xhs:generate", {}, async ({ signal }) => {
    await new Promise(resolve => {
      resolveXhs = resolve;
      signal.addEventListener("abort", resolve, { once: true });
    });
  });
  assert.equal(chatStarted, true);
  assert.equal(xhsStarted, true);
  assert.equal(runPocketTask(sessionId, "contact-1", {}, async () => {}), false);
  assert.equal(hasActivePocketTasks(sessionId), true);

  // Owner switch aborts chat tasks but preserves independent xhs tasks.
  abortPocketTasksForOwnerSwitch(sessionId);
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(hasActivePocketTasks(sessionId), true);

  // Group round progress tracks incremental member completion.
  setPocketGroupRoundProgress(sessionId, "group-1", {
    anchorMessageId: "msg-1",
    completedMemberIds: ["m1"],
    hadReply: true,
  });
  assert.deepEqual(getPocketGroupRoundProgress(sessionId, "group-1"), {
    anchorMessageId: "msg-1",
    completedMemberIds: ["m1"],
    hadReply: true,
  });

  abortPocketTask(sessionId, "xhs:generate");
  resolveChat?.();
  resolveXhs?.();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(hasActivePocketTasks(sessionId), false);

  clearPocketPhoneRuntimeSession(sessionId);
  assert.equal(getPocketGroupRoundProgress(sessionId, "group-1"), undefined);
});
