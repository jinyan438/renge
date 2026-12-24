import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createElement, isValidElement } from "react";
import { startRengeServer } from "../server.mjs";
import { alignRewrittenToOriginalUnits } from "../rewrite/alignment.mjs";
import { createJevManager, isModelDownloaded } from "../rewrite/jevManager.mjs";
import {
  classifyScoreTier,
  DEFAULT_PARTIAL_REWRITE3_INSTRUCTION,
  DEFAULT_PARTIAL_REWRITE4_INSTRUCTION,
  DEFAULT_REWRITE3_INSTRUCTION,
  DEFAULT_REWRITE4_INSTRUCTION,
  resolvePartialRewriteInstruction,
  resolveRewriteInstruction,
} from "../rewrite/instructions.mjs";
import { planReply } from "../rewrite/protection.mjs";
import {
  isHeading,
  segmentLines,
  segmentLinesWithSpans,
  splitSentences,
} from "../rewrite/sentences.mjs";
import {
  buildMarked,
  splitBodyChunks,
  splitUnits,
  splitUnitsWithSpans,
} from "../rewrite/splitter.mjs";
import {
  parsePartialRewriteOutput,
  runFullTextRewrite,
  runPartialTextRewrite,
  scoreReplyText,
  streamRewriteCall,
} from "../rewrite/pipeline.mjs";
import {
  DEFAULT_FULL_TEXT_REWRITE_SETTINGS,
  normalizeFullTextRewriteSettings,
  resolveFullTextRewriteTarget,
} from "../src/fullTextRewriteSettings.ts";
import {
  advanceScoreHighlightUnitIndex,
  applyScoreHighlightsToReactNode,
  countSelectedRewriteUnits,
  formatRewriteScoreStats,
  formatRewriteTierCounts,
  toggleRewriteTier,
} from "../src/bubbleRewriteUtils.ts";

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

  const p4 = resolvePartialRewriteInstruction("rewrite4-flash", "");
  assert.equal(p4, DEFAULT_PARTIAL_REWRITE4_INSTRUCTION);
  assert.ok(p4.includes("通读全文后先理清出场人物、性别代词、视角与核心设定"));
  assert.ok(p4.includes("分析要自然透彻"));

  const p3 = resolvePartialRewriteInstruction("rewrite3-shorter", "");
  assert.equal(p3, DEFAULT_PARTIAL_REWRITE3_INSTRUCTION);
  assert.ok(p3.includes("不要markdown"));

  const pCustom = resolvePartialRewriteInstruction("rewrite4-flash", "语言更冷峻。");
  assert.ok(pCustom.includes("附加风格要求：\n语言更冷峻。"));
  assert.equal((pCustom.match(/原文：/g) || []).length, 1);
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

test("segmentLinesWithSpans preserves exact offsets with CRLF, merged short sentences, and headings", () => {
  const sample = [
    "第一章：开端",
    "哦。",
    "到了。",
    "她推开房门，走廊里一片漆黑。",
    "只有尽头那盏灯还在闪个不停。",
    "  第二句前有缩进，但她还是停了下来。  ",
  ].join("\r\n");

  const withSpans = segmentLinesWithSpans(sample);
  const plain = segmentLines(sample.split("\n"));
  assert.equal(withSpans.length, plain.length);
  for (let i = 0; i < withSpans.length; i += 1) {
    assert.equal(withSpans[i].text, plain[i].text);
    assert.equal(withSpans[i].para, plain[i].para);
    assert.ok(withSpans[i].start >= 0 && withSpans[i].end > withSpans[i].start);
    if (i > 0) assert.ok(withSpans[i].start >= withSpans[i - 1].end);
    const raw = sample.slice(withSpans[i].start, withSpans[i].end);
    assert.ok(raw.startsWith("哦。") || raw.startsWith("只有") || raw.startsWith("第二句"));
    assert.equal(raw.replace(/\s+/g, ""), withSpans[i].text.replace(/\s+/g, ""));
  }

  const singleLineMixed = "序章。她推开门走了进去，屋内安静得出奇。";
  const mixedUnits = splitUnitsWithSpans(singleLineMixed);
  assert.equal(mixedUnits.length, 1);
  assert.equal(singleLineMixed.slice(mixedUnits[0].start, mixedUnits[0].end), "她推开门走了进去，屋内安静得出奇。");
});

