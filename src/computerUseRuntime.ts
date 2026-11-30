type ComputerUseToolArguments = Record<string, unknown>;

export type ComputerUseCancellation = {
  id: string;
  reason: "physical_escape";
  sessionId: string;
  runId: string;
};

export const COMPUTER_USE_CANCELLATION_STEERING = "用户按下实体键盘 Esc，已撤销授予 AI 的本次电脑操控权。请立即停止本次电脑操控，不要重试已取消的动作，也不要继续原来的操控计划。简短告知用户已停止，并等待用户的新指示。";

export type ComputerUseDesktopApi = {
  computerUseExecute(options: Record<string, unknown>): Promise<unknown>;
  onComputerUseCancelled?(listener: (event: ComputerUseCancellation) => void): () => void;
};

const COMPUTER_USE_TOOL_MAP: Readonly<Record<string, { action: string; title: string }>> = {
  computer_screen_info: { action: "screen_info", title: "屏幕信息" },
  computer_screenshot: { action: "screenshot", title: "屏幕截图" },
  computer_click: { action: "click", title: "鼠标点击" },
  computer_move: { action: "move", title: "鼠标移动" },
  computer_drag: { action: "drag", title: "鼠标拖拽" },
  computer_scroll: { action: "scroll", title: "屏幕滚动" },
  computer_type: { action: "type", title: "键盘输入" },
  computer_keypress: { action: "keypress", title: "电脑按键" },
  computer_wait: { action: "wait", title: "操控等待" },
};

const COMPUTER_USE_TOOL_NAMES = new Set(Object.keys(COMPUTER_USE_TOOL_MAP));

function isLocalDesktopBrowserHost() {
  if (typeof window === "undefined") return false;
  const win = window as Window & {
    rengeAndroid?: { isAndroid?: boolean };
    RengeAndroidNative?: unknown;
  };
  if (win.rengeAndroid?.isAndroid || win.RengeAndroidNative) return false;
  if (window.navigator?.webdriver === true) return false;
  const host = String(window.location?.hostname ?? "").trim().toLowerCase();
  return host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]";
}

const localHttpComputerUseApi: ComputerUseDesktopApi = {
  async computerUseExecute(options) {
    const response = await fetch("/api/computer-use", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(options),
    });
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) {
      throw new Error(payload.error || `电脑操控调用失败：${response.status}`);
    }
    return payload;
  },
};

export function getComputerUseApi(): ComputerUseDesktopApi | null {
  if (typeof window === "undefined") return null;
  const desktop = window.rengeDesktop as (Partial<ComputerUseDesktopApi> & {
    isElectron?: boolean;
  }) | undefined;
  if (desktop?.isElectron && typeof desktop.computerUseExecute === "function") {
    return desktop as ComputerUseDesktopApi;
  }
  if (isLocalDesktopBrowserHost()) {
    return localHttpComputerUseApi;
  }
  return null;
}

export function isComputerUseAvailable() {
  return getComputerUseApi() !== null;
}

export function getComputerUseCancellation(value: unknown): ComputerUseCancellation | null {
  if (!value || typeof value !== "object") return null;
  const event = value as Partial<ComputerUseCancellation>;
  return typeof event.id === "string" && Boolean(event.id) && event.reason === "physical_escape"
    && typeof event.sessionId === "string" && Boolean(event.sessionId) && typeof event.runId === "string"
    ? event as ComputerUseCancellation : null;
}

export function subscribeComputerUseCancellation(listener: (event: ComputerUseCancellation) => void) {
  const receive = (value: unknown) => {
    const event = getComputerUseCancellation(value);
    if (event) listener(event);
  };
  const api = getComputerUseApi();
  if (api?.onComputerUseCancelled) return api.onComputerUseCancelled(receive);
  if (api !== localHttpComputerUseApi || typeof EventSource === "undefined") return () => {};
  const events = new EventSource("/api/computer-use/events");
  events.onmessage = message => {
    try { receive(JSON.parse(message.data)); } catch { /* Ignore malformed events. */ }
  };
  return () => events.close();
}

export function isComputerUseToolName(toolName: string) {
  return COMPUTER_USE_TOOL_NAMES.has(toolName);
}

export function getComputerUseToolTitle(toolName: string) {
  return COMPUTER_USE_TOOL_MAP[toolName]?.title ?? "电脑操控";
}

