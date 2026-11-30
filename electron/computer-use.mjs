import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const WINDOWS_WORKER_SCRIPT_PATH = fileURLToPath(
  new URL("./computer-use-win32.ps1", import.meta.url),
);

export const DEFAULT_MAX_SCREENSHOT_WIDTH = 1920;
const MIN_SCREENSHOT_WIDTH = 320;
const MAX_SCREENSHOT_WIDTH = 3840;
const DEFAULT_JPEG_QUALITY = 82;
const DEFAULT_ACTION_DELAY_MS = 90;
const MAX_WAIT_MS = 15_000;
const MAX_HOLD_MS = 5_000;
const MAX_TYPE_LENGTH = 10_000;
const WORKER_RESPONSE_PREFIX = "RENGE_CU:";
const WORKER_EVENT_PREFIX = "RENGE_CU_EVENT:";
export const COMPUTER_USE_REVOKED_MESSAGE = "用户按下实体键盘 Esc，已撤销授予 AI 的本次电脑操控权。立即停止本次操控，不要重试或继续原来的操控计划，等待用户的新指示。电脑操控开关保持不变，后续新任务仍可使用。";

function permissionRevokedError() {
  return Object.assign(new Error(COMPUTER_USE_REVOKED_MESSAGE), { code: "USER_PHYSICAL_ESC_CANCELLED" });
}

function isPermissionRevoked(value) {
  return value?.cancelledByUserEsc === true || value?.permissionRevoked === true
    || value?.code === "USER_PHYSICAL_ESC_CANCELLED";
}

function permissionRevokedResult(action, cancellation) {
  return {
    ok: false,
    action,
    cancelledByUserEsc: true,
    permissionRevoked: true,
    ...(cancellation ? { cancellation } : {}),
    summary: COMPUTER_USE_REVOKED_MESSAGE,
    content: [{ type: "text", text: COMPUTER_USE_REVOKED_MESSAGE }],
  };
}

const WIN_MODIFIER_KEYS = new Map([
  ["ctrl", { vk: 0x11, extended: false, name: "Ctrl" }],
  ["control", { vk: 0x11, extended: false, name: "Ctrl" }],
  ["lctrl", { vk: 0xA2, extended: false, name: "Ctrl" }],
  ["rctrl", { vk: 0xA3, extended: true, name: "Ctrl" }],
  ["shift", { vk: 0x10, extended: false, name: "Shift" }],
  ["lshift", { vk: 0xA0, extended: false, name: "Shift" }],
  ["rshift", { vk: 0xA1, extended: false, name: "Shift" }],
  ["alt", { vk: 0x12, extended: false, name: "Alt" }],
  ["option", { vk: 0x12, extended: false, name: "Alt" }],
  ["menu", { vk: 0x12, extended: false, name: "Alt" }],
  ["win", { vk: 0x5B, extended: true, name: "Win" }],
  ["meta", { vk: 0x5B, extended: true, name: "Win" }],
  ["super", { vk: 0x5B, extended: true, name: "Win" }],
  ["cmd", { vk: 0x5B, extended: true, name: "Win" }],
  ["command", { vk: 0x5B, extended: true, name: "Win" }],
]);

const WIN_SPECIAL_KEYS = new Map([
  ...WIN_MODIFIER_KEYS.entries(),
  ["enter", { vk: 0x0D, extended: false, name: "Enter" }],
  ["return", { vk: 0x0D, extended: false, name: "Enter" }],
  ["esc", { vk: 0x1B, extended: false, name: "Escape" }],
  ["escape", { vk: 0x1B, extended: false, name: "Escape" }],
  ["tab", { vk: 0x09, extended: false, name: "Tab" }],
  ["space", { vk: 0x20, extended: false, name: "Space" }],
  ["spacebar", { vk: 0x20, extended: false, name: "Space" }],
  [" ", { vk: 0x20, extended: false, name: "Space" }],
  ["backspace", { vk: 0x08, extended: false, name: "Backspace" }],
  ["bksp", { vk: 0x08, extended: false, name: "Backspace" }],
  ["delete", { vk: 0x2E, extended: true, name: "Delete" }],
  ["del", { vk: 0x2E, extended: true, name: "Delete" }],
  ["insert", { vk: 0x2D, extended: true, name: "Insert" }],
  ["ins", { vk: 0x2D, extended: true, name: "Insert" }],
  ["home", { vk: 0x24, extended: true, name: "Home" }],
  ["end", { vk: 0x23, extended: true, name: "End" }],
  ["pageup", { vk: 0x21, extended: true, name: "PageUp" }],
  ["pgup", { vk: 0x21, extended: true, name: "PageUp" }],
  ["pagedown", { vk: 0x22, extended: true, name: "PageDown" }],
  ["pgdn", { vk: 0x22, extended: true, name: "PageDown" }],
  ["up", { vk: 0x26, extended: true, name: "ArrowUp" }],
  ["arrowup", { vk: 0x26, extended: true, name: "ArrowUp" }],
  ["down", { vk: 0x28, extended: true, name: "ArrowDown" }],
  ["arrowdown", { vk: 0x28, extended: true, name: "ArrowDown" }],
  ["left", { vk: 0x25, extended: true, name: "ArrowLeft" }],
  ["arrowleft", { vk: 0x25, extended: true, name: "ArrowLeft" }],
  ["right", { vk: 0x27, extended: true, name: "ArrowRight" }],
  ["arrowright", { vk: 0x27, extended: true, name: "ArrowRight" }],
  ["capslock", { vk: 0x14, extended: false, name: "CapsLock" }],
  ["printscreen", { vk: 0x2C, extended: true, name: "PrintScreen" }],
  ["prtsc", { vk: 0x2C, extended: true, name: "PrintScreen" }],
  ["apps", { vk: 0x5D, extended: true, name: "ContextMenu" }],
  ["contextmenu", { vk: 0x5D, extended: true, name: "ContextMenu" }],
  ["volumeup", { vk: 0xAF, extended: true, name: "VolumeUp" }],
  ["volumedown", { vk: 0xAE, extended: true, name: "VolumeDown" }],
  ["volumemute", { vk: 0xAD, extended: true, name: "VolumeMute" }],
  ["mediaplaypause", { vk: 0xB3, extended: true, name: "MediaPlayPause" }],
  ["-", { vk: 0xBD, extended: false, name: "-" }],
  ["minus", { vk: 0xBD, extended: false, name: "-" }],
  ["=", { vk: 0xBB, extended: false, name: "=" }],
  ["equal", { vk: 0xBB, extended: false, name: "=" }],
  ["plus", { vk: 0xBB, extended: false, name: "=" }],
  ["[", { vk: 0xDB, extended: false, name: "[" }],
  ["bracketleft", { vk: 0xDB, extended: false, name: "[" }],
  ["]", { vk: 0xDD, extended: false, name: "]" }],
  ["bracketright", { vk: 0xDD, extended: false, name: "]" }],
  ["\\", { vk: 0xDC, extended: false, name: "\\" }],
  ["backslash", { vk: 0xDC, extended: false, name: "\\" }],
  [";", { vk: 0xBA, extended: false, name: ";" }],
  ["semicolon", { vk: 0xBA, extended: false, name: ";" }],
  ["'", { vk: 0xDE, extended: false, name: "'" }],
  ["quote", { vk: 0xDE, extended: false, name: "'" }],
  [",", { vk: 0xBC, extended: false, name: "," }],
  ["comma", { vk: 0xBC, extended: false, name: "," }],
  [".", { vk: 0xBE, extended: false, name: "." }],
  ["period", { vk: 0xBE, extended: false, name: "." }],
  ["/", { vk: 0xBF, extended: false, name: "/" }],
  ["slash", { vk: 0xBF, extended: false, name: "/" }],
  ["`", { vk: 0xC0, extended: false, name: "`" }],
  ["backquote", { vk: 0xC0, extended: false, name: "`" }],
]);

