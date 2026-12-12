/**
 * Puente local para abrir el cajón (ESC/POS RAW) desde la app web.
 *
 * Uso en el PC de caja (Windows + Epson TM-T20IV):
 *   npm run pos-bridge
 *
 * Opcional: POS_PRINTER_NAME="EPSON TM-T20IV" npm run pos-bridge
 *
 * La app llama POST http://127.0.0.1:19191/cash-drawer
 */
import http from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const PORT = Number(process.env.POS_BRIDGE_PORT || 19191);
const HOST = "127.0.0.1";
const PRINTER_NAME = (process.env.POS_PRINTER_NAME || "").trim();

/** ESC p m t1 t2 — pin 2 (cajón Epson / 3nStar CD350). */
const DRAWER_KICK = Buffer.from([0x1b, 0x70, 0x00, 0x19, 0xfa]);

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Private-Network", "true");
}

function sendJson(res, status, body) {
  cors(res);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function psLiteral(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

async function sendRawToPrinter(printerName, bytes) {
  const b64 = bytes.toString("base64");
  const script = `
$ErrorActionPreference = 'Stop'
$printerName = ${psLiteral(printerName)}
$bytes = [Convert]::FromBase64String(${psLiteral(b64)})
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class RawPrinterHelper {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
  public class DOCINFOA {
    [MarshalAs(UnmanagedType.LPStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPStr)] public string pDataType;
  }
  [DllImport("winspool.drv", EntryPoint = "OpenPrinterA", SetLastError = true, CharSet = CharSet.Ansi)]
  public static extern bool OpenPrinter(string szPrinter, out IntPtr hPrinter, IntPtr pd);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", EntryPoint = "StartDocPrinterA", SetLastError = true, CharSet = CharSet.Ansi)]
  public static extern bool StartDocPrinter(IntPtr hPrinter, int level, [In] DOCINFOA di);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool StartPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, int dwCount, out int dwWritten);
  public static void SendBytesToPrinter(string printerName, byte[] bytes) {
    IntPtr hPrinter;
    if (!OpenPrinter(printerName, out hPrinter, IntPtr.Zero)) throw new System.ComponentModel.Win32Exception();
    try {
      var di = new DOCINFOA { pDocName = "SP Cajon", pDataType = "RAW" };
      if (!StartDocPrinter(hPrinter, 1, di)) throw new System.ComponentModel.Win32Exception();
      try {
        if (!StartPagePrinter(hPrinter)) throw new System.ComponentModel.Win32Exception();
        IntPtr p = Marshal.AllocCoTaskMem(bytes.Length);
        Marshal.Copy(bytes, 0, p, bytes.Length);
        int written;
        if (!WritePrinter(hPrinter, p, bytes.Length, out written)) {
          Marshal.FreeCoTaskMem(p);
          throw new System.ComponentModel.Win32Exception();
        }
        Marshal.FreeCoTaskMem(p);
        EndPagePrinter(hPrinter);
      } finally { EndDocPrinter(hPrinter); }
    } finally { ClosePrinter(hPrinter); }
  }
}
"@
[RawPrinterHelper]::SendBytesToPrinter($printerName, $bytes)
`;

  await execFileAsync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", script],
    { windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
  );
}

async function resolvePrinterName() {
  if (PRINTER_NAME) return PRINTER_NAME;
  const { stdout } = await execFileAsync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "(Get-CimInstance Win32_Printer | Where-Object { $_.Default }).Name",
    ],
    { windowsHide: true },
  );
  const name = stdout.trim();
  if (!name) {
    throw new Error(
      "No hay impresora predeterminada. Define POS_PRINTER_NAME o deja la Epson como predeterminada.",
    );
  }
  return name;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);

  if (req.method === "OPTIONS") {
    cors(res);
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === "GET" && url.pathname === "/health") {
    sendJson(res, 200, { ok: true, service: "pos-bridge" });
    return;
  }

  if (req.method === "POST" && url.pathname === "/cash-drawer") {
    try {
      const printer = await resolvePrinterName();
      await sendRawToPrinter(printer, DRAWER_KICK);
      sendJson(res, 200, { ok: true, printer });
    } catch (err) {
      sendJson(res, 500, {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return;
  }

  sendJson(res, 404, { ok: false, error: "Not found" });
});

server.listen(PORT, HOST, () => {
  console.log(`[pos-bridge] http://${HOST}:${PORT}`);
  console.log(
    `[pos-bridge] impresora: ${PRINTER_NAME || "(predeterminada de Windows)"}`,
  );
  console.log("[pos-bridge] deja esta ventana abierta mientras uses caja");
});
