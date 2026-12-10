import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { STORAGE_BUCKETS } from "@/lib/supabase/storage-buckets";
import { getStoragePublicUrl } from "@/lib/utils/storage-urls";
import { cobraCuotaAdelantada } from "@/lib/moto-payment";
import { buildClientPipeline } from "@/lib/pipeline/step-logic";
import { formatDate, parseDateOnlyYmd } from "@/lib/utils/format-date";
import type {
  BikeRow,
  ClienteFacturacion,
  ClientPipeline,
  ClientSearchResult,
  CongelamientoActivo,
  DigitalContractRow,
  InboxListItem,
  InboxQueue,
  InboxQueueId,
  InventarioCategoriaRow,
  InventarioProductoNovedadRow,
  InventarioProductoRow,
  InventarioTrasladoRow,
  CompraProductoCreditoRow,
  ProductoCreditoRow,
  GarajeMotoRow,
  GarajeMotoVendidaRow,
  GarajeMantenimientoItemRow,
  GarajeParqueaderoRow,
  VendidaEstadoFisico,
  VendidaMotoRow,
  MorosoEstado,
  MorosoRow,
  MotoParaRecogerRow,
  MotoRecogerEstado,
  MultaPendienteResumen,
  AtrasoSnapshot,
  PagoHistorialRow,
  PagoRow,
  RentingResumen,
  SolicitudTallerRow,
  TarifaPagadaRow,
  TarjetaPropiedadRow,
  UserDocumentRow,
  UserMotoCompraRow,
  UserRow,
  UserTrackingRow,
  EquipoVisitaDetalleItem,
  EquipoVisitasDetalle,
  VisitaRow,
  VisitadorRow,
} from "@/lib/pipeline/types";
import { parseClienteSello } from "@/lib/pipeline/types";
import {
  cuotasFromMonto,
  describeMontoVariacion,
} from "@/lib/payments/payment-metrics";
import {
  DIAS_MORA_BANDEJA,
  DIAS_RECOGER_BANDEJA,
  compraEnBandejaHoy,
  mergeRentingResumenWithAtraso,
  motoYaRecogida,
  puedeMarcarMotoRecogida,
} from "@/lib/pipeline/mora-utils";
import { compareClientSearchResults } from "@/lib/clientes/clientes-list-filters";
import { saldoPendiente } from "@/lib/pipeline/multas";
import { formatCop } from "@/lib/utils/format";
import {
  getAdminClientReferralScope,
  isPostDeliveryCompraEstado,
  referralAllowedForScopedAdmin,
  referralMatchesAdminScope,
  SCOPED_ADMIN_HIDDEN_QUEUES,
  SCOPED_ADMIN_POST_DELIVERY_ESTADOS,
} from "@/lib/auth/admin-client-scope";
import {
  buildReferralLeaderboard,
  GUILLEN_INBOX_CUTOFF_ISO,
  isHiddenReferral,
  isSegregatedInboxReferral,
  purchaseLeaderboardReferral,
  rankLeaderboard,
  referralLabel,
  resolveReferralSource,
  type LeaderboardRow,
  type ReferralLeaderboardRow,
} from "@/lib/referrals";

/** Clientes del referral scoped que aún no tienen moto entregada/saldada. */
async function loadScopedClientUserIds(
  supabase: ReturnType<typeof createAdminClient>,
  scope: string | null,
): Promise<Set<number> | null> {
  if (!scope) return null;
  const { data, error } = await supabase
    .from("users_documents")
    .select("user_id")
    .eq("referral_source", scope);
  if (error) throw new Error(error.message);

  const ids = new Set((data ?? []).map((d) => d.user_id as number));
  if (ids.size === 0) return ids;

  const { data: delivered, error: deliveredError } = await supabase
    .from("user_moto_compra")
    .select("user_id")
    .in("user_id", [...ids])
    .in("estado", [...SCOPED_ADMIN_POST_DELIVERY_ESTADOS]);
  if (deliveredError) throw new Error(deliveredError.message);

  for (const row of delivered ?? []) {
    ids.delete(row.user_id as number);
  }
  return ids;
}

function normalizeVisita(raw: unknown): VisitaRow | null {
  if (!raw) return null;
  const v = raw as VisitaRow;
  return {
    ...v,
    evidencia_fotos: v.evidencia_fotos ?? [],
    evidencia_videos: v.evidencia_videos ?? [],
    ubicacion_verificada: v.ubicacion_verificada ?? null,
    fecha_completada: v.fecha_completada ?? null,
    notas_visita: v.notas_visita ?? null,
  };
}

function joinUser(raw: unknown): UserRow | null {
  if (!raw) return null;
  if (Array.isArray(raw)) {
    const first = raw[0] as Record<string, unknown> | undefined;
    if (!first) return null;
    return { id: Number(first.id), user: String(first.user) };
  }
  const obj = raw as Record<string, unknown>;
  return { id: Number(obj.id), user: String(obj.user) };
}

/** Select anidado para enriquecer filas del inbox (nombre, celular, selfie). */
const INBOX_USER_SELECT =
  "users(id, user, users_documents(selfie_url, referral_source), digital_contracts(hoja_vida_data, created_at))";

type InboxNestedUser = {
  id: number;
  user: string;
  users_documents:
    | { selfie_url: string | null; referral_source: string | null }
    | { selfie_url: string | null; referral_source: string | null }[]
    | null;
  digital_contracts:
    | { hoja_vida_data: Record<string, unknown>; created_at: string }
    | { hoja_vida_data: Record<string, unknown>; created_at: string }[]
    | null;
};

function inboxClientFromUser(
  usersRaw: InboxNestedUser | InboxNestedUser[] | null | undefined,
  fallbackUserId: number,
  nameFallback?: string | null,
  celularFallback?: string | null,
): Pick<
  InboxListItem,
  "username" | "displayName" | "cedula" | "celular" | "selfieUrl"
