import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { installAndroidBackgroundTimerShim } from "../src/androidBackgroundRuntime.ts";

const serverSourceUrl = new URL(
  "../renge_android/app/src/main/java/com/renge/agentlab/LocalWebServer.java",
  import.meta.url,
);
const backgroundServiceSourceUrl = new URL(
  "../renge_android/app/src/main/java/com/renge/agentlab/BackgroundRuntimeService.java",
  import.meta.url,
);
const mainActivitySourceUrl = new URL(
  "../renge_android/app/src/main/java/com/renge/agentlab/MainActivity.java",
  import.meta.url,
);
const workspaceBridgeSourceUrl = new URL(
  "../renge_android/app/src/main/java/com/renge/agentlab/AndroidWorkspaceBridge.java",
  import.meta.url,
);
const androidManifestUrl = new URL(
  "../renge_android/app/src/main/AndroidManifest.xml",
  import.meta.url,
);
const backgroundRuntimeSourceUrl = new URL(
  "../src/androidBackgroundRuntime.ts",
  import.meta.url,
);

function createTimerHost() {
  let nextBrowserTimerId = 1;
  const host = {
    document: { visibilityState: "hidden" },
    performance: { now: () => 42 },
    eval: (source) => Function(source)(),
    setTimeout() { return nextBrowserTimerId++; },
    clearTimeout() {},
    setInterval() { return nextBrowserTimerId++; },
    clearInterval() {},
    requestAnimationFrame() {
      throw new Error("hidden rAF should use the native scheduler");
    },
    cancelAnimationFrame() {},
  };
  return host;
}