test("classifyScoreTier, scoreReplyText, parsePartialRewriteOutput, and runPartialTextRewrite", async () => {
  assert.equal(classifyScoreTier(0.05), "clean");
  assert.equal(classifyScoreTier(0.1999), "clean");
  assert.equal(classifyScoreTier(0.2), "normal");
  assert.equal(classifyScoreTier(0.3999), "normal");
  assert.equal(classifyScoreTier(0.4), "cliche");
  assert.equal(classifyScoreTier(0.95), "cliche");
  assert.equal(classifyScoreTier(null), "na");
  assert.equal(classifyScoreTier(Number.NaN), "na");

  const parsed1 = parsePartialRewriteOutput(
    '<rewrite id="1">新句一。【0.123】</rewrite>\n<rewrite id="2">新句二。</rewrite>',
    [1, 2],
  );
  assert.equal(parsed1.get(1), "新句一。");
  assert.equal(parsed1.get(2), "新句二。");

  const parsedFallbackTag = parsePartialRewriteOutput(
    '<target id="1">来自 target 标签的改写。</target>',
    [1],
  );
  assert.equal(parsedFallbackTag.get(1), "来自 target 标签的改写。");

  const parsedPlain = parsePartialRewriteOutput("单独一条纯文本改写。", [1]);
  assert.equal(parsedPlain.get(1), "单独一条纯文本改写。");

  const parsedAfterThink = parsePartialRewriteOutput(
    '<think>草稿 <rewrite id="1">错误草稿。</rewrite></think>\n<rewrite id="1">最终定稿。</rewrite>',
    [1],
  );
  assert.equal(parsedAfterThink.get(1), "最终定稿。");

  const sClean = "她推开木门，屋里飘着淡淡的茶香。";
  const sNormal = "窗外的雨丝顺着玻璃缓缓滑落，留下一道道细痕。";
  const sCliche = "她眼中闪过一丝不易察觉的复杂情绪，仿佛有什么正在悄然碎裂。";
  const statusBlock = "<StatusBlock>\n时间：22:00\n地点：书房\n</StatusBlock>";
  const fullText = `${sClean}${sNormal}${sCliche}\n${statusBlock}`;

  const mockJev = {
    scoreUnitsDetailed: async (units) => {
      assert.equal(units.length, 3);
      return {
        scores: [0.08, 0.28, 0.62],
        reusedCount: 1,
        computedCount: 2,
        reusedFlags: [true, false, false],
      };
    },
    scoreUnits: async () => [0.08, 0.28, 0.62],
  };

  const scored = await scoreReplyText({
    text: fullText,
    protectionEnabled: true,
    jevManager: mockJev,
  });
  assert.equal(scored.summary.total, 3);
  assert.equal(scored.summary.clean, 1);
  assert.equal(scored.summary.normal, 1);
  assert.equal(scored.summary.cliche, 1);
  assert.equal(scored.summary.reused, 1);
  assert.equal(scored.summary.computed, 2);
  assert.ok(!scored.units.some((u) => u.rawText.includes("StatusBlock")));

  const seenPrompts = [];
  const mockRewrite = await startMockServer(async (req, res) => {
    const body = await readJsonBody(req);
    const prompt = body.messages[0].content;
    seenPrompts.push(prompt);
    const rewrittenAll = [
      "她推开房门，屋里飘着一股淡茶香。",
      "窗外细雨沿着玻璃滑下，拖出细长的水迹。",
      "她眼底掠过一丝难以察觉的波动，整个人都僵了一下。",
    ].join("");
    writeSse(res, [
      { choices: [{ delta: { content: `<think>先通读全文理清人物与视角，再逐句分析每个句子的 AI 腔与改法。</think>\n${rewrittenAll}` } }] },
      "[DONE]",
    ]);
  });

  try {
    // Multi-tier combination: normal + cliche
    const res1 = await runPartialTextRewrite({
      text: fullText,
      provider: { apiBaseUrl: `${mockRewrite.url}/v1`, apiKey: "", apiType: "chat-completions" },
      modelId: "rewrite4-flash",
      selectedTiers: ["normal", "cliche"],
      scoredUnits: scored.units,
      jevManager: mockJev,
    });
    assert.ok(seenPrompts[0].startsWith(DEFAULT_REWRITE4_INSTRUCTION));
    assert.ok(!seenPrompts[0].includes("<target"));
    assert.ok(seenPrompts[0].includes(`${sClean}【0.080】`));
    assert.ok(seenPrompts[0].includes(`${sNormal}【0.280】`));
    assert.ok(seenPrompts[0].includes(`${sCliche}【0.620】`));
    assert.ok(res1.reasoning.includes("先通读全文理清人物与视角"));
    assert.ok(res1.content.startsWith(sClean));
    assert.ok(res1.content.includes("窗外细雨沿着玻璃滑下，拖出细长的水迹。"));
    assert.ok(res1.content.includes("她眼底掠过一丝难以察觉的波动，整个人都僵了一下。"));
    assert.ok(!res1.content.includes(sNormal));
    assert.ok(!res1.content.includes(sCliche));
    assert.ok(res1.content.endsWith(statusBlock));
    assert.equal(res1.stats.mode, "partial");
    assert.equal(res1.stats.replacedUnits, 2);

    // Single tier combination: clean
    const res2 = await runPartialTextRewrite({
      text: fullText,
      provider: { apiBaseUrl: `${mockRewrite.url}/v1`, apiKey: "", apiType: "chat-completions" },
      modelId: "rewrite4-flash",
      selectedTiers: ["clean"],
      scoredUnits: scored.units,
      jevManager: mockJev,
    });
    assert.ok(res2.content.startsWith("她推开房门，屋里飘着一股淡茶香。"));
    assert.ok(res2.content.includes(sNormal));
    assert.ok(res2.content.includes(sCliche));
    assert.ok(res2.content.endsWith(statusBlock));
  } finally {
    await mockRewrite.close();
  }
});

