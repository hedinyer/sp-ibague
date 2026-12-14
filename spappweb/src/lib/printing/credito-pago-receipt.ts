import {
  CONTEXTO_PAGO_LABELS,
  MEDIO_PAGO_ADMIN_LABELS,
  type ContextoPago,
  type MedioPagoAdminStored,
} from "@/lib/pipeline/types";
import {
  interesDatafonoLabel,
  totalCobradoConRecargoGuardado,
} from "@/lib/payments/recargo-datafono";
import { printHtmlInApp } from "@/lib/printing/print-html-in-app";
import { formatCop } from "@/lib/utils/format";

export interface CreditoPagoReceiptItem {
  concepto: ContextoPago;
  monto: number;
}

export interface CreditoPagoReceiptData {
  pagoId: string;
  clienteNombre: string;
  clienteCedula: string;
  motoModelo: string;
  motoColor: string;
  placa?: string | null;
  /** Legacy single-line; preferred when `items` is absent. */
  concepto: ContextoPago;
  monto: number;
  /** Multi-line cobro (primer pago agrupado). */
  items?: CreditoPagoReceiptItem[];
  medioPago: MedioPagoAdminStored;
  referencia: string | null;
  confirmadoAt: string;
  /** Recargo 5% Datáfono; no abona al crédito. */
  recargoDatafono?: number;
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

export async function buildCreditoPagoReceiptHtml(
  recibo: CreditoPagoReceiptData,
  origin = "",
): Promise<string> {
  const f = folio(recibo.pagoId);
  const qrSrc = await qrDataUrl(f);
  const beraLogo = `${origin}/beralogo.jpg`;
  const sgLogo = `${origin}/solucionespinillalogo.jpeg`;
  const medioLabel = MEDIO_PAGO_ADMIN_LABELS[recibo.medioPago] ?? recibo.medioPago;
  const lines =
    recibo.items && recibo.items.length > 0
      ? recibo.items
      : [{ concepto: recibo.concepto, monto: recibo.monto }];
  const total = lines.reduce((s, l) => s + l.monto, 0);
  const recargo = Number(recibo.recargoDatafono ?? 0) || 0;
  const headerConcepto =
    lines.length === 1
      ? CONTEXTO_PAGO_LABELS[lines[0]!.concepto]
      : "Primer pago";
  const refHtml = recibo.referencia
    ? `<div class="sub">Ref. ${esc(recibo.referencia)}</div>`
    : "";
  const rowsHtml = lines
    .map(
      (line) => `<div class="row">
    <span>${esc(CONTEXTO_PAGO_LABELS[line.concepto])}</span>
    <span class="amount">${esc(formatCop(line.monto))}</span>
  </div>`,
    )
    .join("");
  const recargoHtml =
    recargo > 0
      ? `<div class="row">
    <span>${esc(interesDatafonoLabel(total))}</span>
    <span class="amount">${esc(formatCop(recargo))}</span>
  </div>`
      : "";
  const totalCobrado = totalCobradoConRecargoGuardado(total, recargo);
  const totalHtml =
    lines.length > 1 || recargo > 0
      ? `<div class="row total">
    <span>${recargo > 0 ? "Total cobrado" : "Total"}</span>
    <span class="amount">${esc(formatCop(totalCobrado))}</span>
  </div>`
      : "";

  const placaLine = placaTitulo(recibo.placa);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Recibo ${esc(placaLine)} ${esc(f)}</title>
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
  margin-top: 4px;
}
.totals .row:first-child { margin-top: 0; }
.totals .row.total {
  margin-top: 8px;
  padding-top: 6px;
  border-top: 1px dashed #ccc;
  font-weight: 700;
}
.totals .amount { font-weight: 700; }
.status-ok {
  margin-top: 8px;
  text-align: center;
  font-weight: 700;
  font-size: 11px;
}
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
  <h1>RECIBO DE PAGO</h1>
  <p class="placa">${esc(placaLine)}</p>
  <p>${esc(fechaLabel(recibo.confirmadoAt))}</p>
  <p>Crédito moto · ${esc(headerConcepto)}</p>
</div>
<hr class="divider" />
<div class="section">
  <div class="label">Cliente</div>
  <div class="value">${esc(recibo.clienteNombre)}</div>
  <div class="sub">C.C. ${esc(recibo.clienteCedula)}</div>
</div>
<div class="section">
  <div class="label">Moto</div>
  <div class="value">${esc(recibo.motoModelo)} · ${esc(recibo.motoColor)}</div>
</div>
<div class="section">
  <div class="label">Medio de pago</div>
  <div class="value">${esc(medioLabel)}</div>
  ${refHtml}
</div>
<div class="totals">
  ${rowsHtml}
  ${recargoHtml}
  ${totalHtml}
  <div class="status-ok">✓ PAGO RECIBIDO</div>
</div>
<hr class="divider" />
<div class="qr-block">
  <img src="${qrSrc}" alt="QR ${esc(f)}" />
  <div class="folio-qr">${esc(f)}</div>
</div>
<div class="footer">Conserve este recibo</div>
</body></html>`;
}

export async function printCreditoPagoReceipt(
  recibo: CreditoPagoReceiptData,
): Promise<void> {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const html = await buildCreditoPagoReceiptHtml(recibo, origin);
  await printHtmlInApp(html);
}
