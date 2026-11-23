import "server-only";

import { normalizarPlaca } from "@/lib/gps/placaGps";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStoragePublicUrl } from "@/lib/utils/storage-urls";
import { STORAGE_BUCKETS } from "@/lib/supabase/storage-buckets";
import type {
  GarajeMantenimientoItemRow,
  RecogidaContratoHistorialRow,
  RecogidaDocumentoEstado,
  RecogidaFuente,
  RecogidaNovedadRow,
  RecogidaTrasladoRow,
} from "@/lib/pipeline/types";

export async function getRecogidaNovedades(
  garajeMotoId: string,
): Promise<RecogidaNovedadRow[]> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("recogida_novedades")
    .select("id, garaje_moto_id, texto, creado_por, created_at")
    .eq("garaje_moto_id", garajeMotoId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data as RecogidaNovedadRow[]) ?? [];
}

export async function getRecogidaNovedadesByMotoIds(
  motoIds: string[],
): Promise<Record<string, RecogidaNovedadRow[]>> {
  if (!motoIds.length) return {};
  const supabase = createAdminClient();
  const map: Record<string, RecogidaNovedadRow[]> = {};
  const chunk = 80;
  for (let i = 0; i < motoIds.length; i += chunk) {
    const { data, error } = await supabase
      .from("recogida_novedades")
      .select("id, garaje_moto_id, texto, creado_por, created_at")
      .in("garaje_moto_id", motoIds.slice(i, i + chunk))
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    for (const row of (data as RecogidaNovedadRow[]) ?? []) {
      (map[row.garaje_moto_id] ??= []).push(row);
    }
  }
  return map;
}

export async function getRecogidaTrasladosPendientes(): Promise<
  RecogidaTrasladoRow[]
> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("recogida_traslados")
    .select(
      "id, origen_parqueadero_id, destino_parqueadero_id, destino_direccion, notas, creado_por, created_at, updated_at, origen:garaje_parqueaderos!recogida_traslados_origen_parqueadero_id_fkey(nombre), destino:garaje_parqueaderos!recogida_traslados_destino_parqueadero_id_fkey(nombre), recogida_traslado_items(id, traslado_id, garaje_moto_id, estado, recibido_por, recibido_at, notas, garaje_motos(placa, modelo, color))",
    )
    .order("created_at", { ascending: false })
    .limit(40);

  if (error) throw new Error(error.message);

  type Raw = {
    id: string;
    origen_parqueadero_id: number;
    destino_parqueadero_id: number;
    destino_direccion: string | null;
    notas: string | null;
    creado_por: string | null;
    created_at: string;
    updated_at: string;
    origen: { nombre: string } | { nombre: string }[] | null;
    destino: { nombre: string } | { nombre: string }[] | null;
    recogida_traslado_items: Array<{
      id: string;
      traslado_id: string;
      garaje_moto_id: string;
      estado: "enviada" | "recibida" | "no_llego";
      recibido_por: string | null;
      recibido_at: string | null;
      notas: string | null;
      garaje_motos:
        | { placa: string | null; modelo: string; color: string }
        | { placa: string | null; modelo: string; color: string }[]
        | null;
    }> | null;
  };

  return ((data ?? []) as unknown as Raw[])
    .map((row) => {
      const origen = Array.isArray(row.origen) ? row.origen[0] : row.origen;
      const destino = Array.isArray(row.destino) ? row.destino[0] : row.destino;
      const items = (row.recogida_traslado_items ?? []).map((item) => {
        const moto = Array.isArray(item.garaje_motos)
          ? item.garaje_motos[0]
          : item.garaje_motos;
        return {
          id: item.id,
          traslado_id: item.traslado_id,
          garaje_moto_id: item.garaje_moto_id,
          estado: item.estado,
          recibido_por: item.recibido_por,
          recibido_at: item.recibido_at,
          notas: item.notas,
          placa: moto?.placa ?? null,
          modelo: moto?.modelo,
          color: moto?.color,
        };
      });
      return {
        id: row.id,
        origen_parqueadero_id: row.origen_parqueadero_id,
        destino_parqueadero_id: row.destino_parqueadero_id,
        destino_direccion: row.destino_direccion,
        notas: row.notas,
        creado_por: row.creado_por,
        created_at: row.created_at,
        updated_at: row.updated_at,
        origen_nombre: origen?.nombre ?? null,
        destino_nombre: destino?.nombre ?? null,
        items,
      };
    })
    .filter((t) => t.items.some((i) => i.estado === "enviada"));
}

