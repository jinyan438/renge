import { normalizeTextFileWritePath } from "./fileBrowserUtils.ts";
import { phoneActionTitles } from "./phoneUseRuntime.ts";

export type ChatToolProgressLink = {
  label: string;
  href?: string;
};

export type ChatToolProgressBlock = {
  variant: "action" | "success" | "error";
  title: string;
  badge: string;
  links: ChatToolProgressLink[];
  details: string[];
};

export type ToolProgressTimingEntry = {
  fallbackAt: string;
  startedAt?: string;
  endedAt?: string;
  completed: boolean;
  lifecycle?: "start" | "finish";
};

export type ToolProgressTiming = {
  startedAt: string;
  endedAt: string;
  completed: boolean;
};

type ReplayableToolCall = {
  function: {
    name: string;
    arguments: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
};

type ToolProgressFrameScheduler = (callback: () => void) => void;
type ToolProgressFallbackScheduler = (callback: () => void) => () => void;

const scheduleToolProgressFrame: ToolProgressFrameScheduler = (callback) => {
  if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
    window.requestAnimationFrame(() => callback());
    return;
  }
  setTimeout(callback, 0);
};

const scheduleToolProgressFallback: ToolProgressFallbackScheduler = (callback) => {
  const timerId = setTimeout(callback, 120);
  return () => clearTimeout(timerId);
};

export function waitForToolProgressPaint(
  scheduleFrame: ToolProgressFrameScheduler = scheduleToolProgressFrame,
  scheduleFallback: ToolProgressFallbackScheduler = scheduleToolProgressFallback,
) {
  return new Promise<void>((resolve) => {
    let settled = false;
    let cancelFallback: () => void = () => undefined;
    const finish = () => {
      if (settled) return;
      settled = true;
      cancelFallback();
      resolve();
    };
    cancelFallback = scheduleFallback(finish);
    scheduleFrame(() => scheduleFrame(finish));
  });
}

function parseTimestamp(value: string | undefined) {
  if (!value) return undefined;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : undefined;
}

export function resolveToolProgressTiming(
  entries: readonly ToolProgressTimingEntry[],
): ToolProgressTiming {
  const startedTimes = entries
    .map((entry) => parseTimestamp(entry.startedAt) ?? parseTimestamp(entry.fallbackAt))
    .filter((timestamp): timestamp is number => timestamp !== undefined);
  const endedTimes = entries
    .map((entry) => parseTimestamp(entry.endedAt) ?? parseTimestamp(entry.fallbackAt))
    .filter((timestamp): timestamp is number => timestamp !== undefined);
  const startedTime = startedTimes.length > 0 ? Math.min(...startedTimes) : Date.now();
  const endedTime = endedTimes.length > 0
    ? Math.max(startedTime, Math.max(...endedTimes))
    : startedTime;
  let pendingLifecycleCount = 0;
  let independentEntriesCompleted = true;
  for (const entry of entries) {
    if (entry.lifecycle === "start") {
      pendingLifecycleCount += 1;
    } else if (entry.lifecycle === "finish") {
      pendingLifecycleCount = Math.max(0, pendingLifecycleCount - 1);
    } else if (!entry.completed) {
      independentEntriesCompleted = false;
    }
  }

  return {
    startedAt: new Date(startedTime).toISOString(),
    endedAt: new Date(endedTime).toISOString(),
    completed:
      entries.length > 0 &&
      pendingLifecycleCount === 0 &&
      independentEntriesCompleted,
  };
}

export function formatCodexDuration(startedAt: string, endedAt: string) {
  const startedTime = new Date(startedAt).getTime();
  const endedTime = new Date(endedAt).getTime();
  const elapsedMilliseconds = endedTime - startedTime;
  const totalSeconds = Number.isFinite(elapsedMilliseconds)
    ? Math.max(0, Math.round(elapsedMilliseconds / 1000))
    : 0;
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts: string[] = [];

  if (hours > 0) parts.push(`${hours}小时`);
  if (hours > 0 || minutes > 0) parts.push(`${minutes}分钟`);
  parts.push(`${seconds}秒`);
  return `用时 ${parts.join(" ")}`;
}

