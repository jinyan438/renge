import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { MessageChannel } from "node:worker_threads";
import { getCodeReviewSnapshot, getCodeReviewFile } from "./code-review.mjs";
import { readAppData, writeAppData, clearAppData, requestAppDataStore, retainAppDataStore, releaseAppDataStore } from "./app-data-store-client.mjs";
import { createReadStream, createWriteStream } from "node:fs";
import { copyFile, cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { homedir, networkInterfaces, tmpdir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, normalize, relative, resolve, sep } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { EnvHttpProxyAgent } from "undici";
import { unzipCompleteBackup } from "./src/completeBackupArchive.mjs";
import { COMPLETE_BACKUP_MAX_ARCHIVE_BYTES, COMPLETE_BACKUP_MAX_EXTRACTED_BYTES, completeBackupSizeLimitError } from "./src/completeBackupLimits.mjs";
import { createUpstreamDispatcherCache, describeUpstreamNetworkError } from "./src/upstreamNetworkUtils.mjs";
import { createHtmlPreviewImageDispatcher, createHtmlPreviewImageHandler } from "./src/htmlPreviewImageProxy.mjs";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import {
  buildResponsesApiRequest,
  normalizeProviderApiType,
} from "./src/responsesApiUtils.mjs";
import { createRengePiHost } from "./pi/renge-pi-host.mjs";
import { workspaceFileOperation } from "./workspace-files-store.mjs";
import { executeMemoryCodingTool } from "./pi/memory-file-tools.mjs";
import { createRengePiWorkerHost } from "./pi/host-worker-client.mjs";
import { isPiPackageSource } from "./pi/pi-package-manager.mjs";
import {
  callPiMcpTool,
  discoverPiMcpTools,
} from "./pi/pi-mcp-adapter-bridge.mjs";
import { createComputerUseManager } from "./electron/computer-use.mjs";
import { createJevManager } from "./rewrite/jevManager.mjs";
import {
  runFullTextRewrite,
  runPartialTextRewrite,
  scoreReplyText,
} from "./rewrite/pipeline.mjs";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const distDir = resolve(__dirname, "dist");
const defaultPort = Number(process.env.PORT ?? 5190);
const windowsInternetSettingsKey = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings";
const appDataFileName = "app-data.json";

const completeBackupManagedRoots = [
  ".pi",
  "extensions",
  "generated-images",
  "session-images",
  "skills",
  "tavern-files",
  "tavern-script-assets",
];
const tavernModuleProxyVersion = "2";
const MAX_TAVERN_MODULE_PROXY_CACHE_ENTRIES = 128;
const MAX_JSON_REQUEST_BODY_BYTES = 256 * 1024 * 1024;
const MAX_APP_DATA_REQUEST_BYTES = 512 * 1024 * 1024;
const MAX_PC_READ_FILE_BYTES = 32 * 1024 * 1024;
const tavernModuleProxyCache = new Map();
let serverComputerUseManager = null;
const computerUseEventResponses = new Set();

function isComputerUseRequestAllowed(request) {
  const remoteAddr = String(request.socket?.remoteAddress ?? "").trim();
  return ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(remoteAddr)
    || process.env.RENGE_COMPUTER_USE_REMOTE === "1";
}

function getServerComputerUseManager() {
  if (!serverComputerUseManager) {
    serverComputerUseManager = createComputerUseManager();
    serverComputerUseManager.onControlCancelled((event) => {
      const message = `data: ${JSON.stringify(event)}\n\n`;
      for (const response of computerUseEventResponses) {
        if (!response.destroyed && !response.writableEnded) response.write(message);
      }
    });
  }
  return serverComputerUseManager;
}

function readWindowsInternetSetting(valueName) {
  if (process.platform !== "win32") return "";
  try {
    const output = execFileSync(
      "reg.exe",
      ["query", windowsInternetSettingsKey, "/v", valueName],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true },
    );
    const match = output.match(new RegExp(`^\\s*${valueName}\\s+REG_\\w+\\s+(.+?)\\s*$`, "mi"));
    return match?.[1]?.trim() ?? "";
  } catch {
    return "";
  }
}

function normalizeProxyUrl(value) {
  const text = String(value ?? "").trim();
  if (!text || /^socks(?:4|5)?:\/\//i.test(text)) return "";
  const withProtocol = /^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `http://${text}`;
  try {
    const parsed = new URL(withProtocol);
    if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname) return "";
    return parsed.toString();
  } catch {
    return "";
  }
}

export function parseWindowsProxyServer(value) {
  const entries = String(value ?? "")
    .split(";")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const separator = entry.indexOf("=");
      return separator < 0
        ? { type: "default", value: entry }
        : { type: entry.slice(0, separator).trim().toLowerCase(), value: entry.slice(separator + 1).trim() };
    });
  const defaultProxy = normalizeProxyUrl(entries.find((entry) => entry.type === "default")?.value);
  const httpProxy = normalizeProxyUrl(entries.find((entry) => entry.type === "http")?.value);
  const httpsProxy = normalizeProxyUrl(entries.find((entry) => entry.type === "https")?.value);
  return {
    httpProxy: httpProxy || defaultProxy,
    httpsProxy: httpsProxy || defaultProxy || httpProxy,
  };
}

function normalizeWindowsProxyOverride(value) {
  return String(value ?? "")
    .split(";")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .flatMap((entry) => entry === "<local>" ? ["localhost", "127.0.0.1"] : [entry])
    .join(",");
}

function getUpstreamProxyOptions() {
  const hasEnvironmentProxy = [
    process.env.http_proxy,
    process.env.HTTP_PROXY,
    process.env.https_proxy,
    process.env.HTTPS_PROXY,
  ].some((value) => String(value ?? "").trim());
  const environmentOptions = {
    httpProxy: process.env.http_proxy ?? process.env.HTTP_PROXY ?? "",
    httpsProxy: process.env.https_proxy ?? process.env.HTTPS_PROXY ?? "",
    noProxy: process.env.no_proxy ?? process.env.NO_PROXY ?? "",
  };
  if (hasEnvironmentProxy || process.platform !== "win32") return environmentOptions;

  const proxyEnabled = /^0x?1$/i.test(readWindowsInternetSetting("ProxyEnable"));
  if (!proxyEnabled) return environmentOptions;

  const proxy = parseWindowsProxyServer(readWindowsInternetSetting("ProxyServer"));
  if (!proxy.httpProxy && !proxy.httpsProxy) return environmentOptions;
  const noProxy = normalizeWindowsProxyOverride(readWindowsInternetSetting("ProxyOverride"));
  return noProxy ? { ...proxy, noProxy } : proxy;
}

function createUpstreamDispatcher(options) {
  try {
    return new EnvHttpProxyAgent(options);
  } catch (error) {
    console.warn("[network] invalid proxy configuration; falling back to direct upstream requests", describeUpstreamNetworkError(error));
    return new EnvHttpProxyAgent({ httpProxy: "", httpsProxy: "", noProxy: "*" });
  }
}

const getUpstreamDispatcher = createUpstreamDispatcherCache({
  readOptions: getUpstreamProxyOptions,
  createDispatcher: createUpstreamDispatcher,
});