export function formatComputerUseToolSummary(
  toolName: string,
  args: Record<string, unknown> = {},
) {
  switch (toolName) {
    case "computer_screen_info":
      return "显示器与光标状态";
    case "computer_screenshot": {
      const region = args.region && typeof args.region === "object" && !Array.isArray(args.region)
        ? (args.region as Record<string, unknown>)
        : null;
      if (region) {
        return `区域 (${Number(region.x ?? 0)}, ${Number(region.y ?? 0)}) ${Number(region.width ?? 0)}×${Number(region.height ?? 0)}`;
      }
      return args.displayId !== undefined ? `显示器 ${String(args.displayId)}` : "全屏";
    }
    case "computer_click": {
      const button = args.button === "right" ? "右键" : args.button === "middle" ? "中键" : "左键";
      const count = Number(args.clickCount ?? (args.doubleClick === true ? 2 : 1));
      const clickKind = count === 2 ? "双击" : count === 3 ? "三击" : "单击";
      const hasCoord = args.x !== undefined && args.y !== undefined;
      return `${button}${clickKind}${hasCoord ? ` (${Number(args.x)}, ${Number(args.y)})` : ""}`;
    }
    case "computer_move":
      return `(${Number(args.x ?? 0)}, ${Number(args.y ?? 0)})`;
    case "computer_drag": {
      if (Array.isArray(args.path) && args.path.length >= 2) {
        const first = args.path[0] as Record<string, unknown>;
        const last = args.path[args.path.length - 1] as Record<string, unknown>;
        return `(${Number(first?.x ?? 0)}, ${Number(first?.y ?? 0)}) -> (${Number(last?.x ?? 0)}, ${Number(last?.y ?? 0)})`;
      }
      return `(${Number(args.startX ?? 0)}, ${Number(args.startY ?? 0)}) -> (${Number(args.endX ?? 0)}, ${Number(args.endY ?? 0)})`;
    }
    case "computer_scroll": {
      const dir = typeof args.direction === "string" && args.direction
        ? args.direction
        : `dy=${Number(args.deltaY ?? 0)}`;
      const at = args.x !== undefined && args.y !== undefined
        ? ` @ (${Number(args.x)}, ${Number(args.y)})`
        : "";
      return `${dir}${at}`;
    }
    case "computer_type": {
      const len = typeof args.text === "string" ? args.text.length : 0;
      return `${len} 个字符${args.submit === true ? " + Enter" : ""}`;
    }
    case "computer_keypress": {
      if (Array.isArray(args.keys) && args.keys.length > 0) {
        return args.keys.map(String).join("+");
      }
      return String(args.key ?? "");
    }
    case "computer_wait":
      return `${Number(args.ms ?? 1000)}ms`;
    default:
      return toolName;
  }
}