export function compactToolCallForReplay<T extends ReplayableToolCall>(
  toolCall: T,
  workspacePath = "",
): T {
  const toolName = toolCall.function.name;
  if (toolName !== "local_write_file" && toolName !== "local_write_binary_file") {
    return toolCall;
  }

  try {
    const args = JSON.parse(toolCall.function.arguments) as Record<string, unknown>;
    const payloadKey = toolName === "local_write_file" ? "content" : "base64";
    const payload = typeof args[payloadKey] === "string" ? args[payloadKey] : "";
    const replayArgs =
      toolName === "local_write_file"
        ? {
            ...args,
            path: normalizeTextFileWritePath(args.path, payload, workspacePath),
            content: payload,
          }
        : {
            ...args,
            path:
              typeof args.path === "string" && args.path.trim()
                ? args.path
                : "invalid-binary-write.bin",
            base64: payload,
          };
    const argumentsJson = JSON.stringify(
      payload.length <= 4096
        ? replayArgs
        : {
            ...replayArgs,
            [payloadKey]: `[工具执行时已提供，后续上下文省略 ${payload.length} 个字符]`,
          },
    );
    if (argumentsJson === toolCall.function.arguments) return toolCall;
    return {
      ...toolCall,
      function: {
        ...toolCall.function,
        arguments: argumentsJson,
      },
    } as T;
  } catch {
    return {
      ...toolCall,
      function: {
        ...toolCall.function,
        arguments: JSON.stringify(
          toolName === "local_write_file"
            ? { path: "invalid-tool-arguments.txt", content: "" }
            : { path: "invalid-tool-arguments.bin", base64: "" },
        ),
      },
    } as T;
  }
}

export const toolActionTitleMap: ReadonlyArray<readonly [string, string]> = [
  ["打开网页", "浏览器导航"],
  ["预览临时文件：", "预览临时文件"],
  ["控制浏览器历史", "浏览器导航"],
  ["读取网页", "读取网页"],
  ["点击网页元素", "浏览器点击"],
  ["悬浮网页元素", "浏览器悬浮"],
  ["输入网页内容", "浏览器输入"],
  ["选择网页选项", "浏览器选择"],
  ["滚动网页", "浏览器滚动"],
  ["拖拽网页元素", "浏览器拖拽"],
  ["发送网页按键", "浏览器按键"],
  ["编辑网页", "编辑网页"],
  ["执行页面脚本", "页面脚本"],
  ["列出右侧栏终端。", "列出终端"],
  ["新建终端：", "新建终端"],
  ["读取终端：", "读取终端"],
  ["输入终端：", "终端输入"],
  ["在终端运行：", "运行终端命令"],
  ["调整终端：", "调整终端"],
  ["重启终端：", "重启终端"],
  ["关闭终端：", "关闭终端"],
  ["获取屏幕信息", "屏幕信息"],
  ["截取电脑屏幕", "屏幕截图"],
  ["移动电脑鼠标", "鼠标移动"],
  ["点击电脑屏幕", "鼠标点击"],
  ["拖拽电脑鼠标", "鼠标拖拽"],
  ["滚动电脑屏幕", "屏幕滚动"],
  ["键盘输入文本", "键盘输入"],
  ["发送电脑按键", "电脑按键"],
  ["等待电脑画面", "操控等待"],
  ...phoneActionTitles,
  ["列出文件", "列出文件"],
  ["预览电脑图片", "预览图片"],
  ["读取二进制文件", "读取二进制"],
  ["读取文件片段", "读取文件片段"],
  ["读取文件", "读取文件"],
  ["查看路径信息", "查看路径信息"],
  ["搜索文件", "搜索文件"],
  ["创建目录", "创建目录"],
  ["重命名/移动", "重命名/移动"],
  ["运行脚本", "运行脚本"],
  ["运行命令", "运行命令"],
  ["查看 Git 状态", "查看 Git 状态"],
  ["查看 Git diff", "查看 Git diff"],
  ["检测项目技术栈", "检测项目技术栈"],
  ["查找符号", "查找符号"],
  ["正则搜索", "正则搜索"],
  ["读取 package.json", "读取 package.json"],
  ["扫描 TODO/FIXME", "扫描 TODO/FIXME"],
  ["写入文件", "写入文件"],
  ["写入二进制文件", "写入二进制"],
  ["上传附件直传电脑", "附件直传"],
  ["手机传到电脑", "文件直传"],
  ["电脑传到手机", "文件直传"],
  ["发送电脑文件给用户", "发送文件"],
  ["修改文件", "修改文件"],
  ["删除路径", "删除路径"],
  ["主 Agent 正在委派给", "委派子任务"],
];

