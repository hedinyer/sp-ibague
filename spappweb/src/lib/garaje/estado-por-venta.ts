import type { GarajeMotoEstado } from "@/lib/pipeline/types";

export type CanalVentaMoto = "credito" | "contado";

/** Estado de inventario en garaje tras vender la unidad. */
export function estadoGarajeTrasVenta(
  canal: CanalVentaMoto,
): Extract<GarajeMotoEstado, "en_calle" | "vendida"> {
  return canal === "credito" ? "en_calle" : "vendida";
}
