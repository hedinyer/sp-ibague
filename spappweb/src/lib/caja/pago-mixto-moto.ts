/** Notas de venta moto con efectivo + datáfono en el mismo cobro. */
const MIXTO_RE =
  /Pago mixto:\s*efectivo\s*=\s*(\d+)\s*;\s*datafono\s*=\s*(\d+)/i;

export type PagoMixtoMoto = {
  efectivo: number;
  datafono: number;
};

export function parsePagoMixtoMoto(
  notas: string | null | undefined,
): PagoMixtoMoto | null {
  if (!notas) return null;
  const m = MIXTO_RE.exec(notas);
  if (!m) return null;
  const efectivo = Number(m[1]);
  const datafono = Number(m[2]);
  if (
    !Number.isFinite(efectivo) ||
    !Number.isFinite(datafono) ||
    efectivo < 0 ||
    datafono < 0 ||
    efectivo + datafono <= 0
  ) {
    return null;
  }
  return { efectivo, datafono };
}

export function formatPagoMixtoMotoNota(mixto: PagoMixtoMoto): string {
  return `Pago mixto: efectivo=${Math.round(mixto.efectivo)}; datafono=${Math.round(mixto.datafono)}`;
}
