import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { startRengeServer } from "../server.mjs";
import {
  DEFAULT_REWRITE3_INSTRUCTION,
  DEFAULT_REWRITE4_INSTRUCTION,
  resolveRewriteInstruction,
} from "../rewrite/instructions.mjs";
import { planReply } from "../rewrite/protection.mjs";
import { isHeading, segmentLines, splitSentences } from "../rewrite/sentences.mjs";
import { buildMarked, splitBodyChunks, splitUnits } from "../rewrite/splitter.mjs";
import { runFullTextRewrite, streamRewriteCall } from "../rewrite/pipeline.mjs";
import {
  DEFAULT_FULL_TEXT_REWRITE_SETTINGS,
  normalizeFullTextRewriteSettings,
  resolveFullTextRewriteTarget,
} from "../src/fullTextRewriteSettings.ts";

function startMockServer(handler) {
  const server = createServer(handler);
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        server,
        url: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function writeSse(res, chunks) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  });
  for (const chunk of chunks) {
    if (typeof chunk === "string") res.write(`data: ${chunk}\n\n`);
    else res.write(`data: ${JSON.stringify(chunk)}\n\n`);
  }
  res.end();
}

test("sentences & splitter match SENT_RULES=3", () => {
  assert.deepEqual(
    splitSentences("“你别走。”她说，声音很轻。窗外在下雨。"),
    ["“你别走。”她说，声音很轻。", "窗外在下雨。"],
  );
  assert.equal(isHeading("第一章：启程"), true);
  assert.equal(isHeading("12"), true);
  assert.equal(isHeading("枪响。"), false);

  const units = segmentLines([
    "第一章：开端",
    "哦。",
    "到了。",
    "她推开房门，走廊里一片漆黑。",
    "只有尽头那盏灯还在闪个不停。",
  ]);
  assert.equal(units.length, 2);
  assert.equal(units[0].text, "哦。到了。她推开房门，走廊里一片漆黑。");
  assert.equal(units[1].text, "只有尽头那盏灯还在闪个不停。");
  assert.equal(units[0].para, 1);

  const prose = "她推开厚重的木门，冷风立刻灌了进来。\n窗外的雨越下越大，街灯把石板路映得发亮。";
  const proseUnits = splitUnits(prose);
  assert.equal(proseUnits.length, 2);
  const marked = buildMarked(prose, [0.42, null]);
  assert.equal(
    marked,
    "她推开厚重的木门，冷风立刻灌了进来。【0.420】\n窗外的雨越下越大，街灯把石板路映得发亮。【NA】",
  );

  const chunks = splitBodyChunks("甲".repeat(40) + "\n" + "乙".repeat(40), 50);
  assert.equal(chunks.length, 2);
});

test("instructions resolve rewrite4, rewrite3, and custom", () => {
  assert.equal(resolveRewriteInstruction("rewrite4-flash", ""), DEFAULT_REWRITE4_INSTRUCTION);
  assert.equal(resolveRewriteInstruction("rewrite3-shorter", ""), DEFAULT_REWRITE3_INSTRUCTION);
  assert.equal(resolveRewriteInstruction("custom-model", "请改写：\r\n"), "请改写：\n\n");
});

test("protection preserves StatusBlock, UpdateVariable, HTML, fences, options, and allows short pure prose", () => {
  const shortPlan = planReply("风吹过窗台，铃铛轻响了一声。");
  assert.equal(shortPlan.skipped, false);
  assert.equal(shortPlan.hasProtectedStructure, false);
  assert.equal(shortPlan.parts.length, 1);
  assert.equal(shortPlan.parts[0].kind, "prose");

  const statusText = [
    "<maintext>",
    "夜色沉沉压在屋檐上，窗外的雨丝被风吹得斜斜打在玻璃上，发出细密而连续的轻响，她在桌前停下笔，抬头看了一眼墙上那只走得很慢的老式挂钟。",
    "</maintext>",
    "<StatusBlock>",
    "时间：23:15",
    "地点：书房",
    "</StatusBlock>",
    "```json",
    '{"mood":"calm"}',
    "```",
    "<UpdateVariable>",
    "affection += 1",
    "</UpdateVariable>",
    "<div>状态卡片</div>",
  ].join("\n");
  const plan = planReply(statusText);
  assert.equal(plan.skipped, false);
  assert.equal(plan.hasProtectedStructure, true);
  assert.equal(plan.parts.map((p) => p.text).join(""), statusText);
  const keepJoined = plan.parts.filter((p) => p.kind === "keep").map((p) => p.text).join("\n");
  assert.ok(keepJoined.includes("<StatusBlock>"));
  assert.ok(keepJoined.includes("{\"mood\":\"calm\"}"));
  assert.ok(keepJoined.includes("<UpdateVariable>"));
  assert.ok(keepJoined.includes("<div>状态卡片</div>"));
  assert.ok(keepJoined.includes("<maintext>"));
  assert.ok(keepJoined.includes("</maintext>"));

  const withOptions = [
    "她合上日记本，站起身走到阳台边，远处的灯火在雾气里晕成一团昏黄的光斑，夜风吹乱了她额前的碎发，让她忍不住打了个寒颤，于是又把外套往肩上拢了拢。",
    "",
    "选项：",
    "A. 关窗回屋",
    "B. 继续吹风",
  ].join("\n");
  const optPlan = planReply(withOptions);
  assert.equal(optPlan.skipped, false);
  assert.ok(optPlan.parts.some((p) => p.kind === "keep" && p.text.includes("A. 关窗回屋")));
});

