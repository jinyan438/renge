import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import {
  chatBubbleStatusLabels,
  getChatBubbleStatus,
  getChatCompletionStatus,
  getToolBubbleStatus,
  normalizeChatOutputStatus,
  shouldAutoExpandChatReasoning,
} from "../src/chatBubbleStatusUtils.ts";
import { createChatStreamUpdateBatcher } from "../src/chatPerformanceUtils.ts";
import { createPiStreamingTimeline } from "../src/piStreamingTimeline.ts";
import { createLiveToolVisualizationStore } from "../src/liveToolVisualizationStore.ts";
import {
  formatComputerUseToolSummary,
  getComputerUseToolTitle,
  isComputerUseToolName,
} from "../src/computerUseRuntime.ts";

function loadTsxModule(fileName) {
  const source = readFileSync(new URL(`../src/${fileName}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: createRequire(import.meta.url) });
  return exports;
}

const { ChatDeferredDetails } = loadTsxModule("ChatDeferredDetails.tsx");
const { ChatLiveToolVisualization } = loadTsxModule("ChatLiveToolVisualization.tsx");

const appSource = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
function loadAppCode(start, end, expression, globals = {}) {
  const startIndex = appSource.indexOf(start);
  const endIndex = appSource.indexOf(end, startIndex);
  assert.ok(startIndex >= 0 && endIndex > startIndex);
  const code = ts.transpileModule(appSource.slice(startIndex, endIndex), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  }).outputText;
  return vm.runInNewContext(`${code}\n${expression}`, globals);
}

function createStreamFixture() {
  let messages = [];
  const controller = new AbortController();
  const createSegment = loadAppCode(
    "function createStreamingAssistantMessage(",
    "async function readChatStream(",
    "createStreamingAssistantMessage",
    {
      createChatStreamUpdateBatcher: (options) => createChatStreamUpdateBatcher({
        ...options,
        schedule: () => () => {},
      }),
      startTransition: (update) => update(),
      hasAssistantTimelinePayload: (content, reasoning) => Boolean(content.trim() || reasoning.trim()),
      crypto: { randomUUID: () => `message-${messages.length}` },
    },
  );
  const createStreamingSegment = (id) => createSegment(
    (update) => { messages = update(messages); }, controller.signal, undefined, id,
  );
  const timeline = createPiStreamingTimeline({
    createSegment: createStreamingSegment,
  });
  return { timeline, controller, createSegment: createStreamingSegment, get messages() { return messages; } };
}

test("text transitions from running to complete and cleanup preserves completion", async () => {
  const fixture = createStreamFixture();
  fixture.timeline.pushContent("已生成");
  assert.equal(fixture.messages[0].outputStatus, "running");
  await fixture.timeline.finish();
  fixture.timeline.complete("已生成");
  fixture.timeline.cancel();
  assert.equal(fixture.messages[0].outputStatus, "complete");
});

test("streamed reasoning expands until content starts and stays collapsed after completion", async () => {
  const fixture = createStreamFixture();
  const segment = fixture.createSegment();
  segment.pushReasoning("正在思考");
  await segment.finish();
  assert.equal(fixture.messages[0].reasoningStatus, "running");
  assert.equal(shouldAutoExpandChatReasoning(fixture.messages[0]), true);

  segment.pushContent("最终回复");
  await segment.finish();
  assert.equal(fixture.messages[0].reasoningStatus, "complete");
  assert.equal(shouldAutoExpandChatReasoning(fixture.messages[0]), false);

  segment.complete("最终回复", "正在思考");
  assert.equal(fixture.messages[0].reasoningStatus, "complete");
  assert.equal(shouldAutoExpandChatReasoning(fixture.messages[0]), false);
});

test("stopping a later bubble preserves earlier completed bubbles", async () => {
  const fixture = createStreamFixture();
  fixture.timeline.pushContent("工具前说明");
  fixture.timeline.beforeTool();
  assert.equal(fixture.messages[0].outputStatus, "complete");
  fixture.timeline.pushContent("尚未输出完");
  await fixture.timeline.finish();
  fixture.controller.abort();
  fixture.timeline.cancel();
  assert.deepEqual(Array.from(fixture.messages, (message) => message.outputStatus), ["complete", "incomplete"]);
  assert.equal(fixture.messages[1].content, "尚未输出完");
});

test("stream failure marks only the unfinished text bubble as an error", async () => {
  const fixture = createStreamFixture();
  fixture.timeline.pushContent("前一段");
  fixture.timeline.beforeTool();
  fixture.timeline.pushContent("失败前的内容");
  await fixture.timeline.finish();
  fixture.timeline.cancel();
  assert.deepEqual(Array.from(fixture.messages, (message) => message.outputStatus), ["complete", "error"]);
});

test("length limits affect only the final text segment, including trailing tool boundaries", async () => {
  const fixture = createStreamFixture();
  fixture.timeline.pushContent("前文");
  fixture.timeline.beforeTool();
  fixture.timeline.pushContent("被截断");
  await fixture.timeline.finish();
  fixture.timeline.complete("前文被截断", "", getChatCompletionStatus("length"));
  assert.deepEqual(Array.from(fixture.messages, (message) => message.outputStatus), ["complete", "incomplete"]);
  const trailingTool = createStreamFixture();
  trailingTool.timeline.pushContent("已经结束的说明");
  trailingTool.timeline.beforeTool();
  await trailingTool.timeline.finish();
  trailingTool.timeline.complete("已经结束的说明", "", "incomplete");
  assert.equal(trailingTool.messages[0].outputStatus, "complete");
});

test("restored sessions cannot keep a running text indicator", () => {
  assert.equal(normalizeChatOutputStatus("running", true), "incomplete");
  for (const status of ["complete", "incomplete", "error"]) {
    assert.equal(normalizeChatOutputStatus(status, true), status);
  }
  assert.equal(normalizeChatOutputStatus("unknown"), undefined);
  assert.equal(getChatBubbleStatus({}), "complete");
  assert.equal(getChatBubbleStatus({ renderAsPlainText: true }), "incomplete");
  assert.equal(getChatBubbleStatus({ outputStatus: "running" }, false), "complete");
});

test("reasoning auto-collapses when final output starts or the call ends", () => {
  assert.equal(shouldAutoExpandChatReasoning({ reasoningStatus: "running", outputStatus: "running" }), true);
  assert.equal(shouldAutoExpandChatReasoning({ reasoningStatus: "complete", outputStatus: "running" }), false);
  for (const outputStatus of ["complete", "incomplete", "error", undefined]) {
    assert.equal(shouldAutoExpandChatReasoning({ reasoningStatus: "running", outputStatus }), false);
  }
});

test("completion reasons distinguish successful, truncated, missing and failed endings", () => {
  for (const reason of ["stop", "tool_calls", "end_turn", "completed"]) {
    assert.equal(getChatCompletionStatus(reason), "complete");
  }
  for (const reason of ["length", "max_tokens", "content_filter", "aborted", ""]) {
    assert.equal(getChatCompletionStatus(reason), "incomplete");
  }
  assert.equal(getChatCompletionStatus("error"), "error");
});

test("each grouped tool bubble renders its own status even when collapsed", () => {
  const renderGroups = loadAppCode(
    "  const renderChatBubbleDot =",
    "  const renderChatReasoning =",
    "renderToolOnlyGroup",
    {
      React, ChatDeferredDetails, chatBubbleStatusLabels, getToolBubbleStatus, chatGenerationState: "running",
      formatProcessingDuration: () => "1s",
      renderPiToolVisualization: () => null,
      renderChatAttachments: () => null,
      ListTree: () => null,
      X: () => null, Wrench: () => null, FileCode2: () => null, ChevronDown: () => null,
    },
  );
  const makeGroup = (status) => ({
    completed: status !== "running", blocks: [], segments: [{ message: {} }],
    visualizations: [{ name: status === "running" ? "read" : "write", status }],
  });
  const toolGroups = ["done", "error", "running"].map(makeGroup);
  const markup = renderToStaticMarkup(renderGroups({ toolGroups }, "tools"));
  assert.equal((markup.match(/class="chat-bubble-dot /g) ?? []).length, 3);
  assert.equal((markup.match(/<button type="button" class="chat-bubble-dot /g) ?? []).length, 3);
  for (const status of ["complete", "error", "running"]) {
    assert.ok(markup.includes(`class="chat-bubble-dot ${status}"`));
  }
  // Only the still-running inner run stays open while the outer fold is present.
  assert.equal((markup.match(/<details[^>]*\bopen=""/g) ?? []).length, 2);
  assert.equal(getToolBubbleStatus(makeGroup("running"), false), "incomplete");
  assert.equal(getToolBubbleStatus({
    ...makeGroup("running"), segments: [{ message: { outputStatus: "incomplete" } }],
  }, true), "incomplete");
  assert.equal(getToolBubbleStatus({ completed: true, visualizations: [], blocks: [{ variant: "error" }] }, true), "error");
});

test("consecutive tool runs wrap into one outer fold that stays open while it is the newest output", () => {
  const renderGroups = loadAppCode(
    "  const renderChatBubbleDot =",
    "  const renderChatReasoning =",
    "renderToolOnlyGroup",
    {
      React, ChatDeferredDetails, chatBubbleStatusLabels, getToolBubbleStatus, chatGenerationState: "running",
      formatProcessingDuration: () => "1s",
      renderPiToolVisualization: () => null,
      renderChatAttachments: () => null,
      ListTree: () => null,
      X: () => null, Wrench: () => null, FileCode2: () => null, ChevronDown: () => null,
    },
  );
  const makeGroup = (status) => ({
    completed: status !== "running", blocks: [], segments: [{ message: {} }],
    visualizations: [{ name: status === "running" ? "read" : "write", status }],
  });

  const newest = { isNewestVisibleItem: true };
  const stale = { isNewestVisibleItem: false };

  const running = renderToStaticMarkup(renderGroups({
    toolGroups: [makeGroup("done"), makeGroup("running")], completed: false,
  }, "tools", newest));
  assert.equal((running.match(/class="chat-tool-fold(?: |")/g) ?? []).length, 1);
  assert.ok(/<details class="chat-tool-fold "[^>]*\bopen=""/.test(running));
  assert.ok(running.includes("2 步"));

  // The newest fold keeps its state while steps finish, so it no longer flips.
  const settledStep = renderToStaticMarkup(renderGroups({
    toolGroups: [makeGroup("done"), makeGroup("done")], completed: true,
  }, "tools", newest));
  assert.ok(/<details class="chat-tool-fold "[^>]*\bopen=""/.test(settledStep));
  assert.ok(settledStep.includes("已处理 1s"));

  // It collapses once later content renders or a newer fold takes over.
  const superseded = renderToStaticMarkup(renderGroups({
    toolGroups: [makeGroup("done"), makeGroup("done")], completed: true,
  }, "tools", stale));
  assert.equal((superseded.match(/<details[^>]*\bopen=""/g) ?? []).length, 0);

  const single = renderToStaticMarkup(renderGroups({
    toolGroups: [makeGroup("done")], completed: true,
  }, "tools", stale));
  assert.equal((single.match(/chat-tool-fold/g) ?? []).length, 0);
});

test("consecutive runs inside the outer fold keep each newest run expanded until output moves on", () => {
  let previewRenders = 0;
  const renderGroups = loadAppCode(
    "  const renderChatBubbleDot =",
    "  const renderChatReasoning =",
    "renderToolOnlyGroup",
    {
      React, ChatDeferredDetails, chatBubbleStatusLabels, getToolBubbleStatus, chatGenerationState: "running",
      formatProcessingDuration: () => "1s",
      renderPiToolVisualization: () => { previewRenders++; return null; },
      renderChatAttachments: () => null,
      ListTree: () => null,
      X: () => null, Wrench: () => null, FileCode2: () => null, ChevronDown: () => null,
    },
  );
  const makeGroup = (status) => ({
    completed: status !== "running", blocks: [], segments: [{ message: {} }],
    visualizations: [{ name: status === "running" ? "read" : "write", status }],
  });
  const runStates = (markup) =>
    Array.from(markup.matchAll(/<details class="chat-tool-run(?: error)? ?"[^>]*?>/g), (match) =>
      /\bopen=""/.test(match[0]),
    );

  // While the group is the newest output, only the finished runs before the
  // newest one collapse; the newest run stays open even though it finished.
  const live = renderToStaticMarkup(renderGroups({
    toolGroups: [makeGroup("done"), makeGroup("done"), makeGroup("done")], completed: true,
  }, "tools", { isNewestVisibleItem: true }));
  assert.deepEqual(runStates(live), [false, false, true]);
  assert.equal(previewRenders, 1, "only the expanded run renders its tool previews");

  // A superseded outer fold defers every inner run and tool preview.
  const superseded = renderToStaticMarkup(renderGroups({
    toolGroups: [makeGroup("done"), makeGroup("done"), makeGroup("done")], completed: true,
  }, "tools", { isNewestVisibleItem: false }));
  assert.deepEqual(runStates(superseded), []);
  assert.equal(previewRenders, 1, "a closed outer fold does not render hidden previews");

  const single = renderToStaticMarkup(renderGroups({
    toolGroups: [makeGroup("done")], completed: true,
  }, "tools", { isNewestVisibleItem: true }));
  assert.deepEqual(runStates(single), [true]);
  assert.equal(previewRenders, 2);
});

test("the newest visible chat item decides which tool fold stays expanded", () => {
  const getLastVisibleIndex = loadAppCode(
    "function isRenderedChatItemVisible(",
    "function stripHiddenImageAnnotations(",
    "getLastVisibleChatItemIndex",
    {
      shouldHideEmptyAssistantBubble: (content, reasoningVisible, attachments, hasOtherOutput) =>
        !reasoningVisible &&
        !String(content).trim() &&
        (attachments ?? 0) <= 0 &&
        !hasOtherOutput,
    },
  );
  const fold = { kind: "toolOnlyGroup" };
  const text = (content) => ({ kind: "segment", message: { role: "assistant", content } });
  const hidden = { kind: "segment", message: { role: "assistant", content: "" } };

  // While the fold is the newest output it stays open.
  assert.equal(getLastVisibleIndex([text("说明"), fold], true), 1);
  // Hidden reasoning-only bubbles after the fold must not collapse it.
  assert.equal(getLastVisibleIndex([fold, hidden], false), 0);
  // The next body output takes over, so the fold closes.
  assert.equal(getLastVisibleIndex([fold, text("后续正文")], true), 1);
  // A newer fold also takes over.
  assert.equal(getLastVisibleIndex([fold, { kind: "toolOnlyGroup" }], true), 1);
});

test("completed and failed tools auto-collapse, including file mutations", () => {
  const store = createLiveToolVisualizationStore();
  const renderTool = loadAppCode(
    "  const renderPiToolVisualizationBody =",
    "  const renderToolProgressBlock =",
    "renderPiToolVisualization",
    {
      React,
      ChatDeferredDetails,
      ChatLiveToolVisualization,
      useCallback: (callback) => callback,
      copyChatCodeBlock: () => {},
      liveToolVisualizations: store,
      activeChatSessionId: "test-session",
      toolVisualizationResultText: () => "",
      toolVisualizationDiff: () => "",
      isObjectRecord: () => false,
      FileCode2: () => null,
      Terminal: () => null,
      FilePenLine: () => null,
      Monitor: () => null,
      Wrench: () => null,
      CircleCheck: () => null,
      X: () => null,
      ChatStatusSpinner: () => null,
      ChevronDown: () => null,
      isComputerUseToolName,
      getComputerUseToolTitle,
      formatComputerUseToolSummary,
      getMcpImageContentItems: () => [],
      getMcpImageDataUrl: () => "",
    },
  );

  const assertExpanded = (visualization, expanded) => {
    const markup = renderToStaticMarkup(renderTool(visualization, visualization.status));
    const details = markup.match(/<details\b[^>]*>/g) ?? [];
    assert.equal(details.length, 1);
    assert.equal(/\bopen=""/.test(details[0]), expanded, `${visualization.name}: ${visualization.status}`);
  };
  for (const name of ["read", "write", "edit", "computer_click"]) {
    for (const status of ["running", "done", "error"]) {
      assertExpanded({ name, status }, status === "running");
    }
  }

  const running = { toolCallId: "live-write", name: "write", status: "running" };
  store.update("test-session", running.toolCallId, { ...running, status: "done" });
  assertExpanded(running, false);
});

test("consecutive assistant tool messages group into one completed tool-only run", () => {
  const getRenderedChatItems = loadAppCode(
    "function getRenderedChatItems(",
    "function stripHiddenImageAnnotations(",
    "getRenderedChatItems",
    {
      getRenderedChatSegments: (messages) =>
        messages.map((message, index) => ({
          id: `${message.id}-0`,
          message,
          segment: message.content,
          segmentIndex: 0,
          showTime: index === 0,
        })),
      getCachedSegmentToolProgress: (_message, content) =>
        content.startsWith("Pi 写入文件：")
          ? { variant: "success", title: "写入文件", badge: "完成", links: [], details: [] }
          : null,
      resolveToolProgressTiming: (entries) => ({
        startedAt: "2026-01-01T00:00:00.000Z",
        endedAt: "2026-01-01T00:00:05.000Z",
        completed: entries.every((entry) => entry.completed),
      }),
      shouldHideEmptyAssistantBubble: (content, reasoningVisible, attachments, hasOtherOutput) =>
        !reasoningVisible &&
        !String(content).trim() &&
        (attachments ?? 0) <= 0 &&
        !hasOtherOutput,
    },
  );

  const makeMessage = (id, content) => ({
    id, role: "assistant", content, createdAt: "2026-01-01T00:00:00.000Z",
  });
  // Two tool runs separated by a hidden reasoning-only bubble still form one outer fold.
  const items = getRenderedChatItems(
    [
      makeMessage("a", "Pi 写入文件：a.ts"),
      makeMessage("reasoning", ""),
      makeMessage("b", "Pi 写入文件：b.ts"),
    ],
    false,
    false,
  );

  assert.equal(items.length, 1);
  assert.equal(items[0].kind, "toolOnlyGroup");
  assert.equal(items[0].toolGroups.length, 2);
  assert.equal(items[0].completed, true);
  assert.equal(items[0].startedAt, "2026-01-01T00:00:00.000Z");
  assert.equal(items[0].endedAt, "2026-01-01T00:00:05.000Z");
});

test("clicking a status dot centers its bubble and pauses automatic output following", () => {
  const chatReadingFocusRef = { current: false };
  const chatScrollFollowLatestRef = { current: true };
  let clickedDot;
  const renderDot = loadAppCode(
    "  const renderChatBubbleDot =",
    "  const renderToolRunGroup =",
    "renderChatBubbleDot",
    {
      React, chatBubbleStatusLabels, chatReadingFocusRef, chatScrollFollowLatestRef,
      centerChatBubble: (dot) => { clickedDot = dot; return true; },
    },
  );
  const button = renderDot("complete");
  assert.equal(button.type, "button");
  assert.equal(button.props.type, "button");
  assert.equal(button.props["aria-label"], "定位到此气泡（已完成）");
  const target = {};
  button.props.onClick({ currentTarget: target });
  assert.equal(clickedDot, target);
  assert.equal(chatReadingFocusRef.current, true);
  assert.equal(chatScrollFollowLatestRef.current, false);
});