test("alignRewrittenToOriginalUnits handles 1:1 dialogue anchors, 1:2 splits, 2:1 merges, and mixed merges", () => {
  // 1. 1:1 multi-paragraph with dialogue anchor
  const origPara = [
    "刚石动了动有些发麻的左臂，准备把这小子搭在自己身上的腿挪开。",
    "胸口前的脑袋立刻不安分地蹭了两下，商洛迷迷糊糊地皱起眉头，闭着眼睛把刚石的腰抱得更紧了些。",
    "“别乱动……再睡五分钟……”",
  ];
  const origUnits1 = origPara.map((text, idx) => ({
    index: idx,
    partIndex: 0,
    para: idx,
    start: origPara.slice(0, idx).join("\n\n").length + (idx > 0 ? 2 : 0),
    end: origPara.slice(0, idx).join("\n\n").length + (idx > 0 ? 2 : 0) + text.length,
    text,
    rawText: text,
  }));
  const rewText1 = [
    "刚石试着活动发麻的左臂，想把压在身上的腿拨到旁边。",
    "胸前的脑袋马上不满地蹭了两下，商洛迷糊蹙眉，闭着眼反倒搂得更紧。",
    "“别闹……再睡五分钟……”",
  ].join("\n\n");
  const a1 = alignRewrittenToOriginalUnits(origUnits1, rewText1, new Set([1]));
  assert.equal(a1.alignedTargetCount, 1);
  assert.equal(a1.replacements.length, 1);
  assert.equal(a1.replacements[0].start, origUnits1[1].start);
  assert.equal(a1.replacements[0].end, origUnits1[1].end);
  assert.equal(a1.replacements[0].replacement, "胸前的脑袋马上不满地蹭了两下，商洛迷糊蹙眉，闭着眼反倒搂得更紧。");

  // 2. 1:2 sentence split
  const uSplit = [
    { index: 0, partIndex: 0, para: 0, start: 0, end: 18, text: "她推开门走进客厅，放下钥匙。", rawText: "她推开门走进客厅，放下钥匙。" },
    { index: 1, partIndex: 0, para: 0, start: 18, end: 52, text: "窗外的雨势越来越大，雷声在远方低低滚过，灯影在墙面剧烈晃动起来。", rawText: "窗外的雨势越来越大，雷声在远方低低滚过，灯影在墙面剧烈晃动起来。" },
  ];
  const rSplit = "她推门进了客厅，把钥匙放上桌面。外头雨越下越大。远处传来闷雷，墙上灯影跟着摇晃。";
  const aSplit = alignRewrittenToOriginalUnits(uSplit, rSplit, new Set([1]));
  assert.equal(aSplit.alignedTargetCount, 1);
  assert.equal(aSplit.replacements.length, 1);
  assert.equal(aSplit.replacements[0].start, 18);
  assert.equal(aSplit.replacements[0].replacement, "外头雨越下越大。远处传来闷雷，墙上灯影跟着摇晃。");

  // 3. 2:1 merge of two adjacent selected sentences
  const uMerge = [
    { index: 0, partIndex: 0, para: 0, start: 0, end: 14, text: "雨停之后空气变得格外湿凉。", rawText: "雨停之后空气变得格外湿凉。" },
    { index: 1, partIndex: 0, para: 0, start: 14, end: 29, text: "路边的石板路映着昏黄的路灯。", rawText: "路边的石板路映着昏黄的路灯。" },
    { index: 2, partIndex: 0, para: 0, start: 29, end: 42, text: "她拉紧外套继续往前走。", rawText: "她拉紧外套继续往前走。" },
  ];
  const rMerge = "雨歇后风里带着湿冷，石板路上泛着路灯的昏黄微光。她拢好外套继续朝前走去。";
  const aMerge = alignRewrittenToOriginalUnits(uMerge, rMerge, new Set([0, 1]));
  assert.equal(aMerge.alignedTargetCount, 2);
  assert.equal(aMerge.replacements.length, 1);
  assert.equal(aMerge.replacements[0].start, 0);
  assert.equal(aMerge.replacements[0].end, 29);
  assert.equal(aMerge.replacements[0].replacement, "雨歇后风里带着湿冷，石板路上泛着路灯的昏黄微光。");

  // 4. 2:1 mixed merge (unselected + selected) must split clauses and not duplicate unselected sentence
  const aMixed = alignRewrittenToOriginalUnits(uMerge, rMerge, new Set([1]));
  assert.equal(aMixed.replacements.length, 1);
  assert.equal(aMixed.replacements[0].start, 14);
  assert.equal(aMixed.replacements[0].end, 29);
  assert.ok(!aMixed.replacements[0].replacement.includes("雨歇后"));
  assert.ok(aMixed.replacements[0].replacement.includes("石板路上泛着路灯的昏黄微光"));
});

