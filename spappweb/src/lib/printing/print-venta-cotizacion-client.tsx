"use client";

import { toast } from "sonner";
import type {
  CotizacionCliente,
  VentaCartLine,
} from "@/lib/printing/venta-cotizacion-pdf";
import { formatCop } from "@/lib/utils/format";
import { vigenciaLabelISO } from "@/lib/cotizacion/format";

export type { VentaCartLine, CotizacionCliente };

export function cartTotal(lines: VentaCartLine[]): number {
  return lines.reduce(
    (sum, line) => sum + line.precioUnitario * line.cantidad,
    0,
  );
}

function folioHoy(): string {
  const d = new Date();
  const y = d.getFullYear().toString().slice(-2);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const r = Math.floor(Math.random() * 900 + 100);
  return `COT-${y}${m}${day}-${r}`;
}

function vigenciaLabel(dias = 5): string {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  return new Intl.DateTimeFormat("es-CO", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(d);
}

export function buildCotizacionText(
  lines: VentaCartLine[],
  cliente?: CotizacionCliente,
): string {
  const total = cartTotal(lines);
  const nombre = cliente?.nombre?.trim() || "cliente";
  const header = `Hola ${nombre}, te enviamos tu cotización personalizada de Soluciones Pinilla · Bera.\n\nPrecios vigentes por tiempo limitado — confirma pronto para asegurar stock y cupo en taller.\n`;
  const items = lines
    .map((line) => {
      const tag =
        line.tipo === "servicio" || line.tipo === "mano_obra"
          ? "Servicio"
          : "Repuesto";
      return `• [${tag}] ${line.nombre} — ${line.cantidad} × ${formatCop(line.precioUnitario)} = ${formatCop(line.precioUnitario * line.cantidad)}`;
    })
    .join("\n");
  return `${header}\n${items}\n\nTotal: ${formatCop(total)}\n\n¿La aprobamos y agendamos? Responde este mensaje.`;
}

export type BuildCotizacionPdfOpts = {
  lines: VentaCartLine[];
  cliente?: CotizacionCliente;
  mensajeCierre?: string;
  vigenciaDias?: number;
  /** Número de serie de la cotización guardada (COT-000042). */
  folio?: string;
  /** Vigencia ya calculada y guardada (YYYY-MM-DD) para reimprimir igual. */
  vigenciaHastaISO?: string;
};

export async function buildVentaCotizacionPdfBlob(
  linesOrOpts: VentaCartLine[] | BuildCotizacionPdfOpts,
): Promise<Blob> {
  const opts: BuildCotizacionPdfOpts = Array.isArray(linesOrOpts)
    ? { lines: linesOrOpts }
    : linesOrOpts;
  const { lines, mensajeCierre, vigenciaDias = 5 } = opts;
  const cliente: CotizacionCliente = opts.cliente ?? { nombre: "Cliente" };
  const vigenciaHasta = opts.vigenciaHastaISO
    ? vigenciaLabelISO(opts.vigenciaHastaISO)
    : vigenciaLabel(vigenciaDias);

  const total = cartTotal(lines);
  const fecha = new Intl.DateTimeFormat("es-CO", {
    dateStyle: "long",
    timeStyle: "short",
  }).format(new Date());
  const origin =
    typeof window !== "undefined" ? window.location.origin : "";
  const [{ pdf }, { VentaCotizacionPdfDoc }] = await Promise.all([
    import("@react-pdf/renderer"),
    import("@/lib/printing/venta-cotizacion-pdf"),
  ]);
  const doc = (
    <VentaCotizacionPdfDoc
      lines={lines}
      total={total}
      fecha={fecha}
      vigenciaHasta={vigenciaHasta}
      cliente={cliente}
      logoBeraUrl={`${origin}/beralogo.jpg`}
      logoSolucionesUrl={`${origin}/solucionespinillalogo.jpeg`}
      folio={opts.folio || folioHoy()}
      mensajeCierre={mensajeCierre}
    />
  );
  return pdf(doc).toBlob();
}

function downloadPdf(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function downloadCotizacionPdf(
  opts: BuildCotizacionPdfOpts,
): Promise<void> {
  if (opts.lines.length === 0) {
    throw new Error("Agrega al menos un ítem a la cotización.");
  }
  const blob = await buildVentaCotizacionPdfBlob(opts);
  const slug = (opts.cliente?.nombre || "cliente")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .slice(0, 24);
  downloadPdf(
    blob,
    `cotizacion-${slug}-${new Date().toISOString().slice(0, 10)}.pdf`,
  );
}

export async function shareCotizacionWhatsApp(
  linesOrOpts: VentaCartLine[] | BuildCotizacionPdfOpts,
  celularArg?: string,
): Promise<void> {
  const opts: BuildCotizacionPdfOpts = Array.isArray(linesOrOpts)
    ? { lines: linesOrOpts, cliente: { nombre: "Cliente", celular: celularArg } }
    : {
        ...linesOrOpts,
        cliente: {
          nombre: linesOrOpts.cliente?.nombre || "Cliente",
          celular: linesOrOpts.cliente?.celular || celularArg,
          cedula: linesOrOpts.cliente?.cedula,
          placa: linesOrOpts.cliente?.placa,
          modelo: linesOrOpts.cliente?.modelo,
        },
      };

  if (opts.lines.length === 0) {
    throw new Error("La cotización está vacía.");
  }

  const celular = opts.cliente?.celular ?? "";
  const digits = celular.replace(/\D/g, "");
  if (digits.length < 10) {
    throw new Error("Ingresa un celular válido (mínimo 10 dígitos).");
  }

  const blob = await buildVentaCotizacionPdfBlob(opts);
  const text = buildCotizacionText(opts.lines, opts.cliente);
  const filename = `cotizacion-${new Date().toISOString().slice(0, 10)}.pdf`;
  const file = new File([blob], filename, { type: "application/pdf" });
  const waUrl = `https://wa.me/57${digits}?text=${encodeURIComponent(text)}`;

  // ponytail: en celular wa.me abre el chat del cliente; share() no elige número
  if (
    typeof window !== "undefined" &&
    window.matchMedia("(pointer: coarse)").matches
  ) {
    window.location.assign(waUrl);
    return;
  }

  if (navigator.canShare?.({ files: [file], text })) {
    await navigator.share({ files: [file], text });
    return;
  }

  downloadPdf(blob, filename);
  window.open(waUrl, "_blank", "noopener,noreferrer");
  toast.info("Adjunta el PDF descargado en WhatsApp.");
}
