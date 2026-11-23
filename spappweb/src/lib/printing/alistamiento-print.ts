import { printHtmlInApp } from "@/lib/printing/print-html-in-app";
import { formatCop } from "@/lib/utils/format";

export type AlistamientoHoja = {
  placa: string | null;
  modelo: string | null;
  color: string | null;
  mecanico: string | null;
  creadoPor: string | null;
  creadoAt: string;
  totalCosto: number;
  totalVenta: number;
  totalManoObra: number;
  items: Array<{
    tipo: "producto" | "mano_obra";
    nombre: string;
    cantidad: number;
  }>;
};

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fechaLabel(iso: string): string {
  const d = new Date(iso);
  const fecha = Number.isNaN(d.getTime()) ? new Date() : d;
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Bogota",
  }).format(fecha);
}

export function buildAlistamientoHtml(hoja: AlistamientoHoja): string {
  const moto = [
    hoja.placa?.trim() ? `Placa ${hoja.placa.trim()}` : "Sin placa",
    hoja.modelo?.trim() || null,
    hoja.color?.trim() || null,
  ]
    .filter(Boolean)
    .join(" · ");

  const filas = hoja.items
    .map((item) => {
      const nombre =
        item.cantidad > 1 ? `${item.nombre} ×${item.cantidad}` : item.nombre;
      const extra = item.tipo === "mano_obra" ? "Mano de obra" : "";
      return `<li><span class="circulo"></span><span><span class="nombre">${esc(nombre)}</span>${extra ? `<span class="extra">${esc(extra)}</span>` : ""}</span></li>`;
    })
    .join("");

  const quien = [hoja.creadoPor?.trim() || null, fechaLabel(hoja.creadoAt)]
    .filter(Boolean)
    .join(" · ");

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Alistamiento ${esc(hoja.placa?.trim() || "")}</title>
<style>
@media print { body { margin: 0; } }
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
  font-size: 14px;
  max-width: 180mm;
  margin: 12px auto;
  padding: 16px;
  color: #111;
  line-height: 1.35;
}
h1 { font-size: 18px; font-weight: 650; }
.meta { margin-top: 4px; }
.quien { margin-top: 2px; color: #444; font-size: 12px; }
ul { list-style: none; margin-top: 16px; }
li {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 36px;
  border-bottom: 1px solid #ddd;
  padding: 6px 0;
}
.circulo {
  width: 22px;
  height: 22px;
  border: 2px solid #111;
  border-radius: 50%;
  flex: 0 0 22px;
}
.nombre { display: block; }
.extra { display: block; font-size: 12px; color: #444; }
.totales { margin-top: 16px; font-size: 13px; }
.ayuda { margin-top: 14px; font-size: 12px; color: #444; }
</style></head><body>
<h1>Alistamiento</h1>
<p class="meta">${esc(moto)}</p>
<p class="meta">Mecánico ${esc(hoja.mecanico?.trim() || "—")}</p>
<p class="quien">${esc(quien)}</p>
<ul>${filas}</ul>
<p class="totales">Costo ${esc(formatCop(hoja.totalCosto))} · Venta ${esc(formatCop(hoja.totalVenta))} · Mano de obra ${esc(formatCop(hoja.totalManoObra))}</p>
<p class="ayuda">Marca cada círculo cuando la pieza quede puesta.</p>
</body></html>`;
}

export function imprimirAlistamiento(hoja: AlistamientoHoja): Promise<void> {
  return printHtmlInApp(buildAlistamientoHtml(hoja));
}