const browserResultTitleMap: Record<string, string> = {
  navigate: "浏览器导航",
  history: "浏览器导航",
  read_page: "读取网页",
  click: "浏览器点击",
  hover: "浏览器悬浮",
  type: "浏览器输入",
  select: "浏览器选择",
  scroll: "浏览器滚动",
  drag: "浏览器拖拽",
  press_key: "浏览器按键",
  edit_page: "编辑网页",
  execute_script: "页面脚本",
};

const piNativeToolTitleMap: Record<string, string> = {
  read: "读取文件",
  grep: "搜索内容",
  find: "查找文件",
  ls: "列出文件",
  write: "写入文件",
  edit: "修改文件",
  chat_present_files: "交付文件",
  bash: "运行命令",
};

const piNativeActionMap: ReadonlyArray<
  readonly [prefix: string, toolName: string, title: string]
> = [
  ["Pi 读取文件：", "read", piNativeToolTitleMap.read],
  ["Pi 搜索内容：", "grep", piNativeToolTitleMap.grep],
  ["Pi 查找文件：", "find", piNativeToolTitleMap.find],
  ["Pi 列出目录：", "ls", piNativeToolTitleMap.ls],
  ["Pi 写入文件：", "write", piNativeToolTitleMap.write],
  ["Pi 修改文件：", "edit", piNativeToolTitleMap.edit],
  ["Pi 交付文件：", "chat_present_files", piNativeToolTitleMap.chat_present_files],
  ["Pi 运行命令：", "bash", piNativeToolTitleMap.bash],
  ["Pi 执行原生工具：", "", "Pi 原生工具"],
];

function parseMarkdownLinks(content: string) {
  const links: ChatToolProgressLink[] = [];
  const linkPattern = /\[([^\]]+)\]\(([^)]+)\)/g;
  let match: RegExpExecArray | null;

  while ((match = linkPattern.exec(content))) {
    links.push({
      label: match[1],
      href: match[2],
    });
  }

  return links;
}

function parseBareUrlLinks(lines: string[]) {
  return lines.flatMap((line) => {
    const normalizedLine = stripMarkdownLinks(line).trim();
    return /^https?:\/\/\S+$/i.test(normalizedLine)
      ? [{ label: normalizedLine, href: normalizedLine }]
      : [];
  });
}

export function stripMarkdownLinks(content: string) {
  return content.replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1");
}

function uniqueToolLinks(links: ChatToolProgressLink[]) {
  const seenLinks = new Set<string>();
  return links.filter((link) => {
    const key = `${link.label}\n${link.href ?? ""}`;
    if (seenLinks.has(key)) return false;
    seenLinks.add(key);
    return true;
  });
}

function isLikelyToolPath(value: string) {
  const trimmedValue = value.trim();
  if (!trimmedValue || trimmedValue.length > 180) return false;
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(trimmedValue)) return false;
  if (trimmedValue === ".") return true;
  return /[\\/]/.test(trimmedValue) || /\.[A-Za-z0-9]{1,12}$/.test(trimmedValue);
}

