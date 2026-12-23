import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { startRengeServer } from "../server.mjs";

// Use the built app with a private data directory. No real provider requests.
const root = await mkdtemp(join(tmpdir(), "renge-settings-layout-"));
let server, browser;
try {
  server = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir: join(root, "data") });
  const provider = id => ({
    id, name: id.repeat(8), apiBaseUrl: "https://example.invalid/v1", apiType: "chat-completions",
    apiKey: "fixture", modelId: "test-model", models: ["test-model"], updatedAt: new Date().toISOString(),
  });
  const seed = {
    version: 1, providers: [provider("alpha"), provider("beta")], activeProviderId: "alpha",
    contextCompressionSettings: {
      enabled: true,
      modelLimits: ["first", "second", "third"].map(id => ({ id, modelId: id, maxContextTokens: 128000 })),
    },
    activeChatPresetId: "preset", chatPresets: [{
      id: "preset", name: "多语言预设".repeat(12),
      prompts: ["开场", "写作指导"].map((name, i) => ({
        identifier: `prompt-${i}`, name, enabled: i === 0, content: "场景描写", role: "system",
      })),
    }],
  };
  const response = await fetch(`${server.url}/api/app-data`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: seed }),
  });
  assert.equal(response.ok, true);
  browser = await chromium.launch({ headless: true });
  const errors = [];
  for (const width of [2560, 1440, 768, 390, 320]) {
    const mobile = width < 630;
    const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: mobile, isMobile: mobile });
    page.setDefaultTimeout(8000);
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(server.url);
    const button = name => page.getByRole("button", { name, exact: true });
    await button("打开系统设置").click();
    const pane = page.locator(".settings-content");
    const nav = page.locator(".settings-nav");
    const openTab = async name => {
      if (await button("打开菜单").isVisible()) await button("打开菜单").click();
      await nav.getByRole("button", { name, exact: true }).click();
    };
    const tabs = await nav.locator(".settings-tab").allTextContents();
    assert.equal(tabs.length, 13);
    const shell = page.locator(".settings-window-shell");
    const checkWidth = async name => {
      const widths = await shell.evaluate(windowEl => {
        const body = windowEl.querySelector(".settings-window-body");
        const pane = body.querySelector(".settings-content");
        const panel = pane.querySelector(":scope > :is(.provider-editor-page,.section-block,.settings-grid,.preset-editor,.data-backup-page)");
        return [windowEl.clientWidth, body.offsetWidth, pane.clientWidth, panel.offsetWidth];
      });
      assert.equal(widths[0], widths[1], `${name} window body`);
      assert.equal(widths[2], widths[3], `${name} settings panel`);
    };
    if (width === 2560) {
      await openTab("LLM");
      await checkWidth("floating");
      await button("最大化设置窗口").click();
      assert.ok(await shell.evaluate(el => el.clientWidth > 2500));
    }
    for (const name of tabs) {
      await openTab(name.trim());
      await checkWidth(`${width}px ${name}`);
      const overflow = await pane.evaluate(node => {
        const elements = [node, ...node.querySelectorAll(".topbar, .topbar-actions, .settings-heading-copy, .section-block, .settings-grid, .provider-section-list, .preset-prompt-list, .preset-prompt-editor")];
        return elements.filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1).map(el => el.className);
      });
      assert.deepEqual(overflow, [], `${width}px ${name}`);
    }
    if (width === 2560) {
      await openTab("LLM");
      const rows = pane.locator(".context-compression-limit-row");
      const sameLine = () => rows.evaluateAll(els => els[0].offsetTop === els[1].offsetTop);
      assert.ok(await sameLine());
      await button("还原设置窗口").click();
      const edge = await shell.locator('[data-resize-direction="e"]').boundingBox();
      await page.mouse.move(edge.x + 4, edge.y + 100);
      await page.mouse.down();
      for (const delta of [-1300, -400]) {
        await page.mouse.move(edge.x + 4 + delta, edge.y + 100, { steps: 6 });
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
        await checkWidth(`resize ${delta}`);
        assert.equal(await sameLine(), delta === -400);
      }
      await page.mouse.up();
    }
    await openTab("供应商渠道");
    await button("切换供应商").click();
    await page.getByRole("searchbox", { name: "搜索供应商" }).fill("beta");
    await page.locator(".settings-choice").click();
    assert.equal(await pane.getByPlaceholder("例如：OpenAI Compatible").inputValue(), seed.providers[1].name);
    await button("渠道操作").click();
    await button("删除供应商").click();
    await button("取消").click();
    assert.equal(await pane.getByPlaceholder("例如：OpenAI Compatible").inputValue(), seed.providers[1].name);
    await openTab("预设");
    const list = pane.getByRole("list", { name: "提示词模块" });
    const editor = pane.locator(".preset-prompt-editor");
    assert.equal(await editor.isVisible(), !mobile);
    await page.getByRole("searchbox", { name: "搜索模块" }).fill("写作");
    assert.equal(await list.getByRole("listitem").count(), 1);
    assert.ok(await button("拖动排序 写作指导").isDisabled());
    await button("写作指导").click();
    assert.ok(await editor.isVisible());
    assert.equal(await list.isVisible(), !mobile);
    await button("专注编辑").click();
    const content = editor.getByRole("textbox", { name: "提示词内容" });
    await content.fill("示例");
    await button("插入变量").click();
    await button("{{user}}").click();
    assert.equal(await content.inputValue(), "示例{{user}}");
    await button("退出专注编辑").click();
    if (mobile) await button("模块列表").click();
    assert.ok(await list.isVisible());
    await openTab("个性化");
    await button("深色").click();
    await openTab("LLM");
    assert.equal(await pane.evaluate(el => getComputedStyle(el).colorScheme), "dark");
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log("Settings passed: 13 tabs at 5 widths, maximize and resize, navigation, picker, cancellation, module search, focus mode, variables and theme.");
} finally {
  await browser?.close();
  server?.server.closeAllConnections();
  if (server) await new Promise(resolve => server.server.close(resolve));
  assert.ok(root.startsWith(join(tmpdir(), "renge-settings-layout-")));
  await rm(root, { recursive: true, force: true });
}
