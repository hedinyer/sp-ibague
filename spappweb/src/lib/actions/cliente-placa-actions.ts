"use server";

import { requirePermiso } from "@/lib/auth/acceso";
import { requireAdminSession } from "@/lib/auth/session";
import { normalizarPlaca, variantesPlaca } from "@/lib/gps/placaGps";
import { createAdminClient } from "@/lib/supabase/admin";

export type ClientePorPlacaHit = {
  fuente: "local";
  nombre: string;
  cedula: string | null;
  celular: string | null;
  placa: string;
  modelo: string | null;
};

type Candidate = ClientePorPlacaHit & {
  activo: boolean;
  recency: number;
};

function looksLikePlaca(q: string): boolean {
  const p = normalizarPlaca(q);
  return /^[A-Z]{3}\d{2}[A-Z0-9]?$/.test(p);
}

function digits(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const d = v.replace(/\D/g, "");
  return d.length > 0 ? d : null;
}

function nombreDesdeHoja(hv: Record<string, unknown>): string {
  const completo =
    typeof hv.nombre_completo === "string" ? hv.nombre_completo.trim() : "";
  if (completo) return completo;
  const nombres = typeof hv.nombres === "string" ? hv.nombres.trim() : "";
  const apellidos = typeof hv.apellidos === "string" ? hv.apellidos.trim() : "";
  return `${nombres} ${apellidos}`.trim();
}

function ts(value: unknown): number {
  if (!value) return 0;
  const t = new Date(String(value)).getTime();
  return Number.isFinite(t) ? t : 0;
}

async function lookupBga(placaNorm: string): Promise<Candidate | null> {
  const supabase = createAdminClient();
  const variantes = variantesPlaca(placaNorm);
  const orFilter = variantes.map((v) => `placa.ilike.%${v}%`).join(",");
  const { data: compras, error } = await supabase
    .from("user_moto_compra")
    .select(
      "user_id, placa, modelo, estado, fecha_entrega, seleccionado_at, created_at, updated_at",
    )
    .or(orFilter)
    .neq("estado", "cancelada")
    .limit(40);

  if (error) throw new Error(error.message);

  const ranked = (compras ?? [])
    .map((row) => {
      const p = normalizarPlaca(String(row.placa ?? ""));
      if (!p || !variantes.includes(p)) return null;
      const estado = String(row.estado ?? "");
      const activo = estado === "entregada" || estado === "seleccionada";
      const recency = Math.max(
        ts(row.fecha_entrega),
        ts(row.seleccionado_at),
        ts(row.updated_at),
        ts(row.created_at),
      );
      return { row, p, activo, recency, estado };
    })
    .filter(Boolean) as Array<{
    row: Record<string, unknown>;
    p: string;
    activo: boolean;
    recency: number;
    estado: string;
  }>;

  ranked.sort((a, b) => {
    if (a.activo !== b.activo) return a.activo ? -1 : 1;
    return b.recency - a.recency;
  });

  const match = ranked[0];
  if (!match?.row.user_id) return null;

  const userId = Number(match.row.user_id);
  const [{ data: contract }, { data: visita }, { data: user }] =
    await Promise.all([
      supabase
        .from("digital_contracts")
        .select("hoja_vida_data, contrato_data, admin_data, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("visitas")
        .select("cliente_celular, cliente_nombre, created_at")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase.from("users").select("user").eq("id", userId).maybeSingle(),
    ]);

  const hv = (contract?.hoja_vida_data ?? {}) as Record<string, unknown>;
  const cd = (contract?.contrato_data ?? {}) as Record<string, unknown>;
  const ad = (contract?.admin_data ?? {}) as Record<string, unknown>;

  const nombre =
    nombreDesdeHoja(hv) ||
    (typeof ad.nombre === "string" ? ad.nombre.trim() : "") ||
    (typeof visita?.cliente_nombre === "string"
      ? visita.cliente_nombre.trim()
      : "") ||
    (typeof user?.user === "string" ? String(user.user).trim() : "") ||
    "";

  const cedula =
    digits(hv.numero_identificacion) || digits(cd.cedula_contratante);

  const celular =
    digits(hv.celular) ||
    digits(hv.telefono) ||
    digits(visita?.cliente_celular);

  return {
    fuente: "local",
    nombre: nombre || `Cliente ${match.p}`,
    cedula,
    celular,
    placa: match.p,
    modelo: match.row.modelo ? String(match.row.modelo) : null,
    activo: match.activo,
    recency: Math.max(match.recency, ts(contract?.created_at), ts(visita?.created_at)),
  };
}

/** Resuelve datos del cliente por placa desde el inventario local. */
export async function lookupClientePorPlacaAction(
  placaRaw: string,
): Promise<ClientePorPlacaHit | null> {
  await requirePermiso(["venta.ver", "cotizacion.ver", "clientes.ver"]);
  await requireAdminSession();

  const placaNorm = normalizarPlaca(placaRaw);
  if (!looksLikePlaca(placaNorm)) return null;

  const best = await lookupBga(placaNorm);
  if (!best) return null;

  const { activo: _a, recency: _r, ...hit } = best;
  return hit;
}
