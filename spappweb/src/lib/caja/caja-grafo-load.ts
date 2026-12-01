import "server-only";

import {
  extractGrafoCobros,
  type GrafoCobroHint,
} from "@/lib/caja/caja-grafo";
import { CAJA_PUNTO_USER_IDS } from "@/lib/caja/caja-punto";
import { createAdminClient } from "@/lib/supabase/admin";

/** Carga pistas de cobro efectivo desde el grafo del grupo de caja del punto. */
export async function loadGrafoCobrosPunto(
  desdeIso: string,
  hastaIso: string,
): Promise<GrafoCobroHint[]> {
  const desde = new Date(desdeIso).getTime() - 10 * 60 * 1000;
  const hasta = new Date(hastaIso).getTime() + 10 * 60 * 1000;
  if (!Number.isFinite(desde) || !Number.isFinite(hasta)) return [];

  const puntoIds: readonly number[] = CAJA_PUNTO_USER_IDS;
  if (puntoIds.length === 0) return [];

  const { data, error } = await createAdminClient()
    .from("accion_usuario")
    .select("usuario, user_id, detalle, creado_at, tipo")
    .in("user_id", [...puntoIds])
    .eq("tipo", "accion")
    .gte("creado_at", new Date(desde).toISOString())
    .lte("creado_at", new Date(hasta).toISOString())
    .order("creado_at", { ascending: true })
    .limit(2000);

  if (error) {
    console.error("[caja-grafo]", error.message);
    return [];
  }

  return extractGrafoCobros(data ?? []);
}