test("streamRewriteCall parses <think>...</think>, reasoning_content, responses API, and retries 400", async () => {
  const seenPayloads = [];
  const mockChat = await startMockServer(async (req, res) => {
    const body = await readJsonBody(req);
    seenPayloads.push(body);
    if (seenPayloads.length === 1 && "min_p" in body) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "unsupported param min_p" }));
      return;
    }
    if (body.model === "cot-inline") {
      writeSse(res, [
        { choices: [{ delta: { content: "<thi" } }] },
        { choices: [{ delta: { content: "nk>先分析人物" } }] },
        { choices: [{ delta: { content: "关系。</th" } }] },
        { choices: [{ delta: { content: "ink>\n改写后的" } }] },
        { choices: [{ delta: { content: "正文。" } }] },
        "[DONE]",
      ]);
      return;
    }
    writeSse(res, [
      { choices: [{ delta: { reasoning_content: "逐段分析。" } }] },
      { choices: [{ delta: { content: "干净的新正文。" } }] },
      "[DONE]",
    ]);
  });

  const mockResponses = await startMockServer(async (_req, res) => {
    writeSse(res, [
      { type: "response.reasoning_summary_text.delta", delta: "思考摘要。" },
      { type: "response.output_text.delta", delta: "Responses 改写正文。" },
      { type: "response.completed" },
    ]);
  });

  try {
    let cot1 = "";
    const body1 = await streamRewriteCall({
      prompt: "test",
      apiBaseUrl: `${mockChat.url}/v1`,
      modelId: "cot-inline",
      preset: "low",
      onReasoning: (d) => { cot1 += d; },
    });
    assert.equal(seenPayloads.length, 2);
    assert.equal("min_p" in seenPayloads[0], true);
    assert.equal("min_p" in seenPayloads[1], false);
    assert.equal(cot1, "先分析人物关系。");
    assert.equal(body1, "改写后的正文。");

    let cot2 = "";
    const body2 = await streamRewriteCall({
      prompt: "test",
      apiBaseUrl: `${mockChat.url}/v1`,
      modelId: "split-reasoning",
      preset: "high",
      onReasoning: (d) => { cot2 += d; },
    });
    assert.equal(cot2, "逐段分析。");
    assert.equal(body2, "干净的新正文。");

    let cot3 = "";
    const body3 = await streamRewriteCall({
      prompt: "test",
      apiBaseUrl: `${mockResponses.url}/v1`,
      apiType: "responses",
      modelId: "resp-model",
      preset: "medium",
      onReasoning: (d) => { cot3 += d; },
    });
    assert.equal(cot3, "思考摘要。");
    assert.equal(body3, "Responses 改写正文。");
  } finally {
    await mockChat.close();
    await mockResponses.close();
  }
});

