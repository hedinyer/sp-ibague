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

/**
 * Total cobrado al cliente = lo que abona al saldo + el recargo YA guardado.
 * No recalcula el 5% sobre el monto pagado (rompe pagos mixtos efectivo+datáfono).
 */
export function totalCobradoConRecargoGuardado(
  montoPagado: number,
  recargoGuardado: number,
): number {
  const base = Math.max(0, Math.round(Number(montoPagado) || 0));
  const recargo = Math.max(0, Math.round(Number(recargoGuardado) || 0));
  return base + recargo;
}

/** Inversa del 5%: base datáfono a partir del recargo persistido. */
export function baseDesdeRecargoDatafono(recargoGuardado: number): number {
  const recargo = Math.max(0, Math.round(Number(recargoGuardado) || 0));
  if (recargo <= 0) return 0;
  return Math.round(recargo / RECARGO_DATAFONO_PCT);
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
