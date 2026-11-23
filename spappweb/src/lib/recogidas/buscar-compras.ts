import type { SupabaseClient } from "@supabase/supabase-js";
import { etiquetaEstadoCompra } from "@/lib/recogidas/estado-etiqueta";
import type { RecogidaFuente } from "@/lib/recogidas/fuente";

export type CompraRecogidaHit = {
  fuente: RecogidaFuente;
  compraId: string;
  userId: number;
  userName: string;
  clienteCedula: string | null;
  modelo: string;
  color: string;
  placa: string | null;
  referencia: string | null;
  diasAtraso: number;
  montoAdeudado: number;
  /** Activo = en calle; otros = ya recogida / etc. */
  estadoLabel: string;
  fechaEntrega: string | null;
  selfieUrl: string | null;
  motoImagenUrl: string | null;
};

type Hoja = { nombre_completo?: string | null };
type Doc = { selfie_url: string | null };
type UserEmbed = {
  user: string;
  users_documents?: Doc | Doc[] | null;
};
type CompraRow = {
  id: string;
  user_id: number;
  modelo: string;
  color: string;
  placa: string | null;
  referencia: string | null;
  estado: string | null;
  estado_fisico: string | null;
  fecha_entrega: string | null;
  created_at: string | null;
  updated_at: string | null;
  users: UserEmbed | UserEmbed[] | null;
  bike_table?: { imagen_url: string | null } | { imagen_url: string | null }[] | null;
  digital_contracts?:
    | { hoja_vida_data: Hoja | null }
    | { hoja_vida_data: Hoja | null }[]
    | null;
};

const SELECT =
  "id, user_id, modelo, color, placa, referencia, estado, estado_fisico, fecha_entrega, created_at, updated_at, users(user, users_documents(selfie_url)), bike_table(imagen_url), digital_contracts(hoja_vida_data)";

