---
name: computer-use
description: 像 Codex 一样通过屏幕截图感知、鼠标点击/移动/拖拽/滚动和键盘输入操控本机桌面应用与系统界面。当任务需要直接操作桌面软件、系统窗口、原生控件或验证真实屏幕画面时启用此技能。
---

# Computer Use（电脑操控）执行规范

当用户要求操作本机桌面软件、点击界面按钮、填写原生窗口表单、跨应用搬运数据，或任务无法仅靠工作区文件、命令行和右侧栏浏览器完成时，按本技能执行桌面 GUI 闭环操控。

## 1. 核心闭环（Observe → Orient → Act → Verify）

1. **先观察（Observe）**
   - 开始任何鼠标动作前，先调用 `computer_screenshot` 获取当前显示器截图、坐标空间 `width × height`、当前鼠标位置与前台活动窗口标题。
   - 多显示器环境下如需查看全部屏幕拓扑，可调用 `computer_screen_info` 获取各 `displayId`。
2. **精确定位（Orient）**
   - 所有传入 `computer_click`、`computer_move`、`computer_drag`、`computer_scroll` 的 `(x, y)` 必须直接使用 `computer_screenshot` 返回的**截图坐标空间**（`0..width-1`, `0..height-1`）。
   - **禁止**自行乘以或除以系统 DPI `scaleFactor`，宿主会自动换算到底层物理屏幕像素。
   - 若目标按钮、菜单图标或文字过小难以辨认，先调用 `computer_screenshot` 传入 `region: { x, y, width, height }` 对局部区域高清裁剪放大，确认中心点后再换算回全屏坐标点击。
3. **执行动作（Act）**
   - **点击**：`computer_click` 支持 `button: "left" | "right" | "middle"`、`clickCount: 1 | 2 | 3`（双击打开桌面图标/选中单词时设 `clickCount: 2` 或 `doubleClick: true`）以及修饰键 `modifiers`（如 `["ctrl"]` 多选、`["shift"]` 连选）。
   - **悬停**：需要展开悬停菜单或查看 Tooltip 时调用 `computer_move`。
   - **拖拽**：拖动窗口标题栏、滑块、分隔条或框选区域时调用 `computer_drag`（支持 `startX, startY, endX, endY` 或多折点 `path`）。
   - **滚动**：调用 `computer_scroll` 时优先传入目标滚动区域内的 `(x, y)`，避免滚动到错误的侧边栏或后台窗口。
   - **文本输入**：先点击目标输入框确保焦点落入其中，再调用 `computer_type`（原生 Unicode 注入，支持中英文和符号，不受系统输入法状态影响；需要回车提交可设 `submit: true`）。若需覆盖已有内容，先调用 `computer_keypress({ key: "Ctrl+A" })` 再调用 `computer_type` 或 `Backspace`。
   - **快捷键与导航**：窗口切换、复制粘贴、保存、关闭弹窗等优先使用高确定性的 `computer_keypress`（如 `Enter`、`Escape`、`Tab`、`Ctrl+S`、`Ctrl+C`、`Ctrl+V`、`Alt+Tab`、`Win+D`）。
4. **视觉验证（Verify）**
   - 在 `computer_click`、`computer_drag`、`computer_scroll`、`computer_type`、`computer_keypress` 中设置 `screenshot: true`，可在动作完成后直接返回最新截图，减少额外回合。
   - 若界面存在启动耗时、动画过渡或网络加载，调用 `computer_wait({ ms: 1000, screenshot: true })`。
   - **未在最新截图中确认预期界面变化前，绝不声称点击或输入已经生效**；若未命中目标，根据最新截图中的光标标记与窗口状态修正坐标后重试。

## 2. 常见桌面操作技巧

- **打开桌面应用/文件夹**：桌面图标通常需要双击（`clickCount: 2`），任务栏图标和网页/应用按钮通常单击（`clickCount: 1`）。
- **窗口被遮挡或失焦**：观察截图与 `activeWindow`；若目标窗口在后台，点击其可见区域、任务栏图标或使用 `Alt+Tab` 将其切到前台后再发键盘事件。
- **下拉框与右键菜单**：右键或打开下拉菜单时设 `screenshot: true`，在返回的新截图中读取弹出菜单项的真实坐标再执行下一步点击。

## 3. 安全与接管边界

- 用户按下**实体键盘 Esc** 即撤销授予 AI 的本次电脑操控权，并中止当前操作。AI 用 `computer_keypress` 发送的 `Escape` 只作为普通按键，不会撤销权限。
- 工具返回 `permissionRevoked: true` 或 `cancelledByUserEsc: true`，或收到用户按 Esc 的立即纠偏消息时，立即停止本次操控，不得重试已取消的动作或继续原来的操控计划；简短告知用户已停止并等待新指示。Esc 不会改变「电脑操控」开关，后续新任务仍可正常调用工具。
- 未经用户在当前对话中明确授权，**严禁**执行以下不可逆或高敏操作：
  - 点击支付、购买、转账或订单最终确认按钮；
  - 读取、填写或提交密码、API Key、银行卡、验证码等敏感凭据；
  - 删除非任务指定的重要系统文件、清空回收站、格式化磁盘或修改系统安全策略；
  - 在社交/邮件/IM 软件中向外发送未经用户确认的消息；
  - 执行关机、重启或注销系统。
- 遇到系统 UAC 提权弹窗、人机验证（CAPTCHA）、登录扫码或目标极其模糊的危险弹窗时，立即停止自动化点击并向用户说明情况，等待用户处理后继续。