for (let fnIndex = 1; fnIndex <= 24; fnIndex += 1) {
  WIN_SPECIAL_KEYS.set(`f${fnIndex}`, {
    vk: 0x6F + fnIndex,
    extended: false,
    name: `F${fnIndex}`,
  });
}

function clampInteger(value, min, max, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

export function resolveVirtualKeyToken(rawToken) {
  const raw = String(rawToken ?? "");
  if (raw === " ") return WIN_SPECIAL_KEYS.get(" ");
  const token = raw.trim().toLowerCase();
  if (!token) throw new Error("按键名称不能为空");
  const special = WIN_SPECIAL_KEYS.get(token);
  if (special) return special;
  if (/^[a-z]$/.test(token)) {
    const upper = token.toUpperCase();
    return { vk: upper.charCodeAt(0), extended: false, name: upper };
  }
  if (/^[0-9]$/.test(token)) {
    return { vk: token.charCodeAt(0), extended: false, name: token };
  }
  throw new Error(`不支持的按键名称：${rawToken}`);
}

export function parseKeyChord(options = {}) {
  const explicitModifiers = Array.isArray(options.modifiers)
    ? options.modifiers.map((item) => String(item ?? "").trim()).filter(Boolean)
    : [];
  const rawKeys = Array.isArray(options.keys) && options.keys.length > 0
    ? options.keys.map((item) => String(item ?? ""))
    : typeof options.key === "string" && options.key.length > 0
      ? options.key === "+"
        ? ["+"]
        : options.key === " "
          ? [" "]
          : options.key
              .split("+")
              .map((part) => part.trim())
              .filter(Boolean)
      : [];
  const combined = [...explicitModifiers, ...rawKeys];
  if (combined.length === 0) {
    throw new Error("computer_keypress 需要提供 key 或 keys 参数");
  }
  const resolved = [];
  const seenVk = new Set();
  for (const token of combined) {
    const vkInfo = resolveVirtualKeyToken(token);
    if (seenVk.has(vkInfo.vk)) continue;
    seenVk.add(vkInfo.vk);
    resolved.push(vkInfo);
  }
  return resolved;
}

export function parseModifierKeys(modifiers) {
  if (!Array.isArray(modifiers) || modifiers.length === 0) return [];
  const resolved = [];
  const seen = new Set();
  for (const raw of modifiers) {
    const key = String(raw ?? "").trim().toLowerCase();
    if (!key) continue;
    const info = WIN_MODIFIER_KEYS.get(key);
    if (!info) {
      throw new Error(`不支持的修饰键：${raw}（可选 ctrl、shift、alt、win）`);
    }
    if (seen.has(info.vk)) continue;
    seen.add(info.vk);
    resolved.push(info);
  }
  return resolved;
}

export function computeDisplayCoordinateSpace(bounds, maxWidth = DEFAULT_MAX_SCREENSHOT_WIDTH) {
  const clampedMaxWidth = clampInteger(
    maxWidth,
    MIN_SCREENSHOT_WIDTH,
    MAX_SCREENSHOT_WIDTH,
    DEFAULT_MAX_SCREENSHOT_WIDTH,
  );
  const physWidth = Math.max(1, Math.round(Number(bounds?.width) || 1920));
  const physHeight = Math.max(1, Math.round(Number(bounds?.height) || 1080));
  const scale = physWidth > clampedMaxWidth ? clampedMaxWidth / physWidth : 1;
  const width = Math.max(1, Math.round(physWidth * scale));
  const height = Math.max(1, Math.round(physHeight * scale));
  return {
    width,
    height,
    scaleX: physWidth / width,
    scaleY: physHeight / height,
  };
}

export function mapLogicalToPhysicalPoint(point, display, maxWidth = DEFAULT_MAX_SCREENSHOT_WIDTH) {
  const x = Number(point?.x);
  const y = Number(point?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error("坐标 x 和 y 必须是有效数字");
  }
  const space = display.coordinateSpace ?? computeDisplayCoordinateSpace(display.bounds, maxWidth);
  const clampedX = Math.max(0, Math.min(space.width - 1, x));
  const clampedY = Math.max(0, Math.min(space.height - 1, y));
  const physX = display.bounds.x + Math.min(
    display.bounds.width - 1,
    Math.max(0, Math.floor(((clampedX + 0.5) * display.bounds.width) / space.width)),
  );
  const physY = display.bounds.y + Math.min(
    display.bounds.height - 1,
    Math.max(0, Math.floor(((clampedY + 0.5) * display.bounds.height) / space.height)),
  );
  return {
    x: Math.round(clampedX),
    y: Math.round(clampedY),
    physicalX: physX,
    physicalY: physY,
  };
}

export function mapPhysicalToLogicalPoint(physicalPoint, display, maxWidth = DEFAULT_MAX_SCREENSHOT_WIDTH) {
  const space = display.coordinateSpace ?? computeDisplayCoordinateSpace(display.bounds, maxWidth);
  const relX = Number(physicalPoint?.x ?? 0) - display.bounds.x;
  const relY = Number(physicalPoint?.y ?? 0) - display.bounds.y;
  const inside =
    relX >= 0
    && relY >= 0
    && relX < display.bounds.width
    && relY < display.bounds.height;
  const x = Math.max(
    0,
    Math.min(space.width - 1, Math.floor(((relX + 0.5) * space.width) / Math.max(1, display.bounds.width))),
  );
  const y = Math.max(
    0,
    Math.min(space.height - 1, Math.floor(((relY + 0.5) * space.height) / Math.max(1, display.bounds.height))),
  );
  return { x, y, inside };
}

function minimumJerk(tau) {
  const t = Math.max(0, Math.min(1, tau));
  return t * t * t * (10 - 15 * t + 6 * t * t);
}

export function generateHumanMousePath(startPoint, endPoint, options = {}) {
  const x0 = Math.round(Number(startPoint?.x ?? 0));
  const y0 = Math.round(Number(startPoint?.y ?? 0));
  const x1 = Math.round(Number(endPoint?.x ?? 0));
  const y1 = Math.round(Number(endPoint?.y ?? 0));
  const dx = x1 - x0;
  const dy = y1 - y0;
  const distance = Math.hypot(dx, dy);

  if (distance < 2) {
    return {
      points: [{ x: x1, y: y1 }],
      durationMs: 16,
      distance,
    };
  }

  // Fitts's Law inspired human movement duration (approx. 220ms short -> 820ms cross-screen).
  const fittsDuration = Math.round(Math.min(820, Math.max(220, 175 + Math.sqrt(distance) * 14.5)));
  const durationMs = options.durationMs !== undefined && options.durationMs !== null
    ? clampInteger(options.durationMs, 40, 4_000, fittsDuration)
    : fittsDuration;
  const steps = Math.min(120, Math.max(18, Math.round(durationMs / 8)));

  // Natural wrist-pivot arc perpendicular to movement vector.
  const nx = -dy / distance;
  const ny = dx / distance;
  const curvature = typeof options.curvature === "number" && Number.isFinite(options.curvature)
    ? options.curvature
    : 0.075;
  const sign = options.seed !== undefined
    ? (Number(options.seed) % 2 === 0 ? 1 : -1)
    : ((Math.abs(x0 + y1) % 2) === 0 ? 1 : -1);
  const arcOffset = Math.min(85, distance * curvature) * sign;

  const c1x = x0 + dx * 0.28 + nx * arcOffset * 0.95;
  const c1y = y0 + dy * 0.28 + ny * arcOffset * 0.95;
  const c2x = x0 + dx * 0.74 + nx * arcOffset * 0.4;
  const c2y = y0 + dy * 0.74 + ny * arcOffset * 0.4;

  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const u = minimumJerk(i / steps);
    const om = 1 - u;
    const bx = om * om * om * x0
      + 3 * om * om * u * c1x
      + 3 * om * u * u * c2x
      + u * u * u * x1;
    const by = om * om * om * y0
      + 3 * om * om * u * c1y
      + 3 * om * u * u * c2y
      + u * u * u * y1;
    points.push({ x: Math.round(bx), y: Math.round(by) });
  }
  points[0] = { x: x0, y: y0 };
  points[points.length - 1] = { x: x1, y: y1 };

  return {
    points,
    durationMs,
    distance,
  };
}