> {
  const users = Array.isArray(usersRaw) ? usersRaw[0] : usersRaw;
  const cedula = users?.user ? String(users.user) : null;

  const docsRaw = users?.users_documents;
  const doc = Array.isArray(docsRaw) ? docsRaw[0] : docsRaw;
  const selfieUrl = doc?.selfie_url ? String(doc.selfie_url) : null;

  const contractsRaw = users?.digital_contracts;
  const contracts = Array.isArray(contractsRaw)
    ? contractsRaw
    : contractsRaw
      ? [contractsRaw]
      : [];
  const latest = [...contracts].sort(
    (a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  )[0];
  const hoja = latest?.hoja_vida_data ?? {};
  const nombre = String(hoja.nombre_completo ?? "").trim();
  const celularHoja = String(hoja.celular ?? "").trim();
  const celular =
    celularHoja ||
    (celularFallback?.trim() ? celularFallback.trim() : null);

  return {
    username: cedula ?? `#${fallbackUserId}`,
    displayName:
      nombre ||
      nameFallback?.trim() ||
      cedula ||
      `Cliente ${fallbackUserId}`,
    cedula,
    celular,
    selfieUrl,
  };
}

function inboxBikeImage(
  bikeRaw:
    | { imagen_url: string | null }
    | { imagen_url: string | null }[]
    | null
    | undefined,
): string | null {
  const bike = Array.isArray(bikeRaw) ? bikeRaw[0] : bikeRaw;
  return bike?.imagen_url ? String(bike.imagen_url) : null;
}

type InboxCompraEstado = {
  estado?: string | null;
  estado_fisico?: string | null;
};

function inboxNestedCompra(raw: unknown): InboxCompraEstado | null {
  if (!raw) return null;
  const row = Array.isArray(raw) ? raw[0] : raw;
  if (!row || typeof row !== "object") return null;
  return row as InboxCompraEstado;
}

function countBandejaHoy(rows: { user_moto_compra?: unknown }[] | null): number {
  return (rows ?? []).filter((row) =>
    compraEnBandejaHoy(inboxNestedCompra(row.user_moto_compra)),
  ).length;
}

/** En calle = crédito entregada cuya unidad sigue con el cliente. */
const VENDIDA_FUERA_DE_CALLE = new Set<VendidaEstadoFisico>([
  "recogida",
  "robada",
  "en_transito",
  "en_patio",
]);

export async function getClientPipeline(
  userId: number,
): Promise<ClientPipeline | null> {
  const supabase = createAdminClient();
  const clientScope = await getAdminClientReferralScope();

  const { data: user, error: userError } = await supabase
    .from("users")
    .select("id, user, vigilado, nota_vigilancia")
    .eq("id", userId)
    .maybeSingle();

  // Error de red/Supabase ≠ cliente inexistente (antes caía en 404 engañoso).
  if (userError) throw new Error(userError.message);
  if (!user) return null;

  const { data: document, error: documentError } = await supabase
    .from("users_documents")
    .select(
      "id, user_id, estado_solicitud, betado, motivo_rechazo, document_front_url, document_back_url, selfie_url, ubicacion_solicitud, referral_source, hora_actualizacion, created_at",
    )
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (documentError) throw new Error(documentError.message);

  if (
    !referralAllowedForScopedAdmin(
      (document?.referral_source as string | null | undefined) ?? null,
      clientScope,
    )
  ) {
    return null;
  }

  const [
    { data: contract, error: contractError },
    { data: visita, error: visitaError },
    { data: compra, error: compraError },
    { data: tracking },
    { data: tarifas },
    { data: moroso },
    { data: recoger },
  ] = await Promise.all([
    supabase
      .from("digital_contracts")
      .select(
        "id, user_id, users_documents_id, status, hoja_vida_data, contrato_data, admin_data, signature_path, hoja_vida_pdf_path, contrato_pdf_path, signed_at, created_at, updated_at",
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("visitas")
      .select(
        "id, user_id, digital_contract_id, visitador_id, estado, cliente_nombre, cliente_celular, direccion_visita, barrio, fecha_programada, notas, evidencia_fotos, evidencia_videos, ubicacion_verificada, fecha_completada, notas_visita, created_at, updated_at, visitadores(id, nombre, foto_url, telefono, activo, user_id)",
      )
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("user_moto_compra")
      .select(
        "id, user_id, bike_id, modelo, color, frecuencia_pago, cuota_inicial_monto, monto_cuota_periodo, monto_cuota_adelantada, monto_visita_monto, monto_total_primer_pago, estado, pago_inicial_confirmado, pago_cuota_confirmado, pago_visita_confirmado, placa, chasis, serial_motor, referencia, fecha_entrega, estado_fisico, doc_tarjeta_propiedad_path, doc_soat_path, doc_tecno_path, seleccionado_at, admin_data",
      )
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("users_tracking")
      .select("id, user_id, seguimiento, ubicacion_1")
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("tarifas_pagadas")
      .select(
        "id, user_moto_compra_id, user_id, numero_periodo, fecha_vencimiento, monto_esperado, monto_pagado, estado, pagada_at, confirmada_por, notas, tipo, motivo",
      )
      .eq("user_id", userId)
      .order("numero_periodo"),
    supabase
      .from("morosos")
      .select(
        "id, user_moto_compra_id, user_id, tarifa_vencida_id, dias_atraso, monto_adeudado, estado, fecha_ingreso",
      )
      .eq("user_id", userId)
      .eq("estado", "activo")
      .maybeSingle(),
    supabase
      .from("motos_para_recoger")
      .select(
        "id, user_moto_compra_id, moroso_id, user_id, dias_atraso, monto_adeudado, estado, fecha_ingreso, fecha_recogida, notas",
      )
      .eq("user_id", userId)
      .order("fecha_ingreso", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (contractError) throw new Error(contractError.message);
  if (visitaError) throw new Error(visitaError.message);
  if (compraError) throw new Error(compraError.message);

  // Opinilla: deja de ver al cliente cuando ya le entregaron la moto.
  if (clientScope && isPostDeliveryCompraEstado(compra?.estado as string | null)) {
    return null;
  }

  // Alinea estado_fisico si la fila ya está recogida pero la compra quedó en activa.
  if (
    compra &&
    recoger?.estado === "recogida" &&
    (compra as { estado_fisico?: string | null }).estado_fisico !== "recogida"
  ) {
    await supabase
      .from("user_moto_compra")
      .update({ estado_fisico: "recogida" })
      .eq("id", compra.id);
    (compra as { estado_fisico?: string | null }).estado_fisico = "recogida";
  }

  const compraId = (compra as { id?: string } | null)?.id ?? null;
  const emptyList = Promise.resolve({ data: [] as unknown[] });
  const emptyOne = Promise.resolve({ data: null });

  const [
    { data: atrasoRow },
    { data: congelamientoRow },
    { data: pagos },
    { data: compraProductosCredito },
  ] = await Promise.all([
    compraId
      ? supabase
          .from("atrasos")
          .select("dias_atraso, monto_adeudado, estado")
          .eq("user_moto_compra_id", compraId)
          .maybeSingle()
      : emptyOne,
    compraId
      ? supabase
          .from("congelamientos_cuotas")
          .select("dias, created_at")
          .eq("user_moto_compra_id", compraId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : emptyOne,
    compraId
      ? supabase
          .from("pagos")
          .select(
            "id, user_moto_compra_id, user_id, monto, referencia, comprobante_url, contexto_pago, fecha_comprobante, confirmado_at, tarifa_objetivo_id, compra_producto_credito_id, estado, medio_pago_admin, cobro_grupo_id, created_at, recargo_datafono",
          )
          .eq("user_moto_compra_id", compraId)
          .eq("estado", "confirmado")
          .order("confirmado_at", { ascending: false })
      : emptyList,
    compraId
      ? supabase
          .from("compra_productos_credito")
          .select(
            "id, user_moto_compra_id, user_id, producto_credito_id, inventario_producto_id, ubicacion, nombre, cuota_inicial_monto, cuota_diaria_monto, plazo_dias, cantidad, notas, created_at",
          )
          .eq("user_moto_compra_id", compraId)
          .order("created_at")
      : emptyList,
  ]);

  const congelamiento = buildCongelamientoActivo(
    congelamientoRow as { dias: number; created_at: string } | null,
  );

  const tarifaRows = (tarifas as TarifaPagadaRow[]) ?? [];

  const rentingResumenFromTarifas = buildRentingResumen(
    compra as UserMotoCompraRow | null,
    tarifaRows,
  );
  const rentingResumen = mergeRentingResumenWithAtraso(
    compra as UserMotoCompraRow | null,
    rentingResumenFromTarifas,
    (atrasoRow as AtrasoSnapshot | null) ?? null,
  );

  const pagoRows = (pagos as PagoRow[]) ?? [];

  const productosCreditoRows =
    (compraProductosCredito as CompraProductoCreditoRow[]) ?? [];

  const productoIds = productosCreditoRows.map((p) => p.id);
  const pagoIds = pagoRows.map((p) => p.id);

  const [{ data: tarifasProductoCredito }, { data: aplicaciones }] =
    await Promise.all([
      productoIds.length > 0
        ? supabase
            .from("tarifas_producto_credito")
            .select(
              "id, compra_producto_credito_id, user_id, numero_periodo, fecha_vencimiento, monto_esperado, monto_pagado, estado, pagada_at, confirmada_por, notas",
            )
            .in("compra_producto_credito_id", productoIds)
            .order("numero_periodo", { ascending: true })
        : emptyList,
      pagoIds.length > 0
        ? supabase
            .from("pago_tarifa_aplicaciones")
            .select("pago_id, tarifa_id")
            .in("pago_id", pagoIds)
        : emptyList,
    ]);

  const pagosHistorial = buildPagosHistorial(
    compra as UserMotoCompraRow | null,
    pagoRows,
    tarifaRows,
    productosCreditoRows,
  );

  const comprobanteByTarifaId = buildComprobanteByTarifa(
    pagoRows,
    (aplicaciones as { pago_id: string; tarifa_id: string }[]) ?? [],
  );

  return buildClientPipeline({
    user: user as UserRow,
    document: (document as UserDocumentRow | null) ?? null,
    contract: (contract as DigitalContractRow | null) ?? null,
    visita: normalizeVisita(visita),
    compra: (compra as UserMotoCompraRow | null) ?? null,
    tracking: (tracking as UserTrackingRow | null) ?? null,
    tarifas: tarifaRows,
    moroso: (moroso as MorosoRow | null) ?? null,
    recoger: (recoger as MotoParaRecogerRow | null) ?? null,
    atraso: (atrasoRow as AtrasoSnapshot | null) ?? null,
    congelamiento,
    rentingResumen,
    pagosHistorial,
    pagos: pagoRows,
    comprobanteByTarifaId,
    compraProductosCredito: productosCreditoRows,
    tarifasProductoCredito:
      (tarifasProductoCredito as import("@/lib/pipeline/types").TarifaProductoCreditoRow[]) ??
      [],
  });
}

function buildComprobanteByTarifa(
  pagos: PagoRow[],
  aplicaciones: { pago_id: string; tarifa_id: string }[],
): Record<string, string> {
  const urlByPago = new Map<string, string>();
  for (const pago of pagos) {
    if (pago.comprobante_url) urlByPago.set(pago.id, pago.comprobante_url);
  }

  const out: Record<string, string> = {};
  for (const pago of pagos) {
    if (pago.tarifa_objetivo_id && pago.comprobante_url) {
      out[pago.tarifa_objetivo_id] = pago.comprobante_url;
    }
  }
  for (const app of aplicaciones) {
    const url = urlByPago.get(app.pago_id);
    if (url) out[app.tarifa_id] = url;
  }
  return out;
}

const MS_POR_DIA = 1000 * 60 * 60 * 24;

/**
 * Un congelamiento pospone los vencimientos `dias` días desde que se aplicó.
 * Se considera "activo" mientras ese periodo de gracia no haya expirado.
 */
function buildCongelamientoActivo(
  row: { dias: number; created_at: string } | null,
): CongelamientoActivo | null {
  if (!row) return null;

  const fin = new Date(row.created_at);
  fin.setDate(fin.getDate() + row.dias);

  const diasRestantes = Math.ceil((fin.getTime() - Date.now()) / MS_POR_DIA);
  if (diasRestantes <= 0) return null;

  return { dias: row.dias, diasRestantes, hasta: fin.toISOString() };
}

function buildRentingResumen(
  compra: UserMotoCompraRow | null,
  tarifas: TarifaPagadaRow[],
): RentingResumen | null {
  if (!compra || compra.estado !== "entregada") return null;

  const hoy = parseDateOnlyYmd(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Bogota",
    }).format(new Date()),
  );

  let totalPagado = 0;
  let totalAdeudado = 0;
  let cuotasPendientes = 0;
  let cuotasVencidas = 0;
  let diasAtraso: number | null = null;
  let proximoVencimiento: string | null = null;
  const cuotaPeriodo = Number(compra.monto_cuota_periodo) || 0;

  for (const tarifa of tarifas) {
    const pagadoParcial = tarifa.monto_pagado ?? 0;

    // Cuotas del contrato anterior archivadas: no cuentan como deuda activa.
    if (tarifa.estado === "refinanciada") {
      if (pagadoParcial > 0) {
        totalPagado += pagadoParcial;
      }
      continue;
    }

    if (tarifa.estado === "pagada") {
      const pagado = pagadoParcial || tarifa.monto_esperado;
      totalPagado += pagado;
    } else {
      if (pagadoParcial > 0) {
        totalPagado += pagadoParcial;
      }

      if (tarifa.estado === "pendiente") {
        cuotasPendientes++;
        if (!proximoVencimiento) proximoVencimiento = tarifa.fecha_vencimiento;
      } else if (tarifa.estado === "vencida") {
        cuotasVencidas++;
        totalAdeudado += tarifa.monto_esperado - pagadoParcial;
        // ponytail: multas suman deuda pero no días de mora
        if (tarifa.tipo !== "multa") {
          const venc = parseDateOnlyYmd(tarifa.fecha_vencimiento);
          if (venc && hoy) {
            const atraso = Math.floor(
              (Date.UTC(hoy.y, hoy.m - 1, hoy.d) -
                Date.UTC(venc.y, venc.m - 1, venc.d)) /
                (1000 * 60 * 60 * 24),
            );
            if (diasAtraso === null || atraso > diasAtraso) diasAtraso = atraso;
          }
        }
      }
    }
  }

  return {
    totalPagado,
    totalAdeudado,
    // Cuotas en unidad de la frecuencia actual (evita 3.4 al pasar semanal→diario)
    cuotasPagadas: cuotasFromMonto(totalPagado, cuotaPeriodo),
    cuotasPendientes,
    cuotasVencidas,
    diasAtraso,
    proximoVencimiento,
  };
}

function buildPagosHistorial(
  compra: UserMotoCompraRow | null,
  pagos: PagoRow[],
  tarifas: TarifaPagadaRow[],
  productosCredito: CompraProductoCreditoRow[] = [],
): PagoHistorialRow[] {
  if (!compra) return [];

  const tarifaById = new Map(tarifas.map((t) => [t.id, t]));
  const productoById = new Map(productosCredito.map((p) => [p.id, p]));

  return pagos.map((pago) => {
    const tarifa = pago.tarifa_objetivo_id
      ? tarifaById.get(pago.tarifa_objetivo_id)
      : undefined;
    const producto = pago.compra_producto_credito_id
      ? productoById.get(pago.compra_producto_credito_id)
      : undefined;

    let montoEsperado: number | null = null;
    let contextoDetalle: string | null = null;
    if (pago.contexto_pago === "inicial") {
      montoEsperado = compra.cuota_inicial_monto;
    } else if (pago.contexto_pago === "cuota_adelantada") {
      montoEsperado =
        (compra as UserMotoCompraRow).monto_cuota_adelantada ??
        compra.monto_cuota_periodo;
    } else if (pago.contexto_pago === "visita") {
      montoEsperado = compra.monto_visita_monto;
    } else if (pago.contexto_pago === "producto_inicial" && producto) {
      montoEsperado = producto.cuota_inicial_monto * producto.cantidad;
      contextoDetalle = producto.nombre;
    } else if (pago.contexto_pago === "producto_cuota" && producto) {
      const dias = producto.plazo_dias ?? 0;
      montoEsperado =
        producto.cuota_diaria_monto * producto.cantidad * Math.max(dias, 0);
      contextoDetalle = producto.nombre;
    } else if (tarifa) {
      montoEsperado = tarifa.monto_esperado;
    } else if (pago.contexto_pago === "tarifa") {
      montoEsperado = compra.monto_cuota_periodo;
    }

    const cuotasCubiertas =
      pago.contexto_pago === "inicial" ||
      pago.contexto_pago === "visita" ||
      pago.contexto_pago === "producto_inicial"
        ? 0
        : pago.contexto_pago === "producto_cuota" && producto
          ? cuotasFromMonto(
              pago.monto,
              producto.cuota_diaria_monto * producto.cantidad,
            )
          : cuotasFromMonto(pago.monto, compra.monto_cuota_periodo);

    const variacion =
      montoEsperado != null &&
      (pago.contexto_pago === "producto_inicial" ||
        pago.contexto_pago === "producto_cuota")
        ? { label: "—", diff: 0, tone: "exacto" as const }
        : montoEsperado != null
          ? describeMontoVariacion(pago.monto, montoEsperado)
          : { label: "—", diff: 0, tone: "exacto" as const };

    return {
      id: pago.id,
      fecha: pago.fecha_comprobante ?? pago.confirmado_at ?? "",
      monto: pago.monto,
      montoEsperado,
      referencia: pago.referencia,
      contexto_pago: pago.contexto_pago,
      contextoDetalle,
      numeroPeriodo: tarifa?.numero_periodo ?? null,
      cuotasCubiertas,
      variacionLabel: variacion.label,
      variacionTone: variacion.tone,
      comprobante_url: pago.comprobante_url,
    };
  });
}

/** user_ids con solicitud pendiente (users_documents) y sin ninguna visita. */
async function clientUserIdsWithoutVisita(
  supabase: ReturnType<typeof createAdminClient>,
): Promise<number[]> {
  const [{ data: docs }, { data: visitas }] = await Promise.all([
    supabase
      .from("users_documents")
      .select("user_id, referral_source, created_at")
      .eq("estado_solicitud", "pendiente"),
    supabase.from("visitas").select("user_id"),
  ]);
  const withVisita = new Set((visitas ?? []).map((v) => v.user_id as number));
  const ids = new Set<number>();
  for (const d of docs ?? []) {
    if (
      isSegregatedInboxReferral(
        d.referral_source as string | null,
        d.created_at as string | null,
      )
    ) {
      continue;
    }
    const uid = d.user_id as number;
    if (!withVisita.has(uid)) ids.add(uid);
  }
  return [...ids];
}

type MotoSinVisitaRow = {
  id: string;
  user_id: number;
  modelo: string | null;
  color: string | null;
  placa: string | null;
  estado_fisico: string | null;
  bike_table:
    | { imagen_url: string | null }
    | { imagen_url: string | null }[]
    | null;
  users: InboxNestedUser | InboxNestedUser[] | null;
};

/**
 * Entregadas activas (ya en calle / pagando) sin visita completada.
 * «Completar visitas» oculta post-entrega; esta cola las recupera.
 */
async function loadMotosSinVisita(
  supabase: ReturnType<typeof createAdminClient>,
): Promise<MotoSinVisitaRow[]> {
  const [{ data: compras, error: comprasError }, { data: visitas }] =
    await Promise.all([
      supabase
        .from("user_moto_compra")
        .select(
          `id, user_id, modelo, color, placa, estado_fisico, bike_table(imagen_url), ${INBOX_USER_SELECT}`,
        )
        .eq("estado", "entregada"),
      supabase.from("visitas").select("user_id").eq("estado", "completada"),
    ]);
  if (comprasError) throw new Error(comprasError.message);

  const conVisitaCompletada = new Set(
    (visitas ?? []).map((v) => v.user_id as number),
  );

  return ((compras ?? []) as unknown as MotoSinVisitaRow[]).filter((row) => {
    const fisico = (row.estado_fisico ?? "activa") as VendidaEstadoFisico;
    if (VENDIDA_FUERA_DE_CALLE.has(fisico)) return false;
    return !conVisitaCompletada.has(row.user_id);
  });
}

function sinVisitaSubtitle(
  estado: string,
  referralSource?: string | null,
): string {
  const base =
    estado === "aceptada"
      ? "Crédito aprobado · sin visita"
      : estado === "rechazada"
        ? "Crédito rechazado · sin visita"
        : "Solicitud pendiente · sin visita";
  const label = referralLabel(referralSource);
  return label ? `${base} · ${label}` : base;
}

/** Syncs morosos / motos_para_recoger from vista atrasos (cron alone leaves cancelada stuck). */
// ponytail: throttle 60s in-memory; upgrade to Redis/pg advisory lock if multi-instance drift matters
let lastMoraSyncAt = 0;
let moraSyncInFlight: Promise<void> | null = null;
const MORA_SYNC_TTL_MS = 60_000;

function kickMoraSync(supabase: ReturnType<typeof createAdminClient>): void {
  void ensureMoraSynced(supabase).catch(() => {});
}

async function ensureMoraSynced(
  supabase: ReturnType<typeof createAdminClient>,
): Promise<void> {
  const now = Date.now();
  if (now - lastMoraSyncAt < MORA_SYNC_TTL_MS) return;
  if (moraSyncInFlight) return moraSyncInFlight;

  lastMoraSyncAt = now;
  moraSyncInFlight = (async () => {
    const { error } = await supabase.rpc("evaluar_mora_diaria");
    if (error) {
      lastMoraSyncAt = 0;
      throw new Error(error.message);
    }
  })().finally(() => {
    moraSyncInFlight = null;
  });

  return moraSyncInFlight;
}

/** Users cuya compra ya está entregada o saldada: la visita asignada ya no bloquea Hoy. */
async function userIdsConCompraPostEntrega(
  supabase: ReturnType<typeof createAdminClient>,
  userIds: number[],
): Promise<Set<number>> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return new Set();
  const { data, error } = await supabase
    .from("user_moto_compra")
    .select("user_id")
    .in("user_id", unique)
    .in("estado", [...SCOPED_ADMIN_POST_DELIVERY_ESTADOS]);
  if (error) throw new Error(error.message);
  return new Set((data ?? []).map((row) => row.user_id as number));
}

function subtitleVisitaProgramada(fecha: string | null | undefined): string {
  if (!fecha) return "Visita programada";
  return `Visita programada · ${formatDate(fecha)}`;
}

/** Órdenes abiertas en recibida, o con repuestos aún en solicitado. */
async function countColaTaller(
  supabase: ReturnType<typeof createAdminClient>,
  // ponytail: any corta la recursión de tipos del query builder de Supabase
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  scopeIn: (query: any) => any,
): Promise<number> {
  const { data: ordenes, error } = await scopeIn(
    supabase
      .from("ordenes_taller")
      .select("id, estado")
      .not("estado", "in", '("entregada","cancelada")'),
  );
  if (error) throw new Error(error.message);
  const open = (ordenes ?? []) as { id: string; estado: string }[];
  if (open.length === 0) return 0;

  const ids = new Set<string>();
  for (const orden of open) {
    if (orden.estado === "recibida") ids.add(orden.id);
  }

  const { data: repuestos, error: repuestosError } = await supabase
    .from("orden_taller_repuestos")
    .select("orden_id")
    .eq("estado", "solicitado")
    .in(
      "orden_id",
      open.map((orden) => orden.id),
    );
  if (repuestosError) throw new Error(repuestosError.message);
  for (const row of repuestos ?? []) ids.add(row.orden_id as string);
  return ids.size;
}

export async function getInboxQueues(): Promise<InboxQueue[]> {
  const supabase = createAdminClient();
  kickMoraSync(supabase);
  const clientScope = await getAdminClientReferralScope();
  const scopedIds = await loadScopedClientUserIds(supabase, clientScope);
  const scopedUserIds = scopedIds ? [...scopedIds] : null;
  const scopedEmpty = scopedUserIds != null && scopedUserIds.length === 0;
  // ponytail: any corta la recursión de tipos del query builder de Supabase
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const scopeIn = (query: any) =>
    scopedUserIds?.length ? query.in("user_id", scopedUserIds) : query;
  const emptyCount = { count: 0, error: null as null };

  const [
    creditosIdsRaw,
    visitasSinAsignar,
    visitasProgramadas,
    pagos,
    entrega,
    morosos,
    recoger,
    motosSinVisitaRows,
    tallerCount,
  ] = await Promise.all([
    clientUserIdsWithoutVisita(supabase),
    scopedEmpty
      ? Promise.resolve(emptyCount)
      : scopeIn(
          supabase
            .from("visitas")
            .select("id", { count: "exact", head: true })
            .eq("estado", "pendiente_asignacion"),
        ),
    scopedEmpty
      ? Promise.resolve({ data: [] as { user_id: number }[], error: null as null })
      : scopeIn(
          supabase
            .from("visitas")
            .select("user_id")
            .eq("estado", "asignada"),
        ),
    scopedEmpty
      ? Promise.resolve(emptyCount)
      : scopeIn(
          supabase
            .from("user_moto_compra")
            .select("id", { count: "exact", head: true })
            .eq("estado", "pendiente_pago")
            .or(
              "pago_inicial_confirmado.eq.false,pago_cuota_confirmado.eq.false",
            ),
        ),
    scopedEmpty
      ? Promise.resolve(emptyCount)
      : scopeIn(
          supabase
            .from("user_moto_compra")
            .select("id", { count: "exact", head: true })
            .eq("estado", "lista_retiro"),
        ),
    scopedEmpty
      ? Promise.resolve({ data: [] as { user_moto_compra?: unknown }[] })
      : scopeIn(
          supabase
            .from("morosos")
            .select("id, user_moto_compra!inner(estado, estado_fisico)")
            .eq("estado", "activo")
            .gte("dias_atraso", DIAS_MORA_BANDEJA)
            .lt("dias_atraso", DIAS_RECOGER_BANDEJA),
        ),
    scopedEmpty
      ? Promise.resolve({ data: [] as { user_moto_compra?: unknown }[] })
      : scopeIn(
          supabase
            .from("motos_para_recoger")
            .select("id, user_moto_compra!inner(estado, estado_fisico)")
            .eq("estado", "pendiente"),
        ),
    clientScope
      ? Promise.resolve([] as MotoSinVisitaRow[])
      : loadMotosSinVisita(supabase),
    scopedEmpty ? Promise.resolve(0) : countColaTaller(supabase, scopeIn),
  ]);

  if (visitasProgramadas.error) throw new Error(visitasProgramadas.error.message);
  const visitasAsignadas = (visitasProgramadas.data ?? []) as { user_id: number }[];
  const postEntrega = await userIdsConCompraPostEntrega(
    supabase,
    visitasAsignadas.map((row) => row.user_id),
  );
  const visitasProgramadasCount = visitasAsignadas.filter(
    (row) => !postEntrega.has(row.user_id),
  ).length;

  const creditosIds = scopedIds
    ? creditosIdsRaw.filter((id) => scopedIds.has(id))
    : creditosIdsRaw;

  const queues: InboxQueue[] = [
    {
      id: "creditos",
      label: "Revisar solicitudes",
      description: "Solicitudes pendientes sin visita",
      count: creditosIds.length,
    },
    {
      id: "pagos",
      label: "Confirmar pagos",
      description: "Pagos iniciales por verificar",
      count: pagos.count ?? 0,
    },
    {
      id: "entrega",
      label: "Registrar entrega",
      description: "Lista de retiro: falta placa o lista para entregar",
      count: entrega.count ?? 0,
    },
    {
      id: "visitas_sin_asignar",
      label: "Asignar visitas",
      description: "Visitas domiciliarias sin visitador",
      count: visitasSinAsignar.count ?? 0,
    },
    {
      id: "visitas_programadas",
      label: "Completar visitas",
      description: "Visitas ya programadas con visitador",
      count: visitasProgramadasCount,
    },
    {
      id: "morosos",
      label: "Clientes en mora",
      description: "En mora (3 días) — antes de recoger",
      count: countBandejaHoy(
        (morosos.data ?? []) as { user_moto_compra?: unknown }[],
      ),
    },
    {
      id: "recoger",
      label: "Motos para recoger",
      description: "Para recoger (4+ días)",
      count: countBandejaHoy(
        (recoger.data ?? []) as { user_moto_compra?: unknown }[],
      ),
    },
    {
      id: "motos_sin_visita",
      label: "Motos sin visita",
      description: "Activas que ya pagan sin visita completada",
      count: motosSinVisitaRows.length,
    },
    {
      id: "solicitudes_taller",
      label: "Taller",
      description: "Órdenes recibidas o con repuestos por aprobar",
      count: tallerCount,
    },
  ];

  if (clientScope) {
    return queues.filter(
      (q) => !(SCOPED_ADMIN_HIDDEN_QUEUES as readonly string[]).includes(q.id),
    );
  }
  return queues;
}

export async function getInboxListItems(
  queueId: InboxQueueId,
): Promise<InboxListItem[]> {
  const supabase = createAdminClient();
  const clientScope = await getAdminClientReferralScope();
  if (
    clientScope &&
    (SCOPED_ADMIN_HIDDEN_QUEUES as readonly string[]).includes(queueId)
  ) {
    return [];
  }
  if (
    queueId === "clientes_guillen" &&
    clientScope &&
    !referralAllowedForScopedAdmin("guillen", clientScope)
  ) {
    return [];
  }
  const scopedIds = await loadScopedClientUserIds(supabase, clientScope);

  if (queueId === "morosos" || queueId === "recoger") {
    await ensureMoraSynced(supabase);
  }

  const filterScoped = (items: InboxListItem[]) =>
    scopedIds ? items.filter((item) => scopedIds.has(item.userId)) : items;

  switch (queueId) {
    case "creditos": {
      // La UI filtra Pendiente / Aprobado / Rechazado; hay que cargar los tres.
      // El badge de la cola sigue contando solo pendientes (clientUserIdsWithoutVisita).
      let docsQuery = supabase
        .from("users_documents")
        .select(
          "user_id, estado_solicitud, created_at, selfie_url, referral_source, users(id, user), digital_contracts(hoja_vida_data)",
        )
        .in("estado_solicitud", ["pendiente", "aceptada", "rechazada"])
        .order("created_at", { ascending: false });
      if (clientScope) {
        docsQuery = docsQuery.eq("referral_source", clientScope);
      }
      const [docsRes, visitasRes] = await Promise.all([
        docsQuery,
        supabase.from("visitas").select("user_id"),
      ]);

      if (docsRes.error) throw new Error(docsRes.error.message);
      if (visitasRes.error) throw new Error(visitasRes.error.message);

      const withVisita = new Set(
        (visitasRes.data ?? []).map((v) => v.user_id as number),
      );
      const seen = new Set<number>();
      const items: InboxListItem[] = [];
      for (const row of docsRes.data ?? []) {
        const uid = row.user_id as number;
        if (withVisita.has(uid) || seen.has(uid)) continue;
        if (
          isSegregatedInboxReferral(
            row.referral_source as string | null,
            row.created_at as string | null,
          )
        ) {
          continue;
        }
        seen.add(uid);
        const users = joinUser(row.users);
        const cedula = users?.user ?? null;
        const contractsRaw = row.digital_contracts as
          | { hoja_vida_data: Record<string, unknown> }
          | { hoja_vida_data: Record<string, unknown> }[]
          | null;
        const contract = Array.isArray(contractsRaw)
          ? contractsRaw[0]
          : contractsRaw;
        const nombreHoja = String(
          contract?.hoja_vida_data?.nombre_completo ?? "",
        ).trim();
        const celularHoja = String(
          contract?.hoja_vida_data?.celular ?? "",
        ).trim();
        items.push({
          userId: uid,
          username: cedula ?? `#${uid}`,
          displayName: nombreHoja || cedula || `Cliente ${uid}`,
          cedula,
          celular: celularHoja || null,
          selfieUrl: (row.selfie_url as string | null) ?? null,
          createdAt: row.created_at as string,
          estadoSolicitud: row.estado_solicitud as string,
          referralSource: (row.referral_source as string | null) ?? null,
          subtitle: sinVisitaSubtitle(
            row.estado_solicitud as string,
            row.referral_source as string | null,
          ),
          queueId,
        });
      }
      return filterScoped(items);
    }
    case "clientes_guillen": {
      // Opinilla: todas las pendientes Guillen (sin visita). Admin pleno: legado pre-corte.
      let docsQuery = supabase
        .from("users_documents")
        .select(
          "user_id, estado_solicitud, created_at, selfie_url, referral_source, users(id, user), digital_contracts(hoja_vida_data)",
        )
        .eq("referral_source", "guillen")
        .order("created_at", { ascending: false });
      if (!clientScope) {
        docsQuery = docsQuery.lt("created_at", GUILLEN_INBOX_CUTOFF_ISO);
      }

      const [docsRes, visitasRes] = await Promise.all([
        docsQuery,
        clientScope
          ? supabase.from("visitas").select("user_id")
          : Promise.resolve({ data: [] as { user_id: number }[], error: null }),
      ]);

      if (docsRes.error) throw new Error(docsRes.error.message);
      if (visitasRes.error) throw new Error(visitasRes.error.message);

      const withVisita = new Set(
        (visitasRes.data ?? []).map((v) => v.user_id as number),
      );
      const data = docsRes.data ?? [];
      const seen = new Set<number>();
      const items: InboxListItem[] = [];
      for (const row of data) {
        const uid = row.user_id as number;
        if (seen.has(uid)) continue;
        if (clientScope && withVisita.has(uid)) continue;
        seen.add(uid);
        const users = joinUser(row.users);
        const cedula = users?.user ?? null;
        const contractsRaw = row.digital_contracts as
          | { hoja_vida_data: Record<string, unknown> }
          | { hoja_vida_data: Record<string, unknown> }[]
          | null;
        const contract = Array.isArray(contractsRaw)
          ? contractsRaw[0]
          : contractsRaw;
        const nombreHoja = String(
          contract?.hoja_vida_data?.nombre_completo ?? "",
        ).trim();
        const celularHoja = String(
          contract?.hoja_vida_data?.celular ?? "",
        ).trim();
        const estado = row.estado_solicitud as string;
        const estadoLabel =
          estado === "aceptada"
            ? "Crédito aprobado"
            : estado === "rechazada"
              ? "Crédito rechazado"
              : "Solicitud pendiente";
        items.push({
          userId: uid,
          username: cedula ?? `#${uid}`,
          displayName: nombreHoja || cedula || `Cliente ${uid}`,
          cedula,
          celular: celularHoja || null,
          selfieUrl: (row.selfie_url as string | null) ?? null,
          createdAt: row.created_at as string,
          estadoSolicitud: estado,
          referralSource: "guillen",
          subtitle: `${estadoLabel} · Guillen`,
          queueId,
        });
      }
      // No filtrar por scope Olga: esta cola es Guillen a propósito.
      return items;
    }
    case "visitas_sin_asignar":
    case "visitas_programadas": {
      const estado =
        queueId === "visitas_sin_asignar"
          ? "pendiente_asignacion"
          : "asignada";
      const { data, error } = await supabase
        .from("visitas")
        .select(
          `user_id, cliente_nombre, cliente_celular, created_at, fecha_programada, ${INBOX_USER_SELECT}`,
        )
        .eq("estado", estado)
        .order("created_at", { ascending: true });
      if (error) throw new Error(error.message);

      let rows = data ?? [];
      if (queueId === "visitas_programadas") {
        const postEntrega = await userIdsConCompraPostEntrega(
          supabase,
          rows.map((row) => row.user_id as number),
        );
        rows = rows.filter((row) => !postEntrega.has(row.user_id as number));
      }

      return filterScoped(
        rows.map((row) => {
          const client = inboxClientFromUser(
            row.users as InboxNestedUser | InboxNestedUser[] | null,
            row.user_id as number,
            row.cliente_nombre as string | null,
            row.cliente_celular as string | null,
          );
          return {
            userId: row.user_id as number,
            ...client,
            subtitle:
              queueId === "visitas_sin_asignar"
                ? "Visita sin asignar"
                : subtitleVisitaProgramada(
                    row.fecha_programada as string | null,
                  ),
            queueId,
          };
        }),
      );
    }
    case "pagos": {
      const { data } = await supabase
        .from("user_moto_compra")
        .select(
          `user_id, modelo, color, placa, bike_table(imagen_url), ${INBOX_USER_SELECT}`,
        )
        .eq("estado", "pendiente_pago")
        .or(
          "pago_inicial_confirmado.eq.false,pago_cuota_confirmado.eq.false",
        )
        .order("seleccionado_at", { ascending: true });

      return filterScoped(
        (data ?? []).map((row) => {
          const client = inboxClientFromUser(
            row.users as InboxNestedUser | InboxNestedUser[] | null,
            row.user_id as number,
          );
          return {
            userId: row.user_id as number,
            ...client,
            motoImagenUrl: inboxBikeImage(
              row.bike_table as
                | { imagen_url: string | null }
                | { imagen_url: string | null }[]
                | null,
            ),
            subtitle: `${row.modelo} · ${row.color}`,
            queueId,
          };
        }),
      );
    }
    case "entrega": {
      const { data, error } = await supabase
        .from("user_moto_compra")
        .select(
          `user_id, modelo, color, placa, bike_table(imagen_url), ${INBOX_USER_SELECT}`,
        )
        .eq("estado", "lista_retiro")
        .order("updated_at", { ascending: true });
      if (error) throw new Error(error.message);

      return filterScoped(
        (data ?? []).map((row) => {
          const client = inboxClientFromUser(
            row.users as InboxNestedUser | InboxNestedUser[] | null,
            row.user_id as number,
          );
          const placa = (row.placa as string | null)?.trim();
          return {
            userId: row.user_id as number,
            ...client,
            motoImagenUrl: inboxBikeImage(
              row.bike_table as
                | { imagen_url: string | null }
                | { imagen_url: string | null }[]
                | null,
            ),
            subtitle: placa
              ? `${row.modelo} · Placa ${placa}`
              : `${row.modelo} · Falta placa`,
            queueId,
          };
        }),
      );
    }
    case "morosos": {
      const { data } = await supabase
        .from("morosos")
        .select(
          `user_id, dias_atraso, monto_adeudado, ${INBOX_USER_SELECT}, user_moto_compra(modelo, color, placa, estado, estado_fisico, bike_table(imagen_url))`,
        )
        .eq("estado", "activo")
        .gte("dias_atraso", DIAS_MORA_BANDEJA)
        .lt("dias_atraso", DIAS_RECOGER_BANDEJA)
        .order("dias_atraso", { ascending: false });

      return filterScoped(
        (data ?? [])
          .filter((row) =>
            compraEnBandejaHoy(inboxNestedCompra(row.user_moto_compra)),
          )
          .map((row) => {
          const client = inboxClientFromUser(
            row.users as InboxNestedUser | InboxNestedUser[] | null,
            row.user_id as number,
          );
          const compraRaw = row.user_moto_compra as
            | {
                modelo?: string;
                color?: string;
                placa?: string | null;
                estado?: string | null;
                estado_fisico?: string | null;
                bike_table?:
                  | { imagen_url: string | null }
                  | { imagen_url: string | null }[]
                  | null;
              }
            | {
                modelo?: string;
                color?: string;
                placa?: string | null;
                estado?: string | null;
                estado_fisico?: string | null;
                bike_table?:
                  | { imagen_url: string | null }
                  | { imagen_url: string | null }[]
                  | null;
              }[]
            | null;
          const compra = Array.isArray(compraRaw) ? compraRaw[0] : compraRaw;
          return {
            userId: row.user_id as number,
            ...client,
            motoImagenUrl: inboxBikeImage(compra?.bike_table),
            subtitle: `${compra?.modelo ?? "Moto"} · ${row.dias_atraso} días · ${formatCop(row.monto_adeudado)} · ${compra?.placa ?? "sin placa"}`,
            queueId,
          };
        }),
      );
    }
    case "recoger": {
      const { data } = await supabase
        .from("motos_para_recoger")
        .select(
          `user_id, dias_atraso, monto_adeudado, ${INBOX_USER_SELECT}, user_moto_compra(modelo, color, placa, estado, estado_fisico, bike_table(imagen_url))`,
        )
        .eq("estado", "pendiente")
        .order("fecha_ingreso", { ascending: true });

      return filterScoped(
        (data ?? [])
          .filter((row) =>
            compraEnBandejaHoy(inboxNestedCompra(row.user_moto_compra)),
          )
          .map((row) => {
          const client = inboxClientFromUser(
            row.users as InboxNestedUser | InboxNestedUser[] | null,
            row.user_id as number,
          );
          const compraRaw = row.user_moto_compra as
            | {
                modelo?: string;
                color?: string;
                placa?: string | null;
                estado?: string | null;
                estado_fisico?: string | null;
                bike_table?:
                  | { imagen_url: string | null }
                  | { imagen_url: string | null }[]
                  | null;
              }
            | {
                modelo?: string;
                color?: string;
                placa?: string | null;
                estado?: string | null;
                estado_fisico?: string | null;
                bike_table?:
                  | { imagen_url: string | null }
                  | { imagen_url: string | null }[]
                  | null;
              }[]
            | null;
          const compra = Array.isArray(compraRaw) ? compraRaw[0] : compraRaw;
          return {
            userId: row.user_id as number,
            ...client,
            motoImagenUrl: inboxBikeImage(compra?.bike_table),
            subtitle: `Recoger ${compra?.modelo ?? "moto"} · ${row.dias_atraso} días · ${formatCop(row.monto_adeudado)}`,
            queueId,
          };
        }),
      );
    }
    case "motos_sin_visita": {
      const rows = await loadMotosSinVisita(supabase);
      return filterScoped(
        rows.map((row) => {
          const client = inboxClientFromUser(row.users, row.user_id);
          const placa = row.placa?.trim();
          const modelo = row.modelo ?? "Moto";
          const color = row.color?.trim() || "sin color";
          return {
            userId: row.user_id,
            ...client,
            motoImagenUrl: inboxBikeImage(row.bike_table),
            subtitle: placa
              ? `${modelo} · ${color} · Placa ${placa} · Visita pendiente`
              : `${modelo} · ${color} · Visita pendiente`,
            queueId,
          };
        }),
      );
    }
    case "solicitudes_taller": {
      const { data } = await supabase
        .from("solicitudes_taller")
        .select(
          `id, user_id, tipo, estado, total_estimado, created_at, ${INBOX_USER_SELECT}, user_moto_compra(modelo, placa, bike_table(imagen_url))`,
        )
        .eq("estado", "pendiente")
        .order("created_at", { ascending: true });

      return filterScoped(
        (data ?? []).map((row) => {
          const client = inboxClientFromUser(
            row.users as InboxNestedUser | InboxNestedUser[] | null,
            row.user_id as number,
          );
          const compraRaw = row.user_moto_compra as
            | {
                modelo?: string;
                placa?: string | null;
                bike_table?:
                  | { imagen_url: string | null }
                  | { imagen_url: string | null }[]
                  | null;
              }
            | {
                modelo?: string;
                placa?: string | null;
                bike_table?:
                  | { imagen_url: string | null }
                  | { imagen_url: string | null }[]
                  | null;
              }[]
            | null;
          const compra = Array.isArray(compraRaw) ? compraRaw[0] : compraRaw;
          const tipoLabel =
            row.tipo === "repuestos"
              ? "Repuestos"
              : row.tipo === "reparacion"
                ? "Reparación"
                : "Cambio aceite";
          return {
            userId: row.user_id as number,
            ...client,
            motoImagenUrl: inboxBikeImage(compra?.bike_table),
            subtitle: `${tipoLabel} · ${compra?.modelo ?? "Moto"}`,
            queueId,
          };
        }),
      );
    }
    default:
      return [];
  }
}

export async function getAllCategorias(): Promise<InventarioCategoriaRow[]> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("inventario_categorias")
    .select("id, nombre, slug, descripcion, activo, orden")
    .order("orden")
    .order("nombre");
  return (data as InventarioCategoriaRow[]) ?? [];
}

const productoSelectBase =
  "id, categoria_id, sku, nombre, descripcion, precio, costo, stock, stock_minimo, ubicacion, gaveta, editado_por, motivo_edicion, editado_at, eliminado_por, motivo_eliminacion, eliminado_at, imagen_url, compatible_modelos, activo, verificado, inventario_categorias(id, nombre, slug, descripcion, activo, orden)";

const productoSelectWithStocks = `${productoSelectBase}, inventario_stock_ubicaciones(producto_id, ubicacion, cantidad, gaveta, updated_at)`;

function mapProductoWithStocks(row: unknown): InventarioProductoRow {
  const r = row as InventarioProductoRow & {
    inventario_stock_ubicaciones?: InventarioProductoRow["stocks"];
  };
  const stocks = Array.isArray(r.inventario_stock_ubicaciones)
    ? r.inventario_stock_ubicaciones
    : undefined;
  const { inventario_stock_ubicaciones: _drop, ...rest } = r as typeof r & {
    inventario_stock_ubicaciones?: unknown;
  };
  return { ...rest, stocks };
}

async function attachStocks(
  supabase: ReturnType<typeof createAdminClient>,
  productos: InventarioProductoRow[],
): Promise<InventarioProductoRow[]> {
  if (productos.length === 0) return productos;
  const ids = productos.map((p) => p.id);
  const { data, error } = await supabase
    .from("inventario_stock_ubicaciones")
    .select("producto_id, ubicacion, cantidad, gaveta, updated_at")
    .in("producto_id", ids);
  if (error || !data) {
    // Tabla aún no migrada: UI usa fallback desde ubicacion/stock.
    return productos;
  }
  const byProduct = new Map<number, InventarioProductoRow["stocks"]>();
  for (const row of data as NonNullable<InventarioProductoRow["stocks"]>) {
    const list = byProduct.get(row.producto_id) ?? [];
    list.push(row);
    byProduct.set(row.producto_id, list);
  }
  return productos.map((p) => ({
    ...p,
    stocks: byProduct.get(p.id) ?? p.stocks,
  }));
}

export async function getAllProductos(): Promise<InventarioProductoRow[]> {
  const supabase = createAdminClient();
  const withEmbed = await supabase
    .from("inventario_productos")
    .select(productoSelectWithStocks)
    .is("eliminado_at", null)
    .order("nombre");

  if (!withEmbed.error && withEmbed.data) {
    return (withEmbed.data as unknown[]).map(mapProductoWithStocks);
  }

  // Fallback si falta la relación/tabla de stock por sede.
  const { data, error } = await supabase
    .from("inventario_productos")
    .select(productoSelectBase)
    .is("eliminado_at", null)
    .order("nombre");
  if (error) throw new Error(error.message);
  const productos = (data ?? []) as unknown as InventarioProductoRow[];
  return attachStocks(supabase, productos);
}

export async function getProductoTraslados(
  productoId: number,
  limit = 20,
): Promise<InventarioTrasladoRow[]> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("inventario_traslados")
    .select(
      "id, producto_id, desde, hacia, cantidad, autor, nota, gaveta_destino, created_at",
    )
    .eq("producto_id", productoId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data as InventarioTrasladoRow[]) ?? [];
}

export async function getProductoNovedades(
  productoId: number,
): Promise<InventarioProductoNovedadRow[]> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("inventario_producto_novedades")
    .select("id, producto_id, tipo, autor, contenido, detalle, created_at")
    .eq("producto_id", productoId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data as InventarioProductoNovedadRow[]) ?? [];
}