type CompraHistorialRaw = {
  id: string;
  user_id: number;
  placa: string | null;
  estado: string;
  fecha_entrega: string | null;
  seleccionado_at: string;
  users:
    | {
        user: string;
        digital_contracts:
          | { id: string; created_at: string }
          | { id: string; created_at: string }[]
          | null;
      }
    | {
        user: string;
        digital_contracts:
          | { id: string; created_at: string }
          | { id: string; created_at: string }[]
          | null;
      }[]
    | null;
};

function mapCompraHistorial(
  row: CompraHistorialRaw,
  fuente: string,
): RecogidaContratoHistorialRow {
  const users = Array.isArray(row.users) ? row.users[0] : row.users;
  const contractsRaw = users?.digital_contracts;
  const contracts = Array.isArray(contractsRaw)
    ? contractsRaw
    : contractsRaw
      ? [contractsRaw]
      : [];
  const latest = contracts.sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  )[0];
  return {
    compraId: row.id,
    userId: row.user_id,
    userName: users?.user ?? `#${row.user_id}`,
    placa: row.placa,
    estado: row.estado,
    fecha: row.fecha_entrega ?? latest?.created_at ?? row.seleccionado_at,
    contractId: latest?.id ?? null,
    fuente,
  };
}

async function historialComprasLocal(
  placaNorm: string,
): Promise<RecogidaContratoHistorialRow[]> {
  const supabase = createAdminClient();
  // ponytail: PostgREST no normaliza guiones; traemos candidatos y filtramos.
  const { data, error } = await supabase
    .from("user_moto_compra")
    .select(
      "id, user_id, placa, estado, fecha_entrega, seleccionado_at, users(user, digital_contracts(id, created_at))",
    )
    .ilike("placa", `%${placaNorm.slice(0, 3)}%`)
    .order("seleccionado_at", { ascending: false })
    .limit(80);
  if (error) throw new Error(error.message);

  return ((data ?? []) as CompraHistorialRaw[])
    .filter((row) => normalizarPlaca(row.placa ?? "") === placaNorm)
    .map((row) => mapCompraHistorial(row, "bga"));
}

