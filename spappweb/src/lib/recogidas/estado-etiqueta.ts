import {
  GARAJE_ESTADO_LABELS,
  RECOGIDA_ACTUALIDAD_LABELS,
  type GarajeMotoRow,
} from "@/lib/pipeline/types";

/**
 * La unidad sigue recogida aunque el inventario diga devuelta o vendida.
 * Manda el contrato, la cola de recogida, o que siga en una sede.
 */
export function recogidaSigueVigente(
  m: Pick<
    GarajeMotoRow,
    "estado" | "parqueadero_id" | "comprador_nombre"
  > &
    Partial<
      Pick<GarajeMotoRow, "estado_fisico" | "cola_estado" | "compra_estado">
    >,
): boolean {
  if (m.estado === "baja" || m.estado === "retenida") return false;
  if (m.estado === "vendida" && m.comprador_nombre) return false;
  if (m.estado === "vendida" && m.compra_estado === "cancelada") return false;
  const fisicaRecogida =
    m.estado_fisico === "recogida" || m.cola_estado === "recogida";
  if (m.estado === "devuelta" && (fisicaRecogida || m.parqueadero_id != null)) {
    return true;
  }
  if (
    m.estado === "vendida" &&
    fisicaRecogida &&
    m.compra_estado === "entregada"
  ) {
    return true;
  }
  return false;
}

export function etiquetaEstadoInventario(
  m: Pick<
    GarajeMotoRow,
    "estado" | "actualidad" | "parqueadero_id" | "comprador_nombre"
  > &
    Partial<
      Pick<GarajeMotoRow, "estado_fisico" | "cola_estado" | "compra_estado">
    >,
): string {
  if (recogidaSigueVigente(m)) return "Retenida · Recogida";
  const base = GARAJE_ESTADO_LABELS[m.estado];
  if (m.estado === "retenida" && m.actualidad) {
    return `${base} · ${RECOGIDA_ACTUALIDAD_LABELS[m.actualidad]}`;
  }
  return base;
}

/** Estado comercial o físico de la compra. Cancelada no se disfraza de Activo. */
export function etiquetaEstadoCompra(
  estado: string | null | undefined,
  estadoFisico: string | null | undefined,
): string {
  const comercial = String(estado ?? "").trim().toLowerCase();
  if (comercial === "cancelada") return "Cancelada";
  if (comercial === "lista_retiro") return "Lista de retiro";
  if (comercial === "saldada") return "Saldada";
  const e = String(estadoFisico ?? "").trim().toLowerCase();
  if (!e || e === "activa") return "Activo";
  if (e === "recogida") return "Recogida";
  if (e === "en_patio") return "En patio";
  if (e === "robada") return "Robada";
  if (e === "en_transito") return "En tránsito";
  return estadoFisico?.trim() || estado?.trim() || "Activo";
}

/**
 * En el buscador manda el contrato o la compra.
 * El balde del inventario (En calle) solo aplica si no hay estado de origen.
 */
export function etiquetaEstadoReal(
  m: Pick<
    GarajeMotoRow,
    | "estado"
    | "actualidad"
    | "parqueadero_id"
    | "comprador_nombre"
    | "compra_estado"
    | "estado_fisico"
  > &
    Partial<Pick<GarajeMotoRow, "cola_estado">>,
  estadoFuente?: string | null,
): string {
  const fuente = estadoFuente?.trim();
  if (fuente) return fuente;
  if (m.compra_estado) {
    return etiquetaEstadoCompra(m.compra_estado, m.estado_fisico);
  }
  return etiquetaEstadoInventario(m);
}