export async function getAllProductosCredito(): Promise<ProductoCreditoRow[]> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("productos_credito")
    .select(
      "id, nombre, descripcion, cuota_inicial, cuota_diaria, plazo_dias, imagen_url, activo, orden",
    )
    .order("orden")
    .order("nombre");
  return (data as ProductoCreditoRow[]) ?? [];
}

const productoSelect = productoSelectBase;

/** Productos del inventario por id, con stock por sede. */
export async function getProductosByIds(
  ids: number[],
): Promise<InventarioProductoRow[]> {
  const unicos = [...new Set(ids.filter((id) => Number.isFinite(id) && id > 0))];
  if (unicos.length === 0) return [];
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("inventario_productos")
    .select(productoSelect)
    .in("id", unicos);
  if (error) throw new Error(error.message);
  return attachStocks(
    supabase,
    (data ?? []) as unknown as InventarioProductoRow[],
  );
}

export async function getProductoBySku(
  sku: string,
): Promise<InventarioProductoRow | null> {
  const normalized = sku.trim().toUpperCase();
  if (!normalized) return null;

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("inventario_productos")
    .select(productoSelect)
    .eq("sku", normalized)
    .eq("activo", true)
    .is("eliminado_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const [withStocks] = await attachStocks(supabase, [
    data as unknown as InventarioProductoRow,
  ]);
  return withStocks ?? null;
}

