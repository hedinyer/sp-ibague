/**
 * Fuente de la recogida. SP Ibagué opera solo con inventario local; el valor
 * interno "bga" se conserva por compatibilidad con la columna `fuente` en BD.
 */
export type RecogidaFuente = "bga";

export const RECOGIDA_FUENTE_LABELS: Record<RecogidaFuente, string> = {
  bga: "Ibagué",
};
