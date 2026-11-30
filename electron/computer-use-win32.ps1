$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

Add-Type -ReferencedAssemblies @('System.Drawing', 'System.Windows.Forms') -TypeDefinition @'
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

public sealed class BlackCursorOverlayForm : Form {
    public BlackCursorOverlayForm() {
        this.FormBorderStyle = FormBorderStyle.None;
        this.ShowInTaskbar = false;
        this.StartPosition = FormStartPosition.Manual;
        this.TopMost = true;
        this.Bounds = new Rectangle(-32000, -32000, 64, 64);
    }

    protected override bool ShowWithoutActivation {
        get { return true; }
    }

    protected override CreateParams CreateParams {
        get {
            CreateParams cp = base.CreateParams;
            // WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE
            cp.ExStyle |= 0x00080000 | 0x00000020 | 0x00000008 | 0x00000080 | 0x08000000;
            return cp;
        }
    }
}

public static class RengeComputerUse {
    [StructLayout(LayoutKind.Sequential)]
    public struct POINT {
        public int X;
        public int Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct SIZE {
        public int cx;
        public int cy;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    private struct BLENDFUNCTION {
        public byte BlendOp;
        public byte BlendFlags;
        public byte SourceConstantAlpha;
        public byte AlphaFormat;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct INPUT {
        public uint type;
        public InputUnion U;
    }

    [StructLayout(LayoutKind.Explicit)]
    public struct InputUnion {
        [FieldOffset(0)] public MOUSEINPUT mi;
        [FieldOffset(0)] public KEYBDINPUT ki;
        [FieldOffset(0)] public HARDWAREINPUT hi;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct MOUSEINPUT {
        public int dx;
        public int dy;
        public uint mouseData;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct KEYBDINPUT {
        public ushort wVk;
        public ushort wScan;
        public uint dwFlags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct HARDWAREINPUT {
        public uint uMsg;
        public ushort wParamL;
        public ushort wParamH;
    }

    [DllImport("user32.dll")]
    private static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

    [DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    [DllImport("user32.dll")]
    public static extern bool GetCursorPos(out POINT lpPoint);

    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int X, int Y);

    [DllImport("user32.dll")]
    public static extern int GetSystemMetrics(int nIndex);

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromPoint(POINT pt, uint dwFlags);

    [DllImport("shcore.dll")]
    private static extern int GetDpiForMonitor(IntPtr hmonitor, int dpiType, out uint dpiX, out uint dpiY);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool UpdateLayeredWindow(
        IntPtr hwnd,
        IntPtr hdcDst,
        ref POINT pptDst,
        ref SIZE psize,
        IntPtr hdcSrc,
        ref POINT pptSrc,
        int crKey,
        ref BLENDFUNCTION pblend,
        int dwFlags
    );

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetWindowPos(
        IntPtr hWnd,
        IntPtr hWndInsertAfter,
        int X,
        int Y,
        int cx,
        int cy,
        uint uFlags
    );

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    private static extern bool SetWindowDisplayAffinity(IntPtr hWnd, uint dwAffinity);

    [DllImport("user32.dll")]
    private static extern IntPtr GetDC(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

    [DllImport("gdi32.dll")]
    private static extern IntPtr CreateCompatibleDC(IntPtr hDC);

    [DllImport("gdi32.dll")]
    private static extern bool DeleteDC(IntPtr hdc);

    [DllImport("gdi32.dll")]
    private static extern IntPtr SelectObject(IntPtr hdc, IntPtr hgdiobj);

    [DllImport("gdi32.dll")]
    private static extern bool DeleteObject(IntPtr hObject);

    [DllImport("winmm.dll")]
    private static extern uint timeBeginPeriod(uint uPeriod);

    [DllImport("winmm.dll")]
    private static extern uint timeEndPeriod(uint uPeriod);

    private delegate IntPtr LowLevelKeyboardProc(int nCode, IntPtr wParam, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential)]
    private struct KBDLLHOOKSTRUCT {
        public uint vkCode;
        public uint scanCode;
        public uint flags;
        public uint time;
        public IntPtr dwExtraInfo;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SetWindowsHookEx(int idHook, LowLevelKeyboardProc lpfn, IntPtr hMod, uint dwThreadId);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool UnhookWindowsHookEx(IntPtr hhk);

    [DllImport("user32.dll")]
    private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

    [DllImport("kernel32.dll", CharSet = CharSet.Auto)]
    private static extern IntPtr GetModuleHandle(string lpModuleName);

    private const int WH_KEYBOARD_LL = 13;
    private const int WM_KEYDOWN = 0x0100;
    private const int WM_SYSKEYDOWN = 0x0104;
    private const uint VK_ESCAPE = 0x1B;
    private const uint LLKHF_LOWER_IL_INJECTED = 0x00000002;
    private const uint LLKHF_INJECTED = 0x00000010;
    public static readonly IntPtr AI_INPUT_EXTRA_INFO = new IntPtr(0x52454E47);

    private const uint INPUT_MOUSE = 0;
    private const uint INPUT_KEYBOARD = 1;

    private const uint MOUSEEVENTF_MOVE = 0x0001;
    private const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    private const uint MOUSEEVENTF_LEFTUP = 0x0004;
    private const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    private const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    private const uint MOUSEEVENTF_MIDDLEDOWN = 0x0020;
    private const uint MOUSEEVENTF_MIDDLEUP = 0x0040;
    private const uint MOUSEEVENTF_WHEEL = 0x0800;
    private const uint MOUSEEVENTF_HWHEEL = 0x01000;
    private const uint MOUSEEVENTF_VIRTUALDESK = 0x4000;
    private const uint MOUSEEVENTF_ABSOLUTE = 0x8000;

    private const uint KEYEVENTF_EXTENDEDKEY = 0x0001;
    private const uint KEYEVENTF_KEYUP = 0x0002;
    private const uint KEYEVENTF_UNICODE = 0x0004;

    private const int SM_XVIRTUALSCREEN = 76;
    private const int SM_YVIRTUALSCREEN = 77;
    private const int SM_CXVIRTUALSCREEN = 78;
    private const int SM_CYVIRTUALSCREEN = 79;

    private static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
    private const uint SWP_NOSIZE = 0x0001;
    private const uint SWP_NOACTIVATE = 0x0010;
    private const uint SWP_SHOWWINDOW = 0x0040;
    private const int SW_HIDE = 0;
    private const int SW_SHOWNOACTIVATE = 4;
    private const int ULW_ALPHA = 0x00000002;
    private const byte AC_SRC_OVER = 0x00;
    private const byte AC_SRC_ALPHA = 0x01;
    private const uint WDA_EXCLUDEFROMCAPTURE = 0x00000011;

    private const int OVERLAY_SIZE = 72;
    private const int HOTSPOT_X = 18;
    private const int HOTSPOT_Y = 18;

    private static BlackCursorOverlayForm overlayForm;
    private static Bitmap normalCursorBitmap;
    private static Bitmap pressedCursorBitmap;
    private static bool overlayVisible;
    private static bool overlayPressed;
    private static bool overlayUnavailable;
    private static int currentCursorX;
    private static int currentCursorY;
    private static readonly ConcurrentQueue<string> stdinQueue = new ConcurrentQueue<string>();
    private static readonly ConcurrentQueue<string> eventQueue = new ConcurrentQueue<string>();
    private static volatile bool stdinClosed = false;
    private static volatile bool controlSessionArmed = false;
    private static volatile bool activeControlOperation = false;
    private static volatile bool escapeCancelledLatched = false;
    private static readonly Dictionary<ushort, bool> pressedKeys = new Dictionary<ushort, bool>();
    private static readonly HashSet<string> pressedButtons = new HashSet<string>();
    private static LowLevelKeyboardProc keyboardHookDelegate;
    private static IntPtr keyboardHookHandle = IntPtr.Zero;

    public static bool EvaluateEscapeKeyEvent(uint vkCode, uint flags, IntPtr extraInfo) {
        if (vkCode != VK_ESCAPE) return false;
        // Ignore synthetic/injected key events (Windows kernel sets LLKHF_INJECTED on all SendInput/keybd_event calls)
        if ((flags & (LLKHF_INJECTED | LLKHF_LOWER_IL_INJECTED)) != 0) return false;
        if (extraInfo == AI_INPUT_EXTRA_INFO) return false;
        if (!controlSessionArmed && !overlayVisible && !activeControlOperation) return false;

        if (!escapeCancelledLatched) {
            escapeCancelledLatched = true;
            controlSessionArmed = false;
            if (overlayForm != null && overlayVisible) {
                ShowWindow(overlayForm.Handle, SW_HIDE);
                overlayVisible = false;
                overlayPressed = false;
            }
            eventQueue.Enqueue("{\"type\":\"esc_cancelled\",\"reason\":\"physical_escape\"}");
        }
        return true;
    }

    private static IntPtr KeyboardHookCallback(int nCode, IntPtr wParam, IntPtr lParam) {
        if (nCode >= 0 && (controlSessionArmed || overlayVisible || activeControlOperation)) {
            int msg = wParam.ToInt32();
            if (msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN) {
                try {
                    KBDLLHOOKSTRUCT kbd = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));
                    EvaluateEscapeKeyEvent(kbd.vkCode, kbd.flags, kbd.dwExtraInfo);
                } catch {}
            }
        }
        return CallNextHookEx(keyboardHookHandle, nCode, wParam, lParam);
    }

    public static void InstallKeyboardHook() {
        if (keyboardHookHandle != IntPtr.Zero) return;
        try {
            keyboardHookDelegate = new LowLevelKeyboardProc(KeyboardHookCallback);
            keyboardHookHandle = SetWindowsHookEx(
                WH_KEYBOARD_LL,
                keyboardHookDelegate,
                GetModuleHandle(null),
                0
            );
        } catch {
            keyboardHookHandle = IntPtr.Zero;
        }
    }

    public static bool IsKeyboardHookInstalled() {
        return keyboardHookHandle != IntPtr.Zero;
    }

    public static void UninstallKeyboardHook() {
        if (keyboardHookHandle != IntPtr.Zero) {
            try { UnhookWindowsHookEx(keyboardHookHandle); } catch {}
            keyboardHookHandle = IntPtr.Zero;
        }
    }

    public static void ArmControlSession() {
        ThrowIfEscapeCancelled();
        if (!IsKeyboardHookInstalled()) {
            throw new InvalidOperationException("Cannot monitor physical Escape: keyboard hook unavailable");
        }
        controlSessionArmed = true;
    }

    public static bool IsControlSessionArmed() {
        return controlSessionArmed;
    }

    public static void BeginControlOperation() {
        ArmControlSession();
        activeControlOperation = true;
    }

    public static void EndControlOperation() {
        try {
            foreach (ushort vk in new List<ushort>(pressedKeys.Keys)) {
                VirtualKey(vk, pressedKeys[vk], false);
            }
            foreach (string button in new List<string>(pressedButtons)) {
                MouseButton(button, false);
            }
        } finally {
            activeControlOperation = false;
        }
    }

    public static void ResetEscapeCancellation() {
        escapeCancelledLatched = false;
    }

    public static bool IsEscapeCancelled() {
        return escapeCancelledLatched;
    }

    public static void ThrowIfEscapeCancelled() {
        Application.DoEvents();
        if (escapeCancelledLatched) {
            throw new OperationCanceledException("USER_PHYSICAL_ESC_CANCELLED");
        }
    }

    public static void CancellableSleep(int milliseconds) {
        Stopwatch stopwatch = Stopwatch.StartNew();
        while (stopwatch.ElapsedMilliseconds < milliseconds) {
            ThrowIfEscapeCancelled();
            Thread.Sleep((int)Math.Max(0, Math.Min(12, milliseconds - stopwatch.ElapsedMilliseconds)));
        }
        ThrowIfEscapeCancelled();
    }

    public static bool TryDequeueEvent(out string eventJson) {
        return eventQueue.TryDequeue(out eventJson);
    }

    public static void StartStdinReader() {
        Thread readerThread = new Thread(() => {
            try {
                using (StreamReader reader = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false))) {
                    string line;
                    while ((line = reader.ReadLine()) != null) {
                        stdinQueue.Enqueue(line);
                    }
                }
            } catch {
            } finally {
                stdinClosed = true;
            }
        });
        readerThread.IsBackground = true;
        readerThread.Start();
    }

    public static bool TryDequeueLine(out string line) {
        return stdinQueue.TryDequeue(out line);
    }

    public static bool IsStdinClosed() {
        return stdinClosed && stdinQueue.IsEmpty;
    }

    public static void InitDpi() {
        try {
            if (!SetProcessDpiAwarenessContext((IntPtr)(-4))) {
                SetProcessDPIAware();
            }
        } catch {
            try { SetProcessDPIAware(); } catch {}
        }
        POINT pt;
        if (GetCursorPos(out pt)) {
            currentCursorX = pt.X;
            currentCursorY = pt.Y;
        }
    }

    private static Bitmap BuildBlackCursorBitmap(bool pressed) {
        Bitmap bmp = new Bitmap(OVERLAY_SIZE, OVERLAY_SIZE, PixelFormat.Format32bppPArgb);
        using (Graphics g = Graphics.FromImage(bmp)) {
            g.Clear(Color.Transparent);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.CompositingQuality = CompositingQuality.HighQuality;

            float tx = HOTSPOT_X;
            float ty = HOTSPOT_Y;

            if (pressed) {
                using (SolidBrush pulseFill = new SolidBrush(Color.FromArgb(48, 15, 23, 42)))
                using (Pen pulseOuter = new Pen(Color.FromArgb(210, 255, 255, 255), 2.5f))
                using (Pen pulseInner = new Pen(Color.FromArgb(225, 17, 20, 28), 1.8f)) {
                    g.FillEllipse(pulseFill, tx - 13f, ty - 13f, 26f, 26f);
                    g.DrawEllipse(pulseOuter, tx - 13f, ty - 13f, 26f, 26f);
                    g.DrawEllipse(pulseInner, tx - 13f, ty - 13f, 26f, 26f);
                }
            } else {
                using (SolidBrush tipDot = new SolidBrush(Color.FromArgb(210, 17, 20, 28)))
                using (Pen tipHalo = new Pen(Color.FromArgb(210, 255, 255, 255), 1.5f)) {
                    g.FillEllipse(tipDot, tx - 2.5f, ty - 2.5f, 5f, 5f);
                    g.DrawEllipse(tipHalo, tx - 2.5f, ty - 2.5f, 5f, 5f);
                }
            }

            // Attach the sleek black arrow right at the cursor tip (+2, +2) so both the target point
            // and the black AI pointer remain unmistakable even alongside the OS cursor.
            float ox = tx + 2f;
            float oy = ty + 2f;
            float scale = pressed ? 0.92f : 1.0f;

            PointF[] arrow = new PointF[] {
                new PointF(ox, oy),
                new PointF(ox, oy + 26f * scale),
                new PointF(ox + 6.8f * scale, oy + 19.6f * scale),
                new PointF(ox + 11.6f * scale, oy + 30.2f * scale),
                new PointF(ox + 15.6f * scale, oy + 28.3f * scale),
                new PointF(ox + 10.8f * scale, oy + 17.8f * scale),
                new PointF(ox + 19.5f * scale, oy + 17.8f * scale),
            };

            PointF[] shadow = new PointF[arrow.Length];
            for (int i = 0; i < arrow.Length; i++) {
                shadow[i] = new PointF(arrow[i].X + 1.6f, arrow[i].Y + 2.2f);
            }

            using (GraphicsPath shadowPath = new GraphicsPath())
            using (GraphicsPath arrowPath = new GraphicsPath()) {
                shadowPath.AddPolygon(shadow);
                arrowPath.AddPolygon(arrow);

                using (SolidBrush shadowBrush = new SolidBrush(Color.FromArgb(95, 0, 0, 0))) {
                    g.FillPath(shadowBrush, shadowPath);
                }
                using (Pen outerDarkHalo = new Pen(Color.FromArgb(145, 0, 0, 0), 4.4f)) {
                    outerDarkHalo.LineJoin = LineJoin.Round;
                    g.DrawPath(outerDarkHalo, arrowPath);
                }
                using (Pen whiteBorder = new Pen(Color.FromArgb(250, 255, 255, 255), 2.8f)) {
                    whiteBorder.LineJoin = LineJoin.Round;
                    g.DrawPath(whiteBorder, arrowPath);
                }
                using (SolidBrush blackFill = new SolidBrush(Color.FromArgb(252, 16, 18, 23))) {
                    g.FillPath(blackFill, arrowPath);
                }
            }
        }
        return bmp;
    }

    private static void EnsureOverlayCreated() {
        if (overlayUnavailable || overlayForm != null) return;
        try {
            normalCursorBitmap = BuildBlackCursorBitmap(false);
            pressedCursorBitmap = BuildBlackCursorBitmap(true);
            overlayForm = new BlackCursorOverlayForm();
            IntPtr handle = overlayForm.Handle;
            try {
                SetWindowDisplayAffinity(handle, WDA_EXCLUDEFROMCAPTURE);
            } catch {}
            ApplyOverlayBitmap(normalCursorBitmap, currentCursorX, currentCursorY);
        } catch {
            overlayUnavailable = true;
            overlayForm = null;
        }
    }

    private static void ApplyOverlayBitmap(Bitmap bitmap, int x, int y) {
        if (overlayForm == null || bitmap == null) return;
        IntPtr screenDc = GetDC(IntPtr.Zero);
        if (screenDc == IntPtr.Zero) return;
        IntPtr memDc = CreateCompatibleDC(screenDc);
        IntPtr hBitmap = IntPtr.Zero;
        IntPtr oldBitmap = IntPtr.Zero;
        try {
            hBitmap = bitmap.GetHbitmap(Color.FromArgb(0));
            oldBitmap = SelectObject(memDc, hBitmap);
            POINT topPos = new POINT { X = x - HOTSPOT_X, Y = y - HOTSPOT_Y };
            SIZE size = new SIZE { cx = OVERLAY_SIZE, cy = OVERLAY_SIZE };
            POINT ptSrc = new POINT { X = 0, Y = 0 };
            BLENDFUNCTION blend = new BLENDFUNCTION {
                BlendOp = AC_SRC_OVER,
                BlendFlags = 0,
                SourceConstantAlpha = 255,
                AlphaFormat = AC_SRC_ALPHA
            };
            UpdateLayeredWindow(
                overlayForm.Handle,
                screenDc,
                ref topPos,
                ref size,
                memDc,
                ref ptSrc,
                0,
                ref blend,
                ULW_ALPHA
            );
        } finally {
            if (oldBitmap != IntPtr.Zero) SelectObject(memDc, oldBitmap);
            if (hBitmap != IntPtr.Zero) DeleteObject(hBitmap);
            if (memDc != IntPtr.Zero) DeleteDC(memDc);
            ReleaseDC(IntPtr.Zero, screenDc);
        }
    }

    public static void ShowCursorOverlay(int x, int y, bool pressed) {
        if (escapeCancelledLatched) return;
        controlSessionArmed = true;
        currentCursorX = x;
        currentCursorY = y;
        EnsureOverlayCreated();
        if (overlayForm == null) return;
        if (!overlayVisible) {
            ShowWindow(overlayForm.Handle, SW_SHOWNOACTIVATE);
            overlayVisible = true;
            ApplyOverlayBitmap(pressed ? pressedCursorBitmap : normalCursorBitmap, x, y);
            overlayPressed = pressed;
        } else if (overlayPressed != pressed) {
            overlayPressed = pressed;
            ApplyOverlayBitmap(pressed ? pressedCursorBitmap : normalCursorBitmap, x, y);
        } else {
            SetWindowPos(
                overlayForm.Handle,
                HWND_TOPMOST,
                x - HOTSPOT_X,
                y - HOTSPOT_Y,
                0,
                0,
                SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW
            );
        }
        Application.DoEvents();
    }

    public static void RefreshOverlayFromSystemCursor() {
        if (!overlayVisible || overlayForm == null) return;
        POINT pt;
        if (GetCursorPos(out pt)) {
            currentCursorX = pt.X;
            currentCursorY = pt.Y;
            SetWindowPos(
                overlayForm.Handle,
                HWND_TOPMOST,
                pt.X - HOTSPOT_X,
                pt.Y - HOTSPOT_Y,
                0,
                0,
                SWP_NOSIZE | SWP_NOACTIVATE
            );
        }
        Application.DoEvents();
    }

    public static void HideCursorOverlay() {
        if (overlayForm != null && overlayVisible) {
            ShowWindow(overlayForm.Handle, SW_HIDE);
            overlayVisible = false;
            overlayPressed = false;
            Application.DoEvents();
        }
    }

    public static bool IsOverlayVisible() {
        return overlayVisible;
    }

    public static POINT GetEffectiveCursorPos() {
        POINT pt;
        if (GetCursorPos(out pt)) {
            currentCursorX = pt.X;
            currentCursorY = pt.Y;
            return pt;
        }
        return new POINT { X = currentCursorX, Y = currentCursorY };
    }

    public static double GetMonitorScale(int centerX, int centerY) {
        try {
            POINT pt = new POINT { X = centerX, Y = centerY };
            IntPtr monitor = MonitorFromPoint(pt, 2);
            if (monitor != IntPtr.Zero) {
                uint dpiX, dpiY;
                if (GetDpiForMonitor(monitor, 0, out dpiX, out dpiY) == 0 && dpiX > 0) {
                    return Math.Round((double)dpiX / 96.0, 2);
                }
            }
        } catch {}
        return 1.0;
    }

    public static string GetForegroundTitle(out RECT rect, out bool hasRect) {
        rect = new RECT();
        hasRect = false;
        IntPtr hwnd = GetForegroundWindow();
        if (hwnd == IntPtr.Zero) return "";
        hasRect = GetWindowRect(hwnd, out rect);
        StringBuilder sb = new StringBuilder(512);
        int len = GetWindowText(hwnd, sb, sb.Capacity);
        return len > 0 ? sb.ToString() : "";
    }

    private static bool TryDispatchInputs(INPUT[] inputs) {
        if (inputs == null || inputs.Length == 0) return true;
        uint sent = SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT)));
        return sent > 0;
    }