test("streamRewriteCall separates reasoning cleanly with stopReasoningBeforeTag and onReasoningReset", async () => {
  const mockServer = await startMockServer(async (req, res) => {
    const body = await readJsonBody(req);
    const mode = body.model;
    if (mode === "direct-rewrite-tag") {
      writeSse(res, [
        { choices: [{ delta: { content: '<rewrite id="1">直' } }] },
        { choices: [{ delta: { content: '接输出。</rewrite>' } }] },
        "[DONE]",
      ]);
      return;
    }
    if (mode === "inline-analysis-then-tag") {
      writeSse(res, [
        { choices: [{ delta: { content: "先理清人物与视角，再分析第一句的 AI 腔。" } }] },
        { choices: [{ delta: { content: "\n\n<rew" } }] },
        { choices: [{ delta: { content: 'rite id="1">分析后的新句子。</rewrite>' } }] },
        "[DONE]",
      ]);
      return;
    }
    if (mode === "think-with-example-tag") {
      writeSse(res, [
        { choices: [{ delta: { content: '<think>讨论 <rewrite id="1"> 例子</th' } }] },
        { choices: [{ delta: { content: 'ink>\n<rewrite id="1">最终句。</rewrite>' } }] },
        "[DONE]",
      ]);
      return;
    }
    writeSse(res, [
      { choices: [{ delta: { content: "这是一段" } }] },
      { choices: [{ delta: { content: "没有思维链标记的普通长文本回复，确保会触发流式缓冲与重置回调。" } }] },
      "[DONE]",
    ]);
  });

  try {
    // 1. Direct <rewrite> without <think> -> empty reasoning, clean body
    let r1 = "";
    const b1 = await streamRewriteCall({
      prompt: "test",
      apiBaseUrl: `${mockServer.url}/v1`,
      modelId: "direct-rewrite-tag",
      stopReasoningBeforeTag: "<rewrite",
      onReasoning: (d) => { r1 += d; },
    });
    assert.equal(r1, "");
    assert.equal(b1, '<rewrite id="1">直接输出。</rewrite>');

    // 2. Inline analysis + \n<rewrite> without </think> -> analysis in reasoning, tag in body
    let r2 = "";
    const b2 = await streamRewriteCall({
      prompt: "test",
      apiBaseUrl: `${mockServer.url}/v1`,
      modelId: "inline-analysis-then-tag",
      stopReasoningBeforeTag: "<rewrite",
      onReasoning: (d) => { r2 += d; },
    });
    assert.equal(r2, "先理清人物与视角，再分析第一句的 AI 腔。");
    assert.ok(!r2.includes("<rewrite"));
    assert.equal(b2, '<rewrite id="1">分析后的新句子。</rewrite>');

    // 3. <think> containing <rewrite> example + </think> -> full think in reasoning, final tag in body
    let r3 = "";
    const b3 = await streamRewriteCall({
      prompt: "test",
      apiBaseUrl: `${mockServer.url}/v1`,
      modelId: "think-with-example-tag",
      stopReasoningBeforeTag: "<rewrite",
      onReasoning: (d) => { r3 += d; },
    });
    assert.equal(r3, '讨论 <rewrite id="1"> 例子');
    assert.equal(b3, '<rewrite id="1">最终句。</rewrite>');

    // 4. Plain response without </think> or stop tag -> onReasoningReset clears false reasoning
    let r4 = "";
    let resetCalled = 0;
    const b4 = await streamRewriteCall({
      prompt: "test",
      apiBaseUrl: `${mockServer.url}/v1`,
      modelId: "plain-no-think",
      onReasoning: (d) => { r4 += d; },
      onReasoningReset: () => {
        resetCalled += 1;
        r4 = "";
      },
    });
    assert.ok(resetCalled > 0);
    assert.equal(r4, "");
    assert.equal(b4, "这是一段没有思维链标记的普通长文本回复，确保会触发流式缓冲与重置回调。");
  } finally {
    await mockServer.close();
  }
});