const mimeTypes = {
  ".html": "text/html;charset=utf-8",
  ".js": "text/javascript;charset=utf-8",
  ".mjs": "text/javascript;charset=utf-8",
  ".css": "text/css;charset=utf-8",
  ".json": "application/json;charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

const tavernCompatModulePaths = new Set([
  "/script.js",
  "/lib.js",
  "/scripts/world-info.js",
  "/scripts/st-context.js",
  "/scripts/extensions.js",
  "/scripts/extensions/regex/engine.js",
  "/scripts/power-user.js",
  "/scripts/utils.js",
  "/scripts/group-chats.js",
  "/scripts/openai.js",
  "/scripts/tokenizers.js",
  "/scripts/reasoning.js",
  "/scripts/events.js",
  "/scripts/popup.js",
  "/scripts/slash-commands.js",
  "/scripts/slash-commands/SlashCommand.js",
  "/scripts/slash-commands/SlashCommandArgument.js",
  "/scripts/slash-commands/SlashCommandParser.js",
  "/api/st-context.js",
  "/api/world-info.js",
  "/api/extensions.js",
  "/api/power-user.js",
  "/api/utils.js",
  "/api/group-chats.js",
  "/api/openai.js",
  "/api/tokenizers.js",
  "/api/reasoning.js",
  "/api/events.js",
  "/api/popup.js",
  "/api/slash-commands.js",
  "/api/slash-commands/SlashCommand.js",
  "/api/slash-commands/SlashCommandArgument.js",
  "/api/slash-commands/SlashCommandParser.js",
]);

const tavernCompatModuleSource = `
const compat = globalThis.__rengeTavernCompat ?? {};
export const getContext = (...args) => compat.getContext?.(...args) ?? globalThis.SillyTavern?.getContext?.(...args);
export const eventSource = globalThis.eventSource ?? compat.eventSource;
export const event_types = globalThis.event_types ?? compat.event_types ?? {};
export const extension_settings = globalThis.extension_settings ?? compat.extension_settings ?? {};
export const saveSettingsDebounced = (...args) => globalThis.saveSettingsDebounced?.(...args);
export const saveSettings = saveSettingsDebounced;
export const saveChatDebounced = (...args) => globalThis.saveChatDebounced?.(...args);
export const getRequestHeaders = (...args) => globalThis.getRequestHeaders?.(...args) ?? { "Content-Type": "application/json" };
export const oai_settings = globalThis.chatCompletionSettings
  ?? globalThis.chat_completion_settings
  ?? globalThis.SillyTavern?.chatCompletionSettings
  ?? {};
export const chatCompletionSettings = oai_settings;
export const chat_completion_settings = oai_settings;
export const getChatCompletionModel = (...args) => globalThis.SillyTavern?.getChatCompletionModel?.(...args)
  ?? oai_settings.custom_model
  ?? oai_settings.model
  ?? oai_settings.openai_model
  ?? oai_settings.model_openai
  ?? "";
export const getWorldInfo = (...args) => compat.getWorldInfo?.(...args);
export let world_info_data = globalThis.world_info_data ?? compat.world_info_data ?? {};
export const worldInfoData = world_info_data;
export const world_info = globalThis.world_info ?? compat.world_info ?? { worldInfoData: world_info_data, world_info: world_info_data };
export const worldInfo = world_info;
export const world_names = globalThis.world_names ?? compat.world_names ?? [];
export const loadWorldInfo = async (name) => {
  const loaded = await compat.loadWorldInfo?.(name);
  if (loaded && typeof loaded === "object") {
    Object.keys(world_info_data).forEach((key) => delete world_info_data[key]);
    Object.assign(world_info_data, loaded);
  }
  return loaded;
};
const createContextArray = (property) => new Proxy([], {
  get: (_target, key) => {
    const current = Array.isArray(getContext()?.[property]) ? getContext()[property] : [];
    const value = Reflect.get(current, key, current);
    return typeof value === "function" ? value.bind(current) : value;
  },
});
export const chat = createContextArray("chat");
export const characters = createContextArray("characters");
export const groups = createContextArray("groups");
export const this_chid = getContext()?.characterId;
export const name1 = getContext()?.name1 ?? "User";
export const name2 = getContext()?.name2 ?? "Assistant";
export const power_user = globalThis.power_user ?? {};
export const extension_prompt_types = globalThis.extension_prompt_types ?? {};
export const extension_prompt_roles = globalThis.extension_prompt_roles ?? {};
export const substituteParams = (value) => String(value ?? "")
  .replaceAll("{{user}}", String(getContext()?.name1 ?? "User"))
  .replaceAll("{{char}}", String(getContext()?.name2 ?? "Assistant"));
export const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, Number(milliseconds) || 0));
export const debounce = (callback, milliseconds = 0) => globalThis._?.debounce
  ? globalThis._.debounce(callback, milliseconds)
  : (...args) => setTimeout(() => callback(...args), milliseconds);
export const uuidv4 = () => globalThis.crypto?.randomUUID?.() ?? String(Date.now());
export const getThumbnailUrl = (_type, path) => path;
export const getRegexedString = (value) => String(value ?? "");
export const regex_placement = {};
export const callPopup = async (content) => globalThis.confirm?.(String(content ?? ""));
export const callGenericPopup = callPopup;
export const POPUP_TYPE = { TEXT: "text", CONFIRM: "confirm", INPUT: "input", DISPLAY: "display" };
export class Popup {
  constructor(content = "", type = POPUP_TYPE.TEXT, options = {}) {
    this.content = content;
    this.type = type;
    this.options = options;
  }
  async show() { return callPopup(this.content); }
}
export class SlashCommand {
  constructor(properties = {}) { Object.assign(this, properties); }
  static fromProps(properties = {}) { return new SlashCommand(properties); }
}
export class SlashCommandArgument {
  constructor(properties = {}) { Object.assign(this, properties); }
  static fromProps(properties = {}) { return new SlashCommandArgument(properties); }
}
export const ARGUMENT_TYPE = { STRING: "string", NUMBER: "number", BOOLEAN: "boolean", LIST: "list" };
export const SlashCommandParser = {
  addCommandObject: (command) => compat.registerSlashCommand?.(command) ?? command,
};
export const executeSlashCommandsWithOptions = (command) => compat.TavernHelper?.triggerSlash?.(command);
export const getTokenCountAsync = async (value) => Math.ceil(String(value ?? "").length / 4);
export default compat;
`;

function sendTavernCompatModule(response) {
  response.writeHead(200, {
    "Content-Type": "text/javascript;charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
  });
  response.end(tavernCompatModuleSource);
}

function getTavernModuleProxyUrl(origin, remoteUrl) {
  return `${origin}/api/tavern-module-proxy?url=${encodeURIComponent(remoteUrl)}&v=${tavernModuleProxyVersion}`;
}

export function rewriteTavernModuleImports(source, origin, remoteUrl) {
  const rewrittenSource = source.replace(
    /https:\/\/(?:testingcf|cdn|fastly|gcore)\.jsdelivr\.net\/[^'"`\s)]+/g,
    (remoteUrl) => getTavernModuleProxyUrl(origin, remoteUrl),
  );
  return rewrittenSource.replace(
    /(\b(?:from|import)\s*(?:\(\s*)?)(['"])((?:\/|\.{1,2}\/)[^'"\s]+)\2/g,
    (match, prefix, quote, modulePath) => {
      try {
        const compatPath = modulePath.endsWith("/data/storage/script.js") || modulePath === "./data/storage/script.js"
          ? "/script.js"
          : modulePath.endsWith("/data/storage/scripts/extensions.js") || modulePath === "./data/storage/scripts/extensions.js"
            ? "/scripts/extensions.js"
            : modulePath;
        if (tavernCompatModulePaths.has(compatPath)) {
          return `${prefix}${quote}${origin}${compatPath}${quote}`;
        }
        return `${prefix}${quote}${getTavernModuleProxyUrl(
          origin,
          new URL(modulePath, remoteUrl).href,
        )}${quote}`;
      } catch {
        return match;
      }
    },
  );
}

function getTavernModuleCandidates(remoteUrl) {
  const parsed = new URL(remoteUrl);
  if (parsed.protocol !== "https:" || ![
    "testingcf.jsdelivr.net",
    "cdn.jsdelivr.net",
    "fastly.jsdelivr.net",
    "gcore.jsdelivr.net",
  ].includes(parsed.hostname.toLowerCase())) {
    throw new Error("仅支持 jsDelivr 角色卡模块。");
  }
  const candidates = [parsed.href];
  if (parsed.hostname.toLowerCase() !== "cdn.jsdelivr.net") {
    const fallback = new URL(parsed.href);
    fallback.hostname = "cdn.jsdelivr.net";
    candidates.push(fallback.href);
  }
  return candidates;
}

async function loadTavernModule(remoteUrl, origin) {
  const cacheKey = `${origin}\n${remoteUrl}`;
  const existing = tavernModuleProxyCache.get(cacheKey);
  if (existing) {
    tavernModuleProxyCache.delete(cacheKey);
    tavernModuleProxyCache.set(cacheKey, existing);
  } else {
    while (tavernModuleProxyCache.size >= MAX_TAVERN_MODULE_PROXY_CACHE_ENTRIES) {
      const oldestKey = tavernModuleProxyCache.keys().next().value;
      if (oldestKey === undefined) break;
      tavernModuleProxyCache.delete(oldestKey);
    }
    tavernModuleProxyCache.set(cacheKey, (async () => {
      let lastError;
      for (const candidate of getTavernModuleCandidates(remoteUrl)) {
        try {
          const remoteResponse = await fetch(candidate, {
            signal: AbortSignal.timeout(30_000),
            headers: { Accept: "text/javascript, application/javascript, */*;q=0.8" },
            dispatcher: getUpstreamDispatcher(),
          });
          if (!remoteResponse.ok) {
            throw new Error(`远程模块返回 ${remoteResponse.status}`);
          }
          const source = await remoteResponse.text();
          const contentType = String(remoteResponse.headers.get("content-type") ?? "");
          return {
            source: contentType.toLowerCase().includes("text/css")
              ? source
              : rewriteTavernModuleImports(source, origin, candidate),
            contentType,
          };
        } catch (error) {
          lastError = error;
        }
      }
      throw lastError ?? new Error("角色卡模块加载失败。");
    })());
  }
  try {
    return await tavernModuleProxyCache.get(cacheKey);
  } catch (error) {
    tavernModuleProxyCache.delete(cacheKey);
    throw error;
  }
}

async function serveTavernModuleProxy(request, response, url) {
  if (request.method !== "GET") {
    sendJson(response, 405, { error: "Method not allowed" });
    return;
  }
  const remoteUrl = String(url.searchParams.get("url") ?? "").trim();
  try {
    getTavernModuleCandidates(remoteUrl);
    const origin = `${url.protocol}//${url.host}`;
    const module = await loadTavernModule(remoteUrl, origin);
    const contentType = String(module?.contentType ?? "").toLowerCase();
    response.writeHead(200, {
      "Content-Type": contentType.includes("text/css")
        ? "text/css;charset=utf-8"
        : "text/javascript;charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
      "X-Content-Type-Options": "nosniff",
    });
    response.end(module.source);
  } catch (error) {
    sendJson(response, 502, { error: compactError(error) });
  }
}

function sendJson(response, statusCode, payload) {
  if (response.headersSent) {
    if (!response.writableEnded) response.end();
    return;
  }
  response.writeHead(statusCode, {
    "Content-Type": "application/json;charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Accept",
  });
  response.end(JSON.stringify(payload));
}

function sendOptions(response) {
  response.writeHead(204, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Accept",
    "Access-Control-Max-Age": "86400",
  });
  response.end();
}

function getContentDispositionFileName(path) {
  const name = String(path ?? "").split(/[\\/]/).filter(Boolean).at(-1) || "download";
  return encodeURIComponent(name).replace(/['()]/g, (match) =>
    `%${match.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function getAsciiDownloadFileName(path) {
  const name = String(path ?? "").split(/[\\/]/).filter(Boolean).at(-1) || "download";
  const fallback = name.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_").trim();
  return fallback || "download";
}

async function readJsonBody(request, maxBytes = MAX_JSON_REQUEST_BODY_BYTES) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > maxBytes) {
      throw Object.assign(new Error("请求体过大"), { status: 413 });
    }
    chunks.push(chunk);
  }

  if (chunks.length === 0) return {};
  const text = Buffer.concat(chunks, length).toString("utf8");
  chunks.length = 0;
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("请求体不是合法 JSON");
  }
}

async function readAppDataRequestBytes(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > MAX_APP_DATA_REQUEST_BYTES) {
      throw Object.assign(new Error("应用数据请求体过大"), { status: 413 });
    }
    chunks.push(chunk);
  }
  // Own the ArrayBuffer so transferring it cannot detach a pooled HTTP buffer.
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  chunks.length = 0;
  return bytes;
}

function compactError(error) {
  return error instanceof Error ? error.message : String(error ?? "Unknown error");
}

function shortHash(value) {
  return createHash("sha1").update(value).digest("hex").slice(0, 8);
}

async function listMcpTools(rawServers) {
  return discoverPiMcpTools(rawServers, { cwd: process.cwd() });
}

async function callMcpTool(rawServers, toolName, args) {
  return callPiMcpTool(rawServers, toolName, args, { cwd: process.cwd() });
}

function getDefaultDataDir() {
  if (process.env.RENGE_DATA_DIR) return resolve(process.env.RENGE_DATA_DIR);
  if (process.env.APPDATA) return join(process.env.APPDATA, "Renge Agent Lab");
  return join(homedir(), ".renge-agent-lab");
}

function isMissingFileError(error) {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "ENOENT");
}

export function normalizeTavernFileName(value) {
  const name = String(value ?? "").replace(/^\/?(?:user\/)?files\//, "");
  if (!name || name.length > 200 || /[\\/<>:"|?*\x00-\x1f]/.test(name) || /^\./.test(name) || /[. ]$/.test(name)) return null;
  if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) return null;
  return name;
}

function normalizeCompleteBackupManagedFilePath(value) {
  if (typeof value !== "string") return "";
  const normalized = value.replace(/\\/g, "/");
  const parts = normalized.split("/");
  if (
    !normalized ||
    normalized.startsWith("/") ||
    parts.some((part) =>
      !part ||
      part === "." ||
      part === ".." ||
      /[<>:"|?*\x00-\x1f]/.test(part) ||
      /[. ]$/.test(part) ||
      /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part),
    ) ||
    !completeBackupManagedRoots.includes(parts[0]) ||
    parts.length < 2
  ) {
    return "";
  }
  return parts.join("/");
}

function resolveCompleteBackupManagedFile(dataDirectory, value) {
  const relativePath = normalizeCompleteBackupManagedFilePath(value);
  if (!relativePath) return null;
  const root = resolve(dataDirectory, relativePath.split("/")[0]);
  const filePath = resolve(dataDirectory, ...relativePath.split("/"));
  const fromRoot = relative(root, filePath);
  return fromRoot && !fromRoot.startsWith("..") && !isAbsolute(fromRoot)
    ? { relativePath, filePath }
    : null;
}

async function listCompleteBackupManagedFiles(dataDirectory) {
  const files = [];
  async function visit(directory, relativeDirectory) {
    const directoryStat = await lstat(directory).catch((error) => {
      if (isMissingFileError(error)) return null;
      throw error;
    });
    if (!directoryStat || directoryStat.isSymbolicLink() || !directoryStat.isDirectory()) return;
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (isMissingFileError(error)) return;
      throw error;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const relativePath = `${relativeDirectory}/${entry.name}`;
      const filePath = join(directory, entry.name);
      if (entry.isDirectory()) {
        await visit(filePath, relativePath);
      } else if (entry.isFile()) {
        const fileStat = await stat(filePath);
        files.push({ path: relativePath, size: fileStat.size });
      }
    }
  }
  for (const root of completeBackupManagedRoots) {
    await visit(join(dataDirectory, root), root);
  }
  return files.sort((left, right) => left.path.localeCompare(right.path));
}

function rewriteCompleteBackupAssetReferences(value, assets, seen = new WeakMap()) {
  if (typeof value === "string" && value.startsWith("renge-backup-asset:")) {
    const archivePath = value.slice("renge-backup-asset:".length);
    const relativePath = archivePath.startsWith("assets/")
      ? archivePath.slice("assets/".length)
      : "";
    if (
      !relativePath ||
      relativePath.split("/").some((part) => !part || part === "." || part === ".." || /[\\\\\x00-\x1f]/.test(part)) ||
      !assets.has(archivePath)
    ) {
      throw new Error(`备份缺少图片资源：${archivePath || "未知"}`);
    }
    return `/api/app-data/assets/${relativePath.split("/").map(encodeURIComponent).join("/")}`;
  }
  if (!value || typeof value !== "object") return value;
  const existing = seen.get(value);
  if (existing !== undefined) return existing;
  // This object belongs to the parsed import manifest. Rewrite it in place so
  // large histories and card libraries do not need a second object tree.
  seen.set(value, value);
  for (const key of Object.keys(value)) {
    value[key] = rewriteCompleteBackupAssetReferences(value[key], assets, seen);
  }
  return value;
}

function parseCompleteBackupManifest(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("备份文件不是有效的 JSON 对象。");
  }
  if (value.format !== "renge-agent-complete-backup") {
    throw new Error("这不是 Renge Agent 完整备份文件。");
  }
  if (value.version !== 3) {
    throw new Error(`暂不支持此备份版本：${String(value.version ?? "未知")}。`);
  }
  const assets = new Map(
    Object.keys(value.assets && typeof value.assets === "object" ? value.assets : {})
      .map((archivePath) => [archivePath, true]),
  );
  return { ...value, assets };
}

async function forEachWithConcurrency(items, concurrency, visit) {
  let nextIndex = 0;
  let hasError = false;
  let firstError;
  const workerCount = Math.min(items.length, concurrency);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (!hasError) {
        const index = nextIndex++;
        if (index >= items.length) return;
        try {
          await visit(items[index], index);
        } catch (error) {
          if (!hasError) {
            hasError = true;
            firstError = error;
          }
        }
      }
    }),
  );
  if (hasError) throw firstError;
}

async function installCompleteBackupEntries(dataFilePath, archiveEntries) {
  const manifestFile = archiveEntries["backup.json"];
  if (!manifestFile) throw new Error("ZIP 备份缺少 backup.json。");
  const manifest = parseCompleteBackupManifest(
    JSON.parse(await readFile(manifestFile, "utf8")),
  );
  if (!manifest.appData || typeof manifest.appData !== "object" || Array.isArray(manifest.appData)) {
    throw new Error("备份缺少有效的应用主数据。");
  }

  const dataDirectory = dirname(dataFilePath);
  const assetsRoot = join(dataDirectory, "app-data-assets");
  const restoreWrites = [];
  const restoreDirectories = new Set();
  for (const [archivePath, source] of Object.entries(archiveEntries)) {
    if (archivePath.endsWith("/")) continue;

    let target = null;
    if (archivePath.startsWith("assets/")) {
      const parts = archivePath.slice("assets/".length).split("/");
      if (
        parts.some((part) =>
          !part || part === "." || part === ".." || /[\\\\\x00-\x1f]/.test(part),
        )
      ) {
        throw new Error("ZIP 备份中的图片资源路径非法。");
      }
      target = resolve(assetsRoot, ...parts);
      const relativeTarget = relative(assetsRoot, target);
      if (relativeTarget.startsWith("..") || isAbsolute(relativeTarget)) {
        throw new Error("ZIP 备份中的图片资源路径非法。");
      }
    } else if (archivePath.startsWith("files/")) {
      const managedPath = normalizeCompleteBackupManagedFilePath(archivePath.slice("files/".length));
      target = managedPath
        ? resolveCompleteBackupManagedFile(dataDirectory, managedPath)?.filePath
        : null;
      if (!target) throw new Error("ZIP 备份中的应用文件路径非法。");
    }

    if (target) {
      restoreWrites.push({ target, source });
      restoreDirectories.add(dirname(target));
    }
  }

  // Resolve asset references before clearing the current installation, so a
  // malformed manifest cannot destroy data before reporting the error.
  const availableAssets = new Set([...manifest.assets.keys()].filter(path => archiveEntries[path]));
  const appData = rewriteCompleteBackupAssetReferences(manifest.appData, availableAssets);
  const desktopProjectPositionsJson = manifest.desktopProjectPositions === undefined
    ? null
    : JSON.stringify(manifest.desktopProjectPositions);
  let dataCleared = false;
  try {
    dataCleared = true;
    await clearAppData(dataFilePath);
    await forEachWithConcurrency([...restoreDirectories], 16, (directory) =>
      mkdir(directory, { recursive: true }),
    );
    await forEachWithConcurrency(restoreWrites, 16, ({ target, source }) =>
      rename(source, target).catch(error => {
        if (error.code !== "EXDEV") throw error;
        return copyFile(source, target);
      }),
    );
    if (desktopProjectPositionsJson !== null) {
      await writeFile(
        join(dataDirectory, "desktop-project-positions.json"),
        desktopProjectPositionsJson,
        "utf8",
      );
    }
    await writeAppData(dataFilePath, appData);
    return {
      exportedAt: manifest.exportedAt,
      version: manifest.version,
      localStorage: manifest.localStorage,
      personas: Array.isArray(manifest.appData.personas) ? manifest.appData.personas : [],
      restoredCounts: Object.fromEntries(["characterCards", "chatSessions", "personas", "providers", "worldBooks", "chatPresets"]
        .map(key => [key, Array.isArray(appData[key]) ? appData[key].length : 0])),
    };
  } catch (error) {
    if (dataCleared && error && typeof error === "object") error.backupCleared = true;
    throw error;
  }
}

async function handleCompleteBackupImport(request, response, dataFilePath) {
  if (request.method !== "PUT" && request.method !== "POST") {
    sendJson(response, 405, { error: "Method not allowed" });
    return;
  }
  const stagingDirectory = await mkdtemp(join(tmpdir(), "renge-complete-backup-import-"));
  const backupPath = join(stagingDirectory, "complete-backup.upload");
  let uploadedBytes = 0;
  const sizeLimit = new Transform({
    transform(chunk, _encoding, callback) {
      uploadedBytes += chunk.length;
      if (uploadedBytes > COMPLETE_BACKUP_MAX_ARCHIVE_BYTES) {
        callback(new Error(completeBackupSizeLimitError("压缩文件", COMPLETE_BACKUP_MAX_ARCHIVE_BYTES)));
        return;
      }
      callback(null, chunk);
    },
  });
  try {
    await pipeline(request, sizeLimit, createWriteStream(backupPath, { flags: "wx" }));
    if (uploadedBytes === 0) throw new Error("备份文件为空。");
    let archiveEntries;
    {
      const zipBytes = await readFile(backupPath);
      const signature = zipBytes.subarray(0, 4);
      const isZip = signature[0] === 0x50 && signature[1] === 0x4b &&
        signature[2] === 0x03 && signature[3] === 0x04;
      if (!isZip) throw new Error("仅支持新版 v3 ZIP 完整备份，请重新导出备份文件。");
      archiveEntries = await unzipCompleteBackup(zipBytes, COMPLETE_BACKUP_MAX_EXTRACTED_BYTES, stagingDirectory);
    }
    await rm(backupPath, { force: true }).catch(() => undefined);
    const result = await installCompleteBackupEntries(dataFilePath, archiveEntries);
    sendJson(response, 200, { ok: true, ...result, bytes: uploadedBytes });
  } catch (error) {
    const message = compactError(error);
    const status = /超过|too large/i.test(message) ? 413 : 400;
    sendJson(response, status, {
      error: message,
      cleared: Boolean(error && typeof error === "object" && error.backupCleared),
    });
  } finally {
    await rm(stagingDirectory, { recursive: true, force: true }).catch(() => undefined);
  }
}

function getSkillsDir(dataFilePath) {
  return join(dirname(dataFilePath), "skills");
}

function getExtensionsRoot(dataFilePath) {
  return join(dirname(dataFilePath), "extensions");
}

function getExtensionDirectory(dataFilePath, extensionId) {
  const id = String(extensionId ?? "").trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) return null;
  const root = resolve(getExtensionsRoot(dataFilePath));
  const directory = resolve(root, id);
  const rel = relative(root, directory);
  if (rel.startsWith("..") || isAbsolute(rel)) return null;
  return directory;
}

async function serveInstalledExtensionFile(
  response,
  dataFilePath,
  extensionId,
  fileParts,
) {
  const extensionDirectory = getExtensionDirectory(dataFilePath, extensionId);
  if (!extensionDirectory) {
    sendJson(response, 400, { error: "非法扩展 ID" });
    return;
  }
  if (!Array.isArray(fileParts) || fileParts.length === 0) {
    sendJson(response, 404, { error: "扩展文件不存在" });
    return;
  }
  const filePath = resolve(extensionDirectory, ...fileParts);
  const rel = relative(extensionDirectory, filePath);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    sendJson(response, 400, { error: "扩展文件路径越界" });
    return;
  }
  try {
    const realExtensionDirectory = await realpath(extensionDirectory);
    const realFilePath = await realpath(filePath);
    const realRel = relative(realExtensionDirectory, realFilePath);
    if (realRel.startsWith("..") || isAbsolute(realRel)) {
      sendJson(response, 400, { error: "扩展文件不能指向安装目录之外" });
      return;
    }
    const fileInfo = await stat(realFilePath);
    if (!fileInfo.isFile()) throw new Error("Not a file");
    const content = await readFile(realFilePath);
    const extension = extname(realFilePath).toLowerCase();
    response.writeHead(200, {
      "Content-Type": mimeTypes[extension] ?? "application/octet-stream",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
    });
    response.end(content);
  } catch {
    sendJson(response, 404, { error: "扩展文件不存在" });
  }
}

function normalizeExtensionGitUrl(value) {
  let sourceUrl = String(value ?? "").trim();
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?$/.test(sourceUrl)) {
    sourceUrl = `https://github.com/${sourceUrl.replace(/\.git$/i, "")}`;
  }
  let parsed;
  try {
    parsed = new URL(sourceUrl);
  } catch {
    throw new Error("扩展地址不是有效的 Git 仓库网址。");
  }
  if (!["https:", "http:", "git:"].includes(parsed.protocol)) {
    throw new Error("扩展安装仅支持 HTTPS、HTTP 或 git:// 仓库地址。");
  }
  parsed.hash = "";
  parsed.search = "";
  const pathname = parsed.pathname.replace(/\/+$/, "").replace(/\.git$/i, "");
  const parts = pathname.split("/").filter(Boolean);
  if (parts.length < 2) throw new Error("Git 仓库地址缺少所有者或仓库名。");
  const repository = parts.at(-1);
  const owner = parts.at(-2);
  const packageName = `${owner}/${repository}`;
  return {
    cloneUrl: `${parsed.origin === "null" ? `${parsed.protocol}//${parsed.host}` : parsed.origin}${pathname}`,
    sourceUrl: `${parsed.protocol}//${parsed.host}${pathname}`,
    packageName,
    owner,
    repository,
  };
}

function normalizeExtensionHomePage(value, fallback) {
  for (const candidate of [value, fallback]) {
    try {
      const parsed = new URL(String(candidate ?? "").trim());
      if (["https:", "http:"].includes(parsed.protocol)) return parsed.href;
    } catch {
      // Try the fallback below.
    }
  }
  return "";
}

async function runExtensionGitClone(sourceUrl, targetPath) {
  await new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(
      "git",
      ["clone", "--depth", "1", "--single-branch", sourceUrl, targetPath],
      {
        windowsHide: true,
        shell: false,
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      },
    );
    let output = "";
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      if (error) rejectPromise(error);
      else resolvePromise();
    };
    const appendOutput = (chunk) => {
      output = `${output}${chunk.toString("utf8")}`.slice(-8000);
    };
    child.stdout.on("data", appendOutput);
    child.stderr.on("data", appendOutput);
    child.on("error", (error) => finish(new Error(`无法启动 git：${error.message}`)));
    child.on("close", (code) => {
      if (code === 0) finish();
      else finish(new Error(output.trim() || `git clone 失败：退出码 ${code}`));
    });
    const timeoutId = setTimeout(() => {
      child.kill();
      finish(new Error("git clone 超时，请检查网络或仓库地址。"));
    }, 120000);
  });
}

async function readJsonFileIfPresent(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

async function findTavernExtensionManifest(repositoryRoot) {
  const direct = await readJsonFileIfPresent(join(repositoryRoot, "manifest.json"));
  if (direct) return { root: repositoryRoot, manifest: direct };
  const entries = await readdir(repositoryRoot, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory() || [".git", "node_modules"].includes(entry.name)) continue;
    const nestedRoot = join(repositoryRoot, entry.name);
    const nested = await readJsonFileIfPresent(join(nestedRoot, "manifest.json"));
    if (nested) return { root: nestedRoot, manifest: nested };
  }
  throw new Error("仓库中没有找到酒馆扩展 manifest.json。");
}

function normalizeManifestFileList(value) {
  return (Array.isArray(value) ? value : [value])
    .map((item) => String(item ?? "").trim())
    .filter(Boolean);
}

async function validateExtensionAssets(extensionRoot, values, label) {
  const result = [];
  const realExtensionRoot = await realpath(extensionRoot);
  for (const rawPath of normalizeManifestFileList(values)) {
    const normalizedPath = rawPath.replace(/\\/g, "/").replace(/^\.\//, "");
    const filePath = resolve(extensionRoot, normalizedPath);
    const rel = relative(extensionRoot, filePath);
    if (!normalizedPath || rel.startsWith("..") || isAbsolute(rel)) {
      throw new Error(`${label} 入口路径越界：${rawPath}`);
    }
    const realFilePath = await realpath(filePath).catch(() => null);
    const realRel = realFilePath ? relative(realExtensionRoot, realFilePath) : "..";
    if (!realFilePath || realRel.startsWith("..") || isAbsolute(realRel)) {
      throw new Error(`${label} 入口不能指向扩展目录之外：${rawPath}`);
    }
    const fileInfo = await stat(realFilePath).catch(() => null);
    if (!fileInfo?.isFile()) throw new Error(`${label} 入口文件不存在：${rawPath}`);
    result.push(rel.replace(/\\/g, "/"));
  }
  return result;
}

async function installTavernExtensionFromGit(dataFilePath, sourceValue) {
  const source = normalizeExtensionGitUrl(sourceValue);
  const stagingRoot = await mkdtemp(join(tmpdir(), "renge-extension-"));
  const repositoryRoot = join(stagingRoot, "repository");
  try {
    await runExtensionGitClone(source.cloneUrl, repositoryRoot);
    const found = await findTavernExtensionManifest(repositoryRoot);
    const manifest = found.manifest && typeof found.manifest === "object" ? found.manifest : {};
    const jsFiles = await validateExtensionAssets(found.root, manifest.js, "JavaScript");
    const cssFiles = await validateExtensionAssets(found.root, manifest.css, "CSS");
    if (jsFiles.length === 0 && cssFiles.length === 0) {
      throw new Error("manifest.json 没有声明可加载的 js 或 css 文件。");
    }
    const packageJson = (await readJsonFileIfPresent(join(repositoryRoot, "package.json"))) ?? {};
    const knownPromptTemplate = source.packageName.toLowerCase() === "zonde306/st-prompt-template";
    const id = knownPromptTemplate
      ? "st-prompt-template"
      : `${sanitizePathName(source.repository, "extension").toLowerCase()}-${shortHash(source.sourceUrl)}`
          .replace(/[^a-z0-9_-]+/g, "-")
          .slice(0, 128);
    const targetDirectory = getExtensionDirectory(dataFilePath, id);
    if (!targetDirectory) throw new Error("无法生成安全的扩展安装目录。");
    await mkdir(getExtensionsRoot(dataFilePath), { recursive: true });
    await rm(targetDirectory, { recursive: true, force: true });
    await cp(found.root, targetDirectory, {
      recursive: true,
      force: false,
      filter: (sourcePath) => {
        const normalized = sourcePath.replace(/\\/g, "/");
        return !/(^|\/)(\.git|node_modules)(\/|$)/.test(normalized);
      },
    });
    const timestamp = new Date().toISOString();
    const displayName = String(manifest.display_name ?? packageJson.displayName ?? source.repository).trim();
    const description = String(
      manifest.description ?? packageJson.description ?? "通过 Git 仓库安装的酒馆扩展。",
    ).trim();
    const authorValue = manifest.author ?? packageJson.author ?? source.owner;
    const author =
      authorValue && typeof authorValue === "object"
        ? String(authorValue.name ?? source.owner)
        : String(authorValue ?? source.owner);
    const licenseValue = packageJson.license;
    const license =
      licenseValue && typeof licenseValue === "object"
        ? String(licenseValue.type ?? "未声明")
        : String(licenseValue ?? "未声明");
    return {
      id,
      packageName: source.packageName,
      displayName: displayName || source.repository,
      description,
      author,
      version: String(manifest.version ?? packageJson.version ?? "0.0.0"),
      sourceUrl: source.sourceUrl,
      homePage: normalizeExtensionHomePage(
        manifest.homePage ?? packageJson.homepage,
        source.sourceUrl,
      ),
      license,
      enabled: true,
      compatibility: knownPromptTemplate ? "native" : "web",
      status: "installed",
      statusMessage: knownPromptTemplate
        ? "已安装 Renge 原生兼容层"
        : "已安装酒馆 Web 兼容扩展",
      capabilities: knownPromptTemplate
        ? [
            "EJS 提示词模板",
            "全局 / 会话 / 消息变量",
            "角色卡与世界书上下文",
            "生成前与回复后处理",
          ]
        : ["酒馆 manifest 加载", "JavaScript / CSS 资源", "Renge 酒馆 API 兼容层"],
      settings: {},
      loadingOrder: Number.isFinite(Number(manifest.loading_order))
        ? Number(manifest.loading_order)
        : 100,
      requires: normalizeManifestFileList(manifest.requires),
      optional: normalizeManifestFileList(manifest.optional),
      jsFiles,
      cssFiles,
      assetBaseUrl: `/scripts/extensions/third-party/${encodeURIComponent(id)}`,
      installedAt: timestamp,
      updatedAt: timestamp,
    };
  } finally {
    await rm(stagingRoot, { recursive: true, force: true });
  }
}

function getSessionImagesRoot(dataFilePath) {
  return join(dirname(dataFilePath), "session-images");
}

// 返回某个会话的图片目录绝对路径；如果 sessionId 非法或越界，返回 null
function getSessionImagesDir(dataFilePath, sessionId) {
  if (typeof sessionId !== "string") return null;
  const trimmed = sessionId.trim();
  if (!trimmed) return null;
  // 只允许 uuid / 字母数字 / 短横线 / 下划线
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(trimmed)) return null;
  const root = getSessionImagesRoot(dataFilePath);
  const dir = resolve(root, trimmed);
  // 防穿越：必须落在 root 内
  const rel = relative(root, dir);
  if (rel.startsWith("..") || isAbsolute(rel)) return null;
  return dir;
}

function resolveSessionImageApiPath(dataFilePath, value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  let pathname = raw;
  try {
    pathname = new URL(raw, "http://localhost").pathname;
  } catch {
    // Keep raw relative path.
  }
  if (!pathname.startsWith("/api/session-images/")) return "";

  const rest = pathname.slice("/api/session-images/".length);
  const [rawId, ...fileParts] = rest.split("/");
  if (fileParts.length !== 1) return "";
  const sessionId = decodeURIComponent(rawId || "");
  const fileName = decodeURIComponent(fileParts[0] || "");
  if (!/^[A-Za-z0-9._-]{1,200}$/.test(fileName)) return "";
  const dir = getSessionImagesDir(dataFilePath, sessionId);
  if (!dir) return "";
  const filePath = resolve(dir, fileName);
  const rel = relative(dir, filePath);
  if (rel.startsWith("..") || isAbsolute(rel)) return "";
  return filePath;
}

async function resolveImageReferenceForUpstream(dataFilePath, referenceImage) {
  const raw = String(referenceImage ?? "").trim();
  if (!raw) return "";
  if (raw.startsWith("data:")) return raw;
  if (/^https?:\/\//i.test(raw) && !raw.includes("/api/session-images/")) {
    const { response, buffer } = await downloadBinaryWithTimeout(raw, 15000);
    if (!response.ok || !buffer) throw new Error(`下载参考图失败：${response.status}`);
    const contentType = response.headers.get("content-type") || "image/png";
    const mime = /^image\//i.test(contentType) ? contentType.split(";")[0] : "image/png";
    return `data:${mime};base64,${buffer.toString("base64")}`;
  }

  const localSessionPath = resolveSessionImageApiPath(dataFilePath, raw);
  const localPath = localSessionPath || raw;
  const buf = await readFile(localPath);
  const extL = (extname(localPath) || ".png").toLowerCase().replace(/^\./, "");
  const mime =
    extL === "jpg" || extL === "jpeg"
      ? "image/jpeg"
      : extL === "webp"
        ? "image/webp"
        : extL === "gif"
          ? "image/gif"
          : "image/png";
  return `data:${mime};base64,${buf.toString("base64")}`;
}

function sanitizePathName(value, fallback = "skill") {
  const sanitized = String(value ?? "")
    .trim()
    .replace(/\.[^.]+$/, "")
    .replace(/[^\p{L}\p{N}._-]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return sanitized || fallback;
}

function createServerId(prefix = "skill") {
  return `${prefix}_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

async function findSkillEntryFile(rootPath) {
  const entries = await readdir(rootPath, { withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
  const directMatch = files.find((name) => /^skill\.md$/i.test(name));

  if (directMatch) {
    return {
      rootPath,
      entryFile: directMatch,
      content: await readFile(join(rootPath, directMatch), "utf8"),
    };
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if ([".git", "node_modules", "__MACOSX"].includes(entry.name)) continue;
    const childPath = join(rootPath, entry.name);
    try {
      return await findSkillEntryFile(childPath);
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "PI_SKILL_ENTRY_NOT_FOUND") throw error;
    }
  }

  throw new Error("PI_SKILL_ENTRY_NOT_FOUND");
}

function parsePiSkillDocument(content) {
  const normalizedContent = String(content ?? "").replace(/\r\n/g, "\n");
  const match = normalizedContent.match(/^\uFEFF?---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match) {
    throw new Error("SKILL.md 缺少 Pi 原生 YAML frontmatter。");
  }
  let frontmatter;
  try {
    frontmatter = parseYaml(match[1]);
  } catch {
    throw new Error("SKILL.md 的 Pi 原生 YAML frontmatter 格式无效。");
  }
  if (!frontmatter || typeof frontmatter !== "object" || Array.isArray(frontmatter)) {
    throw new Error("SKILL.md 的 Pi 原生 YAML frontmatter 格式无效。");
  }
  return {
    frontmatter,
    body: normalizedContent.slice(match[0].length),
  };
}

export function parsePiSkillMetadata(content, fallbackName = "skill") {
  const parsed = parsePiSkillDocument(content);
  const { frontmatter } = parsed;
  const name = typeof frontmatter.name === "string" && frontmatter.name.trim()
    ? frontmatter.name.trim()
    : String(fallbackName ?? "skill").trim() || "skill";
  const description = typeof frontmatter.description === "string"
    ? frontmatter.description.trim()
    : "";
  if (!description) throw new Error("SKILL.md 的 Pi 原生 frontmatter 缺少 description。");

  return {
    name,
    description,
    frontmatter,
    body: parsed.body,
  };
}

function formatPiSkillDocument(frontmatter, body) {
  const normalizedBody = String(body ?? "").replace(/^\n+/, "");
  return `---\n${stringifyYaml(frontmatter).trimEnd()}\n---\n\n${normalizedBody}`;
}

async function importSkillDirectory(dataFilePath, sourcePath) {
  const sourceRoot = resolve(String(sourcePath ?? ""));
  const sourceInfo = await stat(sourceRoot);
  if (!sourceInfo.isDirectory()) {
    throw new Error("导入路径不是文件夹。");
  }

  let found;
  try {
    found = await findSkillEntryFile(sourceRoot);
  } catch (error) {
    if (error instanceof Error && error.message === "PI_SKILL_ENTRY_NOT_FOUND") {
      throw new Error("没有找到 Pi 原生 SKILL.md。");
    }
    throw error;
  }
  const metadata = parsePiSkillMetadata(found.content, basename(found.rootPath));
  const id = createServerId("skill");
  const targetPath = join(getSkillsDir(dataFilePath), `${sanitizePathName(metadata.name)}-${id}`);
  await mkdir(dirname(targetPath), { recursive: true });
  await cp(found.rootPath, targetPath, {
    recursive: true,
    force: false,
    filter: (source) => {
      const normalized = source.replace(/\\/g, "/");
      return !/(^|\/)(\.git|node_modules|dist|build)(\/|$)/.test(normalized);
    },
  });
  if (typeof metadata.frontmatter.name !== "string" || !metadata.frontmatter.name.trim()) {
    await writeFile(join(targetPath, found.entryFile), formatPiSkillDocument({
      ...metadata.frontmatter,
      name: metadata.name,
      description: metadata.description,
    }, metadata.body), "utf8");
  }

  return {
    id,
    name: metadata.name,
    description: metadata.description,
    enabled: true,
    sourceType: "folder",
    path: targetPath,
    entryFile: found.entryFile,
    piNativeValid: true,
    piNativeError: "",
    importedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

async function extractZipArchive(zipPath, targetDir) {
  try {
    const module = await import("@electron-internal/extract-zip");
    await module.default(zipPath, { dir: targetDir });
    return;
  } catch (error) {
    if (process.platform !== "win32") throw error;
  }

  await new Promise((resolvePromise, rejectPromise) => {
    const child = spawn("powershell.exe", [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-Command",
      "Expand-Archive -LiteralPath $args[0] -DestinationPath $args[1] -Force",
      zipPath,
      targetDir,
    ], {
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", rejectPromise);
    child.on("close", (code) => {
      if (code === 0) {
        resolvePromise();
        return;
      }
      rejectPromise(new Error(stderr.trim() || `zip 解压失败：退出码 ${code}`));
    });
  });
}

async function importSkillZip(dataFilePath, body) {
  const id = createServerId("skill");
  const stagingDir = await mkdtemp(join(tmpdir(), "renge-skill-"));
  const skillsDir = getSkillsDir(dataFilePath);
  await mkdir(skillsDir, { recursive: true });

  try {
    let zipPath = "";
    if (body.sourcePath) {
      zipPath = resolve(String(body.sourcePath));
      const sourceInfo = await stat(zipPath);
      if (!sourceInfo.isFile()) throw new Error("ZIP 路径不是文件。");
    } else {
      const base64 = String(body.base64 ?? "").replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
      if (!base64) throw new Error("缺少 ZIP 文件内容。");
      zipPath = join(stagingDir, sanitizePathName(body.name ?? "skill.zip", "skill") + ".zip");
      await writeFile(zipPath, Buffer.from(base64, "base64"));
    }

    const extractedDir = join(stagingDir, "extracted");
    await mkdir(extractedDir, { recursive: true });
    await extractZipArchive(zipPath, extractedDir);
    let found;
    try {
      found = await findSkillEntryFile(extractedDir);
    } catch (error) {
      if (error instanceof Error && error.message === "PI_SKILL_ENTRY_NOT_FOUND") {
        throw new Error("ZIP 中没有找到 Pi 原生 SKILL.md。");
      }
      throw error;
    }
    const metadata = parsePiSkillMetadata(found.content, basename(found.rootPath));
    const targetPath = join(skillsDir, `${sanitizePathName(metadata.name)}-${id}`);
    await cp(found.rootPath, targetPath, {
      recursive: true,
      force: false,
      filter: (source) => {
        const normalized = source.replace(/\\/g, "/");
        return !/(^|\/)(\.git|node_modules|dist|build|__MACOSX)(\/|$)/.test(normalized);
      },
    });
    if (typeof metadata.frontmatter.name !== "string" || !metadata.frontmatter.name.trim()) {
      await writeFile(join(targetPath, found.entryFile), formatPiSkillDocument({
        ...metadata.frontmatter,
        name: metadata.name,
        description: metadata.description,
      }, metadata.body), "utf8");
    }

    return {
      id,
      name: metadata.name,
      description: metadata.description,
      enabled: true,
      sourceType: "zip",
      path: targetPath,
      entryFile: found.entryFile,
      piNativeValid: true,
      piNativeError: "",
      importedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } finally {
    await rm(stagingDir, { recursive: true, force: true });
  }
}

const BUILT_IN_SKILL_DIRS = Object.freeze({
  "builtin-skill-computer-use": "computer-use",
});

function resolveBuiltInSkillSlug(skill) {
  const idSlug = BUILT_IN_SKILL_DIRS[String(skill?.id ?? "")];
  if (idSlug) return idSlug;
  const match = String(skill?.path ?? "").trim().match(/^builtin:([a-z0-9-]+)$/i);
  return match ? match[1].toLowerCase() : "";
}

function normalizeSkillConfig(rawSkill) {
  const source = rawSkill && typeof rawSkill === "object" ? rawSkill : {};
  const builtInSlug = resolveBuiltInSkillSlug(source);
  return {
    id: String(source.id ?? createServerId("skill")),
    name: String(source.name ?? "未命名技能"),
    description: String(source.description ?? ""),
    enabled: source.enabled !== false,
    ...(source.builtIn === true || builtInSlug ? { builtIn: true } : {}),
    sourceType: source.sourceType === "zip" ? "zip" : "folder",
    path: String(source.path ?? (builtInSlug ? `builtin:${builtInSlug}` : "")),
    entryFile: String(source.entryFile ?? "SKILL.md"),
    piNativeValid: source.piNativeValid !== false,
    piNativeError: String(source.piNativeError ?? ""),
    importedAt: String(source.importedAt ?? new Date().toISOString()),
    updatedAt: String(source.updatedAt ?? new Date().toISOString()),
  };
}

async function resolveBuiltInSkillEntryPath(dataFilePath, slug, entryFile = "SKILL.md") {
  const normalizedEntry = String(entryFile || "SKILL.md");
  if (dataFilePath) {
    const overrideRoot = resolve(getSkillsDir(dataFilePath), `builtin-${slug}`);
    const overrideEntry = resolve(overrideRoot, normalizedEntry);
    const relativeOverride = relative(overrideRoot, overrideEntry);
    if (relativeOverride && !relativeOverride.startsWith("..") && !isAbsolute(relativeOverride)) {
      try {
        return await realpath(overrideEntry);
      } catch (error) {
        if (error?.code !== "ENOENT") throw error;
      }
    }
  }
  const builtInRoot = await realpath(resolve(__dirname, "skills", slug));
  const entryPath = await realpath(resolve(builtInRoot, normalizedEntry));
  const relativeEntry = relative(builtInRoot, entryPath);
  if (!relativeEntry || relativeEntry.startsWith("..") || isAbsolute(relativeEntry)) {
    throw new Error("Skill 入口文件路径无效。");
  }
  return entryPath;
}

async function resolveImportedSkillEntry(dataFilePath, skill) {
  const builtInSlug = resolveBuiltInSkillSlug(skill);
  if (builtInSlug) {
    return resolveBuiltInSkillEntryPath(dataFilePath, builtInSlug, skill.entryFile);
  }
  const skillsRoot = await realpath(resolve(getSkillsDir(dataFilePath)));
  const rootPath = await realpath(resolve(skill.path));
  const relativeRoot = relative(skillsRoot, rootPath);
  if (!relativeRoot || relativeRoot.startsWith("..") || isAbsolute(relativeRoot)) {
    throw new Error("只能访问已导入到 Renge 数据目录的 Skill。");
  }
  const entryPath = await realpath(resolve(rootPath, skill.entryFile || "SKILL.md"));
  const relativeEntry = relative(rootPath, entryPath);
  if (!relativeEntry || relativeEntry.startsWith("..") || isAbsolute(relativeEntry)) {
    throw new Error("Skill 入口文件路径无效。");
  }
  return entryPath;
}

async function readPiSkillMetadata(dataFilePath, rawSkill) {
  const skill = normalizeSkillConfig(rawSkill);
  const entryPath = await resolveImportedSkillEntry(dataFilePath, skill);
  const parsed = parsePiSkillMetadata(
    await readFile(entryPath, "utf8"),
    basename(dirname(entryPath)),
  );
  return {
    ...skill,
    name: parsed.name,
    description: parsed.description,
    piNativeValid: true,
    piNativeError: "",
  };
}

async function inspectPiSkillMetadata(dataFilePath, rawSkills) {
  const skills = [];
  const errors = [];
  for (const rawSkill of Array.isArray(rawSkills) ? rawSkills : []) {
    const skill = normalizeSkillConfig(rawSkill);
    try {
      skills.push(await readPiSkillMetadata(dataFilePath, skill));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Pi Skill 元数据读取失败。";
      skills.push({
        ...skill,
        enabled: false,
        piNativeValid: false,
        piNativeError: message,
      });
      errors.push({
        id: skill.id,
        name: skill.name,
        error: message,
      });
    }
  }
  return { skills, errors };
}

function buildSkillContextPrompt(skillContexts) {
  const availableSkills = skillContexts.filter((skill) => skill.content.trim());
  if (availableSkills.length === 0) return "";

  return [
    "启用技能（Skills）：",
    "你必须在理解用户请求时自动判断是否匹配以下技能。若匹配，按技能说明执行；若不匹配，不要强行使用。使用某个技能时，先用一句话说明正在使用哪个技能及原因。",
    ...availableSkills.map((skill, index) =>
      [
        `## 技能 ${index + 1}: ${skill.name}`,
        skill.description ? `描述：${skill.description}` : "",
        `来源：${skill.path}`,
        "说明：",
        skill.content,
      ].filter(Boolean).join("\n"),
    ),
  ].join("\n\n");
}