export async function searchProductos(
  q: string,
  limit = 8,
): Promise<InventarioProductoRow[]> {
  const trimmed = q.trim();
  if (trimmed.length < 2) return [];

  const safe = trimmed.replace(/[%_\\]/g, "");
  if (!safe) return [];

  const pattern = `%${safe}%`;
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("inventario_productos")
    .select(productoSelect)
    .eq("activo", true)
    .is("eliminado_at", null)
    .or(`nombre.ilike."${pattern}",sku.ilike."${pattern}"`)
    .order("nombre")
    .limit(limit);

  if (error) throw new Error(error.message);
  return attachStocks(
    supabase,
    (data ?? []) as unknown as InventarioProductoRow[],
  );
}

export async function getAllSolicitudesTaller(): Promise<SolicitudTallerRow[]> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("solicitudes_taller")
    .select(
      "id, user_id, user_moto_compra_id, tipo, estado, notas_cliente, notas_admin, fecha_preferida, descripcion_falla, total_estimado, created_at, updated_at, users(id, user), user_moto_compra(id, modelo, color, placa, frecuencia_pago, cuota_inicial_monto, monto_cuota_periodo, monto_total_primer_pago, estado, pago_inicial_confirmado, pago_cuota_confirmado, bike_id, seleccionado_at), solicitud_repuesto_items(id, solicitud_id, producto_id, cantidad, precio_unitario, subtotal, inventario_productos(id, nombre, sku, precio))",
    )
    .order("created_at", { ascending: false });
  return ((data ?? []) as unknown as SolicitudTallerRow[]);
}

