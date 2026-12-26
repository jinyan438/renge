import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { startRengeServer } from "../server.mjs";
import {
  BREEZE_VOCAL_TAG_GROUPS,
  BREEZE_VOCAL_TAGS,
  buildBreezeTtsPayload,
  buildBreezeVocalTagPrompt,
  buildBreezeVoiceBarTagHint,
  buildGptSovitsTtsPayload,
  buildIndexTtsPayload,
  buildPocketVoiceWaveformFallback,
  defaultPocketTtsSettings,
  enhanceWavNaturalPauses,
  estimatePocketVoiceSeconds,
  fetchBreezeTtsVoices,
  fetchIndexTtsVoices,
  analyzePocketWavBlob,
  isPocketBreezeTtsActive,
  isPocketGptSovitsReady,
  isPocketTtsReady,
  mergeWavBlobsWithPauses,
  normalizeGptSovitsApiUrl,
  normalizePocketTtsSettings,
  POCKET_TTS_STORAGE_KEY,
  readPocketTtsSettings,
  resetLoadedGptSovitsVoice,
  resolveContactTtsVoiceId,
  resolvePocketBreezeVoice,
  resolvePocketIndexTtsVoice,
  resolvePocketTtsVoice,
  splitBreezeTtsChunks,
  splitPocketTtsSegments,
  stripBreezeVocalTags,
  synthesizeGptSovitsSpeech,
  synthesizePocketSpeech,
  synthesizePocketSpeechWithPauses,
  writePocketTtsSettings,
} from "../src/pocketTts.ts";

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
  };
}

