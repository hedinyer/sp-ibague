import {
  CONTEXTO_PAGO_LABELS,
  type ContextoPago,
} from "@/lib/pipeline/types";
import { printHtmlInApp } from "@/lib/printing/print-html-in-app";
import { formatCop } from "@/lib/utils/format";

export type FacturaConcepto = Extract<
  ContextoPago,
  "inicial" | "cuota_adelantada" | "visita"
>;

export interface CreditoFacturaReceiptData {
  facturaId: string;
  clienteNombre: string;
  clienteCedula: string;
  motoModelo: string | null;
  motoColor: string | null;
  placa?: string | null;
  concepto: FacturaConcepto;
  monto: number;
  emitidaAt: string;
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function folio(id: string): string {
  return id.replace(/-/g, "").slice(0, 8).toUpperCase();
}

function placaTitulo(placa?: string | null): string {
  const trimmed = placa?.trim();
  return trimmed ? `Placa ${trimmed}` : "Sin placa";
}

function fechaLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return new Intl.DateTimeFormat("es-CO", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: "America/Bogota",
    }).format(new Date());
  }
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "short",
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

export async function buildCreditoFacturaReceiptHtml(
  factura: CreditoFacturaReceiptData,
  origin = "",
): Promise<string> {
  const f = folio(factura.facturaId);
  const qrSrc = await qrDataUrl(f);
  const beraLogo = `${origin}/beralogo.jpg`;
  const sgLogo = `${origin}/solucionespinillalogo.jpeg`;
  const conceptoLabel = CONTEXTO_PAGO_LABELS[factura.concepto];
  const motoHtml =
    factura.motoModelo && factura.motoColor
      ? `<div class="section">
  <div class="label">Moto</div>
  <div class="value">${esc(factura.motoModelo)} · ${esc(factura.motoColor)}</div>
</div>`
      : "";
  const placaLine = placaTitulo(factura.placa);

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Factura ${esc(placaLine)} ${esc(f)}</title>
<style>
@media print { body { margin: 0; } }
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
  font-size: 11px;
  max-width: 72mm;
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
.logos img {
  max-width: 42%;
  max-height: 36px;
  object-fit: contain;
}
.divider {
  border: none;
  border-top: 1px dashed #ccc;
  margin: 10px 0;
}
.header { text-align: center; margin-bottom: 4px; }
.header h1 { font-size: 11px; font-weight: 700; letter-spacing: 0.04em; }
.header .placa { font-size: 13px; font-weight: 700; margin-top: 4px; letter-spacing: 0.04em; }
.header p { font-size: 10px; color: #555; }
.section { margin-bottom: 8px; }
.label { font-size: 9px; text-transform: uppercase; letter-spacing: 0.06em; color: #666; }
.value { font-size: 11px; font-weight: 600; margin-top: 2px; }
.sub { font-size: 10px; color: #444; margin-top: 2px; }
.totals {
  border: 1px solid #ddd;
  border-radius: 6px;
  padding: 8px;
  margin: 10px 0;
}
.totals .row {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
}
.totals .amount { font-weight: 700; }
.qr-block { text-align: center; margin-top: 8px; }
.qr-block img { width: 88px; height: 88px; }
.folio-qr { font-size: 9px; color: #666; margin-top: 4px; letter-spacing: 0.08em; }
.footer { text-align: center; font-size: 10px; color: #666; margin-top: 8px; }
</style></head><body>
<div class="logos">
  <img src="${esc(beraLogo)}" alt="Bera" />
  <img src="${esc(sgLogo)}" alt="Soluciones Pinilla" />
</div>
<div class="header">
  <h1>FACTURA DE COBRO</h1>
  <p class="placa">${esc(placaLine)}</p>
  <p>${esc(fechaLabel(factura.emitidaAt))}</p>
  <p>Crédito moto · ${esc(conceptoLabel)}</p>
</div>
<hr class="divider" />
<div class="section">
  <div class="label">Cliente</div>
  <div class="value">${esc(factura.clienteNombre)}</div>
  <div class="sub">C.C. ${esc(factura.clienteCedula || "—")}</div>
</div>
${motoHtml}
<div class="totals">
  <div class="row">
    <span>${esc(conceptoLabel)}</span>
    <span class="amount">${esc(formatCop(factura.monto))}</span>
  </div>
</div>
<hr class="divider" />
<div class="qr-block">
  <img src="${qrSrc}" alt="QR ${esc(f)}" />
  <div class="folio-qr">${esc(f)}</div>
</div>
<div class="footer">Documento informativo · valor según acuerdo</div>
</body></html>`;
}

export async function printCreditoFacturaReceipt(
  factura: CreditoFacturaReceiptData,
): Promise<void> {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const html = await buildCreditoFacturaReceiptHtml(factura, origin);
  await printHtmlInApp(html);
}
