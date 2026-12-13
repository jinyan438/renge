import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { serializeHtmlPreviewValue } from "../src/htmlPreviewSerialization.ts";
import { getHtmlPreviewDataRequest, loadHtmlPreviewContextData } from "../src/htmlPreviewContextData.ts";
import { createTavernScriptExports } from "../src/tavernScriptExports.ts";
import { HTML_PREVIEW_SCRIPT_EXPORTS_SOURCE } from "../src/htmlPreviewScriptExports.ts";

import {
  collectInheritedHtmlPreviewStyleResources,
  deferHtmlPreviewFontStylesheets,
  getHtmlPreviewLayoutSettleDelays,
  hasRenderableHtmlStructure,
  injectHtmlPreviewHead,
  isHtmlPreviewRootTag,
  isTavernInlinePlaceholder,
  isTavernPlaceholderLine,
  mergeWhitespaceSeparatedHtmlPreviewSegments,
  normalizeRedundantTavernQuotePairs,
  stabilizeHtmlPreviewMapViewport,
  stabilizeHtmlPreviewRuntimeCompatibility,
  stabilizeHtmlPreviewViewportUnits,
  TAVERN_INLINE_PLACEHOLDER_PATTERN,
  unwrapTavernProseWrappers,
  unwrapPackedHtmlPreviewDocument,
} from "../src/htmlPreviewUtils.ts";

const packDocument = (html) => `<body><script>(function(){var h=new TextDecoder().decode(Uint8Array.from(atob('${Buffer.from(html).toString('base64')}'),function(c){return c.charCodeAt(0)}));document.write(h)})();</script></body>`;

test("compiled frontends request their own APIs without including the installed card and script libraries", async () => {
  const module = "const characters = []; window.FixtureCard.view(getCurrentMessageId());";
  const html = `<script type="module" src="data:text/javascript;base64,${Buffer.from(module).toString('base64')}"></script>`;
  const request = getHtmlPreviewDataRequest(html);
  assert.deepEqual(request.characters, []);
  assert.deepEqual(request.presets, []);
  assert.equal(request.regexes, false);
  assert.equal(request.scriptTrees, false);
  assert.ok(request.globals.includes("FixtureCard"));
  const context = await loadHtmlPreviewContextData(request, () => {
    assert.fail("a custom runtime frontend must not read unrelated cards, presets or scripts");
  }, "user");
  assert.deepEqual(context, { tavern: {} });
});

test("preview RPC hydration loads explicitly used synchronous APIs before author scripts", async () => {
  const source = "getCharData('current'); getPreset('Named'); getTavernRegexes(); getScriptTrees(); getCharAvatarPath('Other'); getPersonaAvatarPath('Persona 2');";
  const content = `<script type="module" src="data:text/javascript;base64,${Buffer.from(source).toString('base64')}"></script>`;
  const calls = [];
  const context = await loadHtmlPreviewContextData(getHtmlPreviewDataRequest(content), async (name, args) => {
    calls.push([name, args]);
    if (name === "getCharData") return { name: "Current", extensions: { required: true } };
    if (name === "getPreset") return { name: args[0], prompts: [] };
    if (name === "getTavernRegexes") return [{ id: "current-regex" }];
    if (name === "getScriptTrees") return [{ id: args[0].type }];
    if (name === "getCharAvatarPath" || name === "getPersonaAvatarPath") return `avatar:${args[0]}`;
    if (name === "getPersona") return { avatar_id: "persona-2" };
    assert.fail(`unexpected eager API: ${name}`);
  }, "user");
  assert.equal(context.tavern.charData.name, "Current");
  assert.equal(context.tavern.namedPresets.Named.name, "Named");
  assert.equal(context.tavern.inUsePreset.name, "in_use");
  assert.deepEqual(context.scriptTrees.character, [{ id: "character" }]);
  assert.equal(calls.filter(([name]) => name === "getCharData").length, 1);
  assert.equal(context.tavern.charDataByName, undefined);
  assert.deepEqual(context.tavern.characterAvatars, { Other: "avatar:Other" });
  assert.deepEqual(context.tavern.personaAvatars, { "persona-2": "avatar:Persona 2" });
  assert.equal(calls.some(([name,args]) => name === "getCharAvatarPath" && args[0] === "current"), false);
});