    private static void DispatchInputs(INPUT[] inputs) {
        if (inputs == null || inputs.Length == 0) return;
        uint sent = SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT)));
        if (sent == 0) {
            int err = Marshal.GetLastWin32Error();
            throw new InvalidOperationException("Win32 SendInput failed with error " + err);
        }
    }

    public static void MoveCursorInstant(int x, int y, bool pressed) {
        ThrowIfEscapeCancelled();
        currentCursorX = x;
        currentCursorY = y;
        int vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
        int vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
        int vw = Math.Max(1, GetSystemMetrics(SM_CXVIRTUALSCREEN));
        int vh = Math.Max(1, GetSystemMetrics(SM_CYVIRTUALSCREEN));
        int absX = (int)(((long)(x - vx) * 65536L) / vw + (65536L / (2L * vw)));
        int absY = (int)(((long)(y - vy) * 65536L) / vh + (65536L / (2L * vh)));
        SetCursorPos(x, y);
        INPUT move = new INPUT { type = INPUT_MOUSE };
        move.U.mi.dx = absX;
        move.U.mi.dy = absY;
        move.U.mi.dwFlags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK;
        move.U.mi.dwExtraInfo = AI_INPUT_EXTRA_INFO;
        TryDispatchInputs(new INPUT[] { move });
        ShowCursorOverlay(x, y, pressed);
    }

    public static void PlayTrajectory(int[] xs, int[] ys, int durationMs, bool pressed) {
        if (xs == null || ys == null || xs.Length == 0 || xs.Length != ys.Length) return;
        if (xs.Length == 1 || durationMs <= 10) {
            MoveCursorInstant(xs[xs.Length - 1], ys[ys.Length - 1], pressed);
            return;
        }

        ShowCursorOverlay(xs[0], ys[0], pressed);
        timeBeginPeriod(1);
        try {
            Stopwatch sw = Stopwatch.StartNew();
            int lastIdx = -1;
            int total = xs.Length;
            while (true) {
                ThrowIfEscapeCancelled();
                double elapsed = sw.Elapsed.TotalMilliseconds;
                if (elapsed >= durationMs) break;
                double ratio = elapsed / (double)durationMs;
                int idx = Math.Min(total - 1, Math.Max(0, (int)Math.Round(ratio * (total - 1))));
                if (idx != lastIdx) {
                    lastIdx = idx;
                    MoveCursorInstant(xs[idx], ys[idx], pressed);
                } else {
                    Application.DoEvents();
                }
                Thread.Sleep(4);
            }
            ThrowIfEscapeCancelled();
            MoveCursorInstant(xs[total - 1], ys[total - 1], pressed);
        } finally {
            timeEndPeriod(1);
        }
    }

    public static void MouseButton(string button, bool down) {
        if (down) ThrowIfEscapeCancelled();
        uint flag;
        string normalized = (button ?? "left").ToLowerInvariant();
        if (normalized == "right") flag = down ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_RIGHTUP;
        else if (normalized == "middle") flag = down ? MOUSEEVENTF_MIDDLEDOWN : MOUSEEVENTF_MIDDLEUP;
        else flag = down ? MOUSEEVENTF_LEFTDOWN : MOUSEEVENTF_LEFTUP;

        if (!escapeCancelledLatched) {
            ShowCursorOverlay(currentCursorX, currentCursorY, down);
        }
        INPUT input = new INPUT { type = INPUT_MOUSE };
        input.U.mi.dwFlags = flag;
        input.U.mi.dwExtraInfo = AI_INPUT_EXTRA_INFO;
        DispatchInputs(new INPUT[] { input });
        if (down) pressedButtons.Add(normalized);
        else pressedButtons.Remove(normalized);
    }

    public static void MouseWheel(int verticalDelta, int horizontalDelta) {
        ThrowIfEscapeCancelled();
        ShowCursorOverlay(currentCursorX, currentCursorY, false);
        List<INPUT> list = new List<INPUT>();
        if (verticalDelta != 0) {
            INPUT v = new INPUT { type = INPUT_MOUSE };
            v.U.mi.dwFlags = MOUSEEVENTF_WHEEL;
            v.U.mi.mouseData = unchecked((uint)verticalDelta);
            v.U.mi.dwExtraInfo = AI_INPUT_EXTRA_INFO;
            list.Add(v);
        }
        if (horizontalDelta != 0) {
            INPUT h = new INPUT { type = INPUT_MOUSE };
            h.U.mi.dwFlags = MOUSEEVENTF_HWHEEL;
            h.U.mi.mouseData = unchecked((uint)horizontalDelta);
            h.U.mi.dwExtraInfo = AI_INPUT_EXTRA_INFO;
            list.Add(h);
        }
        if (list.Count > 0) DispatchInputs(list.ToArray());
    }

    public static void VirtualKey(ushort vk, bool extended, bool down) {
        if (down) ThrowIfEscapeCancelled();
        INPUT input = new INPUT { type = INPUT_KEYBOARD };
        input.U.ki.wVk = vk;
        input.U.ki.dwFlags = (extended ? KEYEVENTF_EXTENDEDKEY : 0u) | (down ? 0u : KEYEVENTF_KEYUP);
        input.U.ki.dwExtraInfo = AI_INPUT_EXTRA_INFO;
        DispatchInputs(new INPUT[] { input });
        if (down) pressedKeys[vk] = extended;
        else pressedKeys.Remove(vk);
        Application.DoEvents();
    }

    public static void TypeUnicodeText(string text, int charDelayMs) {
        if (string.IsNullOrEmpty(text)) return;
        ThrowIfEscapeCancelled();
        POINT pt = GetEffectiveCursorPos();
        ShowCursorOverlay(pt.X, pt.Y, false);
        for (int i = 0; i < text.Length; i++) {
            ThrowIfEscapeCancelled();
            char ch = text[i];
            if (ch == '\r') continue;
            if (ch == '\n') {
                VirtualKey(0x0D, false, true);
                VirtualKey(0x0D, false, false);
            } else if (ch == '\t') {
                VirtualKey(0x09, false, true);
                VirtualKey(0x09, false, false);
            } else {
                INPUT down = new INPUT { type = INPUT_KEYBOARD };
                down.U.ki.wScan = (ushort)ch;
                down.U.ki.dwFlags = KEYEVENTF_UNICODE;
                down.U.ki.dwExtraInfo = AI_INPUT_EXTRA_INFO;
                INPUT up = new INPUT { type = INPUT_KEYBOARD };
                up.U.ki.wScan = (ushort)ch;
                up.U.ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;
                up.U.ki.dwExtraInfo = AI_INPUT_EXTRA_INFO;
                DispatchInputs(new INPUT[] { down, up });
            }
            Application.DoEvents();
            if (charDelayMs > 0 && i + 1 < text.Length) CancellableSleep(charDelayMs);
        }
    }

    private static ImageCodecInfo FindEncoder(ImageFormat format) {
        foreach (ImageCodecInfo codec in ImageCodecInfo.GetImageDecoders()) {
            if (codec.FormatID == format.Guid) return codec;
        }
        return null;
    }

    public static string CaptureRegionBase64(
        int srcX, int srcY, int srcW, int srcH,
        int outW, int outH,
        bool drawCursor,
        string format,
        long jpegQuality
    ) {
        POINT cur = GetEffectiveCursorPos();
        ShowCursorOverlay(cur.X, cur.Y, false);

        using (Bitmap source = new Bitmap(srcW, srcH, PixelFormat.Format24bppRgb)) {
            using (Graphics g = Graphics.FromImage(source)) {
                g.CopyFromScreen(srcX, srcY, 0, 0, new Size(srcW, srcH), CopyPixelOperation.SourceCopy);
                if (drawCursor) {
                    int cx = cur.X - srcX;
                    int cy = cur.Y - srcY;
                    if (cx >= 0 && cy >= 0 && cx < srcW && cy < srcH) {
                        g.SmoothingMode = SmoothingMode.AntiAlias;
                        int radius = Math.Max(6, Math.Min(14, Math.Min(srcW, srcH) / 90));
                        using (Pen whitePen = new Pen(Color.FromArgb(235, Color.White), 3.2f))
                        using (Pen darkPen = new Pen(Color.FromArgb(245, 16, 18, 23), 2.0f)) {
                            g.DrawEllipse(whitePen, cx - radius, cy - radius, radius * 2, radius * 2);
                            g.DrawEllipse(darkPen, cx - radius, cy - radius, radius * 2, radius * 2);
                            g.DrawLine(whitePen, cx - radius - 4, cy, cx - 3, cy);
                            g.DrawLine(whitePen, cx + 3, cy, cx + radius + 4, cy);
                            g.DrawLine(whitePen, cx, cy - radius - 4, cx, cy - 3);
                            g.DrawLine(whitePen, cx, cy + 3, cx, cy + radius + 4);
                            g.DrawLine(darkPen, cx - radius - 4, cy, cx - 3, cy);
                            g.DrawLine(darkPen, cx + 3, cy, cx + radius + 4, cy);
                            g.DrawLine(darkPen, cx, cy - radius - 4, cx, cy - 3);
                            g.DrawLine(darkPen, cx, cy + 3, cx, cy + radius + 4);
                        }
                    }
                }
            }

            Bitmap target = source;
            bool ownsTarget = false;
            if (outW != srcW || outH != srcH) {
                target = new Bitmap(outW, outH, PixelFormat.Format24bppRgb);
                ownsTarget = true;
                using (Graphics tg = Graphics.FromImage(target)) {
                    tg.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    tg.SmoothingMode = SmoothingMode.HighQuality;
                    tg.PixelOffsetMode = PixelOffsetMode.HighQuality;
                    tg.CompositingQuality = CompositingQuality.HighQuality;
                    tg.DrawImage(source, new Rectangle(0, 0, outW, outH), new Rectangle(0, 0, srcW, srcH), GraphicsUnit.Pixel);
                }
            }

            try {
                using (MemoryStream ms = new MemoryStream()) {
                    if (string.Equals(format, "png", StringComparison.OrdinalIgnoreCase)) {
                        target.Save(ms, ImageFormat.Png);
                    } else {
                        ImageCodecInfo encoder = FindEncoder(ImageFormat.Jpeg);
                        if (encoder != null) {
                            using (EncoderParameters ep = new EncoderParameters(1)) {
                                ep.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, jpegQuality);
                                target.Save(ms, encoder, ep);
                            }
                        } else {
                            target.Save(ms, ImageFormat.Jpeg);
                        }
                    }
                    return Convert.ToBase64String(ms.ToArray());
                }
            } finally {
                if (ownsTarget) target.Dispose();
            }
        }
    }
}
'@

