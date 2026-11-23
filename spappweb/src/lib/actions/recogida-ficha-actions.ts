"use server";

import { requirePermiso } from "@/lib/auth/acceso";
import {
  getRecogidaContratosHistorial,
  getRecogidaDocumentosEstado,
  getRecogidaMantenimiento,
  getRecogidaAlistamientos,
  getRecogidaNovedades,
  getRecogidaTallerHistorial,
} from "@/lib/recogidas/queries";
import { createAdminClient } from "@/lib/supabase/admin";
import type { GarajeMotoRow } from "@/lib/pipeline/types";
import { parseClienteSello } from "@/lib/pipeline/types";

async function leerMotoFicha(garajeMotoId: string): Promise<GarajeMotoRow> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("garaje_motos")
    .select(
      "id, parqueadero_id, placa, placa_foto_url, referencia, modelo, color, origen, condicion, estado, actualidad, traspaso_hecho, comprador_nombre, doc_manifiesto_path, doc_tarjeta_propiedad_path, doc_soat_path, doc_tecno_path, aliado, apple_id, gps_imei, moto_para_recoger_id, user_moto_compra_id, fuente, fuente_ref, cliente_nombre, cliente_cedula, cuota_inicial, cuota_diaria, monto_visita, notas, created_at, updated_at, garaje_parqueaderos(nombre, slug, direccion), motos_para_recoger(fecha_recogida, user_id, estado), user_moto_compra!garaje_motos_user_moto_compra_id_fkey(user_id, estado, estado_fisico, users(user, sello))",
    )
    .eq("id", garajeMotoId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Moto no encontrada.");

  const row = data as {
    id: string;
    parqueadero_id: number | null;
    placa: string | null;
    placa_foto_url: string | null;
    referencia: string;
    modelo: string;
    color: string;
    origen: GarajeMotoRow["origen"];
    condicion: GarajeMotoRow["condicion"];
    estado: GarajeMotoRow["estado"];
    actualidad: GarajeMotoRow["actualidad"];
    traspaso_hecho: boolean | null;
    comprador_nombre: string | null;
    doc_manifiesto_path: string | null;
    doc_tarjeta_propiedad_path: string | null;
    doc_soat_path: string | null;
    doc_tecno_path: string | null;
    aliado: string | null;
    apple_id: string | null;
    gps_imei: string | null;
    moto_para_recoger_id: string | null;
    user_moto_compra_id: string | null;
    fuente: GarajeMotoRow["fuente"];
    fuente_ref: string | null;
    cliente_nombre: string | null;
    cliente_cedula: string | null;
    cuota_inicial: number | null;
    cuota_diaria: number | null;
    monto_visita: number | null;
    notas: string | null;
    created_at: string;
    updated_at: string;
    garaje_parqueaderos:
      | { nombre: string; slug: string | null; direccion: string | null }
      | { nombre: string; slug: string | null; direccion: string | null }[]
      | null;
    motos_para_recoger:
      | { fecha_recogida: string | null; user_id: number; estado?: string | null }
      | { fecha_recogida: string | null; user_id: number; estado?: string | null }[]
      | null;
    user_moto_compra:
      | {
          user_id: number;
          estado?: string | null;
          estado_fisico?: string | null;
          users:
            | { user: string; sello?: string | null }
            | { user: string; sello?: string | null }[]
            | null;
        }
      | {
          user_id: number;
          estado?: string | null;
          estado_fisico?: string | null;
          users:
            | { user: string; sello?: string | null }
            | { user: string; sello?: string | null }[]
            | null;
        }[]
      | null;
  };

  const parq = Array.isArray(row.garaje_parqueaderos)
    ? row.garaje_parqueaderos[0]
    : row.garaje_parqueaderos;
  const recoger = Array.isArray(row.motos_para_recoger)
    ? row.motos_para_recoger[0]
    : row.motos_para_recoger;
  const compra = Array.isArray(row.user_moto_compra)
    ? row.user_moto_compra[0]
    : row.user_moto_compra;
  const users = compra?.users;
  const user = Array.isArray(users) ? users[0] : users;

  const moto: GarajeMotoRow = {
    id: row.id,
    parqueadero_id: row.parqueadero_id,
    parqueadero_nombre: parq?.nombre ?? null,
    parqueadero_direccion: parq?.direccion ?? null,
    parqueadero_slug: parq?.slug ?? null,
    placa: row.placa,
    placa_foto_url: row.placa_foto_url,
    referencia: row.referencia,
    modelo: row.modelo,
    color: row.color,
    origen: row.origen,
    condicion: row.condicion,
    estado: row.estado,
    actualidad: row.actualidad,
    estado_fisico: compra?.estado_fisico ?? null,
    cola_estado: recoger?.estado ?? null,
    compra_estado: compra?.estado ?? null,
    traspaso_hecho: row.traspaso_hecho,
    comprador_nombre: row.comprador_nombre,
    doc_manifiesto_path: row.doc_manifiesto_path,
    doc_tarjeta_propiedad_path: row.doc_tarjeta_propiedad_path,
    doc_soat_path: row.doc_soat_path,
    doc_tecno_path: row.doc_tecno_path,
    aliado: row.aliado,
    apple_id: row.apple_id,
    gps_imei: row.gps_imei,
    moto_para_recoger_id: row.moto_para_recoger_id,
    user_moto_compra_id: row.user_moto_compra_id,
    fuente: row.fuente ?? "bga",
    fuente_ref: row.fuente_ref ?? null,
    cliente_nombre: row.cliente_nombre ?? null,
    cliente_cedula: row.cliente_cedula ?? null,
    cuota_inicial: row.cuota_inicial,
    cuota_diaria: row.cuota_diaria,
    monto_visita: row.monto_visita,
    notas: row.notas,
    created_at: row.created_at,
    updated_at: row.updated_at,
    fecha_recogida: recoger?.fecha_recogida ?? row.created_at,
    origen_user_id: compra?.user_id ?? recoger?.user_id ?? null,
    origen_user_name: user?.user ?? row.cliente_nombre ?? null,
    origen_user_sello: parseClienteSello(user?.sello),
  };
  return moto;
}