export async function getActiveVisitadores(): Promise<VisitadorRow[]> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("visitadores")
    .select("id, nombre, foto_url, telefono, activo, user_id, users(id, user)")
    .eq("activo", true)
    .not("user_id", "is", null)
    .order("nombre");
  return ((data ?? []) as unknown as VisitadorRow[]);
}

export async function getAllVisitadores(): Promise<VisitadorRow[]> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("visitadores")
    .select("id, nombre, foto_url, telefono, activo, user_id, users(id, user)")
    .order("nombre");
  return ((data ?? []) as unknown as VisitadorRow[]);
}

export async function getReferralLeaderboard(range?: {
  startIso: string;
  endExclusiveIso: string;
}): Promise<ReferralLeaderboardRow[]> {
  const supabase = createAdminClient();
  // Solo clientes que ya compraron moto a crédito (no solo llenaron la hoja).
  let q = supabase
    .from("user_moto_compra")
    .select("users!inner(users_documents(referral_source))")
    .neq("estado", "cancelada");
  if (range) {
    q = q
      .gte("seleccionado_at", range.startIso)
      .lt("seleccionado_at", range.endExclusiveIso);
  }

  const { data, error } = await q;

  if (error) throw new Error(error.message);

  type UserWithDocs = {
    users_documents:
      | { referral_source: string | null }[]
      | { referral_source: string | null }
      | null;
  };

  const counts: Record<string, number> = {};
  for (const row of data ?? []) {
    const usersRaw = row.users as UserWithDocs | UserWithDocs[] | null;
    const user = Array.isArray(usersRaw) ? usersRaw[0] : usersRaw;
    const docs = Array.isArray(user?.users_documents)
      ? user.users_documents
      : user?.users_documents
        ? [user.users_documents]
        : [];
    const rawReferral =
      docs.find((d) => d.referral_source)?.referral_source ?? null;
    const slug = purchaseLeaderboardReferral(rawReferral);
    counts[slug] = (counts[slug] ?? 0) + 1;
  }
  return buildReferralLeaderboard(counts);
}

/** Ranking por hojas de vida llenadas vía link de captación. */
export async function getReferralLinkLeaderboard(range?: {
  startIso: string;
  endExclusiveIso: string;
}): Promise<ReferralLeaderboardRow[]> {
  const supabase = createAdminClient();
  let q = supabase
    .from("users_documents")
    .select("referral_source")
    .not("referral_source", "is", null);
  if (range) {
    q = q
      .gte("created_at", range.startIso)
      .lt("created_at", range.endExclusiveIso);
  }

  const { data, error } = await q;

  if (error) throw new Error(error.message);

  const counts: Record<string, number> = {};
  for (const row of data ?? []) {
    const slug = row.referral_source as string | null;
    if (!slug || isHiddenReferral(slug)) continue;
    counts[slug] = (counts[slug] ?? 0) + 1;
  }
  return buildReferralLeaderboard(counts);
}

/** Visitas asignadas/completadas + ranking de visitadores por completadas. */
export async function getEquipoVisitasDetalle(range?: {
  startIso: string;
  endExclusiveIso: string;
}): Promise<EquipoVisitasDetalle & { leaderboard: LeaderboardRow[] }> {
  const supabase = createAdminClient();
  const [{ data, error }, { data: visitadores, error: visitadoresError }] =
    await Promise.all([
      supabase
        .from("visitas")
        .select(
          `id, user_id, estado, cliente_nombre, cliente_celular, fecha_programada, fecha_completada, created_at, visitador_id,
           visitadores(id, nombre),
           users(id, user, users_documents(selfie_url, referral_source), digital_contracts(hoja_vida_data, created_at))`,
        )
        .in("estado", ["asignada", "completada"]),
      supabase
        .from("visitadores")
        .select("id, nombre")
        .eq("activo", true)
        .order("nombre"),
    ]);

  if (error) throw new Error(error.message);
  if (visitadoresError) throw new Error(visitadoresError.message);

  const completedByVisitador = new Map<
    string,
    { label: string; count: number }
  >();
  for (const v of visitadores ?? []) {
    completedByVisitador.set(String(v.id), {
      label: String(v.nombre),
      count: 0,
    });
  }

  const asignadas: { item: EquipoVisitaDetalleItem; sortAt: number }[] = [];
  const completadas: { item: EquipoVisitaDetalleItem; sortAt: number }[] = [];

  type VisitaDetalleUser = {
    id: number;
    user: string;
    users_documents:
      | { selfie_url: string | null; referral_source: string | null }
      | { selfie_url: string | null; referral_source: string | null }[]
      | null;
    digital_contracts: InboxNestedUser["digital_contracts"];
  };

  const inRange = (iso: string | null | undefined) => {
    if (!range || !iso) return !range;
    return iso >= range.startIso && iso < range.endExclusiveIso;
  };

  for (const row of data ?? []) {
    const createdAt = row.created_at as string;
    const fechaCompletada = row.fecha_completada as string | null;
    // Completadas → fecha_completada; asignadas → created_at.
    const periodAt =
      row.estado === "completada" ? (fechaCompletada ?? createdAt) : createdAt;
    if (!inRange(periodAt)) continue;

    const usersRaw = row.users as unknown as
      | VisitaDetalleUser
      | VisitaDetalleUser[]
      | null;

    const user = Array.isArray(usersRaw) ? usersRaw[0] : usersRaw;
    const docs = Array.isArray(user?.users_documents)
      ? user.users_documents
      : user?.users_documents
        ? [user.users_documents]
        : [];
    const slug = resolveReferralSource(
      docs.find((d) => d.referral_source)?.referral_source,
    );

    const client = inboxClientFromUser(
      user,
      row.user_id as number,
      row.cliente_nombre as string | null,
      row.cliente_celular as string | null,
    );
    const visitadorRaw = row.visitadores as
      | { id: number; nombre: string | null }
      | { id: number; nombre: string | null }[]
      | null;
    const visitador = Array.isArray(visitadorRaw)
      ? visitadorRaw[0]
      : visitadorRaw;
    const visitadorNombre = visitador?.nombre?.trim() || null;
    const visitadorKey =
      visitador?.id != null
        ? String(visitador.id)
        : row.visitador_id != null
          ? String(row.visitador_id)
          : null;

    if (row.estado === "completada" && visitadorKey) {
      const prev = completedByVisitador.get(visitadorKey);
      if (prev) {
        prev.count += 1;
      } else {
        completedByVisitador.set(visitadorKey, {
          label: visitadorNombre ?? `Visitador ${visitadorKey}`,
          count: 1,
        });
      }
    }

    const item: EquipoVisitaDetalleItem = {
      id: String(row.id),
      userId: row.user_id as number,
      displayName: client.displayName,
      selfieUrl: client.selfieUrl ?? null,
      referralLabel: referralLabel(slug) ?? slug,
      visitadorNombre,
    };

    if (row.estado === "completada") {
      completadas.push({
        item,
        sortAt: new Date(fechaCompletada ?? createdAt).getTime(),
      });
    } else {
      asignadas.push({
        item,
        sortAt: new Date(
          (row.fecha_programada as string | null) ?? createdAt,
        ).getTime(),
      });
    }
  }

  asignadas.sort((a, b) => a.sortAt - b.sortAt);
  completadas.sort((a, b) => b.sortAt - a.sortAt);

  return {
    leaderboard: rankLeaderboard(
      [...completedByVisitador.entries()].map(([slug, row]) => ({
        slug,
        label: row.label,
        count: row.count,
      })),
    ),
    asignadas: asignadas.map((x) => x.item),
    completadas: completadas.map((x) => x.item),
  };
}

export async function getAllBikes(): Promise<BikeRow[]> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("bike_table")
    .select(
      "id, modelo, color, imagen_url, stock, cuota_inicial, cuota_diaria, monto_visita, precio_venta, descripcion, activo",
    )
    .order("modelo")
    .order("color");
  return (data as BikeRow[]) ?? [];
}

export async function getAvailableBikes(): Promise<BikeRow[]> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("bike_table")
    .select(
      "id, modelo, color, imagen_url, stock, cuota_inicial, cuota_diaria, monto_visita, precio_venta, descripcion, activo",
    )
    .eq("activo", true)
    .gt("stock", 0)
    .order("modelo")
    .order("color");
  return (data as BikeRow[]) ?? [];
}

export async function getAllVendidasMotos(): Promise<VendidaMotoRow[]> {
  const supabase = createAdminClient();
  const clientScope = await getAdminClientReferralScope();
  // Opinilla no opera cartera post-entrega; Vendidas/En calle son de admin pleno.
  if (clientScope) return [];
  // ponytail: hint FK — user_moto_compra↔garaje_motos tiene 2 relaciones
  const [{ data, error }, { data: atrasos, error: atrasosError }] =
    await Promise.all([
      supabase
        .from("user_moto_compra")
        .select(
          "id, user_id, bike_id, modelo, color, frecuencia_pago, cuota_inicial_monto, monto_cuota_periodo, monto_total_primer_pago, estado, pago_inicial_confirmado, pago_cuota_confirmado, placa, chasis, serial_motor, referencia, fecha_entrega, estado_fisico, seleccionado_at, users(id, user, users_documents(selfie_url, referral_source)), bike_table(imagen_url), morosos(estado, dias_atraso, monto_adeudado), motos_para_recoger(estado, dias_atraso), garaje_motos!garaje_motos_user_moto_compra_id_fkey(id)",
        )
        .in("estado", ["entregada", "saldada"])
        .order("fecha_entrega", { ascending: false, nullsFirst: false })
        .order("seleccionado_at", { ascending: false }),
      supabase
        .from("atrasos")
        .select("user_moto_compra_id, dias_atraso, monto_adeudado, estado"),
    ]);

  if (error) throw new Error(error.message);
  if (atrasosError) throw new Error(atrasosError.message);

  const atrasoMap = new Map(
    ((atrasos ?? []) as Array<
      AtrasoSnapshot & { user_moto_compra_id: string }
    >).map((a) => [a.user_moto_compra_id, a]),
  );

  return ((data ?? []) as unknown as Array<
    Omit<VendidaMotoRow, "users" | "bike_table"> & {
      users?:
        | {
            id: number;
            user: string;
            users_documents?:
              | { selfie_url: string | null }
              | { selfie_url: string | null }[]
              | null;
          }
        | {
            id: number;
            user: string;
            users_documents?:
              | { selfie_url: string | null }
              | { selfie_url: string | null }[]
              | null;
          }[]
        | null;
      bike_table?:
        | { imagen_url: string | null }
        | { imagen_url: string | null }[]
        | null;
    }
  >).map((row) => {
    const usersRaw = row.users;
    const user = Array.isArray(usersRaw) ? usersRaw[0] : usersRaw;
    const docRaw = user?.users_documents;
    const doc = Array.isArray(docRaw) ? docRaw[0] : docRaw;
    const bikeRaw = row.bike_table;
    const bike = Array.isArray(bikeRaw) ? bikeRaw[0] : bikeRaw;
    const morososRaw = row.morosos as
      | { estado: MorosoEstado; dias_atraso: number; monto_adeudado?: number }
      | { estado: MorosoEstado; dias_atraso: number; monto_adeudado?: number }[]
      | null;
    const recogerRaw = row.motos_para_recoger as
      | { estado: MotoRecogerEstado; dias_atraso?: number }
      | { estado: MotoRecogerEstado; dias_atraso?: number }[]
      | null;
    const atrasoRaw = atrasoMap.get(row.id);

    return {
      ...row,
      users: user ? { id: user.id, user: user.user } : null,
      morosos: Array.isArray(morososRaw) ? morososRaw[0] : morososRaw,
      motos_para_recoger: Array.isArray(recogerRaw)
        ? recogerRaw[0]
        : recogerRaw,
      garaje_motos: row.garaje_motos ?? [],
      atraso: atrasoRaw
        ? {
            dias_atraso: atrasoRaw.dias_atraso,
            monto_adeudado: atrasoRaw.monto_adeudado,
            estado: atrasoRaw.estado as AtrasoSnapshot["estado"],
          }
        : null,
      selfieUrl: doc?.selfie_url ? String(doc.selfie_url) : null,
      motoImagenUrl: bike?.imagen_url ? String(bike.imagen_url) : null,
    } satisfies VendidaMotoRow;
  }).filter((row) => !VENDIDA_FUERA_DE_CALLE.has(row.estado_fisico));
}