export const computerUseToolDefinitions = [
  {
    type: "function" as const,
    function: {
      name: "computer_screenshot",
      description:
        "截取当前电脑桌面画面（或指定显示器/局部放大区域），返回可供视觉定位的截图、坐标空间尺寸、当前鼠标位置与前台窗口标题。操作鼠标前必须先截图定位。",
      parameters: {
        type: "object",
        properties: {
          displayId: {
            type: "string",
            description: "可选显示器 ID（例如 '0'）；省略时使用上次操作的显示器或主显示器。",
          },
          region: {
            type: "object",
            description: "可选局部放大裁剪区域（使用当前显示器截图坐标空间），用于看清小图标或细小文字。",
            properties: {
              x: { type: "number", description: "区域左上角 x 坐标。" },
              y: { type: "number", description: "区域左上角 y 坐标。" },
              width: { type: "number", description: "区域宽度。" },
              height: { type: "number", description: "区域高度。" },
            },
            required: ["x", "y", "width", "height"],
          },
          showCursor: {
            type: "boolean",
            description: "是否在截图中标记当前鼠标光标位置，默认 true。",
          },
          format: {
            type: "string",
            enum: ["jpeg", "png"],
            description: "图片编码格式；全屏默认 jpeg，局部裁剪默认 png。",
          },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "computer_screen_info",
      description: "读取当前电脑所有显示器的分辨率、缩放比例、截图坐标空间、鼠标当前坐标和前台活动窗口标题。",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "computer_click",
      description: "在电脑屏幕指定坐标处移动鼠标并执行左键/右键/中键单击、双击或三击。坐标直接使用 computer_screenshot 返回的坐标空间。",
      parameters: {
        type: "object",
        properties: {
          x: { type: "number", description: "目标 x 坐标（省略则在当前光标位置点击）。" },
          y: { type: "number", description: "目标 y 坐标（省略则在当前光标位置点击）。" },
          button: {
            type: "string",
            enum: ["left", "right", "middle"],
            description: "鼠标按键，默认 left。",
          },
          clickCount: {
            type: "number",
            description: "点击次数：1 为单击（默认），2 为双击，3 为三击。",
          },
          doubleClick: {
            type: "boolean",
            description: "设为 true 时等同于 clickCount=2。",
          },
          modifiers: {
            type: "array",
            items: { type: "string", enum: ["ctrl", "shift", "alt", "win"] },
            description: "点击时按住的修饰键列表，例如 ['ctrl'] 或 ['shift']。",
          },
          holdMs: {
            type: "number",
            description: "按下保持毫秒数，默认 25。",
          },
          delayMs: {
            type: "number",
            description: "点击后等待界面响应的毫秒数，默认 90。",
          },
          screenshot: {
            type: "boolean",
            description: "设为 true 时在点击后立即附带最新屏幕截图返回，减少一轮往返。",
          },
          displayId: {
            type: "string",
            description: "可选目标显示器 ID。",
          },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "computer_move",
      description: "将电脑鼠标光标移动到指定坐标（不点击），用于触发悬停菜单、Tooltip 或预先定位。",
      parameters: {
        type: "object",
        properties: {
          x: { type: "number", description: "目标 x 坐标。" },
          y: { type: "number", description: "目标 y 坐标。" },
          delayMs: { type: "number", description: "移动后等待毫秒数，默认 30。" },
          screenshot: { type: "boolean", description: "是否在移动后直接返回最新截图。" },
          displayId: { type: "string", description: "可选目标显示器 ID。" },
        },
        required: ["x", "y"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "computer_drag",
      description: "按住鼠标按键从起点平滑拖拽到终点（或沿多点路径 path 拖拽），用于拖动窗口、滑块、选区或画布元素。",
      parameters: {
        type: "object",
        properties: {
          startX: { type: "number", description: "起点 x 坐标（未使用 path 时必填）。" },
          startY: { type: "number", description: "起点 y 坐标（未使用 path 时必填）。" },
          endX: { type: "number", description: "终点 x 坐标（未使用 path 时必填）。" },
          endY: { type: "number", description: "终点 y 坐标（未使用 path 时必填）。" },
          path: {
            type: "array",
            description: "可选多点拖拽轨迹 [{x, y}, ...]，至少包含 2 个点。",
            items: {
              type: "object",
              properties: {
                x: { type: "number" },
                y: { type: "number" },
              },
              required: ["x", "y"],
            },
          },
          button: {
            type: "string",
            enum: ["left", "right", "middle"],
            description: "拖拽使用的鼠标按键，默认 left。",
          },
          durationMs: {
            type: "number",
            description: "拖拽平滑移动总耗时毫秒数，默认 220。",
          },
          modifiers: {
            type: "array",
            items: { type: "string", enum: ["ctrl", "shift", "alt", "win"] },
            description: "拖拽期间按住的修饰键。",
          },
          screenshot: { type: "boolean", description: "是否在拖拽完成后附带最新截图。" },
          displayId: { type: "string", description: "可选目标显示器 ID。" },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "computer_scroll",
      description: "在指定屏幕坐标或当前光标位置滚动鼠标滚轮（支持上下左右滚动及修饰键缩放）。",
      parameters: {
        type: "object",
        properties: {
          x: { type: "number", description: "可选滚动位置 x 坐标（建议传入可滚动容器内的坐标）。" },
          y: { type: "number", description: "可选滚动位置 y 坐标。" },
          direction: {
            type: "string",
            enum: ["down", "up", "left", "right"],
            description: "滚动方向，默认 down（向下浏览内容）。",
          },
          clicks: {
            type: "number",
            description: "滚轮格数，默认 3。",
          },
          deltaY: {
            type: "number",
            description: "可选纵向滚动量（正数向下看更多内容，负数向上回滚）。",
          },
          deltaX: {
            type: "number",
            description: "可选横向滚动量（正数向右，负数向左）。",
          },
          modifiers: {
            type: "array",
            items: { type: "string", enum: ["ctrl", "shift", "alt", "win"] },
            description: "滚动时按住的修饰键（如 ['ctrl'] 缩放）。",
          },
          screenshot: { type: "boolean", description: "是否在滚动后附带最新截图。" },
          displayId: { type: "string", description: "可选目标显示器 ID。" },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "computer_type",
      description: "向当前聚焦的桌面窗口或输入框直接输入 Unicode 文本（完整支持中英文、符号与换行，不受系统输入法状态干扰）。输入前请确保目标输入框已点击聚焦。",
      parameters: {
        type: "object",
        properties: {
          text: { type: "string", description: "要输入的文本内容。" },
          submit: {
            type: "boolean",
            description: "输入完成后是否自动按下 Enter 键提交，默认 false。",
          },
          delayMs: {
            type: "number",
            description: "输入完成后等待界面响应的毫秒数，默认 90。",
          },
          screenshot: { type: "boolean", description: "是否在输入后附带最新截图。" },
        },
        required: ["text"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "computer_keypress",
      description: "发送单个系统按键或组合快捷键（如 'Enter'、'Escape'、'Tab'、'Backspace'、'Ctrl+C'、'Ctrl+V'、'Ctrl+A'、'Alt+Tab'、'Win+D'）。",
      parameters: {
        type: "object",
        properties: {
          key: {
            type: "string",
            description: "按键或组合键字符串，例如 'Enter'、'Ctrl+Shift+P'、'Alt+F4'。",
          },
          keys: {
            type: "array",
            items: { type: "string" },
            description: "可选按键数组形式，例如 ['ctrl', 's']。",
          },
          repeat: {
            type: "number",
            description: "重复按键次数，默认 1。",
          },
          holdMs: {
            type: "number",
            description: "按键按下保持毫秒数，默认 20。",
          },
          screenshot: { type: "boolean", description: "是否在按键后附带最新截图。" },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "computer_wait",
      description: "等待指定毫秒数以让桌面应用启动、动画过渡或界面加载稳定，默认自动返回最新屏幕截图。",
      parameters: {
        type: "object",
        properties: {
          ms: {
            type: "number",
            description: "等待毫秒数（50–15000），默认 1000。",
          },
          screenshot: {
            type: "boolean",
            description: "等待结束后是否返回最新屏幕截图，默认 true。",
          },
          displayId: { type: "string", description: "可选显示器 ID。" },
        },
      },
    },
  },
];

export function buildComputerUseToolsSystemPrompt(visionEnabled = true) {
  return [
    "电脑操控（computer-use）工具用于像人类一样通过视觉截图、真实鼠标和键盘操作当前桌面系统与原生应用，属于严格按需工具。",
    "路由原则：仅当用户明确要求操控电脑桌面/鼠标/软件界面、查看当前屏幕画面，或任务必须操作没有文件/CLI/侧栏浏览器接口的 GUI 程序时，才调用 computer_* 工具。普通问答、写作、绘图、代码编辑、命令行构建测试及侧栏网页操作不得调用 computer_*。",
    "用户可随时按实体键盘 Esc 取消当时正在进行的操控；AI 通过 computer_keypress 发送的 Escape 不会触发取消。工具返回 permissionRevoked 或 cancelledByUserEsc，或收到用户按 Esc 的立即纠偏消息时，立即停止本次操控，不得重试或继续原来的操控计划，告知用户已停止并等待新指示。取消不会改变「电脑操控」开关，后续新任务仍可正常调用工具。",
    "标准闭环（Observe -> Orient -> Act -> Verify）：",
    "1. 先调用 computer_screenshot 观察当前屏幕与前台窗口，绝不盲猜坐标。",
    "2. 所有鼠标坐标 (x, y) 必须直接使用 computer_screenshot 返回的截图坐标空间（0..width-1, 0..height-1），禁止自行乘除系统 DPI 缩放系数；遇到密集小按钮可先用 computer_screenshot 的 region 参数局部放大确认。",
    "3. 执行点击、拖拽、滚动、输入或快捷键时，可将 screenshot 设为 true 直接在同一轮拿到操作后的新画面；声称步骤完成前必须通过截图确认界面确实发生了预期变化。",
    "4. 输入文字前先点击目标输入框聚焦；清空重填可先发 computer_keypress('Ctrl+A') 再调用 computer_type。",
    "5. 安全边界：未经用户在对话中明确指示，严禁点击支付/转账确认、发送敏感消息、提交密码凭据、删除用户重要系统文件或执行关机重启。",
    ...(visionEnabled
      ? []
      : [
          "注意：当前所选模型未开启图像视觉输入，computer_screenshot 返回的图像无法被当前模型直接看见；如需完整视觉操控，请提示用户切换到支持视觉输入的模型。",
        ]),
  ].join("\n");
}

function parseComputerUseToolArguments(rawArguments: string): ComputerUseToolArguments {
  if (!rawArguments.trim()) return {};
  try {
    const parsed = JSON.parse(rawArguments);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("电脑操控工具参数必须是 JSON object");
    }
    return parsed as ComputerUseToolArguments;
  } catch (error) {
    if (error instanceof Error && error.message === "电脑操控工具参数必须是 JSON object") {
      throw error;
    }
    throw new Error("电脑操控工具参数不是有效 JSON");
  }
}

export async function executeComputerUseTool(
  toolName: string,
  rawArguments: string,
  signal?: AbortSignal,
  controlContext?: { sessionId: string; runId: string },
) {
  if (signal?.aborted) throw new Error("电脑操控操作已中止");
  const entry = COMPUTER_USE_TOOL_MAP[toolName];
  if (!entry) throw new Error(`未知电脑操控工具：${toolName}`);

  const api = getComputerUseApi();
  if (!api) {
    throw new Error("电脑操控工具仅支持 Electron 桌面端");
  }

  const args = parseComputerUseToolArguments(rawArguments);
  const result = await api.computerUseExecute({
    ...args,
    action: entry.action,
    ...(controlContext ? { controlContext } : {}),
  });
  if (signal?.aborted) throw new Error("电脑操控操作已中止");
  return result;
}
