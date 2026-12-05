"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermiso } from "@/lib/auth/acceso";
import { requireAdminSession } from "@/lib/auth/session";
import { buscarComprasEntregadas } from "@/lib/recogidas/buscar-compras";
import type { RecogidaFuente } from "@/lib/recogidas/fuente";
import { searchProductos } from "@/lib/pipeline/queries";
import { createAdminClient } from "@/lib/supabase/admin";
import { STORAGE_BUCKETS } from "@/lib/supabase/storage-buckets";
import { formatCop } from "@/lib/utils/format";
import { getStoragePublicUrl } from "@/lib/utils/storage-urls";
import type { GarajeMotoEstado, RecogidaActualidad } from "@/lib/pipeline/types";

function revalidateRecogidas(userId?: number) {
  revalidatePath("/recogidas");
  revalidatePath("/garaje");
  revalidatePath("/vendidas");
  revalidatePath("/inbox");
  revalidatePath("/clientes");
  if (userId) revalidatePath(`/clientes/${userId}`);
}

async function assertAdmin() {
  await requireAdminSession();
  return createAdminClient();
}

async function sessionUsername() {
  const session = await requireAdminSession();
  return session.username?.trim() || "admin";
}

const actualidadSchema = z.enum([
  "recogida",
  "transito",
  "fiscalia",
  "policia_cai",
  "venta_contado",
  "compraventa",
  "devuelta",
  "robada",
]);

async function syncCompraEstadoFisicoRecogida(
  supabase: Awaited<ReturnType<typeof assertAdmin>>,
  userId: number,
) {
  await supabase
    .from("user_moto_compra")
    .update({ estado_fisico: "recogida" })
    .eq("user_id", userId)
    .eq("estado", "entregada");
  await supabase
    .from("morosos")
    .update({ estado: "regularizado" })
    .eq("user_id", userId)
    .eq("estado", "activo");
}

