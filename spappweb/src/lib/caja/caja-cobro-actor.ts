import "server-only";

import type { CajaCobroActor, CajaCobroOrigen } from "@/lib/caja/caja-punto";
import { createAdminClient } from "@/lib/supabase/admin";

export async function registrarCajaCobroActor(input: {
  origen: CajaCobroOrigen;
  ref: string;
  userId?: number | null;
  usuario?: string | null;
}): Promise<void> {
  const ref = String(input.ref ?? "").trim();
  if (!ref) return;
  const userId =
    input.userId != null && Number.isFinite(input.userId)
      ? Number(input.userId)
      : null;
  const usuario = (input.usuario ?? "").trim() || null;
  if (userId == null && !usuario) return;

  const { error } = await createAdminClient().from("caja_cobro_actor").upsert(
    {
      origen: input.origen,
      ref,
      user_id: userId,
      usuario,
    },
    { onConflict: "origen,ref" },
  );
  if (error) {
    console.error("[caja_cobro_actor]", error.message);
  }
}

export async function loadCajaCobroActores(
  origenes: CajaCobroOrigen[],
  refs: string[],
): Promise<Map<string, CajaCobroActor>> {
  const out = new Map<string, CajaCobroActor>();
  const cleanRefs = [...new Set(refs.map((r) => String(r).trim()).filter(Boolean))];
  if (origenes.length === 0 || cleanRefs.length === 0) return out;

  const { data, error } = await createAdminClient()
    .from("caja_cobro_actor")
    .select("origen, ref, user_id, usuario")
    .in("origen", origenes)
    .in("ref", cleanRefs);

  if (error) {
    console.error("[caja_cobro_actor] load:", error.message);
    return out;
  }

  for (const row of data ?? []) {
    const origen = String(row.origen);
    const ref = String(row.ref);
    out.set(`${origen}:${ref}`, {
      userId: row.user_id != null ? Number(row.user_id) : null,
      usuario: row.usuario ? String(row.usuario) : null,
    });
  }
  return out;
}

export function actorKey(origen: CajaCobroOrigen, ref: string): string {
  return `${origen}:${ref}`;
}