export async function getAllGarajeParqueaderos(): Promise<GarajeParqueaderoRow[]> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("garaje_parqueaderos")
    .select("id, nombre, slug, activo, orden, direccion, created_at, updated_at")
    .order("orden")
    .order("nombre");
  return ((data ?? []) as GarajeParqueaderoRow[]).map((row) => ({
    ...row,
    direccion: row.direccion ?? null,
  }));
}

type GarajeMotoQueryRow = Omit<
  GarajeMotoRow,
  | "parqueadero_nombre"
  | "parqueadero_direccion"
  | "parqueadero_slug"
  | "fecha_recogida"
  | "origen_user_id"
  | "origen_user_name"
  | "origen_user_sello"
  | "origen_user_selfie_url"
  | "moto_imagen_url"
  | "estado_fisico"
  | "cola_estado"
  | "compra_estado"
> & {
  fuente?: GarajeMotoRow["fuente"];
  fuente_ref?: string | null;
  cliente_nombre?: string | null;
  cliente_cedula?: string | null;
  garaje_parqueaderos:
    | { nombre: string; slug?: string | null; direccion?: string | null }
    | { nombre: string; slug?: string | null; direccion?: string | null }[]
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
        users?:
          | {
              user: string;
              sello?: string | null;
              users_documents?:
                | { selfie_url: string | null }
                | { selfie_url: string | null }[]
                | null;
            }
          | {
              user: string;
              sello?: string | null;
              users_documents?:
                | { selfie_url: string | null }
                | { selfie_url: string | null }[]
                | null;
            }[]
          | null;
        bike_table?:
          | { imagen_url: string | null }
          | { imagen_url: string | null }[]
          | null;
      }
    | {
        user_id: number;
        estado?: string | null;
        estado_fisico?: string | null;
        users?:
          | {
              user: string;
              sello?: string | null;
              users_documents?:
                | { selfie_url: string | null }
                | { selfie_url: string | null }[]
                | null;
            }
          | {
              user: string;
              sello?: string | null;
              users_documents?:
                | { selfie_url: string | null }
                | { selfie_url: string | null }[]
                | null;
            }[]
          | null;
        bike_table?:
          | { imagen_url: string | null }
          | { imagen_url: string | null }[]
          | null;
      }[]
    | null;
};

function mapGarajeMotoRow(row: GarajeMotoQueryRow): GarajeMotoRow {
  const parq = row.garaje_parqueaderos;
  const parqueadero = Array.isArray(parq) ? parq[0] : parq;
  const recoger = Array.isArray(row.motos_para_recoger)
    ? row.motos_para_recoger[0]
    : row.motos_para_recoger;
  const compra = Array.isArray(row.user_moto_compra)
    ? row.user_moto_compra[0]
    : row.user_moto_compra;
  const users = compra?.users;
  const user = Array.isArray(users) ? users[0] : users;
  const docs = user?.users_documents;
  const docList = !docs ? [] : Array.isArray(docs) ? docs : [docs];
  const selfie =
    docList.find((d) => d.selfie_url)?.selfie_url ?? null;
  const bike = Array.isArray(compra?.bike_table)
    ? compra.bike_table[0]
    : compra?.bike_table;
  const fotoUnidad = getStoragePublicUrl(
    STORAGE_BUCKETS.garajeImagenes,
    row.placa_foto_url,
  );
  return {
    id: row.id,
    parqueadero_id: row.parqueadero_id,
    parqueadero_nombre: parqueadero?.nombre ?? null,
    parqueadero_direccion: parqueadero?.direccion ?? null,
    parqueadero_slug: parqueadero?.slug ?? null,
    placa: row.placa,
    placa_foto_url: row.placa_foto_url,
    referencia: row.referencia,
    modelo: row.modelo,
    color: row.color,
    origen: row.origen,
    condicion: row.condicion,
    estado: row.estado,
    actualidad: row.actualidad ?? null,
    estado_fisico: compra?.estado_fisico ?? null,
    cola_estado: recoger?.estado ?? null,
    compra_estado: compra?.estado ?? null,
    traspaso_hecho: row.traspaso_hecho ?? null,
    comprador_nombre: row.comprador_nombre ?? null,
    doc_manifiesto_path: row.doc_manifiesto_path ?? null,
    apple_id: row.apple_id ?? null,
    gps_imei: row.gps_imei ?? null,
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
    origen_user_selfie_url: selfie ? String(selfie) : null,
    moto_imagen_url: fotoUnidad ?? (bike?.imagen_url ? String(bike.imagen_url) : null),
  };
}

const GARAJE_MOTO_SELECT =
  "id, parqueadero_id, placa, placa_foto_url, referencia, modelo, color, origen, condicion, estado, actualidad, traspaso_hecho, comprador_nombre, doc_manifiesto_path, apple_id, gps_imei, moto_para_recoger_id, user_moto_compra_id, fuente, fuente_ref, cliente_nombre, cliente_cedula, cuota_inicial, cuota_diaria, monto_visita, notas, created_at, updated_at, garaje_parqueaderos(nombre, slug, direccion), motos_para_recoger(fecha_recogida, user_id, estado), user_moto_compra!garaje_motos_user_moto_compra_id_fkey(user_id, estado, estado_fisico, bike_table(imagen_url), users(user, sello, users_documents(selfie_url)))";

export async function getAllGarajeMotos(): Promise<GarajeMotoRow[]> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("garaje_motos")
    .select(GARAJE_MOTO_SELECT)
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);

  return ((data ?? []) as unknown as GarajeMotoQueryRow[]).map(mapGarajeMotoRow);
}

/** Unidades en ciclo de recuperación (retenidas). */
export async function getRecogidasMotos(): Promise<GarajeMotoRow[]> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("garaje_motos")
    .select(GARAJE_MOTO_SELECT)
    .eq("estado", "retenida")
    .order("updated_at", { ascending: false });

  if (error) throw new Error(error.message);

  return ((data ?? []) as unknown as GarajeMotoQueryRow[]).map(mapGarajeMotoRow);
}

function placaKeyVendidas(placa: string | null | undefined): string | null {
  const p = placa?.trim().toUpperCase();
  return p ? p : null;
}

/** Una fila por placa: patio > contado > crédito. Sin placa, cada id cuenta. */
function mergeVendidasPorPlaca(
  rows: GarajeMotoVendidaRow[],
): GarajeMotoVendidaRow[] {
  const byPlaca = new Map<string, GarajeMotoVendidaRow>();
  const sinPlaca: GarajeMotoVendidaRow[] = [];
  const prioridad = { patio: 0, contado: 1, credito: 2 } as const;

  for (const row of rows) {
    const key = placaKeyVendidas(row.placa);
    if (!key) {
      sinPlaca.push(row);
      continue;
    }
    const prev = byPlaca.get(key);
    if (!prev) {
      byPlaca.set(key, row);
      continue;
    }
    const pPrev = prioridad[prev.origen ?? "credito"];
    const pNext = prioridad[row.origen ?? "credito"];
    if (pNext < pPrev) {
      byPlaca.set(key, row);
      continue;
    }
    if (pNext === pPrev) {
      const tPrev = prev.fechaVenta ? Date.parse(prev.fechaVenta) : 0;
      const tNext = row.fechaVenta ? Date.parse(row.fechaVenta) : 0;
      if (tNext >= tPrev) byPlaca.set(key, row);
    }
  }

  return [...byPlaca.values(), ...sinPlaca].sort((a, b) => {
    const ta = a.fechaVenta ? Date.parse(a.fechaVenta) : 0;
    const tb = b.fechaVenta ? Date.parse(b.fechaVenta) : 0;
    return tb - ta;
  });
}

/** Dedup patio: misma placa dos veces en `estado=vendida` (legado). */
function dedupePatioVendidasRaw(
  motos: Array<Record<string, unknown>>,
): Array<Record<string, unknown>> {
  const byPlaca = new Map<string, Record<string, unknown>>();
  const sinPlaca: Array<Record<string, unknown>> = [];
  for (const m of motos) {
    const key = placaKeyVendidas(m.placa as string | null);
    if (!key) {
      sinPlaca.push(m);
      continue;
    }
    const prev = byPlaca.get(key);
    if (!prev) {
      byPlaca.set(key, m);
      continue;
    }
    const tPrev = Date.parse(String(prev.updated_at ?? 0)) || 0;
    const tNext = Date.parse(String(m.updated_at ?? 0)) || 0;
    if (tNext >= tPrev) byPlaca.set(key, m);
  }
  return [...byPlaca.values(), ...sinPlaca];
}

export async function getGarajeMotosVendidas(): Promise<GarajeMotoVendidaRow[]> {
  const supabase = createAdminClient();
  const [
    { data: motos, error },
    { data: contado, error: contadoError },
    { data: credito, error: creditoError },
  ] = await Promise.all([
    supabase
      .from("garaje_motos")
      .select("id, placa, referencia, modelo, color, condicion, updated_at")
      .eq("estado", "vendida")
      .order("updated_at", { ascending: false }),
    supabase
      .from("ventas_moto")
      .select(
        "id, placa, modelo, color, cliente_nombre, cliente_foto_url, entregada_at",
      )
      .not("entregada_at", "is", null)
      .order("entregada_at", { ascending: false }),
    supabase
      .from("user_moto_compra")
      .select(
        "id, placa, modelo, color, referencia, fecha_entrega, seleccionado_at, updated_at, users(user, users_documents(selfie_url))",
      )
      .in("estado", ["entregada", "saldada"])
      .order("fecha_entrega", { ascending: false, nullsFirst: false }),
  ]);

  if (error) throw new Error(error.message);
  if (contadoError) throw new Error(contadoError.message);
  if (creditoError) throw new Error(creditoError.message);

  const patioRaw = dedupePatioVendidasRaw(
    (motos ?? []) as Array<Record<string, unknown>>,
  );
  const patioRows = patioRaw.length
    ? await mapGarajeVendidasConCompra(supabase, patioRaw)
    : [];

  const contadoRows: GarajeMotoVendidaRow[] = (
    (contado ?? []) as Array<{
      id: string;
      placa: string | null;
      modelo: string | null;
      color: string | null;
      cliente_nombre: string | null;
      cliente_foto_url: string | null;
      entregada_at: string | null;
    }>
  ).map((v) => ({
    id: `contado:${v.id}`,
    placa: v.placa ?? null,
    referencia: "",
    modelo: String(v.modelo ?? ""),
    color: String(v.color ?? ""),
    condicion: null,
    fechaVenta: v.entregada_at,
    selfieUrl: v.cliente_foto_url ? String(v.cliente_foto_url) : null,
    clienteNombre: v.cliente_nombre ? String(v.cliente_nombre) : null,
    origen: "contado",
  }));

  type CreditoJoin = {
    id: string;
    placa: string | null;
    modelo: string | null;
    color: string | null;
    referencia: string | null;
    fecha_entrega: string | null;
    seleccionado_at: string | null;
    updated_at: string | null;
    users:
      | {
          user?: string;
          users_documents:
            | { selfie_url: string | null }
            | { selfie_url: string | null }[]
            | null;
        }
      | {
          user?: string;
          users_documents:
            | { selfie_url: string | null }
            | { selfie_url: string | null }[]
            | null;
        }[]
      | null;
  };

  const creditoRows: GarajeMotoVendidaRow[] = (
    (credito ?? []) as unknown as CreditoJoin[]
  ).map((c) => {
    const users = Array.isArray(c.users) ? c.users[0] : c.users;
    const docs = users?.users_documents;
    const doc = Array.isArray(docs) ? docs[0] : docs;
    return {
      id: `credito:${c.id}`,
      placa: c.placa ?? null,
      referencia: String(c.referencia ?? ""),
      modelo: String(c.modelo ?? ""),
      color: String(c.color ?? ""),
      condicion: null,
      fechaVenta:
        c.fecha_entrega ?? c.seleccionado_at ?? c.updated_at ?? null,
      selfieUrl: doc?.selfie_url ? String(doc.selfie_url) : null,
      clienteNombre: users?.user ? String(users.user) : null,
      origen: "credito",
    } satisfies GarajeMotoVendidaRow;
  });

  return mergeVendidasPorPlaca([
    ...patioRows,
    ...contadoRows,
    ...creditoRows,
  ]);
}

