import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { startRengeServer } from "../server.mjs";
import {
  createCharacterCard,
  embedCharacterCardMetadataInPng,
  extractCharacterCardMetadataFromPng,
} from "../src/characterCardUtils.ts";

const root = await mkdtemp(join(tmpdir(), "renge-character-covers-"));
const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAE/wJ/l4eKXwAAAABJRU5ErkJggg==", "base64");
const inline = "data:image/png;base64," + image.toString("base64");
const legacy = createCharacterCard("旧卡");
const empty = createCharacterCard("无图卡");
let server, browser;
try {
  await writeFile(join(root, "app-data.json"), JSON.stringify({ version: 1, characterCards: [legacy, empty] }));
  server = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir: root });
  browser = await chromium.launch({ headless: true });
  const newPage = async () => {
    const page = await browser.newPage({ baseURL: server.url, viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(15000);
    return page;
  };
  const openGallery = async (page) => {
    await page.goto(server.url);
    await page.getByRole("button", { name: "打开角色卡管理", exact: true }).click();
    await page.locator(".character-gallery").waitFor();
  };
  const waitForCards = (page, matches) => page.waitForResponse((response) => {
    const request = response.request();
    if (!request.url().endsWith("/api/app-data") || request.method() !== "PATCH" || !response.ok()) return false;
    const cards = request.postDataJSON().data.characterCards;
    return cards && matches(cards);
  });
  const withAssets = (count) => (cards) =>
    cards.filter((card) => card.avatarDataUrl.startsWith("/api/app-data/assets/")).length === count;

  const first = await newPage();
  await first.route("**/seed", (route) => route.fulfill({ contentType: "text/html", body: "<title>Seed</title>" }));
  await first.goto(new URL("/seed", server.url).href);
  await first.evaluate((card) => new Promise((resolve, reject) => {
    const request = indexedDB.open("renge-character-cards", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("cards", { keyPath: "id" });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("cards", "readwrite");
      tx.objectStore("cards").put(card);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
  }), { ...legacy, name: "过期的缓存名称", avatarDataUrl: inline });
  await Promise.all([waitForCards(first, withAssets(1)), openGallery(first)]);

  const imported = embedCharacterCardMetadataInPng(image, { spec: "chara_card_v3", data: { name: "新卡" } });
  const saved = waitForCards(first, withAssets(2));
  await first.locator(".character-manager-actions input[type=file]").setInputFiles({
    name: "card.png", mimeType: "image/png", buffer: Buffer.from(imported),
  });
  await saved;
  await first.close();

  // Each browser.newPage() has a fresh profile with no IndexedDB or localStorage.
  const fresh = await newPage();
  await openGallery(fresh);
  const gallery = fresh.locator(".character-cover-card");
  const card = (name) => gallery.filter({ hasText: name });
  for (const name of ["旧卡", "新卡"]) {
    const img = card(name).locator("img");
    await img.evaluate((element) => element.decode());
    const url = await img.getAttribute("src");
    assert.match(url, /^\/api\/app-data\/assets\//);
    assert.deepEqual(await (await fresh.request.get(url)).body(), image);
  }
  assert.equal(await card("无图卡").getByTitle("查看原始封面").isDisabled(), true);
  await card("新卡").getByTitle("查看原始封面").click();
  await fresh.locator(".character-cover-preview-stage img").evaluate((element) => element.decode());
  await fresh.getByTitle("关闭原始封面").click();
  const download = fresh.waitForEvent("download");
  await card("新卡").getByTitle("导出 PNG").click();
  const bytes = [];
  for await (const part of await (await download).createReadStream()) bytes.push(part);
  assert.equal(extractCharacterCardMetadataFromPng(Buffer.concat(bytes)).data.name, "新卡");

  // If the image endpoint refuses a replacement, the app-data save must
  // include its bytes. No browser cache is available on the next launch.
  await fresh.route("**/api/app-data/assets", (route) => route.fulfill({ status: 413 }));
  await card("旧卡").getByTitle("编辑角色卡").click();
  const replacement = await fresh.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 4;
    canvas.height = 3;
    return canvas.toDataURL("image/png");
  });
  const fallbackSaved = waitForCards(fresh, (cards) =>
    cards.some((entry) => entry.id === legacy.id && entry.avatarDataUrl === replacement),
  );
  await fresh.locator(".character-avatar-editor input[type=file]").setInputFiles({
    name: "replacement.png", mimeType: "image/png", buffer: Buffer.from(replacement.split(",")[1], "base64"),
  });
  await fallbackSaved;
  await fresh.close();
  const restarted = await newPage();
  await openGallery(restarted);
  const restored = restarted.locator(".character-cover-card").filter({ hasText: "旧卡" }).locator("img");
  await restored.evaluate((img) => img.decode());
  assert.equal(await restored.evaluate((img) => img.naturalWidth), 4);
  console.log("Cover migration, PNG import/export, preview and replacement fallback survived fresh profiles.");
} finally {
  await browser?.close();
  if (server) await new Promise((resolve) => server.server.close(resolve));
  await rm(root, { recursive: true, force: true });
}
