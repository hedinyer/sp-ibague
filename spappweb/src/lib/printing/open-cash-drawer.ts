import { printHtmlInApp } from "@/lib/printing/print-html-in-app";

/**
 * Ticket mínimo para que el driver Epson (cash drawer after print)
 * pulse el cajón 3nStar CD350 vía RJ11 → puerto DK de la TM-T20IV.
 * La app no habla con el cajón: solo imprime; el driver abre el cajón.
 */
export function buildOpenCashDrawerHtml(): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Abrir cajón</title>
<style>
@media print { body { margin: 0; } }
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
  font-size: 11px;
  max-width: 80mm;
  margin: 0 auto;
  padding: 12px 8px;
  color: #111;
  text-align: center;
  line-height: 1.4;
}
.msg { font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; }
.hint { margin-top: 8px; font-size: 10px; color: #555; }
</style></head><body>
<p class="msg">Abrir cajón</p>
<p class="hint">Epson TM-T20IV · 3nStar CD350</p>
</body></html>`;
}

export async function printOpenCashDrawer(): Promise<void> {
  await printHtmlInApp(buildOpenCashDrawerHtml());
}