test("Android local server exposes the complete Pi session HTTP contract", async () => {
  const source = await readFile(serverSourceUrl, "utf8");
  const packageJson = JSON.parse(
    await readFile(new URL("../package.json", import.meta.url), "utf8"),
  );
  for (const endpoint of [
    "/api/pi/chat",
    "/api/pi/session",
    "/api/pi/tool-result",
    "/api/pi/file-tool",
    "/api/pi/abort",
    "/api/pi/compact",
    "/api/pi/set-auto-compaction",
  ]) {
    assert.match(source, new RegExp(endpoint.replaceAll("/", "\\/")));
  }
  assert.match(source, /"DELETE"\.equals\(request\.method\)/);
  assert.match(source, /"PATCH"\.equals\(request\.method\)/);
  assert.match(source, /patchAppData\(data, body\.optJSONObject\("sessionPatch"\)\)/);
  assert.match(source, /kernelMode", "android-compatible"/);
  assert.equal(
    source.match(/PI_KERNEL_ID = "([^"]+)"/)?.[1],
    `@earendil-works/pi-coding-agent@${packageJson.dependencies["@earendil-works/pi-coding-agent"]}`,
  );
  assert.match(source, /activePiRuns\.remove\(runId/);
  assert.match(source, /text\/event-stream;charset=utf-8/);
});

test("Android generation requests are owned by a foreground runtime service", async () => {
  const [serverSource, serviceSource, activitySource, bridgeSource, manifestSource, runtimeSource] = await Promise.all([
    readFile(serverSourceUrl, "utf8"),
    readFile(backgroundServiceSourceUrl, "utf8"),
    readFile(mainActivitySourceUrl, "utf8"),
    readFile(workspaceBridgeSourceUrl, "utf8"),
    readFile(androidManifestUrl, "utf8"),
    readFile(backgroundRuntimeSourceUrl, "utf8"),
  ]);

  assert.match(serviceSource, /class BackgroundRuntimeService extends Service/);
  assert.match(serviceSource, /FOREGROUND_SERVICE_TYPE_SPECIAL_USE/);
  assert.match(serviceSource, /PowerManager\.PARTIAL_WAKE_LOCK/);
  assert.match(serviceSource, /WIFI_MODE_FULL_HIGH_PERF/);
  assert.match(serviceSource, /WIFI_MODE_FULL_LOW_LATENCY/);
  assert.match(serviceSource, /FOREGROUND_SERVICE_IMMEDIATE/);
  assert.match(serviceSource, /activeGenerationRequests/);
  assert.match(serviceSource, /activeFrontendGenerations/);
  assert.match(serviceSource, /void setActiveFrontendGenerations\(int count\)/);
  assert.match(serviceSource, /postDelayed\(leaveForegroundRunnable, FOREGROUND_RELEASE_DELAY_MS\)/);
  assert.match(serviceSource, /try\s*\{[\s\S]*startForeground\([\s\S]*\}\s*catch\s*\(RuntimeException error\)/);
  assert.match(activitySource, /bindService\(/);
  assert.match(activitySource, /setRendererPriorityPolicy\(WebView\.RENDERER_PRIORITY_IMPORTANT, false\)/);
  assert.match(activitySource, /FLAG_KEEP_SCREEN_ON/);
  assert.match(activitySource, /class KeepAliveWebView extends WebView/);
  assert.match(activitySource, /onWindowVisibilityChanged\(int visibility\)/);
  assert.match(activitySource, /protected void onStart\(\)/);
  assert.match(activitySource, /protected void onStop\(\)/);
  assert.match(activitySource, /protected void onUserLeaveHint\(\)/);
  assert.match(activitySource, /syncWebViewBackgroundState[\s\S]*__rengeSetAndroidBackgroundState/);
  assert.match(activitySource, /void setActiveGenerationCount\(int count\)/);
  assert.match(activitySource, /onPause\(\)/);
  assert.match(activitySource, /setAppInBackground\(true\)/);
  assert.match(activitySource, /BACKGROUND_WEBVIEW_PULSE_INTERVAL_MS/);
  assert.match(activitySource, /webView\.evaluateJavascript\("void 0", null\)/);
  assert.match(activitySource, /setOffscreenPreRaster\(true\)/);
  assert.doesNotMatch(activitySource, /new LocalWebServer\(/);
  assert.match(bridgeSource, /@JavascriptInterface\s+public void setActiveGenerationCount\(int count\)/);
  assert.match(manifestSource, /android:foregroundServiceType="specialUse"/);
  assert.match(manifestSource, /PROPERTY_SPECIAL_USE_FGS_SUBTYPE/);
  assert.match(manifestSource, /android\.permission\.WAKE_LOCK/);
  assert.match(manifestSource, /smallestScreenSize/);
  assert.match(manifestSource, /screenLayout/);
  assert.match(manifestSource, /uiMode/);

  for (const endpoint of [
    "/api/chat/completions",
    "/api/pi/chat",
    "/api/backends/chat-completions/generate",
    "/api/pocket/tts",
  ]) {
    assert.match(
      serverSource,
      new RegExp(`isGenerationRequest[\\s\\S]*${endpoint.replaceAll("/", "\\/")}`),
    );
  }
  assert.match(activitySource, /setCacheMode\(WebSettings\.LOAD_NO_CACHE\)/);
  assert.match(activitySource, /webView\.clearCache\(true\)/);
  assert.match(serverSource, /onGenerationRequestStarted\(\)/);
  assert.match(serverSource, /onGenerationRequestFinished\(\)/);
  assert.match(serverSource, /setTcpNoDelay\(true\)/);
  assert.match(serverSource, /setKeepAlive\(true\)/);
  assert.match(serverSource, /writeHead\(output, status, contentType, -1\);\s*output\.flush\(\);/);
  assert.match(serverSource, /writeHead\(output, code, "text\/event-stream;charset=utf-8", -1\);\s*output\.flush\(\);/);
  assert.ok(
    serverSource.match(/setReadTimeout\(0\)/g)?.length >= 3,
    "all Android streaming proxy paths should allow long-running responses",
  );
  assert.match(runtimeSource, /installAndroidBackgroundTimerShim/);
  assert.match(runtimeSource, /scheduleBackgroundTimer/);
  assert.match(runtimeSource, /__rengeDispatchBackgroundTimer/);
});

test("Android completion notifications are gated by background state and permission", async () => {
  const [activitySource, bridgeSource, appSource, stringsSource] = await Promise.all([
    readFile(mainActivitySourceUrl, "utf8"),
    readFile(workspaceBridgeSourceUrl, "utf8"),
    readFile(new URL("../src/App.tsx", import.meta.url), "utf8"),
    readFile(new URL("../renge_android/app/src/main/res/values/strings.xml", import.meta.url), "utf8"),
  ]);
  assert.match(bridgeSource, /@JavascriptInterface\s+public void notifyConversationCompleted\(String content\)/);
  assert.match(activitySource, /void notifyConversationCompleted\(String content\)\s*\{\s*showMessageNotification\(/);
  assert.match(activitySource, /private void showMessageNotification\([^)]+\)\s*\{\s*if \(!activityPaused/);
  assert.match(bridgeSource, /@JavascriptInterface\s+public void notifyPocketMessage\(String title, String content, String sessionId, String senderId\)/);
  assert.match(activitySource, /appendPath\(sessionId\)\.appendPath\(senderId\)[\s\S]*showMessageNotification\(/);
  assert.match(activitySource, /pocket \? POCKET_CHANNEL_ID : COMPLETION_CHANNEL_ID/);
  assert.match(activitySource, /manager\.notify\(pocket \? target\.toString\(\) : null, notificationId/);
  assert.match(activitySource, /setAction\(OPEN_POCKET\)\.setData\(target\)/);
  assert.match(activitySource, /pendingPocketSession\.getAndSet\(null\)/);
  assert.match(activitySource, /checkSelfPermission\(Manifest\.permission\.POST_NOTIFICATIONS\)/);
  assert.match(activitySource, /COMPLETION_CHANNEL_ID[\s\S]*NotificationManager\.IMPORTANCE_DEFAULT/);
  assert.match(activitySource, /setAutoCancel\(true\)/);
  assert.match(appSource, /if \(result\.completed && result\.finalMessage\.outputStatus !== "incomplete"\)/);
  assert.match(appSource, /!options\.exposeHeartbeatTools && options\.multiAgentIndex === undefined/);
  assert.match(appSource, /buildCompletionNotificationContent/);
  assert.match(appSource, /notifyConversationCompleted\(finalAssistantMessage\.content, requestSessionId\)/);
  assert.match(activitySource, /setContentText\(notificationContent\)/);
  assert.match(stringsSource, /name="conversation_completed_title">会话输出完成/);
});

test("Android routes hidden-page timers and animation frames through native scheduling", () => {
  const host = createTimerHost();
  const scheduled = new Map();
  const cancelled = [];
  host.RengeAndroidNative = {
    scheduleBackgroundTimer(timerId, delayMs, repeating) {
      scheduled.set(timerId, { delayMs, repeating });
    },
    cancelBackgroundTimer(timerId) {
      cancelled.push(timerId);
      scheduled.delete(timerId);
    },
  };

  assert.equal(installAndroidBackgroundTimerShim(host), true);
  let timeoutValue = "";
  const timeoutId = host.setTimeout((value) => { timeoutValue = value; }, 250, "ok");
  assert.ok(timeoutId < 0);
  assert.deepEqual(scheduled.get(timeoutId), { delayMs: 250, repeating: false });
  host.__rengeDispatchBackgroundTimer(timeoutId);
  assert.equal(timeoutValue, "ok");
  host.clearTimeout(timeoutId);
  assert.deepEqual(cancelled, []);

  let intervalCount = 0;
  const intervalId = host.setInterval(() => { intervalCount += 1; }, 10);
  host.__rengeDispatchBackgroundTimer(intervalId);
  host.__rengeDispatchBackgroundTimer(intervalId);
  assert.equal(intervalCount, 2);
  host.clearInterval(intervalId);
  assert.deepEqual(cancelled, [intervalId]);

  let frameTimestamp = 0;
  const frameId = host.requestAnimationFrame((timestamp) => { frameTimestamp = timestamp; });
  assert.ok(frameId < 0);
  host.__rengeDispatchBackgroundTimer(frameId);
  assert.equal(frameTimestamp, 42);
});

test("Android background state sync toggles visibilityState and dispatches visibilitychange", () => {
  const events = [];
  const doc = {
    hidden: false,
    visibilityState: "visible",
    dispatchEvent(event) {
      events.push(event.type);
      return true;
    },
  };
  const host = createTimerHost();
  host.document = doc;
  const scheduled = new Map();
  host.RengeAndroidNative = {
    scheduleBackgroundTimer(timerId, delayMs, repeating) {
      scheduled.set(timerId, { delayMs, repeating });
    },
    cancelBackgroundTimer(timerId) {
      scheduled.delete(timerId);
    },
  };

  assert.equal(installAndroidBackgroundTimerShim(host), true);
  assert.equal(doc.hidden, false);
  assert.equal(doc.visibilityState, "visible");
  assert.deepEqual(events, []);

  host.__rengeSetAndroidBackgroundState(true);
  assert.equal(doc.hidden, true);
  assert.equal(doc.visibilityState, "hidden");
  assert.deepEqual(events, ["visibilitychange"]);

  let frameTimestamp = 0;
  const frameId = host.requestAnimationFrame((timestamp) => { frameTimestamp = timestamp; });
  assert.ok(frameId < 0);
  host.__rengeDispatchBackgroundTimer(frameId);
  assert.equal(frameTimestamp, 42);

  host.__rengeSetAndroidBackgroundState(false);
  assert.equal(doc.hidden, false);
  assert.equal(doc.visibilityState, "visible");
  assert.deepEqual(events, ["visibilitychange", "visibilitychange"]);
});

test("Android timer shim stays disabled without the native bridge", () => {
  const host = createTimerHost();
  assert.equal(installAndroidBackgroundTimerShim(host), false);
  assert.equal(host.__rengeAndroidBackgroundTimersInstalled, undefined);
});

test("Android file-tool write contract and HTTP error handling match the desktop contract", async () => {
  const [serverSource, fileToolSource] = await Promise.all([
    readFile(serverSourceUrl, "utf8"),
    readFile(new URL("../renge_android/app/src/main/java/com/renge/agentlab/PiFileToolSnapshot.java", import.meta.url), "utf8"),
  ]);

  // PiFileToolSnapshot must support optional mode (default overwrite) and optional expected_bytes.
  assert.doesNotMatch(fileToolSource, /args\.getString\("operation"\)/);
  assert.doesNotMatch(fileToolSource, /args\.getDouble\("expected_bytes"\)/);
  assert.match(fileToolSource, /args\.opt\("mode"\)/);
  assert.match(fileToolSource, /args\.opt\("expected_bytes"\)/);
  assert.match(fileToolSource, /return "overwrite";/);

  // LocalWebServer.handleSocket must send 500 JSON errors inside the try-with-resources socket block.
  assert.match(
    serverSource,
    /try \(Socket closeableSocket = socket\) \{[\s\S]*if \(!output\.hasWritten\(\)\) \{[\s\S]*sendJson\(rawOutput, 500, jsonError\(error\.getMessage\(\)\)\);[\s\S]*rawOutput\.flush\(\);/,
  );

  // LocalWebServer.handleTemporaryWorkspaceFiles must support deleteDirectory.
  assert.match(serverSource, /"deleteDirectory"\.equals\(operation\)/);
  assert.match(serverSource, /deleteRecursively\(target\)/);
});
