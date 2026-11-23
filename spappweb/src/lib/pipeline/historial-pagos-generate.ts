import "server-only";

import { getClientPipeline } from "@/lib/pipeline/queries";
import { buildInformeHistorial } from "@/lib/pipeline/historial-pagos-informe";
import { renderHistorialPagosPdf } from "@/lib/pipeline/historial-pagos-pdf";

const MAX_IMAGE_BYTES = 3_500_000;

function slug(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

function mimeFromBytes(buf: Uint8Array, fallback: string): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return "image/png";
  }
  if (fallback === "image/jpeg" || fallback === "image/jpg" || fallback === "image/png") {
    return fallback === "image/jpg" ? "image/jpeg" : fallback;
  }
  return null;
}

async function fetchImageDataUri(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_IMAGE_BYTES) return null;
    const header = res.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
    const mime = mimeFromBytes(buf, header);
    if (!mime) return null;
    return `data:${mime};base64,${Buffer.from(buf).toString("base64")}`;
  } catch {
    return null;
  }
}

async function attachComprobantes<T extends { comprobanteUrl: string | null; imageDataUri: string | null }>(
  pagos: T[],
): Promise<T[]> {
  const out = [...pagos];
  const chunk = 6;
  for (let i = 0; i < out.length; i += chunk) {
    const slice = out.slice(i, i + chunk);
    const images = await Promise.all(
      slice.map((pago) =>
        pago.comprobanteUrl ? fetchImageDataUri(pago.comprobanteUrl) : Promise.resolve(null),
      ),
    );
    images.forEach((uri, j) => {
      out[i + j] = { ...out[i + j], imageDataUri: uri };
    });
  }
  return out;
}

export async function generateHistorialPagosPdf(userId: number): Promise<{
  buffer: Buffer;
  filename: string;
}> {
  const pipeline = await getClientPipeline(userId);
  if (!pipeline) {
    throw new Error("Cliente no encontrado.");
  }
  const informe = buildInformeHistorial(pipeline);
  informe.pagos = await attachComprobantes(informe.pagos);
  const buffer = await renderHistorialPagosPdf(informe);
  const who = slug(pipeline.compra?.placa || pipeline.user.user || String(userId));
  return {
    buffer,
    filename: `historial-pagos-${who}.pdf`,
  };
}