export function interpolateDragPoints(waypoints, totalSteps = 28) {
  if (!Array.isArray(waypoints) || waypoints.length < 2) {
    throw new Error("拖拽操作至少需要起点和终点两个坐标");
  }
  const points = [{ x: Math.round(waypoints[0].x), y: Math.round(waypoints[0].y) }];
  const segments = waypoints.length - 1;
  const stepsPerSegment = Math.max(4, Math.ceil(totalSteps / segments));
  for (let seg = 0; seg < segments; seg += 1) {
    const start = waypoints[seg];
    const end = waypoints[seg + 1];
    for (let step = 1; step <= stepsPerSegment; step += 1) {
      const t = minimumJerk(step / stepsPerSegment);
      points.push({
        x: Math.round(start.x + (end.x - start.x) * t),
        y: Math.round(start.y + (end.y - start.y) * t),
      });
    }
  }
  return points;
}

function abortableDelay(ms, signal) {
  const duration = Math.max(0, Math.round(Number(ms) || 0));
  if (signal?.aborted) return Promise.reject(new Error("电脑操控操作已中止"));
  if (duration <= 0) return Promise.resolve();
  return new Promise((resolvePromise, rejectPromise) => {
    const onAbort = () => {
      clearTimeout(timer);
      rejectPromise(new Error("电脑操控操作已中止"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolvePromise();
    }, duration);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function createWindowsComputerUseDriver({ spawnWorker = spawn } = {}) {
  let child = null;
  let requestCounter = 0;
  let startupError = null;
  const pending = new Map();
  const cancellationListeners = new Set();
  let permissionRevoked = false;

  const rejectAllPending = (error) => {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    pending.clear();
  };

  const revokePermission = () => {
    permissionRevoked = true;
    rejectAllPending(permissionRevokedError());
    for (const listener of cancellationListeners) listener();
  };

  const ensureWorker = () => {
    if (child && !child.killed && child.exitCode === null) return child;
    startupError = null;
    const proc = spawnWorker(
      "powershell.exe",
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-STA",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        WINDOWS_WORKER_SCRIPT_PATH,
      ],
      {
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    child = proc;
    let stderrBuffer = "";
    proc.stderr.on("data", (chunk) => {
      stderrBuffer = (stderrBuffer + chunk.toString("utf8")).slice(-4000);
    });
    const rl = createInterface({ input: proc.stdout, crlfDelay: Infinity });
    rl.on("line", (line) => {
      const trimmed = line.trim();
      const isEvent = trimmed.startsWith(WORKER_EVENT_PREFIX);
      if (!isEvent && !trimmed.startsWith(WORKER_RESPONSE_PREFIX)) return;
      let payload;
      try {
        const prefix = isEvent ? WORKER_EVENT_PREFIX : WORKER_RESPONSE_PREFIX;
        const json = Buffer.from(trimmed.slice(prefix.length), "base64").toString("utf8");
        payload = JSON.parse(json);
      } catch {
        return;
      }
      if (isEvent) {
        if (payload.type === "esc_cancelled" && payload.reason === "physical_escape") revokePermission();
        return;
      }
      const req = pending.get(String(payload?.id ?? ""));
      if (!req) return;
      if (isPermissionRevoked(payload.result)) {
        revokePermission();
        return;
      }
      pending.delete(String(payload.id));
      clearTimeout(req.timer);
      if (payload.ok) {
        if (req.op === "rearm") permissionRevoked = false;
        req.resolve(payload.result);
      }
      else req.reject(new Error(String(payload.error || "电脑操控原生执行失败")));
    });
    proc.on("error", (error) => {
      startupError = error;
      if (child === proc) child = null;
      rejectAllPending(error);
    });
    proc.on("close", (code) => {
      if (child === proc) child = null;
      const detail = stderrBuffer.trim();
      rejectAllPending(
        startupError
          ?? new Error(`电脑操控后台进程已退出（code=${String(code)}）${detail ? `：${detail}` : ""}`),
      );
    });
    return proc;
  };

  const callWorker = (op, params = {}, timeoutMs = 20_000) =>
    new Promise((resolvePromise, rejectPromise) => {
      if (permissionRevoked && !["state", "hide_cursor", "rearm"].includes(op)) {
        rejectPromise(permissionRevokedError());
        return;
      }
      const proc = ensureWorker();
      const id = `cu-${++requestCounter}`;
      const timer = setTimeout(() => {
        pending.delete(id);
        rejectPromise(new Error(`电脑操控操作 ${op} 超时`));
      }, timeoutMs);
      pending.set(id, { op, resolve: resolvePromise, reject: rejectPromise, timer });
      const encoded = Buffer.from(JSON.stringify({ id, op, ...params }), "utf8").toString("base64");
      proc.stdin.write(`${encoded}\n`, (error) => {
        if (!error) return;
        pending.delete(id);
        clearTimeout(timer);
        rejectPromise(error);
      });
    });

  return {
    platform: "win32",
    onPermissionRevoked(listener) {
      cancellationListeners.add(listener);
      return () => cancellationListeners.delete(listener);
    },
    rearm: () => callWorker("rearm"),
    getState: () => callWorker("state"),
    hideCursor: () => callWorker("hide_cursor"),
    capture: (params) => callWorker("capture", params, 25_000),
    move: (params) => callWorker("move", params),
    click: (params) => callWorker("click", params),
    drag: (params) => callWorker("drag", params, 25_000),
    scroll: (params) => callWorker("scroll", params),
    type: (params) => callWorker("type", params, 30_000),
    keypress: (params) => callWorker("keypress", params),
    dispose: () => {
      if (child && !child.killed) {
        try {
          child.stdin.end();
        } catch {}
        child.kill();
      }
      child = null;
      rejectAllPending(new Error("电脑操控服务已关闭"));
    },
  };
}

function createUnixFallbackDriver({ screen, desktopCapturer } = {}) {
  const getElectronDisplays = () => {
    const displays = screen?.getAllDisplays?.() ?? [];
    const primaryId = screen?.getPrimaryDisplay?.()?.id;
    const cursor = screen?.getCursorScreenPoint?.() ?? { x: 0, y: 0 };
    return {
      cursor: { x: Math.round(cursor.x), y: Math.round(cursor.y) },
      activeWindow: null,
      displays: displays.length > 0
        ? displays.map((item, index) => ({
            id: String(index),
            electronDisplayId: String(item.id),
            name: item.label || `Display ${index + 1}`,
            primary: item.id === primaryId || index === 0,
            scaleFactor: Number(item.scaleFactor) || 1,
            bounds: { ...item.bounds },
            workArea: { ...item.workArea },
          }))
        : [{
            id: "0",
            name: "Primary",
            primary: true,
            scaleFactor: 1,
            bounds: { x: 0, y: 0, width: 1920, height: 1080 },
            workArea: { x: 0, y: 0, width: 1920, height: 1080 },
          }],
    };
  };

  return {
    platform: process.platform,
    async getState() {
      return getElectronDisplays();
    },
    async capture({ srcX, srcY, srcW, srcH, outW, outH, format }) {
      const state = getElectronDisplays();
      if (process.platform === "darwin") {
        const dir = await mkdtemp(join(tmpdir(), "renge-cu-"));
        const ext = format === "png" ? "png" : "jpg";
        const file = join(dir, `cap.${ext}`);
        try {
          await execFileAsync("screencapture", [
            "-x",
            "-t",
            ext,
            "-R",
            `${srcX},${srcY},${srcW},${srcH}`,
            file,
          ]);
          const data = (await readFile(file)).toString("base64");
          return { ...state, data };
        } finally {
          await rm(dir, { recursive: true, force: true });
        }
      }
      if (desktopCapturer?.getSources) {
        const sources = await desktopCapturer.getSources({
          types: ["screen"],
          thumbnailSize: { width: outW, height: outH },
        });
        const source = sources[0];
        if (source?.thumbnail && !source.thumbnail.isEmpty()) {
          const buf = format === "png"
            ? source.thumbnail.toPNG()
            : source.thumbnail.toJPEG(DEFAULT_JPEG_QUALITY);
          return { ...state, data: buf.toString("base64") };
        }
      }
      throw new Error(`当前系统 (${process.platform}) 无法捕获屏幕截图`);
    },
    async move({ x, y }) {
      if (process.platform === "linux") {
        await execFileAsync("xdotool", ["mousemove", "--sync", String(x), String(y)]);
      } else if (process.platform === "darwin") {
        await execFileAsync("osascript", [
          "-l",
          "JavaScript",
          "-e",
          `ObjC.import('CoreGraphics'); const e = $.CGEventCreateMouseEvent(null, $.kCGEventMouseMoved, {x:${x}, y:${y}}, $.kCGMouseButtonLeft); $.CGEventPost($.kCGHIDEventTap, e);`,
        ]);
      }
      return getElectronDisplays();
    },
    async click({ x, y, button = "left", clickCount = 1 }) {
      if (x !== null && x !== undefined && y !== null && y !== undefined) {
        await this.move({ x, y });
      }
      if (process.platform === "linux") {
        const btn = button === "right" ? "3" : button === "middle" ? "2" : "1";
        await execFileAsync("xdotool", ["click", "--repeat", String(clickCount), btn]);
      } else if (process.platform === "darwin") {
        const pt = x !== null && x !== undefined ? { x, y } : getElectronDisplays().cursor;
        const downType = button === "right" ? "$.kCGEventRightMouseDown" : "$.kCGEventLeftMouseDown";
        const upType = button === "right" ? "$.kCGEventRightMouseUp" : "$.kCGEventLeftMouseUp";
        const btnConst = button === "right" ? "$.kCGMouseButtonRight" : "$.kCGMouseButtonLeft";
        await execFileAsync("osascript", [
          "-l",
          "JavaScript",
          "-e",
          `ObjC.import('CoreGraphics'); for (let i=1;i<=${clickCount};i++){ const d=$.CGEventCreateMouseEvent(null,${downType},{x:${pt.x},y:${pt.y}},${btnConst}); $.CGEventSetIntegerValueField(d,$.kCGMouseEventClickState,i); $.CGEventPost($.kCGHIDEventTap,d); delay(0.02); const u=$.CGEventCreateMouseEvent(null,${upType},{x:${pt.x},y:${pt.y}},${btnConst}); $.CGEventSetIntegerValueField(u,$.kCGMouseEventClickState,i); $.CGEventPost($.kCGHIDEventTap,u); }`,
        ]);
      }
      return getElectronDisplays();
    },
    async drag({ points, button = "left" }) {
      if (!points?.length) return getElectronDisplays();
      const first = points[0];
      const last = points.at(-1);
      if (process.platform === "linux") {
        const btn = button === "right" ? "3" : button === "middle" ? "2" : "1";
        await execFileAsync("xdotool", [
          "mousemove",
          String(first.x),
          String(first.y),
          "mousedown",
          btn,
          "mousemove",
          "--sync",
          String(last.x),
          String(last.y),
          "mouseup",
          btn,
        ]);
      }
      return getElectronDisplays();
    },
    async scroll({ x, y, verticalDelta }) {
      if (x !== null && x !== undefined && y !== null && y !== undefined) {
        await this.move({ x, y });
      }
      if (process.platform === "linux" && verticalDelta !== 0) {
        const btn = verticalDelta > 0 ? "4" : "5";
        const clicks = Math.max(1, Math.round(Math.abs(verticalDelta) / 120));
        await execFileAsync("xdotool", ["click", "--repeat", String(clicks), btn]);
      }
      return getElectronDisplays();
    },
    async type({ text, submit }) {
      if (process.platform === "linux") {
        await execFileAsync("xdotool", ["type", "--clearmodifiers", "--", String(text ?? "")]);
        if (submit) await execFileAsync("xdotool", ["key", "Return"]);
      } else if (process.platform === "darwin") {
        await execFileAsync("osascript", [
          "-e",
          `tell application "System Events" to keystroke ${JSON.stringify(String(text ?? ""))}${submit ? " & return" : ""}`,
        ]);
      }
      return getElectronDisplays();
    },
    async keypress({ chord }) {
      if (process.platform === "linux") {
        const keySpec = chord.map((item) => item.name).join("+");
        await execFileAsync("xdotool", ["key", keySpec]);
      }
      return getElectronDisplays();
    },
    dispose() {},
  };
}

export function createComputerUseManager({
  driver,
  screen,
  desktopCapturer,
  maxScreenshotWidth = DEFAULT_MAX_SCREENSHOT_WIDTH,
} = {}) {
  const backend =
    driver
    ?? (process.platform === "win32"
      ? createWindowsComputerUseDriver()
      : createUnixFallbackDriver({ screen, desktopCapturer }));
  let lastDisplayId = null;
  let cancellationController = new AbortController();
  let rearmPromise = null;
  const cancellationListeners = new Set();
  const activeOwners = new Map();
  let lastOwner = { sessionId: "", runId: "" };
  const revokePermission = () => {
    if (cancellationController.signal.aborted) return;
    const id = randomUUID();
    cancellationController.abort(Object.assign(permissionRevokedError(), { cancellationId: id }));
    const owners = activeOwners.size ? [...activeOwners.values()] : [lastOwner];
    const notified = new Set();
    for (const owner of owners) {
      const key = JSON.stringify(owner);
      if (notified.has(key)) continue;
      notified.add(key);
      const event = { id, reason: "physical_escape", ...owner };
      for (const listener of cancellationListeners) listener(event);
    }
  };
  const unsubscribeCancellation = backend.onPermissionRevoked?.(revokePermission);
  const checkPermission = (rawState) => {
    if (isPermissionRevoked(rawState)) throw permissionRevokedError();
  };

  const decorateState = (rawState, currentMaxWidth = maxScreenshotWidth) => {
    checkPermission(rawState);
    const displays = (Array.isArray(rawState?.displays) ? rawState.displays : []).map((display, index) => {
      const id = String(display.id ?? index);
      const coordinateSpace = computeDisplayCoordinateSpace(display.bounds, currentMaxWidth);
      return {
        id,
        name: String(display.name ?? `Display ${index + 1}`),
        primary: Boolean(display.primary),
        scaleFactor: Number(display.scaleFactor) || 1,
        bounds: display.bounds,
        workArea: display.workArea ?? display.bounds,
        coordinateSpace: {
          width: coordinateSpace.width,
          height: coordinateSpace.height,
        },
      };
    });
    const cursorPhysical = rawState?.cursor ?? { x: 0, y: 0 };
    const cursorDisplay =
      displays.find((d) => mapPhysicalToLogicalPoint(cursorPhysical, d, currentMaxWidth).inside)
      ?? displays.find((d) => d.primary)
      ?? displays[0]
      ?? null;
    const cursorLogical = cursorDisplay
      ? mapPhysicalToLogicalPoint(cursorPhysical, cursorDisplay, currentMaxWidth)
      : { x: 0, y: 0, inside: false };
    return {
      displays,
      cursor: cursorDisplay
        ? {
            displayId: cursorDisplay.id,
            x: cursorLogical.x,
            y: cursorLogical.y,
            physicalX: cursorPhysical.x,
            physicalY: cursorPhysical.y,
          }
        : { displayId: "0", x: 0, y: 0, physicalX: cursorPhysical.x, physicalY: cursorPhysical.y },
      activeWindow: rawState?.activeWindow ?? null,
    };
  };

  const resolveDisplay = (displays, requestedDisplayId) => {
    if (!displays.length) throw new Error("未检测到可用显示器");
    const requested = String(requestedDisplayId ?? "").trim();
    if (requested) {
      const matched = displays.find(
        (d) => d.id === requested || d.name.toLowerCase() === requested.toLowerCase(),
      );
      if (!matched) {
        throw new Error(
          `找不到显示器 "${requested}"，可用 displayId：${displays.map((d) => d.id).join(", ")}`,
        );
      }
      return matched;
    }
    if (lastDisplayId) {
      const remembered = displays.find((d) => d.id === lastDisplayId);
      if (remembered) return remembered;
    }
    return displays.find((d) => d.primary) ?? displays[0];
  };

  const captureScreenshot = async (options = {}, signal) => {
    signal?.throwIfAborted();
    const requestedMaxWidth = clampInteger(
      options.maxWidth,
      MIN_SCREENSHOT_WIDTH,
      MAX_SCREENSHOT_WIDTH,
      maxScreenshotWidth,
    );
    const rawState = await backend.getState();
    signal?.throwIfAborted();
    const state = decorateState(rawState, requestedMaxWidth);
    const display = resolveDisplay(state.displays, options.displayId);
    lastDisplayId = display.id;

    const space = display.coordinateSpace;
    const drawCursor = options.showCursor !== false;
    const region = options.region && typeof options.region === "object" ? options.region : null;
    let srcX = display.bounds.x;
    let srcY = display.bounds.y;
    let srcW = display.bounds.width;
    let srcH = display.bounds.height;
    let outW = space.width;
    let outH = space.height;
    let regionSummary = null;

    if (region) {
      const rx = clampInteger(region.x, 0, space.width - 1, 0);
      const ry = clampInteger(region.y, 0, space.height - 1, 0);
      const rw = clampInteger(region.width, 16, space.width - rx, Math.min(400, space.width - rx));
      const rh = clampInteger(region.height, 16, space.height - ry, Math.min(300, space.height - ry));
      const topLeft = mapLogicalToPhysicalPoint({ x: rx, y: ry }, display, requestedMaxWidth);
      const bottomRight = mapLogicalToPhysicalPoint(
        { x: rx + rw - 1, y: ry + rh - 1 },
        display,
        requestedMaxWidth,
      );
      srcX = topLeft.physicalX;
      srcY = topLeft.physicalY;
      srcW = Math.max(1, bottomRight.physicalX - topLeft.physicalX + 1);
      srcH = Math.max(1, bottomRight.physicalY - topLeft.physicalY + 1);
      // Preserve crisp native pixels for region zoom unless wider than requestedMaxWidth.
      if (srcW > requestedMaxWidth) {
        const s = requestedMaxWidth / srcW;
        outW = requestedMaxWidth;
        outH = Math.max(1, Math.round(srcH * s));
      } else {
        outW = srcW;
        outH = srcH;
      }
      regionSummary = {
        x: rx,
        y: ry,
        width: rw,
        height: rh,
        imageWidth: outW,
        imageHeight: outH,
      };
    }

    const format = options.format === "png" || (region && options.format !== "jpeg") ? "png" : "jpeg";
    const quality = clampInteger(options.quality, 20, 100, DEFAULT_JPEG_QUALITY);
    let captured;
    try {
      captured = await backend.capture({
        srcX,
        srcY,
        srcW,
        srcH,
        outW,
        outH,
        drawCursor,
        format,
        quality,
      });
    } catch (captureError) {
      signal?.throwIfAborted();
      if (isPermissionRevoked(captureError)) throw captureError;
      if (!desktopCapturer?.getSources) throw captureError;
      const thumbW = region ? display.bounds.width : outW;
      const thumbH = region ? display.bounds.height : outH;
      const sources = await desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: { width: thumbW, height: thumbH },
      });
      const displayIdx = Number(display.id);
      const matchedSource =
        (Number.isInteger(displayIdx) && sources[displayIdx]) || sources[0];
      if (!matchedSource?.thumbnail || matchedSource.thumbnail.isEmpty()) {
        throw captureError;
      }
      let img = matchedSource.thumbnail;
      if (region) {
        const relX = Math.max(0, srcX - display.bounds.x);
        const relY = Math.max(0, srcY - display.bounds.y);
        img = img.crop({ x: relX, y: relY, width: srcW, height: srcH });
      }
      const size = img.getSize();
      if (size.width !== outW || size.height !== outH) {
        img = img.resize({ width: outW, height: outH, quality: "good" });
      }
      const buf = format === "png" ? img.toPNG() : img.toJPEG(quality);
      captured = {
        ...rawState,
        data: buf.toString("base64"),
      };
    }
    signal?.throwIfAborted();
    const postState = decorateState(captured, requestedMaxWidth);
    const mimeType = format === "png" ? "image/png" : "image/jpeg";
    const summaryLines = [
      regionSummary
        ? `已截取显示器 ${display.id} 局部放大区域：起点 (${regionSummary.x}, ${regionSummary.y})，逻辑区域 ${regionSummary.width}x${regionSummary.height}，输出像素 ${outW}x${outH}。`
        : `已截取显示器 ${display.id} 全屏画面：坐标空间 ${space.width}x${space.height}（x ∈ [0, ${space.width - 1}], y ∈ [0, ${space.height - 1}]）。`,
      regionSummary
        ? `提示：后续点击/移动仍使用显示器 ${display.id} 的全屏坐标空间 ${space.width}x${space.height}；局部图内位置 (px, py) 对应全屏坐标约 (${regionSummary.x} + px * ${regionSummary.width} / ${outW}, ${regionSummary.y} + py * ${regionSummary.height} / ${outH})。`
        : "请直接按此截图的像素坐标 (x, y) 调用 computer_click / computer_move / computer_drag / computer_scroll。",
      `当前鼠标位置：(${postState.cursor.x}, ${postState.cursor.y}) [displayId=${postState.cursor.displayId}]`,
      postState.activeWindow?.title ? `当前前台窗口：${postState.activeWindow.title}` : "",
    ].filter(Boolean);

    return {
      ok: true,
      action: "screenshot",
      displayId: display.id,
      width: space.width,
      height: space.height,
      imageWidth: outW,
      imageHeight: outH,
      mimeType,
      ...(regionSummary ? { region: regionSummary } : {}),
      cursor: postState.cursor,
      activeWindow: postState.activeWindow,
      content: [
        { type: "text", text: summaryLines.join("\n") },
        { type: "image", mimeType, data: captured.data },
      ],
    };
  };

  const finalizeActionResult = async (action, summary, postRawState, options = {}, signal) => {
    checkPermission(postRawState);
    const delayMs = clampInteger(options.delayMs, 0, 5_000, DEFAULT_ACTION_DELAY_MS);
    await abortableDelay(delayMs, signal);
    if (options.screenshot === true) {
      const shot = await captureScreenshot({
        displayId: options.displayId ?? lastDisplayId ?? undefined,
        showCursor: options.showCursor,
      }, signal);
      const mergedText = [summary, ...(shot.content?.[0]?.text ? [shot.content[0].text] : [])].join("\n");
      return {
        ...shot,
        action,
        summary,
        content: [
          { type: "text", text: mergedText },
          ...shot.content.slice(1),
        ],
      };
    }
    const postState = decorateState(postRawState);
    return {
      ok: true,
      action,
      summary,
      displayId: lastDisplayId ?? postState.cursor.displayId,
      cursor: postState.cursor,
      activeWindow: postState.activeWindow,
    };
  };

  const withEscapeCancellation = (execute) => async (rawRequest = {}, signal) => {
    if (signal?.aborted) throw new Error("电脑操控操作已中止");
    const action = String(rawRequest?.action ?? "").trim();
    const owner = {
      sessionId: String(rawRequest.controlContext?.sessionId ?? ""),
      runId: String(rawRequest.controlContext?.runId ?? ""),
    };
    const ownerToken = Symbol();
    activeOwners.set(ownerToken, owner);
    lastOwner = owner;
    // Reset only for a new call; operations already in flight retain their aborted signal.
    if (cancellationController.signal.aborted && !rearmPromise) {
      cancellationController = new AbortController();
      rearmPromise = Promise.resolve().then(() => backend.rearm?.()).finally(() => { rearmPromise = null; });
    }
    const permissionSignal = cancellationController.signal;
    const combinedSignal = signal ? AbortSignal.any([signal, permissionSignal]) : permissionSignal;
    try {
      if (rearmPromise) await rearmPromise;
      if (permissionSignal.aborted) throw permissionRevokedError();
      const result = await execute(rawRequest, combinedSignal);
      if (permissionSignal.aborted) throw permissionRevokedError();
      return result;
    } catch (error) {
      if (isPermissionRevoked(error) || permissionSignal.aborted) {
        if (isPermissionRevoked(error) && permissionSignal === cancellationController.signal) revokePermission();
        return permissionRevokedResult(action, {
          id: permissionSignal.reason?.cancellationId,
          reason: "physical_escape",
          ...owner,
        });
      }
      throw error;
    } finally {
      activeOwners.delete(ownerToken);
    }
  };

  return {
    onControlCancelled(listener) {
      cancellationListeners.add(listener);
      return () => cancellationListeners.delete(listener);
    },
    execute: withEscapeCancellation(async (rawRequest, signal) => {
      const action = String(rawRequest?.action ?? "").trim();
      switch (action) {
        case "screen_info": {
          const state = decorateState(await backend.getState());
          if (!lastDisplayId && state.displays[0]) {
            lastDisplayId = (state.displays.find((d) => d.primary) ?? state.displays[0]).id;
          }
          return {
            ok: true,
            action: "screen_info",
            displays: state.displays,
            cursor: state.cursor,
            activeWindow: state.activeWindow,
          };
        }
        case "screenshot":
          return captureScreenshot(rawRequest, signal);
        case "hide_cursor": {
          const rawPost = backend.hideCursor ? await backend.hideCursor() : await backend.getState();
          const postState = decorateState(rawPost);
          return {
            ok: true,
            action: "hide_cursor",
            cursor: postState.cursor,
            overlayVisible: Boolean(rawPost?.overlayVisible),
          };
        }
        case "move": {
          const state = decorateState(await backend.getState());
          const display = resolveDisplay(state.displays, rawRequest.displayId);
          lastDisplayId = display.id;
          const mapped = mapLogicalToPhysicalPoint(
            { x: rawRequest.x, y: rawRequest.y },
            display,
            maxScreenshotWidth,
          );
          const trajectory = generateHumanMousePath(
            { x: state.cursor.physicalX, y: state.cursor.physicalY },
            { x: mapped.physicalX, y: mapped.physicalY },
            { durationMs: rawRequest.durationMs },
          );
          const rawPost = await backend.move({
            x: mapped.physicalX,
            y: mapped.physicalY,
            points: trajectory.points,
            durationMs: trajectory.durationMs,
          });
          return finalizeActionResult(
            "move",
            `已移动鼠标至 (${mapped.x}, ${mapped.y}) [displayId=${display.id}]。`,
            rawPost,
            { ...rawRequest, delayMs: rawRequest.delayMs ?? 30 },
            signal,
          );
        }
        case "click": {
          const state = decorateState(await backend.getState());
          const display = resolveDisplay(state.displays, rawRequest.displayId);
          lastDisplayId = display.id;
          const hasPoint = rawRequest.x !== undefined && rawRequest.x !== null
            && rawRequest.y !== undefined && rawRequest.y !== null;
          const mapped = hasPoint
            ? mapLogicalToPhysicalPoint({ x: rawRequest.x, y: rawRequest.y }, display, maxScreenshotWidth)
            : null;
          const trajectory = mapped
            ? generateHumanMousePath(
                { x: state.cursor.physicalX, y: state.cursor.physicalY },
                { x: mapped.physicalX, y: mapped.physicalY },
                { durationMs: rawRequest.moveDurationMs },
              )
            : null;
          const button = ["left", "right", "middle"].includes(String(rawRequest.button ?? "left"))
            ? String(rawRequest.button ?? "left")
            : "left";
          const clickCount = clampInteger(
            rawRequest.clickCount ?? (rawRequest.doubleClick === true ? 2 : 1),
            1,
            3,
            1,
          );
          const holdMs = clampInteger(rawRequest.holdMs, 35, MAX_HOLD_MS, 50);
          const modifiers = parseModifierKeys(rawRequest.modifiers);
          const rawPost = await backend.click({
            x: mapped ? mapped.physicalX : null,
            y: mapped ? mapped.physicalY : null,
            ...(trajectory
              ? { points: trajectory.points, durationMs: trajectory.durationMs }
              : {}),
            button,
            clickCount,
            holdMs,
            modifiers,
          });
          const clickLabel = clickCount === 2 ? "双击" : clickCount === 3 ? "三击" : "单击";
          const btnLabel = button === "right" ? "右键" : button === "middle" ? "中键" : "左键";
          const modLabel = modifiers.length > 0 ? `${modifiers.map((m) => m.name).join("+")}+` : "";
          const posLabel = mapped ? `(${mapped.x}, ${mapped.y})` : "当前光标处";
          return finalizeActionResult(
            "click",
            `已执行鼠标${modLabel}${btnLabel}${clickLabel}：${posLabel} [displayId=${display.id}]。`,
            rawPost,
            rawRequest,
            signal,
          );
        }
        case "drag": {
          const state = decorateState(await backend.getState());
          const display = resolveDisplay(state.displays, rawRequest.displayId);
          lastDisplayId = display.id;
          const rawWaypoints = Array.isArray(rawRequest.path) && rawRequest.path.length >= 2
            ? rawRequest.path
            : [
                { x: rawRequest.startX, y: rawRequest.startY },
                { x: rawRequest.endX, y: rawRequest.endY },
              ];
          const mappedWaypoints = rawWaypoints.map((pt) =>
            mapLogicalToPhysicalPoint(pt, display, maxScreenshotWidth),
          );
          const firstPhysical = {
            x: mappedWaypoints[0].physicalX,
            y: mappedWaypoints[0].physicalY,
          };
          const approach = generateHumanMousePath(
            { x: state.cursor.physicalX, y: state.cursor.physicalY },
            firstPhysical,
          );
          const dragDistance = mappedWaypoints.reduce((sum, pt, idx) => {
            if (idx === 0) return 0;
            const prev = mappedWaypoints[idx - 1];
            return sum + Math.hypot(pt.physicalX - prev.physicalX, pt.physicalY - prev.physicalY);
          }, 0);
          const defaultDragDuration = Math.round(
            Math.min(1100, Math.max(300, 220 + Math.sqrt(dragDistance) * 15)),
          );
          const durationMs = clampInteger(rawRequest.durationMs, 80, 5_000, defaultDragDuration);
          const physicalPoints = interpolateDragPoints(
            mappedWaypoints.map((pt) => ({ x: pt.physicalX, y: pt.physicalY })),
            clampInteger(rawRequest.steps, 12, 120, Math.max(24, Math.round(durationMs / 8))),
          );
          const stepDelayMs = Math.max(5, Math.round(durationMs / Math.max(1, physicalPoints.length - 1)));
          const button = ["left", "right", "middle"].includes(String(rawRequest.button ?? "left"))
            ? String(rawRequest.button ?? "left")
            : "left";
          const modifiers = parseModifierKeys(rawRequest.modifiers);
          const rawPost = await backend.drag({
            ...(approach.distance >= 3
              ? {
                  approachPoints: approach.points,
                  approachDurationMs: approach.durationMs,
                }
              : {}),
            points: physicalPoints,
            durationMs,
            button,
            stepDelayMs,
            modifiers,
          });
          const first = mappedWaypoints[0];
          const last = mappedWaypoints.at(-1);
          return finalizeActionResult(
            "drag",
            `已拖拽鼠标：(${first.x}, ${first.y}) -> (${last.x}, ${last.y}) [displayId=${display.id}]。`,
            rawPost,
            rawRequest,
            signal,
          );
        }
        case "scroll": {
          const state = decorateState(await backend.getState());
          const display = resolveDisplay(state.displays, rawRequest.displayId);
          lastDisplayId = display.id;
          const hasPoint = rawRequest.x !== undefined && rawRequest.x !== null
            && rawRequest.y !== undefined && rawRequest.y !== null;
          const mapped = hasPoint
            ? mapLogicalToPhysicalPoint({ x: rawRequest.x, y: rawRequest.y }, display, maxScreenshotWidth)
            : null;
          const trajectory = mapped
            ? generateHumanMousePath(
                { x: state.cursor.physicalX, y: state.cursor.physicalY },
                { x: mapped.physicalX, y: mapped.physicalY },
              )
            : null;
          const direction = String(rawRequest.direction ?? "").trim().toLowerCase();
          const clicks = clampInteger(rawRequest.clicks ?? rawRequest.amount, 1, 50, 3);
          let verticalDelta = 0;
          let horizontalDelta = 0;
          if (rawRequest.deltaY !== undefined || rawRequest.deltaX !== undefined) {
            const dy = Number(rawRequest.deltaY ?? 0);
            const dx = Number(rawRequest.deltaX ?? 0);
            // Positive deltaY scrolls down (negative Win32 wheel delta), matching web/Codex convention.
            if (Number.isFinite(dy) && dy !== 0) {
              verticalDelta = -Math.sign(dy) * Math.max(120, Math.round((Math.abs(dy) / 100) * 120));
            }
            if (Number.isFinite(dx) && dx !== 0) {
              horizontalDelta = Math.sign(dx) * Math.max(120, Math.round((Math.abs(dx) / 100) * 120));
            }
          } else {
            const dir = direction || "down";
            if (dir === "up") verticalDelta = clicks * 120;
            else if (dir === "down") verticalDelta = -clicks * 120;
            else if (dir === "right") horizontalDelta = clicks * 120;
            else if (dir === "left") horizontalDelta = -clicks * 120;
            else throw new Error(`不支持的滚动方向：${direction}`);
          }
          const modifiers = parseModifierKeys(rawRequest.modifiers);
          const rawPost = await backend.scroll({
            x: mapped ? mapped.physicalX : null,
            y: mapped ? mapped.physicalY : null,
            ...(trajectory
              ? { points: trajectory.points, durationMs: trajectory.durationMs }
              : {}),
            verticalDelta,
            horizontalDelta,
            modifiers,
          });
          return finalizeActionResult(
            "scroll",
            `已滚动屏幕${mapped ? `于 (${mapped.x}, ${mapped.y})` : ""}（vertical=${verticalDelta}, horizontal=${horizontalDelta}）。`,
            rawPost,
            rawRequest,
            signal,
          );
        }
        case "type": {
          const text = String(rawRequest.text ?? "");
          if (!text) throw new Error("computer_type 的 text 不能为空");
          if (text.length > MAX_TYPE_LENGTH) {
            throw new Error(`单次输入文本不能超过 ${MAX_TYPE_LENGTH} 个字符`);
          }
          const charDelayMs = clampInteger(rawRequest.charDelayMs, 0, 200, 4);
          const submit = rawRequest.submit === true || rawRequest.pressEnter === true;
          const rawPost = await backend.type({ text, charDelayMs, submit });
          return finalizeActionResult(
            "type",
            `已输入 ${text.length} 个字符${submit ? "并按下 Enter" : ""}。`,
            rawPost,
            rawRequest,
            signal,
          );
        }
        case "keypress": {
          const chord = parseKeyChord(rawRequest);
          const repeat = clampInteger(rawRequest.repeat, 1, 20, 1);
          const holdMs = clampInteger(rawRequest.holdMs, 10, MAX_HOLD_MS, 20);
          const rawPost = await backend.keypress({ chord, repeat, holdMs });
          const chordLabel = chord.map((item) => item.name).join("+");
          return finalizeActionResult(
            "keypress",
            `已发送按键：${chordLabel}${repeat > 1 ? ` ×${repeat}` : ""}。`,
            rawPost,
            rawRequest,
            signal,
          );
        }
        case "wait": {
          const ms = clampInteger(rawRequest.ms ?? rawRequest.durationMs, 50, MAX_WAIT_MS, 1000);
          await abortableDelay(ms, signal);
          if (rawRequest.screenshot !== false) {
            const shot = await captureScreenshot({
              displayId: rawRequest.displayId ?? lastDisplayId ?? undefined,
              showCursor: rawRequest.showCursor,
            }, signal);
            return {
              ...shot,
              action: "wait",
              waitedMs: ms,
              summary: `已等待 ${ms}ms 并更新屏幕截图。`,
              content: [
                {
                  type: "text",
                  text: `已等待 ${ms}ms。\n${shot.content?.[0]?.text ?? ""}`.trim(),
                },
                ...shot.content.slice(1),
              ],
            };
          }
          const postState = decorateState(await backend.getState());
          return {
            ok: true,
            action: "wait",
            waitedMs: ms,
            summary: `已等待 ${ms}ms。`,
            cursor: postState.cursor,
            activeWindow: postState.activeWindow,
          };
        }
        default:
          throw new Error(`未知电脑操控动作：${action}`);
      }
    }),
    dispose() {
      unsubscribeCancellation?.();
      cancellationListeners.clear();
      backend.dispose?.();
    },
  };
}
