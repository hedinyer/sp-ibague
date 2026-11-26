import type { SupabaseClient } from "@supabase/supabase-js";

/** Monto de la cuota final de 5 días (cuota quincenal × 5/15). */
export function montoCuotaCierre5Dias(montoCuotaPeriodo: number): number {
  return Math.max(1, Math.round((montoCuotaPeriodo * 5) / 15));
}

/**
 * Quincenal: 24×15=360. Asegura cuota #25 de 5 días para completar 365.
 * Idempotente. No toca diarios/semanales/mensuales.
 */
export async function ensureQuincenalCierre5Dias(
  supabase: SupabaseClient,
  compraId: string,
): Promise<{ added: boolean }> {
  const { data: compra, error } = await supabase
    .from("user_moto_compra")
    .select("id, user_id, frecuencia_pago, monto_cuota_periodo, estado")
    .eq("id", compraId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!compra || compra.frecuencia_pago !== "quincenal") {
    return { added: false };
  }
  if (
    compra.estado !== "lista_retiro" &&
    compra.estado !== "entregada"
  ) {
    return { added: false };
  }

  const { data: cuotas, error: te } = await supabase
    .from("tarifas_pagadas")
    .select("numero_periodo, fecha_vencimiento")
    .eq("user_moto_compra_id", compraId)
    .eq("tipo", "cuota")
    .order("numero_periodo");
  if (te) throw new Error(te.message);

  if (!cuotas?.length) return { added: false };
  if (cuotas.some((t) => t.numero_periodo === 25)) {
    return { added: false };
  }

  // Solo si ya están las 24 normales (o al menos la #24).
  const last24 = cuotas.find((t) => t.numero_periodo === 24);
  if (!last24?.fecha_vencimiento) return { added: false };

  const lastDate = new Date(`${last24.fecha_vencimiento}T12:00:00Z`);
  lastDate.setUTCDate(lastDate.getUTCDate() + 15);
  const fecha25 = lastDate.toISOString().slice(0, 10);
  const monto = montoCuotaCierre5Dias(Number(compra.monto_cuota_periodo ?? 0));

  const { error: ie } = await supabase.from("tarifas_pagadas").insert({
    user_moto_compra_id: compra.id,
    user_id: compra.user_id,
    numero_periodo: 25,
    fecha_vencimiento: fecha25,
    monto_esperado: monto,
    estado: "pendiente",
    notas: "Cuota final 5 días (completa 365)",
    tipo: "cuota",
  });
  if (ie) throw new Error(ie.message);
  return { added: true };
}

/** ponytail: runnable check */
export function ensureQuincenalCierre5DiasSelfCheck(): void {
  if (montoCuotaCierre5Dias(630_000) !== 210_000) {
    throw new Error("montoCuotaCierre5Dias 630000→210000");
  }
  if (montoCuotaCierre5Dias(15_000) !== 5_000) {
    throw new Error("montoCuotaCierre5Dias 15000→5000");
  }
}