/** Solo la moto, para abrir la ficha sin esperar historial ni documentos. */
export async function loadRecogidaMoto(garajeMotoId: string) {
  await requirePermiso("recogidas.ver");
  return leerMotoFicha(garajeMotoId);
}

export async function loadRecogidaFicha(garajeMotoId: string) {
  await requirePermiso("recogidas.ver");
  const moto = await leerMotoFicha(garajeMotoId);

  const contratosP = getRecogidaContratosHistorial(moto.placa, {
    fuente: moto.fuente ?? "bga",
    clienteNombre: moto.cliente_nombre ?? moto.origen_user_name,
    clienteCedula: moto.cliente_cedula,
  });

  const [contratos, docs, taller, mantenimiento, alistamientos, novedades] =
    await Promise.all([
    contratosP,
    contratosP.then((lista) =>
      getRecogidaDocumentosEstado({
        placa: moto.placa,
        userMotoCompraId: moto.user_moto_compra_id,
        docManifiestoPath: moto.doc_manifiesto_path,
        docTarjetaPath: moto.doc_tarjeta_propiedad_path ?? null,
        docSoatPath: moto.doc_soat_path ?? null,
        docTecnoPath: moto.doc_tecno_path ?? null,
        aliado: moto.aliado ?? null,
        appleId: moto.apple_id,
        gpsImei: moto.gps_imei,
        fuente: moto.fuente ?? "bga",
        clienteNombre: moto.cliente_nombre ?? moto.origen_user_name,
        clienteCedula: moto.cliente_cedula,
        contratosCount: lista.length,
      }),
    ),
    getRecogidaTallerHistorial({
      placa: moto.placa,
      userMotoCompraId: moto.user_moto_compra_id,
    }),
    getRecogidaMantenimiento(moto.id),
    getRecogidaAlistamientos(moto.id),
    getRecogidaNovedades(moto.id),
  ]);

  return {
    moto,
    docs,
    contratos,
    taller,
    mantenimiento,
    alistamientos,
    novedades,
  };
}
