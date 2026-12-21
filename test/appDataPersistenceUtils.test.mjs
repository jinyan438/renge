import assert from "node:assert/strict";
import test from "node:test";
import { createTavernSettingsStore } from "../src/tavernPersistenceUtils.ts";
import {
  areJsonValuesEqual,
  persistCharacterCardCovers,
  createPersistentReferenceBaseline,
  createShallowReferencePatch,
  hasMeaningfulPatchChanges,
} from "../src/appDataPersistenceUtils.ts";

test("Tavern settings retain their exported root across restore and repeated saves", () => {
  const store = createTavernSettingsStore({ __userscripts: { database: { model: "legacy" } } });
  const importedRoot = store.root;
  store.restore({ __userscripts: { database: { model: "restored" } } });
  assert.equal(store.root, importedRoot);
  assert.equal(importedRoot.__userscripts.database.model, "restored");
  importedRoot.__userscripts.database.model = "first";
  const first = store.capture();
  importedRoot.__userscripts.database.model = "second";
  const second = store.capture();
  assert.equal(first.__userscripts.database.model, "first");
  assert.equal(second.__userscripts.database.model, "second");
  assert.deepEqual(createTavernSettingsStore(JSON.parse(JSON.stringify(second))).root, second);
});

test("Tavern settings snapshots detect mutations and persist deletions", () => {
  const store = createTavernSettingsStore({ obsolete: true });
  const previous = { tavernExtensionSettings: store.snapshot() };
  delete store.root.obsolete;
  const current = { tavernExtensionSettings: store.capture() };
  assert.deepEqual(createShallowReferencePatch(current, previous), current);
  assert.deepEqual(current.tavernExtensionSettings, {});
});

test("creates a reference-based patch without unchanged large values", () => {
  const sessions = [{ id: "session-1" }];
  const cards = [{ id: "card-1" }];
  const previous = { sessions, cards, activeId: "first", updatedAt: "old" };
  const current = { sessions, cards, activeId: "second", updatedAt: "new" };

  assert.deepEqual(createShallowReferencePatch(current, previous), {
    activeId: "second",
    updatedAt: "new",
  });
});

test("omits fields that are persisted in a separate store", () => {
  const current = {
    cards: [{ id: "card-1", avatar: "large" }],
    sessions: [{ id: "session-1" }],
  };

  assert.deepEqual(
    createShallowReferencePatch(current, null, new Set(["cards"])),
    { sessions: current.sessions },
  );
});

test("builds a loaded-data baseline while leaving migrations dirty", () => {
  const sessions = [{ id: "session-1" }];
  const settings = { theme: "dark" };
  const current = { sessions, settings, missingOnServer: true, updatedAt: "new" };
  const baseline = createPersistentReferenceBaseline(
    current,
    {
      sessions: [{ id: "session-1" }],
      settings: { theme: "dark" },
      updatedAt: "new",
    },
    new Set(["sessions"]),
  );

  assert.deepEqual(baseline, { settings, updatedAt: "new" });
  assert.deepEqual(createShallowReferencePatch(current, baseline), {
    sessions,
    missingOnServer: true,
  });
});

test("compares normalized JSON values without requiring shared references", () => {
  assert.equal(
    areJsonValuesEqual(
      { nested: [{ id: "one", enabled: true }] },
      { nested: [{ id: "one", enabled: true }] },
    ),
    true,
  );
  assert.equal(
    areJsonValuesEqual(
      { nested: [{ id: "one", enabled: true }] },
      { nested: [{ id: "one", enabled: false }] },
    ),
    false,
  );
  assert.equal(
    areJsonValuesEqual(
      { nested: { optional: undefined }, values: [undefined, Number.NaN] },
      { nested: {}, values: [null, null] },
    ),
    true,
  );
  assert.equal(areJsonValuesEqual(new Array(1), [null]), true);
});

test("ignores timestamp-only patches but keeps real changes", () => {
  const ignored = new Set(["updatedAt"]);
  assert.equal(hasMeaningfulPatchChanges({ updatedAt: "new" }, ignored), false);
  assert.equal(
    hasMeaningfulPatchChanges({ updatedAt: "new", activeId: "changed" }, ignored),
    true,
  );
});

test("promotes a legacy IndexedDB cover into the disk patch without changing the live card", async (t) => {
  const source = "data:image/png;base64,AAAA";
  const url = "/api/app-data/assets/cover.png";
  const card = { id: "card", avatarDataUrl: source, nickname: "original" };
  const unchanged = { id: "other", avatarDataUrl: "/api/app-data/assets/other.png" };
  const empty = { id: "empty", avatarDataUrl: "" };
  const current = { characterCards: [card, unchanged, empty] };
  const disk = { characterCards: [{ ...card, avatarDataUrl: "" }, unchanged, empty] };
  const baseline = createPersistentReferenceBaseline(current, disk);
  const patch = createShallowReferencePatch(current, baseline);
  assert.equal(patch.characterCards, current.characterCards);

  const cache = new Map();
  const uploads = [];
  t.mock.method(globalThis, "fetch", async (path, init) => {
    uploads.push([path, JSON.parse(init.body).dataUrl]);
    return Response.json({ url });
  });
  const saved = await persistCharacterCardCovers(patch.characterCards, cache);
  assert.deepEqual(saved, [{ ...card, avatarDataUrl: url }, unchanged, empty]);
  assert.equal(card.avatarDataUrl, source);
  const renamed = { ...card, nickname: "edited" };
  assert.deepEqual(await persistCharacterCardCovers([renamed], cache), [{ ...renamed, avatarDataUrl: url }]);
  assert.deepEqual(uploads, [["/api/app-data/assets", source]]);
  await persistCharacterCardCovers([{ ...card, avatarDataUrl: "data:image/png;base64,BBBB" }], cache);
  assert.equal(uploads.length, 2, "a replacement cover is uploaded even when the ID stays the same");
  await persistCharacterCardCovers([], cache);
  assert.equal(cache.size, 0);
});

test("keeps the full cover on disk when image persistence fails or returns an invalid URL", async (t) => {
  const cards = [{ id: "card", avatarDataUrl: "data:image/png;base64,AAAA" }];
  const cache = new Map();
  const responses = [
    () => { throw new Error("offline"); },
    () => new Response(null, { status: 413 }),
    () => Response.json({ url: "https://example.com/cover.png" }),
    () => Response.json({ url: "/api/app-data/assets/cover.png" }),
  ];
  t.mock.method(globalThis, "fetch", async () => responses.shift()());
  for (let index = 0; index < 3; index++) {
    assert.deepEqual(await persistCharacterCardCovers(cards, cache), cards);
    assert.equal(cache.size, 0, "a failed save can be retried");
  }
  const [saved] = await persistCharacterCardCovers(cards, cache);
  assert.equal(saved.avatarDataUrl, "/api/app-data/assets/cover.png");
});