[RengeComputerUse]::InitDpi()
[RengeComputerUse]::InstallKeyboardHook()
[RengeComputerUse]::StartStdinReader()

function Flush-QueuedEvents {
    $evJson = $null
    while ([RengeComputerUse]::TryDequeueEvent([ref]$evJson)) {
        if ($evJson) {
            $encodedEv = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($evJson))
            [Console]::Out.WriteLine("RENGE_CU_EVENT:$encodedEv")
            [Console]::Out.Flush()
        }
    }
}

function Get-StateSnapshot {
    $pt = [RengeComputerUse]::GetEffectiveCursorPos()
    $screens = [System.Windows.Forms.Screen]::AllScreens
    $displays = @()
    for ($i = 0; $i -lt $screens.Length; $i++) {
        $s = $screens[$i]
        $b = $s.Bounds
        $w = $s.WorkingArea
        $scale = [RengeComputerUse]::GetMonitorScale($b.X + [int]($b.Width / 2), $b.Y + [int]($b.Height / 2))
        $displays += @{
            id = [string]$i
            name = [string]$s.DeviceName
            primary = [bool]$s.Primary
            scaleFactor = [double]$scale
            bounds = @{ x = [int]$b.X; y = [int]$b.Y; width = [int]$b.Width; height = [int]$b.Height }
            workArea = @{ x = [int]$w.X; y = [int]$w.Y; width = [int]$w.Width; height = [int]$w.Height }
        }
    }
    $winRect = New-Object RengeComputerUse+RECT
    $hasRect = $false
    $title = [RengeComputerUse]::GetForegroundTitle([ref]$winRect, [ref]$hasRect)
    $activeWindow = $null
    if ($title -or $hasRect) {
        $activeWindow = @{
            title = [string]$title
            bounds = if ($hasRect) {
                @{
                    x = [int]$winRect.Left
                    y = [int]$winRect.Top
                    width = [int]([Math]::Max(0, $winRect.Right - $winRect.Left))
                    height = [int]([Math]::Max(0, $winRect.Bottom - $winRect.Top))
                }
            } else { $null }
        }
    }
    return @{
        cursor = @{ x = [int]$pt.X; y = [int]$pt.Y }
        overlayVisible = [bool][RengeComputerUse]::IsOverlayVisible()
        cancelledByUserEsc = [bool][RengeComputerUse]::IsEscapeCancelled()
        displays = $displays
        activeWindow = $activeWindow
    }
}