test("runFullTextRewrite preserves protected blocks byte-for-byte and degrades gracefully when JEV fails", async () => {
  let receivedPrompt = "";
  const mockRewrite = await startMockServer(async (req, res) => {
    const body = await readJsonBody(req);
    receivedPrompt = body.messages[0].content;
    writeSse(res, [
      { choices: [{ delta: { content: "<think>分析中</think>\n重写后的新段落，节奏更紧，人物动作也更自然了。" } }] },
      "[DONE]",
    ]);
  });

  try {
    const input = [
      "她慢慢地走过走廊，目光落在冰冷的地面上，心中涌起一股说不清的复杂情绪，仿佛有什么东西正在悄悄碎裂开来，连呼吸都变得格外沉重而缓慢。",
      "<StatusBlock>",
      "HP: 100/100",
      "Location: Hallway",
      "</StatusBlock>",
    ].join("\n");

    const events = [];
    const result = await runFullTextRewrite({
      text: input,
      provider: { apiBaseUrl: `${mockRewrite.url}/v1`, apiKey: "", apiType: "chat-completions" },
      modelId: "rewrite4-flash",
      useJev: true,
      protectionEnabled: true,
      jevManager: {
        scoreUnits: async (units) => units.map(() => 0.777),
      },
      onEvent: (evt) => events.push(evt),
    });

    assert.ok(receivedPrompt.includes("【0.777】"));
    assert.ok(!receivedPrompt.includes("<StatusBlock>"));
    assert.ok(result.content.includes("重写后的新段落，节奏更紧，人物动作也更自然了。"));
    assert.ok(result.content.endsWith("<StatusBlock>\nHP: 100/100\nLocation: Hallway\n</StatusBlock>"));
    assert.equal(result.reasoning, "分析中");
    assert.equal(result.stats.jevFallback, false);

    // Graceful degradation when JEV throws
    receivedPrompt = "";
    const degradedEvents = [];
    const degraded = await runFullTextRewrite({
      text: "她推开门走进客厅，屋里静得出奇，连钟摆走动的声音都听得清清楚楚。",
      provider: { apiBaseUrl: `${mockRewrite.url}/v1`, apiKey: "", apiType: "chat-completions" },
      modelId: "rewrite4-flash",
      useJev: true,
      protectionEnabled: true,
      jevManager: {
        scoreUnits: async () => { throw new Error("jev offline"); },
      },
      onEvent: (evt) => degradedEvents.push(evt),
    });
    assert.ok(receivedPrompt.includes("【NA】"));
    assert.equal(degraded.stats.jevFallback, true);
    assert.ok(degradedEvents.some((e) => e.type === "warning"));
  } finally {
    await mockRewrite.close();
  }
});

test("fullTextRewriteSettings normalizes and resolves targets", () => {
  const normalized = normalizeFullTextRewriteSettings({
    enabled: true,
    providerId: " p1 ",
    modelId: " ",
    preset: "invalid",
    useJev: false,
    protectionEnabled: true,
  });
  assert.deepEqual(normalized, {
    ...DEFAULT_FULL_TEXT_REWRITE_SETTINGS,
    enabled: true,
    providerId: "p1",
    modelId: "",
    preset: "medium",
    useJev: false,
    protectionEnabled: true,
  });

  const resolved = resolveFullTextRewriteTarget(normalized, [
    {
      id: "p1",
      name: "Test",
      apiType: "chat-completions",
      apiBaseUrl: "http://127.0.0.1:8080/v1",
      apiKey: "",
      modelId: "default-model",
      models: ["default-model", "m2"],
    },
  ]);
  assert.equal(resolved.ready, true);
  assert.equal(resolved.modelId, "default-model");
});

test("server routes expose /api/rewrite/jev/status and /api/rewrite/stream", async () => {
  const tempDir = await mkdtemp(join(tmpdir(), "renge-rewrite-server-"));
  const mockRewrite = await startMockServer(async (_req, res) => {
    writeSse(res, [
      { choices: [{ delta: { reasoning_content: "检查节奏。" } }] },
      { choices: [{ delta: { content: "服务端流式改写完成。" } }] },
      "[DONE]",
    ]);
  });
  const rengeServer = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir: tempDir });
  try {
    const statusRes = await fetch(`${rengeServer.url}/api/rewrite/jev/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.status, "stopped");
    assert.equal(typeof statusJson.downloaded, "boolean");

    const streamRes = await fetch(`${rengeServer.url}/api/rewrite/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        apiBaseUrl: `${mockRewrite.url}/v1`,
        apiKey: "",
        apiType: "chat-completions",
        modelId: "rewrite4-flash",
        text: "窗外下着细雨，灯光在玻璃上晕开一片柔和的光。",
        useJev: false,
        protectionEnabled: true,
      }),
    });
    assert.equal(streamRes.status, 200);
    const raw = await streamRes.text();
    assert.ok(raw.includes("\"type\":\"done\""));
    assert.ok(raw.includes("服务端流式改写完成。"));
  } finally {
    await new Promise((done) => rengeServer.server.close(done));
    await mockRewrite.close();
    await rm(tempDir, { recursive: true, force: true });
  }
});