async function readSkillContexts(rawSkills, dataFilePath = "") {
  const skills = Array.isArray(rawSkills) ? rawSkills.map(normalizeSkillConfig) : [];
  const contexts = [];

  for (const skill of skills.filter((item) => item.enabled)) {
    try {
      const builtInSlug = resolveBuiltInSkillSlug(skill);
      let entryPath;
      if (builtInSlug) {
        entryPath = await resolveBuiltInSkillEntryPath(dataFilePath, builtInSlug, skill.entryFile);
      } else {
        const rootPath = resolve(skill.path);
        entryPath = resolve(rootPath, skill.entryFile || "SKILL.md");
        const relativeEntry = relative(rootPath, entryPath);
        if (relativeEntry.startsWith("..") || relativeEntry === ".." || relativeEntry === "") {
          throw new Error("技能入口文件路径无效。");
        }
      }
      const content = (await readFile(entryPath, "utf8")).slice(0, 24000);
      contexts.push({ ...skill, content });
    } catch (error) {
      contexts.push({
        ...skill,
        content: `技能文件读取失败：${compactError(error)}`,
      });
    }
  }

  return {
    skills: contexts.map((skill) => ({
      id: skill.id,
      name: skill.name,
      description: skill.description,
      path: skill.path,
      entryFile: skill.entryFile,
      ok: !skill.content.startsWith("技能文件读取失败："),
    })),
    prompt: buildSkillContextPrompt(contexts),
  };
}

function assertPcFileAccessEnabled() {
  if (process.env.RENGE_PC_FILES === "0") {
    throw new Error("电脑文件服务已禁用。设置 RENGE_PC_FILES=1 后重启服务。");
  }
}

