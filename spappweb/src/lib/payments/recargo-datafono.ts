/** Recargo 5% por cobro con Datáfono (tarjeta). No abona al saldo. */

export const RECARGO_DATAFONO_PCT = 0.05;

export function esMedioDatafono(
  medio: string | null | undefined,
): boolean {
  return (medio ?? "").trim().toLowerCase() === "datafono";
}

/** Pesos enteros; base negativa o NaN → 0. */
export function calcularRecargoDatafono(basePesos: number): number {
  const base = Number(basePesos);
  if (!Number.isFinite(base) || base <= 0) return 0;
  return Math.round(base * RECARGO_DATAFONO_PCT);
}

export function totalConRecargoDatafono(basePesos: number): number {
  const base = Number(basePesos);
  if (!Number.isFinite(base) || base <= 0) return 0;
  return Math.round(base) + calcularRecargoDatafono(base);
}

/** Recalcular en server: 0 si el medio no es datáfono. */
export function recargoDatafonoParaMedio(
  medio: string | null | undefined,
  basePesos: number,
): number {
  if (!esMedioDatafono(medio)) return 0;
  return calcularRecargoDatafono(basePesos);
}

/** Label de cuadre/recibo, p.ej. INTERES POR PAGO CON TARJETA DE CREDITO 5% (5,300,000) */
export function interesDatafonoLabel(basePesos: number): string {
  const base = Math.max(0, Math.round(Number(basePesos) || 0));
  const formatted = base.toLocaleString("en-US");
  return `INTERES POR PAGO CON TARJETA DE CREDITO 5% (${formatted})`;
}
