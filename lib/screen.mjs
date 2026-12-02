/**
 * 截图：优先截「DSH 页面」那个窗口，截不到就整屏。
 * 不做 DOM→屏幕的像素换算：窗口矩形由系统直接给出（MainWindowHandle / 前景窗口）。
 *
 * 平台支持：
 * - Windows：窗口截图 + 整屏（PowerShell + System.Drawing）
 * - macOS：整屏（screencapture -x）；窗口截图未实现，自动回落整屏
 * - Linux：X11 用 xdotool + ImageMagick import 截活动窗口；整屏依次尝试
 *   grim / gnome-screenshot / spectacle / scrot / import。Wayland 下取决于 grim 等工具是否装了。
 *
 * 浏览器里的「框选截图」（getDisplayMedia）与手动附加图片与平台无关，任何系统都能用。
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

/** Linux 整屏候选工具（按顺序尝试，装上任意一个即可）。 */
export const LINUX_SCREEN_COMMANDS = [
  { command: "grim", args: (file) => [file] },
  { command: "gnome-screenshot", args: (file) => ["-f", file] },
  { command: "spectacle", args: (file) => ["-b", "-n", "-o", file] },
  { command: "scrot", args: (file) => ["-o", file] },
  { command: "import", args: (file) => ["-window", "root", file] },
];

function run(command, args, timeoutMs) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: timeoutMs, windowsHide: true }, (error) => resolve(!error));
  });
}

function runOut(command, args, timeoutMs) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: timeoutMs, windowsHide: true }, (error, stdout) => resolve(error ? "" : String(stdout ?? "").trim()));
  });
}

async function captureWith(script, file, timeoutMs) {
  const ok = await run("powershell", ["-NoProfile", "-NonInteractive", "-Command", script.replaceAll("__OUT__", file)], timeoutMs);
  if (!ok) return null;
  return readFile(file).catch(() => null);
}

async function readIfAny(file) {
  return readFile(file).catch(() => null);
}

/** macOS：整屏（窗口截图需要 CGWindowID，当前未实现，自动回落整屏）。 */
async function captureDarwinScreen(file, timeoutMs) {
  const ok = await run("screencapture", ["-x", file], timeoutMs);
  return ok ? readIfAny(file) : null;
}

/** Linux X11：活动窗口（xdotool + ImageMagick import）。 */
async function captureLinuxWindow(file, timeoutMs) {
  const id = await runOut("xdotool", ["getactivewindow"], timeoutMs);
  if (!id) return null;
  const ok = await run("import", ["-window", id, file], timeoutMs);
  return ok ? readIfAny(file) : null;
}

/** Linux 整屏：依次尝试常见截图工具，成功就返回。 */
async function captureLinuxScreen(file, timeoutMs) {
  for (const { command, args } of LINUX_SCREEN_COMMANDS) {
    const ok = await run(command, args(file), timeoutMs);
    if (!ok) continue;
    const bytes = await readIfAny(file);
    if (bytes?.length) return bytes;
  }
  return null;
}

/** DSH 窗口（进程主窗口，其次前景窗口）；失败 null。 */
export async function captureDshWindow({ platform = process.platform, timeoutMs = 8000 } = {}) {
  const file = join(tmpdir(), `dsh-debug-log-win-${randomUUID()}.png`);
  try {
    if (platform === "win32") return await captureWith(WINDOW_SCRIPT, file, timeoutMs);
    if (platform === "linux") return await captureLinuxWindow(file, timeoutMs);
    return null;
  } finally {
    await unlink(file).catch(() => {});
  }
}

/** 整屏（最后兜底）。 */
export async function captureScreen({ platform = process.platform, timeoutMs = 8000 } = {}) {
  const file = join(tmpdir(), `dsh-debug-log-screen-${randomUUID()}.png`);
  try {
    if (platform === "win32") return await captureWith(FULL_SCRIPT, file, timeoutMs);
    if (platform === "darwin") return await captureDarwinScreen(file, timeoutMs);
    if (platform === "linux") return await captureLinuxScreen(file, timeoutMs);
    return null;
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