function uno<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function dia(value: string | null | undefined): string {
  const s = String(value ?? "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "";
}

/** Día en que la persona recibió la placa. Un edit posterior no la adelanta. */
function diaReciente(row: CompraRow): string | null {
  return dia(row.fecha_entrega) || dia(row.created_at) || null;
}

function mapHit(
  fuente: CompraRecogidaHit["fuente"],
  row: CompraRow,
  atraso?: { dias: number; monto: number },
): CompraRecogidaHit {
  const user = uno(row.users);
  const docs = user?.users_documents;
  const docList = !docs ? [] : Array.isArray(docs) ? docs : [docs];
  const selfie = docList.find((d) => d.selfie_url)?.selfie_url ?? null;
  const bike = uno(row.bike_table);
  const hoja = uno(row.digital_contracts)?.hoja_vida_data;
  const nombre = String(hoja?.nombre_completo ?? "").trim();
  const cedula = user?.user?.trim() || null;
  return {
    fuente,
    compraId: row.id,
    userId: row.user_id,
    userName: nombre || cedula || `#${row.user_id}`,
    clienteCedula: cedula,
    modelo: row.modelo,
    color: row.color,
    placa: row.placa,
    referencia: row.referencia,
    diasAtraso: atraso?.dias ?? 0,
    montoAdeudado: atraso?.monto ?? 0,
    estadoLabel: etiquetaEstadoCompra(row.estado, row.estado_fisico),
    fechaEntrega: diaReciente(row),
    selfieUrl: selfie ? String(selfie) : null,
    motoImagenUrl: bike?.imagen_url ? String(bike.imagen_url) : null,
  };
}

/** Compras de una sede, de cualquier estado. La más reciente queda primero. */
export async function buscarComprasEntregadas(
  supabase: SupabaseClient,
  fuente: CompraRecogidaHit["fuente"],
  query: string,
  opts?: { includeRecogidas?: boolean },
): Promise<CompraRecogidaHit[]> {
  const needle = query.trim().replace(/[%_,]/g, "");
  if (needle.length < 2) return [];
  const includeRecogidas = opts?.includeRecogidas === true;
  const esPlaca = /^[A-Z]{1,3}\d{0,2}[A-Z0-9]?$/i.test(needle);

  const { data, error } = esPlaca
    ? await supabase
        .from("user_moto_compra")
        .select(SELECT)
        .ilike("placa", `%${needle}%`)
        .order("updated_at", { ascending: false, nullsFirst: false })
        .limit(30)
    : await supabase
        .from("user_moto_compra")
        .select(SELECT)
        .or(
          `placa.ilike.%${needle}%,modelo.ilike.%${needle}%,referencia.ilike.%${needle}%`,
        )
        .order("updated_at", { ascending: false, nullsFirst: false })
        .limit(30);

  if (error) throw new Error(error.message);

  const rows = (data ?? []) as CompraRow[];
  let byUser: CompraRow[] = [];

  if (!esPlaca && (/^\d+$/.test(needle) || needle.length >= 3)) {
    const idNum = Number.isFinite(Number(needle)) ? Number(needle) : -1;
    const { data: users } = await supabase
      .from("users")
      .select("id, user")
      .or(`user.ilike.%${needle}%,id.eq.${idNum}`)
      .limit(20);
    const userIds = (users ?? []).map((u) => u.id as number);
    if (userIds.length) {
      const { data: byUserData } = await supabase
        .from("user_moto_compra")
        .select(SELECT)
        .in("user_id", userIds)
        .order("updated_at", { ascending: false, nullsFirst: false })
        .limit(30);
      byUser = (byUserData ?? []) as CompraRow[];
    }
  }

  const merged = new Map<string, CompraRow>();
  for (const row of [...rows, ...byUser]) merged.set(row.id, row);

  const ordenadas = [...merged.values()]
    .filter((row) => includeRecogidas || row.estado_fisico !== "recogida")
    .sort((a, b) => {
      const fa = diaReciente(a) ?? "";
      const fb = diaReciente(b) ?? "";
      if (fa !== fb) return fb.localeCompare(fa);
      return b.id.localeCompare(a.id);
    })
    .slice(0, 25);

  const atrasoPorCompra = new Map<string, { dias: number; monto: number }>();
  const ids = ordenadas.map((row) => row.id);
  if (ids.length) {
    const { data: atrasos } = await supabase
      .from("atrasos")
      .select("user_moto_compra_id, dias_atraso, monto_adeudado")
      .in("user_moto_compra_id", ids);
    for (const row of atrasos ?? []) {
      atrasoPorCompra.set(String(row.user_moto_compra_id), {
        dias: Number(row.dias_atraso) || 0,
        monto: Number(row.monto_adeudado) || 0,
      });
    }
  }

  return ordenadas.map((row) =>
    mapHit(fuente, row, atrasoPorCompra.get(row.id)),
  );
}

export async function getCompraEntregadaById(
  supabase: SupabaseClient,
  compraId: string,
): Promise<{
  id: string;
  user_id: number;
  modelo: string;
  color: string;
  placa: string | null;
  referencia: string | null;
  chasis: string | null;
  estado_fisico: string | null;
  userName: string;
} | null> {
  const { data, error } = await supabase
    .from("user_moto_compra")
    .select(
      "id, user_id, estado, estado_fisico, modelo, color, placa, referencia, chasis, users(user)",
    )
    .eq("id", compraId)
    .eq("estado", "entregada")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const users = data.users as
    | { user: string }
    | { user: string }[]
    | null;
  const user = Array.isArray(users) ? users[0] : users;
  return {
    id: data.id as string,
    user_id: data.user_id as number,
    modelo: String(data.modelo ?? ""),
    color: String(data.color ?? ""),
    placa: (data.placa as string | null) ?? null,
    referencia: (data.referencia as string | null) ?? null,
    chasis: (data.chasis as string | null) ?? null,
    estado_fisico: (data.estado_fisico as string | null) ?? null,
    userName: user?.user ?? `#${data.user_id}`,
  };
}
