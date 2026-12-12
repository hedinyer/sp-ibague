import type { SupabaseClient } from "@supabase/supabase-js";

/** Estado de una cuota tras sumar aplicaciones restantes. */
export function estadoTrasAplicaciones(input: {
  sumAplicado: number;
  montoEsperado: number;
  fechaVencimiento: string;
  hoyBogota: string;
}): "pagada" | "vencida" | "pendiente" {
  if (input.sumAplicado >= input.montoEsperado) return "pagada";
  return String(input.fechaVencimiento) <= input.hoyBogota
    ? "vencida"
    : "pendiente";
}

/**
 * Tras borrar un pago de renting, reaplica los `contexto_pago = tarifa`
 * restantes de más viejo a más nuevo para no dejar cuotas pagadas con
 * huecos vencidos en el medio.
 *
 * Ignora `tarifa_objetivo_id` (lo limpia) para forzar orden consecutivo.
 * Deja intactas las aplicaciones de `cuota_adelantada` / otros contextos.
 */
export async function recompactarPagosTarifaCompra(
  supabase: SupabaseClient,
  compraId: string,
): Promise<void> {
  const { data: pagos, error: pagosError } = await supabase
    .from("pagos")
    .select("id")
    .eq("user_moto_compra_id", compraId)
    .eq("estado", "confirmado")
    .eq("contexto_pago", "tarifa")
    .order("confirmado_at", { ascending: true });

  if (pagosError) throw new Error(pagosError.message);
  if (!pagos?.length) return;

  const pagoIds = pagos.map((p) => p.id as string);

  const { data: appsBefore, error: appsBeforeError } = await supabase
    .from("pago_tarifa_aplicaciones")
    .select("tarifa_id")
    .in("pago_id", pagoIds);

  if (appsBeforeError) throw new Error(appsBeforeError.message);

  const affectedTarifaIds = [
    ...new Set(
      (appsBefore ?? [])
        .map((a) => a.tarifa_id as string)
        .filter(Boolean),
    ),
  ];

  const { error: delAppsError } = await supabase
    .from("pago_tarifa_aplicaciones")
    .delete()
    .in("pago_id", pagoIds);

  if (delAppsError) throw new Error(delAppsError.message);

  // ponytail: sin objetivo, aplicar_pago_confirmado llena desde numero_periodo ASC
  const { error: clearObjError } = await supabase
    .from("pagos")
    .update({ tarifa_objetivo_id: null })
    .in("id", pagoIds);

  if (clearObjError) throw new Error(clearObjError.message);

  if (affectedTarifaIds.length > 0) {
    const hoyBogota = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Bogota",
    }).format(new Date());
    const now = new Date().toISOString();

    const { data: tarifas, error: tarifasError } = await supabase
      .from("tarifas_pagadas")
      .select("id, monto_esperado, fecha_vencimiento, estado")
      .in("id", affectedTarifaIds);

    if (tarifasError) throw new Error(tarifasError.message);

    const { data: restoApps, error: restoError } = await supabase
      .from("pago_tarifa_aplicaciones")
      .select("tarifa_id, monto_aplicado")
      .in("tarifa_id", affectedTarifaIds);

    if (restoError) throw new Error(restoError.message);

    const sumByTarifa = new Map<string, number>();
    for (const row of restoApps ?? []) {
      const id = row.tarifa_id as string;
      sumByTarifa.set(
        id,
        (sumByTarifa.get(id) ?? 0) + Number(row.monto_aplicado ?? 0),
      );
    }

    for (const tarifa of tarifas ?? []) {
      if (tarifa.estado === "refinanciada") continue;

      const sum = sumByTarifa.get(tarifa.id as string) ?? 0;
      const estado = estadoTrasAplicaciones({
        sumAplicado: sum,
        montoEsperado: Number(tarifa.monto_esperado),
        fechaVencimiento: String(tarifa.fecha_vencimiento),
        hoyBogota,
      });
      const completa = estado === "pagada";

      const patch: {
        monto_pagado: number | null;
        estado: string;
        updated_at: string;
        pagada_at?: null;
        confirmada_por?: null;
        notas?: null;
      } = {
        monto_pagado: sum > 0 ? sum : null,
        estado,
        updated_at: now,
      };
      if (!completa) {
        patch.pagada_at = null;
        patch.confirmada_por = null;
        patch.notas = null;
      }

      const { error: updError } = await supabase
        .from("tarifas_pagadas")
        .update(patch)
        .eq("id", tarifa.id);

      if (updError) throw new Error(updError.message);
    }
  }

  for (const pago of pagos) {
    const { error: rpcError } = await supabase.rpc("aplicar_pago_confirmado", {
      p_pago_id: pago.id,
    });
    if (rpcError) throw new Error(rpcError.message);
  }
}
