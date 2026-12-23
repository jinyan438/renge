import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { startRengeServer } from "../server.mjs";

function startMockRewriteServer() {
  let callCount = 0;
  const server = createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      callCount += 1;
      let prompt = "";
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        prompt = body?.messages?.[0]?.content || "";
      } catch {
        prompt = "";
      }
      // First rewrite call is partial rewrite (uses native prompt + 原句【0.xxx】),
      // second rewrite call is full rewrite.
      const isFirstPartial = callCount === 1 && prompt.includes("【0.280】") && !prompt.includes("<target");
      const content = isFirstPartial
        ? [
            "她推门进了卧室，把钥匙轻轻放进玄关的木盘里。",
            "细雨轻敲玻璃，窗台渐渐泛起一层湿意。",
            "她攥紧袖口，指尖停在发凉的窗框上。",
          ].join("")
        : "雨声敲在窗台上，她合上书本望向楼下寂静的街灯，思绪逐渐清晰下来，决定明天一早就动身前往车站。";
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: "通读全文理清人物与视角，精简冗词，保留原意。" } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
      res.write("data: [DONE]\n\n");
      res.end();
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        url: `http://127.0.0.1:${addr.port}/v1`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

const scoreCache = new Map();
const mockJevManager = {
  getStatus: async () => ({
    ok: true,
    status: "ready",
    downloaded: true,
    modelDir: "",
    device: "mock",
    port: 0,
    pythonPath: "",
    error: "",
    uptimeMs: 100,
  }),
  start: async () => mockJevManager.getStatus(),
  stop: async () => {
    scoreCache.clear();
    return mockJevManager.getStatus();
  },
  dispose: async () => {},
  scoreUnitsDetailed: async (units) => {
    const scores = [];
    const reusedFlags = [];
    let reusedCount = 0;
    let computedCount = 0;
    for (const unit of units) {
      if (scoreCache.has(unit)) {
        scores.push(scoreCache.get(unit));
        reusedFlags.push(true);
        reusedCount += 1;
        continue;
      }
      let score = 0.08;
      if (unit.includes("雨点")) score = 0.28;
      else if (unit.includes("复杂情绪")) score = 0.62;
      scoreCache.set(unit, score);
      scores.push(score);
      reusedFlags.push(false);
      computedCount += 1;
    }
    return { scores, reusedCount, computedCount, reusedFlags };
  },
  scoreUnits: async (units) => (await mockJevManager.scoreUnitsDetailed(units)).scores,
};

const tempDir = await mkdtemp(join(tmpdir(), "renge-rewrite-browser-"));
const mockRewrite = await startMockRewriteServer();
const server = await startRengeServer({
  host: "127.0.0.1",
  port: 0,
  dataDir: tempDir,
  jevManager: mockJevManager,
});
let browser;
const pageErrors = [];

