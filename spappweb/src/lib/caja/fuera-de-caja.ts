export type FueraDeCajaKind = "pago" | "venta";

/**
 * Cobros en efectivo registrados que no están en el cajón (ajuste manual).
 * Vacío por defecto en SP Ibagué.
 */
export const EFECTIVO_FUERA_DE_CAJA: {
  kind: FueraDeCajaKind;
  id: string;
  monto: number;
}[] = [];

export function quedaEnCaja(kind: FueraDeCajaKind, id: string): boolean {
  return !EFECTIVO_FUERA_DE_CAJA.some((row) => row.kind === kind && row.id === id);
}