async function mapGarajeVendidasConCompra(
  supabase: ReturnType<typeof createAdminClient>,
  motos: Array<Record<string, unknown>>,
): Promise<GarajeMotoVendidaRow[]> {
  const ids = motos.map((m) => m.id as string);
  const placas = [
    ...new Set(
      motos
        .map((m) => placaKeyVendidas(m.placa as string | null))
        .filter((p): p is string => Boolean(p)),
    ),
  ];

  const { data: compras, error: comprasError } = await supabase
    .from("user_moto_compra")
    .select(
      "garaje_moto_id, placa, fecha_entrega, seleccionado_at, updated_at, users(user, users_documents(selfie_url))",
    )
    .or(
      `garaje_moto_id.in.(${ids.join(",")})${placas.length ? `,placa.in.(${placas.join(",")})` : ""}`,
    );

  if (comprasError) throw new Error(comprasError.message);

  type CompraJoin = {
    garaje_moto_id: string | null;
    placa: string | null;
    fecha_entrega: string | null;
    seleccionado_at: string | null;
    updated_at: string | null;
    users:
      | {
          user?: string;
          users_documents:
            | { selfie_url: string | null }
            | { selfie_url: string | null }[]
            | null;
        }
      | {
          user?: string;
          users_documents:
            | { selfie_url: string | null }
            | { selfie_url: string | null }[]
            | null;
        }[]
      | null;
  };

  const byGaraje = new Map<string, CompraJoin>();
  const byPlaca = new Map<string, CompraJoin>();
  for (const row of (compras ?? []) as unknown as CompraJoin[]) {
    if (row.garaje_moto_id && !byGaraje.has(row.garaje_moto_id)) {
      byGaraje.set(row.garaje_moto_id, row);
    }
    const p = placaKeyVendidas(row.placa);
    if (p && !byPlaca.has(p)) byPlaca.set(p, row);
  }

  function compraUser(compra: CompraJoin | undefined) {
    if (!compra) return null;
    const users = Array.isArray(compra.users) ? compra.users[0] : compra.users;
    return users ?? null;
  }

  return motos.map((m) => {
    const key = placaKeyVendidas(m.placa as string | null) ?? "";
    const compra =
      byGaraje.get(m.id as string) ?? (key ? byPlaca.get(key) : undefined);
    const user = compraUser(compra);
    const docs = user?.users_documents;
    const doc = Array.isArray(docs) ? docs[0] : docs;
    return {
      id: m.id as string,
      placa: (m.placa as string | null) ?? null,
      referencia: String(m.referencia ?? ""),
      modelo: String(m.modelo ?? ""),
      color: String(m.color ?? ""),
      condicion: m.condicion as GarajeMotoVendidaRow["condicion"],
      // ponytail: fecha_entrega often null on legacy rows → fall back
      fechaVenta:
        compra?.fecha_entrega ??
        compra?.seleccionado_at ??
        compra?.updated_at ??
        (m.updated_at as string | null) ??
        null,
      selfieUrl: doc?.selfie_url ? String(doc.selfie_url) : null,
      clienteNombre: user?.user ? String(user.user) : null,
      origen: "patio",
    } satisfies GarajeMotoVendidaRow;
  });
}

export async function getGarajeMotosDisponiblesCredito(): Promise<
  GarajeMotoRow[]
> {
  const all = await getAllGarajeMotos();
  const supabase = createAdminClient();
  const { data: activas } = await supabase
    .from("user_moto_compra")
    .select("garaje_moto_id")
    .not("garaje_moto_id", "is", null)
    .not("estado", "in", "(cancelada,saldada)");

  const ocupadas = new Set(
    (activas ?? [])
      .map((r) => r.garaje_moto_id as string | null)
      .filter((id): id is string => Boolean(id)),
  );

  return all.filter(
    (m) =>
      m.estado === "disponible" &&
      m.cuota_inicial != null &&
      m.cuota_diaria != null &&
      !ocupadas.has(m.id),
  );
}

type GarajeMantenimientoItemQueryRow = GarajeMantenimientoItemRow & {
  inventario_productos:
    | { nombre: string; sku: string | null }
    | { nombre: string; sku: string | null }[]
    | null;
};

function mapGarajeMantenimientoItem(
  row: GarajeMantenimientoItemQueryRow,
): GarajeMantenimientoItemRow {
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
}

export async function getGarajeMantenimientoItems(
  garajeMotoId: string,
): Promise<GarajeMantenimientoItemRow[]> {
  const byMoto = await getGarajeMantenimientoItemsByMotoIds([garajeMotoId]);
  return byMoto[garajeMotoId] ?? [];
}

export async function getGarajeMantenimientoItemsByMotoIds(
  garajeMotoIds: string[],
): Promise<Record<string, GarajeMantenimientoItemRow[]>> {
  if (garajeMotoIds.length === 0) return {};

  const supabase = createAdminClient();
  const { data } = await supabase
    .from("garaje_mantenimiento_items")
    .select(
      "id, garaje_moto_id, producto_id, cantidad, costo_unitario, notas, created_at, created_by, inventario_productos(nombre, sku)",
    )
    .in("garaje_moto_id", garajeMotoIds)
    .order("created_at", { ascending: false });

  const byMoto: Record<string, GarajeMantenimientoItemRow[]> = {};
  for (const id of garajeMotoIds) byMoto[id] = [];

  for (const row of (data ?? []) as unknown as GarajeMantenimientoItemQueryRow[]) {
    const mapped = mapGarajeMantenimientoItem(row);
    (byMoto[mapped.garaje_moto_id] ??= []).push(mapped);
  }

  return byMoto;
}

export async function getFirstPendingUserId(
  queueId: InboxQueueId,
): Promise<number | null> {
  const items = await getInboxListItems(queueId);
  return items[0]?.userId ?? null;
}

function escapeIlike(value: string): string {
  return value.replace(/[%_\\]/g, "\\$&");
}

function mapMultaPendienteRow(row: {
  id: unknown;
  monto_esperado: unknown;
  monto_pagado: unknown;
  motivo: unknown;
}): MultaPendienteResumen | null {
  const monto = saldoPendiente(
    Number(row.monto_esperado) || 0,
    row.monto_pagado == null ? null : Number(row.monto_pagado),
  );
  if (monto <= 0) return null;
  const motivo =
    typeof row.motivo === "string" && row.motivo.trim()
      ? row.motivo.trim()
      : null;
  return { id: String(row.id), monto, motivo };
}

function setMatchLabel(
  map: Map<number, string>,
  userId: number,
  label: string,
  priority: number,
  priorities: Map<number, number>,
) {
  const current = priorities.get(userId);
  if (current === undefined || priority < current) {
    map.set(userId, label);
    priorities.set(userId, priority);
  }
}

export async function searchClients(
  query: string,
): Promise<ClientSearchResult[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  const supabase = createAdminClient();
  const clientScope = await getAdminClientReferralScope();
  const pattern = `%${escapeIlike(q)}%`;
  const matchLabels = new Map<number, string>();
  const matchPriorities = new Map<number, number>();

  const [
    { data: byPlaca },
    { data: byCedulaHoja },
    { data: byCedulaContrato },
    { data: byVisitaNombre },
    { data: byUser },
    { data: byNombreCompleto },
  ] = await Promise.all([
    supabase.from("user_moto_compra").select("user_id").ilike("placa", pattern),
    supabase
      .from("digital_contracts")
      .select("user_id")
      .filter("hoja_vida_data->>numero_identificacion", "ilike", pattern),
    supabase
      .from("digital_contracts")
      .select("user_id")
      .filter("contrato_data->>cedula_contratante", "ilike", pattern),
    supabase.from("visitas").select("user_id").ilike("cliente_nombre", pattern),
    supabase.from("users").select("id").ilike("user", pattern),
    supabase
      .from("digital_contracts")
      .select("user_id")
      .filter("hoja_vida_data->>nombre_completo", "ilike", pattern),
  ]);

  for (const row of byPlaca ?? []) {
    setMatchLabel(matchLabels, row.user_id as number, "Placa", 0, matchPriorities);
  }
  for (const row of [...(byCedulaHoja ?? []), ...(byCedulaContrato ?? [])]) {
    setMatchLabel(matchLabels, row.user_id as number, "Cédula", 1, matchPriorities);
  }
  for (const row of [...(byVisitaNombre ?? []), ...(byNombreCompleto ?? [])]) {
    setMatchLabel(matchLabels, row.user_id as number, "Nombre", 2, matchPriorities);
  }
  for (const row of byUser ?? []) {
    setMatchLabel(matchLabels, row.id as number, "Usuario", 3, matchPriorities);
  }

  const userIds = [...matchLabels.keys()];
  if (userIds.length === 0) return [];

  const [
    { data: users },
    { data: paidTarifas },
    { data: atrasos },
    { data: recogers },
    { data: multaRows },
  ] =
    await Promise.all([
      supabase
        .from("users")
        .select(
          "id, user, vigilado, nota_vigilancia, sello, users_documents(selfie_url, referral_source), user_moto_compra(id, modelo, color, placa, estado, estado_fisico, fecha_entrega, seleccionado_at, bike_table(imagen_url)), visitas(cliente_nombre), digital_contracts(hoja_vida_data, created_at)",
        )
        .in("id", userIds),
      supabase
        .from("tarifas_pagadas")
        .select("user_id")
        .in("user_id", userIds)
        .eq("estado", "pagada"),
      supabase
        .from("atrasos")
        .select("user_id, dias_atraso, monto_adeudado")
        .in("user_id", userIds),
      supabase
        .from("motos_para_recoger")
        .select("user_id, estado, fecha_ingreso")
        .in("user_id", userIds)
        .order("fecha_ingreso", { ascending: false }),
      supabase
        .from("tarifas_pagadas")
        .select("id, user_id, monto_esperado, monto_pagado, motivo")
        .in("user_id", userIds)
        .eq("tipo", "multa")
        .neq("estado", "pagada"),
    ]);

  const paidCount = new Map<number, number>();
  for (const row of paidTarifas ?? []) {
    const id = row.user_id as number;
    paidCount.set(id, (paidCount.get(id) ?? 0) + 1);
  }

  const diasByUser = new Map<number, number>();
  const montoByUser = new Map<number, number>();
  for (const row of atrasos ?? []) {
    diasByUser.set(row.user_id as number, Number(row.dias_atraso) || 0);
    montoByUser.set(row.user_id as number, Number(row.monto_adeudado) || 0);
  }

  const recogerByUser = new Map<number, string>();
  for (const row of recogers ?? []) {
    const id = row.user_id as number;
    if (!recogerByUser.has(id)) {
      recogerByUser.set(id, String(row.estado));
    }
  }

  const multasByUser = new Map<number, MultaPendienteResumen[]>();
  for (const row of multaRows ?? []) {
    const mapped = mapMultaPendienteRow(row);
    if (!mapped) continue;
    const id = row.user_id as number;
    const list = multasByUser.get(id) ?? [];
    list.push(mapped);
    multasByUser.set(id, list);
  }

  const results: ClientSearchResult[] = (users ?? []).flatMap((raw) => {
    const user = raw as {
      id: number;
      user: string;
      vigilado?: boolean | null;
      nota_vigilancia?: string | null;
      sello?: string | null;
      users_documents:
        | { selfie_url: string | null; referral_source: string | null }
        | { selfie_url: string | null; referral_source: string | null }[]
        | null;
      user_moto_compra:
        | {
            id: string;
            modelo: string;
            color: string;
            placa: string | null;
            estado: ClientSearchResult["compraEstado"];
            estado_fisico: string | null;
            fecha_entrega: string | null;
            seleccionado_at: string | null;
            bike_table: { imagen_url: string | null } | { imagen_url: string | null }[] | null;
          }
        | {
            id: string;
            modelo: string;
            color: string;
            placa: string | null;
            estado: ClientSearchResult["compraEstado"];
            estado_fisico: string | null;
            fecha_entrega: string | null;
            seleccionado_at: string | null;
            bike_table: { imagen_url: string | null } | { imagen_url: string | null }[] | null;
          }[]
        | null;
      visitas: { cliente_nombre: string | null } | { cliente_nombre: string | null }[] | null;
      digital_contracts:
        | {
            hoja_vida_data: Record<string, unknown>;
            created_at: string;
          }
        | {
            hoja_vida_data: Record<string, unknown>;
            created_at: string;
          }[]
        | null;
    };

    const compraRaw = user.user_moto_compra;
    const compra = Array.isArray(compraRaw) ? compraRaw[0] : compraRaw;
    const bikeRaw = compra?.bike_table;
    const bike = Array.isArray(bikeRaw) ? bikeRaw[0] : bikeRaw;

    const docRaw = user.users_documents;
    const docs = Array.isArray(docRaw) ? docRaw : docRaw ? [docRaw] : [];
    const doc = docs[0] ?? null;
    const rawReferral =
      docs.find((d) => d.referral_source)?.referral_source ?? null;
    if (!referralMatchesAdminScope(rawReferral, clientScope)) return [];

    const visitaRaw = user.visitas;
    const visita = Array.isArray(visitaRaw) ? visitaRaw[0] : visitaRaw;

    const contractsRaw = user.digital_contracts;
    const contracts = Array.isArray(contractsRaw)
      ? contractsRaw
      : contractsRaw
        ? [contractsRaw]
        : [];
    const latestContract = contracts.sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    )[0];

    const hoja = latestContract?.hoja_vida_data ?? null;
    const cedula =
      (hoja?.numero_identificacion as string | undefined)?.trim() || null;

    const nombreFromHoja = hoja?.nombre_completo as string | undefined;
    const displayName =
      nombreFromHoja?.trim() ||
      visita?.cliente_nombre?.trim() ||
      user.user;

    const diasAtraso = diasByUser.get(user.id) ?? 0;
    const montoAdeudado = montoByUser.get(user.id) ?? 0;
    const recogerEstado = recogerByUser.get(user.id) ?? null;
    const motoRecogida = motoYaRecogida({
      recoger: recogerEstado ? { estado: recogerEstado as MotoRecogerEstado } : null,
      estadoFisico: compra?.estado_fisico,
    });
    const puedeMarcarRecogida = puedeMarcarMotoRecogida({
      compraEstado: compra?.estado,
      diasAtraso,
      montoAdeudado,
      recoger: recogerEstado ? { estado: recogerEstado as MotoRecogerEstado } : null,
      estadoFisico: compra?.estado_fisico,
    });

    return [
      {
        userId: user.id,
        username: user.user,
        displayName,
        cedula,
        placa: compra?.placa ?? null,
        motoLabel: compra ? `${compra.modelo} · ${compra.color}` : null,
        compraId: compra?.id ?? null,
        compraEstado: compra?.estado ?? null,
        cuotasPagadas: paidCount.get(user.id) ?? 0,
        diasAtraso,
        montoAdeudado,
        multasPendientes: multasByUser.get(user.id) ?? [],
        motoRecogida,
        puedeMarcarRecogida,
        vigilado: user.vigilado === true,
        notaVigilancia:
          typeof user.nota_vigilancia === "string" && user.nota_vigilancia.trim()
            ? user.nota_vigilancia.trim()
            : null,
        sello: parseClienteSello(user.sello),
        matchLabel: matchLabels.get(user.id) ?? "—",
        seleccionadoAt: compra?.seleccionado_at ?? null,
        // ponytail: fecha_entrega often null on entregadas → fall back to asignación
        fechaVenta: compra?.fecha_entrega ?? compra?.seleccionado_at ?? null,
        selfieUrl: doc?.selfie_url ? String(doc.selfie_url) : null,
        motoImagenUrl: bike?.imagen_url ? String(bike.imagen_url) : null,
        referralLabel:
          referralLabel(resolveReferralSource(rawReferral)) ?? "Punto de venta",
      },
    ];
  });

  return results.sort(compareClientSearchResults);
}

