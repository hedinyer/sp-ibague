export function formatCop(amount: number): string {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Parsea un monto COP desde input libre.
 * Vacío / solo símbolos → undefined (no 0): Number("") === 0 rompería
 * `parseCopInput(x) ?? total` al facturar dejando el campo vacío.
 */
export function parseCopInput(raw: string): number | undefined {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return undefined;
  const n = Number(digits);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}