try {
  const now = new Date().toISOString();
  const sClean = "她推开木门走进卧室，随手把钥匙放在玄关的木盘里。";
  const sNormal = "窗外的雨点顺着玻璃慢慢滑落，留下一道细长的水痕。";
  const sCliche = "她心中涌起一阵难以言喻的复杂情绪，仿佛有什么正在悄然碎裂。";
  const originalProse = `${sClean}${sNormal}${sCliche}`;
  const statusBlock = "<StatusBlock>\n时间：22:00\n地点：卧室\n</StatusBlock>";
  const seed = {
    version: 1,
    chatMode: "roleplay",
    activeProviderId: "rewrite-prov",
    providers: [
      {
        id: "rewrite-prov",
        name: "改文测试渠道",
        apiType: "chat-completions",
        apiBaseUrl: mockRewrite.url,
        apiKey: "",
        modelId: "rewrite4-flash",
        models: ["rewrite4-flash", "rewrite3-shorter"],
        updatedAt: now,
      },
    ],
    fullTextRewriteSettings: {
      enabled: false,
      providerId: "",
      modelId: "",
      preset: "medium",
      useJev: false,
      protectionEnabled: true,
      customInstruction: "",
    },
    regexScripts: [
      {
        id: "hide-status-block",
        scriptName: "隐藏状态栏源码",
        findRegex: "/<StatusBlock>[\\s\\S]*?<\\/StatusBlock>/gi",
        replaceString: "",
        trimStrings: [],
        placement: [2],
        disabled: false,
        markdownOnly: true,
        promptOnly: false,
        runOnEdit: false,
        substituteRegex: 0,
        minDepth: null,
        maxDepth: null,
        sourceFormat: "sillytavern",
        sourceFileName: "",
        createdAt: now,
        updatedAt: now,
      },
    ],
    chatSessions: [
      {
        id: "rewrite-session",
        title: "全文重写测试会话",
        mode: "roleplay",
        workspaceKey: "default",
        workspaceName: "默认工作区",
        messages: [
          {
            id: "u1",
            role: "user",
            content: "继续写下去。",
            createdAt: now,
          },
          {
            id: "a1",
            role: "assistant",
            content: `${originalProse}\n${statusBlock}`,
            createdAt: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
      },
    ],
  };

  const putRes = await fetch(`${server.url}/api/app-data`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data: seed }),
  });
  assert.equal(putRes.ok, true);

  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (err) => pageErrors.push(err.message));

  await page.goto(server.url);

  // Open Settings -> LLM tab and configure 全文重写
  await page.getByRole("button", { name: "打开系统设置", exact: true }).click();
  await page.getByRole("button", { name: "LLM", exact: true }).click();

  const rewriteCard = page.locator(".full-text-rewrite-card");
  await rewriteCard.waitFor({ state: "visible" });
  await rewriteCard.getByLabel("改文模型供应商").selectOption("rewrite-prov");
  await rewriteCard.getByLabel("改文模型", { exact: true }).selectOption("rewrite4-flash");
  await rewriteCard.getByRole("tab", { name: "高温" }).click();

  // Verify enabled checkbox auto-turned on
  assert.equal(await rewriteCard.getByLabel("全文重写", { exact: true }).isChecked(), true);

  // Close settings window
  await page.getByRole("button", { name: "关闭设置窗口", exact: true }).click();

  // Open chat window, right-click assistant bubble, verify 打开改写 menu item
  await page.getByRole("button", { name: "打开Agent Chat", exact: true }).click();
  const assistantBubble = page.locator(".chat-message.assistant .chat-bubble").first();
  await assistantBubble.waitFor({ state: "visible" });
  await assistantBubble.click({ button: "right" });

  const menuButton = page.locator(".chat-message-menu").getByRole("button", { name: "打开改写", exact: true });
  await menuButton.waitFor({ state: "visible" });
  await menuButton.click();

  // Verify rewrite bar appears below bubble with expected buttons
  const rewriteBar = page.locator(".chat-rewrite-bar").first();
  await rewriteBar.waitFor({ state: "visible" });
  await rewriteBar.getByRole("button", { name: "打分", exact: true }).waitFor({ state: "visible" });
  await rewriteBar.getByRole("button", { name: "全文改写", exact: true }).waitFor({ state: "visible" });
  await rewriteBar.getByRole("button", { name: "局部改写", exact: true }).waitFor({ state: "visible" });
  await rewriteBar.getByRole("button", { name: "还原原文", exact: true }).waitFor({ state: "visible" });

  // Confirm display regex transformed the rendered bubble content
  const initialRenderedBubbleText = await assistantBubble.locator(".mes_text").textContent();
  assert.ok(initialRenderedBubbleText && !initialRenderedBubbleText.includes("时间：22:00"));

  // Click 打分 and verify tier buttons, stats, counts, and colored marks in bubble
  await rewriteBar.getByRole("button", { name: "打分", exact: true }).click();
  await rewriteBar.locator(".chat-rewrite-stats").waitFor({ state: "visible" });
  const statsText = await rewriteBar.locator(".chat-rewrite-stats").textContent();
  assert.ok(statsText && statsText.includes("3 句"));
  const tierCountsText = await rewriteBar.locator(".chat-rewrite-tier-counts").textContent();
  assert.equal(tierCountsText?.trim(), "干净 1 句 / 一般 1 句 / 八股 1 句");
  assert.equal(await rewriteBar.getByRole("button", { name: "还原原文", exact: true }).isDisabled(), false);

  const cleanTierBtn = rewriteBar.getByRole("button", { name: "< 0.20 · 干净", exact: true });
  const normalTierBtn = rewriteBar.getByRole("button", { name: "0.20–0.40 · 一般", exact: true });
  const clicheTierBtn = rewriteBar.getByRole("button", { name: "≥ 0.40 · 八股", exact: true });
  await cleanTierBtn.waitFor({ state: "visible" });
  await normalTierBtn.waitFor({ state: "visible" });
  await clicheTierBtn.waitFor({ state: "visible" });

  assert.equal(await assistantBubble.locator(".rewrite-score-mark.is-clean").count(), 1);
  assert.equal(await assistantBubble.locator(".rewrite-score-mark.is-normal").count(), 1);
  assert.equal(await assistantBubble.locator(".rewrite-score-mark.is-cliche").count(), 1);

  // Select multi-tier combination (一般 + 八股) and run 局部改写
  await normalTierBtn.click();
  await clicheTierBtn.click();
  await rewriteBar.getByRole("button", { name: "局部改写", exact: true }).click();

  await page.waitForFunction(() => {
    const bubble = document.querySelector(".chat-message.assistant .chat-bubble .mes_text");
    return Boolean(bubble && bubble.textContent && bubble.textContent.includes("细雨轻敲玻璃"));
  });

  const waitForSavedAssistant = async (predicate, description) => {
    const deadline = Date.now() + 5000;
    let lastPayload = null;
    let lastAssistant = null;
    while (Date.now() < deadline) {
      lastPayload = await (await fetch(`${server.url}/api/app-data`)).json();
      const session = lastPayload.data.chatSessions.find((s) => s.id === "rewrite-session");
      lastAssistant = session?.messages.find((m) => m.id === "a1") ?? null;
      if (lastAssistant && predicate(lastAssistant, lastPayload)) {
        return { appDataPayload: lastPayload, savedAssistant: lastAssistant };
      }
      await page.waitForTimeout(200);
    }
    throw new Error(`Timed out waiting for persisted state (${description}). Last content: ${JSON.stringify(lastAssistant?.content)}`);
  };

  let { savedAssistant } = await waitForSavedAssistant(
    (msg) => msg.content.includes("细雨轻敲玻璃，窗台渐渐泛起一层湿意。"),
    "partial rewrite",
  );
  assert.ok(savedAssistant.content.includes(sClean));
  assert.ok(savedAssistant.content.includes("细雨轻敲玻璃，窗台渐渐泛起一层湿意。"));
  assert.ok(savedAssistant.content.includes("她攥紧袖口，指尖停在发凉的窗框上。"));
  assert.ok(!savedAssistant.content.includes(sNormal));
  assert.ok(!savedAssistant.content.includes(sCliche));
  assert.ok(savedAssistant.content.includes(statusBlock));
  assert.ok(savedAssistant.reasoning?.includes("〔局部改写思维链〕"));
  assert.ok(savedAssistant.reasoning?.includes("通读全文理清人物与视角"));
  assert.ok(!savedAssistant.reasoning?.includes("<rewrite"));

  // Click 还原原文 and verify original prose is restored
  await rewriteBar.getByRole("button", { name: "还原原文", exact: true }).click();
  await page.waitForFunction(() => {
    const bubble = document.querySelector(".chat-message.assistant .chat-bubble .mes_text");
    return Boolean(bubble && bubble.textContent && bubble.textContent.includes("难以言喻的复杂情绪"));
  });
  ({ savedAssistant } = await waitForSavedAssistant(
    (msg) => msg.content === `${originalProse}\n${statusBlock}`,
    "restore original",
  ));
  assert.equal(savedAssistant.content, `${originalProse}\n${statusBlock}`);

  // Click 全文改写 and verify full rewrite replaces prose and preserves <StatusBlock>
  await rewriteBar.getByRole("button", { name: "全文改写", exact: true }).click();
  await page.waitForFunction(() => {
    const bubble = document.querySelector(".chat-message.assistant .chat-bubble .mes_text");
    return Boolean(bubble && bubble.textContent && bubble.textContent.includes("雨声敲在窗台上"));
  });

  // Verify persisted session message contains rewritten prose AND preserved <StatusBlock>
  const { appDataPayload } = await waitForSavedAssistant(
    (msg) => msg.content.includes("雨声敲在窗台上"),
    "full rewrite",
  );
  const savedSession = appDataPayload.data.chatSessions.find((s) => s.id === "rewrite-session");
  savedAssistant = savedSession.messages.find((m) => m.id === "a1");
  assert.ok(savedAssistant.content.includes("雨声敲在窗台上"));
  assert.ok(!savedAssistant.content.includes("难以言喻的复杂情绪"));
  assert.ok(savedAssistant.content.includes(statusBlock));
  assert.equal(appDataPayload.data.fullTextRewriteSettings.enabled, true);
  assert.equal(appDataPayload.data.fullTextRewriteSettings.providerId, "rewrite-prov");
  assert.equal(appDataPayload.data.fullTextRewriteSettings.modelId, "rewrite4-flash");
  assert.equal(appDataPayload.data.fullTextRewriteSettings.preset, "high");

  assert.deepEqual(pageErrors, []);
  console.log("fullTextRewriteBrowser.test.mjs passed");
} finally {
  if (browser) await browser.close();
  await new Promise((done) => server.server.close(done));
  await mockRewrite.close();
  await rm(tempDir, { recursive: true, force: true });
}