function makeSilentWav(durationMs = 80, sampleRate = 8000) {
  const samples = Math.floor((sampleRate * durationMs) / 1000);
  const dataSize = samples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

const sampleVoice = (overrides = {}) => ({
  id: "v-1",
  name: "奶糖",
  gptPath: "GPT_weights_v2/naitang.ckpt",
  sovitsPath: "SoVITS_weights_v2/naitang.pth",
  refAudioPath: "E:/refs/naitang.wav",
  promptText: "你好呀，今天过得怎么样？",
  promptLang: "zh",
  ...overrides,
});

test("GPT-SoVITS URL and settings normalization match niuniu contract", () => {
  assert.equal(normalizeGptSovitsApiUrl("127.0.0.1:9880/"), "http://127.0.0.1:9880");
  assert.equal(normalizeGptSovitsApiUrl("http://127.0.0.1:9880/tts/"), "http://127.0.0.1:9880");
  assert.equal(normalizeGptSovitsApiUrl("https://tts.example.com/voices"), "https://tts.example.com");
  assert.equal(normalizeGptSovitsApiUrl("http://localhost:9880/docs"), "http://localhost:9880");
  assert.equal(normalizeGptSovitsApiUrl("   "), "");

  const normalized = normalizePocketTtsSettings({
    enabled: true,
    apiUrl: "127.0.0.1:9880/tts",
    voices: [
      sampleVoice({ promptLang: "ja" }),
      sampleVoice({ id: "v-1", name: "重复ID应忽略" }),
      { id: "bad", name: "" },
    ],
    activeVoiceId: "missing",
    speedFactor: 9,
    topK: 0,
    topP: 0.1,
    temperature: 2,
  });

  assert.equal(normalized.enabled, true);
  assert.equal(normalized.apiUrl, "http://127.0.0.1:9880");
  assert.equal(normalized.voices.length, 1);
  assert.equal(normalized.voices[0].promptLang, "ja");
  assert.equal(normalized.activeVoiceId, "v-1");
  assert.equal(normalized.speedFactor, 2.0);
  assert.equal(normalized.topK, 1);
  assert.equal(normalized.topP, 0.5);
  assert.equal(normalized.temperature, 1.0);

  const storage = makeMemoryStorage();
  assert.deepEqual(readPocketTtsSettings(storage).settings, defaultPocketTtsSettings());
  writePocketTtsSettings(storage, normalized);
  assert.ok(storage.getItem(POCKET_TTS_STORAGE_KEY));
  assert.deepEqual(readPocketTtsSettings(storage).settings, normalized);
});

test("voice resolution, readiness check and TTS payload match niuniu fields", () => {
  const voiceA = sampleVoice({ id: "a", name: "音色A" });
  const voiceB = sampleVoice({ id: "b", name: "音色B", promptLang: "en" });
  const settings = normalizePocketTtsSettings({
    enabled: true,
    apiUrl: "http://127.0.0.1:9880",
    voices: [voiceA, voiceB],
    activeVoiceId: "a",
    speedFactor: 1.1,
    topK: 8,
    topP: 0.9,
    temperature: 0.85,
  });

  assert.equal(resolvePocketTtsVoice(settings)?.id, "a");
  assert.equal(resolvePocketTtsVoice(settings, "b")?.id, "b");
  assert.equal(resolvePocketTtsVoice(settings, "missing")?.id, "a");
  assert.equal(isPocketGptSovitsReady(settings), true);
  assert.equal(isPocketGptSovitsReady({ ...settings, enabled: false }), false);
  assert.equal(isPocketGptSovitsReady({ ...settings, apiUrl: "" }), false);
  assert.equal(isPocketGptSovitsReady({ ...settings, voices: [sampleVoice({ gptPath: "" })] }), false);

  assert.deepEqual(buildGptSovitsTtsPayload("  喂？听得到吗  ", voiceB, settings), {
    text: "喂？听得到吗",
    text_lang: "en",
    ref_audio_path: voiceB.refAudioPath,
    prompt_text: voiceB.promptText,
    prompt_lang: "en",
    top_k: 8,
    top_p: 0.9,
    temperature: 0.85,
    speed_factor: 1.1,
    media_type: "wav",
    streaming_mode: false,
  });
});

test("server /api/pocket/tts proxies GPT-SoVITS weights and audio and caches loaded weights", async t => {
  const calls = [];
  const wav = makeSilentWav();
  let returnError = false;

  const mockGptSovits = http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (returnError) {
      res.writeHead(500, { "Content-Type": "text/plain;charset=utf-8" });
      res.end("boom");
      return;
    }
    if (req.method === "GET" && (url.pathname === "/set_gpt_weights" || url.pathname === "/set_sovits_weights")) {
      calls.push({ method: req.method, pathname: url.pathname, weightsPath: url.searchParams.get("weights_path") });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ message: "success" }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/tts") {
      const chunks = [];
      req.on("data", chunk => chunks.push(chunk));
      req.on("end", () => {
        calls.push({ method: req.method, pathname: url.pathname, payload: JSON.parse(Buffer.concat(chunks).toString("utf8")) });
        res.writeHead(200, { "Content-Type": "audio/wav", "Content-Length": wav.length });
        res.end(wav);
      });
      return;
    }
    res.writeHead(404);
    res.end("not found");
  });

  await new Promise(resolve => mockGptSovits.listen(0, "127.0.0.1", resolve));
  const mockAddr = mockGptSovits.address();
  const mockUrl = `http://127.0.0.1:${mockAddr.port}`;

  const root = await mkdtemp(join(tmpdir(), "renge-pocket-tts-"));
  const server = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir: join(root, "data") });

  t.after(async () => {
    resetLoadedGptSovitsVoice();
    await new Promise(resolve => mockGptSovits.close(resolve));
    await new Promise(resolve => server.server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const target = typeof input === "string" && input.startsWith("/") ? `${server.url}${input}` : input;
    return originalFetch(target, init);
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  resetLoadedGptSovitsVoice();
  const voiceA = sampleVoice({ id: "a", name: "奶糖", gptPath: "gpt/a.ckpt", sovitsPath: "sovits/a.pth" });
  const voiceB = sampleVoice({ id: "b", name: "薄荷", gptPath: "gpt/b.ckpt", sovitsPath: "sovits/b.pth" });
  const settings = normalizePocketTtsSettings({
    enabled: true,
    apiUrl: mockUrl,
    voices: [voiceA, voiceB],
    activeVoiceId: "a",
  });

  const blob1 = await synthesizeGptSovitsSpeech("喂？听得到吗。", settings, voiceA);
  assert.equal(blob1.size, wav.length);
  assert.deepEqual(calls.map(item => item.pathname), ["/set_gpt_weights", "/set_sovits_weights", "/tts"]);
  assert.equal(calls[0].weightsPath, "gpt/a.ckpt");
  assert.equal(calls[1].weightsPath, "sovits/a.pth");
  assert.deepEqual(calls[2].payload, buildGptSovitsTtsPayload("喂？听得到吗。", voiceA, settings));

  // Same voice skips reloading weights.
  await synthesizeGptSovitsSpeech("第二句测试。", settings, voiceA);
  assert.deepEqual(calls.map(item => item.pathname), ["/set_gpt_weights", "/set_sovits_weights", "/tts", "/tts"]);

  // Switching voice reloads both GPT and SoVITS weights.
  await synthesizeGptSovitsSpeech("换个音色。", settings, voiceB);
  assert.deepEqual(
    calls.map(item => item.pathname),
    ["/set_gpt_weights", "/set_sovits_weights", "/tts", "/tts", "/set_gpt_weights", "/set_sovits_weights", "/tts"],
  );
  assert.equal(calls[4].weightsPath, "gpt/b.ckpt");
  assert.equal(calls[5].weightsPath, "sovits/b.pth");

  // Invalid URL returns 400.
  const badUrlRes = await originalFetch(`${server.url}/api/pocket/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ apiUrl: "ftp://bad", action: "tts", payload: {} }),
  });
  assert.equal(badUrlRes.status, 400);

  // Upstream 500 surfaces status & error message.
  returnError = true;
  const errRes = await originalFetch(`${server.url}/api/pocket/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ apiUrl: mockUrl, action: "tts", payload: { text: "x" } }),
  });
  assert.equal(errRes.status, 500);
  const errBody = await errRes.json();
  assert.match(errBody.error, /TTS HTTP 500: boom/);
});