export async function listClientesMotoCredito(
  limit = 200,
  options?: { onlyGuillen?: boolean },
): Promise<ClientSearchResult[]> {
  const supabase = createAdminClient();
  const clientScope = await getAdminClientReferralScope();
  const onlyGuillen = options?.onlyGuillen === true;
  if (
    onlyGuillen &&
    clientScope &&
    !referralAllowedForScopedAdmin("guillen", clientScope)
  ) {
    return [];
  }
  const { data: compras, error } = await supabase
    .from("user_moto_compra")
    .select(
      "id, modelo, color, placa, estado, estado_fisico, seleccionado_at, fecha_entrega, user_id, bike_table(imagen_url), users(id, user, vigilado, nota_vigilancia, sello, users_documents(selfie_url, referral_source), visitas(cliente_nombre), digital_contracts(hoja_vida_data, created_at))",
    )
    .order("seleccionado_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(error.message);
  if (!compras?.length) return [];

  const userIds = compras.map((row) => row.user_id as number);
  const compraIds = compras.map((row) => row.id as string);

  const [
    { data: paidTarifas },
    { data: atrasos },
    { data: recogers },
    { data: multaRows },
  ] =
    await Promise.all([
      supabase
        .from("tarifas_pagadas")
        .select("user_id")
        .in("user_id", userIds)
        .eq("estado", "pagada"),
      supabase
        .from("atrasos")
        .select("user_moto_compra_id, dias_atraso, monto_adeudado")
        .in("user_moto_compra_id", compraIds),
      supabase
        .from("motos_para_recoger")
        .select("user_moto_compra_id, estado, fecha_ingreso")
        .in("user_moto_compra_id", compraIds)
        .order("fecha_ingreso", { ascending: false }),
      supabase
        .from("tarifas_pagadas")
        .select("id, user_moto_compra_id, monto_esperado, monto_pagado, motivo")
        .in("user_moto_compra_id", compraIds)
        .eq("tipo", "multa")
        .neq("estado", "pagada"),
    ]);

  const paidCount = new Map<number, number>();
  for (const row of paidTarifas ?? []) {
    const id = row.user_id as number;
    paidCount.set(id, (paidCount.get(id) ?? 0) + 1);
  }

  const diasByCompra = new Map<string, number>();
  const montoByCompra = new Map<string, number>();
  for (const row of atrasos ?? []) {
    diasByCompra.set(
      row.user_moto_compra_id as string,
      Number(row.dias_atraso) || 0,
    );
    montoByCompra.set(
      row.user_moto_compra_id as string,
      Number(row.monto_adeudado) || 0,
    );
  }

  const recogerByCompra = new Map<string, string>();
  for (const row of recogers ?? []) {
    const id = row.user_moto_compra_id as string;
    if (!recogerByCompra.has(id)) {
      recogerByCompra.set(id, String(row.estado));
    }
  }

  const multasByCompra = new Map<string, MultaPendienteResumen[]>();
  for (const row of multaRows ?? []) {
    const mapped = mapMultaPendienteRow(row);
    if (!mapped) continue;
    const id = row.user_moto_compra_id as string;
    const list = multasByCompra.get(id) ?? [];
    list.push(mapped);
    multasByCompra.set(id, list);
  }

  const results = compras.flatMap((raw) => {
    const compra = raw as unknown as {
      id: string;
      modelo: string;
      color: string;
      placa: string | null;
      estado: ClientSearchResult["compraEstado"];
      estado_fisico: string | null;
      seleccionado_at: string;
      fecha_entrega: string | null;
      user_id: number;
      bike_table:
        | { imagen_url: string | null }
        | { imagen_url: string | null }[]
        | null;
      users:
        | {
            id: number;
            user: string;
            vigilado?: boolean | null;
            nota_vigilancia?: string | null;
            sello?: string | null;
            users_documents:
              | { selfie_url: string | null; referral_source: string | null }
              | { selfie_url: string | null; referral_source: string | null }[]
              | null;
            visitas:
              | { cliente_nombre: string | null }
              | { cliente_nombre: string | null }[]
              | null;
            digital_contracts:
              | {
                  hoja_vida_data: Record<string, unknown>;
                  created_at: string;
                }
              | {
                  hoja_vida_data: Record<string, unknown>;
                  created_at: string;
                }[]
              | null;
          }
        | {
            id: number;
            user: string;
            vigilado?: boolean | null;
            nota_vigilancia?: string | null;
            sello?: string | null;
            users_documents:
              | { selfie_url: string | null; referral_source: string | null }
              | { selfie_url: string | null; referral_source: string | null }[]
              | null;
            visitas:
              | { cliente_nombre: string | null }
              | { cliente_nombre: string | null }[]
              | null;
            digital_contracts:
              | {
                  hoja_vida_data: Record<string, unknown>;
                  created_at: string;
                }
              | {
                  hoja_vida_data: Record<string, unknown>;
                  created_at: string;
                }[]
              | null;
          }[]
        | null;
    };

    const usersRaw = compra.users;
    const user = Array.isArray(usersRaw) ? usersRaw[0] : usersRaw;

    const diasAtraso = diasByCompra.get(compra.id) ?? 0;
    const montoAdeudado = montoByCompra.get(compra.id) ?? 0;
    const recogerEstado = recogerByCompra.get(compra.id) ?? null;
    const motoRecogidaFlag = motoYaRecogida({
      recoger: recogerEstado
        ? { estado: recogerEstado as MotoRecogerEstado }
        : null,
      estadoFisico: compra.estado_fisico,
    });
    const puedeMarcarRecogidaFlag = puedeMarcarMotoRecogida({
      compraEstado: compra.estado,
      diasAtraso,
      montoAdeudado,
      recoger: recogerEstado
        ? { estado: recogerEstado as MotoRecogerEstado }
        : null,
      estadoFisico: compra.estado_fisico,
    });
    const vigiladoFlag = user?.vigilado === true;
    const notaVigilanciaFlag =
      typeof user?.nota_vigilancia === "string" && user.nota_vigilancia.trim()
        ? user.nota_vigilancia.trim()
        : null;

    if (!user) {
      return [
        {
          userId: compra.user_id,
          username: String(compra.user_id),
          displayName: String(compra.user_id),
          cedula: null,
          placa: compra.placa,
          motoLabel: `${compra.modelo} · ${compra.color}`,
          compraId: compra.id,
          compraEstado: compra.estado,
          cuotasPagadas: paidCount.get(compra.user_id) ?? 0,
          diasAtraso,
          montoAdeudado,
          multasPendientes: multasByCompra.get(compra.id) ?? [],
          motoRecogida: motoRecogidaFlag,
          puedeMarcarRecogida: puedeMarcarRecogidaFlag,
          vigilado: false,
          notaVigilancia: null,
          sello: null,
          matchLabel: "",
          seleccionadoAt: compra.seleccionado_at,
          fechaVenta: compra.fecha_entrega ?? compra.seleccionado_at ?? null,
          selfieUrl: null,
          motoImagenUrl: null,
          referralLabel: "Punto de venta",
        },
      ];
    }

    const visitaRaw = user.visitas;
    const visita = Array.isArray(visitaRaw) ? visitaRaw[0] : visitaRaw;
    const docRaw = user.users_documents;
    const docs = Array.isArray(docRaw) ? docRaw : docRaw ? [docRaw] : [];
    const doc = docs[0] ?? null;
    const rawReferral =
      docs.find((d) => d.referral_source)?.referral_source ?? null;
    const isGuillen = isHiddenReferral(rawReferral);
    if (onlyGuillen) {
      if (!isGuillen) return [];
      if (!referralAllowedForScopedAdmin("guillen", clientScope)) return [];
    } else {
      if (isGuillen) return [];
      if (!referralMatchesAdminScope(rawReferral, clientScope)) return [];
    }    const bikeRaw = compra.bike_table;
    const bike = Array.isArray(bikeRaw) ? bikeRaw[0] : bikeRaw;

    const contractsRaw = user.digital_contracts;
    const contracts = Array.isArray(contractsRaw)
      ? contractsRaw
      : contractsRaw
        ? [contractsRaw]
        : [];
    const latestContract = contracts.sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    )[0];

    const hoja = latestContract?.hoja_vida_data ?? null;
    const cedula =
      (hoja?.numero_identificacion as string | undefined)?.trim() || null;

    const nombreFromHoja = hoja?.nombre_completo as string | undefined;
    const displayName =
      nombreFromHoja?.trim() ||
      visita?.cliente_nombre?.trim() ||
      user.user;

    return [
      {
        userId: user.id,
        username: user.user,
        displayName,
        cedula,
        placa: compra.placa,
        motoLabel: `${compra.modelo} · ${compra.color}`,
        compraId: compra.id,
        compraEstado: compra.estado,
        cuotasPagadas: paidCount.get(user.id) ?? 0,
        diasAtraso,
        montoAdeudado,
        multasPendientes: multasByCompra.get(compra.id) ?? [],
        motoRecogida: motoRecogidaFlag,
        puedeMarcarRecogida: puedeMarcarRecogidaFlag,
        vigilado: vigiladoFlag,
        notaVigilancia: notaVigilanciaFlag,
        sello: parseClienteSello(user.sello),
        matchLabel: "",
        seleccionadoAt: compra.seleccionado_at,
        // ponytail: fecha_entrega often null on entregadas → fall back to asignación
        fechaVenta: compra.fecha_entrega ?? compra.seleccionado_at ?? null,
        selfieUrl: doc?.selfie_url ? String(doc.selfie_url) : null,
        motoImagenUrl: bike?.imagen_url ? String(bike.imagen_url) : null,
        referralLabel:
          referralLabel(resolveReferralSource(rawReferral)) ?? "Punto de venta",
      },
    ];
  });

  return results.sort(compareClientSearchResults);
}

export async function getClienteFacturacion(
  userId: number,
): Promise<ClienteFacturacion | null> {
  const supabase = createAdminClient();

  const { data: user, error: userError } = await supabase
    .from("users")
    .select(
      "id, user, visitas(cliente_nombre), digital_contracts(hoja_vida_data, contrato_data, created_at), user_moto_compra(id, modelo, color, placa, cuota_inicial_monto, monto_cuota_periodo, monto_cuota_adelantada, monto_visita_monto, monto_total_primer_pago, admin_data)",
    )
    .eq("id", userId)
    .maybeSingle();

  if (userError) throw new Error(userError.message);
  if (!user) return null;

  const compraRaw = user.user_moto_compra;
  const compra = Array.isArray(compraRaw) ? compraRaw[0] : compraRaw;

  const contracts = user.digital_contracts ?? [];
  const latestContract = [...contracts].sort(
    (a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  )[0];

  const hoja = latestContract?.hoja_vida_data ?? null;
  const contrato = latestContract?.contrato_data ?? null;
  const visitaRaw = user.visitas;
  const visita = Array.isArray(visitaRaw) ? visitaRaw[0] : visitaRaw;

  const cedula =
    (hoja?.numero_identificacion as string | undefined)?.trim() ||
    (contrato?.cedula_contratante as string | undefined)?.trim() ||
    "";

  const clienteNombre =
    (hoja?.nombre_completo as string | undefined)?.trim() ||
    visita?.cliente_nombre?.trim() ||
    user.user;

  return {
    userId: user.id as number,
    clienteNombre,
    clienteCedula: cedula,
    compraId: (compra?.id as string | undefined) ?? null,
    motoModelo: (compra?.modelo as string | undefined) ?? null,
    motoColor: (compra?.color as string | undefined) ?? null,
    placa: (compra?.placa as string | undefined) ?? null,
    cuotaInicial: (compra?.cuota_inicial_monto as number | undefined) ?? null,
    cuotaAdelantada:
      (compra?.monto_cuota_adelantada as number | undefined) ??
      (cobraCuotaAdelantada(
        compra as {
          monto_cuota_adelantada?: number | null;
          admin_data?: { cobra_cuota_adelantada?: boolean };
        } | null,
      )
        ? ((compra?.monto_cuota_periodo as number | undefined) ?? null)
        : 0),
    montoVisita: (compra?.monto_visita_monto as number | undefined) ?? null,
    totalPrimerPago: (compra?.monto_total_primer_pago as number | undefined) ?? null,
  };
}

export async function getAllTarjetasPropiedad(): Promise<TarjetaPropiedadRow[]> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("tarjetas_propiedad")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);
  return (data ?? []) as TarjetaPropiedadRow[];
}

/** Consulta pública por placa: solo fotos + placa (sin OCR / datos personales). */
export async function getTarjetaPropiedadByPlaca(
  placa: string,
): Promise<Pick<
  TarjetaPropiedadRow,
  "id" | "placa" | "imagen_url" | "imagen_reverso_url"
> | null> {
  const normalized = placa.trim().toUpperCase().replace(/\s+/g, "");
  if (normalized.length < 5) return null;

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("tarjetas_propiedad")
    .select("id, placa, imagen_url, imagen_reverso_url")
    .eq("placa", normalized)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return data;
}
