import type { VentaMotoRow } from "@/lib/actions/venta-moto-actions";
import { interesDatafonoLabel } from "@/lib/payments/recargo-datafono";
import { CONTADO_TIPO_DOC_LABELS } from "@/lib/venta-contado/contado-cliente";
import { printHtmlInApp } from "@/lib/printing/print-html-in-app";
import { totalesReciboVentaMoto } from "@/lib/printing/venta-moto-recibo-totales";
import { formatCop } from "@/lib/utils/format";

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

export async function buildVentaMotoReceiptHtml(
  venta: VentaMotoRow,
  origin = "",
): Promise<string> {
  const f = folio(venta.id);
  const qrSrc = await qrDataUrl(f);
  const beraLogo = `${origin}/beralogo.jpg`;
  const sgLogo = `${origin}/solucionespinillalogo.jpeg`;

  const saldo =
    venta.valorVenta != null
      ? Math.max(0, venta.valorVenta - venta.montoPagado)
      : null;
  const contado = saldo === 0;

  const desglose = totalesReciboVentaMoto({
    montoPagado: venta.montoPagado,
    medioPago: venta.medioPago,
    recargoDatafono: venta.recargoDatafono,
    notas: venta.notas,
  });
  const mediosHtml = desglose.medios
    .map(
      (m) =>
        `<div class="row"><span>Medio · ${esc(m.label)}</span><span class="amount">${esc(formatCop(m.monto))}</span></div>`,
    )
    .join("");
  const recargoHtml =
    desglose.recargo > 0
      ? `<div class="row"><span>${esc(interesDatafonoLabel(desglose.baseDatafono))}</span><span class="amount">${esc(formatCop(desglose.recargo))}</span></div>
         <div class="row"><span>Total cobrado</span><span class="amount">${esc(formatCop(desglose.totalCobrado))}</span></div>`
      : "";

  let totalesHtml = "";
  if (venta.valorVenta != null) {
    totalesHtml = `
      <div class="totals">
        <div class="row"><span>Precio moto</span><span class="amount">${esc(formatCop(venta.valorVenta))}</span></div>
        <div class="row"><span>Pagado</span><span class="amount">${esc(formatCop(venta.montoPagado))}</span></div>
        ${mediosHtml}
        ${recargoHtml}
        ${
          contado
            ? `<div class="status-ok">✓ PAGO DE CONTADO</div>`
            : `<div class="row saldo"><span>Saldo</span><span class="amount">${esc(formatCop(saldo!))}</span></div>`
        }
      </div>`;
  } else if (venta.cuotaInicial != null) {
    totalesHtml = `<div class="totals"><div class="row"><span>Cuota inicial ref.</span><span class="amount">${esc(formatCop(venta.cuotaInicial))}</span></div></div>`;
  }

  const notasHtml = venta.notas
    ? `<div class="section"><div class="label">Notas</div><div class="value">${esc(venta.notas)}</div></div>`
    : "";

  const chasisHtml = venta.chasis
    ? `<div class="sub">Chasis ${esc(venta.chasis)}</div>`
    : "";

  const placaLine = venta.placa?.trim()
    ? `Placa ${venta.placa.trim()}`
    : "Sin placa";

  // ponytail: sin @page size raro — Chrome lanza "Error interno" al imprimir
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Venta moto ${esc(placaLine)} ${esc(f)}</title>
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
.header {
  text-align: center;
  margin-bottom: 4px;
}
.header h1 {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #222;
}
.header .placa {
  font-size: 13px;
  font-weight: 700;
  margin-top: 4px;
  letter-spacing: 0.04em;
}
.header .fecha {
  font-size: 10px;
  color: #666;
  margin-top: 2px;
}
.section { margin-bottom: 8px; }
.label {
  font-size: 9px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #888;
  margin-bottom: 3px;
}
.value {
  font-size: 12px;
  font-weight: 500;
  word-break: break-word;
}
.sub {
  font-size: 10px;
  color: #666;
  margin-top: 2px;
}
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
  padding: 2px 0;
}
.totals .amount {
  font-family: ui-monospace, monospace;
  font-weight: 600;
}
.totals .saldo span:last-child { color: #b45309; }
.status-ok {
  text-align: center;
  font-weight: 700;
  font-size: 12px;
  color: #15803d;
  padding: 6px 0 2px;
  letter-spacing: 0.04em;
}
.qr-block {
  text-align: center;
  margin: 12px 0 8px;
}
.qr-block img {
  width: 100px;
  height: 100px;
}
.qr-block .folio-qr {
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
</style></head><body>
<div class="logos">
  <img src="${esc(beraLogo)}" alt="Bera" />
  <img src="${esc(sgLogo)}" alt="Soluciones Pinilla" />
</div>
<hr class="divider" />
<div class="header">
  <h1>Comprobante de venta</h1>
  <div class="placa">${esc(placaLine)}</div>
  <div class="fecha">${esc(fechaLabel(venta.createdAt))}</div>
</div>
<hr class="divider" />
<div class="section">
  <div class="label">Cliente</div>
  <div class="value">${esc(venta.clienteNombre)}</div>
  <div class="sub">${esc(
    [
      venta.clienteTipoDocumento
        ? CONTADO_TIPO_DOC_LABELS[venta.clienteTipoDocumento]
        : null,
      venta.clienteCedula,
      venta.clienteCelular,
    ]
      .filter(Boolean)
      .join(" · "),
  )}</div>
  ${
    venta.clienteDireccion
      ? `<div class="sub">${esc(venta.clienteDireccion)}</div>`
      : ""
  }
  ${
    venta.clienteCorreo
      ? `<div class="sub">${esc(venta.clienteCorreo)}</div>`
      : ""
  }
</div>
<hr class="divider" />
<div class="section">
  <div class="label">Moto</div>
  <div class="value">${esc(venta.modelo)} · ${esc(venta.color)}</div>
  ${chasisHtml}
</div>
${totalesHtml}
${notasHtml}
<hr class="divider" />
<div class="qr-block">
  <img src="${qrSrc}" alt="QR ${esc(f)}" />
  <div class="folio-qr">${esc(f)}</div>
</div>
<div class="footer">Gracias por su compra</div>
</body></html>`;
}

/** Imprime el ticket dentro de la app (sin pestaña nueva). */
export async function printVentaMotoReceipt(venta: VentaMotoRow): Promise<void> {
  const origin =
    typeof window !== "undefined" ? window.location.origin : "";
  const html = await buildVentaMotoReceiptHtml(venta, origin);
  await printHtmlInApp(html);
}

if (typeof process !== "undefined" && process.argv[1]?.includes("venta-moto-receipt")) {
  const sample: VentaMotoRow = {
    id: "00000000-0000-4000-8000-000000000001",
    bikeId: 1,
    modelo: "AKT",
    color: "Rojo",
    placa: "ABC12D",
    chasis: "CH123",
    clienteNombre: "Juan Pérez",
    clienteCedula: "1234567890",
    clienteCelular: "3001234567",
    clienteTipoDocumento: "cc",
    clienteDireccion: "Calle 1 #2-3",
    clienteCorreo: "juan@example.com",
    clienteFotoUrl: null,
    cuotaInicial: 500000,
    valorVenta: 5_000_000,
    montoPagado: 2_000_000,
    medioPago: "efectivo",
    recargoDatafono: 0,
    notas: null,
    createdAt: new Date().toISOString(),
    entregadaAt: null,
  };
  const mixtoSample: VentaMotoRow = {
    ...sample,
    valorVenta: 5_099_000,
    montoPagado: 5_099_000,
    medioPago: "datafono",
    recargoDatafono: 173_700,
    notas: "Pago mixto: efectivo=1625000; datafono=3474000",
  };
  Promise.all([
    buildVentaMotoReceiptHtml(sample, "http://localhost:3000"),
    buildVentaMotoReceiptHtml(mixtoSample, "http://localhost:3000"),
  ]).then(([html, mixtoHtml]) => {
    if (!html.includes("Juan Pérez") || !html.includes("Saldo")) {
      throw new Error("buildVentaMotoReceiptHtml sample failed");
    }
    if (!html.includes("Placa ABC12D") || !html.includes("class=\"placa\"")) {
      throw new Error("buildVentaMotoReceiptHtml missing placa in title");
    }
    if (!html.includes("<img") || !html.includes("beralogo.jpg")) {
      throw new Error("buildVentaMotoReceiptHtml missing logos");
    }
    if (html.includes("80mm auto")) {
      throw new Error("invalid @page must stay removed");
    }
    if (
      !mixtoHtml.includes("Medio · Efectivo") ||
      !mixtoHtml.includes("Medio · Datáfono") ||
      !mixtoHtml.includes("(3,474,000)") ||
      mixtoHtml.includes("(5,099,000)")
    ) {
      throw new Error("buildVentaMotoReceiptHtml mixto desglose failed");
    }
  });
}
