$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

Add-Type -ReferencedAssemblies @('System.Drawing', 'System.Windows.Forms') -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

public static class RengeComputerUse {
    [StructLayout(LayoutKind.Sequential)]
    public struct POINT {
        public int X;
        public int Y;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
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

    public static void InitDpi() {
        try {
            if (!SetProcessDpiAwarenessContext((IntPtr)(-4))) {
                SetProcessDPIAware();
            }
        } catch {
            try { SetProcessDPIAware(); } catch {}
        }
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

    private static void DispatchInputs(INPUT[] inputs) {
        if (inputs == null || inputs.Length == 0) return;
        uint sent = SendInput((uint)inputs.Length, inputs, Marshal.SizeOf(typeof(INPUT)));
        if (sent == 0) {
            int err = Marshal.GetLastWin32Error();
            throw new InvalidOperationException("Win32 SendInput failed with error " + err);
        }
    }

    public static void MoveCursor(int x, int y) {
        int vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
        int vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
        int vw = Math.Max(1, GetSystemMetrics(SM_CXVIRTUALSCREEN));
        int vh = Math.Max(1, GetSystemMetrics(SM_CYVIRTUALSCREEN));
        int absX = (int)Math.Round(((x - vx) * 65535.0) / Math.Max(1, vw - 1));
        int absY = (int)Math.Round(((y - vy) * 65535.0) / Math.Max(1, vh - 1));
        SetCursorPos(x, y);
        INPUT move = new INPUT { type = INPUT_MOUSE };
        move.U.mi.dx = absX;
        move.U.mi.dy = absY;
        move.U.mi.dwFlags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK;
        try {
            DispatchInputs(new INPUT[] { move });
        } catch {
            SetCursorPos(x, y);
        }
    }

    public static void MouseButton(string button, bool down) {
        uint flag;
        string normalized = (button ?? "left").ToLowerInvariant();
        if (normalized == "right") flag = down ? MOUSEEVENTF_RIGHTDOWN : MOUSEEVENTF_RIGHTUP;
        else if (normalized == "middle") flag = down ? MOUSEEVENTF_MIDDLEDOWN : MOUSEEVENTF_MIDDLEUP;
        else flag = down ? MOUSEEVENTF_LEFTDOWN : MOUSEEVENTF_LEFTUP;

        INPUT input = new INPUT { type = INPUT_MOUSE };
        input.U.mi.dwFlags = flag;
        DispatchInputs(new INPUT[] { input });
    }

    public static void MouseWheel(int verticalDelta, int horizontalDelta) {
        List<INPUT> list = new List<INPUT>();
        if (verticalDelta != 0) {
            INPUT v = new INPUT { type = INPUT_MOUSE };
            v.U.mi.dwFlags = MOUSEEVENTF_WHEEL;
            v.U.mi.mouseData = unchecked((uint)verticalDelta);
            list.Add(v);
        }
        if (horizontalDelta != 0) {
            INPUT h = new INPUT { type = INPUT_MOUSE };
            h.U.mi.dwFlags = MOUSEEVENTF_HWHEEL;
            h.U.mi.mouseData = unchecked((uint)horizontalDelta);
            list.Add(h);
        }
        if (list.Count > 0) DispatchInputs(list.ToArray());
    }

    public static void VirtualKey(ushort vk, bool extended, bool down) {
        INPUT input = new INPUT { type = INPUT_KEYBOARD };
        input.U.ki.wVk = vk;
        input.U.ki.dwFlags = (extended ? KEYEVENTF_EXTENDEDKEY : 0u) | (down ? 0u : KEYEVENTF_KEYUP);
        DispatchInputs(new INPUT[] { input });
    }

    public static void TypeUnicodeText(string text, int charDelayMs) {
        if (string.IsNullOrEmpty(text)) return;
        for (int i = 0; i < text.Length; i++) {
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
                INPUT up = new INPUT { type = INPUT_KEYBOARD };
                up.U.ki.wScan = (ushort)ch;
                up.U.ki.dwFlags = KEYEVENTF_UNICODE | KEYEVENTF_KEYUP;
                DispatchInputs(new INPUT[] { down, up });
            }
            if (charDelayMs > 0 && i + 1 < text.Length) Thread.Sleep(charDelayMs);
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
        using (Bitmap source = new Bitmap(srcW, srcH, PixelFormat.Format24bppRgb)) {
            using (Graphics g = Graphics.FromImage(source)) {
                g.CopyFromScreen(srcX, srcY, 0, 0, new Size(srcW, srcH), CopyPixelOperation.SourceCopy);
                if (drawCursor) {
                    POINT cursor;
                    if (GetCursorPos(out cursor)) {
                        int cx = cursor.X - srcX;
                        int cy = cursor.Y - srcY;
                        if (cx >= 0 && cy >= 0 && cx < srcW && cy < srcH) {
                            g.SmoothingMode = SmoothingMode.AntiAlias;
                            int radius = Math.Max(6, Math.Min(14, Math.Min(srcW, srcH) / 90));
                            using (Pen whitePen = new Pen(Color.FromArgb(235, Color.White), 3.2f))
                            using (Pen redPen = new Pen(Color.FromArgb(235, 229, 57, 53), 1.8f)) {
                                g.DrawEllipse(whitePen, cx - radius, cy - radius, radius * 2, radius * 2);
                                g.DrawEllipse(redPen, cx - radius, cy - radius, radius * 2, radius * 2);
                                g.DrawLine(whitePen, cx - radius - 4, cy, cx - 3, cy);
                                g.DrawLine(whitePen, cx + 3, cy, cx + radius + 4, cy);
                                g.DrawLine(whitePen, cx, cy - radius - 4, cx, cy - 3);
                                g.DrawLine(whitePen, cx, cy + 3, cx, cy + radius + 4);
                                g.DrawLine(redPen, cx - radius - 4, cy, cx - 3, cy);
                                g.DrawLine(redPen, cx + 3, cy, cx + radius + 4, cy);
                                g.DrawLine(redPen, cx, cy - radius - 4, cx, cy - 3);
                                g.DrawLine(redPen, cx, cy + 3, cx, cy + radius + 4);
                            }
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

function Get-StateSnapshot {
    $pt = New-Object RengeComputerUse+POINT
    [void][RengeComputerUse]::GetCursorPos([ref]$pt)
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
        displays = $displays
        activeWindow = $activeWindow
    }
}

while ($null -ne ($rawLine = [Console]::In.ReadLine())) {
    $trimmed = $rawLine.Trim()
    if (-not $trimmed) { continue }
    $reqId = ""
    try {
        $jsonText = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($trimmed))
        $req = $jsonText | ConvertFrom-Json
        $reqId = [string]$req.id
        $op = [string]$req.op
        $result = $null

        switch ($op) {
            "state" {
                $result = Get-StateSnapshot
            }
            "capture" {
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
                    displays = $snap.displays
                    activeWindow = $snap.activeWindow
                }
            }
            "move" {
                [RengeComputerUse]::MoveCursor([int]$req.x, [int]$req.y)
                $result = Get-StateSnapshot
            }
            "click" {
                if ($null -ne $req.modifiers) {
                    foreach ($m in $req.modifiers) {
                        [RengeComputerUse]::VirtualKey([uint16]$m.vk, [bool]$m.extended, $true)
                    }
                }
                try {
                    if ($null -ne $req.x -and $null -ne $req.y) {
                        [RengeComputerUse]::MoveCursor([int]$req.x, [int]$req.y)
                        [System.Threading.Thread]::Sleep(15)
                    }
                    $count = [Math]::Max(1, [int]$req.clickCount)
                    $holdMs = [Math]::Max(20, [int]$req.holdMs)
                    for ($i = 0; $i -lt $count; $i++) {
                        [RengeComputerUse]::MouseButton([string]$req.button, $true)
                        [System.Threading.Thread]::Sleep($holdMs)
                        [RengeComputerUse]::MouseButton([string]$req.button, $false)
                        if ($i + 1 -lt $count) {
                            [System.Threading.Thread]::Sleep(45)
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
                    $pts = $req.points
                    if ($pts.Count -gt 0) {
                        [RengeComputerUse]::MoveCursor([int]$pts[0].x, [int]$pts[0].y)
                        [System.Threading.Thread]::Sleep(25)
                        [RengeComputerUse]::MouseButton([string]$req.button, $true)
                        [System.Threading.Thread]::Sleep(30)
                        $stepDelay = [Math]::Max(5, [int]$req.stepDelayMs)
                        for ($i = 1; $i -lt $pts.Count; $i++) {
                            [RengeComputerUse]::MoveCursor([int]$pts[$i].x, [int]$pts[$i].y)
                            [System.Threading.Thread]::Sleep($stepDelay)
                        }
                        [System.Threading.Thread]::Sleep(25)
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
                    if ($null -ne $req.x -and $null -ne $req.y) {
                        [RengeComputerUse]::MoveCursor([int]$req.x, [int]$req.y)
                        [System.Threading.Thread]::Sleep(15)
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
                    [System.Threading.Thread]::Sleep(20)
                    [RengeComputerUse]::VirtualKey(0x0D, $false, $true)
                    [RengeComputerUse]::VirtualKey(0x0D, $false, $false)
                }
                $result = Get-StateSnapshot
            }
            "keypress" {
                $repeat = [Math]::Max(1, [int]$req.repeat)
                $holdMs = [Math]::Max(15, [int]$req.holdMs)
                for ($r = 0; $r -lt $repeat; $r++) {
                    foreach ($k in $req.chord) {
                        [RengeComputerUse]::VirtualKey([uint16]$k.vk, [bool]$k.extended, $true)
                    }
                    [System.Threading.Thread]::Sleep($holdMs)
                    for ($j = $req.chord.Count - 1; $j -ge 0; $j--) {
                        $k = $req.chord[$j]
                        [RengeComputerUse]::VirtualKey([uint16]$k.vk, [bool]$k.extended, $false)
                    }
                    if ($r + 1 -lt $repeat) {
                        [System.Threading.Thread]::Sleep(35)
                    }
                }
                $result = Get-StateSnapshot
            }
            default {
                throw "Unsupported computer-use op: $op"
            }
        }

        $resp = @{ id = $reqId; ok = $true; result = $result } | ConvertTo-Json -Depth 8 -Compress
    } catch {
        $resp = @{ id = $reqId; ok = $false; error = [string]$_.Exception.Message } | ConvertTo-Json -Depth 4 -Compress
    }
    $encoded = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($resp))
    [Console]::Out.WriteLine("RENGE_CU:$encoded")
    [Console]::Out.Flush()
}