function normalizePcPath(rawPath = "") {
  const path = String(rawPath ?? "").trim();
  if (!path) return "";
  return resolve(path);
}

async function listPcRoots() {
  if (process.platform === "win32") {
    const roots = [];
    for (let code = 65; code <= 90; code += 1) {
      const root = `${String.fromCharCode(code)}:\\`;
      try {
        await stat(root);
        roots.push({ name: root, path: root, kind: "directory" });
      } catch {
        // Drive letter is not mounted or accessible.
      }
    }
    return roots;
  }

  return [
    { name: "/", path: "/", kind: "directory" },
    { name: "Home", path: homedir(), kind: "directory" },
  ];
}

async function listPcDirectory(path) {
  const targetPath = normalizePcPath(path);
  if (!targetPath) return listPcRoots();

  const entries = await readdir(targetPath, { withFileTypes: true });
  const results = await Promise.all(
    entries.map(async (entry) => {
      const entryPath = join(targetPath, entry.name);
      let size = 0;
      let modifiedAt = "";
      try {
        const info = await stat(entryPath);
        size = info.size;
        modifiedAt = info.mtime.toISOString();
      } catch {
        // Keep inaccessible metadata blank while still showing the entry.
      }

      return {
        name: entry.name,
        path: entryPath,
        kind: entry.isDirectory() ? "directory" : "file",
        size,
        modifiedAt,
      };
    }),
  );

  return results.sort((first, second) => {
    if (first.kind !== second.kind) return first.kind === "directory" ? -1 : 1;
    return first.name.localeCompare(second.name, "zh-CN");
  });
}

async function listPcFilesRecursive(rootPath, recursive, limit = 240) {
  const normalizedRoot = normalizePcPath(rootPath);
  const basePath = normalizedRoot || "";
  const results = [];

  async function visit(directoryPath) {
    if (results.length >= limit) return;
    const entries = await readdir(directoryPath, { withFileTypes: true });
    for (const entry of entries) {
      if (results.length >= limit) return;
      const entryPath = join(directoryPath, entry.name);
      const relativePath = basePath
        ? entryPath.slice(basePath.length).replace(/^[/\\]+/, "").replace(/\\/g, "/")
        : entryPath;
      const kind = entry.isDirectory() ? "directory" : "file";
      results.push({ path: relativePath, absolutePath: entryPath, kind });
      if (kind === "directory" && recursive) {
        try {
          await visit(entryPath);
        } catch {
          // Skip inaccessible directories.
        }
      }
    }
  }

  await visit(basePath);
  return results;
}

function resolvePcWorkspacePath(workspacePath, relativePath = "") {
  const rootPath = normalizePcPath(workspacePath);
  if (!rootPath) throw new Error("缺少电脑工作区路径");
  const targetPath = resolve(rootPath, String(relativePath ?? ""));
  if (targetPath !== rootPath && !targetPath.startsWith(`${rootPath.replace(/[\\/]$/, "")}\\`) && !targetPath.startsWith(`${rootPath.replace(/[\\/]$/, "")}/`)) {
    throw new Error("路径不能越出电脑工作区");
  }
  return targetPath;
}

async function handlePcFiles(request, response, pathname) {
  assertPcFileAccessEnabled();
  const requestUrl = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);

  if (pathname === "/api/pc/roots") {
    sendJson(response, 200, { roots: await listPcRoots() });
    return;
  }

  if (pathname === "/api/pc/download-file") {
    if (request.method !== "GET") {
      sendJson(response, 405, { error: "Method not allowed" });
      return;
    }
    const workspacePath = String(requestUrl.searchParams.get("workspacePath") ?? "");
    const relativePath = String(requestUrl.searchParams.get("path") ?? "");
    const downloadName = String(requestUrl.searchParams.get("downloadName") ?? "") || relativePath;
    const targetPath = resolvePcWorkspacePath(workspacePath, relativePath);
    const info = await stat(targetPath);
    response.writeHead(200, {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(info.size),
      "Content-Disposition": `attachment; filename="${getAsciiDownloadFileName(downloadName)}"; filename*=UTF-8''${getContentDispositionFileName(downloadName)}`,
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
    });
    try {
      await pipeline(createReadStream(targetPath), response);
    } catch (error) {
      if (request.destroyed || response.destroyed || response.writableEnded) return;
      throw error;
    }
    return;
  }

  if (pathname === "/api/pc/upload-file") {
    if (request.method !== "PUT" && request.method !== "POST") {
      sendJson(response, 405, { error: "Method not allowed" });
      return;
    }
    const workspacePath = String(requestUrl.searchParams.get("workspacePath") ?? "");
    const relativePath = String(requestUrl.searchParams.get("path") ?? "");
    const targetPath = resolvePcWorkspacePath(workspacePath, relativePath);
    await mkdir(dirname(targetPath), { recursive: true });
    await pipeline(request, createWriteStream(targetPath));
    const info = await stat(targetPath);
    sendJson(response, 200, {
      ok: true,
      path: relativePath,
      operation: "transferUpload",
      bytes: info.size,
    });
    return;
  }

  if (request.method !== "POST") {
    sendJson(response, 405, { error: "Method not allowed" });
    return;
  }

  const body = await readJsonBody(request);

  if (pathname === "/api/pc/browse") {
    sendJson(response, 200, {
      path: normalizePcPath(body.path ?? ""),
      entries: await listPcDirectory(body.path ?? ""),
    });
    return;
  }

  const workspacePath = String(body.workspacePath ?? "");
  const relativePath = String(body.path ?? "");
  const targetPath = resolvePcWorkspacePath(workspacePath, relativePath);

  if (pathname === "/api/pc/list-files") {
    const entries = await listPcFilesRecursive(targetPath, body.recursive !== false, 240);
    sendJson(response, 200, entries.map(({ path, kind }) => ({ path, kind })));
    return;
  }

  if (pathname === "/api/pc/read-file") {
    const fileInfo = await stat(targetPath);
    if (fileInfo.size > MAX_PC_READ_FILE_BYTES) {
      throw new Error(`文件过大（超过 ${Math.round(MAX_PC_READ_FILE_BYTES / (1024 * 1024))} MB），请使用分段读取。`);
    }
    sendJson(response, 200, {
      path: relativePath,
      content: await readFile(targetPath, "utf8"),
    });
    return;
  }

  if (pathname === "/api/pc/read-binary-file") {
    const fileInfo = await stat(targetPath);
    if (fileInfo.size > MAX_PC_READ_FILE_BYTES) {
      throw new Error(`二进制文件过大（超过 ${Math.round(MAX_PC_READ_FILE_BYTES / (1024 * 1024))} MB）。`);
    }
    const content = await readFile(targetPath);
    sendJson(response, 200, {
      path: relativePath,
      size: content.length,
      base64: content.toString("base64"),
    });
    return;
  }

  if (pathname === "/api/pc/read-file-range") {
    const startLine = Math.max(1, Math.floor(Number(body.startLine ?? 1)));
    const requestedEndLine = Math.max(startLine, Math.floor(Number(body.endLine ?? startLine + 120)));
    const selectedLines = [];
    let totalLines = 0;
    const stream = createReadStream(targetPath, { encoding: "utf8" });
    const reader = createInterface({ input: stream, crlfDelay: Infinity });
    try {
      for await (const line of reader) {
        totalLines += 1;
        if (totalLines >= startLine && totalLines <= requestedEndLine) {
          selectedLines.push(line);
        }
      }
    } finally {
      reader.close();
      stream.destroy();
    }
    const endLine = totalLines === 0 ? startLine : Math.min(totalLines, requestedEndLine);
    sendJson(response, 200, {
      path: relativePath,
      startLine,
      endLine,
      totalLines,
      content: selectedLines.join("\n"),
    });
    return;
  }

  if (pathname === "/api/pc/file-info") {
    const info = await stat(targetPath);
    sendJson(response, 200, {
      path: relativePath,
      kind: info.isDirectory() ? "directory" : "file",
      name: targetPath.split(/[\\/]/).filter(Boolean).at(-1) ?? targetPath,
      size: info.size,
      modifiedAt: info.mtime.toISOString(),
    });
    return;
  }

  if (pathname === "/api/pc/search-files") {
    const query = String(body.query ?? "").toLowerCase();
    if (!query.trim()) throw new Error("query 不能为空");
    const includeContent = body.includeContent !== false;
    const files = await listPcFilesRecursive(targetPath, true, 360);
    const matches = [];
    for (const file of files) {
      if (matches.length >= 80) break;
      if (file.kind !== "file") continue;
      if (file.path.toLowerCase().includes(query)) {
        matches.push({ path: file.path, match: "name" });
        continue;
      }
      if (!includeContent || !/\.(cjs|css|csv|env|html|js|json|jsx|md|mjs|scss|ts|tsx|txt|xml|yaml|yml)$/i.test(file.path)) continue;
      try {
        const content = await readFile(file.absolutePath, "utf8");
        const index = content.toLowerCase().indexOf(query);
        if (index >= 0) {
          matches.push({
            path: file.path,
            match: "content",
            preview: content.slice(Math.max(0, index - 60), index + query.length + 120),
          });
        }
      } catch {
        // Skip unreadable or binary-like files.
      }
    }
    sendJson(response, 200, matches);
    return;
  }

  if (pathname === "/api/pc/create-directory") {
    await mkdir(targetPath, { recursive: true });
    sendJson(response, 200, { ok: true, path: relativePath, operation: "mkdir" });
    return;
  }

  if (pathname === "/api/pc/write-file") {
    const existingTarget = await stat(targetPath).catch((error) => {
      if (error?.code === "ENOENT") return null;
      throw error;
    });
    if (existingTarget?.isDirectory()) {
      throw new Error(`目标路径是目录：${relativePath || "."}。请提供包含文件名和扩展名的文件路径，例如 index.html`);
    }
    await mkdir(dirname(targetPath), { recursive: true });
    await writeFile(targetPath, String(body.content ?? ""), "utf8");
    sendJson(response, 200, { ok: true, path: relativePath, operation: "write" });
    return;
  }

  if (pathname === "/api/pc/write-binary-file") {
    const base64 = String(body.base64 ?? "").replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
    const content = Buffer.from(base64, "base64");
    await mkdir(dirname(targetPath), { recursive: true });
    await writeFile(targetPath, content);
    sendJson(response, 200, {
      ok: true,
      path: relativePath,
      operation: "writeBinary",
      bytes: content.length,
    });
    return;
  }

  if (pathname === "/api/pc/delete-path") {
    await rm(targetPath, { recursive: Boolean(body.recursive), force: false });
    sendJson(response, 200, { ok: true, path: relativePath, operation: "delete" });
    return;
  }

  sendJson(response, 404, { error: "Not found" });
}

function getProviderTarget(body) {
  const apiBaseUrl = String(body.apiBaseUrl ?? "").trim().replace(/\/+$/, "");
  const apiKey = String(body.apiKey ?? "");
  const apiType = normalizeProviderApiType(body.apiType);

  if (!apiBaseUrl) {
    throw new Error("缺少 apiBaseUrl");
  }

  return { apiBaseUrl, apiKey, apiType };
}

async function updatePiSkillMetadata(dataFilePath, rawSkill) {
  const skill = normalizeSkillConfig(rawSkill);
  const builtInSlug = resolveBuiltInSkillSlug(skill);
  const entryPath = await resolveImportedSkillEntry(dataFilePath, skill);
  const content = await readFile(entryPath, "utf8");
  let parsed;
  try {
    parsed = parsePiSkillDocument(content);
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes("缺少 Pi 原生 YAML frontmatter")) {
      throw error;
    }
    parsed = { frontmatter: {}, body: content };
  }
  const name = skill.name.trim() || basename(dirname(entryPath));
  const description = skill.description.trim();
  if (!description) throw new Error("Pi Skill 的 description 不能为空。");
  const updatedAt = new Date().toISOString();
  const targetEntryPath = builtInSlug
    ? resolve(getSkillsDir(dataFilePath), `builtin-${builtInSlug}`, skill.entryFile || "SKILL.md")
    : entryPath;
  if (builtInSlug) {
    await mkdir(dirname(targetEntryPath), { recursive: true });
  }
  await writeFile(targetEntryPath, formatPiSkillDocument({
    ...parsed.frontmatter,
    name,
    description,
  }, parsed.body), "utf8");
  return {
    ...skill,
    name,
    description,
    ...(builtInSlug ? { builtIn: true, path: `builtin:${builtInSlug}` } : {}),
    piNativeValid: true,
    piNativeError: "",
    updatedAt,
  };
}

const unsafeObjectKeys = new Set(["__proto__", "constructor", "prototype"]);
const openAiRequestKeys = new Set([
  "audio",
  "frequency_penalty",
  "enable_thinking",
  "include_reasoning",
  "logit_bias",
  "logprobs",
  "max_completion_tokens",
  "max_tokens",
  "messages",
  "metadata",
  "min_p",
  "modalities",
  "model",
  "n",
  "parallel_tool_calls",
  "prediction",
  "presence_penalty",
  "reasoning",
  "reasoning_budget_tokens",
  "reasoning_effort",
  "reasoning_format",
  "chat_template_kwargs",
  "repetition_penalty",
  "response_format",
  "seed",
  "service_tier",
  "stop",
  "store",
  "stream",
  "stream_options",
  "temperature",
  "thinking",
  "thinking_budget_tokens",
  "tool_choice",
  "tools",
  "top_a",
  "top_k",
  "top_logprobs",
  "top_p",
  "user",
  "verbosity",
  "web_search_options",
]);

function isObjectRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function toSafeJsonValue(value) {
  if (Array.isArray(value)) return value.map(toSafeJsonValue);
  if (!isObjectRecord(value)) return value;
  const output = {};
  for (const [key, item] of Object.entries(value)) {
    if (unsafeObjectKeys.has(key)) continue;
    output[key] = toSafeJsonValue(item);
  }
  return output;
}

function mergeRequestObjects(base, overlay) {
  const output = toSafeJsonValue(isObjectRecord(base) ? base : {});
  if (!isObjectRecord(overlay)) return output;
  for (const [key, value] of Object.entries(overlay)) {
    if (unsafeObjectKeys.has(key)) continue;
    output[key] = isObjectRecord(output[key]) && isObjectRecord(value)
      ? mergeRequestObjects(output[key], value)
      : toSafeJsonValue(value);
  }
  return output;
}

function parseTavernObject(value, label) {
  if (value == null || value === "") return {};
  if (isObjectRecord(value)) return toSafeJsonValue(value);
  if (Array.isArray(value)) {
    return value
      .filter(isObjectRecord)
      .reduce((result, item) => mergeRequestObjects(result, item), {});
  }
  if (typeof value !== "string" || !value.trim()) return {};
  let parsed;
  try {
    parsed = parseYaml(value);
  } catch (error) {
    throw new Error(`${label}不是合法 YAML：${compactError(error)}`);
  }
  if (isObjectRecord(parsed)) return toSafeJsonValue(parsed);
  if (Array.isArray(parsed)) {
    return parsed
      .filter(isObjectRecord)
      .reduce((result, item) => mergeRequestObjects(result, item), {});
  }
  throw new Error(`${label}必须是 YAML object`);
}

function parseTavernExcludedPaths(value) {
  if (value == null || value === "") return [];
  if (Array.isArray(value)) return value.map(String).map((item) => item.trim()).filter(Boolean);
  if (isObjectRecord(value)) return Object.keys(value).filter((key) => Boolean(value[key]));
  const text = String(value).trim();
  if (!text) return [];
  try {
    const parsed = parseYaml(text);
    if (Array.isArray(parsed)) {
      return parsed.map(String).map((item) => item.trim()).filter(Boolean);
    }
    if (isObjectRecord(parsed)) return Object.keys(parsed).filter((key) => Boolean(parsed[key]));
  } catch {}
  return text.split(/[,\n]/).map((item) => item.trim()).filter(Boolean);
}

function deleteRequestPath(target, path) {
  const segments = String(path)
    .replace(/\[(?:"([^"]+)"|'([^']+)'|(\d+))\]/g, ".$1$2$3")
    .split(".")
    .map((segment) => segment.trim())
    .filter(Boolean);
  if (segments.length === 0 || segments.some((segment) => unsafeObjectKeys.has(segment))) return;
  let parent = target;
  for (const segment of segments.slice(0, -1)) {
    if (!isObjectRecord(parent) && !Array.isArray(parent)) return;
    parent = parent[segment];
  }
  if (isObjectRecord(parent) || Array.isArray(parent)) delete parent[segments.at(-1)];
}

function normalizeCompatibleApiBaseUrl(value) {
  const normalized = String(value ?? "").trim().replace(/\/+$/, "");
  if (!normalized) return "";
  let parsed;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error("第三方供应商 API 地址无效");
  }
  if (!/^https?:$/.test(parsed.protocol)) {
    throw new Error("第三方供应商 API 地址只支持 HTTP 或 HTTPS");
  }
  return normalized.replace(/\/(?:chat\/completions|models)$/i, "");
}

export function getTavernProviderTarget(body) {
  const apiBaseUrl = normalizeCompatibleApiBaseUrl(
    [body.reverse_proxy, body.custom_url, body.apiBaseUrl, body.apiurl].find(
      (value) => typeof value === "string" && value.trim(),
    ),
  );
  if (!apiBaseUrl) {
    throw new Error("第三方插件没有提供可接管的供应商 API 地址");
  }
  const headers = parseTavernObject(body.custom_include_headers, "附加请求头");
  const authorization = Object.entries(headers).find(([key]) => key.toLowerCase() === "authorization")?.[1];
  const apiKey = String([
    body.proxy_password, body.apiKey, body.api_key, body.key,
    typeof authorization === "string" ? authorization.replace(/^Bearer\s+/i, "") : "",
  ].find((value) => typeof value === "string" && value.trim()) ?? "");
  return { apiBaseUrl, apiKey };
}

function getTavernRequestHeaders(body) {
  return Object.fromEntries(Object.entries(parseTavernObject(body.custom_include_headers, "附加请求头"))
    .filter(([name]) => !/^(?:host|content-length|connection|transfer-encoding|cookie)$/i.test(name))
    .map(([name, value]) => [name, String(value)]));
}

function buildTavernChatCompletionRequest(body) {
  const source = isObjectRecord(body.request) ? body.request : body;
  let requestBody = {};
  for (const key of openAiRequestKeys) {
    if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
    const value = source[key];
    if (value === undefined || value === "unset") continue;
    requestBody[key] = toSafeJsonValue(value);
  }
  if (!requestBody.response_format && isObjectRecord(source.json_schema)) {
    requestBody.response_format = {
      type: "json_schema",
      json_schema: {
        name: String(source.json_schema.name ?? "response"),
        strict: source.json_schema.strict !== false,
        schema: toSafeJsonValue(source.json_schema.value ?? source.json_schema.schema ?? {}),
      },
    };
  }
  return applyTavernRequestOverrides(requestBody, body, source);
}

function applyTavernRequestOverrides(requestBody, body, source = requestBody) {
  let prepared = mergeRequestObjects({}, requestBody);
  prepared = mergeRequestObjects(
    prepared,
    parseTavernObject(
      body.customIncludeBody ?? body.custom_include_body ?? source.custom_include_body,
      "附加主体参数",
    ),
  );
  for (const path of parseTavernExcludedPaths(
    body.customExcludeBody ?? body.custom_exclude_body ?? source.custom_exclude_body,
  )) {
    deleteRequestPath(prepared, path);
  }
  return prepared;
}

function getCompatibleApiEndpoint(apiBaseUrl, endpoint) {
  const suffix = String(endpoint).replace(/^\/+/, "");
  return `${String(apiBaseUrl).replace(/\/+$/, "")}/${suffix}`;
}

