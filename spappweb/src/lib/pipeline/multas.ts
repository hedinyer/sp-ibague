import type { MultaPendienteResumen, TarifaPagadaRow } from "@/lib/pipeline/types";

export function saldoPendiente(
  montoEsperado: number,
  montoPagado: number | null | undefined,
): number {
  return Math.max(0, montoEsperado - (montoPagado ?? 0));
}

export function isMultaPendiente(
  tarifa: Pick<
    TarifaPagadaRow,
    "tipo" | "estado" | "monto_esperado" | "monto_pagado"
  >,
): boolean {
  if (tarifa.tipo !== "multa") return false;
  if (tarifa.estado === "pagada" || tarifa.estado === "refinanciada") {
    return false;
  }
  return saldoPendiente(tarifa.monto_esperado, tarifa.monto_pagado) > 0;
}

export function toMultaPendiente(
  tarifa: Pick<
    TarifaPagadaRow,
    "id" | "tipo" | "estado" | "monto_esperado" | "monto_pagado" | "motivo"
  >,
): MultaPendienteResumen | null {
  if (!isMultaPendiente(tarifa)) return null;
  const motivo = tarifa.motivo?.trim() || null;
  return {
    id: tarifa.id,
    monto: saldoPendiente(tarifa.monto_esperado, tarifa.monto_pagado),
    motivo,
  };
}

export function listMultasPendientes(
  tarifas: TarifaPagadaRow[],
): MultaPendienteResumen[] {
  const out: MultaPendienteResumen[] = [];
  for (const tarifa of tarifas) {
    const multa = toMultaPendiente(tarifa);
    if (multa) out.push(multa);
  }
  return out;
}

export function montoMultasPendientes(
  multas: { monto: number }[] | null | undefined,
): number {
  if (!multas?.length) return 0;
  return multas.reduce((sum, multa) => sum + multa.monto, 0);
}

export function tieneMultaPendiente(input: {
  multasPendientes?: { monto: number }[] | null;
}): boolean {
  return montoMultasPendientes(input.multasPendientes) > 0;
}

export type CargoAplicacion = {
  id: string;
  tipo: "cuota" | "multa";
  saldo: number;
};

/** Multa primero, luego el cargo objetivo, luego el resto en el orden dado. */
export function ordenCargosParaPago(
  cargos: CargoAplicacion[],
  objetivoId?: string | null,
): CargoAplicacion[] {
  const pendientes = cargos.filter((c) => c.saldo > 0);
  const multas = pendientes.filter((c) => c.tipo === "multa");
  const cuotas = pendientes.filter((c) => c.tipo !== "multa");
  if (!objetivoId) return [...multas, ...cuotas];
  const objetivo = cuotas.find((c) => c.id === objetivoId);
  const otras = cuotas.filter((c) => c.id !== objetivoId);
  return objetivo ? [...multas, objetivo, ...otras] : [...multas, ...cuotas];
}

export function aplicarMontoACargos(
  cargos: CargoAplicacion[],
  monto: number,
  objetivoId?: string | null,
): { id: string; aplicado: number }[] {
  let restante = Math.max(0, monto);
  const aplicados: { id: string; aplicado: number }[] = [];
  for (const cargo of ordenCargosParaPago(cargos, objetivoId)) {
    if (restante <= 0) break;
    const aplicado = Math.min(restante, cargo.saldo);
    if (aplicado <= 0) continue;
    aplicados.push({ id: cargo.id, aplicado });
    restante -= aplicado;
  }
  return aplicados;
}