test("server routes expose POST /api/rewrite/score and partial /api/rewrite/stream", async () => {
  const tempDir = await mkdtemp(join(tmpdir(), "renge-rewrite-partial-server-"));
  const sClean = "她轻轻合上笔记本，抬头望向窗外静谧的夜空，晚风从微敞的窗缝吹进来，带着淡淡的草木清香。";
  const sCliche = "她心中涌起一阵说不清道不明的复杂情绪，仿佛有什么正在悄然碎裂。";
  const statusBlock = "<StatusBlock>\n心情：平静\n</StatusBlock>";
  const fullText = `${sClean}${sCliche}\n${statusBlock}`;

  const mockJev = {
    getStatus: async () => ({ ok: true, status: "ready", downloaded: true, error: "" }),
    scoreUnitsDetailed: async (units) => ({
      scores: units.map((u) => (u.includes("复杂情绪") ? 0.65 : 0.09)),
      reusedCount: 0,
      computedCount: units.length,
      reusedFlags: units.map(() => false),
    }),
    scoreUnits: async (units) => units.map((u) => (u.includes("复杂情绪") ? 0.65 : 0.09)),
    dispose: async () => {},
  };

  const mockRewrite = await startMockServer(async (_req, res) => {
    const content = `${sClean}她沉默了一瞬，指尖微微收紧。`;
    writeSse(res, [
      { choices: [{ delta: { reasoning_content: "通读全文后，第二句 AI 腔较重，改为具体动作。" } }] },
      { choices: [{ delta: { content } }] },
      "[DONE]",
    ]);
  });

  const rengeServer = await startRengeServer({
    host: "127.0.0.1",
    port: 0,
    dataDir: tempDir,
    jevManager: mockJev,
  });
  try {
    const scoreRes = await fetch(`${rengeServer.url}/api/rewrite/score`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: fullText, protectionEnabled: true }),
    });
    assert.equal(scoreRes.status, 200);
    const scoreJson = await scoreRes.json();
    assert.equal(scoreJson.summary.total, 2);
    assert.equal(scoreJson.summary.clean, 1);
    assert.equal(scoreJson.summary.cliche, 1);

    const streamRes = await fetch(`${rengeServer.url}/api/rewrite/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "partial",
        apiBaseUrl: `${mockRewrite.url}/v1`,
        apiKey: "",
        apiType: "chat-completions",
        modelId: "rewrite4-flash",
        text: fullText,
        selectedTiers: ["cliche"],
        scoredUnits: scoreJson.units,
      }),
    });
    assert.equal(streamRes.status, 200);
    const raw = await streamRes.text();
    assert.ok(raw.includes("\"type\":\"done\""));
    const doneLine = raw
      .split(/\r?\n/)
      .find((line) => line.startsWith("data:") && line.includes("\"type\":\"done\""));
    const doneEvt = JSON.parse(doneLine.slice(5).trim());
    assert.equal(doneEvt.content, `${sClean}她沉默了一瞬，指尖微微收紧。\n${statusBlock}`);
  } finally {
    await new Promise((done) => rengeServer.server.close(done));
    await mockRewrite.close();
    await rm(tempDir, { recursive: true, force: true });
  }
});

test("bubbleRewriteUtils toggles tiers, formats stats, and highlights React trees safely", () => {
  let selected = toggleRewriteTier([], "cliche");
  assert.deepEqual(selected, ["cliche"]);
  selected = toggleRewriteTier(selected, "clean");
  assert.deepEqual(selected, ["clean", "cliche"]);
  selected = toggleRewriteTier(selected, "cliche");
  assert.deepEqual(selected, ["clean"]);

  const summary = {
    total: 45,
    clean: 35,
    normal: 8,
    cliche: 2,
    na: 0,
    reused: 1,
    computed: 44,
    meanScore: 0.127,
    elapsedMs: 1276,
  };
  assert.equal(formatRewriteScoreStats(summary), "45 句 · 复用 1 句、新算 44 句 · 均分 0.127 · 1276 ms");
  assert.equal(formatRewriteTierCounts(summary), "干净 35 句 / 一般 8 句 / 八股 2 句");

  const units = [
    {
      index: 0,
      partIndex: 0,
      para: 0,
      start: 0,
      end: 12,
      text: "她推开木门走了进来。",
      rawText: "她推开木门走了进来。",
      score: 0.08,
      tier: "clean",
    },
    {
      index: 1,
      partIndex: 0,
      para: 0,
      start: 12,
      end: 26,
      text: "眼中闪过一丝**复杂**情绪。",
      rawText: "眼中闪过一丝**复杂**情绪。",
      score: 0.62,
      tier: "cliche",
    },
  ];
  assert.equal(countSelectedRewriteUnits(units, ["clean", "cliche"]), 2);
  assert.equal(countSelectedRewriteUnits(units, ["normal"]), 0);

  const tree = createElement(
    "p",
    { className: "chat-text-part" },
    "她推开木门走了进来。眼中闪过一丝",
    createElement("strong", null, "复杂"),
    "情绪。",
    createElement("code", null, "ignore_code()"),
  );
  const highlighted = applyScoreHighlightsToReactNode(tree, units, ["cliche"]);
  const marks = [];
  const walk = (node) => {
    if (!node) return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (isValidElement(node)) {
      if (node.type === "mark") {
        marks.push({ className: node.props.className, tier: node.props["data-rewrite-tier"], text: node.props.children });
        return;
      }
      walk(node.props.children);
    }
  };
  walk(highlighted);
  assert.ok(marks.some((m) => m.tier === "clean" && m.className.includes("is-dimmed")));
  assert.ok(marks.some((m) => m.tier === "cliche" && m.className.includes("is-selected") && m.text === "复杂"));
  assert.ok(!marks.some((m) => String(m.text).includes("ignore_code")));
});

test("主神空间 greeting scores all prose paragraphs including {{user}} and short sandwiched segments", async () => {
  const greeting = [
    "不知昏过去了多久，仿佛做了一场漫长的梦，梦里全是跑不完的客户、加班到半夜的方案，还有老板那张写满“福报996”的脸。",
    "",
    "意识回笼的瞬间，{{user}}猛地睁开双眼。",
    "",
    "正胡思乱想间，光球表面凭空浮现出一行行黑色文字，像极了电脑里的宋体字：",
    "",
    "【欢迎{{user}}，来自编号CN-4419世界的幸存者，{{user}}。】",
    "",
    "【{{user}}是此空间当前唯一的绑定者。】",
    "",
    "【检测到绑定者首次进入，初始福利已发放。】",
    "",
    "【恭喜{{user}}获得：空间币 x 10000】",
    "",
    "{{setvar::coins::10000}}",
    "<StatusBlock>",
    "空间币：10000",
    "</StatusBlock>",
  ].join("\n");

  const seenUnits = [];
  const scored = await scoreReplyText({
    text: greeting,
    protectionEnabled: true,
    userNickname: "林风",
    jevManager: {
      scoreUnitsDetailed: async (units) => {
        seenUnits.push(...units);
        return {
          scores: units.map(() => 0.12),
          reusedCount: 0,
          computedCount: units.length,
          reusedFlags: units.map(() => false),
        };
      },
      scoreUnits: async (units) => units.map(() => 0.12),
    },
  });

  // All 7 prose paragraphs must be scored; setvar macro and StatusBlock must be excluded
  assert.equal(scored.units.length, 7);
  assert.ok(seenUnits.some((u) => u.includes("不知昏过去了多久") && u.includes("福报996")));
  assert.ok(seenUnits.some((u) => u.includes("意识回笼的瞬间，林风猛地睁开双眼。")));
  assert.ok(seenUnits.some((u) => u.includes("正胡思乱想间")));
  assert.ok(seenUnits.some((u) => u.includes("【欢迎林风，来自编号CN-4419世界的幸存者，林风。】")));
  assert.ok(seenUnits.some((u) => u.includes("【林风是此空间当前唯一的绑定者。】")));
  assert.ok(seenUnits.some((u) => u.includes("【检测到绑定者首次进入，初始福利已发放。】")));
  assert.ok(seenUnits.some((u) => u.includes("【恭喜林风获得：空间币 x 10000】")));
  assert.ok(!seenUnits.some((u) => u.includes("{{user}}")));
  assert.ok(!seenUnits.some((u) => u.includes("setvar")));
  assert.ok(!seenUnits.some((u) => u.includes("StatusBlock")));

  // Raw unit spans still point verbatim to original source containing {{user}}
  for (const unit of scored.units) {
    assert.equal(greeting.slice(unit.start, unit.end), unit.rawText);
  }
  assert.ok(scored.units.some((u) => u.rawText.includes("{{user}}")));

  // Rendered React tree with {{user}} -> 林风 highlights all 7 prose paragraphs
  const renderedParagraphs = [
    "不知昏过去了多久，仿佛做了一场漫长的梦，梦里全是跑不完的客户、加班到半夜的方案，还有老板那张写满“福报996”的脸。",
    "意识回笼的瞬间，林风猛地睁开双眼。",
    "正胡思乱想间，光球表面凭空浮现出一行行黑色文字，像极了电脑里的宋体字：",
    "【欢迎林风，来自编号CN-4419世界的幸存者，林风。】",
    "【林风是此空间当前唯一的绑定者。】",
    "【检测到绑定者首次进入，初始福利已发放。】",
    "【恭喜林风获得：空间币 x 10000】",
  ].map((p, idx) => createElement("p", { key: idx, className: "chat-text-part" }, p));

  const highlighted = applyScoreHighlightsToReactNode(
    renderedParagraphs,
    scored.units,
    [],
    (raw) => raw.replace(/\{\{\s*user\s*\}\}/gi, "林风"),
  );
  const matchedIndices = new Set();
  const collectMarks = (node) => {
    if (!node) return;
    if (Array.isArray(node)) {
      node.forEach(collectMarks);
      return;
    }
    if (isValidElement(node)) {
      if (node.type === "mark") {
        matchedIndices.add(node.props["data-rewrite-unit-index"]);
        return;
      }
      collectMarks(node.props.children);
    }
  };
  collectMarks(highlighted);
  assert.equal(matchedIndices.size, 7);
});

test("applyScoreHighlightsToReactNode is pure across double renders, tolerates 3+ missing units, and advances across parts", () => {
  const units = [
    {
      index: 0,
      partIndex: 0,
      para: 0,
      start: 0,
      end: 10,
      text: "被隐藏的段落甲。",
      rawText: "被隐藏的段落甲。",
      score: 0.1,
      tier: "clean",
    },
    {
      index: 1,
      partIndex: 0,
      para: 1,
      start: 10,
      end: 20,
      text: "被隐藏的段落乙。",
      rawText: "被隐藏的段落乙。",
      score: 0.25,
      tier: "normal",
    },
    {
      index: 2,
      partIndex: 0,
      para: 2,
      start: 20,
      end: 30,
      text: "被隐藏的段落丙。",
      rawText: "被隐藏的段落丙。",
      score: 0.55,
      tier: "cliche",
    },
    {
      index: 3,
      partIndex: 0,
      para: 3,
      start: 30,
      end: 42,
      text: "第一段可见正文。",
      rawText: "第一段可见正文。",
      score: 0.08,
      tier: "clean",
    },
    {
      index: 4,
      partIndex: 0,
      para: 4,
      start: 42,
      end: 54,
      text: "第二段可见正文。",
      rawText: "第二段可见正文。",
      score: 0.28,
      tier: "normal",
    },
    {
      index: 5,
      partIndex: 0,
      para: 5,
      start: 54,
      end: 66,
      text: "第三段可见正文。",
      rawText: "第三段可见正文。",
      score: 0.68,
      tier: "cliche",
    },
  ];

  const collectMarks = (node) => {
    const out = [];
    const walk = (current) => {
      if (!current) return;
      if (Array.isArray(current)) {
        current.forEach(walk);
        return;
      }
      if (isValidElement(current)) {
        if (current.type === "mark") {
          out.push({
            index: current.props["data-rewrite-unit-index"],
            tier: current.props["data-rewrite-tier"],
            text: current.props.children,
          });
          return;
        }
        walk(current.props.children);
      }
    };
    walk(node);
    return out;
  };

  // 1. StrictMode double-render with immutable startUnitIndex yields identical highlights
  const singleTree = createElement("p", { className: "chat-text-part" }, "第一段可见正文。");
  const firstRenderMarks = collectMarks(
    applyScoreHighlightsToReactNode(singleTree, units, [], undefined, undefined, 3),
  );
  const secondRenderMarks = collectMarks(
    applyScoreHighlightsToReactNode(singleTree, units, [], undefined, undefined, 3),
  );
  assert.deepEqual(firstRenderMarks, [{ index: 3, tier: "clean", text: "第一段可见正文。" }]);
  assert.deepEqual(secondRenderMarks, firstRenderMarks);

  // 2. Skipping 3+ regex-stripped leading units still highlights all remaining visible units
  const visibleTree = [
    createElement("p", { key: "p0" }, "第一段可见正文。"),
    createElement("p", { key: "p1" }, "第二段可见正文。"),
    createElement("p", { key: "p2" }, "第三段可见正文。"),
  ];
  const visibleMarks = collectMarks(
    applyScoreHighlightsToReactNode(visibleTree, units, [], undefined, undefined, 0),
  );
  assert.deepEqual(
    visibleMarks.map((m) => [m.index, m.tier, m.text]),
    [
      [3, "clean", "第一段可见正文。"],
      [4, "normal", "第二段可见正文。"],
      [5, "cliche", "第三段可见正文。"],
    ],
  );

  // 3. Multi-part advancement across non-text gap (e.g. inline HTML / code block)
  const part0Text = "第一段可见正文。";
  const part2Text = "第二段可见正文。第三段可见正文。";
  const part0Marks = collectMarks(
    applyScoreHighlightsToReactNode(createElement("p", null, part0Text), units, [], undefined, undefined, 0),
  );
  const afterPart0 = advanceScoreHighlightUnitIndex(part0Text, units, 0);
  assert.equal(afterPart0, 4);
  const part2Marks = collectMarks(
    applyScoreHighlightsToReactNode(createElement("p", null, part2Text), units, [], undefined, undefined, afterPart0),
  );
  assert.deepEqual(part0Marks.map((m) => m.index), [3]);
  assert.deepEqual(part2Marks.map((m) => m.index), [4, 5]);
});

test("isModelDownloaded and createJevManager use JEVnovel 4 BF16 defaults and whole-passage cache", async () => {
  const tempDir = await mkdtemp(join(tmpdir(), "renge-jev4-manager-"));
  const modelDir = join(tempDir, "models", "jev-novel-4-bf16");
  const mockScriptPath = join(tempDir, "mock_serve_jev.py");
  const logPath = join(tempDir, "requests.jsonl");
  try {
    const defaultManager = createJevManager({ dataDir: tempDir });
    assert.equal(defaultManager.modelDir, modelDir);
    assert.equal(defaultManager.repoId, "beileng/jev-novel-4-bf16");
    assert.equal(defaultManager.device, "cpu");
    assert.equal(defaultManager.cpuThreads, 6);

    const { mkdir } = await import("node:fs/promises");
    await mkdir(modelDir, { recursive: true });
    assert.equal(isModelDownloaded(modelDir), false);

    const requiredFiles = [
      "infer.py",
      "config.json",
      "model.safetensors",
      "tokenizer.json",
      "tokenizer_config.json",
    ];
    for (let i = 0; i < requiredFiles.length; i += 1) {
      await writeFile(join(modelDir, requiredFiles[i]), "stub", "utf8");
      assert.equal(isModelDownloaded(modelDir), i === requiredFiles.length - 1);
    }

    const mockScript = `
import argparse, json, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

parser = argparse.ArgumentParser()
parser.add_argument("--model-dir", required=True)
parser.add_argument("--host", default="127.0.0.1")
parser.add_argument("--port", type=int, default=0)
parser.add_argument("--device", default="cpu")
parser.add_argument("--cpu-threads", type=int, default=6)
parser.add_argument("--repo-id", default="")
parser.add_argument("--no-auto-download", action="store_true")
args = parser.parse_args()

log_file = ${JSON.stringify(logPath)}

class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *a): pass
    def _send(self, code, obj):
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)
    def do_GET(self):
        if self.path == "/health":
            self._send(200, {
                "ok": True,
                "status": "ready",
                "device": args.device,
                "cpu_threads": args.cpu_threads,
                "repo_id": args.repo_id,
            })
        else:
            self._send(404, {"error": "not found"})
    def do_POST(self):
        length = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(length).decode("utf-8"))
        units = body.get("units") or []
        with open(log_file, "a", encoding="utf-8") as f:
            f.write(json.dumps({
                "units": units,
                "device": args.device,
                "cpu_threads": args.cpu_threads,
                "repo_id": args.repo_id,
            }, ensure_ascii=False) + "\\n")
        items = [{"i": i, "t": u, "bad": round(0.1 * (i + 1), 4)} for i, u in enumerate(units)]
        self._send(200, {"items": items, "sentences": items})