const IMAGE_MIME_TYPE_PATTERN = /^image\/[a-z0-9][a-z0-9.+-]*$/i;

function normalizeOutboundImageUrl(value) {
  if (typeof value !== "string") return "";
  const raw = value.trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  if (!/^data:/i.test(raw)) return "";
  const match = raw.match(/^data:([^;,]*)(?:;[^,]*)?;base64(?:,([\s\S]*))?$/i);
  const data = String(match?.[2] ?? "").replace(/\s+/g, "");
  if (!data) return "";
  const candidateMime = String(match?.[1] ?? "").trim().toLowerCase();
  const mime = IMAGE_MIME_TYPE_PATTERN.test(candidateMime) ? candidateMime : "image/png";
  return `data:${mime};base64,${data}`;
}

function sanitizeOutboundMessageContent(content) {
  if (!Array.isArray(content)) return content;
  let removedImage = false;
  const next = content.flatMap((part) => {
    if (!isObjectRecord(part)) return [part];
    if (part.type !== "image_url" && part.type !== "input_image") return [part];
    const rawImageUrl = isObjectRecord(part.image_url) ? part.image_url.url : part.image_url;
    const imageUrl = normalizeOutboundImageUrl(rawImageUrl);
    if (!imageUrl) {
      removedImage = true;
      return [];
    }
    return [{
      ...part,
      ...(part.type === "image_url"
        ? { image_url: isObjectRecord(part.image_url) ? { ...part.image_url, url: imageUrl } : { url: imageUrl } }
        : { image_url: imageUrl }),
    }];
  });
  if (next.length > 0 || !removedImage) return next;
  return [{ type: "text", text: "图片内容无效，未发送。" }];
}

function sanitizeOutboundRequestBody(body) {
  if (!isObjectRecord(body) || !Array.isArray(body.messages)) return body;
  return {
    ...body,
    messages: body.messages.map((message) => {
      if (!isObjectRecord(message)) return message;
      const content = sanitizeOutboundMessageContent(message.content);
      return content === message.content ? message : { ...message, content };
    }),
  };
}

function modelSupportsSmallerImageSize(model) {
  const modelId = String(model ?? "").toLowerCase();
  return (
    modelId.includes("gpt-image-2-1k") ||
    (modelId.includes("image") && /(?:^|[-_])1k(?:$|[-_])/.test(modelId))
  );
}

function pickDefaultImageSize(model, prompt, requestedSize) {
  if (requestedSize) return requestedSize;
  const promptText = String(prompt ?? "");
  if (modelSupportsSmallerImageSize(model) && promptText.length >= 40) {
    return "512x512";
  }
  return "1024x1024";
}

function getImageGenerationPayloadError(payload) {
  if (!payload || typeof payload !== "object") return "";
  if (typeof payload.error === "string") return payload.error.trim();
  if (payload.error && typeof payload.error === "object") {
    const message = String(payload.error.message ?? "").trim();
    if (message) return message;
    const code = String(payload.error.code ?? "").trim();
    if (code) return code;
  }
  return "";
}

function isRelayInputImageUrl(url) {
  return /relay-image-inputs/i.test(String(url ?? ""));
}

function isRetriableImageGenerationPayloadError(payload) {
  const message = getImageGenerationPayloadError(payload).toLowerCase();
  const type = String(payload?.error?.type ?? "").toLowerCase();
  return (
    type === "internal_error" ||
    message.includes("service unavailable") ||
    message.includes("temporarily unavailable")
  );
}

function shouldRetryImageGenerationWithSmallerSize(upstream, imageRequestBody, requestedSize) {
  if (requestedSize) return false;
  const currentSize = String(imageRequestBody?.size ?? "");
  if (!currentSize || currentSize === "512x512") return false;
  if (!modelSupportsSmallerImageSize(imageRequestBody?.model)) return false;
  if (!upstream || upstream.ok || upstream.status !== 504) return false;
  const message = String(upstream.payload?.error?.message ?? "");
  return /timeout/i.test(message);
}

async function proxyJson({ url, apiKey, method = "GET", body, timeoutMs, headers = {} }) {
  const outboundBody = sanitizeOutboundRequestBody(body);
  const ac = new AbortController();
  const timer = timeoutMs ? setTimeout(() => ac.abort(new Error(`upstream timeout after ${timeoutMs}ms`)), timeoutMs) : null;
  let upstreamResponse;
  try {
    upstreamResponse = await fetch(url, {
      method,
      headers: {
        Accept: "application/json",
        ...(outboundBody ? { "Content-Type": "application/json" } : {}),
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        ...headers,
      },
      body: outboundBody ? JSON.stringify(outboundBody) : undefined,
      signal: ac.signal,
      dispatcher: getUpstreamDispatcher(),
    });
  } catch (err) {
    if (timer) clearTimeout(timer);
    return {
      ok: false,
      status: 504,
      payload: { error: { message: describeUpstreamNetworkError(err) } },
    };
  }
  if (timer) clearTimeout(timer);
  const text = await upstreamResponse.text();
  let payload;

  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = {
      error: text || upstreamResponse.statusText || "Upstream returned non-JSON response",
    };
  }

  if (!upstreamResponse.ok) {
    return {
      ok: false,
      status: upstreamResponse.status,
      payload,
    };
  }

  return {
    ok: true,
    status: upstreamResponse.status,
    payload,
  };
}

async function proxyForm({ url, apiKey, method = "POST", form, timeoutMs }) {
  const ac = new AbortController();
  const timer = timeoutMs ? setTimeout(() => ac.abort(new Error(`upstream timeout after ${timeoutMs}ms`)), timeoutMs) : null;
  let upstreamResponse;
  try {
    upstreamResponse = await fetch(url, {
      method,
      headers: {
        Accept: "application/json",
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: form,
      signal: ac.signal,
      dispatcher: getUpstreamDispatcher(),
    });
  } catch (err) {
    if (timer) clearTimeout(timer);
    return {
      ok: false,
      status: 504,
      payload: { error: { message: describeUpstreamNetworkError(err) } },
    };
  }
  if (timer) clearTimeout(timer);

  const text = await upstreamResponse.text();
  let payload;
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = {
      error: text || upstreamResponse.statusText || "Upstream returned non-JSON response",
    };
  }

  if (!upstreamResponse.ok) {
    return {
      ok: false,
      status: upstreamResponse.status,
      payload,
    };
  }

  return {
    ok: true,
    status: upstreamResponse.status,
    payload,
  };
}

async function downloadBinaryWithTimeout(url, timeoutMs = 15000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error(`download timeout after ${timeoutMs}ms`)), timeoutMs);
  try {
    const response = await fetch(url, { signal: ac.signal, dispatcher: getUpstreamDispatcher() });
    const buffer = response.ok ? Buffer.from(await response.arrayBuffer()) : null;
    return { response, buffer };
  } finally {
    clearTimeout(timer);
  }
}

function parseImageDataUrl(dataUrl) {
  const m = String(dataUrl ?? "").match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.*)$/);
  if (!m) return null;
  return {
    mime: m[1],
    buffer: Buffer.from(m[2], "base64"),
  };
}

function imageExtensionFromMime(mime) {
  if (/jpe?g/i.test(mime)) return "jpg";
  if (/webp/i.test(mime)) return "webp";
  if (/gif/i.test(mime)) return "gif";
  return "png";
}

async function createImageEditForm(imageRequestBody, referenceDataUrls) {
  const dataUrls = Array.isArray(referenceDataUrls) ? referenceDataUrls : [referenceDataUrls];
  const parsedImages = dataUrls
    .map((dataUrl) => parseImageDataUrl(dataUrl))
    .filter(Boolean);
  if (parsedImages.length === 0) throw new Error("参考图不是可上传的 data URL");

  const form = new FormData();
  form.append("model", String(imageRequestBody.model ?? ""));
  form.append("prompt", String(imageRequestBody.prompt ?? ""));
  form.append("n", String(imageRequestBody.n ?? 1));
  if (imageRequestBody.size) form.append("size", String(imageRequestBody.size));
  if (imageRequestBody.quality) form.append("quality", String(imageRequestBody.quality));
  if (imageRequestBody.style) form.append("style", String(imageRequestBody.style));
  parsedImages.forEach((parsed, index) => {
    const ext = imageExtensionFromMime(parsed.mime);
    form.append("image", new Blob([parsed.buffer], { type: parsed.mime }), `reference-${index + 1}.${ext}`);
  });
  return form;
}

function stripImageMessageMetadata(text) {
  return String(text ?? "")
    .replace(/<!--\s*(?:local-image-path|source-url)\s*:[\s\S]*?-->/gi, "\n")
    .replace(/!\[[^\]]*\]\((?:https?:\/\/[^)\s]+|data:image\/[^)\s]+|\/api\/session-images\/[^)\s]+)\)/gi, "[图片]")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function buildImageConversationPrompt(messages, extractText, fallbackPrompt) {
  const lines = [];
  let lastUserText = "";
  for (const m of messages) {
    if (!m || (m.role !== "user" && m.role !== "assistant")) continue;
    const raw = extractText(m);
    const text = stripImageMessageMetadata(raw);
    const hasImage = /!\[[^\]]*\]\((?:https?:\/\/[^)\s]+|data:image\/[^)\s]+|\/api\/session-images\/[^)\s]+)\)/i.test(raw) ||
      /<!--\s*(?:local-image-path|source-url)\s*:/i.test(raw) ||
      extractImageRefsFromMessageContent(m).length > 0;
    if (!text && !hasImage) continue;
    if (m.role === "user" && text) lastUserText = text;
    const label = m.role === "user" ? "用户" : "助手";
    lines.push(`${label}: ${text || "[图片]"}`);
  }

  const finalInstruction = lastUserText || String(fallbackPrompt ?? "").trim();
  if (lines.length === 0) return finalInstruction;
  return [
    "这是一个连续图片生成/编辑对话。请像正常改图对话一样，结合下面完整历史文字上下文，以及按时间顺序上传的所有历史图片来执行最后用户要求。",
    "较早图片是原始或中间参考，较晚图片通常是最近一次结果；不要忽略先前用户对主体、颜色、构图、风格和修正方向的要求。",
    "如果历史指令之间有冲突，以最后一条用户要求为准，但保留没有被最后要求覆盖的历史约束。",
    "",
    "历史文字上下文：",
    lines.join("\n"),
    "",
    `最后用户要求：${finalInstruction}`,
  ].join("\n");
}

function extractImageRefsFromMessageContent(m) {
  const refs = [];
  if (!m || !Array.isArray(m.content)) return refs;
  for (const item of m.content) {
    if (!item || typeof item !== "object") continue;
    if (item.type === "image_url") {
      if (typeof item.image_url === "string") refs.push(item.image_url);
      else if (item.image_url && typeof item.image_url.url === "string") refs.push(item.image_url.url);
    } else if (item.type === "input_image") {
      if (typeof item.image_url === "string") refs.push(item.image_url);
      else if (item.image_url && typeof item.image_url.url === "string") refs.push(item.image_url.url);
      else if (typeof item.image === "string") refs.push(item.image);
    }
  }
  return refs;
}

function shouldFallbackImageEditToGeneration(upstream) {
  if (!upstream) return true;
  if ([400, 404, 405, 415, 422].includes(upstream.status)) return true;
  const message = getImageGenerationPayloadError(upstream.payload).toLowerCase();
  return (
    message.includes("not found") ||
    message.includes("unsupported") ||
    message.includes("not support") ||
    message.includes("invalid endpoint") ||
    message.includes("unknown endpoint") ||
    message.includes("multipart") ||
    message.includes("formdata") ||
    message.includes("form data")
  );
}

function getModelIdFromItem(item) {
  if (!item) return "";
  if (typeof item === "string") return item;
  if (typeof item !== "object") return "";
  return String(item.id ?? item.name ?? item.model ?? "").trim();
}

function getModelItems(payload) {
  return [
    ...(Array.isArray(payload?.data) ? payload.data : []),
    ...(Array.isArray(payload?.models) ? payload.models : []),
  ].filter((item) => getModelIdFromItem(item));
}

function hasMoreModels(payload, collectedCount) {
  if (!payload || typeof payload !== "object") return false;
  if (payload.has_more === true || payload.hasMore === true) return true;
  if (payload.has_more === false || payload.hasMore === false) return false;

  const total = Number(payload.total ?? payload.total_count ?? payload.totalCount);
  return Number.isFinite(total) && total > collectedCount;
}

function getNextModelsUrl(payload, currentUrl, collectedCount) {
  if (!payload || typeof payload !== "object") return "";

  const explicitNext =
    payload.next ??
    payload.next_url ??
    payload.nextUrl ??
    payload.links?.next ??
    payload.pagination?.next;
  if (typeof explicitNext === "string" && explicitNext.trim()) {
    return new URL(explicitNext.trim(), currentUrl).toString();
  }

  const current = new URL(currentUrl);
  const cursor = payload.next_cursor ?? payload.nextCursor ?? payload.next_page_token ?? payload.nextPageToken;
  if (cursor) {
    current.searchParams.set("cursor", String(cursor));
    return current.toString();
  }

  if (hasMoreModels(payload, collectedCount)) {
    const lastId = payload.last_id ?? getModelIdFromItem(getModelItems(payload).at(-1));
    if (lastId) {
      current.searchParams.set("after", String(lastId));
      current.searchParams.set("limit", current.searchParams.get("limit") ?? "200");
      return current.toString();
    }

    const page = Number(
      payload.page ??
        payload.current_page ??
        payload.currentPage ??
        current.searchParams.get("page") ??
        current.searchParams.get("page_number"),
    );
    if (Number.isFinite(page)) {
      const nextPage = String(page + 1);
      if (current.searchParams.has("page_number")) {
        current.searchParams.set("page_number", nextPage);
      } else {
        current.searchParams.set("page", nextPage);
      }
      if (!current.searchParams.has("page_size") && !current.searchParams.has("limit")) {
        const pageSize = payload.page_size ?? payload.pageSize ?? payload.limit ?? getModelItems(payload).length;
        if (pageSize) current.searchParams.set("page_size", String(pageSize));
      }
      return current.toString();
    }
  }

  return "";
}

async function listProviderModels({ apiBaseUrl, apiKey }) {
  const maxPages = 30;
  const maxModels = 10000;
  const seenUrls = new Set();
  const modelItems = [];
  const seenModelIds = new Set();
  let nextUrl = `${apiBaseUrl}/models`;
  let lastPayload = {};
  let lastStatus = 200;
  let truncated = false;

  for (let page = 0; page < maxPages && nextUrl; page += 1) {
    if (seenUrls.has(nextUrl)) break;
    seenUrls.add(nextUrl);

    const upstream = await proxyJson({ url: nextUrl, apiKey });
    lastPayload = upstream.payload;
    lastStatus = upstream.status;
    if (!upstream.ok) return upstream;

    const pageItems = getModelItems(upstream.payload);
    let addedOnPage = 0;
    for (const item of pageItems) {
      const modelId = getModelIdFromItem(item);
      if (!modelId || seenModelIds.has(modelId)) continue;
      seenModelIds.add(modelId);
      modelItems.push(item);
      addedOnPage += 1;
      if (modelItems.length >= maxModels) {
        truncated = true;
        break;
      }
    }

    if (truncated) break;
    const candidateNextUrl = getNextModelsUrl(upstream.payload, nextUrl, seenModelIds.size);
    if (!candidateNextUrl || addedOnPage === 0) break;
    nextUrl = candidateNextUrl;
  }

  const hasObjectItems = modelItems.some((item) => item && typeof item === "object");
  return {
    ok: true,
    status: lastStatus,
    payload: {
      ...lastPayload,
      data: hasObjectItems
        ? modelItems.map((item) =>
            typeof item === "string"
              ? { id: item, object: "model" }
              : item,
          )
        : modelItems.map((item) => ({ id: getModelIdFromItem(item), object: "model" })),
      models: modelItems.map((item) => getModelIdFromItem(item)),
      _pagination: {
        pages: seenUrls.size,
        truncated,
      },
    },
  };
}

export function normalizeUpstreamErrorMessage(text, statusText = "") {
  const raw = String(text ?? "").trim();
  if (!raw) return String(statusText || "Upstream request failed");
  if (!/<(?:!doctype|html|head|body|pre)\b/i.test(raw)) return raw;
  const htmlMessage = /<pre\b[^>]*>([\s\S]*?)<\/pre>/i.exec(raw)?.[1]
    ?? /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(raw)?.[1]
    ?? "";
  return htmlMessage
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#(?:39|x27);/gi, "'")
    .replace(/\s+/g, " ")
    .trim() || String(statusText || "Upstream request failed");
}

async function proxyStream({ url, apiKey, body, response, headers = {} }) {
  const outboundBody = sanitizeOutboundRequestBody(body);
  const ac = new AbortController();
  const abortUpstream = () => {
    if (!ac.signal.aborted) ac.abort(new Error("client aborted"));
  };
  response.once("close", abortUpstream);

  let upstreamResponse;
  try {
    upstreamResponse = await fetch(url, {
      method: "POST",
      headers: {
        Accept: "text/event-stream",
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        ...headers,
      },
      body: JSON.stringify(outboundBody),
      signal: ac.signal,
      dispatcher: getUpstreamDispatcher(),
    });
  } catch (error) {
    response.off("close", abortUpstream);
    if (ac.signal.aborted && response.destroyed) return;
    throw new Error(describeUpstreamNetworkError(error), { cause: error });
  }

  if (!upstreamResponse.ok || !upstreamResponse.body) {
    response.off("close", abortUpstream);
    const text = await upstreamResponse.text();
    let payload;
    try {
      payload = text ? JSON.parse(text) : {};
    } catch {
      payload = {
        error: normalizeUpstreamErrorMessage(text, upstreamResponse.statusText),
      };
    }
    sendJson(response, upstreamResponse.status, payload);
    return;
  }

  response.writeHead(200, {
    "Content-Type": "text/event-stream;charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
  });

  const reader = upstreamResponse.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (response.destroyed || response.writableEnded) {
        abortUpstream();
        break;
      }
      response.write(Buffer.from(value));
    }
  } finally {
    response.off("close", abortUpstream);
    try {
      await reader.cancel();
    } catch {}
    if (!response.destroyed && !response.writableEnded) response.end();
  }
}

const activeJevManagers = new Set();
let jevExitCleanupRegistered = false;
function registerJevExitCleanup() {
  if (jevExitCleanupRegistered) return;
  jevExitCleanupRegistered = true;
  const cleanup = () => {
    for (const manager of activeJevManagers) {
      void manager.dispose().catch(() => undefined);
    }
  };
  process.once("SIGINT", () => {
    cleanup();
    process.exit(130);
  });
  process.once("SIGTERM", () => {
    cleanup();
    process.exit(143);
  });
}

function isLocalOrPrivateHostname(hostname) {
  const host = String(hostname ?? "").trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return false;
  if (host === "localhost" || host === "::1" || host === "0.0.0.0" || host.endsWith(".local")) return true;
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) return true;
  const match172 = host.match(/^172\.(\d{1,3})\./);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