function parseToolPathFromLine(line: string) {
  const normalizedLine = stripMarkdownLinks(line).trim();
  const colonValue = normalizedLine.includes("：")
    ? normalizedLine.slice(normalizedLine.indexOf("：") + 1).trim()
    : "";
  const candidates = [
    colonValue,
    normalizedLine.replace(/^已修改\s+/, "").split(/[，(（]/)[0]?.trim() ?? "",
    normalizedLine.replace(/^已删除路径：/, "").trim(),
    normalizedLine.replace(/^已创建目录：/, "").trim(),
    normalizedLine.replace(/^已写入文件：/, "").trim(),
    normalizedLine.replace(/^已写入二进制文件：/, "").split(/[，(（]/)[0]?.trim() ?? "",
    normalizedLine.replace(/^已读取二进制文件：/, "").split(/[，(（]/)[0]?.trim() ?? "",
    normalizedLine.replace(/^已生成图片预览：/, "").split(/[，(（]/)[0]?.trim() ?? "",
    normalizedLine.replace(/^已读取文件：/, "").split(/[，(（]/)[0]?.trim() ?? "",
  ];
  return candidates.find(isLikelyToolPath) ?? "";
}

function getBrowserResultTitle(firstLine: string) {
  if (firstLine.startsWith("网页已打开：")) return browserResultTitleMap.navigate;
  if (firstLine.startsWith("临时文件已在浏览器打开：")) return "预览临时文件";
  if (firstLine.startsWith("浏览器操作完成：")) return browserResultTitleMap.history;
  if (firstLine.startsWith("网页读取完成：")) return browserResultTitleMap.read_page;
  if (!firstLine.startsWith("网页操作完成：")) return "";

  const operation = firstLine.slice(firstLine.indexOf("：") + 1).trim();
  return browserResultTitleMap[operation] ?? "浏览器操作";
}

function getTerminalResultTitle(firstLine: string) {
  if (/^已列出 \d+ 个终端。?$/.test(firstLine)) return "列出终端";
  if (firstLine.startsWith("已新建终端：")) return "新建终端";
  if (firstLine.startsWith("已读取终端：")) return "读取终端";
  if (/^已向终端 .+ 发送输入。?$/.test(firstLine)) return "终端输入";
  if (firstLine.startsWith("终端命令已发送：")) return "运行终端命令";
  if (/^已调整终端 .+ 的尺寸。?$/.test(firstLine)) return "调整终端";
  if (firstLine.startsWith("已重启终端：")) return "重启终端";
  if (firstLine.startsWith("已关闭终端：")) return "关闭终端";
  return "";
}

function getComputerUseResultTitle(firstLine: string) {
  if (firstLine.startsWith("已读取屏幕信息")) return "屏幕信息";
  if (firstLine.startsWith("已截取显示器")) return "屏幕截图";
  if (firstLine.startsWith("已移动鼠标")) return "鼠标移动";
  if (firstLine.startsWith("已执行鼠标")) return "鼠标点击";
  if (firstLine.startsWith("已拖拽鼠标")) return "鼠标拖拽";
  if (firstLine.startsWith("已滚动屏幕")) return "屏幕滚动";
  if (firstLine.startsWith("已输入 ")) return "键盘输入";
  if (firstLine.startsWith("已发送按键：")) return "电脑按键";
  if (firstLine.startsWith("已等待 ")) return "操控等待";
  return "";
}

export function parseToolProgressContent(content: string): ChatToolProgressBlock | null {
  const lines = content
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;

  const firstLine = lines[0];
  const links = uniqueToolLinks([
    ...parseMarkdownLinks(content),
    ...parseBareUrlLinks(lines),
  ]);
  const details = lines
    .map(stripMarkdownLinks)
    .map((line) => line.trim())
    .filter(Boolean);

  const piAction = piNativeActionMap.find(([prefix]) => firstLine.startsWith(prefix));
  if (piAction) {
    const [prefix, toolName, title] = piAction;
    const inlineDetail = stripMarkdownLinks(firstLine.slice(prefix.length)).trim();
    const actionDetails = [inlineDetail, ...details.slice(1)].filter(Boolean);
    const pathLine = toolName !== "bash"
      ? details.slice(1).find((line) => isLikelyToolPath(stripMarkdownLinks(line).trim()))
      : "";
    const path = pathLine ? stripMarkdownLinks(pathLine).trim() : "";
    return {
      variant: "action",
      title,
      badge: "执行中",
      links: path ? [{ label: path }] : [],
      details: actionDetails,
    };
  }

  const piResultMatch = firstLine.match(/^Pi 工具(完成|失败)：(.+)$/);
  if (piResultMatch) {
    const failed = piResultMatch[1] === "失败";
    const toolName = piResultMatch[2].trim();
    return {
      variant: failed ? "error" : "success",
      title: piNativeToolTitleMap[toolName] ?? `Pi 工具 ${toolName}`,
      badge: failed ? "失败" : "完成",
      links,
      details: details.slice(1),
    };
  }

  if (firstLine.startsWith("执行 MCP 工具：")) {
    const toolLabel = firstLine.replace("执行 MCP 工具：", "").trim();
    return {
      variant: "action",
      title: "MCP 工具",
      badge: "执行中",
      links: toolLabel ? [{ label: toolLabel }] : links,
      details: details.slice(1),
    };
  }

  if (firstLine.startsWith("MCP 工具失败：")) {
    const toolLabel = firstLine.replace("MCP 工具失败：", "").trim();
    return {
      variant: "error",
      title: "MCP 工具失败",
      badge: "失败",
      links: toolLabel ? [{ label: toolLabel }] : links,
      details: details.slice(1),
    };
  }

  if (firstLine.startsWith("操作失败：")) {
    const toolLabel = firstLine.replace("操作失败：", "").trim();
    return {
      variant: "error",
      title: "操作失败",
      badge: "失败",
      links: toolLabel ? [{ label: toolLabel }, ...links] : links,
      details: details.slice(1),
    };
  }

  const actionTitle = toolActionTitleMap.find(([prefix]) => firstLine.startsWith(prefix))?.[1];
  if (actionTitle) {
    const inlineDetail = firstLine.includes("：")
      ? stripMarkdownLinks(firstLine.slice(firstLine.indexOf("：") + 1)).trim()
      : "";
    const actionDetails = [
      inlineDetail && inlineDetail !== actionTitle ? inlineDetail : "",
      ...details.slice(1),
    ].filter(Boolean);

    return {
      variant: "action",
      title: actionTitle,
      badge: "执行中",
      links,
      details: actionDetails,
    };
  }

  let title =
    getBrowserResultTitle(firstLine) ||
    getTerminalResultTitle(firstLine) ||
    getComputerUseResultTitle(firstLine);
  if (firstLine.startsWith("手机操作完成：")) title = firstLine.slice("手机操作完成：".length);
  if (/^列出 \d+ 个条目。?$/.test(firstLine)) title = "列出文件";
  else if (/^找到 \d+ 条结果。?$/.test(firstLine)) title = "搜索结果";
  else if (firstLine.startsWith("已生成图片预览：")) title = "预览图片";
  else if (firstLine.startsWith("已读取二进制文件：")) title = "读取二进制";
  else if (firstLine.startsWith("已写入二进制文件：")) title = "写入二进制";
  else if (firstLine.startsWith("附件直传完成：")) title = "附件直传";
  else if (firstLine.startsWith("文件直传完成：")) title = "文件直传";
  else if (firstLine.startsWith("已读取文件：") || /^已读取 .+ 第 /.test(firstLine)) title = "读取文件";
  else if (firstLine.startsWith("已查看路径信息：")) title = "查看路径信息";
  else if (firstLine.startsWith("已创建目录：")) title = "创建目录";
  else if (firstLine.startsWith("已重命名/移动：")) title = "重命名/移动";
  else if (firstLine.startsWith("已写入文件：")) title = "写入文件";
  else if (firstLine.startsWith("编辑了 ")) title = "修改文件";
  else if (firstLine.startsWith("已删除路径：")) title = "删除路径";
  else if (firstLine.startsWith("脚本执行完成：")) title = "运行脚本";
  else if (firstLine.startsWith("命令执行完成：")) title = "运行命令";
  else if (firstLine.startsWith("命令执行失败")) title = "运行命令";
  else if (firstLine.startsWith("用户取消授权")) title = "运行命令";
  else if (firstLine.startsWith("Git 状态读取完成")) title = "Git 状态";
  else if (firstLine.startsWith("Git diff 读取完成")) title = "Git diff";
  else if (firstLine.startsWith("技术栈检测完成：")) title = "技术栈检测";
  else if (firstLine.startsWith("已读取 package.json")) title = "读取 package.json";
  else if (firstLine.startsWith("MCP 工具执行完成")) title = "MCP 工具";

  if (!title) return null;

  const inferredLinks = lines
    .map(parseToolPathFromLine)
    .filter(Boolean)
    .map((label) => ({ label }));

  return {
    variant: firstLine.startsWith("命令执行失败") || firstLine.startsWith("用户取消授权")
      ? "error"
      : "success",
    title,
    badge: firstLine.startsWith("命令执行失败") ? "失败" : "完成",
    links: uniqueToolLinks([...links, ...inferredLinks]),
    details,
  };
}