test("script-owned runtime exports provide synchronous floor reads and RPC actions with fresh results", async () => {
  const host = { document: { querySelector() {} }, ExistingApi: { save() {} } };
  const exports = createTavernScriptExports(host, new Set(Object.keys(host)));
  let name = "Traveller", writes = 0;
  host.FixtureCard = {
    engine: "fixture-v1",
    view: floor => ({ floor, name }),
    latestFrame: () => null,
    async opening(value) { name = value.name; writes += 1; return { saved: name }; },
  };
  const requested = ["FixtureCard", "ExistingApi", "document", "__proto__"];
  const snapshot = { scriptExports: exports.snapshot(requested, 2) };
  assert.deepEqual(Object.keys(snapshot.scriptExports), ["FixtureCard"]);
  assert.equal(writes, 0, "discovery must never execute actions");
  const fakeWindow = {};
  const installer = new Function("window", `return (${HTML_PREVIEW_SCRIPT_EXPORTS_SOURCE});`)(fakeWindow);
  const bridge = installer(snapshot, async (operation, data) => {
    const result = operation === "scriptExport" ? await exports.call(data.name, data.method, data.args) : undefined;
    const fresh = exports.snapshot(requested, 2);
    return operation === "scriptExport" ? { result, scriptExports: fresh } : fresh;
  }, structuredClone);
  assert.equal(fakeWindow.FixtureCard.engine, "fixture-v1");
  assert.deepEqual(fakeWindow.FixtureCard.view(2), { floor: 2, name: "Traveller" });
  assert.equal(fakeWindow.FixtureCard.latestFrame(), null);
  assert.deepEqual(await fakeWindow.FixtureCard.opening({ name: "Alex" }), { saved: "Alex" });
  assert.equal(writes, 1);
  assert.equal(fakeWindow.FixtureCard.view(2).name, "Alex");
  name = "Updated externally";
  await bridge.refresh();
  assert.equal(fakeWindow.FixtureCard.view(2).name, name);
  await assert.rejects(exports.call("FixtureCard", "constructor", []), /不存在/);
  await assert.rejects(exports.call("ExistingApi", "save", []), /不存在/);
  await assert.rejects(exports.call("document", "querySelector", []), /不存在/);
  delete host.FixtureCard;
  await bridge.refresh();
  assert.equal(fakeWindow.FixtureCard, undefined, "a removed script export must not retain its old state");
});

test("serializes large Tavern snapshots without expanding shared cards, swipes and HTML", () => {
  const html = "<div>Fixture</div>".repeat(60_000);
  const extensions = { regex_scripts: [{ replaceString: html }] };
  const card = { first_mes: html, extensions, data: { first_mes: html, extensions } };
  const snapshot = {
    messages: [{ content: html, tavernSwipeState: { swipes: Array(8).fill(html) } }],
    scriptTrees: { character: [{ content: html }] },
    tavern: {
      charData: card,
      charDataByName: Object.fromEntries(Array.from({ length: 64 }, (_, index) => [
        [`Card ${index}`, card], [`card-${index}`, card],
      ]).flat()),
    },
  };
  // Plain JSON expands this small in-memory graph past V8's string limit.
  const script = serializeHtmlPreviewValue(snapshot);
  assert.ok(script.length < html.length * 2, "the document size follows unique HTML, not the number of aliases");
  const restored = vm.runInNewContext(script);
  assert.equal(restored.messages[0].content, html);
  assert.equal(restored.messages[0].tavernSwipeState.swipes[7], html);
  assert.equal(restored.scriptTrees.character[0].content, html);
  for (const name of Object.keys(snapshot.tavern.charDataByName)) {
    assert.equal(restored.tavern.charDataByName[name], restored.tavern.charData);
  }
  assert.equal(restored.tavern.charData.extensions, restored.tavern.charData.data.extensions);
  assert.equal(restored.tavern.charData.data.extensions.regex_scripts[0].replaceString, html);
});