async function handlePocketTtsProxy(request, response, body) {
  let rawUrl = String(body?.apiUrl ?? "").trim().replace(/\/+$/, "").replace(/\/(?:v1\/(?:voices|audio\/speech)|tts|voices|presets|docs|health)$/i, "");
  if (rawUrl && !/^[a-z][a-z\d+.-]*:\/\//i.test(rawUrl)) rawUrl = `http://${rawUrl}`;
  let parsed;
  try {
    parsed = new URL(rawUrl);
    if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname) throw new Error("invalid");
  } catch {
    sendJson(response, 400, { error: "TTS API 地址无效。" });
    return;
  }

  const action = String(body?.action ?? "").trim();
  if (!["set_gpt_weights", "set_sovits_weights", "voices", "tts"].includes(action)) {
    sendJson(response, 400, { error: "不支持的 TTS 操作。" });
    return;
  }

  const originPath = rawUrl;
  let targetUrl = "";
  let timeoutMs = 120000;
  const fetchInit = { method: "GET", headers: {} };
  if (action === "voices") {
    targetUrl = `${originPath}/voices`;
    fetchInit.headers = { Accept: "application/json" };
    timeoutMs = 30000;
  } else if (action === "set_gpt_weights" || action === "set_sovits_weights") {
    const weightsPath = String(body?.weightsPath ?? "").trim();
    if (!weightsPath) {
      sendJson(response, 400, { error: "缺少模型权重路径。" });
      return;
    }
    targetUrl = `${originPath}/${action}?weights_path=${encodeURIComponent(weightsPath)}`;
    fetchInit.headers = { Accept: "application/json, text/plain, */*" };
  } else {
    if (!isObjectRecord(body?.payload)) {
      sendJson(response, 400, { error: "缺少 TTS 合成参数。" });
      return;
    }
    targetUrl = `${originPath}/tts`;
    fetchInit.method = "POST";
    fetchInit.headers = { "Content-Type": "application/json", Accept: "audio/wav" };
    fetchInit.body = JSON.stringify(body.payload);
    timeoutMs = 600000;
  }

  const controller = new AbortController();
  const onClose = () => {
    if (!response.writableEnded) controller.abort();
  };
  response.on("close", onClose);
  const timer = setTimeout(() => controller.abort(new Error("TTS 请求超时。")), timeoutMs);
  try {
    const init = {
      ...fetchInit,
      signal: controller.signal,
      ...(isLocalOrPrivateHostname(parsed.hostname) ? {} : { dispatcher: getUpstreamDispatcher() }),
    };
    const upstream = await fetch(targetUrl, init);
    if (!upstream.ok) {
      const rawText = (await upstream.text().catch(() => "")).slice(0, 600);
      let detail = rawText.slice(0, 300);
      try {
        const parsedErr = JSON.parse(rawText);
        if (parsedErr && typeof parsedErr.detail === "string" && parsedErr.detail.trim()) {
          detail = parsedErr.detail.trim();
        } else if (parsedErr && typeof parsedErr.error === "string" && parsedErr.error.trim()) {
          detail = parsedErr.error.trim();
        }
      } catch {
        // Plain text upstream error.
      }
      if (!response.writableEnded && !response.destroyed) {
        sendJson(response, upstream.status, { error: `TTS HTTP ${upstream.status}: ${detail}` });
      }
      return;
    }
    if (action === "voices") {
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (!response.writableEnded && !response.destroyed) {
        response.writeHead(200, {
          "Content-Type": "application/json;charset=utf-8",
          "Content-Length": buf.length,
          "Cache-Control": "no-store",
        });
        response.end(buf);
      }
      return;
    }
    if (action === "tts") {
      const buf = Buffer.from(await upstream.arrayBuffer());
      const contentType = upstream.headers.get("content-type") || "audio/wav";
      if (!buf.length || /json|text\/|html/i.test(contentType)) {
        const preview = buf.toString("utf8").slice(0, 200);
        if (!response.writableEnded && !response.destroyed) {
          sendJson(response, 502, { error: buf.length ? `服务端未返回音频：${preview}` : "服务端返回了空音频。" });
        }
        return;
      }
      if (!response.writableEnded && !response.destroyed) {
        response.writeHead(200, {
          "Content-Type": contentType,
          "Content-Length": buf.length,
          "Cache-Control": "no-store",
        });
        response.end(buf);
      }
      return;
    }
    await upstream.arrayBuffer().catch(() => {});
    if (!response.writableEnded && !response.destroyed) {
      sendJson(response, 200, { ok: true });
    }
  } catch (error) {
    if (!response.writableEnded && !response.destroyed && error?.name !== "AbortError") {
      sendJson(response, 502, { error: describeUpstreamNetworkError(error) });
    }
  } finally {
    clearTimeout(timer);
    response.off("close", onClose);
  }
}