export async function getRecogidaContratosHistorial(
  placa: string | null | undefined,
  opts?: {
    fuente?: RecogidaFuente | null;
    clienteNombre?: string | null;
    clienteCedula?: string | null;
  },
): Promise<RecogidaContratoHistorialRow[]> {
  const placaNorm = placa ? normalizarPlaca(placa) : "";
  if (!placaNorm) return [];

  const fuente = opts?.fuente ?? "bga";
  const merged = await historialComprasLocal(placaNorm);
  const seen = new Set<string>();
  const out: RecogidaContratoHistorialRow[] = [];
  for (const row of merged) {
    const key = `${row.fuente ?? ""}:${row.compraId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }

  if (
    out.length === 0 &&
    (opts?.clienteNombre?.trim() || opts?.clienteCedula?.trim())
  ) {
    out.push({
      compraId: `cliente:${placaNorm}`,
      userId: null,
      userName: opts.clienteNombre?.trim() || opts.clienteCedula!.trim(),
      placa: placaNorm,
      estado: "conductor",
      fecha: null,
      contractId: null,
      fuente: fuente,
      detalle: opts.clienteCedula?.trim()
        ? `CC ${opts.clienteCedula.trim()}`
        : null,
    });
  }

  out.sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
  return out;
}

export async function getRecogidaDocumentosEstado(input: {
  placa: string | null;
  userMotoCompraId: string | null;
  docManifiestoPath: string | null;
  docTarjetaPath?: string | null;
  docSoatPath?: string | null;
  docTecnoPath?: string | null;
  aliado?: string | null;
  appleId: string | null;
  gpsImei: string | null;
  fuente?: RecogidaFuente | null;
  clienteNombre?: string | null;
  clienteCedula?: string | null;
  /** Si ya se cargó el historial, evita segunda consulta. */
  contratosCount?: number;
}): Promise<{
  estado: RecogidaDocumentoEstado;
  compraDocs: {
    tarjeta: string | null;
    soat: string | null;
    tecno: string | null;
  };
  paths: {
    tarjeta: string | null;
    soat: string | null;
    tecno: string | null;
    manifiesto: string | null;
  };
  urls: {
    tarjeta: string | null;
    soat: string | null;
    tecno: string | null;
    manifiesto: string | null;
  };
  aliado: string | null;
  tarjetaUrls: { frente: string | null; reverso: string | null };
}> {
  const supabase = createAdminClient();
  let compraDocs = { tarjeta: null as string | null, soat: null as string | null, tecno: null as string | null };
  if (input.userMotoCompraId) {
    const { data } = await supabase
      .from("user_moto_compra")
      .select("doc_tarjeta_propiedad_path, doc_soat_path, doc_tecno_path")
      .eq("id", input.userMotoCompraId)
      .maybeSingle();
    if (data) {
      compraDocs = {
        tarjeta: data.doc_tarjeta_propiedad_path as string | null,
        soat: data.doc_soat_path as string | null,
        tecno: data.doc_tecno_path as string | null,
      };
    }
  }

  const paths = {
    tarjeta: input.docTarjetaPath || compraDocs.tarjeta,
    soat: input.docSoatPath || compraDocs.soat,
    tecno: input.docTecnoPath || compraDocs.tecno,
    manifiesto: input.docManifiestoPath,
  };

  async function signedPdf(path: string | null): Promise<string | null> {
    if (!path) return null;
    if (path.startsWith("http")) return path;
    const { data, error } = await supabase.storage
      .from(STORAGE_BUCKETS.motoDocumentos)
      .createSignedUrl(path, 3600);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  }

  const [tarjetaUrl, soatUrl, tecnoUrl, manifiestoUrl] = await Promise.all([
    signedPdf(paths.tarjeta),
    signedPdf(paths.soat),
    signedPdf(paths.tecno),
    signedPdf(paths.manifiesto),
  ]);

  let aliadoTarjeta: string | null = null;
  let tarjetaUrls = { frente: null as string | null, reverso: null as string | null };
  const placaNorm = input.placa ? normalizarPlaca(input.placa) : "";
  if (placaNorm) {
    const { data: tarjeta } = await supabase
      .from("tarjetas_propiedad")
      .select("propietario, imagen_url, imagen_reverso_url, placa")
      .ilike("placa", `%${placaNorm.slice(0, 3)}%`)
      .order("created_at", { ascending: false })
      .limit(20);
    const match = (tarjeta ?? []).find(
      (t) => normalizarPlaca(String(t.placa ?? "")) === placaNorm,
    );
    if (match) {
      aliadoTarjeta = (match.propietario as string | null)?.trim() || null;
      tarjetaUrls = {
        frente: getStoragePublicUrl(
          STORAGE_BUCKETS.userDocuments,
          match.imagen_url as string | null,
        ),
        reverso: getStoragePublicUrl(
          STORAGE_BUCKETS.userDocuments,
          match.imagen_reverso_url as string | null,
        ),
      };
    }
  }

  const aliado =
    input.aliado?.trim() || aliadoTarjeta || null;

  const contratosCount =
    input.contratosCount ??
    (
      await getRecogidaContratosHistorial(input.placa, {
        fuente: input.fuente,
        clienteNombre: input.clienteNombre,
        clienteCedula: input.clienteCedula,
      })
    ).length;

  return {
    estado: {
      aliado: Boolean(aliado),
      tarjeta: Boolean(paths.tarjeta),
      soat: Boolean(paths.soat),
      tecno: Boolean(paths.tecno),
      manifiesto: Boolean(paths.manifiesto),
      contratos: contratosCount,
      imei: Boolean(input.gpsImei?.trim()),
      appleId: Boolean(input.appleId?.trim()),
    },
    compraDocs,
    paths,
    urls: {
      tarjeta: tarjetaUrl,
      soat: soatUrl,
      tecno: tecnoUrl,
      manifiesto: manifiestoUrl,
    },
    aliado,
    tarjetaUrls,
  };
}

export async function getRecogidaTallerHistorial(input: {
  placa: string | null;
  userMotoCompraId: string | null;
}): Promise<
  Array<{
    id: string;
    numero: number;
    estado: string;
    placa: string | null;
    modelo: string | null;
    created_at: string;
  }>
> {
  const supabase = createAdminClient();
  const orParts: string[] = [];
  if (input.placa?.trim()) {
    orParts.push(`placa.ilike.%${input.placa.trim()}%`);
  }
  if (input.userMotoCompraId) {
    orParts.push(`user_moto_compra_id.eq.${input.userMotoCompraId}`);
  }
  if (!orParts.length) return [];

  const { data, error } = await supabase
    .from("ordenes_taller")
    .select("id, numero, estado, placa, modelo, created_at")
    .or(orParts.join(","))
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw new Error(error.message);
  return (data ?? []) as Array<{
    id: string;
    numero: number;
    estado: string;
    placa: string | null;
    modelo: string | null;
    created_at: string;
  }>;
}

export async function getRecogidaMantenimiento(
  garajeMotoId: string,
): Promise<GarajeMantenimientoItemRow[]> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("garaje_mantenimiento_items")
    .select(
      "id, garaje_moto_id, producto_id, cantidad, costo_unitario, notas, created_at, created_by, inventario_productos(nombre, sku)",
    )
    .eq("garaje_moto_id", garajeMotoId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);

  return ((data ?? []) as Array<{
    id: string;
    garaje_moto_id: string;
    producto_id: number;
    cantidad: number;
    costo_unitario: number;
    notas: string | null;
    created_at: string;
    created_by: string | null;
    inventario_productos:
      | { nombre: string; sku: string }
      | { nombre: string; sku: string }[]
      | null;
  }>).map((row) => {
    const prod = Array.isArray(row.inventario_productos)
      ? row.inventario_productos[0]
      : row.inventario_productos;
    return {
      id: row.id,
      garaje_moto_id: row.garaje_moto_id,
      producto_id: row.producto_id,
      cantidad: row.cantidad,
      costo_unitario: row.costo_unitario,
      notas: row.notas,
      created_at: row.created_at,
      created_by: row.created_by,
      producto_nombre: prod?.nombre ?? null,
      producto_sku: prod?.sku ?? null,
    };
  });
}

export type RecogidaAlistamiento = {
  id: string;
  total: number;
  totalCosto: number;
  created_at: string;
  created_by: string | null;
  mecanicoNombre: string | null;
  items: Array<{
    id: string;
    tipo: "producto" | "mano_obra";
    nombre: string;
    cantidad: number;
    precio_unitario: number;
    costo_unitario: number;
  }>;
};

export async function getRecogidaAlistamientos(
  garajeMotoId: string,
): Promise<RecogidaAlistamiento[]> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("garaje_alistamientos")
    .select(
      "id, total, total_costo, created_at, created_by, mecanicos(nombre), garaje_alistamiento_items(id, tipo, nombre, cantidad, precio_unitario, costo_unitario)",
    )
    .eq("garaje_moto_id", garajeMotoId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);

  return ((data ?? []) as Array<{
    id: string;
    total: number;
    total_costo: number;
    created_at: string;
    created_by: string | null;
    mecanicos: { nombre: string } | { nombre: string }[] | null;
    garaje_alistamiento_items:
      | RecogidaAlistamiento["items"]
      | RecogidaAlistamiento["items"][number]
      | null;
  }>).map((row) => {
    const raw = row.garaje_alistamiento_items;
    const items = !raw ? [] : Array.isArray(raw) ? raw : [raw];
    const mecanico = Array.isArray(row.mecanicos)
      ? row.mecanicos[0]
      : row.mecanicos;
    return {
      id: row.id,
      total: row.total,
      totalCosto: row.total_costo ?? 0,
      created_at: row.created_at,
      created_by: row.created_by,
      mecanicoNombre: mecanico?.nombre ?? null,
      items,
    };
  });
}
