import { printHtmlInApp } from "@/lib/printing/print-html-in-app";
import { formatCop } from "@/lib/utils/format";

/**
 * Recibo de un movimiento manual de caja (meter o sacar plata).
 * Es un comprobante interno: no es factura ni documento fiscal.
 */
export interface CajaMovimientoReceiptData {
  id: string;
  tipo: "entrada" | "salida";
  monto: number;
  concepto: string;
  createdAt: string;
  /** Quién lo registró, si se conoce. */
  usuario: string | null;
  /** Fecha de la sesión de caja a la que pertenece. */
  fechaSesion?: string | null;
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Folio corto y estable a partir del UUID del movimiento. */
export function folioMovimiento(id: string): string {
  return id.replace(/-/g, "").slice(0, 8).toUpperCase();
}

function fechaLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "America/Bogota",
  }).format(d);
}

async function qrDataUrl(text: string): Promise<string> {
  const QRCode = (await import("qrcode")).default;
  return QRCode.toDataURL(text, {
    width: 200,
    margin: 1,
    errorCorrectionLevel: "M",
  });
}

export async function buildCajaMovimientoReceiptHtml(
  mov: CajaMovimientoReceiptData,
  origin = "",
): Promise<string> {
  const f = folioMovimiento(mov.id);
  const qrSrc = await qrDataUrl(f);
  const beraLogo = `${origin}/beralogo.jpg`;
  const sgLogo = `${origin}/solucionespinillalogo.jpeg`;

  const esEntrada = mov.tipo === "entrada";
  const titulo = esEntrada ? "ENTRADA DE EFECTIVO" : "SALIDA DE EFECTIVO";
  const signo = esEntrada ? "+" : "−";
  const colorMonto = esEntrada ? "#15803d" : "#b91c1c";
  const leyenda = esEntrada
    ? "Dinero que ingresa a la caja."
    : "Dinero que sale de la caja.";
  const usuarioHtml = mov.usuario
    ? `<div class="row"><span>Registró</span><span class="amount">${esc(mov.usuario)}</span></div>`
    : "";
  // La sesión llega como YYYY-MM-DD; se muestra legible (10 nov 2026).
  const sesionLabel = mov.fechaSesion
    ? new Intl.DateTimeFormat("es-CO", {
        dateStyle: "medium",
        timeZone: "America/Bogota",
      })
        .format(new Date(`${mov.fechaSesion}T12:00:00-05:00`))
        .replace(/[\u00a0\u202f]/g, " ")
    : null;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Recibo ${esc(f)} · ${esc(mov.concepto)}</title>
<style>
@media print { body { margin: 0; } }
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
  font-size: 11px;
  max-width: 80mm;
  margin: 8px auto;
  padding: 8px 6px;
  color: #111;
  line-height: 1.4;
}
.logos {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-bottom: 10px;
}
.logos img { max-width: 42%; max-height: 36px; object-fit: contain; }
.divider { border: none; border-top: 1px dashed #ccc; margin: 10px 0; }
.header { text-align: center; margin-bottom: 4px; }
.header h1 {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.header .tipo {
  font-size: 12px;
  font-weight: 700;
  margin-top: 4px;
  letter-spacing: 0.04em;
}
.header .fecha { font-size: 10px; color: #666; margin-top: 2px; }
.section { margin-bottom: 8px; }
.label {
  font-size: 9px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #888;
  margin-bottom: 3px;
}
.value { font-size: 12px; font-weight: 500; word-break: break-word; }
.totals {
  background: #f5f5f5;
  border: 1px solid #e5e5e5;
  border-radius: 6px;
  padding: 8px 10px;
  margin: 8px 0;
}
.totals .row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px;
  padding: 2px 0;
}
.totals .amount { font-family: ui-monospace, monospace; font-weight: 600; }
.monto {
  text-align: center;
  font-family: ui-monospace, monospace;
  font-size: 20px;
  font-weight: 700;
  padding: 8px 0 4px;
  color: ${colorMonto};
}
.leyenda { text-align: center; font-size: 9px; color: #666; padding-bottom: 4px; }
.qr-block { text-align: center; margin: 12px 0 8px; }
.qr-block img { width: 100px; height: 100px; }
.folio-qr {
  font-family: ui-monospace, monospace;
  font-size: 11px;
  font-weight: 600;
  margin-top: 4px;
  letter-spacing: 0.1em;
}
.footer {
  text-align: center;
  font-size: 10px;
  color: #888;
  margin-top: 8px;
  font-style: italic;
}
.firmas { display: flex; gap: 12px; margin-top: 22px; }
.firma { flex: 1; text-align: center; }
.firma .linea {
  border-top: 1px solid #333;
  margin-top: 30px;
  padding-top: 4px;
  font-size: 9px;
}
</style></head><body>
<div class="logos">
  <img src="${esc(beraLogo)}" alt="Bera" />
  <img src="${esc(sgLogo)}" alt="Soluciones Pinilla" />
</div>
<hr class="divider" />
<div class="header">
  <h1>Comprobante de caja</h1>
  <div class="tipo">${esc(titulo)}</div>
  <div class="fecha">${esc(fechaLabel(mov.createdAt))}</div>
</div>
<hr class="divider" />
<div class="section">
  <div class="label">Concepto</div>
  <div class="value">${esc(mov.concepto)}</div>
</div>
<div class="totals">
  <div class="monto">${esc(signo)}${esc(formatCop(mov.monto))}</div>
  <div class="leyenda">${esc(leyenda)}</div>
  ${usuarioHtml}
  ${
    sesionLabel
      ? `<div class="row"><span>Caja del día</span><span class="amount">${esc(sesionLabel)}</span></div>`
      : ""
  }
</div>
<hr class="divider" />
<div class="qr-block">
  <img src="${qrSrc}" alt="QR ${esc(f)}" />
  <div class="folio-qr">${esc(f)}</div>
</div>
<div class="firmas">
  <div class="firma"><div class="linea">Entregó</div></div>
  <div class="firma"><div class="linea">Recibió</div></div>
</div>
<div class="footer">Comprobante interno · no es factura</div>
</body></html>`;
}

export async function printCajaMovimientoReceipt(
  mov: CajaMovimientoReceiptData,
): Promise<void> {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const html = await buildCajaMovimientoReceiptHtml(mov, origin);
  await printHtmlInApp(html);
}