test("IndexTTS normalization, readiness check, preset loading and synthesis proxy work without model paths", async t => {
  const normalized = normalizePocketTtsSettings({
    enabled: true,
    provider: "indextts",
    indexTtsApiUrl: "127.0.0.1:9881/voices/",
    indexTtsVoices: [
      { id: "冰糖", name: "冰糖", provider: "indextts" },
      { id: "沐小语", name: "沐小语", preset_name: "沐小语" },
      { id: "冰糖", name: "重复应忽略" },
    ],
    indexTtsActiveVoiceId: "missing",
  });

  assert.equal(normalized.provider, "indextts");
  assert.equal(normalized.indexTtsApiUrl, "http://127.0.0.1:9881");
  assert.equal(normalized.indexTtsVoices.length, 2);
  assert.equal(normalized.indexTtsActiveVoiceId, "冰糖");
  assert.equal(resolvePocketIndexTtsVoice(normalized, "沐小语")?.presetName, "沐小语");
  assert.equal(isPocketTtsReady(normalized), true);
  assert.equal(isPocketTtsReady({ ...normalized, indexTtsVoices: [] }), false);
  assert.equal(isPocketTtsReady({ ...normalized, enabled: false }), false);
  assert.deepEqual(buildIndexTtsPayload("  喂？在吗  ", normalized.indexTtsVoices[0]), {
    text: "喂？在吗",
    preset_name: "冰糖",
  });

  const calls = [];
  const wav = makeSilentWav();
  let returnError = false;
  const mockIndexTts = http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (returnError) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ detail: "preset not found: 冰糖" }));
      return;
    }
    if (req.method === "GET" && url.pathname === "/voices") {
      calls.push({ method: "GET", pathname: "/voices" });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        provider: "indextts",
        voices: [
          { id: "冰糖", name: "冰糖", provider: "indextts" },
          { id: "沐小语", name: "沐小语", provider: "indextts" },
        ],
      }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/tts") {
      const chunks = [];
      req.on("data", chunk => chunks.push(chunk));
      req.on("end", () => {
        calls.push({ method: "POST", pathname: "/tts", payload: JSON.parse(Buffer.concat(chunks).toString("utf8")) });
        res.writeHead(200, { "Content-Type": "audio/wav", "Content-Length": wav.length });
        res.end(wav);
      });
      return;
    }
    res.writeHead(404);
    res.end("not found");
  });

  await new Promise(resolve => mockIndexTts.listen(0, "127.0.0.1", resolve));
  const mockUrl = `http://127.0.0.1:${mockIndexTts.address().port}`;
  const root = await mkdtemp(join(tmpdir(), "renge-pocket-indextts-"));
  const server = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir: join(root, "data") });

  t.after(async () => {
    await new Promise(resolve => mockIndexTts.close(resolve));
    await new Promise(resolve => server.server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const target = typeof input === "string" && input.startsWith("/") ? `${server.url}${input}` : input;
    return originalFetch(target, init);
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const voices = await fetchIndexTtsVoices(mockUrl);
  assert.deepEqual(voices, [
    { id: "冰糖", name: "冰糖", presetName: "冰糖" },
    { id: "沐小语", name: "沐小语", presetName: "沐小语" },
  ]);

  const settings = normalizePocketTtsSettings({
    enabled: true,
    provider: "indextts",
    indexTtsApiUrl: mockUrl,
    indexTtsVoices: voices,
    indexTtsActiveVoiceId: "冰糖",
  });
  const blob = await synthesizePocketSpeech("你好，我是冰糖。", settings, "沐小语");
  assert.equal(blob.size, wav.length);
  assert.deepEqual(calls.map(c => c.pathname), ["/voices", "/tts"]);
  assert.deepEqual(calls[1].payload, { text: "你好，我是冰糖。", preset_name: "沐小语" });

  returnError = true;
  await assert.rejects(
    () => synthesizePocketSpeech("测试错误", settings),
    /TTS HTTP 404: preset not found: 冰糖/,
  );
});

function makeWavWithJunkAndTone(samples = 160, sampleRate = 8000, fill = 0x11) {
  const dataSize = samples * 2;
  const junkSize = 6;
  const riffSize = 4 + (8 + 16) + (8 + junkSize) + (8 + dataSize);
  const buf = Buffer.alloc(8 + riffSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(riffSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("JUNK", 36);
  buf.writeUInt32LE(junkSize, 40);
  buf.fill(0xaa, 44, 44 + junkSize);
  const dataHeader = 44 + junkSize;
  buf.write("data", dataHeader);
  buf.writeUInt32LE(dataSize, dataHeader + 4);
  buf.fill(fill, dataHeader + 8, dataHeader + 8 + dataSize);
  return buf;
}

test("splitPocketTtsSegments inserts human-like pauses without breaking decimals or short lines", () => {
  assert.deepEqual(splitPocketTtsSegments("喂？听得到吗，我刚坐下来呢。"), [
    { text: "喂？", pauseAfterMs: 500 },
    { text: "听得到吗，我刚坐下来呢。", pauseAfterMs: 0 },
  ]);

  assert.deepEqual(splitPocketTtsSegments("嗯……行吧，那你早点睡啊。"), [
    { text: "嗯……", pauseAfterMs: 600 },
    { text: "行吧，那你早点睡啊。", pauseAfterMs: 0 },
  ]);

  assert.deepEqual(splitPocketTtsSegments("先等我一下啊——我把窗关一下。"), [
    { text: "先等我一下啊——", pauseAfterMs: 600 },
    { text: "我把窗关一下。", pauseAfterMs: 0 },
  ]);

  assert.deepEqual(splitPocketTtsSegments("哎，真巧！我刚煮了热牛奶呢，你要不要也倒一杯？"), [
    { text: "哎，真巧！", pauseAfterMs: 450 },
    { text: "我刚煮了热牛奶呢，", pauseAfterMs: 260 },
    { text: "你要不要也倒一杯？", pauseAfterMs: 0 },
  ]);

  assert.deepEqual(splitPocketTtsSegments("你好呀，我是冰糖！"), [
    { text: "你好呀，我是冰糖！", pauseAfterMs: 0 },
  ]);

  assert.deepEqual(splitPocketTtsSegments("版本号0.1.7已经好了。"), [
    { text: "版本号0.1.7已经好了。", pauseAfterMs: 0 },
  ]);

  assert.deepEqual(splitPocketTtsSegments("   ...   "), []);
});

test("mergeWavBlobsWithPauses inserts exact silence and handles auxiliary chunks and mismatches", async () => {
  const seg1 = makeWavWithJunkAndTone(160, 8000, 0x11); // 320 PCM bytes
  const seg2 = makeSilentWav(20, 8000); // 160 samples = 320 PCM bytes
  const merged = await mergeWavBlobsWithPauses([
    { blob: new Blob([seg1], { type: "audio/wav" }), pauseAfterMs: 500 },
    { blob: new Blob([seg2], { type: "audio/wav" }), pauseAfterMs: 0 },
  ]);
  assert.ok(merged);
  const out = Buffer.from(await merged.arrayBuffer());
  // 500ms at 8kHz mono 16-bit = 4000 * 2 = 8000 bytes of zero silence.
  assert.equal(out.length, 44 + 320 + 8000 + 320);
  assert.equal(out.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(out.subarray(8, 12).toString("ascii"), "WAVE");
  assert.equal(out.subarray(44, 44 + 320).every(b => b === 0x11), true);
  assert.equal(out.subarray(44 + 320, 44 + 320 + 8000).every(b => b === 0), true);

  const otherRate = makeSilentWav(20, 16000);
  assert.equal(
    await mergeWavBlobsWithPauses([
      { blob: new Blob([seg2], { type: "audio/wav" }), pauseAfterMs: 300 },
      { blob: new Blob([otherRate], { type: "audio/wav" }), pauseAfterMs: 0 },
    ]),
    null,
  );
  assert.equal(
    await mergeWavBlobsWithPauses([
      { blob: new Blob([seg2], { type: "audio/wav" }), pauseAfterMs: 300 },
      { blob: new Blob([Buffer.from("not-a-wav")], { type: "audio/wav" }), pauseAfterMs: 0 },
    ]),
    null,
  );
});

test("synthesizePocketSpeechWithPauses synthesizes segments sequentially and returns paused WAV", async t => {
  const calls = [];
  const segWav = makeSilentWav(100, 8000); // 1600 PCM bytes per segment
  const mockServer = http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (req.method === "GET" && (url.pathname === "/set_gpt_weights" || url.pathname === "/set_sovits_weights")) {
      calls.push({ pathname: url.pathname });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/tts") {
      const chunks = [];
      req.on("data", c => chunks.push(c));
      req.on("end", () => {
        calls.push({ pathname: url.pathname, text: JSON.parse(Buffer.concat(chunks).toString("utf8")).text });
        res.writeHead(200, { "Content-Type": "audio/wav", "Content-Length": segWav.length });
        res.end(segWav);
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise(resolve => mockServer.listen(0, "127.0.0.1", resolve));
  const mockUrl = `http://127.0.0.1:${mockServer.address().port}`;
  const root = await mkdtemp(join(tmpdir(), "renge-pocket-tts-pauses-"));
  const server = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir: join(root, "data") });

  t.after(async () => {
    resetLoadedGptSovitsVoice();
    await new Promise(resolve => mockServer.close(resolve));
    await new Promise(resolve => server.server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const target = typeof input === "string" && input.startsWith("/") ? `${server.url}${input}` : input;
    return originalFetch(target, init);
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  resetLoadedGptSovitsVoice();
  const settings = normalizePocketTtsSettings({
    enabled: true,
    provider: "gptsovits",
    apiUrl: mockUrl,
    voices: [sampleVoice({ id: "v-p", name: "奶糖" })],
    activeVoiceId: "v-p",
  });

  const result = await synthesizePocketSpeechWithPauses("喂？听得到吗。", settings);
  assert.deepEqual(calls.map(c => c.pathname), ["/set_gpt_weights", "/set_sovits_weights", "/tts", "/tts"]);
  assert.deepEqual(calls.slice(2).map(c => c.text), ["喂？", "听得到吗。"]);
  assert.ok(result.mergedBlob);
  // 2 * 1600 PCM bytes + 500ms silence (8000 bytes) + 44 header
  assert.equal(result.mergedBlob.size, 44 + 1600 + 8000 + 1600);
});

test("Breeze TTS presets, official vocal tags and tag-safe segmentation work end to end", async t => {
  assert.equal(BREEZE_VOCAL_TAG_GROUPS.length, 8);
  assert.equal(BREEZE_VOCAL_TAGS.length, 34);
  assert.ok(BREEZE_VOCAL_TAGS.includes("[轻笑]"));
  assert.ok(BREEZE_VOCAL_TAGS.includes("[打哈欠]"));
  assert.ok(BREEZE_VOCAL_TAGS.includes("[停顿]"));
  assert.equal(stripBreezeVocalTags("已经很晚了。[打哈欠] (sighs) 我先睡了。").replace(/\s+/g, " ").trim(), "已经很晚了。 我先睡了。");

  const prompt = buildBreezeVocalTagPrompt();
  assert.match(prompt, /Breeze TTS 声音标签/);
  assert.match(prompt, /\[打哈欠\]/);
  assert.match(prompt, /\[轻笑\]/);

  // Tag-safe splitting never creates a standalone tag-only segment.
  assert.deepEqual(splitPocketTtsSegments("已经很晚了。[打哈欠] 我先睡了。"), [
    { text: "已经很晚了。", pauseAfterMs: 480 },
    { text: "[打哈欠] 我先睡了。", pauseAfterMs: 0 },
  ]);
  assert.deepEqual(splitPocketTtsSegments("哈哈……[轻笑]"), [
    { text: "哈哈…… [轻笑]", pauseAfterMs: 0 },
  ]);
  assert.deepEqual(splitPocketTtsSegments("[轻笑] 喂？刚看到你的消息呢。"), [
    { text: "[轻笑] 喂？", pauseAfterMs: 500 },
    { text: "刚看到你的消息呢。", pauseAfterMs: 0 },
  ]);
  assert.deepEqual(splitPocketTtsSegments("[轻笑] [叹气]"), []);

  const normalized = normalizePocketTtsSettings({
    enabled: true,
    provider: "breeze",
    breezeApiUrl: "127.0.0.1:9883/v1/audio/speech/",
    breezeVoices: [
      { id: "蓓蓓", name: "蓓蓓", provider: "breeze" },
      { id: "温柔女声", name: "温柔女声", provider: "breeze" },
      { id: "蓓蓓", name: "重复忽略" },
    ],
    breezeActiveVoiceId: "missing",
  });
  assert.equal(normalized.provider, "breeze");
  assert.equal(normalized.breezeApiUrl, "http://127.0.0.1:9883");
  assert.equal(normalized.breezeVoices.length, 2);
  assert.equal(normalized.breezeActiveVoiceId, "蓓蓓");
  assert.equal(resolvePocketBreezeVoice(normalized, "温柔女声")?.presetName, "温柔女声");
  assert.equal(isPocketTtsReady(normalized), true);
  assert.equal(isPocketBreezeTtsActive(normalized), true);
  assert.equal(isPocketBreezeTtsActive({ ...normalized, provider: "indextts" }), false);
  assert.equal(isPocketBreezeTtsActive({ ...normalized, enabled: false }), false);
  assert.deepEqual(buildBreezeTtsPayload("  [轻笑] 你好  ", normalized.breezeVoices[0]), {
    text: "[轻笑] 你好",
    preset_name: "蓓蓓",
  });
  assert.deepEqual(buildBreezeTtsPayload("  [轻笑] 你好  ", normalized.breezeVoices[0], 42), {
    text: "[轻笑] 你好",
    preset_name: "蓓蓓",
    seed: 42,
  });
  assert.deepEqual(buildBreezeTtsPayload("  [轻笑] 你好  ", normalized.breezeVoices[0], -1), {
    text: "[轻笑] 你好",
    preset_name: "蓓蓓",
  });

  const calls = [];
  const wav = makeSilentWav();
  const mockBreeze = http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/voices") {
      calls.push({ method: "GET", pathname: "/voices" });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        provider: "breeze",
        voices: [
          { id: "蓓蓓", name: "蓓蓓", provider: "breeze" },
          { id: "温柔女声", name: "温柔女声", provider: "breeze" },
        ],
      }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/tts") {
      const chunks = [];
      req.on("data", c => chunks.push(c));
      req.on("end", () => {
        calls.push({ method: "POST", pathname: "/tts", payload: JSON.parse(Buffer.concat(chunks).toString("utf8")) });
        res.writeHead(200, { "Content-Type": "audio/wav", "Content-Length": wav.length });
        res.end(wav);
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise(resolve => mockBreeze.listen(0, "127.0.0.1", resolve));
  const mockUrl = `http://127.0.0.1:${mockBreeze.address().port}`;
  const root = await mkdtemp(join(tmpdir(), "renge-pocket-breeze-"));
  const server = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir: join(root, "data") });

  t.after(async () => {
    await new Promise(resolve => mockBreeze.close(resolve));
    await new Promise(resolve => server.server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const target = typeof input === "string" && input.startsWith("/") ? `${server.url}${input}` : input;
    return originalFetch(target, init);
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const voices = await fetchBreezeTtsVoices(`${mockUrl}/v1/voices`);
  assert.deepEqual(voices, [
    { id: "蓓蓓", name: "蓓蓓", presetName: "蓓蓓" },
    { id: "温柔女声", name: "温柔女声", presetName: "温柔女声" },
  ]);

  const settings = normalizePocketTtsSettings({
    enabled: true,
    provider: "breeze",
    breezeApiUrl: mockUrl,
    breezeVoices: voices,
    breezeActiveVoiceId: "蓓蓓",
  });
  const blob = await synthesizePocketSpeech("已经很晚了。[打哈欠] 我先睡了。", settings, "温柔女声");
  assert.equal(blob.size, wav.length);
  assert.deepEqual(calls.map(c => c.pathname), ["/voices", "/tts"]);
  assert.deepEqual(calls[1].payload, { text: "已经很晚了。[打哈欠] 我先睡了。", preset_name: "温柔女声" });
});

function makePcm16WavFromSegments(segments, sampleRate = 8000) {
  let totalSamples = 0;
  for (const seg of segments) {
    totalSamples += Math.round((sampleRate * seg.ms) / 1000);
  }
  const dataSize = totalSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);

  let sampleIdx = 0;
  for (const seg of segments) {
    const count = Math.round((sampleRate * seg.ms) / 1000);
    for (let i = 0; i < count; i++) {
      const value = seg.tone
        ? Math.round(Math.sin((2 * Math.PI * 440 * (sampleIdx + i)) / sampleRate) * 12000)
        : 0;
      buf.writeInt16LE(value, 44 + (sampleIdx + i) * 2);
    }
    sampleIdx += count;
  }
  return buf;
}

test("splitBreezeTtsChunks keeps multi-sentence turns in one pass and protects vocal tags", () => {
  const turn = "喂？刚下班吗？[轻笑] 我刚煮了热牛奶呢，你要不要也倒一杯？";
  assert.deepEqual(splitBreezeTtsChunks(turn), [{ text: turn, pauseAfterMs: 0 }]);
  assert.deepEqual(splitBreezeTtsChunks("[轻笑] [叹气]"), []);

  const longPrefix = "今天天气真的特别好，我在阳台晒了一会儿太阳。".repeat(38); // 836 chars
  const longText = `${longPrefix}哈哈[打哈欠] 已经很晚了，我们明天再聊吧。${"晚安呀，做个好梦。".repeat(12)}`;
  assert.ok(longText.length > 900);
  const chunks = splitBreezeTtsChunks(longText, 900);
  assert.ok(chunks.length >= 2);
  assert.equal(chunks.at(-1).pauseAfterMs, 0);
  assert.ok(chunks.slice(0, -1).every(chunk => chunk.pauseAfterMs > 0));
  for (const chunk of chunks) {
    assert.ok(chunk.text.length <= 900);
    const opens = (chunk.text.match(/\[/g) || []).length;
    const closes = (chunk.text.match(/\]/g) || []).length;
    assert.equal(opens, closes);
  }
});

test("enhanceWavNaturalPauses extends rushed internal pauses and leaves long/outer silence untouched", async () => {
  const sampleRate = 8000;
  const srcWav = makePcm16WavFromSegments([
    { ms: 120, tone: false }, // leading silence (untouched)
    { ms: 300, tone: true },
    { ms: 160, tone: false }, // rushed internal valley -> +220ms
    { ms: 300, tone: true },
    { ms: 520, tone: false }, // already long enough (untouched)
    { ms: 300, tone: true },
    { ms: 150, tone: false }, // trailing silence (untouched)
  ], sampleRate);
  const srcBlob = new Blob([srcWav], { type: "audio/wav" });

  const enhancedBlob = await enhanceWavNaturalPauses(srcBlob);
  // 220ms at 8kHz mono 16-bit = 1760 * 2 = 3520 extra bytes.
  assert.equal(enhancedBlob.size, srcWav.length + Math.round((sampleRate * 220) / 1000) * 2);

  // maxPauses: 0 leaves the blob unchanged.
  const untouched = await enhanceWavNaturalPauses(srcBlob, { maxPauses: 0 });
  assert.equal(untouched, srcBlob);

  // Non-WAV input is returned unchanged.
  const invalid = new Blob([Buffer.from("not-a-wav")], { type: "audio/wav" });
  assert.equal(await enhanceWavNaturalPauses(invalid), invalid);
});

test("synthesizePocketSpeechWithPauses sends Breeze multi-sentence turn in one request with WAV pause enhancement", async t => {
  const sampleRate = 8000;
  const mockWav = makePcm16WavFromSegments([
    { ms: 100, tone: false },
    { ms: 300, tone: true },
    { ms: 150, tone: false }, // rushed 150ms internal pause -> +220ms to 370ms
    { ms: 300, tone: true },
    { ms: 100, tone: false },
  ], sampleRate);

  const calls = [];
  const mockBreeze = http.createServer((req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (req.method === "POST" && url.pathname === "/tts") {
      const chunks = [];
      req.on("data", c => chunks.push(c));
      req.on("end", () => {
        calls.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        res.writeHead(200, { "Content-Type": "audio/wav", "Content-Length": mockWav.length });
        res.end(mockWav);
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise(resolve => mockBreeze.listen(0, "127.0.0.1", resolve));
  const mockUrl = `http://127.0.0.1:${mockBreeze.address().port}`;
  const root = await mkdtemp(join(tmpdir(), "renge-pocket-breeze-onepass-"));
  const server = await startRengeServer({ host: "127.0.0.1", port: 0, dataDir: join(root, "data") });

  t.after(async () => {
    await new Promise(resolve => mockBreeze.close(resolve));
    await new Promise(resolve => server.server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const target = typeof input === "string" && input.startsWith("/") ? `${server.url}${input}` : input;
    return originalFetch(target, init);
  };
  t.after(() => { globalThis.fetch = originalFetch; });

  const settings = normalizePocketTtsSettings({
    enabled: true,
    provider: "breeze",
    breezeApiUrl: mockUrl,
    breezeVoices: [{ id: "蓓蓓", name: "蓓蓓", presetName: "蓓蓓" }],
    breezeActiveVoiceId: "蓓蓓",
  });

  const turn = "喂？刚下班吗？[轻笑] 今天累不累呀。";
  const result = await synthesizePocketSpeechWithPauses(turn, settings);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { text: turn, preset_name: "蓓蓓" });
  assert.ok(result.mergedBlob);
  assert.equal(result.segments.length, 1);
  assert.equal(result.mergedBlob.size, mockWav.length + Math.round((sampleRate * 220) / 1000) * 2);
});

test("voice bar helpers analyze WAV waveform/duration, estimate seconds, generate deterministic fallback and resolve contact voice IDs", async () => {
  const sampleRate = 8000;
  const totalSamples = sampleRate * 3; // exact 3.0 seconds
  const dataSize = totalSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < totalSamples; i += 1) {
    // Loud in middle third, soft in outer thirds
    const env = i >= sampleRate && i < sampleRate * 2 ? 0.8 : 0.15;
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 32767 * env);
    buf.writeInt16LE(sample, 44 + i * 2);
  }
  const analyzed = await analyzePocketWavBlob(new Blob([buf], { type: "audio/wav" }), 18);
  assert.ok(analyzed);
  assert.ok(Math.abs(analyzed.durationSeconds - 3) < 0.001);
  assert.equal(analyzed.waveform.length, 18);
  assert.ok(analyzed.waveform.every(v => v >= 16 && v <= 100));
  assert.ok(analyzed.waveform[9] > analyzed.waveform[0]);

  const silent = await analyzePocketWavBlob(new Blob([makeSilentWav(1000, 8000)], { type: "audio/wav" }), 12);
  assert.ok(silent);
  assert.equal(silent.waveform.length, 12);
  assert.ok(silent.waveform.every(v => v >= 22 && v <= 34));

  assert.equal(await analyzePocketWavBlob(new Blob(["not a wav"], { type: "audio/wav" }), 12), null);

  assert.equal(estimatePocketVoiceSeconds("嗨"), 1);
  assert.ok(estimatePocketVoiceSeconds("你好呀，[轻笑] 今天天气真不错，要不要一起去散步？") >= 4);
  assert.equal(estimatePocketVoiceSeconds("好".repeat(400)), 60);
  assert.ok(estimatePocketVoiceSeconds("hello world this is a voice message") >= 2);

  const wf1 = buildPocketVoiceWaveformFallback("msg-1:你好", 16);
  const wf2 = buildPocketVoiceWaveformFallback("msg-1:你好", 16);
  const wf3 = buildPocketVoiceWaveformFallback("msg-2:再见", 16);
  assert.deepEqual(wf1, wf2);
  assert.notDeepEqual(wf1, wf3);
  assert.equal(wf1.length, 16);
  assert.ok(wf1.every(v => v >= 20 && v <= 96));

  const contactVoices = { ttsVoiceId: "gpt-v", indexTtsVoiceId: "idx-v", breezeTtsVoiceId: "brz-v" };
  assert.equal(resolveContactTtsVoiceId(contactVoices, normalizePocketTtsSettings({ provider: "gptsovits" })), "gpt-v");
  assert.equal(resolveContactTtsVoiceId(contactVoices, normalizePocketTtsSettings({ provider: "indextts" })), "idx-v");
  assert.equal(resolveContactTtsVoiceId(contactVoices, normalizePocketTtsSettings({ provider: "breeze" })), "brz-v");
  assert.equal(resolveContactTtsVoiceId(null, normalizePocketTtsSettings({ provider: "breeze" })), undefined);
  assert.match(buildBreezeVoiceBarTagHint(), /语音条/);
});
