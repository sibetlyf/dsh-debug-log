/**
 * 截图：优先截「DSH 页面」那个窗口，截不到就整屏。
 * 不做 DOM→屏幕的像素换算：窗口矩形由系统直接给出（MainWindowHandle / 前景窗口）。
 */
import { execFile } from "node:child_process";
import { readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";

const WINDOW_SCRIPT = String.raw`
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class DshWin {
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}
"@
$fg = [DshWin]::GetForegroundWindow()
$target = Get-Process | Where-Object {
  $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -match 'DSH|DeepSeek|3080|PPT'
} | Select-Object -First 1
# 点击「反馈问题」时前台就是 DSH 页面，优先用它；不行再按标题找。
$h = if ($fg -ne 0) { $fg } elseif ($target) { $target.MainWindowHandle } else { 0 }
if ($h -eq 0) { exit 3 }
$r = New-Object DshWin+RECT
if (-not [DshWin]::GetWindowRect($h, [ref]$r)) { exit 3 }
$w = $r.Right - $r.Left
$hh = $r.Bottom - $r.Top
if ($w -lt 200 -or $hh -lt 200) { exit 3 }
$bmp = New-Object System.Drawing.Bitmap($w, $hh)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($r.Left, $r.Top, 0, 0, $bmp.Size)
$bmp.Save('__OUT__', [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
`;

const FULL_SCRIPT = String.raw`
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
$bmp = New-Object System.Drawing.Bitmap($b.Width, $b.Height)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($b.X, $b.Y, 0, 0, $bmp.Size)
$bmp.Save('__OUT__', [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
`;

function run(command, args, timeoutMs) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: timeoutMs, windowsHide: true }, (error) => resolve(!error));
  });
}

async function captureWith(script, file, timeoutMs) {
  const ok = await run("powershell", ["-NoProfile", "-NonInteractive", "-Command", script.replaceAll("__OUT__", file)], timeoutMs);
  if (!ok) return null;
  return readFile(file).catch(() => null);
}

/** DSH 窗口（进程主窗口，其次前景窗口）；失败 null。 */
export async function captureDshWindow({ platform = process.platform, timeoutMs = 8000 } = {}) {
  if (platform !== "win32") return null;
  const file = join(tmpdir(), `dsh-ppt-win-${randomUUID()}.png`);
  try {
    return await captureWith(WINDOW_SCRIPT, file, timeoutMs);
  } finally {
    await unlink(file).catch(() => {});
  }
}

/** 整屏（最后兜底）。 */
export async function captureScreen({ platform = process.platform, timeoutMs = 8000 } = {}) {
  if (platform !== "win32" && platform !== "darwin") return null;
  const file = join(tmpdir(), `dsh-ppt-screen-${randomUUID()}.png`);
  try {
    if (platform === "darwin") {
      const ok = await run("screencapture", ["-x", file], timeoutMs);
      if (!ok) return null;
      return readFile(file).catch(() => null);
    }
    return await captureWith(FULL_SCRIPT, file, timeoutMs);
  } finally {
    await unlink(file).catch(() => {});
  }
}

/** DSH 窗口优先，其次整屏。 */
export async function captureForFeedback(options = {}) {
  const windowShot = await captureDshWindow(options).catch(() => null);
  if (windowShot) return { bytes: windowShot, source: "window" };
  const full = await captureScreen(options).catch(() => null);
  return full ? { bytes: full, source: "screen" } : null;
}