async function handleApi(request, response, pathname, dataFilePath, piHost, temporaryFilesRoot, jevManager) {
  try {
    if (pathname === "/api/rewrite/jev/status" && request.method === "GET") {
      sendJson(response, 200, await jevManager.getStatus());
      return;
    }
    if (pathname === "/api/computer-use/events" && request.method === "GET") {
      if (!isComputerUseRequestAllowed(request)) {
        sendJson(response, 403, { error: "电脑操控接口仅允许本机回环地址调用" });
        return;
      }
      getServerComputerUseManager();
      response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" });
      response.write(": connected\n\n");
      computerUseEventResponses.add(response);
      const heartbeat = setInterval(() => response.write(": heartbeat\n\n"), 15_000);
      heartbeat.unref();
      response.once("close", () => { clearInterval(heartbeat); computerUseEventResponses.delete(response); });
      return;
    }
    if (pathname === "/api/pi/file-tool" && request.method !== "OPTIONS") {
      if (request.method !== "POST") { sendJson(response, 405, { error: "Method not allowed" }); return; }
      const controller = new AbortController();
      const cancel = () => { if (!response.writableEnded) controller.abort(); };
      request.once("aborted", cancel); response.once("close", cancel);
      try {
        const body = await readJsonBody(request);
        sendJson(response, 200, await executeMemoryCodingTool(body, controller.signal));
      } finally { request.off("aborted", cancel); response.off("close", cancel); }
      return;
    }
    if (pathname === "/api/workspace-files" && request.method !== "OPTIONS") {
      if (request.method !== "POST") { sendJson(response, 405, { error: "Method not allowed" }); return; }
      const body = await readJsonBody(request);
      if (body.scope !== "temporary" && body.scope !== "workspace") throw new Error("无效的文件范围。");
      const root = body.scope === "temporary" ? temporaryFilesRoot : String(body.workspacePath ?? "").trim();
      if (!root) throw new Error("没有可用的会话工作区。");
      if (body.scope === "temporary") await mkdir(root, { recursive: true });
      else {
        assertPcFileAccessEnabled();
        if (!isAbsolute(root)) throw new Error("工作区目录不可用。");
        let info;
        try { info = await stat(root); }
        catch (error) {
          if (error.code !== "ENOENT") throw error;
          sendJson(response, 404, { error: "工作区目录不存在。", code: "WORKSPACE_NOT_FOUND" });
          return;
        }
        if (!info.isDirectory()) throw new Error("工作区目录不可用。");
      }
      sendJson(response, 200, await workspaceFileOperation(root, body));
      return;
    }
    if (request.method === "OPTIONS") {
      sendOptions(response);
      return;
    }

    if (pathname === "/api/review/snapshot" || pathname === "/api/review/file") {
      if (request.method !== "POST") { sendJson(response, 405, { error: "Method not allowed" }); return; }
      assertPcFileAccessEnabled();
      const controller = new AbortController();
      const cancel = () => { if (!response.writableEnded) controller.abort(); };
      request.once("aborted", cancel); response.once("close", cancel);
      try {
        const body = await readJsonBody(request);
        const result = await (pathname.endsWith("/snapshot") ? getCodeReviewSnapshot(body, controller.signal) : getCodeReviewFile(body, controller.signal));
        sendJson(response, 200, result);
      } catch (error) {
        if (!controller.signal.aborted && !response.destroyed) sendJson(response, error.status || 500, { error: error.message || "读取代码变更失败。" });
      } finally {
        request.off("aborted", cancel); response.off("close", cancel);
      }
      return;
    }

    if (pathname === "/api/app-data/backup-files") {
      if (request.method !== "GET") {
        sendJson(response, 405, { error: "Method not allowed" });
        return;
      }
      sendJson(response, 200, {
        files: await listCompleteBackupManagedFiles(dirname(dataFilePath)),
      });
      return;
    }

    if (pathname === "/api/app-data/backup-file") {
      if (request.method !== "GET") {
        sendJson(response, 405, { error: "Method not allowed" });
        return;
      }
      const requestUrl = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
      const target = resolveCompleteBackupManagedFile(dirname(dataFilePath), requestUrl.searchParams.get("path"));
      if (!target) {
        sendJson(response, 400, { error: "应用文件路径非法。" });
        return;
      }
      try {
        const rootEntry = join(dirname(dataFilePath), target.relativePath.split("/")[0]);
        const rootStat = await lstat(rootEntry);
        if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
          throw new Error("应用文件目录无效。");
        }
        const rootPath = await realpath(rootEntry);
        const filePath = await realpath(target.filePath);
        const relativePath = relative(rootPath, filePath);
        if (!relativePath || relativePath.startsWith("..") || isAbsolute(relativePath)) {
          throw new Error("应用文件路径越界。");
        }
        const fileStat = await stat(filePath);
        if (!fileStat.isFile()) throw new Error("应用文件不存在。");
        response.writeHead(200, {
          "Content-Type": "application/octet-stream",
          "Content-Length": fileStat.size,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        });
        await pipeline(createReadStream(filePath), response);
      } catch {
        if (!response.headersSent) sendJson(response, 404, { error: "应用文件不存在。" });
      }
      return;
    }

    if (pathname === "/api/app-data/assets") {
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "Method not allowed" });
        return;
      }
      const body = await readJsonBody(request, 16 * 1024 * 1024);
      const dataUrl = typeof body.dataUrl === "string" ? body.dataUrl.trim() : "";
      const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
      if (!match) {
        sendJson(response, 400, { error: "仅支持 PNG、JPEG、WebP 或 GIF Base64 图片。" });
        return;
      }
      const bytes = Buffer.from(match[2].replace(/\s+/g, ""), "base64");
      if (bytes.length === 0) {
        sendJson(response, 400, { error: "图片内容不能为空。" });
        return;
      }
      if (bytes.length > 8 * 1024 * 1024) {
        sendJson(response, 413, { error: "图片大小不能超过 8 MB。" });
        return;
      }
      const mime = match[1].toLowerCase();
      const extension = mime === "image/jpeg" ? ".jpg" : mime === "image/webp" ? ".webp" : mime === "image/gif" ? ".gif" : ".png";
      const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 32);
      const fileName = `pocket-${hash}${extension}`;
      const assetsRoot = join(dirname(dataFilePath), "app-data-assets");
      await mkdir(assetsRoot, { recursive: true });
      const rootStat = await lstat(assetsRoot);
      if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
        throw new Error("图片资源目录无效。");
      }
      const targetPath = join(assetsRoot, fileName);
      const existing = await stat(targetPath).catch(() => null);
      if (!existing) {
        const stagingPath = `${targetPath}.tmp-${process.pid}-${globalThis.crypto.randomUUID()}`;
        try {
          await writeFile(stagingPath, bytes);
          await rename(stagingPath, targetPath);
        } finally {
          await rm(stagingPath, { force: true }).catch(() => undefined);
        }
      }
      sendJson(response, 200, { url: `/api/app-data/assets/${fileName}` });
      return;
    }

    if (pathname.startsWith("/api/app-data/assets/")) {
      if (request.method !== "GET") {
        sendJson(response, 405, { error: "Method not allowed" });
        return;
      }
      let parts;
      try {
        parts = pathname.slice("/api/app-data/assets/".length)
          .split("/")
          .map((part) => decodeURIComponent(part));
      } catch {
        sendJson(response, 400, { error: "图片资源路径非法。" });
        return;
      }
      if (
        parts.length === 0 ||
        parts.some((part) => !part || part === "." || part === ".." || /[\\\x00-\x1f]/.test(part))
      ) {
        sendJson(response, 400, { error: "图片资源路径非法。" });
        return;
      }
      const assetsRoot = join(dirname(dataFilePath), "app-data-assets");
      const assetPath = resolve(assetsRoot, ...parts);
      try {
        const rootStat = await lstat(assetsRoot);
        if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
          throw new Error("图片资源目录无效。");
        }
        const canonicalRoot = await realpath(assetsRoot);
        const canonicalPath = await realpath(assetPath);
        const relativePath = relative(canonicalRoot, canonicalPath);
        if (!relativePath || relativePath.startsWith("..") || isAbsolute(relativePath)) {
          throw new Error("图片资源路径越界。");
        }
        const fileStat = await stat(canonicalPath);
        if (!fileStat.isFile()) throw new Error("图片资源不存在。");
        const contentType = mimeTypes[extname(canonicalPath).toLowerCase()] ?? "application/octet-stream";
        response.writeHead(200, {
          "Content-Type": contentType,
          "Content-Length": fileStat.size,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        });
        await pipeline(createReadStream(canonicalPath), response);
      } catch {
        if (!response.headersSent) sendJson(response, 404, { error: "图片资源不存在。" });
      }
      return;
    }

    if (pathname === "/api/app-data/import-complete") {
      await handleCompleteBackupImport(request, response, dataFilePath);
      return;
    }

    if (pathname === "/api/files/upload" || pathname === "/api/files/delete") {
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "Method not allowed" });
        return;
      }
      const body = await readJsonBody(request);
      const name = normalizeTavernFileName(body.name ?? body.path);
      if (!name) {
        sendJson(response, 400, { error: "Invalid Tavern file name" });
        return;
      }
      const filePath = join(dirname(dataFilePath), "tavern-files", name);
      if (pathname.endsWith("/upload")) {
        const base64 = typeof body.data === "string" ? body.data : "";
        if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)) {
          sendJson(response, 400, { error: "Invalid base64 file data" });
          return;
        }
        await mkdir(dirname(filePath), { recursive: true });
        const staging = `${filePath}.tmp-${process.pid}-${globalThis.crypto.randomUUID()}`;
        try {
          await writeFile(staging, Buffer.from(base64, "base64"));
          await rename(staging, filePath);
        } finally {
          await rm(staging, { force: true });
        }
        sendJson(response, 200, { path: `user/files/${name}` });
      } else {
        await rm(filePath, { force: true });
        sendJson(response, 200, { ok: true });
      }
      return;
    }

    if (pathname === "/api/characters/chats") {
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "Method not allowed" });
        return;
      }
      const body = await readJsonBody(request);
      sendJson(response, 200, await requestAppDataStore(dataFilePath, "characterChats", body.avatar_url));
      return;
    }

    if (pathname === "/api/settings/get" || pathname === "/api/settings/save") {
      sendJson(response, 503, {
        error: "Renge 扩展设置通过 SillyTavern.getContext().extensionSettings 保存",
      });
      return;
    }

    if (pathname === "/api/backends/chat-completions/status") {
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "Method not allowed" });
        return;
      }
      const body = await readJsonBody(request);
      const { apiBaseUrl, apiKey } = getTavernProviderTarget(body);
      const upstream = await listProviderModels({ apiBaseUrl, apiKey });
      sendJson(response, upstream.ok ? 200 : upstream.status, upstream.payload);
      return;
    }

    if (pathname === "/api/backends/chat-completions/generate") {
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "Method not allowed" });
        return;
      }
      const body = await readJsonBody(request);
      const { apiBaseUrl, apiKey } = getTavernProviderTarget(body);
      const requestBody = buildTavernChatCompletionRequest(body);
      const headers = getTavernRequestHeaders(body);
      if (!requestBody.model || !Array.isArray(requestBody.messages)) {
        sendJson(response, 400, { error: "第三方生成请求缺少 model 或 messages" });
        return;
      }
      const url = getCompatibleApiEndpoint(apiBaseUrl, "chat/completions");
      if (requestBody.stream === true) {
        await proxyStream({ url, apiKey, body: requestBody, response, headers });
        return;
      }
      const upstream = await proxyJson({
        url,
        apiKey,
        method: "POST",
        body: requestBody,
        headers,
      });
      sendJson(response, upstream.ok ? 200 : upstream.status, upstream.payload);
      return;
    }

    if (pathname.startsWith("/api/pc/")) {
      await handlePcFiles(request, response, pathname);
      return;
    }

    if (pathname.startsWith("/api/session-images/")) {
      const rest = pathname.slice("/api/session-images/".length);
      const [rawId, ...fileParts] = rest.split("/");
      const sessionId = decodeURIComponent(rawId || "");
      const dir = getSessionImagesDir(dataFilePath, sessionId);
      if (!dir) {
        sendJson(response, 400, { error: "非法 sessionId" });
        return;
      }
      if (request.method === "DELETE" && fileParts.length === 0) {
        await rm(dir, { recursive: true, force: true });
        sendJson(response, 200, { ok: true });
        return;
      }
      if (request.method === "GET" && fileParts.length === 1) {
        const fileName = decodeURIComponent(fileParts[0]);
        if (!/^[A-Za-z0-9._-]{1,200}$/.test(fileName)) {
          sendJson(response, 400, { error: "非法文件名" });
          return;
        }
        const filePath = resolve(dir, fileName);
        const rel = relative(dir, filePath);
        if (rel.startsWith("..") || isAbsolute(rel)) {
          sendJson(response, 400, { error: "路径越界" });
          return;
        }
        try {
          const buf = await readFile(filePath);
          const ext = extname(filePath).toLowerCase();
          const mime = ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : ext === ".webp" ? "image/webp" : ext === ".gif" ? "image/gif" : "image/png";
          response.writeHead(200, {
            "Content-Type": mime,
            "Cache-Control": "public, max-age=31536000, immutable",
            "Access-Control-Allow-Origin": "*",
          });
          response.end(buf);
        } catch (e) {
          sendJson(response, 404, { error: "图片不存在" });
        }
        return;
      }
      sendJson(response, 405, { error: "Method not allowed" });
      return;
    }

    if (pathname === "/api/extensions/update") {
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "Method not allowed" });
        return;
      }
      const body = await readJsonBody(request);
      const extensionId = String(body.id ?? "").trim();
      const piPackageSource = String(body.piPackageSource ?? "").trim();
      const sourceUrl = String(body.sourceUrl ?? "").trim();
      try {
        if (piPackageSource) {
          const extension = await piHost.updatePiPackage(piPackageSource);
          sendJson(response, 200, { extension, updated: true });
          return;
        }
        if (!sourceUrl) {
          sendJson(response, 400, { error: "缺少扩展来源，无法更新。" });
          return;
        }
        const extension = await installTavernExtensionFromGit(dataFilePath, sourceUrl);
        if (extensionId && extension.id !== extensionId) {
          sendJson(response, 409, {
            error: `更新后的扩展 ID 与已安装记录不一致（${extension.id} ≠ ${extensionId}）。`,
          });
          return;
        }
        sendJson(response, 200, { extension, updated: true });
      } catch (error) {
        sendJson(response, 500, {
          error: error instanceof Error ? error.message : "扩展更新失败。",
        });
      }
      return;
    }

    if (pathname === "/api/extensions/install") {
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "Method not allowed" });
        return;
      }
      const body = await readJsonBody(request);
      const source = body.source ?? body.sourceUrl;
      const extension = isPiPackageSource(source)
        ? await piHost.installPiPackage(source)
        : await installTavernExtensionFromGit(dataFilePath, source);
      sendJson(response, 200, { extension });
      return;
    }

    if (pathname.startsWith("/api/extensions/")) {
      const rest = pathname.slice("/api/extensions/".length);
      const [rawId, operation, ...rawFileParts] = rest.split("/");
      const extensionId = decodeURIComponent(rawId || "");
      const extensionDirectory = getExtensionDirectory(dataFilePath, extensionId);
      if (!extensionDirectory) {
        sendJson(response, 400, { error: "非法扩展 ID" });
        return;
      }

      if (request.method === "DELETE" && !operation) {
        const body = await readJsonBody(request);
        const storedData = await readAppData(dataFilePath, ["extensions"]);
        const storedExtension = Array.isArray(storedData.extensions)
          ? storedData.extensions.find((extension) => extension?.id === extensionId)
          : undefined;
        const piPackageSource = body.piPackageSource || (storedExtension?.compatibility === "pi"
          ? storedExtension.piPackageSource || storedExtension.sourceUrl
          : "");
        if (piPackageSource) await piHost.removePiPackage(piPackageSource);
        await rm(extensionDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
        // Complete the persistent deletion before reporting success. Waiting for
        // the renderer's debounced autosave lets a reload restore stale cards.
        await requestAppDataStore(dataFilePath, "removeExtension", extensionId);
        sendJson(response, 200, { ok: true, id: extensionId });
        return;
      }

      if (request.method === "PATCH" && !operation) {
        const body = await readJsonBody(request);
        if (!body.piPackageSource) {
          sendJson(response, 400, { error: "缺少 Pi 插件包源" });
          return;
        }
        const result = await piHost.setPiPackageEnabled(
          body.piPackageSource,
          body.enabled === true,
        );
        sendJson(response, 200, result);
        return;
      }

      if (request.method === "GET" && operation === "files" && rawFileParts.length > 0) {
        const decodedParts = rawFileParts.map((part) => decodeURIComponent(part));
        await serveInstalledExtensionFile(
          response,
          dataFilePath,
          extensionId,
          decodedParts,
        );
        return;
      }

      sendJson(response, 405, { error: "Method not allowed" });
      return;
    }

    if (pathname === "/api/app-data") {
      if (request.method === "GET") {
        const { port1, port2 } = new MessageChannel();
        let headerSent = false;
        const streamDone = new Promise((resolveStream, rejectStream) => {
          port1.on("message", (msg) => {
            if (msg?.end) {
              port1.close();
              if (!headerSent) {
                response.writeHead(200, { "Content-Type": "application/json;charset=utf-8", "Cache-Control": "no-store" });
                headerSent = true;
              }
              response.end();
              resolveStream();
              return;
            }
            if (msg?.error) {
              port1.close();
              rejectStream(Object.assign(new Error(msg.error.message || "读取应用数据失败"), msg.error));
              return;
            }
            if (!headerSent) {
              response.writeHead(200, { "Content-Type": "application/json;charset=utf-8", "Cache-Control": "no-store" });
              headerSent = true;
            }
            const ok = response.write(Buffer.from(msg.chunk.buffer, msg.chunk.byteOffset, msg.chunk.byteLength));
            if (ok || response.destroyed) {
              try { port1.postMessage("next"); } catch {}
            } else {
              response.once("drain", () => {
                try { port1.postMessage("next"); } catch {}
              });
            }
          });
          response.once("close", () => {
            try { port1.postMessage("cancel"); } catch {}
            if (headerSent) resolveStream();
          });
        });
        await Promise.all([
          requestAppDataStore(dataFilePath, "httpStreamRead", { port: port2 }, [port2]),
          streamDone,
        ]);
        return;
      }

      if (request.method === "PUT" || request.method === "POST" || request.method === "PATCH") {
        const bytes = await readAppDataRequestBytes(request);
        const sessionVersions = await requestAppDataStore(dataFilePath, "httpWrite", { method: request.method, body: bytes }, [bytes.buffer]);
        sendJson(response, 200, {
          ok: true,
          sessionVersions,
          dataDir: dirname(dataFilePath),
          dataFile: dataFilePath,
        });
        return;
      }

      if (request.method === "DELETE") {
        await clearAppData(dataFilePath);
        sendJson(response, 200, {
          ok: true,
          dataDir: dirname(dataFilePath),
          dataFile: dataFilePath,
        });
        return;
      }

      sendJson(response, 405, { error: "Method not allowed" });
      return;
    }

    if (pathname === "/api/pi/session") {
      if (request.method !== "DELETE") {
        sendJson(response, 405, { error: "Method not allowed" });
        return;
      }
      const body = await readJsonBody(request);
      const result = await piHost.handleDeleteSession(body);
      sendJson(response, result.status, result.ok ? { ok: true } : { error: result.error });
      return;
    }

    if (request.method !== "POST") {
      sendJson(response, 405, { error: "Method not allowed" });
      return;
    }

    const body = await readJsonBody(request);

    if (pathname === "/api/pi/chat") {
      // Pi requests can be modified by prompt hooks before reaching the
      // provider. Apply the same image URI guard here as the regular proxy so
      // malformed data URLs never reach a multimodal upstream.
      const piBody = isObjectRecord(body) && isObjectRecord(body.request)
        ? { ...body, request: sanitizeOutboundRequestBody(body.request) }
        : body;
      await piHost.handleChat(piBody, request, response);
      return;
    }

    if (pathname === "/api/pi/tool-result") {
      const result = await piHost.handleToolResult(body);
      sendJson(response, result.status, result.ok ? { ok: true } : { error: result.error });
      return;
    }

    if (pathname === "/api/pi/session-activity") {
      const result = await piHost.handleSessionActivity(body);
      sendJson(response, result.status, result.ok ? { ok: true, released: result.released, pending: result.pending } : { error: result.error });
      return;
    }

    if (pathname === "/api/pi/compact") {
      const result = await piHost.handleCompact(body);
      sendJson(response, result.status, result.ok
        ? { ok: true, result: result.result, contextUsage: result.contextUsage }
        : { error: result.error });
      return;
    }

    if (pathname === "/api/pi/set-auto-compaction") {
      const result = await piHost.handleSetAutoCompaction(body);
      sendJson(response, result.status, result.ok
        ? { ok: true, enabled: result.enabled }
        : { error: result.error });
      return;
    }

    if (pathname === "/api/pi/abort") {
      sendJson(response, 200, await piHost.handleAbort(body));
      return;
    }

    if (pathname === "/api/pi/input") {
      const result = await piHost.handleInput(body);
      sendJson(response, result.status, result.ok ? result : { error: result.error });
      return;
    }

    if (pathname === "/api/skills/import-folder") {
      const skill = await importSkillDirectory(dataFilePath, body.path);
      sendJson(response, 200, { skill });
      return;
    }

    if (pathname === "/api/skills/import-zip") {
      const skill = await importSkillZip(dataFilePath, body);
      sendJson(response, 200, { skill });
      return;
    }

    if (pathname === "/api/skills/update") {
      const skill = await updatePiSkillMetadata(dataFilePath, body.skill);
      sendJson(response, 200, { skill });
      return;
    }

    if (pathname === "/api/skills/metadata") {
      sendJson(response, 200, await inspectPiSkillMetadata(dataFilePath, body.skills));
      return;
    }

    if (pathname === "/api/skills/context") {
      const result = await readSkillContexts(body.skills ?? [], dataFilePath);
      sendJson(response, 200, result);
      return;
    }

    if (pathname === "/api/computer-use") {
      if (!isComputerUseRequestAllowed(request)) {
        sendJson(response, 403, { error: "电脑操控接口仅允许本机回环地址调用" });
        return;
      }
      const result = await getServerComputerUseManager().execute(body);
      sendJson(response, 200, result);
      return;
    }

    if (pathname === "/api/mcp/tools") {
      const result = await listMcpTools(body.servers ?? body.mcpServers ?? body);
      sendJson(response, 200, result);
      return;
    }

    if (pathname === "/api/mcp/call-tool") {
      const toolName = String(body.toolName ?? "");
      if (!toolName) {
        sendJson(response, 400, { error: "缺少 toolName" });
        return;
      }
      const args = body.arguments && typeof body.arguments === "object" ? body.arguments : {};
      const result = await callMcpTool(body.servers ?? body.mcpServers ?? {}, toolName, args);
      sendJson(response, 200, result);
      return;
    }

    if (pathname === "/api/pocket/tts") {
      await handlePocketTtsProxy(request, response, body);
      return;
    }

    if (pathname === "/api/rewrite/jev/start") {
      try {
        await jevManager.start({ waitReady: false });
      } catch (err) {
        sendJson(response, 500, {
          ...(await jevManager.getStatus()),
          error: err instanceof Error ? err.message : String(err),
        });
        return;
      }
      sendJson(response, 200, await jevManager.getStatus());
      return;
    }

    if (pathname === "/api/rewrite/jev/stop") {
      sendJson(response, 200, await jevManager.stop());
      return;
    }

    if (pathname === "/api/rewrite/score") {
      const text = typeof body.text === "string" ? body.text : "";
      if (!text.trim()) {
        sendJson(response, 400, { error: "缺少待打分正文" });
        return;
      }
      const protectionEnabled = body.protectionEnabled !== false;
      const userNickname = typeof body.userNickname === "string" ? body.userNickname : "";
      const controller = new AbortController();
      const onClose = () => {
        if (!response.writableEnded) controller.abort();
      };
      request.once("close", onClose);
      try {
        const result = await scoreReplyText({
          text,
          protectionEnabled,
          userNickname,
          jevManager,
          signal: controller.signal,
        });
        sendJson(response, 200, result);
      } catch (err) {
        if (err?.name !== "AbortError" && !controller.signal.aborted) {
          sendJson(response, 500, {
            error: err instanceof Error ? err.message : String(err),
          });
        }
      } finally {
        request.off("close", onClose);
      }
      return;
    }

    const { apiBaseUrl, apiKey, apiType } = getProviderTarget(body);

    if (pathname === "/api/rewrite/stream") {
      const text = typeof body.text === "string" ? body.text : "";
      const modelId = typeof body.modelId === "string" ? body.modelId.trim() : "";
      if (!text.trim()) {
        sendJson(response, 400, { error: "缺少待改写正文" });
        return;
      }
      if (!apiBaseUrl) {
        sendJson(response, 400, { error: "缺少供应商 API 地址" });
        return;
      }
      if (!modelId) {
        sendJson(response, 400, { error: "缺少改文模型 ID" });
        return;
      }
      const mode = body.mode === "partial" ? "partial" : "full";
      const preset = typeof body.preset === "string" ? body.preset : "medium";
      const customInstruction = typeof body.customInstruction === "string" ? body.customInstruction : "";
      const useJev = body.useJev !== false;
      const protectionEnabled = body.protectionEnabled !== false;
      const selectedTiers = Array.isArray(body.selectedTiers) ? body.selectedTiers : [];
      const scoredUnits = Array.isArray(body.scoredUnits) ? body.scoredUnits : null;

      response.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      });
      response.flushHeaders?.();

      const controller = new AbortController();
      const onClose = () => {
        if (!response.writableEnded) controller.abort();
      };
      request.once("close", onClose);
      const keepalive = setInterval(() => {
        if (!response.destroyed && !response.writableEnded) {
          response.write(": keepalive\n\n");
        }
      }, 15_000);
      keepalive.unref?.();

      const writeEvent = (evt) => {
        if (!response.destroyed && !response.writableEnded) {
          response.write(`data: ${JSON.stringify(evt)}\n\n`);
        }
      };

      try {
        if (mode === "partial") {
          await runPartialTextRewrite({
            text,
            provider: { apiBaseUrl, apiKey, apiType },
            modelId,
            preset,
            customInstruction,
            protectionEnabled,
            selectedTiers,
            scoredUnits,
            jevManager,
            signal: controller.signal,
            onEvent: writeEvent,
          });
        } else {
          await runFullTextRewrite({
            text,
            provider: { apiBaseUrl, apiKey, apiType },
            modelId,
            preset,
            customInstruction,
            useJev,
            protectionEnabled,
            jevManager: useJev ? jevManager : null,
            signal: controller.signal,
            onEvent: writeEvent,
          });
        }
      } catch (err) {
        if (err?.name !== "AbortError" && !controller.signal.aborted) {
          writeEvent({
            type: "error",
            error: err instanceof Error ? err.message : String(err),
          });
        }
      } finally {
        clearInterval(keepalive);
        request.off("close", onClose);
        if (!response.destroyed && !response.writableEnded) {
          response.end();
        }
      }
      return;
    }

    if (pathname === "/api/providers/models") {
      const upstream = await listProviderModels({
        apiBaseUrl,
        apiKey,
      });
      sendJson(response, upstream.ok ? 200 : upstream.status, upstream.payload);
      return;
    }

    if (pathname === "/api/chat/completions") {
      if (!isObjectRecord(body.request)) {
        sendJson(response, 400, { error: "缺少 request" });
        return;
      }
      const requestBody = applyTavernRequestOverrides(body.request, body);

      // 检查是否是图片生成模型
      const model = String(requestBody.model ?? "").toLowerCase();
      const isImageModel = 
        model.includes("dall-e") || 
        model.includes("image") || 
        model.includes("gpt-image") ||
        model.includes("stable-diffusion") || 
        model.includes("sd-") ||
        model.includes("midjourney") ||
        model.includes("mj-") ||
        model.includes("flux") ||
        model.includes("civitai");

      console.log("[chat/completions] model=" + JSON.stringify(requestBody.model) + " isImageModel=" + isImageModel + " stream=" + (requestBody.stream === true));
      if (isImageModel) {
        try {
          const extractText = (m) => {
            if (!m) return "";
            if (typeof m.content === "string") return m.content;
            if (Array.isArray(m.content)) {
              return m.content
                .map((item) => (item && item.type === "text" ? item.text : ""))
                .filter(Boolean)
                .join(" ");
            }
            return "";
          };
          const messages = Array.isArray(requestBody.messages) ? requestBody.messages : [];
          const lastUserMessage = [...messages].reverse().find((m) => m && m.role === "user");
          const lastUserPrompt = stripImageMessageMetadata(extractText(lastUserMessage)).trim();
          let prompt = buildImageConversationPrompt(messages, extractText, lastUserPrompt);
          if (!prompt) {
            prompt = messages
              .filter((m) => m && (m.role === "user" || m.role === "assistant"))
              .map(extractText)
              .map(stripImageMessageMetadata)
              .filter(Boolean)
              .join("\n")
              .trim();
          }

          // 收集完整历史图片。对每条消息优先使用本地缓存或会话图片路由；
          // 如果没有本地缓存，再使用外链/data URL。保持时间顺序，让上游能看到完整改图链路。
          const referenceCandidates = [];
          const addReferenceCandidate = (value) => {
            const normalized = String(value ?? "").trim();
            if (!normalized) return;
            if (!referenceCandidates.includes(normalized)) referenceCandidates.push(normalized);
          };
          for (const m of messages) {
            if (!m || (m.role !== "user" && m.role !== "assistant")) continue;
            for (const ref of extractImageRefsFromMessageContent(m)) addReferenceCandidate(ref);
            const t = extractText(m);
            if (!t) continue;
            const localPathRefs = [...t.matchAll(/<!--\s*local-image-path:\s*([^>]+?)\s*-->/gi)].map((match) => match[1]);
            if (localPathRefs.length > 0) {
              localPathRefs.forEach(addReferenceCandidate);
              continue;
            }
            const localSessionRefs = [...t.matchAll(/!\[[^\]]*\]\((\/api\/session-images\/[^)\s]+)\)/gi)].map((match) => match[1]);
            if (localSessionRefs.length > 0) {
              localSessionRefs.forEach(addReferenceCandidate);
              continue;
            }
            [
              ...[...t.matchAll(/<!--\s*source-url:\s*([^>]+?)\s*-->/gi)].map((match) => match[1]),
              ...[...t.matchAll(/!\[[^\]]*\]\((https?:\/\/[^)\s]+|data:image\/[^)\s]+)\)/gi)].map((match) => match[1]),
            ].forEach(addReferenceCandidate);
          }

          // 如果参考图是本地路径或 /api/session-images/...，转成 data URL 以便上游能取到字节。
          // 某个候选失败时继续尝试下一个；成功的所有历史图片都会一起传给 edits。
          const referenceImages = [];
          const referenceDataUrls = [];
          const seenResolvedReferences = new Set();
          for (const candidate of referenceCandidates) {
            try {
              const resolvedReference = await resolveImageReferenceForUpstream(dataFilePath, candidate);
              if (!resolvedReference) continue;
              if (seenResolvedReferences.has(resolvedReference)) continue;
              seenResolvedReferences.add(resolvedReference);
              referenceImages.push(candidate);
              referenceDataUrls.push(resolvedReference);
            } catch (e) {
              console.log("[images/generations] referenceImage candidate load fail: " + String(candidate).slice(0, 120) + " err=" + (e && e.message));
            }
          }
          if (referenceImages.length > 0) {
            console.log("[images/generations] referenceImages count=" + referenceImages.length + " latest=" + String(referenceImages[referenceImages.length - 1]).slice(0, 160));
          }

          console.log("[images/generations] prompt=" + JSON.stringify(prompt.slice(0, 180)) + " referenceCount=" + referenceDataUrls.length);

          if (!prompt) {
            sendJson(response, 400, { error: "图片生成提示词不能为空" });
            return;
          }

          // 构造图片生成请求
          const requestedImageSize = typeof requestBody.size === "string" ? requestBody.size : "";
          const imageRequestBody = {
            prompt,
            model: requestBody.model,
            n: 1,
            size: pickDefaultImageSize(requestBody.model, prompt, requestedImageSize),
            response_format: "url"
          };

          // 支持用户自定义参数
          imageRequestBody.n = 1;
          if (requestBody.quality) imageRequestBody.quality = requestBody.quality;
          if (requestBody.style) imageRequestBody.style = requestBody.style;

          let upstream;
          if (referenceDataUrls.length > 0) {
            console.log("[images/edits] upload references count=" + referenceDataUrls.length + " totalSize=" + referenceDataUrls.reduce((sum, item) => sum + item.length, 0));
            upstream = await proxyForm({
              url: `${apiBaseUrl}/images/edits`,
              apiKey,
              method: "POST",
              form: await createImageEditForm(imageRequestBody, referenceDataUrls),
              timeoutMs: 180_000,
            });
            if (!upstream.ok || getImageGenerationPayloadError(upstream.payload)) {
              console.log("[images/edits] result status=" + upstream.status + " payload=" + JSON.stringify(upstream.payload).slice(0, 300));
            }
          }

          if (!upstream || shouldFallbackImageEditToGeneration(upstream)) {
            // 兼容旧上游：有些 OpenAI-compatible 服务没有 /images/edits，只接受
            // /images/generations 里额外带 image 字段。这个路径作为回退，优先用 edits。
            const latestReferenceDataUrl = referenceDataUrls[referenceDataUrls.length - 1] ?? "";
            if (latestReferenceDataUrl) {
              imageRequestBody.image = latestReferenceDataUrl;
              console.log("[images/generations] fallback inject latest reference size=" + latestReferenceDataUrl.length + " allReferenceCount=" + referenceDataUrls.length);
            }
            upstream = await proxyJson({
              url: `${apiBaseUrl}/images/generations`,
              apiKey,
              method: "POST",
              body: imageRequestBody,
              timeoutMs: 180_000, // 给生图上游 3 分钟，比它内部的 120s 阈值多一些
            });
          }

          if (upstream.ok && isRetriableImageGenerationPayloadError(upstream.payload)) {
            console.log("[images/generations] retry after upstream payload error model=" + JSON.stringify(requestBody.model) + " error=" + JSON.stringify(getImageGenerationPayloadError(upstream.payload)));
            if (referenceDataUrls.length > 0) {
              upstream = await proxyForm({
                url: `${apiBaseUrl}/images/edits`,
                apiKey,
                method: "POST",
                form: await createImageEditForm(imageRequestBody, referenceDataUrls),
                timeoutMs: 180_000,
              });
            } else {
              upstream = await proxyJson({
                url: `${apiBaseUrl}/images/generations`,
                apiKey,
                method: "POST",
                body: imageRequestBody,
                timeoutMs: 180_000,
              });
            }
          }

          if (shouldRetryImageGenerationWithSmallerSize(upstream, imageRequestBody, requestedImageSize)) {
            const retryBody = { ...imageRequestBody, size: "512x512" };
            console.log("[images/generations] retry with smaller size after timeout model=" + JSON.stringify(requestBody.model) + " originalSize=" + JSON.stringify(imageRequestBody.size));
            upstream = await proxyJson({
              url: `${apiBaseUrl}/images/generations`,
              apiKey,
              method: "POST",
              body: retryBody,
              timeoutMs: 90_000,
            });
          }

          const payloadErrorMessage = upstream.ok ? getImageGenerationPayloadError(upstream.payload) : "";

          if (upstream.ok && !payloadErrorMessage) {
            // 转换为聊天 completion 格式
            const images = (upstream.payload.data ?? []).slice(0, 1);
            try { const first = images[0]; const sample = first ? Object.fromEntries(Object.entries(first).map(([k,v]) => [k, typeof v === "string" ? v.slice(0, 80) : typeof v])) : null; console.log("[images/generations] ok count=" + images.length + " keys=" + (first ? Object.keys(first).join(",") : "-") + " sample=" + JSON.stringify(sample)); } catch {}
            if (images.length === 0) {
              sendJson(response, 200, {
                id: "img_" + Date.now(),
                object: "chat.completion",
                created: Math.floor(Date.now() / 1000),
                model: requestBody.model,
                choices: [
                  {
                    index: 0,
                    message: {
                      role: "assistant",
                      content: "图片生成失败，没有返回任何图片结果"
                    },
                    finish_reason: "stop"
                  }
                ],
                usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
              });
              return;
            }

            // 支持多张图片和base64格式；外链图片落盘以便本地识图 MCP 可读。
            // 优先按 sessionId 分目录持久化，会话删除时一并清理；缺 sessionId 时退化到公共目录。
            const sessionImagesDir = getSessionImagesDir(dataFilePath, body.sessionId);
            const imagesDir = sessionImagesDir || join(dirname(dataFilePath), "generated-images");
            try { await mkdir(imagesDir, { recursive: true }); } catch (e) { console.log("[images/generations] mkdir fail: " + (e && e.message)); }
            const parts = await Promise.all(images.map(async (img, idx) => {
              let imageUrl = "";
              if (typeof img.url === "string" && img.url) {
                imageUrl = img.url;
              } else if (typeof img.b64_json === "string" && img.b64_json) {
                imageUrl = `data:image/png;base64,${img.b64_json}`;
              } else if (typeof img.image_url === "string" && img.image_url) {
                imageUrl = img.image_url;
              } else if (img.image_url && typeof img.image_url === "object" && typeof img.image_url.url === "string") {
                imageUrl = img.image_url.url;
              } else if (typeof img.base64 === "string" && img.base64) {
                imageUrl = `data:image/png;base64,${img.base64}`;
              }
              if (!imageUrl) {
                return "图片生成失败：上游未返回 url 或 b64_json 字段";
              }
              // 落盘：外链/dataURL 缓存到本地，便于本地视觉模型识图
              let localPath = "";
              try {
                const stamp = Date.now();
                const rand = Math.random().toString(36).slice(2, 8);
                if (imageUrl.startsWith("data:")) {
                  const m = imageUrl.match(/^data:image\/([a-zA-Z0-9.+-]+);base64,(.*)$/);
                  if (m) {
                    const ext = (m[1] || "png").toLowerCase().replace("jpeg", "jpg");
                    const fname = `${stamp}-${rand}-${idx}.${ext}`;
                    const fpath = join(imagesDir, fname);
                    await writeFile(fpath, Buffer.from(m[2], "base64"));
                    localPath = fpath;
                  }
                } else if (/^https?:\/\//i.test(imageUrl)) {
                  const { response: resp, buffer: buf } = await downloadBinaryWithTimeout(imageUrl, 15000);
                  if (resp.ok && buf) {
                    const ct = resp.headers.get("content-type") || "";
                    let ext = "png";
                    if (/jpeg|jpg/i.test(ct)) ext = "jpg";
                    else if (/webp/i.test(ct)) ext = "webp";
                    else if (/gif/i.test(ct)) ext = "gif";
                    else if (/png/i.test(ct)) ext = "png";
                    else {
                      try {
                        const urlExt = extname(new URL(imageUrl).pathname).replace(/^\./, "").toLowerCase();
                        if (urlExt) ext = urlExt.replace("jpeg", "jpg");
                      } catch {}
                    }
                    const fname = `${stamp}-${rand}-${idx}.${ext}`;
                    const fpath = join(imagesDir, fname);
                    await writeFile(fpath, buf);
                    localPath = fpath;
                  } else {
                    console.log("[images/generations] download fail status=" + resp.status + " url=" + imageUrl.slice(0, 120));
                  }
                }
              } catch (e) {
                console.log("[images/generations] cache fail: " + (e && e.message));
              }
              // 若已落到会话目录，markdown 改指向本地服务路由，做到会话级可持久化展示
              let displayUrl = imageUrl;
              let fileName = "";
              if (localPath && sessionImagesDir && localPath.startsWith(sessionImagesDir)) {
                fileName = basename(localPath);
                displayUrl = `/api/session-images/${encodeURIComponent(body.sessionId)}/${encodeURIComponent(fileName)}`;
              }
              const md = `![生成的图片](${displayUrl})`;
              // 原始外链（如果有）保留下来，便于下一轮图生图直接给上游传外链而不是塞 base64
              const isHttpOrigin = typeof imageUrl === "string" && /^https?:\/\//i.test(imageUrl);
              const annotations = [];
              if (localPath) annotations.push(`<!-- local-image-path: ${localPath} -->`);
              if (isHttpOrigin && imageUrl !== displayUrl) annotations.push(`<!-- source-url: ${imageUrl} -->`);
              if (annotations.length === 0) return md;
              return `${md}\n\n${annotations.join("\n")}`;
            }));
            const content = parts.join("\n\n");

            sendJson(response, 200, {
              id: "img_" + Date.now(),
              object: "chat.completion",
              created: Math.floor(Date.now() / 1000),
              model: requestBody.model,
              choices: [
                {
                  index: 0,
                  message: { role: "assistant", content },
                  finish_reason: "stop"
                }
              ],
              usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
            });
          } else {
            // 处理上游错误，给出更友好的提示
            console.log("[images/generations] upstream FAIL status=" + upstream.status + " payload=" + JSON.stringify(upstream.payload).slice(0, 300));
            const errorMsg =
              payloadErrorMessage ||
              upstream.payload?.error?.message ||
              JSON.stringify(upstream.payload);
            sendJson(response, upstream.ok ? 502 : upstream.status, {
              error: `图片生成失败: ${errorMsg}`
            });
          }
        } catch (error) {
          sendJson(response, 500, {
            error: `图片生成出错: ${error.message}`
          });
        }
        return;
      }
      if (requestBody.stream === true) {
        const upstreamRequest = apiType === "responses"
          ? buildResponsesApiRequest(requestBody)
          : requestBody;
        await proxyStream({
          url: getCompatibleApiEndpoint(
            apiBaseUrl,
            apiType === "responses" ? "responses" : "chat/completions",
          ),
          apiKey,
          body: upstreamRequest,
          response,
        });
        return;
      }

      const upstreamRequest = apiType === "responses"
        ? buildResponsesApiRequest(requestBody)
        : requestBody;
      const upstream = await proxyJson({
        url: getCompatibleApiEndpoint(
          apiBaseUrl,
          apiType === "responses" ? "responses" : "chat/completions",
        ),
        apiKey,
        method: "POST",
        body: upstreamRequest,
      });
      sendJson(response, upstream.ok ? 200 : upstream.status, upstream.payload);
      return;
    }

    sendJson(response, 404, { error: "Not found" });
  } catch (error) {
    if (response.destroyed) {
      return;
    }
    if (response.headersSent) {
      if (!response.writableEnded) response.end();
      return;
    }
    sendJson(response, error?.status === 409 ? 409 : 500, {
      error: error instanceof Error ? error.message : "Internal server error",
    });
  }
}

