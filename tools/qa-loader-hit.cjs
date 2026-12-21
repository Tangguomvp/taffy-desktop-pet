// 仅用于隐藏的无边框 QA 窗口。询问窗口原生命中类型，不移动鼠标，也不发送按键。
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);

const source = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class LoaderHit {
  [StructLayout(LayoutKind.Sequential)]
  struct Rect { public int left, top, right, bottom; }
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out Rect rect);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr dpi);
  [DllImport("user32.dll")] static extern int GetWindowRgn(IntPtr hwnd, IntPtr region);
  [DllImport("gdi32.dll")] static extern IntPtr CreateRectRgn(int l, int t, int r, int b);
  [DllImport("gdi32.dll")] static extern bool PtInRegion(IntPtr region, int x, int y);
  [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr region);
  [DllImport("user32.dll")] static extern IntPtr SendMessageTimeoutW(IntPtr hwnd, uint msg,
    UIntPtr wParam, IntPtr lParam, uint flags, uint timeout, out IntPtr result);

  public static object Read(long handle, uint owner, double rx, double ry) {
    IntPtr hwnd = new IntPtr(handle);
    uint pid;
    if (GetWindowThreadProcessId(hwnd, out pid) == 0 || pid != owner || IsWindowVisible(hwnd))
      throw new Exception("Expected a hidden window of the QA process");
    // Use physical pixels even if PowerShell was started with system DPI awareness.
    IntPtr previous = SetThreadDpiAwarenessContext(new IntPtr(-4));
    IntPtr region = CreateRectRgn(0,0,0,0);
    try {
      Rect r;
      if (region == IntPtr.Zero || !GetWindowRect(hwnd, out r))
        throw new Exception("Cannot inspect the QA window");
      int x = (int)Math.Floor(rx * (r.right - r.left));
      int y = (int)Math.Floor(ry * (r.bottom - r.top));
      bool? inside = GetWindowRgn(hwnd, region) == 0 ? (bool?)null : PtInRegion(region, x, y);
      int coords = ((r.top+y) << 16) | ((r.left+x) & 0xffff);
      IntPtr hit;
      // WM_NCHITTEST, SMTO_ABORTIFHUNG | SMTO_ERRORONEXIT.
      if (SendMessageTimeoutW(hwnd, 0x84, UIntPtr.Zero, new IntPtr(coords), 0x22, 1500, out hit) == IntPtr.Zero)
        throw new Exception("WM_NCHITTEST failed or timed out");
      return new { hit = unchecked((int)hit.ToInt64()), inRegion = inside };
    } finally {
      if (region != IntPtr.Zero) DeleteObject(region);
      if (previous != IntPtr.Zero) SetThreadDpiAwarenessContext(previous);
    }
  }
}
'@
$inputData = ConvertFrom-Json -InputObject $env:TAFFY_LOADER_PROBE
$result = @(foreach ($p in $inputData.points) {
  [LoaderHit]::Read([long]$inputData.handle, $inputData.owner, $p.x, $p.y)
})
ConvertTo-Json -InputObject $result -Compress
`;

async function probe(win, points) {
  if (process.platform !== "win32") return null;
  const { BrowserWindow } = require("electron");
  function handle() {
    if (!win || win.isDestroyed() || BrowserWindow.fromId(win.id) !== win || win.isVisible())
      throw Error("Only hidden QA windows in this process can be probed");
    const buffer = win.getNativeWindowHandle();
    return (buffer.length === 8 ? buffer.readBigUInt64LE() : buffer.readUInt32LE()).toString();
  }
  const hwnd = handle();
  const [width, height] = win.getContentSize();
  const relative = points.map(({ x, y }) => {
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= width || y >= height)
      throw RangeError("Probe point outside the window");
    return { x:x / width, y:y / height };
  });
  if (!relative.length) return [];
  // 主进程必须能异步处理 WM_NCHITTEST，不能用 spawnSync。
  const data = JSON.stringify({handle:hwnd, owner:process.pid, points:relative});
  const { stdout } = await run("powershell.exe", [
    "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden",
    "-EncodedCommand", Buffer.from(source, "utf16le").toString("base64"),
  ], { windowsHide:true, timeout:12000, env:{...process.env, TAFFY_LOADER_PROBE:data} });
  if (handle() !== hwnd) throw Error("QA window changed during probe");
  const result = JSON.parse(stdout);
  if (!Array.isArray(result) || result.length !== points.length ||
      result.some(p => !Number.isInteger(p.hit) || !(p.inRegion === null || typeof p.inRegion === "boolean")))
    throw Error("Unexpected WM_NCHITTEST results");
  return result;
}

module.exports = { probe };
