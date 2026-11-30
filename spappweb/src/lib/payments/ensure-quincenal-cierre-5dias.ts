import type { SupabaseClient } from "@supabase/supabase-js";
import type { FrecuenciaPago } from "../pipeline/types";

/** Periodos base del año comercial + días que faltan para 365. */
const CIERRE_ANIO: Record<
  FrecuenciaPago,
  { periodos: number; diasIntervalo: number; diasCierre: number } | null
> = {
  diario: null, // 365×1 ya completa el año
  semanal: { periodos: 52, diasIntervalo: 7, diasCierre: 1 }, // 364 + 1
  quincenal: { periodos: 24, diasIntervalo: 15, diasCierre: 5 }, // 360 + 5
  mensual: { periodos: 12, diasIntervalo: 30, diasCierre: 5 }, // 360 + 5
};

export function cierreAnioConfig(frecuencia: FrecuenciaPago) {
  return CIERRE_ANIO[frecuencia];
}

/** Monto de la cuota final que completa 365 días. */
export function montoCuotaCierreAnio(
  montoCuotaPeriodo: number,
  frecuencia: FrecuenciaPago,
): number {
  const cfg = CIERRE_ANIO[frecuencia];
  if (!cfg || cfg.diasCierre <= 0) return 0;
  return Math.max(
    1,
    Math.round((montoCuotaPeriodo * cfg.diasCierre) / cfg.diasIntervalo),
  );
}

/** @deprecated usar montoCuotaCierreAnio(..., "quincenal") */
export function montoCuotaCierre5Dias(montoCuotaPeriodo: number): number {
  return montoCuotaCierreAnio(montoCuotaPeriodo, "quincenal");
}

/**
 * Completa 365 días en el talonario (cualquier modelo).
 * - semanal: #53 de 1 día
 * - quincenal: #25 de 5 días
 * - mensual: #13 de 5 días
 * Idempotente. No toca diario.
 */
export async function ensureCierreAnio365(
  supabase: SupabaseClient,
  compraId: string,
): Promise<{ added: boolean; frecuencia?: FrecuenciaPago }> {
  const { data: compra, error } = await supabase
    .from("user_moto_compra")
    .select("id, user_id, frecuencia_pago, monto_cuota_periodo, estado")
    .eq("id", compraId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!compra) return { added: false };

  const frecuencia = compra.frecuencia_pago as FrecuenciaPago;
  const cfg = CIERRE_ANIO[frecuencia];
  if (!cfg) return { added: false };

  if (compra.estado !== "lista_retiro" && compra.estado !== "entregada") {
    return { added: false, frecuencia };
  }

  const { data: cuotas, error: te } = await supabase
    .from("tarifas_pagadas")
    .select("numero_periodo, fecha_vencimiento")
    .eq("user_moto_compra_id", compraId)
    .eq("tipo", "cuota")
    .order("numero_periodo");
  if (te) throw new Error(te.message);

  if (!cuotas?.length) return { added: false, frecuencia };

  const cierreNum = cfg.periodos + 1;
  if (cuotas.some((t) => t.numero_periodo === cierreNum)) {
    return { added: false, frecuencia };
  }

  const lastBase = cuotas.find((t) => t.numero_periodo === cfg.periodos);
  if (!lastBase?.fecha_vencimiento) return { added: false, frecuencia };

  const lastDate = new Date(`${lastBase.fecha_vencimiento}T12:00:00Z`);
  lastDate.setUTCDate(lastDate.getUTCDate() + cfg.diasIntervalo);
  const fechaCierre = lastDate.toISOString().slice(0, 10);
  const monto = montoCuotaCierreAnio(
    Number(compra.monto_cuota_periodo ?? 0),
    frecuencia,
  );
  if (monto <= 0) return { added: false, frecuencia };

  const { error: ie } = await supabase.from("tarifas_pagadas").insert({
    user_moto_compra_id: compra.id,
    user_id: compra.user_id,
    numero_periodo: cierreNum,
    fecha_vencimiento: fechaCierre,
    monto_esperado: monto,
    estado: "pendiente",
    notas: `Cuota final ${cfg.diasCierre} día${cfg.diasCierre === 1 ? "" : "s"} (completa 365)`,
    tipo: "cuota",
  });
  if (ie) throw new Error(ie.message);
  return { added: true, frecuencia };
}

/** Alias: mismo cierre, nombre histórico del fix SBR/quincenal. */
export async function ensureQuincenalCierre5Dias(
  supabase: SupabaseClient,
  compraId: string,
): Promise<{ added: boolean }> {
  const r = await ensureCierreAnio365(supabase, compraId);
  return { added: r.added };
}

/** ponytail: runnable check */
export function ensureQuincenalCierre5DiasSelfCheck(): void {
  if (montoCuotaCierre5Dias(630_000) !== 210_000) {
    throw new Error("montoCuotaCierre5Dias 630000→210000");
  }
  if (montoCuotaCierre5Dias(15_000) !== 5_000) {
    throw new Error("montoCuotaCierre5Dias 15000→5000");
  }
  if (montoCuotaCierreAnio(420_000, "semanal") !== 60_000) {
    throw new Error("montoCuotaCierreAnio semanal 420000→60000");
  }
  if (montoCuotaCierreAnio(900_000, "mensual") !== 150_000) {
    throw new Error("montoCuotaCierreAnio mensual 900000→150000");
  }
  if (montoCuotaCierreAnio(50_000, "diario") !== 0) {
    throw new Error("montoCuotaCierreAnio diario sin cierre");
  }
  if (!cierreAnioConfig("quincenal") || cierreAnioConfig("diario")) {
    throw new Error("cierreAnioConfig quincenal/diario");
  }
}