async function serveTavernScriptAsset(request, response, pathname, dataDir) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" });
    response.end("Method not allowed");
    return;
  }
  let parts;
  try {
    // Keep existing locally imported Yuyuan loaders working after migration.
    const assetPath = pathname.startsWith("/yuyuan/")
      ? pathname.slice(1)
      : pathname.slice("/tavern-script-assets/".length);
    parts = assetPath.split("/").map(decodeURIComponent);
  } catch {
    sendJson(response, 400, { error: "非法脚本资源路径" });
    return;
  }
  if (!parts.length || parts.some(part => !part || part === "." || part === ".." || /[\\/:\x00-\x1f]/.test(part))) {
    sendJson(response, 400, { error: "非法脚本资源路径" });
    return;
  }
  const root = join(dataDir, "tavern-script-assets");
  try {
    const rootInfo = await lstat(root);
    if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) throw new Error("Invalid asset root");
    const canonicalRoot = await realpath(root);
    const filePath = await realpath(resolve(root, ...parts));
    const fromRoot = relative(canonicalRoot, filePath);
    if (!fromRoot || fromRoot === ".." || fromRoot.startsWith(".." + sep) || isAbsolute(fromRoot)) {
      sendJson(response, 403, { error: "脚本资源路径越界" });
      return;
    }
    const fileInfo = await stat(filePath);
    if (!fileInfo.isFile()) throw new Error("Not a file");
    response.writeHead(200, {
      "Content-Type": mimeTypes[extname(filePath).toLowerCase()] ?? "application/octet-stream",
      "Content-Length": fileInfo.size,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    });
    if (request.method === "HEAD") response.end();
    else await pipeline(createReadStream(filePath), response);
  } catch {
    if (!response.headersSent) sendJson(response, 404, { error: "脚本资源不存在，请先安装到应用数据目录。" });
    else if (!response.writableEnded) response.end();
  }
}

async function serveStatic(request, response, pathname) {
  const requestedPath = pathname === "/" ? "/index.html" : pathname;
  const normalizedPath = normalize(decodeURIComponent(requestedPath)).replace(/^(\.\.[/\\])+/, "");
  const filePath = resolve(join(distDir, normalizedPath));

  if (!filePath.startsWith(distDir)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  try {
    const content = await readFile(filePath);
    const extension = extname(filePath);
    response.writeHead(200, {
      "Content-Type": mimeTypes[extension] ?? "application/octet-stream",
      "Cache-Control": extension === ".html" ? "no-store" : "public, max-age=31536000, immutable",
    });
    response.end(content);
  } catch {
    const indexContent = await readFile(join(distDir, "index.html"));
    response.writeHead(200, {
      "Content-Type": "text/html;charset=utf-8",
      "Cache-Control": "no-store",
    });
    response.end(indexContent);
  }
}

async function serveTemporaryFilePreview(
  request,
  response,
  pathname,
  temporaryFilesRoot,
) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" });
    response.end("Method not allowed");
    return;
  }
  if (!temporaryFilesRoot) {
    response.writeHead(404);
    response.end("Not found");
    return;
  }

  let requestedPath;
  try {
    requestedPath = decodeURIComponent(pathname.slice("/temporary-files/".length));
  } catch {
    response.writeHead(400);
    response.end("Invalid path");
    return;
  }
  if (!requestedPath || requestedPath.includes("\0")) {
    response.writeHead(404);
    response.end("Not found");
    return;
  }

  try {
    const rootPath = await realpath(temporaryFilesRoot);
    const filePath = await realpath(resolve(rootPath, requestedPath));
    const relativePath = relative(rootPath, filePath);
    const outsideRoot =
      relativePath === ".."
      || relativePath.startsWith("../")
      || relativePath.startsWith("..\\")
      || isAbsolute(relativePath);
    if (outsideRoot) {
      response.writeHead(403);
      response.end("Forbidden");
      return;
    }

    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) {
      response.writeHead(404);
      response.end("Not found");
      return;
    }
    const extension = extname(filePath).toLowerCase();
    response.writeHead(200, {
      "Content-Type": mimeTypes[extension] ?? "application/octet-stream",
      "Content-Length": fileStat.size,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    });
    if (request.method === "HEAD") response.end();
    else await pipeline(createReadStream(filePath), response);
  } catch {
    if (!response.headersSent) response.writeHead(404);
    if (!response.writableEnded) response.end("Not found");
  }
}

export function startRengeServer(options = {}) {
  let dataStoreRetained = false;
  const host = options.host ?? "::";
  const port = options.port ?? defaultPort;
  const dataDir = resolve(options.dataDir ?? getDefaultDataDir());
  const dataFilePath = resolve(dataDir, appDataFileName);
  const temporaryFilesRoot = options.temporaryFilesRoot
    ? resolve(options.temporaryFilesRoot)
    : join(dataDir, "temporary-files");
  const piAgentDir = resolve(options.piAgentDir ?? join(dataDir, ".pi", "agent"));
  const createPiHost = options.isolatePiHost ? createRengePiWorkerHost : createRengePiHost;
  const piHost = createPiHost({ defaultCwd: __dirname, dataDir, agentDir: piAgentDir, authorizeTool: options.authorizePiTool });
  const jevManager = options.jevManager || createJevManager({ dataDir, ...(options.jevOptions || {}) });
  activeJevManagers.add(jevManager);
  registerJevExitCleanup();
  const directImageDispatcher = createHtmlPreviewImageDispatcher();
  const serveHtmlPreviewImage = createHtmlPreviewImageHandler({ fetchImage: async (url, options) => {
    // Public image hosts may fail through the system proxy. Try the direct
    // route first; retain the configured route for networks requiring it.
    try { return await fetch(url, { ...options, signal: AbortSignal.timeout(8_000), dispatcher: directImageDispatcher }); }
    catch (error) {
      if (error?.code === "RENGE_IMAGE_PRIVATE_ADDRESS" || error?.cause?.code === "RENGE_IMAGE_PRIVATE_ADDRESS") throw error;
      return fetch(url, { ...options, dispatcher: getUpstreamDispatcher() });
    }
  } });
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
    const isHtmlPreviewOrigin = url.hostname.toLowerCase() === "preview.localhost";

    if (url.pathname === "/html-preview-image") {
      await serveHtmlPreviewImage(request, response, url);
      return;
    }

    if (isHtmlPreviewOrigin && url.pathname.startsWith("/temporary-files/")) {
      await serveTemporaryFilePreview(
        request,
        response,
        url.pathname,
        temporaryFilesRoot,
      );
      return;
    }

    if (
      isHtmlPreviewOrigin &&
      (url.pathname === "/csrf-token" ||
        tavernCompatModulePaths.has(url.pathname) ||
        url.pathname.startsWith("/scripts/extensions/") ||
        url.pathname.startsWith("/api/"))
    ) {
      sendJson(response, 404, { error: "Not found" });
      return;
    }

    if (url.pathname.startsWith("/tavern-script-assets/") || url.pathname.startsWith("/yuyuan/")) {
      if (isHtmlPreviewOrigin) {
        sendJson(response, 404, { error: "Not found" });
        return;
      }
      await serveTavernScriptAsset(request, response, url.pathname, dataDir);
      return;
    }

    if (url.pathname === "/csrf-token") {
      if (request.method !== "GET") {
        sendJson(response, 405, { error: "Method not allowed" });
        return;
      }
      sendJson(response, 200, { token: "renge-local-extension" });
      return;
    }

    if (url.pathname === "/api/tavern-module-proxy") {
      await serveTavernModuleProxy(request, response, url);
      return;
    }

    if (tavernCompatModulePaths.has(url.pathname)) {
      if (request.method !== "GET") {
        sendJson(response, 405, { error: "Method not allowed" });
        return;
      }
      sendTavernCompatModule(response);
      return;
    }

    if (url.pathname.startsWith("/scripts/extensions/third-party/")) {
      if (request.method !== "GET") {
        sendJson(response, 405, { error: "Method not allowed" });
        return;
      }
      try {
        const rest = url.pathname.slice("/scripts/extensions/third-party/".length);
        const [rawId, ...rawFileParts] = rest.split("/");
        const extensionId = decodeURIComponent(rawId || "");
        const decodedParts = rawFileParts.map((part) => decodeURIComponent(part));
        await serveInstalledExtensionFile(response, dataFilePath, extensionId, decodedParts);
      } catch {
        sendJson(response, 400, { error: "非法扩展文件路径" });
      }
      return;
    }

    if (url.pathname.startsWith("/scripts/extensions/")) {
      sendJson(response, 404, { error: "扩展资源不存在" });
      return;
    }

    if (url.pathname.startsWith("/api/")) {
      await handleApi(request, response, url.pathname, dataFilePath, piHost, temporaryFilesRoot, jevManager);
      return;
    }

    if (url.pathname.startsWith("/user/files/")) {
      let name;
      try {
        name = normalizeTavernFileName(decodeURIComponent(url.pathname.slice("/user/files/".length)));
      } catch {
        name = null;
      }
      if (isHtmlPreviewOrigin || request.method !== "GET" || !name) {
        sendJson(response, 400, { error: "Invalid Tavern file request" });
        return;
      }
      try {
        const bytes = await readFile(join(dirname(dataFilePath), "tavern-files", name));
        response.writeHead(200, { "Content-Type": "application/octet-stream", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
        response.end(bytes);
      } catch {
        sendJson(response, 404, { error: "File not found" });
      }
      return;
    }

    await serveStatic(request, response, url.pathname);
  });
  let piHostDisposal;
  const disposePiHost = () => piHostDisposal ??= Promise.resolve().then(() => piHost.dispose());
  server.once("close", () => {
    if (dataStoreRetained) releaseAppDataStore(dataFilePath);
    serverComputerUseManager?.dispose();
    serverComputerUseManager = null;
    activeJevManagers.delete(jevManager);
    void Promise.resolve(jevManager.dispose?.()).catch(() => undefined);
    void disposePiHost().catch(() => undefined);
    void directImageDispatcher.close();
  });

  return new Promise((resolveServer, rejectServer) => {
    server.once("error", rejectServer);
    server.listen(port, host, () => {
      retainAppDataStore(dataFilePath);
      dataStoreRetained = true;
      server.off("error", rejectServer);
      const address = server.address();
      const actualPort = typeof address === "object" && address ? address.port : port;
      resolveServer({
        server,
        host,
        port: actualPort,
        url: `http://127.0.0.1:${actualPort}`,
        dataDir,
        dataFile: dataFilePath,
        disposePiHost,
      });
    });
  });
}

function formatNetworkUrl(address, port) {
  if (!address) return "";
  if (address.family === "IPv6") {
    const scopedAddress = address.address.includes("%")
      ? address.address.slice(0, address.address.indexOf("%"))
      : address.address;
    return `http://[${scopedAddress}]:${port}`;
  }
  return `http://${address.address}:${port}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startRengeServer({ host: "::", port: defaultPort }).then(({ port, dataFile }) => {
    console.log(`Renge Agent Lab server running at http://localhost:${port}`);
    const networkUrls = Object.values(networkInterfaces())
      .flat()
      .filter((address) => address && !address.internal && (address.family === "IPv4" || address.family === "IPv6"))
      .map((address) => formatNetworkUrl(address, port))
      .filter(Boolean);
    if (networkUrls.length > 0) {
      console.log(`Network access: ${networkUrls.join("  ")}`);
    }
    console.log("External IPv6 access uses the global IPv6 address above, if your firewall and ISP allow inbound connections.");
    console.log(`Persistent data: ${dataFile}`);
  });
}