function Convert-PointsToArrays($pts) {
    $count = if ($null -ne $pts) { [int]$pts.Count } else { 0 }
    $xs = New-Object int[] $count
    $ys = New-Object int[] $count
    for ($i = 0; $i -lt $count; $i++) {
        $xs[$i] = [int]$pts[$i].x
        $ys[$i] = [int]$pts[$i].y
    }
    return , @($xs, $ys)
}

$idleStopwatch = [System.Diagnostics.Stopwatch]::StartNew()
$idleHideMs = 12000

while ($true) {
    Flush-QueuedEvents
    $rawLine = $null
    if (-not [RengeComputerUse]::TryDequeueLine([ref]$rawLine)) {
        if ([RengeComputerUse]::IsStdinClosed()) { break }
        if ([RengeComputerUse]::IsOverlayVisible()) {
            if ($idleStopwatch.ElapsedMilliseconds -ge $idleHideMs) {
                [RengeComputerUse]::HideCursorOverlay()
            } else {
                [RengeComputerUse]::RefreshOverlayFromSystemCursor()
            }
        }
        [System.Windows.Forms.Application]::DoEvents()
        Flush-QueuedEvents
        [System.Threading.Thread]::Sleep(12)
        continue
    }

    $trimmed = $rawLine.Trim()
    if (-not $trimmed) { continue }
    $reqId = ""
    $controlOpStarted = $false
    try {
        $jsonText = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($trimmed))
        $req = $jsonText | ConvertFrom-Json
        $reqId = [string]$req.id
        $op = [string]$req.op
        $result = $null

        $isControlOp = ($op -ne "state" -and $op -ne "hide_cursor" -and $op -ne "rearm" -and $op -ne "test_escape_hook")
        if ($isControlOp) {
            $idleStopwatch.Restart()
            [RengeComputerUse]::BeginControlOperation()
            $controlOpStarted = $true
        }

        switch ($op) {
            "state" {
                if (-not [RengeComputerUse]::IsEscapeCancelled()) {
                    [RengeComputerUse]::ArmControlSession()
                }
                $result = Get-StateSnapshot
            }
            "rearm" {
                [RengeComputerUse]::ResetEscapeCancellation()
                [RengeComputerUse]::ArmControlSession()
                $result = Get-StateSnapshot
            }
            "hide_cursor" {
                [RengeComputerUse]::HideCursorOverlay()
                $result = Get-StateSnapshot
            }
            "test_escape_hook" {
                if ($env:RENGE_COMPUTER_USE_TEST -ne "1") { throw "Test operation disabled" }
                if ([bool]$req.armControl) {
                    [RengeComputerUse]::ArmControlSession()
                }
                $triggered = [RengeComputerUse]::EvaluateEscapeKeyEvent(
                    [uint32]$req.vkCode,
                    [uint32]$req.flags,
                    [IntPtr]([long]$req.extraInfo)
                )
                $snap = Get-StateSnapshot
                $result = @{
                    triggered = [bool]$triggered
                    cancelledByUserEsc = [bool]$snap.cancelledByUserEsc
                    overlayVisible = [bool]$snap.overlayVisible
                    cursor = $snap.cursor
                }
            }
            "capture" {
                $pt = [RengeComputerUse]::GetEffectiveCursorPos()
                [RengeComputerUse]::ShowCursorOverlay($pt.X, $pt.Y, $false)
                $data = [RengeComputerUse]::CaptureRegionBase64(
                    [int]$req.srcX, [int]$req.srcY, [int]$req.srcW, [int]$req.srcH,
                    [int]$req.outW, [int]$req.outH,
                    [bool]$req.drawCursor,
                    [string]$req.format,
                    [long]$req.quality
                )
                $snap = Get-StateSnapshot
                $result = @{
                    data = $data
                    cursor = $snap.cursor
                    overlayVisible = $snap.overlayVisible
                    displays = $snap.displays
                    activeWindow = $snap.activeWindow
                }
            }
            "move" {
                if ($null -ne $req.points -and $req.points.Count -gt 0) {
                    $pair = Convert-PointsToArrays $req.points
                    [RengeComputerUse]::PlayTrajectory($pair[0], $pair[1], [int]$req.durationMs, $false)
                } else {
                    [RengeComputerUse]::MoveCursorInstant([int]$req.x, [int]$req.y, $false)
                }
                $result = Get-StateSnapshot
            }
            "click" {
                if ($null -ne $req.modifiers) {
                    foreach ($m in $req.modifiers) {
                        [RengeComputerUse]::VirtualKey([uint16]$m.vk, [bool]$m.extended, $true)
                    }
                }
                try {
                    if ($null -ne $req.points -and $req.points.Count -gt 0) {
                        $pair = Convert-PointsToArrays $req.points
                        [RengeComputerUse]::PlayTrajectory($pair[0], $pair[1], [int]$req.durationMs, $false)
                        [RengeComputerUse]::CancellableSleep(25)
                    } elseif ($null -ne $req.x -and $null -ne $req.y) {
                        [RengeComputerUse]::MoveCursorInstant([int]$req.x, [int]$req.y, $false)
                        [RengeComputerUse]::CancellableSleep(20)
                    } else {
                        $pt = [RengeComputerUse]::GetEffectiveCursorPos()
                        [RengeComputerUse]::ShowCursorOverlay($pt.X, $pt.Y, $false)
                    }
                    $count = [Math]::Max(1, [int]$req.clickCount)
                    $holdMs = [Math]::Max(45, [int]$req.holdMs)
                    for ($i = 0; $i -lt $count; $i++) {
                        [RengeComputerUse]::MouseButton([string]$req.button, $true)
                        [RengeComputerUse]::CancellableSleep($holdMs)
                        [RengeComputerUse]::MouseButton([string]$req.button, $false)
                        if ($i + 1 -lt $count) {
                            [RengeComputerUse]::CancellableSleep(55)
                        }
                    }
                } finally {
                    if ($null -ne $req.modifiers) {
                        for ($j = $req.modifiers.Count - 1; $j -ge 0; $j--) {
                            $m = $req.modifiers[$j]
                            [RengeComputerUse]::VirtualKey([uint16]$m.vk, [bool]$m.extended, $false)
                        }
                    }
                }
                $result = Get-StateSnapshot
            }
            "drag" {
                if ($null -ne $req.modifiers) {
                    foreach ($m in $req.modifiers) {
                        [RengeComputerUse]::VirtualKey([uint16]$m.vk, [bool]$m.extended, $true)
                    }
                }
                try {
                    if ($null -ne $req.approachPoints -and $req.approachPoints.Count -gt 0) {
                        $approachPair = Convert-PointsToArrays $req.approachPoints
                        [RengeComputerUse]::PlayTrajectory($approachPair[0], $approachPair[1], [int]$req.approachDurationMs, $false)
                        [RengeComputerUse]::CancellableSleep(25)
                    }
                    $pts = $req.points
                    if ($null -ne $pts -and $pts.Count -gt 0) {
                        [RengeComputerUse]::MoveCursorInstant([int]$pts[0].x, [int]$pts[0].y, $false)
                        [RengeComputerUse]::CancellableSleep(25)
                        [RengeComputerUse]::MouseButton([string]$req.button, $true)
                        [RengeComputerUse]::CancellableSleep(35)
                        $dragPair = Convert-PointsToArrays $pts
                        [RengeComputerUse]::PlayTrajectory($dragPair[0], $dragPair[1], [int]$req.durationMs, $true)
                        [RengeComputerUse]::CancellableSleep(25)
                        [RengeComputerUse]::MouseButton([string]$req.button, $false)
                    }
                } finally {
                    if ($null -ne $req.modifiers) {
                        for ($j = $req.modifiers.Count - 1; $j -ge 0; $j--) {
                            $m = $req.modifiers[$j]
                            [RengeComputerUse]::VirtualKey([uint16]$m.vk, [bool]$m.extended, $false)
                        }
                    }
                }
                $result = Get-StateSnapshot
            }
            "scroll" {
                if ($null -ne $req.modifiers) {
                    foreach ($m in $req.modifiers) {
                        [RengeComputerUse]::VirtualKey([uint16]$m.vk, [bool]$m.extended, $true)
                    }
                }
                try {
                    if ($null -ne $req.points -and $req.points.Count -gt 0) {
                        $pair = Convert-PointsToArrays $req.points
                        [RengeComputerUse]::PlayTrajectory($pair[0], $pair[1], [int]$req.durationMs, $false)
                        [RengeComputerUse]::CancellableSleep(20)
                    } elseif ($null -ne $req.x -and $null -ne $req.y) {
                        [RengeComputerUse]::MoveCursorInstant([int]$req.x, [int]$req.y, $false)
                        [RengeComputerUse]::CancellableSleep(15)
                    } else {
                        $pt = [RengeComputerUse]::GetEffectiveCursorPos()
                        [RengeComputerUse]::ShowCursorOverlay($pt.X, $pt.Y, $false)
                    }
                    [RengeComputerUse]::MouseWheel([int]$req.verticalDelta, [int]$req.horizontalDelta)
                } finally {
                    if ($null -ne $req.modifiers) {
                        for ($j = $req.modifiers.Count - 1; $j -ge 0; $j--) {
                            $m = $req.modifiers[$j]
                            [RengeComputerUse]::VirtualKey([uint16]$m.vk, [bool]$m.extended, $false)
                        }
                    }
                }
                $result = Get-StateSnapshot
            }
            "type" {
                [RengeComputerUse]::TypeUnicodeText([string]$req.text, [int]$req.charDelayMs)
                if ([bool]$req.submit) {
                    [RengeComputerUse]::CancellableSleep(20)
                    [RengeComputerUse]::VirtualKey(0x0D, $false, $true)
                    [RengeComputerUse]::VirtualKey(0x0D, $false, $false)
                }
                $result = Get-StateSnapshot
            }
            "keypress" {
                $pt = [RengeComputerUse]::GetEffectiveCursorPos()
                [RengeComputerUse]::ShowCursorOverlay($pt.X, $pt.Y, $false)
                $repeat = [Math]::Max(1, [int]$req.repeat)
                $holdMs = [Math]::Max(15, [int]$req.holdMs)
                for ($r = 0; $r -lt $repeat; $r++) {
                    foreach ($k in $req.chord) {
                        [RengeComputerUse]::VirtualKey([uint16]$k.vk, [bool]$k.extended, $true)
                    }
                    [RengeComputerUse]::CancellableSleep($holdMs)
                    for ($j = $req.chord.Count - 1; $j -ge 0; $j--) {
                        $k = $req.chord[$j]
                        [RengeComputerUse]::VirtualKey([uint16]$k.vk, [bool]$k.extended, $false)
                    }
                    if ($r + 1 -lt $repeat) {
                        [RengeComputerUse]::CancellableSleep(35)
                    }
                }
                $result = Get-StateSnapshot
            }
            default {
                throw "Unsupported computer-use op: $op"
            }
        }

        if ($isControlOp) { [RengeComputerUse]::ThrowIfEscapeCancelled() }
        $resp = @{ id = $reqId; ok = $true; result = $result } | ConvertTo-Json -Depth 8 -Compress
    } catch [System.OperationCanceledException] {
        $snap = Get-StateSnapshot
        $cancelRes = @{
            ok = $false
            cancelledByUserEsc = $true
            permissionRevoked = $true
            overlayVisible = [bool]$snap.overlayVisible
            cursor = $snap.cursor
            displays = $snap.displays
            activeWindow = $snap.activeWindow
        }
        $resp = @{ id = $reqId; ok = $true; result = $cancelRes } | ConvertTo-Json -Depth 8 -Compress
    } catch {
        $resp = @{ id = $reqId; ok = $false; error = [string]$_.Exception.Message } | ConvertTo-Json -Depth 4 -Compress
    } finally {
        if ($controlOpStarted) {
            [RengeComputerUse]::EndControlOperation()
        }
        Flush-QueuedEvents
    }
    $encoded = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($resp))
    [Console]::Out.WriteLine("RENGE_CU:$encoded")
    [Console]::Out.Flush()
}

[RengeComputerUse]::HideCursorOverlay()
[RengeComputerUse]::UninstallKeyboardHook()