server = ThreadingHTTPServer((args.host, args.port), Handler)
print(json.dumps({"event": "listening", "host": args.host, "port": server.server_address[1]}), flush=True)
server.serve_forever()
`;
    await writeFile(mockScriptPath, mockScript, "utf8");

    const manager = createJevManager({
      dataDir: tempDir,
      scriptPath: mockScriptPath,
      pythonPath: "python",
    });

    try {
      const passage1 = ["甲。", "乙。", "甲。"];
      const res1 = await manager.scoreUnitsDetailed(passage1);
      assert.deepEqual(res1.scores, [0.1, 0.2, 0.3]);
      assert.equal(res1.reusedCount, 0);
      assert.equal(res1.computedCount, 3);
      assert.deepEqual(res1.reusedFlags, [false, false, false]);

      // Identical passage hits whole-passage cache without another HTTP request
      const res2 = await manager.scoreUnitsDetailed(passage1);
      assert.deepEqual(res2.scores, [0.1, 0.2, 0.3]);
      assert.equal(res2.reusedCount, 3);
      assert.equal(res2.computedCount, 0);
      assert.deepEqual(res2.reusedFlags, [true, true, true]);

      // Changed middle sentence invalidates passage cache and sends all 3 units in order
      const passage2 = ["甲。", "丙。", "甲。"];
      const res3 = await manager.scoreUnitsDetailed(passage2);
      assert.deepEqual(res3.scores, [0.1, 0.2, 0.3]);
      assert.equal(res3.reusedCount, 0);
      assert.equal(res3.computedCount, 3);

      const { readFile } = await import("node:fs/promises");
      const lines = (await readFile(logPath, "utf8"))
        .trim()
        .split(/\r?\n/)
        .map((line) => JSON.parse(line));
      assert.equal(lines.length, 2);
      assert.deepEqual(lines[0].units, passage1);
      assert.equal(lines[0].device, "cpu");
      assert.equal(lines[0].cpu_threads, 6);
      assert.equal(lines[0].repo_id, "beileng/jev-novel-4-bf16");
      assert.deepEqual(lines[1].units, passage2);

      const stopped = await manager.stop();
      assert.equal(stopped.status, "stopped");
      assert.equal(stopped.downloaded, true);

      // stop() clears cache so repeating passage1 sends a new request
      const res4 = await manager.scoreUnitsDetailed(passage1);
      assert.equal(res4.reusedCount, 0);
      assert.equal(res4.computedCount, 3);
      const linesAfterStop = (await readFile(logPath, "utf8"))
        .trim()
        .split(/\r?\n/)
        .map((line) => JSON.parse(line));
      assert.equal(linesAfterStop.length, 3);
    } finally {
      await manager.dispose();
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});