async function ensureMotoParaRecoger(
  supabase: Awaited<ReturnType<typeof assertAdmin>>,
  compra: {
    id: string;
    user_id: number;
  },
  dias: number,
  monto: number,
) {
  const fechaRecogida = new Date().toISOString();
  const { data: existing } = await supabase
    .from("motos_para_recoger")
    .select("id, estado")
    .eq("user_moto_compra_id", compra.id)
    .order("fecha_ingreso", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existing?.estado === "recogida") {
    return existing.id as string;
  }

  if (existing) {
    const { error } = await supabase
      .from("motos_para_recoger")
      .update({
        estado: "recogida",
        fecha_recogida: fechaRecogida,
        dias_atraso: dias,
        monto_adeudado: monto,
      })
      .eq("id", existing.id);
    if (error) throw new Error(error.message);
    return existing.id as string;
  }

  const { data: moroso } = await supabase
    .from("morosos")
    .select("id")
    .eq("user_moto_compra_id", compra.id)
    .order("fecha_ingreso", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: inserted, error } = await supabase
    .from("motos_para_recoger")
    .insert({
      user_moto_compra_id: compra.id,
      user_id: compra.user_id,
      moroso_id: moroso?.id ?? null,
      dias_atraso: dias,
      monto_adeudado: monto,
      estado: "recogida",
      fecha_recogida: fechaRecogida,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return inserted.id as string;
}

async function upsertGarajeRetenida(
  supabase: Awaited<ReturnType<typeof assertAdmin>>,
  input: {
    compraId: string;
    motoParaRecogerId: string;
    parqueaderoId: number;
    parqueaderoDireccion: string | null;
    placa: string | null;
    referencia: string | null;
    chasis: string | null;
    modelo: string;
    color: string;
  },
) {
  const { data: existing } = await supabase
    .from("garaje_motos")
    .select("id")
    .eq("user_moto_compra_id", input.compraId)
    .maybeSingle();

  const payload = {
    parqueadero_id: input.parqueaderoId,
    placa: input.placa,
    referencia:
      input.referencia?.trim() ||
      input.chasis?.trim() ||
      "sin-referencia",
    modelo: input.modelo,
    color: input.color,
    origen: "recuperacion" as const,
    condicion: "recuperada" as const,
    estado: "retenida" as const,
    actualidad: "recogida" as const,
    fuente: "bga" as const,
    fuente_ref: input.compraId,
    moto_para_recoger_id: input.motoParaRecogerId,
    user_moto_compra_id: input.compraId,
    notas: input.parqueaderoDireccion
      ? `Parqueadero particular: ${input.parqueaderoDireccion}`
      : null,
  };

  if (existing) {
    const { error } = await supabase
      .from("garaje_motos")
      .update(payload)
      .eq("id", existing.id);
    if (error) throw new Error(error.message);
    return existing.id as string;
  }

  const { data: inserted, error } = await supabase
    .from("garaje_motos")
    .insert(payload)
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return inserted.id as string;
}

const registrarRecogidaSchema = z.object({
  fuente: z.enum(["bga"]).default("bga"),
  compraId: z.string().uuid().optional(),
  parqueaderoId: z.number().int().positive(),
  direccionParticular: z.string().trim().optional(),
});

export type RecogidaSearchHit = {
  fuente: RecogidaFuente;
  /** uuid de la compra */
  refId: string;
  userId: number | null;
  userName: string;
  clienteCedula: string | null;
  modelo: string;
  color: string;
  placa: string | null;
  referencia: string | null;
  diasAtraso: number;
  montoAdeudado: number;
  /** Activo, Retenido, Inactivo, etc. */
  estadoLabel: string;
  /** yyyy-mm-dd; más reciente primero al ordenar. */
  fechaOrden: string | null;
  selfieUrl: string | null;
  motoImagenUrl: string | null;
};

async function resolveParqueadero(
  supabase: Awaited<ReturnType<typeof assertAdmin>>,
  parqueaderoId: number,
  direccionParticular?: string,
) {
  const { data: parqueadero, error: parqError } = await supabase
    .from("garaje_parqueaderos")
    .select("id, slug, activo")
    .eq("id", parqueaderoId)
    .maybeSingle();
  if (parqError) throw new Error(parqError.message);
  if (!parqueadero || !parqueadero.activo) {
    throw new Error("Ubicación no válida.");
  }

  const esParticular = parqueadero.slug === "parqueadero-particular";
  const direccion = direccionParticular?.trim() || null;
  if (esParticular && (!direccion || direccion.length < 5)) {
    throw new Error("Indica la dirección del parqueadero particular.");
  }

  if (esParticular && direccion) {
    await supabase
      .from("garaje_parqueaderos")
      .update({ direccion })
      .eq("id", parqueadero.id);
  }

  return {
    parqueaderoId: parqueadero.id as number,
    direccion: esParticular ? direccion : null,
  };
}

async function registrarRecogidaBga(
  supabase: Awaited<ReturnType<typeof assertAdmin>>,
  compraId: string,
  parqueaderoId: number,
  direccion: string | null,
) {
  const { data: compra, error: compraError } = await supabase
    .from("user_moto_compra")
    .select(
      "id, user_id, estado, estado_fisico, modelo, color, placa, referencia, chasis",
    )
    .eq("id", compraId)
    .eq("estado", "entregada")
    .maybeSingle();
  if (compraError) throw new Error(compraError.message);
  if (!compra) throw new Error("Compra entregada no encontrada.");
  if (compra.estado_fisico === "recogida") {
    const { data: already } = await supabase
      .from("garaje_motos")
      .select("id, estado")
      .eq("user_moto_compra_id", compra.id)
      .eq("estado", "retenida")
      .maybeSingle();
    if (already) throw new Error("Esta moto ya fue marcada como recogida.");
  }

  const { data: atraso } = await supabase
    .from("atrasos")
    .select("dias_atraso, monto_adeudado")
    .eq("user_moto_compra_id", compra.id)
    .maybeSingle();

  const dias = Number(atraso?.dias_atraso) || 0;
  const monto = Number(atraso?.monto_adeudado) || 0;

  const motoParaRecogerId = await ensureMotoParaRecoger(
    supabase,
    { id: compra.id, user_id: compra.user_id },
    dias,
    monto,
  );
  await syncCompraEstadoFisicoRecogida(supabase, compra.user_id);
  const garajeMotoId = await upsertGarajeRetenida(supabase, {
    compraId: compra.id,
    motoParaRecogerId,
    parqueaderoId,
    parqueaderoDireccion: direccion,
    placa: compra.placa,
    referencia: compra.referencia,
    chasis: compra.chasis,
    modelo: compra.modelo,
    color: compra.color,
  });

  revalidateRecogidas(compra.user_id);
  return { ok: true as const, garajeMotoId };
}

/** Un solo envío: fila retenida en garaje (inventario local de Ibagué). */
export async function registrarRecogida(
  input: z.infer<typeof registrarRecogidaSchema>,
) {
  await requirePermiso(["recogidas.registrar", "clientes.recoger", "calle.recoger"]);

  const parsed = registrarRecogidaSchema.parse(input);
  const supabase = await assertAdmin();
  const { parqueaderoId, direccion } = await resolveParqueadero(
    supabase,
    parsed.parqueaderoId,
    parsed.direccionParticular,
  );

  if (!parsed.compraId) throw new Error("Falta la compra.");
  return registrarRecogidaBga(supabase, parsed.compraId, parqueaderoId, direccion);
}

const fichaExternaSchema = z.object({
  fuente: z.enum(["bga"]),
  refId: z.string().trim().min(1).max(80),
  placa: z.string().trim().nullable(),
  modelo: z.string().trim().min(1).max(120),
  color: z.string().trim().min(1).max(80),
  clienteNombre: z.string().trim().nullable(),
  clienteCedula: z.string().trim().nullable(),
  referencia: z.string().trim().nullable(),
  estadoLabel: z.string().trim().max(80),
});

function estadoInicialFicha(label: string): GarajeMotoEstado {
  const l = label
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (l.includes("reten") || l.includes("recog")) return "retenida";
  if (l.includes("vendid") || l.includes("saldad")) return "vendida";
  if (l.includes("devuel")) return "devuelta";
  if (l.includes("baja") || l.includes("robad")) return "baja";
  if (l.includes("patio") || l.includes("dispon")) return "en_garaje";
  return "en_calle";
}

/** Crea o reutiliza la ficha local de una moto de cualquier sede, sin marcarla recogida. */
export async function asegurarFichaMoto(
  input: z.infer<typeof fichaExternaSchema>,
) {
  await requirePermiso(["recogidas.ver", "recogidas.registrar", "calle.ver"]);
  const parsed = fichaExternaSchema.parse(input);
  const supabase = await assertAdmin();

  const { data: existing, error: existingError } = await supabase
    .from("garaje_motos")
    .select("id")
    .eq("fuente", parsed.fuente)
    .eq("fuente_ref", parsed.refId)
    .limit(1)
    .maybeSingle();
  if (existingError) throw new Error(existingError.message);
  if (existing) return { ok: true as const, garajeMotoId: existing.id as string };

  const estado = estadoInicialFicha(parsed.estadoLabel);
  const { data: inserted, error } = await supabase
    .from("garaje_motos")
    .insert({
      parqueadero_id: null,
      placa: parsed.placa,
      referencia: parsed.referencia?.trim() || "sin-referencia",
      modelo: parsed.modelo,
      color: parsed.color,
      origen: "manual",
      condicion: "segunda_mano",
      estado,
      actualidad: estado === "retenida" ? "recogida" : null,
      fuente: parsed.fuente,
      fuente_ref: parsed.refId,
      cliente_nombre: parsed.clienteNombre,
      cliente_cedula: parsed.clienteCedula,
      user_moto_compra_id:
        parsed.fuente === "bga" && z.string().uuid().safeParse(parsed.refId).success
          ? parsed.refId
          : null,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);

  revalidateRecogidas();
  return { ok: true as const, garajeMotoId: inserted.id as string };
}

export async function buscarMotosParaRecoger(
  query: string,
  opts?: { includeRecogidas?: boolean },
): Promise<{ hits: RecogidaSearchHit[]; warnings: string[] }> {
  await requirePermiso(["recogidas.ver", "recogidas.registrar", "calle.ver"]);

  const q = query.trim();
  if (q.length < 2) return { hits: [], warnings: [] };

  const compraOpts = opts?.includeRecogidas
    ? { includeRecogidas: true as const }
    : undefined;

  const supabase = await assertAdmin();
  const warnings: string[] = [];
  const hits: RecogidaSearchHit[] = [];

  const bgaR = await buscarComprasEntregadas(supabase, "bga", q, compraOpts).then(
    (v) => ({ ok: true as const, v }),
    (e: unknown) => ({ ok: false as const, e }),
  );

  if (!bgaR.ok) {
    warnings.push(
      `Ibagué: ${bgaR.e instanceof Error ? bgaR.e.message : "error"}`,
    );
  } else {
    for (const row of bgaR.v) {
      hits.push({
        fuente: row.fuente,
        refId: row.compraId,
        userId: row.userId,
        userName: row.userName,
        clienteCedula: row.clienteCedula,
        modelo: row.modelo,
        color: row.color,
        placa: row.placa,
        referencia: row.referencia,
        diasAtraso: row.diasAtraso,
        montoAdeudado: row.montoAdeudado,
        estadoLabel: row.estadoLabel,
        fechaOrden: row.fechaEntrega,
        selfieUrl: row.selfieUrl,
        motoImagenUrl: row.motoImagenUrl,
      });
    }
  }

  hits.sort((a, b) => {
    const fa = a.fechaOrden ?? "";
    const fb = b.fechaOrden ?? "";
    if (fa !== fb) return fb.localeCompare(fa);
    return b.refId.localeCompare(a.refId);
  });

  return { hits: hits.slice(0, 40), warnings };
}

const estadoInventarioSchema = z.object({
  garajeMotoId: z.string().uuid(),
  estado: z.enum([
    "en_garaje",
    "en_calle",
    "retenida",
    "en_mantenimiento",
    "disponible",
    "vendida",
    "devuelta",
    "baja",
  ]),
});

/** Cambia el estado de inventario de cualquier unidad (patio, retenida, vendida…). */
export async function setGarajeMotoEstado(
  input: z.infer<typeof estadoInventarioSchema>,
) {
  await requirePermiso("recogidas.actualidad");
  const parsed = estadoInventarioSchema.parse(input);
  const supabase = await assertAdmin();
  const { error } = await supabase
    .from("garaje_motos")
    .update({ estado: parsed.estado as GarajeMotoEstado })
    .eq("id", parsed.garajeMotoId);
  if (error) throw new Error(error.message);
  revalidateRecogidas();
}

const actualidadUpdateSchema = z.object({
  garajeMotoId: z.string().uuid(),
  actualidad: actualidadSchema,
  traspasoHecho: z.boolean().optional(),
  compradorNombre: z.string().trim().optional(),
});

export async function updateRecogidaActualidad(
  input: z.infer<typeof actualidadUpdateSchema>,
) {
  await requirePermiso("recogidas.actualidad");

  const parsed = actualidadUpdateSchema.parse(input);
  if (
    parsed.actualidad === "venta_contado" &&
    parsed.traspasoHecho === undefined
  ) {
    throw new Error("Indica si ya se hizo el traspaso.");
  }
  if (parsed.actualidad === "compraventa") {
    const nombre = parsed.compradorNombre?.trim() ?? "";
    if (nombre.length < 2) {
      throw new Error("Indica a quién se vende en compraventa.");
    }
  }

  const supabase = await assertAdmin();
  const { data: moto, error } = await supabase
    .from("garaje_motos")
    .select("id, estado, user_moto_compra_id")
    .eq("id", parsed.garajeMotoId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!moto) throw new Error("Moto no encontrada.");

  const payload: Record<string, unknown> = {
    actualidad: parsed.actualidad as RecogidaActualidad,
    traspaso_hecho:
      parsed.actualidad === "venta_contado"
        ? Boolean(parsed.traspasoHecho)
        : null,
    comprador_nombre:
      parsed.actualidad === "compraventa"
        ? parsed.compradorNombre!.trim()
        : null,
  };

  // Contado / compraventa desde recogidas: inventariar como vendida (no en_calle).
  if (
    parsed.actualidad === "venta_contado" ||
    parsed.actualidad === "compraventa"
  ) {
    const { estadoGarajeTrasVenta } = await import(
      "@/lib/garaje/estado-por-venta"
    );
    payload.estado = estadoGarajeTrasVenta("contado");
  }

  if (parsed.actualidad === "robada" && moto.user_moto_compra_id) {
    await supabase
      .from("user_moto_compra")
      .update({ estado_fisico: "robada" })
      .eq("id", moto.user_moto_compra_id);
  }
  if (parsed.actualidad === "transito" && moto.user_moto_compra_id) {
    await supabase
      .from("user_moto_compra")
      .update({ estado_fisico: "en_transito" })
      .eq("id", moto.user_moto_compra_id);
  }

  const { error: updateError } = await supabase
    .from("garaje_motos")
    .update(payload)
    .eq("id", parsed.garajeMotoId);
  if (updateError) throw new Error(updateError.message);

  revalidateRecogidas();
  return { ok: true as const };
}

const ubicacionSchema = z.object({
  garajeMotoId: z.string().uuid(),
  parqueaderoId: z.number().int().positive(),
  direccionParticular: z.string().trim().optional(),
});

export async function updateRecogidaUbicacion(
  input: z.infer<typeof ubicacionSchema>,
) {
  await requirePermiso(["recogidas.registrar", "recogidas.actualidad"]);

  const parsed = ubicacionSchema.parse(input);
  const supabase = await assertAdmin();

  const { data: parqueadero } = await supabase
    .from("garaje_parqueaderos")
    .select("id, slug, activo")
    .eq("id", parsed.parqueaderoId)
    .maybeSingle();
  if (!parqueadero?.activo) throw new Error("Ubicación no válida.");

  const esParticular = parqueadero.slug === "parqueadero-particular";
  const direccion = parsed.direccionParticular?.trim() || null;
  if (esParticular && (!direccion || direccion.length < 5)) {
    throw new Error("Indica la dirección del parqueadero particular.");
  }
  if (esParticular && direccion) {
    await supabase
      .from("garaje_parqueaderos")
      .update({ direccion })
      .eq("id", parqueadero.id);
  }

  const notas = esParticular && direccion
    ? `Parqueadero particular: ${direccion}`
    : null;

  const { error } = await supabase
    .from("garaje_motos")
    .update({
      parqueadero_id: parqueadero.id,
      ...(notas ? { notas } : {}),
    })
    .eq("id", parsed.garajeMotoId);
  if (error) throw new Error(error.message);

  revalidateRecogidas();
  return { ok: true as const };
}

const fichaDocsSchema = z.object({
  garajeMotoId: z.string().uuid(),
  aliado: z.string().trim().optional(),
  appleId: z.string().trim().optional(),
  gpsImei: z.string().trim().optional(),
});

export async function updateRecogidaFichaDocs(
  input: z.infer<typeof fichaDocsSchema>,
) {
  await requirePermiso("recogidas.documentos");

  const parsed = fichaDocsSchema.parse(input);
  const supabase = await assertAdmin();
  const { error } = await supabase
    .from("garaje_motos")
    .update({
      aliado: parsed.aliado?.trim() || null,
      apple_id: parsed.appleId?.trim() || null,
      gps_imei: parsed.gpsImei?.trim() || null,
    })
    .eq("id", parsed.garajeMotoId);
  if (error) throw new Error(error.message);

  revalidateRecogidas();
  return { ok: true as const };
}

const MOTO_DOC_MAX_BYTES = 10 * 1024 * 1024;

export type RecogidaDocumentoTipo = "tarjeta" | "soat" | "tecno" | "manifiesto";

const RECOGIDA_PDF_META: Record<
  RecogidaDocumentoTipo,
  {
    column:
      | "doc_tarjeta_propiedad_path"
      | "doc_soat_path"
      | "doc_tecno_path"
      | "doc_manifiesto_path";
    file: string;
    syncCompra?: "doc_tarjeta_propiedad_path" | "doc_soat_path" | "doc_tecno_path";
  }
> = {
  tarjeta: {
    column: "doc_tarjeta_propiedad_path",
    file: "tarjeta.pdf",
    syncCompra: "doc_tarjeta_propiedad_path",
  },
  soat: { column: "doc_soat_path", file: "soat.pdf", syncCompra: "doc_soat_path" },
  tecno: { column: "doc_tecno_path", file: "tecno.pdf", syncCompra: "doc_tecno_path" },
  manifiesto: { column: "doc_manifiesto_path", file: "manifiesto.pdf" },
};

export async function uploadRecogidaDocumento(formData: FormData) {
  await requirePermiso("recogidas.documentos");

  const supabase = await assertAdmin();
  const garajeMotoId = String(formData.get("garajeMotoId") ?? "");
  const tipo = String(formData.get("tipo") ?? "") as RecogidaDocumentoTipo;
  const file = formData.get("file");
  if (!garajeMotoId) throw new Error("Moto inválida.");
  if (!(file instanceof File) || file.size === 0) {
    throw new Error("Selecciona un archivo.");
  }
  if (!(tipo in RECOGIDA_PDF_META)) {
    throw new Error("Tipo de documento no válido.");
  }
  if (file.type !== "application/pdf") {
    throw new Error("Solo se aceptan archivos PDF.");
  }
  if (file.size > MOTO_DOC_MAX_BYTES) {
    throw new Error("El PDF no puede superar 10 MB.");
  }

  const { data: moto, error: motoErr } = await supabase
    .from("garaje_motos")
    .select("id, user_moto_compra_id")
    .eq("id", garajeMotoId)
    .maybeSingle();
  if (motoErr || !moto) throw new Error("Moto no encontrada.");

  const meta = RECOGIDA_PDF_META[tipo];
  const path = `recogidas/${garajeMotoId}/${meta.file}`;
  const bytes = Buffer.from(await file.arrayBuffer());
  const { error: uploadError } = await supabase.storage
    .from(STORAGE_BUCKETS.motoDocumentos)
    .upload(path, bytes, { contentType: "application/pdf", upsert: true });
  if (uploadError) {
    throw new Error(`No se pudo subir el PDF: ${uploadError.message}`);
  }

  const { error } = await supabase
    .from("garaje_motos")
    .update({ [meta.column]: path })
    .eq("id", garajeMotoId);
  if (error) throw new Error(error.message);

  if (meta.syncCompra && moto.user_moto_compra_id) {
    await supabase
      .from("user_moto_compra")
      .update({ [meta.syncCompra]: path })
      .eq("id", moto.user_moto_compra_id);
  }

  revalidateRecogidas();
  return { ok: true as const, path };
}

/** @deprecated usar uploadRecogidaDocumento */
export async function uploadRecogidaManifiesto(formData: FormData) {
  formData.set("tipo", "manifiesto");
  return uploadRecogidaDocumento(formData);
}

const novedadSchema = z.object({
  garajeMotoId: z.string().uuid(),
  texto: z.string().trim().min(3, "Escribe la novedad."),
});

export async function addRecogidaNovedad(
  input: z.infer<typeof novedadSchema>,
) {
  await requirePermiso("recogidas.novedades");

  const parsed = novedadSchema.parse(input);
  const supabase = await assertAdmin();
  const autor = await sessionUsername();

  const { error } = await supabase.from("recogida_novedades").insert({
    garaje_moto_id: parsed.garajeMotoId,
    texto: parsed.texto,
    creado_por: autor,
  });
  if (error) throw new Error(error.message);

  revalidateRecogidas();
  return { ok: true as const };
}

const crearTrasladoSchema = z.object({
  origenParqueaderoId: z.number().int().positive(),
  destinoParqueaderoId: z.number().int().positive(),
  destinoDireccion: z.string().trim().optional(),
  garajeMotoIds: z.array(z.string().uuid()).min(1),
  notas: z.string().trim().optional(),
});

export async function crearRecogidaTraslado(
  input: z.infer<typeof crearTrasladoSchema>,
) {
  await requirePermiso("recogidas.trasladar");

  const parsed = crearTrasladoSchema.parse(input);
  if (parsed.origenParqueaderoId === parsed.destinoParqueaderoId) {
    throw new Error("Origen y destino deben ser distintos.");
  }

  const supabase = await assertAdmin();
  const autor = await sessionUsername();

  const { data: destino } = await supabase
    .from("garaje_parqueaderos")
    .select("id, slug")
    .eq("id", parsed.destinoParqueaderoId)
    .maybeSingle();
  if (!destino) throw new Error("Destino no válido.");

  const esParticular = destino.slug === "parqueadero-particular";
  const direccion = parsed.destinoDireccion?.trim() || null;
  if (esParticular && (!direccion || direccion.length < 5)) {
    throw new Error("Indica la dirección del parqueadero particular.");
  }

  const { data: motos, error: motosError } = await supabase
    .from("garaje_motos")
    .select("id, parqueadero_id, estado")
    .in("id", parsed.garajeMotoIds);
  if (motosError) throw new Error(motosError.message);
  if (!motos?.length) throw new Error("No hay motos para trasladar.");
  for (const moto of motos) {
    if (moto.estado !== "retenida") {
      throw new Error("Solo se trasladan motos en recogida.");
    }
    if (
      moto.parqueadero_id != null &&
      moto.parqueadero_id !== parsed.origenParqueaderoId
    ) {
      throw new Error("Todas las motos deben estar en el origen indicado.");
    }
  }

  const { data: traslado, error: trasladoError } = await supabase
    .from("recogida_traslados")
    .insert({
      origen_parqueadero_id: parsed.origenParqueaderoId,
      destino_parqueadero_id: parsed.destinoParqueaderoId,
      destino_direccion: esParticular ? direccion : null,
      notas: parsed.notas?.trim() || null,
      creado_por: autor,
    })
    .select("id")
    .single();
  if (trasladoError) throw new Error(trasladoError.message);

  const { error: itemsError } = await supabase
    .from("recogida_traslado_items")
    .insert(
      motos.map((m) => ({
        traslado_id: traslado.id,
        garaje_moto_id: m.id,
        estado: "enviada",
      })),
    );
  if (itemsError) throw new Error(itemsError.message);

  const { error: updateError } = await supabase
    .from("garaje_motos")
    .update({ actualidad: "transito" })
    .in(
      "id",
      motos.map((m) => m.id),
    );
  if (updateError) throw new Error(updateError.message);

  revalidateRecogidas();
  return { ok: true as const, trasladoId: traslado.id as string };
}

const confirmarItemSchema = z.object({
  itemId: z.string().uuid(),
  resultado: z.enum(["recibida", "no_llego"]),
  notas: z.string().trim().optional(),
});

export async function confirmarRecogidaTrasladoItem(
  input: z.infer<typeof confirmarItemSchema>,
) {
  await requirePermiso("recogidas.recibir");

  const parsed = confirmarItemSchema.parse(input);
  const supabase = await assertAdmin();
  const autor = await sessionUsername();

  const { data: item, error } = await supabase
    .from("recogida_traslado_items")
    .select(
      "id, estado, garaje_moto_id, traslado_id, recogida_traslados(destino_parqueadero_id, destino_direccion)",
    )
    .eq("id", parsed.itemId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!item) throw new Error("Ítem de traslado no encontrado.");
  if (item.estado !== "enviada") {
    throw new Error("Este ítem ya fue confirmado.");
  }

  const traslado = Array.isArray(item.recogida_traslados)
    ? item.recogida_traslados[0]
    : item.recogida_traslados;

  const { error: itemError } = await supabase
    .from("recogida_traslado_items")
    .update({
      estado: parsed.resultado,
      recibido_por: autor,
      recibido_at: new Date().toISOString(),
      notas: parsed.notas?.trim() || null,
    })
    .eq("id", parsed.itemId);
  if (itemError) throw new Error(itemError.message);

  if (parsed.resultado === "recibida" && traslado) {
    const notas = traslado.destino_direccion
      ? `Parqueadero particular: ${traslado.destino_direccion}`
      : null;
    const { error: motoError } = await supabase
      .from("garaje_motos")
      .update({
        parqueadero_id: traslado.destino_parqueadero_id,
        actualidad: "recogida",
        ...(notas ? { notas } : {}),
      })
      .eq("id", item.garaje_moto_id);
    if (motoError) throw new Error(motoError.message);
  } else if (parsed.resultado === "no_llego") {
    const { error: motoError } = await supabase
      .from("garaje_motos")
      .update({ actualidad: "recogida" })
      .eq("id", item.garaje_moto_id);
    if (motoError) throw new Error(motoError.message);
  }

  revalidateRecogidas();
  return { ok: true as const };
}

const confirmarLoteSchema = z.object({
  trasladoId: z.string().uuid(),
  resultado: z.enum(["recibida", "no_llego"]),
});

export async function confirmarRecogidaTrasladoLote(
  input: z.infer<typeof confirmarLoteSchema>,
) {
  await requirePermiso("recogidas.recibir");

  const parsed = confirmarLoteSchema.parse(input);
  const supabase = await assertAdmin();

  const { data: items, error } = await supabase
    .from("recogida_traslado_items")
    .select("id")
    .eq("traslado_id", parsed.trasladoId)
    .eq("estado", "enviada");
  if (error) throw new Error(error.message);
  if (!items?.length) throw new Error("No hay ítems pendientes.");

  for (const item of items) {
    await confirmarRecogidaTrasladoItem({
      itemId: item.id,
      resultado: parsed.resultado,
    });
  }

  return { ok: true as const, count: items.length };
}

/** Liberar para venta: pasa a patio (mantenimiento) y la compra sale de En calle. */
export async function liberarRecogidaParaVenta(garajeMotoId: string) {
  await requirePermiso(["recogidas.liberar", "garaje.liberar"]);

  const { liberarGarajeMotoParaVenta } = await import(
    "@/lib/actions/admin-actions"
  );
  const result = await liberarGarajeMotoParaVenta({ garajeMotoId });

  const supabase = await assertAdmin();
  await supabase
    .from("garaje_motos")
    .update({ actualidad: null })
    .eq("id", garajeMotoId);

  revalidateRecogidas();
  return result;
}

export async function devolverRecogidaAlCliente(garajeMotoId: string) {
  await requirePermiso(["recogidas.devolver", "garaje.devolver"]);

  const { devolverGarajeMotoAlCliente } = await import(
    "@/lib/actions/admin-actions"
  );
  const result = await devolverGarajeMotoAlCliente({ garajeMotoId });

  const supabase = await assertAdmin();
  await supabase
    .from("garaje_motos")
    .update({ actualidad: "devuelta" })
    .eq("id", garajeMotoId);

  revalidateRecogidas();
  return result;
}

export async function buscarProductosAlistamiento(q: string) {
  await requirePermiso("recogidas.ver");
  const rows = await searchProductos(q, 12);
  return rows.map((p) => ({
    id: p.id,
    nombre: p.nombre,
    sku: p.sku,
    precio: p.precio,
    costo: p.costo ?? 0,
    stock: p.stock,
    imagenUrl: getStoragePublicUrl(
      STORAGE_BUCKETS.inventarioImagenes,
      p.imagen_url,
    ),
  }));
}

const alistamientoSchema = z.object({
  garajeMotoId: z.string().uuid(),
  mecanicoId: z.number().int().positive(),
  lineas: z
    .array(
      z.discriminatedUnion("tipo", [
        z.object({
          tipo: z.literal("producto"),
          productoId: z.number().int().positive(),
          cantidad: z.number().int().positive().max(99),
        }),
        z.object({
          tipo: z.literal("mano_obra"),
          nombre: z.string().trim().min(2).max(80),
          precio: z.number().int().nonnegative().max(50_000_000),
        }),
      ]),
    )
    .min(1)
    .max(40),
});

export async function listarMecanicosAlistamiento() {
  await requirePermiso("recogidas.ver");
  const supabase = await assertAdmin();
  const { data, error } = await supabase
    .from("mecanicos")
    .select("id, nombre")
    .eq("activo", true)
    .order("nombre");
  if (error) throw new Error(error.message);
  return (data ?? []) as Array<{ id: number; nombre: string }>;
}

/** Guarda productos y mano de obra de un alistamiento y lo anota en la bitácora. */
export async function guardarAlistamiento(
  input: z.infer<typeof alistamientoSchema>,
) {
  await requirePermiso(["recogidas.actualidad", "garaje.mantenimiento"]);
  const parsed = alistamientoSchema.parse(input);
  const supabase = await assertAdmin();
  const autor = await sessionUsername();

  const { data: moto, error: motoError } = await supabase
    .from("garaje_motos")
    .select("id, placa, modelo, color, cliente_nombre, user_moto_compra_id")
    .eq("id", parsed.garajeMotoId)
    .maybeSingle();
  if (motoError) throw new Error(motoError.message);
  if (!moto) throw new Error("Moto no encontrada.");

  const { data: mecanico, error: mecanicoError } = await supabase
    .from("mecanicos")
    .select("id, nombre")
    .eq("id", parsed.mecanicoId)
    .eq("activo", true)
    .maybeSingle();
  if (mecanicoError) throw new Error(mecanicoError.message);
  if (!mecanico) throw new Error("Elige un mecánico activo.");

  const productos = new Map<number, number>();
  for (const linea of parsed.lineas) {
    if (linea.tipo !== "producto") continue;
    productos.set(
      linea.productoId,
      (productos.get(linea.productoId) ?? 0) + linea.cantidad,
    );
  }

  const precios = new Map<
    number,
    { nombre: string; precio: number; costo: number; stock: number }
  >();
  if (productos.size) {
    const { data, error } = await supabase
      .from("inventario_productos")
      .select("id, nombre, precio, costo, stock")
      .in("id", [...productos.keys()]);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) {
      precios.set(row.id as number, {
        nombre: row.nombre as string,
        precio: (row.precio as number) ?? 0,
        costo: (row.costo as number) ?? 0,
        stock: (row.stock as number) ?? 0,
      });
    }
    for (const [id, cantidad] of productos) {
      const prod = precios.get(id);
      if (!prod) throw new Error("Producto no encontrado.");
      if (prod.stock < cantidad) {
        throw new Error(
          `Stock insuficiente de ${prod.nombre} (hay ${prod.stock}).`,
        );
      }
    }
  }

  const items: Array<{
    tipo: "producto" | "mano_obra";
    producto_id: number | null;
    nombre: string;
    cantidad: number;
    precio_unitario: number;
    costo_unitario: number;
  }> = [];
  for (const linea of parsed.lineas) {
    if (linea.tipo === "producto") {
      const prod = precios.get(linea.productoId)!;
      items.push({
        tipo: "producto",
        producto_id: linea.productoId,
        nombre: prod.nombre,
        cantidad: linea.cantidad,
        precio_unitario: prod.precio,
        costo_unitario: prod.costo,
      });
    } else {
      items.push({
        tipo: "mano_obra",
        producto_id: null,
        nombre: linea.nombre,
        cantidad: 1,
        precio_unitario: linea.precio,
        costo_unitario: 0,
      });
    }
  }
  const total = items.reduce(
    (sum, item) =>
      item.tipo === "producto"
        ? sum + item.cantidad * item.precio_unitario
        : sum,
    0,
  );
  const totalCosto = items.reduce(
    (sum, item) => sum + item.cantidad * item.costo_unitario,
    0,
  );
  const totalManoObra = items.reduce(
    (sum, item) =>
      item.tipo === "mano_obra" ? sum + item.precio_unitario : sum,
    0,
  );

  const { data: header, error: headerError } = await supabase
    .from("garaje_alistamientos")
    .insert({
      garaje_moto_id: parsed.garajeMotoId,
      total,
      total_costo: totalCosto,
      mecanico_id: parsed.mecanicoId,
      created_by: autor,
    })
    .select("id")
    .single();
  if (headerError) throw new Error(headerError.message);

  const descontados: Array<{ id: number; cantidad: number }> = [];
  let ordenId: string | null = null;
  try {
    for (const [id, cantidad] of productos) {
      const { error: stockError } = await supabase.rpc(
        "descontar_stock_fifo_ubicaciones",
        { p_producto_id: id, p_cantidad: cantidad },
      );
      if (stockError) throw new Error(stockError.message);
      descontados.push({ id, cantidad });
    }

    const { error: itemsError } = await supabase
      .from("garaje_alistamiento_items")
      .insert(items.map((item) => ({ ...item, alistamiento_id: header.id })));
    if (itemsError) throw new Error(itemsError.message);

    const resumen = items
      .map((item) =>
        item.cantidad > 1 ? `${item.nombre} ×${item.cantidad}` : item.nombre,
      )
      .join(", ");

    const { data: orden, error: ordenError } = await supabase
      .from("ordenes_taller")
      .insert({
        user_moto_compra_id: moto.user_moto_compra_id,
        placa: (moto.placa as string | null)?.trim().toUpperCase() || null,
        modelo: (moto.modelo as string | null)?.trim() || "Sin modelo",
        color: (moto.color as string | null)?.trim() || null,
        contacto_nombre: (moto.cliente_nombre as string | null)?.trim() || null,
        descripcion_falla: `Alistamiento. ${resumen}`,
        mecanico_id: parsed.mecanicoId,
        estado: "recibida",
        es_alistamiento: true,
        fotos: [],
        created_by: autor,
      })
      .select("id")
      .single();
    if (ordenError) throw new Error(ordenError.message);
    ordenId = orden.id as string;

    const { error: linkError } = await supabase
      .from("garaje_alistamientos")
      .update({ orden_taller_id: ordenId })
      .eq("id", header.id);
    if (linkError) throw new Error(linkError.message);

    const { error: notaError } = await supabase.from("recogida_novedades").insert({
      garaje_moto_id: parsed.garajeMotoId,
      texto: `Alistamiento: ${resumen}. Costo ${formatCop(totalCosto)}. Venta ${formatCop(total)}. Mano de obra ${formatCop(totalManoObra)}. Mecánico ${mecanico.nombre}.${productos.size ? " Stock descontado." : ""}`,
      creado_por: autor,
    });
    if (notaError) throw new Error(notaError.message);
  } catch (e) {
    if (ordenId) {
      await supabase.from("ordenes_taller").delete().eq("id", ordenId);
    }
    for (const d of descontados) {
      await supabase.rpc("devolver_stock_ubicacion", {
        p_producto_id: d.id,
        p_cantidad: d.cantidad,
        p_ubicacion: "Soluciones",
      });
    }
    await supabase.from("garaje_alistamientos").delete().eq("id", header.id);
    throw e instanceof Error ? e : new Error("No se pudo guardar.");
  }

  revalidateRecogidas();
  revalidatePath("/inventario");
  revalidatePath("/taller");
  return {
    ok: true as const,
    total,
    totalCosto,
    totalManoObra,
    mecanico: mecanico.nombre as string,
    creadoPor: autor,
  };
}