test("preview serialization preserves JSON values and safely embeds script text and property names", () => {
  const source = JSON.parse('{"__proto__":{"polluted":true},"constructor":"card"}');
  Object.assign(source, {
    script: '</script><script>throw "injected"</script>\u2028\u2029 $& $1 $` $\' $$',
    date: new Date("2026-11-27T00:00:00Z"),
    omitted: undefined,
    callback: () => {},
    array: [undefined, NaN, Infinity, () => {}, Symbol("ignored")],
    custom: { toJSON(key) { return { key, value: "custom JSON" }; } },
  });
  const script = serializeHtmlPreviewValue(source);
  assert.doesNotMatch(script, /<|\u2028|\u2029/);
  const restored = vm.runInNewContext(script);
  assert.deepEqual(JSON.parse(JSON.stringify(restored)), JSON.parse(JSON.stringify(source)));
  assert.equal(Object.hasOwn(restored, "__proto__"), true);
  assert.equal(restored.polluted, undefined);
  for (const value of [null, undefined, "preview-id", true, 42, NaN]) {
    assert.equal(vm.runInNewContext(serializeHtmlPreviewValue(value)), JSON.parse(JSON.stringify(value) ?? "null"));
  }
});

test("unpacks complete UTF-8 document writers before preview compatibility transforms", () => {
  const html = '<head><title>档案 $& $1</title></head><body><div id="app">旅人</div></body>';
  assert.equal(unwrapPackedHtmlPreviewDocument(packDocument(html)),html);
  assert.equal(unwrapPackedHtmlPreviewDocument(packDocument(packDocument(html))),html);
  for (const source of [
    packDocument(html).replace('document.write(h)','sideEffect();document.write(h)'),
    packDocument(html).replace('<script>','<script src="external.js">'),
    packDocument(html).replace('<script>','<script type="module">'),
    packDocument(html).replace('<script>','<script type=module>'),
    packDocument(html)+'<p>Keep accompanying content</p>',
    packDocument('plain text'),
    packDocument(html).replace(/atob\('[^']+'\)/,"atob('====')"),
  ]) assert.equal(unwrapPackedHtmlPreviewDocument(source),source);
});

test("optional web fonts do not block frontend startup or alter author-managed links", () => {
  const font='<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fixture">';
  const deferred=deferHtmlPreviewFontStylesheets(font);
  assert.ok(deferred.includes('media="print"'));
  assert.ok(deferred.includes('onload="this.media=\'all\'"'));
  assert.equal(deferHtmlPreviewFontStylesheets(deferred),deferred);
  for (const tag of [font.replace('fonts.googleapis.com','fixture.invalid'),font.replace('rel="stylesheet"','rel="preconnect"'),font.replace('>',' media="screen">'),font.replace('>',' onload="loaded()">'),`<script>const font='${font}';</script>`,`<style>a::before{content:'${font}'}</style>`,`<!-- ${font} -->`]) {
    assert.equal(deferHtmlPreviewFontStylesheets(tag),tag);
  }
});

test("injects preview dependencies and card snapshots without expanding replacement tokens", () => {
  const injection = '<script>const tokens = ["$&", "$1", "$`", "$\'", "$$"];</script>';
  for (const [source, expected] of [
    ['<html lang="zh"><head data-card="yes"></head><body>form</body></html>', `<html lang="zh"><head data-card="yes">${injection}</head><body>form</body></html>`],
    ['<html lang="zh"><body>form</body></html>', `<html lang="zh"><head>${injection}</head><body>form</body></html>`],
    ['<body>form</body>', `<head>${injection}</head><body>form</body>`],
  ]) assert.equal(injectHtmlPreviewHead(source, injection), expected);
});

test("recognizes inert script placeholders without treating standard HTML as markers", () => {
  const standardTags = new Set(["img", "br", "script", "input"]);
  for (const source of [
    '<IllustrationImpl ref="landscape#1" />',
    "<StatusPlaceHolderImpl>",
    "<SceneArt ref='room > window'/>",
    '<OtherWidget data-ref="first" />',
  ]) {
    assert.equal(source.match(TAVERN_INLINE_PLACEHOLDER_PATTERN)?.[0], source);
    assert.equal(isTavernInlinePlaceholder(source, standardTags), true);
  }
  for (const source of ['<img src="photo.png" />', "<br/>", "<script>", "<story>"]) {
    assert.equal(isTavernInlinePlaceholder(source, standardTags), false);
  }
});

test("keeps consecutive placeholder lines separate from surrounding prose and code", () => {
  const standardTags = new Set(["img", "br", "script"]);
  assert.equal(isTavernPlaceholderLine('  <IllustrationImpl ref="one"/><SceneArt ref="two" /> ', standardTags), true);
  assert.equal(isTavernPlaceholderLine("<StatusPlaceHolderImpl>", standardTags), true);
  for (const source of ['正文 <SceneArt/>', '`<SceneArt/>`', '<img src="test.png"/>', '<story>', '', '<SceneArt ref="unfinished']) {
    assert.equal(isTavernPlaceholderLine(source, standardTags), false, source);
  }
});

test("bounds HTML preview fallback measurements to the startup window", () => {
  assert.deepEqual(getHtmlPreviewLayoutSettleDelays(false), [80, 240, 600]);
  assert.deepEqual(getHtmlPreviewLayoutSettleDelays(true), [240, 800, 1600]);
  assert.ok(Math.max(...getHtmlPreviewLayoutSettleDelays(true)) < 2000);
});

test("treats paired Tavern wrapper tags as HTML preview roots", () => {
  const standardTags = new Set(["div", "span", "details", "summary"]);
  const blockRootTags = new Set(["div", "details"]);

  assert.equal(isHtmlPreviewRootTag("catsay", standardTags, blockRootTags), true);
  assert.equal(isHtmlPreviewRootTag("BGINFOR", standardTags, blockRootTags), true);
  assert.equal(isHtmlPreviewRootTag("details", standardTags, blockRootTags), true);
  assert.equal(isHtmlPreviewRootTag("span", standardTags, blockRootTags), false);
});

test("unwraps Tavern content blocks so prose keeps Markdown layout", () => {
  const standardTags = new Set(["details", "summary"]);
  const source = `<content>\n第一段。\n\n*第二段斜体。*\n</content>`;

  assert.equal(unwrapTavernProseWrappers(source, standardTags).trim(), "第一段。\n\n*第二段斜体。*");
  assert.equal(unwrapTavernProseWrappers('< content type="prose">\n正文。\n< / content >', standardTags).trim(), "正文。");
  assert.equal(
    unwrapTavernProseWrappers("<catsay><details>点评</details></catsay>", standardTags),
    "<catsay><details>点评</details></catsay>",
  );
});

const proseStandardTags = new Set(["div", "p", "span", "details", "summary", "script", "style", "pre", "code", "img", "br", "html", "body"]);

test("recognizes arbitrary bare prose boundaries, including nested and adjacent wrappers", () => {
  for (const name of ["scenario", "story", "narrative", "SceneText", "custom_prose"]) {
    const body = "第一段。\n\n“第二段对白。”\n\n*第三段。*";
    assert.equal(unwrapTavernProseWrappers(`<${name}>\n${body}\n</${name}>`, proseStandardTags).trim(), body);
  }
  const nested = "<story>\n<story>\n第一段。\n</story>\n\n第二段。\n</story><narrative>第三段。</narrative>";
  const result = unwrapTavernProseWrappers(nested, proseStandardTags);
  assert.doesNotMatch(result, /<\/?(?:story|narrative)>/);
  assert.match(result, /第二段。\s*\n\n第三段。/);
  assert.equal(unwrapTavernProseWrappers(result, proseStandardTags), result);
});

test("hides prose comments and preserves placeholders, code and opaque examples", () => {
  const body = '<!-- example: <scenario>not markup</scenario> -->\n第一段 &amp; 原文。\n\n<IllustrationImpl ref="scene > window" />\n\n`<scenario>inline</scenario>`\n\n```xml\n<story>code</story>\n```\n\n最后一段。';
  assert.equal(unwrapTavernProseWrappers(`<scenario>\n${body}\n</scenario>`, proseStandardTags).trim(), body.replace(/<!--.*?-->\n/, ""));
  for (const source of [
    '`<scenario>inline</scenario>`',
    '``<story>inline ` quote</story>``',
    '```xml\n<story>example</story>\n```',
    '~~~xml\n<story>example</story>\n~~~',
    '<!-- <story>comment</story> -->',
  ]) assert.equal(unwrapTavernProseWrappers(source, proseStandardTags), source);
});

test("keeps real HTML, custom frontends and malformed markup intact", () => {
  for (const source of [
    '<div>\n<story>real HTML</story>\n</div>',
    '<story><details><summary>摘要</summary>状态面板</details></story>',
    '<story>面板标题<div>HTML content</div></story>',
    '<story class="card">styled frontend</story>',
    '<story style="white-space:pre-line">styled frontend</story>',
    '<story data-kind="card">frontend</story>',
    '<story-panel>custom element</story-panel>',
    '<StatusPlaceHolderImpl/>',
    '<script>const example = "<story>keep</story>";</script>',
    '<style>story::before {content: "<story>keep</story>"}</style>',
    '<pre><story>keep</story></pre>',
    '<scenario>unfinished',
    '<story><narrative>mismatched</story></narrative>',
  ]) assert.equal(unwrapTavernProseWrappers(source, proseStandardTags), source);
});

test("removes redundant straight quotes around localized dialogue quotes", () => {
  assert.equal(
    normalizeRedundantTavernQuotePairs('她说："“欢迎回来。”"'),
    "她说：“欢迎回来。”",
  );
  assert.equal(
    normalizeRedundantTavernQuotePairs('居民称他为""“神大人”""。'),
    "居民称他为“神大人”。",
  );
});

test("inherits assistant style resources from earlier chat messages", () => {
  const result = collectInheritedHtmlPreviewStyleResources(
    [
      {
        role: "assistant",
        content:
          '<style>.st-ui{color:white}</style><link href="card.css" rel="stylesheet">',
      },
      { role: "user", content: "<style>.st-ui{color:red}</style>" },
      { role: "assistant", content: "<div class='st-ui'>当前卡片</div>" },
    ],
    2,
  );

  assert.equal(
    result,
    '<style>.st-ui{color:white}</style>\n<link href="card.css" rel="stylesheet">',
  );
});

test("keeps the last cascade position for repeated inherited styles", () => {
  const repeatedStyle = "<style>.card{padding:8px}</style>";
  const overridingStyle = "<style>.card{padding:12px}</style>";
  const result = collectInheritedHtmlPreviewStyleResources(
    [
      { role: "assistant", content: repeatedStyle },
      {
        role: "assistant",
        content: `<script>const example = ${JSON.stringify("<style>.card{display:none}</style>")};</script>${overridingStyle}`,
      },
      { role: "assistant", content: repeatedStyle },
      { role: "assistant", content: "<div class='card'>当前卡片</div>" },
    ],
    3,
  );

  assert.equal(result, `${overridingStyle}\n${repeatedStyle}`);
  assert.doesNotMatch(result, /display:none/);
});

test("keeps a style block and adjacent HTML roots in one preview document", () => {
  const result = mergeWhitespaceSeparatedHtmlPreviewSegments([
    { type: "text", content: "角色开场\n\n" },
    { type: "html", content: "<style>.card{color:#fff}</style>" },
    { type: "text", content: "\n<!-- status layout -->\n" },
    { type: "html", content: '<div class="card">状态</div>' },
    { type: "text", content: "\n" },
    { type: "html", content: '<div class="card">背包</div>' },
    { type: "text", content: "\n后续叙事" },
  ]);

  assert.deepEqual(result, [
    { type: "text", content: "角色开场\n\n" },
    {
      type: "html",
      content:
        '<style>.card{color:#fff}</style>\n<!-- status layout -->\n<div class="card">状态</div>\n<div class="card">背包</div>',
    },
    { type: "text", content: "\n后续叙事" },
  ]);
});

test("does not merge HTML roots separated by visible prose", () => {
  const result = mergeWhitespaceSeparatedHtmlPreviewSegments([
    { type: "html", content: "<div>第一块</div>" },
    { type: "text", content: "\n解释文字\n" },
    { type: "html", content: "<div>第二块</div>" },
  ]);

  assert.equal(result.length, 3);
  assert.equal(result[1].content, "\n解释文字\n");
});

test("guards optional preview event targets and missing card helpers", () => {
  const source = `
interactionChoicePanel.querySelector('.modal-close-btn').addEventListener('click', closePanel);
document.getElementById('optional-button').addEventListener('click', handleClick);
await loadFabShortcutConfig();
`;

  const result = stabilizeHtmlPreviewRuntimeCompatibility(source);

  assert.match(
    result,
    /interactionChoicePanel\.querySelector\('\.modal-close-btn'\)\?\.addEventListener/,
  );
  assert.match(
    result,
    /document\.getElementById\('optional-button'\)\?\.addEventListener/,
  );
  assert.match(
    result,
    /if \(typeof loadFabShortcutConfig === "function"\) await loadFabShortcutConfig\(\);/,
  );
});

test("fits MapRenderer data into the first visible canvas viewport", () => {
  const source = `
class MapRenderer {
  constructor(container, canvas, mapData) {
    this.container = container;
    this.canvas = canvas;
    this._mapData = mapData;
    this.drawCount = 0;
  }
  resize() {
    this.canvas.width = this.container.clientWidth;
    this.canvas.height = this.container.clientHeight;
    this.drawMap();
  }
  drawMap() {
    this.drawCount += 1;
  }
}
`;
  const transformed = stabilizeHtmlPreviewMapViewport(source);
  const Renderer = Function(`${transformed}; return MapRenderer;`)();
  const renderer = new Renderer(
    { clientWidth: 400, clientHeight: 800 },
    {},
    {
      terrains: [{ points: [[0, 0], [4000, 8000]] }],
      main_regions: [],
      sub_regions: [],
      points_of_interest: [],
    },
  );

  renderer.resize();

  assert.equal(renderer.canvas.width, 400);
  assert.equal(renderer.canvas.height, 800);
  assert.equal(renderer.scale, 0.09);
  assert.equal(renderer.offsetX, 20);
  assert.equal(renderer.offsetY, 40);
  assert.equal(renderer.__rengeInitialMapFit, true);
  assert.equal(renderer.drawCount, 1);
});

test("opens the only available birthplace map without an empty chooser step", async () => {
  const source = `
async function openBirthLocationSelection() {
  // 先打开地图管理弹窗让用户选择/确认地图
  await openMapManagement();
}
`;
  const transformed = stabilizeHtmlPreviewMapViewport(source);
  const calls = [];
  const onlyChoice = { checked: false };
  const overlay = { classList: { remove: value => calls.push(["remove", value]) } };
  const document = {
    querySelectorAll: selector => {
      calls.push(["query", selector]);
      return [onlyChoice];
    },
    getElementById: id => {
      calls.push(["get", id]);
      return overlay;
    },
  };
  const openMapManagement = async () => calls.push(["manage"]);
  const setDefaultMap = async () => calls.push(["default"]);
  const openMapSelection = () => calls.push(["open"]);
  const openBirthLocationSelection = Function(
    "document",
    "openMapManagement",
    "setDefaultMap",
    "openMapSelection",
    `${transformed}; return openBirthLocationSelection;`,
  )(document, openMapManagement, setDefaultMap, openMapSelection);

  await openBirthLocationSelection();

  assert.equal(onlyChoice.checked, true);
  assert.deepEqual(calls, [
    ["manage"],
    ["query", '#map-list-container input[name="defaultMapSelection"]'],
    ["default"],
    ["get", "map-management-overlay"],
    ["remove", "visible"],
    ["open"],
  ]);
});

test("keeps the birthplace map chooser when multiple maps are available", async () => {
  const source = `
async function openBirthLocationSelection() {
  await openMapManagement();
}
`;
  const transformed = stabilizeHtmlPreviewMapViewport(source);
  const calls = [];
  const document = {
    querySelectorAll: () => [{ checked: false }, { checked: false }],
    getElementById: () => {
      throw new Error("the chooser should remain open");
    },
  };
  const openMapManagement = async () => calls.push("manage");
  const setDefaultMap = async () => calls.push("default");
  const openMapSelection = () => calls.push("open");
  const openBirthLocationSelection = Function(
    "document",
    "openMapManagement",
    "setDefaultMap",
    "openMapSelection",
    `${transformed}; return openBirthLocationSelection;`,
  )(document, openMapManagement, setDefaultMap, openMapSelection);

  await openBirthLocationSelection();

  assert.deepEqual(calls, ["manage"]);
});

test("unwraps sibling and duplicate prose wrappers despite unclosed CoT or inline custom tags", () => {
  const cotWithUnclosedTags = [
    '<div class="cot-wrapper"><details><summary>思考</summary><div class="cot-inner"><thinking>草稿里提到 <image> 与 <content> 标签</div></details></div>',
    "<maintext>",
    "第一段正文。",
    "",
    "第二段正文。",
    "</maintext>",
  ].join("\n");
  const afterCot = unwrapTavernProseWrappers(cotWithUnclosedTags, proseStandardTags);
  assert.doesNotMatch(afterCot, /<\/?maintext>/);
  assert.match(afterCot, /第一段正文。\n\n第二段正文。/);

  const duplicateContent = "</planning>\n<content>\n<content>\n第一段。\n\n**第二段粗体。**\n</content>";
  const afterDuplicate = unwrapTavernProseWrappers(duplicateContent, proseStandardTags);
  assert.doesNotMatch(afterDuplicate, /<\/?content>/);
  assert.match(afterDuplicate, /第一段。\n\n\*\*第二段粗体。\*\*/);

  const orphanInlineUser = "<Status_block>\n角色：把与<user>的约定记在备忘录里\n</Status_block>";
  const afterOrphanUser = unwrapTavernProseWrappers(orphanInlineUser, proseStandardTags);
  assert.doesNotMatch(afterOrphanUser, /<\/?Status_block>/);
  assert.match(afterOrphanUser, /把与<user>的约定记在备忘录里/);

  const truncatedContent = "<content>\n第一段未闭合。\n\n第二段未闭合。";
  const afterTruncated = unwrapTavernProseWrappers(truncatedContent, proseStandardTags);
  assert.doesNotMatch(afterTruncated, /<content>/);
  assert.equal(afterTruncated.trim(), "第一段未闭合。\n\n第二段未闭合。");
});

test("distinguishes real HTML frontends from bare XML prose/status wrappers", () => {
  assert.equal(hasRenderableHtmlStructure("<Status_block></status_block>", proseStandardTags), false);
  assert.equal(hasRenderableHtmlStructure("<maintext>\n第一段\n\n第二段\n</maintext>", proseStandardTags), false);
  assert.equal(hasRenderableHtmlStructure("<content>纯文本段落</content>", proseStandardTags), false);
  assert.equal(hasRenderableHtmlStructure("<catsay><details>点评</details></catsay>", proseStandardTags), true);
  assert.equal(hasRenderableHtmlStructure('<story class="card">前端面板</story>', proseStandardTags), true);
  assert.equal(hasRenderableHtmlStructure("<story-panel>自定义组件</story-panel>", proseStandardTags), true);
});

test("converts stage viewport heights without inflating root or fixed layers", () => {
  const source = [
    "<style>",
    "body { min-height: 100vh; height: 100vh; display: flex; align-items: center; }",
    "/* 舞台容器 */ .map-stage { height: 100vh; max-height: 850px; }",
    ".modal { height: 90vh; }",
    "#bg { position: fixed; width: 100vw; height: 100vh; }",
    "@keyframes float { 0% { transform: translateY(100vh); } }",
    "</style>",
    '<div style="min-height: 50dvh;"><script>const tpl = "height: 100vh; min-height: 100vh;";</script></div>',
  ].join("\n");
  const transformed = stabilizeHtmlPreviewViewportUnits(source);
  assert.match(transformed, /body \{ min-height: var\(--TH-viewport-height\); height: 100vh;/);
  assert.match(transformed, /\.map-stage \{ height: var\(--TH-viewport-height\); max-height: 850px; \}/);
  assert.match(transformed, /\.modal \{ height: 90vh; \}/);
  assert.match(transformed, /#bg \{ position: fixed; width: 100vw; height: 100vh; \}/);
  assert.match(transformed, /translateY\(100vh\)/);
  assert.match(transformed, /style="min-height: calc\(var\(--TH-viewport-height\) \* 0\.5\);"/);
  assert.match(transformed, /const tpl = "height: 100vh; min-height: 100vh;";/);
});
