import type { TarifaProductoCreditoRow } from "@/lib/pipeline/types";

export type PazSalvoProductoCredito = {
  clienteNombre: string;
  clienteCedula: string;
  productoNombre: string;
  cantidad: number;
  placa: string | null;
  periodos: number;
  totalPagado: number;
  cuotaDiaria: number;
  fechaInicio: string | null;
  fechaFin: string | null;
  emitidoAt: string;
};

export function talonarioProductoCompleto(
  tarifas: Pick<TarifaProductoCreditoRow, "estado">[],
): boolean {
  return tarifas.length > 0 && tarifas.every((t) => t.estado === "pagada");
}

export function buildPazSalvoProductoCredito(input: {
  clienteNombre: string;
  clienteCedula: string;
  productoNombre: string;
  cantidad: number;
  placa?: string | null;
  cuotaDiaria: number;
  tarifas: Pick<
    TarifaProductoCreditoRow,
    "estado" | "numero_periodo" | "fecha_vencimiento" | "monto_esperado" | "monto_pagado"
  >[];
  emitidoAt?: string;
}): PazSalvoProductoCredito {
  if (!talonarioProductoCompleto(input.tarifas)) {
    throw new Error("El producto aún tiene cuotas pendientes.");
  }
  const sorted = [...input.tarifas].sort(
    (a, b) => a.numero_periodo - b.numero_periodo,
  );
  const totalPagado = sorted.reduce((sum, t) => {
    const pagado =
      t.monto_pagado != null && t.monto_pagado > 0
        ? t.monto_pagado
        : t.monto_esperado;
    return sum + pagado;
  }, 0);
  return {
    clienteNombre: input.clienteNombre.trim() || "Cliente",
    clienteCedula: input.clienteCedula.trim(),
    productoNombre: input.productoNombre.trim() || "Producto a crédito",
    cantidad: Math.max(1, input.cantidad),
    placa: input.placa?.trim() || null,
    periodos: sorted.length,
    totalPagado,
    cuotaDiaria: input.cuotaDiaria,
    fechaInicio: sorted[0]?.fecha_vencimiento ?? null,
    fechaFin: sorted[sorted.length - 1]?.fecha_vencimiento ?? null,
    emitidoAt: input.emitidoAt ?? new Date().toISOString(),
  };
}
