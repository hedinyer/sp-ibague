export const CAJA_MEDIO_EGRESO_VALUES = ["efectivo", "nequi", "davivienda"] as const;

export type CajaMedioEgreso = (typeof CAJA_MEDIO_EGRESO_VALUES)[number];

export const CAJA_MEDIO_EGRESO_LABELS: Record<CajaMedioEgreso, string> = {
  efectivo: "Efectivo",
  nequi: "Nequi",
  davivienda: "Davivienda / Daviplata",
};

export function classifyMedioPago(
  medio: string | null,
): "efectivo" | "nequi" | "davivienda" | "otro" {
  if (!medio || medio === "efectivo") return "efectivo";
  if (medio === "davivienda") return "davivienda";
  if (medio.startsWith("nequi")) return "nequi";
  // bancolombia, datáfono y demás: no son efectivo físico del cajón
  return "otro";
}

/** Solo billetes/monedas: lo que debe cuadrar en la caja. */
export function isEfectivoFisico(medio: string | null | undefined): boolean {
  return classifyMedioPago(medio ?? null) === "efectivo";
}
