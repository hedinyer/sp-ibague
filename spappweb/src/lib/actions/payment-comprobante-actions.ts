"use server";
import { requirePermiso } from "@/lib/auth/acceso";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { emitPagoCompletoOnTransition } from "@/lib/agent/pipeline-events";
import { requireAdminSession } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { STORAGE_BUCKETS } from "@/lib/supabase/storage-buckets";
import {
  cobraCuotaAdelantada,
  cuotaDiariaFromPeriodo,
  montoCuotaPeriodo,
} from "@/lib/moto-payment";
import {
  allocateCobroPrimerPago,
  faltanteConcepto,
  faltanteTotal,
  primerPagoCubierto,
  type PrimerPagoConcepto,
} from "@/lib/payments/primer-pago-progress";
import type { FrecuenciaPago } from "@/lib/pipeline/types";
import { getStoragePublicUrl } from "@/lib/utils/storage-urls";
import {
  isReferenciaDuplicada,
  normalizeReferencia,
} from "@/lib/payments/referencia";
import type {
  BancoOrigen,
  ContextoPago,
  MedioPagoAdmin,
  PagoRow,
  UserMotoCompraRow,
} from "@/lib/pipeline/types";
import { BANCO_ORIGEN_LABELS } from "@/lib/pipeline/types";
import { recalcularTarifasProductoCredito } from "@/lib/payments/tarifas-producto-credito";
import { recargoDatafonoParaMedio } from "@/lib/payments/recargo-datafono";
import { assertClaveAccionesCliente } from "@/lib/actions/clientes-clave-actions";
import { registrarCajaCobroActor } from "@/lib/caja/caja-cobro-actor";

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

const MEDIO_PAGO_ADMIN_VALUES = [
  "nequi_nicolas",
  "davivienda",
  "efectivo",
  "datafono",
] as const;

function isPresencialMedio(medio: MedioPagoAdmin): boolean {
  return medio === "efectivo" || medio === "datafono";
}

function resolveReferenciaPresencial(
  medio: MedioPagoAdmin,
  referencia: string,
): string {
  const trimmed = referencia.trim();
  if (trimmed) return normalizeReferencia(trimmed);
  if (medio === "efectivo") return `EF-${Date.now()}`;
  if (medio === "datafono") return `DF-${Date.now()}`;
  return trimmed;
}

function revalidateClient(userId: number) {
  revalidatePath("/inbox");
  revalidatePath("/caja");
  revalidatePath(`/clientes/${userId}`);
}

async function assertAdmin() {
  await requireAdminSession();
  return createAdminClient();
}

function todayBogota(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
  }).format(new Date());
}

async function assertCajaAbiertaHoyParaPresencial(
  supabase: Awaited<ReturnType<typeof assertAdmin>>,
  medio: MedioPagoAdmin,
) {
  if (!isPresencialMedio(medio)) return;

  const { data, error } = await supabase
    .from("caja_sesiones")
    .select("id, closed_at")
    .eq("fecha", todayBogota())
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data || data.closed_at != null) {
    throw new Error(
      `Abre la caja antes de registrar pagos en ${medio === "efectivo" ? "efectivo" : "datáfono"}.`,
    );
  }
}

function extensionFor(mime: string): string {
  switch (mime) {
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    default:
      return "jpg";
  }
}

function validateImageFile(file: unknown): File {
  if (!(file instanceof File) || file.size === 0) {
    throw new Error("Selecciona una imagen del comprobante.");
  }
  if (file.size > MAX_BYTES) {
    throw new Error("La imagen no puede superar 5 MB.");
  }
  if (!ALLOWED_MIME.has(file.type)) {
    throw new Error("Usa JPG, PNG o WebP.");
  }
  return file;
}

function optionalImageFile(file: unknown): File | null {
  if (!(file instanceof File) || file.size === 0) return null;
  return validateImageFile(file);
}

function medioPagoUsuarioFromAdmin(
  medio: MedioPagoAdmin,
): "nequi" | "davivienda" | "efectivo" | "datafono" {
  if (medio === "davivienda") return "davivienda";
  if (medio === "efectivo") return "efectivo";
  if (medio === "datafono") return "datafono";
  return "nequi";
}

async function assertReferenciaUnicaPorCliente(
  supabase: Awaited<ReturnType<typeof assertAdmin>>,
  userId: number,
  referencia: string,
  excludePagoId?: string,
) {
  const normalizada = normalizeReferencia(referencia);
  if (!normalizada) {
    throw new Error("Ingresa la referencia.");
  }

  const { data, error } = await supabase
    .from("pagos")
    .select("id, referencia")
    .eq("user_id", userId)
    .not("referencia", "is", null);

  if (error) throw new Error(error.message);

  const usadas = (data ?? [])
    .filter((row) => row.id !== excludePagoId)
    .map((row) => String(row.referencia));

  if (isReferenciaDuplicada(normalizada, usadas)) {
    throw new Error("Esta referencia ya fue usada en otro pago de este cliente.");
  }
}

async function assertConceptoNoCubierto(
  supabase: Awaited<ReturnType<typeof assertAdmin>>,
  compraId: string,
  contexto: PrimerPagoConcepto,
) {
  const { data: compra, error: compraError } = await supabase
    .from("user_moto_compra")
    .select(
      "id, cuota_inicial_monto, monto_cuota_periodo, monto_visita_monto, estado, pago_inicial_confirmado, pago_cuota_confirmado, pago_visita_confirmado, admin_data",
    )
    .eq("id", compraId)
    .maybeSingle();

  if (compraError) throw new Error(compraError.message);
  if (!compra) throw new Error("Compra no encontrada.");

  if (compra.estado !== "pendiente_pago" && compra.estado !== "lista_retiro") {
    throw new Error("No se pueden registrar abonos en este estado.");
  }

  const { data: pagos, error: pagosError } = await supabase
    .from("pagos")
    .select(
      "id, monto, contexto_pago, estado, medio_pago_admin, user_moto_compra_id, user_id, referencia, comprobante_url, origen, reportado_at, confirmado_at, confirmado_por, fecha_comprobante, tarifa_objetivo_id, notas_admin, created_at, updated_at, dias_cubiertos, medio_pago_usuario, recargo_datafono",
    )
    .eq("user_moto_compra_id", compraId)
    .eq("estado", "confirmado");

  if (pagosError) throw new Error(pagosError.message);

  const faltante = faltanteConcepto(
    compra as UserMotoCompraRow,
    (pagos ?? []) as PagoRow[],
    contexto,
  );

  if (faltante <= 0) {
    const msg: Record<PrimerPagoConcepto, string> = {
      inicial: "La cuota inicial ya está cubierta.",
      cuota_adelantada: "La cuota adelantada ya está cubierta.",
      visita: "La visita domiciliaria ya está cubierta.",
    };
    throw new Error(msg[contexto]);
  }

  return { compra: compra as UserMotoCompraRow, faltante };
}

export async function checkReferenciaPagoUsada(input: {
  userId: number;
  referencia: string;
}): Promise<{ duplicada: boolean }> {
  await requirePermiso("hoy.pago");

  await requireAdminSession();
  const supabase = createAdminClient();
  const normalizada = normalizeReferencia(input.referencia);
  if (!normalizada) return { duplicada: false };

  const { data, error } = await supabase
    .from("pagos")
    .select("referencia")
    .eq("user_id", input.userId)
    .not("referencia", "is", null);

  if (error) throw new Error(error.message);

  return {
    duplicada: isReferenciaDuplicada(
      normalizada,
      (data ?? []).map((row) => String(row.referencia)),
    ),
  };
}

const confirmPagoSchema = z.object({
  userId: z.number(),
  compraId: z.string().uuid(),
  contexto: z.enum([
    "tarifa",
    "inicial",
    "cuota_adelantada",
    "visita",
    "producto_inicial",
    "producto_cuota",
  ]),
  tarifaId: z.string().uuid().optional(),
  compraProductoCreditoId: z.string().uuid().optional(),
  referencia: z.string().optional(),
  monto: z.number().int().positive("El monto debe ser mayor a 0"),
  fechaComprobante: z.string().optional(),
  medioPagoAdmin: z.enum(MEDIO_PAGO_ADMIN_VALUES),
  bancoOrigen: z.enum([
    "nequi",
    "davivienda",
    "bancolombia",
    "banco_bogota",
    "pse",
    "otro",
  ]),
  entradaManual: z.boolean(),
  notas: z.string().optional(),
});

export async function confirmPagoConComprobante(
  formData: FormData,
): Promise<{ ok: true; pagoId: string; referencia: string; confirmadoAt: string }> {
  await requirePermiso(["hoy.pago","clientes.primer_pago"]);

  const session = await requireAdminSession();
  const supabase = createAdminClient();
  const confirmadoPor = session.username?.trim() || "admin";

  const parsed = confirmPagoSchema.parse({
    userId: Number(formData.get("userId")),
    compraId: String(formData.get("compraId")),
    contexto: String(formData.get("contexto")) as ContextoPago,
    tarifaId: formData.get("tarifaId")
      ? String(formData.get("tarifaId"))
      : undefined,
    compraProductoCreditoId: formData.get("compraProductoCreditoId")
      ? String(formData.get("compraProductoCreditoId"))
      : undefined,
    referencia: formData.get("referencia")
      ? String(formData.get("referencia")).trim()
      : undefined,
    monto: Number(formData.get("monto")),
    fechaComprobante: formData.get("fechaComprobante")
      ? String(formData.get("fechaComprobante"))
      : undefined,
    medioPagoAdmin: String(
      formData.get("medioPagoAdmin"),
    ) as MedioPagoAdmin,
    bancoOrigen: String(formData.get("bancoOrigen")) as BancoOrigen,
    entradaManual: formData.get("entradaManual") === "true",
    notas: formData.get("notas")
      ? String(formData.get("notas"))
      : undefined,
  });

  const isPrimerPago =
    parsed.contexto === "inicial" ||
    parsed.contexto === "cuota_adelantada" ||
    parsed.contexto === "visita";
  const isProductoCredito =
    parsed.contexto === "producto_inicial" ||
    parsed.contexto === "producto_cuota";
  const presencial = isPresencialMedio(parsed.medioPagoAdmin);
  const file = optionalImageFile(formData.get("file"));

  if (parsed.contexto === "tarifa" && !parsed.tarifaId) {
    throw new Error("Falta la tarifa a confirmar.");
  }

  if (isProductoCredito && !parsed.compraProductoCreditoId) {
    throw new Error("Falta el producto a crédito.");
  }

  if (parsed.contexto === "tarifa" && !file && !presencial) {
    throw new Error("Sube el comprobante de pago.");
  }

  if ((isPrimerPago || isProductoCredito) && !file && !presencial) {
    throw new Error("Sube el comprobante de pago.");
  }

  await assertCajaAbiertaHoyParaPresencial(supabase, parsed.medioPagoAdmin);

  if (isPrimerPago) {
    await assertConceptoNoCubierto(
      supabase,
      parsed.compraId,
      parsed.contexto as PrimerPagoConcepto,
    );
  }

  if (isProductoCredito) {
    const { data: item, error: itemError } = await supabase
      .from("compra_productos_credito")
      .select(
        "id, user_moto_compra_id, nombre, cuota_inicial_monto, cuota_diaria_monto, plazo_dias, cantidad",
      )
      .eq("id", parsed.compraProductoCreditoId!)
      .maybeSingle();
    if (itemError) throw new Error(itemError.message);
    if (!item) throw new Error("Producto a crédito no encontrado.");
    if (item.user_moto_compra_id !== parsed.compraId) {
      throw new Error("El producto no pertenece a esta compra.");
    }

    const { data: abonosPrev, error: abonosError } = await supabase
      .from("pagos")
      .select("monto")
      .eq("compra_producto_credito_id", item.id)
      .eq("contexto_pago", parsed.contexto)
      .eq("estado", "confirmado");
    if (abonosError) throw new Error(abonosError.message);

    const recibido = (abonosPrev ?? []).reduce(
      (sum, row) => sum + Number(row.monto),
      0,
    );
    const esperado =
      parsed.contexto === "producto_inicial"
        ? Number(item.cuota_inicial_monto) * Number(item.cantidad)
        : Number(item.cuota_diaria_monto) *
          Number(item.cantidad) *
          Math.max(Number(item.plazo_dias ?? 0), 0);
    if (esperado <= 0) {
      throw new Error(
        parsed.contexto === "producto_cuota"
          ? "Define el plazo en días del producto antes de registrar cuotas."
          : "Este producto no tiene cuota inicial.",
      );
    }
    if (recibido >= esperado) {
      throw new Error(
        parsed.contexto === "producto_inicial"
          ? "La inicial de este producto ya está cubierta."
          : "Las cuotas de este producto ya están cubiertas.",
      );
    }
  }

  if (parsed.contexto === "tarifa") {
    const { data: tarifa, error: tarifaError } = await supabase
      .from("tarifas_pagadas")
      .select("id, estado, monto_esperado")
      .eq("id", parsed.tarifaId!)
      .maybeSingle();

    if (tarifaError) throw new Error(tarifaError.message);
    if (!tarifa) throw new Error("Tarifa no encontrada.");
    if (tarifa.estado === "pagada") {
      throw new Error("Esta tarifa ya está pagada.");
    }
    if (tarifa.estado === "refinanciada") {
      throw new Error(
        "Esta cuota pertenece a un contrato anterior (refinanciado).",
      );
    }
  }

  let referencia = parsed.referencia?.trim() ?? "";
  if (presencial) {
    referencia = resolveReferenciaPresencial(parsed.medioPagoAdmin, referencia);
  }
  if (!referencia) {
    throw new Error("Ingresa la referencia.");
  }

  await assertReferenciaUnicaPorCliente(
    supabase,
    parsed.userId,
    referencia,
  );

  let comprobanteUrl: string | null = null;
  if (file) {
    const path = `${parsed.userId}/${parsed.compraId}/${Date.now()}.${extensionFor(file.type)}`;
    const bytes = Buffer.from(await file.arrayBuffer());

    const { error: uploadError } = await supabase.storage
      .from(STORAGE_BUCKETS.pagosComprobantes)
      .upload(path, bytes, {
        contentType: file.type,
        upsert: true,
      });

    if (uploadError) {
      throw new Error(`No se pudo subir el comprobante: ${uploadError.message}`);
    }

    comprobanteUrl = getStoragePublicUrl(
      STORAGE_BUCKETS.pagosComprobantes,
      path,
    );
    if (!comprobanteUrl) {
      throw new Error("No se pudo obtener la URL del comprobante.");
    }
  }

  let fechaComprobante = parsed.fechaComprobante?.trim() ?? "";
  if (!fechaComprobante) {
    if (presencial) {
      fechaComprobante = new Date().toISOString();
    } else {
      throw new Error("Ingresa la fecha del comprobante.");
    }
  }

  const notasAdmin = [
    parsed.notas?.trim(),
    parsed.entradaManual ? "Entrada manual" : null,
    parsed.bancoOrigen !== "nequi" && parsed.bancoOrigen !== "davivienda"
      ? BANCO_ORIGEN_LABELS[parsed.bancoOrigen]
      : null,
  ]
    .filter(Boolean)
    .join(" · ") || null;

  const { data: compraBefore } = await supabase
    .from("user_moto_compra")
    .select("estado")
    .eq("id", parsed.compraId)
    .maybeSingle();

  const { data: inserted, error: insertError } = await supabase
    .from("pagos")
    .insert({
      user_moto_compra_id: parsed.compraId,
      user_id: parsed.userId,
      monto: parsed.monto,
      medio_pago_usuario: medioPagoUsuarioFromAdmin(parsed.medioPagoAdmin),
      medio_pago_admin: parsed.medioPagoAdmin,
      referencia: normalizeReferencia(referencia),
      comprobante_url: comprobanteUrl,
      origen: "admin",
      estado: "confirmado",
      confirmado_at: new Date().toISOString(),
      confirmado_por: confirmadoPor,
      fecha_comprobante: fechaComprobante,
      tarifa_objetivo_id:
        parsed.contexto === "tarifa" ? parsed.tarifaId! : null,
      compra_producto_credito_id: isProductoCredito
        ? parsed.compraProductoCreditoId!
        : null,
      contexto_pago: parsed.contexto,
      notas_admin: notasAdmin,
      recargo_datafono: recargoDatafonoParaMedio(
        parsed.medioPagoAdmin,
        parsed.monto,
      ),
    })
    .select("id")
    .single();

  if (insertError) {
    if (insertError.code === "23505") {
      throw new Error("Esta referencia ya fue usada en otro pago de este cliente.");
    }
    throw new Error(insertError.message);
  }

  await registrarCajaCobroActor({
    origen: "pago",
    ref: String(inserted.id),
    userId: session.userId ?? null,
    usuario: confirmadoPor,
  });

  if (
    parsed.contexto === "producto_cuota" &&
    parsed.compraProductoCreditoId
  ) {
    await recalcularTarifasProductoCredito(
      supabase,
      parsed.compraProductoCreditoId,
    );
  }

  await emitPagoCompletoOnTransition(
    parsed.userId,
    parsed.compraId,
    compraBefore?.estado as string | null,
  );

  revalidateClient(parsed.userId);
  return {
    ok: true,
    pagoId: inserted.id as string,
    referencia: normalizeReferencia(referencia),
    confirmadoAt: new Date().toISOString(),
  };
}

export async function removePagoAbono(
  pagoId: string,
  userId: number,
): Promise<{ ok: true }> {
  await requirePermiso("clientes.abono");

  const supabase = await assertAdmin();

  const { data: pago, error: pagoError } = await supabase
    .from("pagos")
    .select("id, contexto_pago, user_moto_compra_id, compra_producto_credito_id")
    .eq("id", pagoId)
    .maybeSingle();

  if (pagoError) throw new Error(pagoError.message);
  if (!pago) throw new Error("Abono no encontrado.");

  if (
    pago.contexto_pago !== "inicial" &&
    pago.contexto_pago !== "cuota_adelantada" &&
    pago.contexto_pago !== "visita" &&
    pago.contexto_pago !== "producto_inicial" &&
    pago.contexto_pago !== "producto_cuota"
  ) {
    throw new Error("Solo se pueden eliminar abonos del primer pago o de productos a crédito.");
  }

  const { data: compra, error: compraError } = await supabase
    .from("user_moto_compra")
    .select("estado")
    .eq("id", pago.user_moto_compra_id)
    .maybeSingle();

  if (compraError) throw new Error(compraError.message);
  if (!compra) throw new Error("Compra no encontrada.");

  const isProducto =
    pago.contexto_pago === "producto_inicial" ||
    pago.contexto_pago === "producto_cuota";

  if (
    !isProducto &&
    (compra.estado === "entregada" || compra.estado === "cancelada")
  ) {
    throw new Error("No se pueden eliminar abonos en este estado.");
  }

  if (compra.estado === "cancelada") {
    throw new Error("No se pueden eliminar abonos en este estado.");
  }

  const { error: deleteError } = await supabase
    .from("pagos")
    .delete()
    .eq("id", pagoId);

  if (deleteError) throw new Error(deleteError.message);

  if (
    pago.contexto_pago === "producto_cuota" &&
    pago.compra_producto_credito_id
  ) {
    await recalcularTarifasProductoCredito(
      supabase,
      String(pago.compra_producto_credito_id),
    );
  }

  revalidateClient(userId);
  return { ok: true };
}

/**
 * Elimina un pago confirmado (p. ej. tarifa de renting) y recalcula las
 * tarifas afectadas. Protegido con la clave de acciones de cliente (0707).
 */
export async function eliminarPagoConClave(input: {
  pagoId: string;
  userId: number;
  clave: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAdminSession();

  const parsed = z
    .object({
      pagoId: z.string().uuid(),
      userId: z.number().int().positive(),
      clave: z.string(),
    })
    .parse(input);

  const claveOk = await assertClaveAccionesCliente(parsed.clave);
  if (!claveOk.ok) return claveOk;

  const supabase = await assertAdmin();

  const { data: pago, error: pagoError } = await supabase
    .from("pagos")
    .select(
      "id, user_id, estado, contexto_pago, compra_producto_credito_id, referencia, monto",
    )
    .eq("id", parsed.pagoId)
    .eq("user_id", parsed.userId)
    .maybeSingle();

  if (pagoError) return { ok: false, error: pagoError.message };
  if (!pago) return { ok: false, error: "Pago no encontrado." };
  if (pago.estado !== "confirmado") {
    return { ok: false, error: "Solo se pueden eliminar pagos confirmados." };
  }

  const { data: aplicaciones, error: appsError } = await supabase
    .from("pago_tarifa_aplicaciones")
    .select("tarifa_id")
    .eq("pago_id", parsed.pagoId);

  if (appsError) return { ok: false, error: appsError.message };

  const tarifaIds = [
    ...new Set(
      (aplicaciones ?? [])
        .map((a) => a.tarifa_id as string)
        .filter(Boolean),
    ),
  ];

  const { error: deleteError } = await supabase
    .from("pagos")
    .delete()
    .eq("id", parsed.pagoId)
    .eq("user_id", parsed.userId);

  if (deleteError) return { ok: false, error: deleteError.message };

  if (tarifaIds.length > 0) {
    const hoyBogota = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Bogota",
    }).format(new Date());

    const { data: tarifas, error: tarifasError } = await supabase
      .from("tarifas_pagadas")
      .select("id, monto_esperado, fecha_vencimiento, estado")
      .in("id", tarifaIds);

    if (tarifasError) return { ok: false, error: tarifasError.message };

    for (const tarifa of tarifas ?? []) {
      if (tarifa.estado === "refinanciada") continue;

      const { data: restoApps, error: restoError } = await supabase
        .from("pago_tarifa_aplicaciones")
        .select("monto_aplicado")
        .eq("tarifa_id", tarifa.id);

      if (restoError) return { ok: false, error: restoError.message };

      const sum = (restoApps ?? []).reduce(
        (acc, row) => acc + Number(row.monto_aplicado ?? 0),
        0,
      );
      const completa = sum >= Number(tarifa.monto_esperado);
      const estado = completa
        ? "pagada"
        : String(tarifa.fecha_vencimiento) <= hoyBogota
          ? "vencida"
          : "pendiente";

      const patch: {
        monto_pagado: number | null;
        estado: string;
        updated_at: string;
        pagada_at?: null;
        confirmada_por?: null;
      } = {
        monto_pagado: sum > 0 ? sum : null,
        estado,
        updated_at: new Date().toISOString(),
      };
      if (!completa) {
        patch.pagada_at = null;
        patch.confirmada_por = null;
      }

      const { error: updError } = await supabase
        .from("tarifas_pagadas")
        .update(patch)
        .eq("id", tarifa.id);

      if (updError) return { ok: false, error: updError.message };
    }
  }

  if (
    pago.contexto_pago === "producto_cuota" &&
    pago.compra_producto_credito_id
  ) {
    await recalcularTarifasProductoCredito(
      supabase,
      String(pago.compra_producto_credito_id),
    );
  }

  revalidateClient(parsed.userId);
  return { ok: true };
}

export async function updatePagoAbono(input: {
  pagoId: string;
  userId: number;
  monto: number;
  referencia: string;
  medioPagoAdmin: MedioPagoAdmin;
  contexto: PrimerPagoConcepto;
}): Promise<{ ok: true }> {
  await requirePermiso("clientes.abono");

  const parsed = z
    .object({
      pagoId: z.string().uuid(),
      userId: z.number().int().positive(),
      monto: z.number().int().positive("El monto debe ser mayor a 0"),
      referencia: z.string().min(1, "Ingresa la referencia."),
      medioPagoAdmin: z.enum(MEDIO_PAGO_ADMIN_VALUES),
      contexto: z.enum(["inicial", "cuota_adelantada", "visita"]),
    })
    .parse(input);

  const supabase = await assertAdmin();

  const { data: pago, error: pagoError } = await supabase
    .from("pagos")
    .select("id, contexto_pago, user_moto_compra_id, user_id, referencia")
    .eq("id", parsed.pagoId)
    .maybeSingle();

  if (pagoError) throw new Error(pagoError.message);
  if (!pago) throw new Error("Abono no encontrado.");
  if (pago.user_id !== parsed.userId) {
    throw new Error("El abono no pertenece a este cliente.");
  }

  if (
    pago.contexto_pago !== "inicial" &&
    pago.contexto_pago !== "cuota_adelantada" &&
    pago.contexto_pago !== "visita"
  ) {
    throw new Error("Solo se pueden editar abonos del primer pago.");
  }

  const { data: compra, error: compraError } = await supabase
    .from("user_moto_compra")
    .select("estado")
    .eq("id", pago.user_moto_compra_id)
    .maybeSingle();

  if (compraError) throw new Error(compraError.message);
  if (!compra) throw new Error("Compra no encontrada.");

  if (compra.estado !== "pendiente_pago" && compra.estado !== "lista_retiro") {
    throw new Error("No se pueden editar abonos en este estado.");
  }

  const referencia = isPresencialMedio(parsed.medioPagoAdmin)
    ? resolveReferenciaPresencial(parsed.medioPagoAdmin, parsed.referencia)
    : normalizeReferencia(parsed.referencia);

  if (!referencia) {
    throw new Error("Ingresa la referencia.");
  }

  await assertCajaAbiertaHoyParaPresencial(supabase, parsed.medioPagoAdmin);

  await assertReferenciaUnicaPorCliente(
    supabase,
    parsed.userId,
    referencia,
    parsed.pagoId,
  );

  const { error: updateError } = await supabase
    .from("pagos")
    .update({
      monto: parsed.monto,
      referencia,
      medio_pago_admin: parsed.medioPagoAdmin,
      medio_pago_usuario: medioPagoUsuarioFromAdmin(parsed.medioPagoAdmin),
      contexto_pago: parsed.contexto,
      recargo_datafono: recargoDatafonoParaMedio(
        parsed.medioPagoAdmin,
        parsed.monto,
      ),
    })
    .eq("id", parsed.pagoId);

  if (updateError) {
    if (updateError.code === "23505") {
      throw new Error("Esta referencia ya fue usada en otro pago de este cliente.");
    }
    throw new Error(updateError.message);
  }

  revalidateClient(parsed.userId);
  return { ok: true };
}

export async function updateMontosPrimerPagoCompra(input: {
  userId: number;
  compraId: string;
  cuotaInicial: number;
  montoCuotaPeriodo: number;
}): Promise<{ ok: true }> {
  await requirePermiso("clientes.primer_pago");

  const parsed = z
    .object({
      userId: z.number().int().positive(),
      compraId: z.string().uuid(),
      cuotaInicial: z.number().int().min(0),
      montoCuotaPeriodo: z.number().int().positive(),
    })
    .parse(input);

  const supabase = await assertAdmin();

  const { data: compra, error: compraError } = await supabase
    .from("user_moto_compra")
    .select(
      "id, digital_contract_id, estado, cuota_inicial_monto, monto_cuota_periodo, monto_cuota_adelantada, monto_visita_monto, admin_data",
    )
    .eq("id", parsed.compraId)
    .eq("user_id", parsed.userId)
    .maybeSingle();

  if (compraError) throw new Error(compraError.message);
  if (!compra) throw new Error("Compra no encontrada.");
  if (compra.estado !== "pendiente_pago" && compra.estado !== "lista_retiro") {
    throw new Error("No se pueden cambiar las cuotas en este estado.");
  }

  const { data: pagos, error: pagosError } = await supabase
    .from("pagos")
    .select("monto, contexto_pago, estado")
    .eq("user_moto_compra_id", parsed.compraId)
    .in("contexto_pago", ["inicial", "cuota_adelantada"])
    .eq("estado", "confirmado");

  if (pagosError) throw new Error(pagosError.message);

  let recibidoInicial = 0;
  let recibidoCuota = 0;
  for (const p of pagos ?? []) {
    if (p.contexto_pago === "inicial") recibidoInicial += Number(p.monto);
    if (p.contexto_pago === "cuota_adelantada") recibidoCuota += Number(p.monto);
  }

  if (parsed.cuotaInicial < recibidoInicial) {
    throw new Error(
      `Ya se recibieron ${recibidoInicial.toLocaleString("es-CO")} de cuota inicial; el monto no puede ser menor.`,
    );
  }
  const cobraAdelantada = cobraCuotaAdelantada(
    compra as {
      monto_cuota_adelantada?: number;
      admin_data?: { cobra_cuota_adelantada?: boolean };
    },
  );
  if (cobraAdelantada && parsed.montoCuotaPeriodo < recibidoCuota) {
    throw new Error(
      `Ya se recibieron ${recibidoCuota.toLocaleString("es-CO")} de cuota adelantada; el monto no puede ser menor.`,
    );
  }

  const adelantadaActual =
    (compra as { monto_cuota_adelantada?: number }).monto_cuota_adelantada ??
    (cobraAdelantada ? Number(compra.monto_cuota_periodo) : 0);
  const eraPeriodoCompleto =
    adelantadaActual > 0 &&
    adelantadaActual === Number(compra.monto_cuota_periodo);
  const montoCuotaAdelantada = cobraAdelantada
    ? eraPeriodoCompleto
      ? parsed.montoCuotaPeriodo
      : Math.min(adelantadaActual, parsed.montoCuotaPeriodo)
    : 0;

  if (montoCuotaAdelantada < recibidoCuota) {
    throw new Error(
      `Ya se recibieron ${recibidoCuota.toLocaleString("es-CO")} de cuota adelantada; el nuevo monto no alcanza.`,
    );
  }

  const montoTotal =
    parsed.cuotaInicial +
    montoCuotaAdelantada +
    Number(compra.monto_visita_monto);

  const { error: updateError } = await supabase
    .from("user_moto_compra")
    .update({
      cuota_inicial_monto: parsed.cuotaInicial,
      monto_cuota_periodo: parsed.montoCuotaPeriodo,
      monto_cuota_adelantada: montoCuotaAdelantada,
      monto_total_primer_pago: montoTotal,
      admin_data: {
        ...((compra.admin_data as Record<string, unknown> | null) ?? {}),
        cobra_cuota_adelantada: montoCuotaAdelantada > 0,
      },
    })
    .eq("id", parsed.compraId);

  if (updateError) throw new Error(updateError.message);

  // Flags de confirmación dependen de montos esperados; el trigger solo corre en pagos
  const { error: syncError } = await supabase.rpc("sync_compra_pago_flags", {
    p_compra_id: parsed.compraId,
  });
  if (syncError) throw new Error(syncError.message);

  const contractId = compra.digital_contract_id as string | null;
  if (contractId) {
    const { data: contract, error: contractError } = await supabase
      .from("digital_contracts")
      .select("admin_data")
      .eq("id", contractId)
      .maybeSingle();

    if (contractError) throw new Error(contractError.message);

    const adminData = {
      ...((contract?.admin_data as Record<string, unknown>) ?? {}),
      cuota_inicial: parsed.cuotaInicial,
      valor_cuota: parsed.montoCuotaPeriodo,
      monto_total_primer_pago: montoTotal,
    };

    const { error: contractUpdateError } = await supabase
      .from("digital_contracts")
      .update({ admin_data: adminData })
      .eq("id", contractId);

    if (contractUpdateError) throw new Error(contractUpdateError.message);
  }

  revalidateClient(parsed.userId);
  return { ok: true };
}

export async function updateMontoVisitaCompra(input: {
  userId: number;
  compraId: string;
  montoVisita: number;
}): Promise<{ ok: true }> {
  await requirePermiso("hoy.visita");

  const parsed = z
    .object({
      userId: z.number().int().positive(),
      compraId: z.string().uuid(),
      montoVisita: z.number().int().min(0),
    })
    .parse(input);

  const supabase = await assertAdmin();

  const { data: compra, error: compraError } = await supabase
    .from("user_moto_compra")
    .select(
      "id, estado, cuota_inicial_monto, monto_cuota_periodo, monto_visita_monto, admin_data",
    )
    .eq("id", parsed.compraId)
    .eq("user_id", parsed.userId)
    .maybeSingle();

  if (compraError) throw new Error(compraError.message);
  if (!compra) throw new Error("Compra no encontrada.");
  if (compra.estado !== "pendiente_pago" && compra.estado !== "lista_retiro") {
    throw new Error("No se puede cambiar el monto de visita en este estado.");
  }

  const { data: pagos, error: pagosError } = await supabase
    .from("pagos")
    .select("monto, contexto_pago, estado")
    .eq("user_moto_compra_id", parsed.compraId)
    .eq("contexto_pago", "visita")
    .eq("estado", "confirmado");

  if (pagosError) throw new Error(pagosError.message);

  const recibido = (pagos ?? []).reduce((s, p) => s + Number(p.monto), 0);
  if (parsed.montoVisita < recibido) {
    throw new Error(
      `Ya se recibieron ${recibido.toLocaleString("es-CO")} por visita; el monto no puede ser menor.`,
    );
  }

  const cobraAdelantada = cobraCuotaAdelantada(
    compra as {
      monto_cuota_adelantada?: number;
      admin_data?: { cobra_cuota_adelantada?: boolean };
    },
  );
  const montoAdelantada = cobraAdelantada
    ? ((compra as { monto_cuota_adelantada?: number }).monto_cuota_adelantada ??
      Number(compra.monto_cuota_periodo))
    : 0;
  const montoTotal =
    Number(compra.cuota_inicial_monto) +
    montoAdelantada +
    parsed.montoVisita;

  const { error: updateError } = await supabase
    .from("user_moto_compra")
    .update({
      monto_visita_monto: parsed.montoVisita,
      monto_total_primer_pago: montoTotal,
    })
    .eq("id", parsed.compraId);

  if (updateError) throw new Error(updateError.message);

  const { error: syncError } = await supabase.rpc("sync_compra_pago_flags", {
    p_compra_id: parsed.compraId,
  });
  if (syncError) throw new Error(syncError.message);

  revalidateClient(parsed.userId);
  return { ok: true };
}

/** $0 de adelantada: no se cobra en el primer pago; la cuota periódica sigue. */
export async function updateCobraCuotaAdelantadaCompra(input: {
  userId: number;
  compraId: string;
  cobra: boolean;
}): Promise<{ ok: true }> {
  await requirePermiso("clientes.frecuencia");

  const parsed = z
    .object({
      userId: z.number().int().positive(),
      compraId: z.string().uuid(),
      cobra: z.boolean(),
    })
    .parse(input);

  const supabase = await assertAdmin();

  const { data: compra, error: compraError } = await supabase
    .from("user_moto_compra")
    .select(
      "id, estado, cuota_inicial_monto, monto_cuota_periodo, monto_visita_monto, admin_data",
    )
    .eq("id", parsed.compraId)
    .eq("user_id", parsed.userId)
    .maybeSingle();

  if (compraError) throw new Error(compraError.message);
  if (!compra) throw new Error("Compra no encontrada.");
  if (compra.estado !== "pendiente_pago" && compra.estado !== "lista_retiro") {
    throw new Error("No se puede cambiar la cuota adelantada en este estado.");
  }

  const actual = cobraCuotaAdelantada(
    compra as { admin_data?: { cobra_cuota_adelantada?: boolean } },
  );
  if (actual === parsed.cobra) return { ok: true };

  if (!parsed.cobra) {
    const { data: pagos, error: pagosError } = await supabase
      .from("pagos")
      .select("id")
      .eq("user_moto_compra_id", parsed.compraId)
      .eq("contexto_pago", "cuota_adelantada")
      .eq("estado", "confirmado")
      .limit(1);
    if (pagosError) throw new Error(pagosError.message);
    if (pagos?.length) {
      throw new Error(
        "Ya hay abonos de cuota adelantada. Elimínalos antes de ponerla en $0.",
      );
    }
  }

  const montoAdelantada = parsed.cobra
    ? Number(compra.monto_cuota_periodo)
    : 0;
  const montoTotal =
    Number(compra.cuota_inicial_monto) +
    montoAdelantada +
    Number(compra.monto_visita_monto);

  const { error: updateError } = await supabase
    .from("user_moto_compra")
    .update({
      admin_data: {
        ...((compra.admin_data as Record<string, unknown> | null) ?? {}),
        cobra_cuota_adelantada: parsed.cobra,
      },
      monto_cuota_adelantada: montoAdelantada,
      monto_total_primer_pago: montoTotal,
    })
    .eq("id", parsed.compraId);

  if (updateError) throw new Error(updateError.message);

  const { error: syncError } = await supabase.rpc("sync_compra_pago_flags", {
    p_compra_id: parsed.compraId,
  });
  if (syncError) throw new Error(syncError.message);

  revalidateClient(parsed.userId);
  return { ok: true };
}

export async function updateFrecuenciaPagoCompra(input: {
  userId: number;
  compraId: string;
  frecuencia: FrecuenciaPago;
}): Promise<{ ok: true }> {
  await requirePermiso("clientes.frecuencia");

  const parsed = z
    .object({
      userId: z.number().int().positive(),
      compraId: z.string().uuid(),
      frecuencia: z.enum(["diario", "semanal", "quincenal", "mensual"]),
    })
    .parse(input);

  const supabase = await assertAdmin();

  const { data: compra, error: compraError } = await supabase
    .from("user_moto_compra")
    .select(
      "id, user_id, digital_contract_id, estado, frecuencia_pago, cuota_inicial_monto, monto_cuota_periodo, monto_cuota_adelantada, monto_visita_monto, pago_cuota_confirmado, admin_data",
    )
    .eq("id", parsed.compraId)
    .eq("user_id", parsed.userId)
    .maybeSingle();

  if (compraError) throw new Error(compraError.message);
  if (!compra) throw new Error("Compra no encontrada.");
  if (compra.estado !== "pendiente_pago") {
    throw new Error("Solo se puede cambiar la frecuencia antes de confirmar pagos.");
  }
  const cobraAdelantada = cobraCuotaAdelantada(
    compra as { admin_data?: { cobra_cuota_adelantada?: boolean } },
  );
  if (cobraAdelantada && compra.pago_cuota_confirmado) {
    throw new Error("La cuota adelantada ya está confirmada.");
  }
  if (compra.frecuencia_pago === parsed.frecuencia) {
    return { ok: true };
  }

  const { data: pagos, error: pagosError } = await supabase
    .from("pagos")
    .select("monto, contexto_pago, estado")
    .eq("user_moto_compra_id", parsed.compraId)
    .eq("contexto_pago", "cuota_adelantada")
    .eq("estado", "confirmado");

  if (pagosError) throw new Error(pagosError.message);

  const recibidoCuota = (pagos ?? []).reduce((s, p) => s + Number(p.monto), 0);
  const cuotaDiaria = cuotaDiariaFromPeriodo(
    Number(compra.monto_cuota_periodo),
    compra.frecuencia_pago as FrecuenciaPago,
  );
  const montoCuotaPeriodoNuevo = montoCuotaPeriodo(
    cuotaDiaria,
    parsed.frecuencia,
  );

  if (montoCuotaPeriodoNuevo < recibidoCuota) {
    throw new Error(
      `Ya se recibieron ${recibidoCuota.toLocaleString("es-CO")} por cuota adelantada; el nuevo monto (${montoCuotaPeriodoNuevo.toLocaleString("es-CO")}) no alcanza.`,
    );
  }

  const adelantadaActual =
    (compra as { monto_cuota_adelantada?: number }).monto_cuota_adelantada ??
    (cobraAdelantada ? Number(compra.monto_cuota_periodo) : 0);
  const eraPeriodoCompleto =
    adelantadaActual > 0 &&
    adelantadaActual === Number(compra.monto_cuota_periodo);
  const montoCuotaAdelantadaNuevo = eraPeriodoCompleto
    ? montoCuotaPeriodoNuevo
    : Math.min(adelantadaActual, montoCuotaPeriodoNuevo);

  if (montoCuotaAdelantadaNuevo < recibidoCuota) {
    throw new Error(
      `Ya se recibieron ${recibidoCuota.toLocaleString("es-CO")} por cuota adelantada; el nuevo monto no alcanza.`,
    );
  }

  const montoTotal =
    Number(compra.cuota_inicial_monto) +
    montoCuotaAdelantadaNuevo +
    Number(compra.monto_visita_monto);

  const { error: updateError } = await supabase
    .from("user_moto_compra")
    .update({
      frecuencia_pago: parsed.frecuencia,
      monto_cuota_periodo: montoCuotaPeriodoNuevo,
      monto_cuota_adelantada: montoCuotaAdelantadaNuevo,
      monto_total_primer_pago: montoTotal,
      admin_data: {
        ...((compra.admin_data as Record<string, unknown> | null) ?? {}),
        cobra_cuota_adelantada: montoCuotaAdelantadaNuevo > 0,
      },
    })
    .eq("id", parsed.compraId);

  if (updateError) throw new Error(updateError.message);

  const contractId = compra.digital_contract_id as string | null;
  if (contractId) {
    const { data: contract, error: contractError } = await supabase
      .from("digital_contracts")
      .select("admin_data")
      .eq("id", contractId)
      .maybeSingle();

    if (contractError) throw new Error(contractError.message);

    const adminData = {
      ...((contract?.admin_data as Record<string, unknown>) ?? {}),
      frecuencia_pago: parsed.frecuencia,
      valor_cuota: montoCuotaPeriodoNuevo,
      monto_total_primer_pago: montoTotal,
    };

    const { error: contractUpdateError } = await supabase
      .from("digital_contracts")
      .update({ admin_data: adminData })
      .eq("id", contractId);

    if (contractUpdateError) throw new Error(contractUpdateError.message);
  }

  revalidateClient(parsed.userId);
  return { ok: true };
}

export async function updateAcuerdoPrimerPago(input: {
  userId: number;
  compraId: string;
  cuotaInicial: number;
  montoCuotaAdelantada: number;
  montoVisita: number;
}): Promise<{ ok: true }> {
  await requirePermiso("clientes.primer_pago");

  const parsed = z
    .object({
      userId: z.number().int().positive(),
      compraId: z.string().uuid(),
      cuotaInicial: z.number().int().min(0),
      montoCuotaAdelantada: z.number().int().min(0),
      montoVisita: z.number().int().min(0),
    })
    .parse(input);

  const supabase = await assertAdmin();

  const { data: compra, error: compraError } = await supabase
    .from("user_moto_compra")
    .select(
      "id, digital_contract_id, estado, cuota_inicial_monto, monto_cuota_periodo, monto_cuota_adelantada, monto_visita_monto, admin_data",
    )
    .eq("id", parsed.compraId)
    .eq("user_id", parsed.userId)
    .maybeSingle();

  if (compraError) throw new Error(compraError.message);
  if (!compra) throw new Error("Compra no encontrada.");
  if (compra.estado !== "pendiente_pago" && compra.estado !== "lista_retiro") {
    throw new Error("No se pueden cambiar los montos en este estado.");
  }

  const { data: pagos, error: pagosError } = await supabase
    .from("pagos")
    .select("monto, contexto_pago, estado")
    .eq("user_moto_compra_id", parsed.compraId)
    .in("contexto_pago", ["inicial", "cuota_adelantada", "visita"])
    .eq("estado", "confirmado");

  if (pagosError) throw new Error(pagosError.message);

  let recibidoInicial = 0;
  let recibidoCuota = 0;
  let recibidoVisita = 0;
  for (const p of pagos ?? []) {
    if (p.contexto_pago === "inicial") recibidoInicial += Number(p.monto);
    if (p.contexto_pago === "cuota_adelantada") recibidoCuota += Number(p.monto);
    if (p.contexto_pago === "visita") recibidoVisita += Number(p.monto);
  }

  if (parsed.cuotaInicial < recibidoInicial) {
    throw new Error(
      `Ya se recibieron ${recibidoInicial.toLocaleString("es-CO")} de cuota inicial; el monto no puede ser menor.`,
    );
  }
  if (parsed.montoCuotaAdelantada < recibidoCuota) {
    throw new Error(
      `Ya se recibieron ${recibidoCuota.toLocaleString("es-CO")} de cuota adelantada; el monto no puede ser menor.`,
    );
  }
  if (parsed.montoVisita < recibidoVisita) {
    throw new Error(
      `Ya se recibieron ${recibidoVisita.toLocaleString("es-CO")} por visita; el monto no puede ser menor.`,
    );
  }

  const cobraAdelantada = parsed.montoCuotaAdelantada > 0;
  const montoTotal =
    parsed.cuotaInicial + parsed.montoCuotaAdelantada + parsed.montoVisita;

  const { error: updateError } = await supabase
    .from("user_moto_compra")
    .update({
      cuota_inicial_monto: parsed.cuotaInicial,
      monto_cuota_adelantada: parsed.montoCuotaAdelantada,
      monto_visita_monto: parsed.montoVisita,
      monto_total_primer_pago: montoTotal,
      admin_data: {
        ...((compra.admin_data as Record<string, unknown> | null) ?? {}),
        cobra_cuota_adelantada: cobraAdelantada,
      },
    })
    .eq("id", parsed.compraId);

  if (updateError) throw new Error(updateError.message);

  const { error: syncError } = await supabase.rpc("sync_compra_pago_flags", {
    p_compra_id: parsed.compraId,
  });
  if (syncError) throw new Error(syncError.message);

  const contractId = compra.digital_contract_id as string | null;
  if (contractId) {
    const { data: contract, error: contractError } = await supabase
      .from("digital_contracts")
      .select("admin_data")
      .eq("id", contractId)
      .maybeSingle();

    if (contractError) throw new Error(contractError.message);

    const adminData = {
      ...((contract?.admin_data as Record<string, unknown>) ?? {}),
      cuota_inicial: parsed.cuotaInicial,
      valor_cuota: Number(compra.monto_cuota_periodo),
      monto_total_primer_pago: montoTotal,
      cobra_cuota_adelantada: cobraAdelantada,
    };

    const { error: contractUpdateError } = await supabase
      .from("digital_contracts")
      .update({ admin_data: adminData })
      .eq("id", contractId);

    if (contractUpdateError) throw new Error(contractUpdateError.message);
  }

  revalidateClient(parsed.userId);
  return { ok: true };
}

export async function cerrarPrimerPago(input: {
  userId: number;
  compraId: string;
}): Promise<{ ok: true; estado: string }> {
  await requirePermiso("clientes.primer_pago");

  const parsed = z
    .object({
      userId: z.number().int().positive(),
      compraId: z.string().uuid(),
    })
    .parse(input);

  const supabase = await assertAdmin();

  const { data: compra, error: compraError } = await supabase
    .from("user_moto_compra")
    .select(
      "id, estado, cuota_inicial_monto, monto_cuota_periodo, monto_cuota_adelantada, monto_visita_monto, admin_data",
    )
    .eq("id", parsed.compraId)
    .eq("user_id", parsed.userId)
    .maybeSingle();

  if (compraError) throw new Error(compraError.message);
  if (!compra) throw new Error("Compra no encontrada.");
  if (compra.estado !== "pendiente_pago" && compra.estado !== "lista_retiro") {
    throw new Error("El pago ya no est� pendiente.");
  }

  const { data: pagos, error: pagosError } = await supabase
    .from("pagos")
    .select(
      "id, monto, contexto_pago, estado, medio_pago_admin, user_moto_compra_id, user_id, referencia, comprobante_url, origen, reportado_at, confirmado_at, confirmado_por, fecha_comprobante, tarifa_objetivo_id, notas_admin, created_at, updated_at, dias_cubiertos, medio_pago_usuario, cobro_grupo_id, recargo_datafono",
    )
    .eq("user_moto_compra_id", parsed.compraId)
    .eq("estado", "confirmado");

  if (pagosError) throw new Error(pagosError.message);

  const compraRow = compra as UserMotoCompraRow;
  const pagoRows = (pagos ?? []) as PagoRow[];

  if (!primerPagoCubierto(compraRow, pagoRows)) {
    const faltantes: string[] = [];
    const fi = faltanteConcepto(compraRow, pagoRows, "inicial");
    const fa = faltanteConcepto(compraRow, pagoRows, "cuota_adelantada");
    const fv = faltanteConcepto(compraRow, pagoRows, "visita");
    if (fi > 0) faltantes.push(`inicial (${fi.toLocaleString("es-CO")})`);
    if (fa > 0) faltantes.push(`adelantada (${fa.toLocaleString("es-CO")})`);
    if (fv > 0) faltantes.push(`visita (${fv.toLocaleString("es-CO")})`);
    throw new Error(
      `A�n falta cubrir: ${faltantes.join(", ") || "conceptos pendientes"}.`,
    );
  }

  const previousEstado = compra.estado;

  const { error: syncError } = await supabase.rpc("sync_compra_pago_flags", {
    p_compra_id: parsed.compraId,
  });
  if (syncError) throw new Error(syncError.message);

  const { data: after, error: afterError } = await supabase
    .from("user_moto_compra")
    .select(
      "estado, pago_inicial_confirmado, pago_cuota_confirmado, pago_visita_confirmado",
    )
    .eq("id", parsed.compraId)
    .maybeSingle();

  if (afterError) throw new Error(afterError.message);
  if (!after) throw new Error("Compra no encontrada tras sincronizar.");

  if (after.estado === "pendiente_pago") {
    // Edge: sync flags but estado trigger only fires on flag change —
    // force lista_retiro when los tres conceptos están cubiertos.
    if (
      after.pago_inicial_confirmado &&
      after.pago_cuota_confirmado &&
      after.pago_visita_confirmado
    ) {
      const { error: estadoError } = await supabase
        .from("user_moto_compra")
        .update({ estado: "lista_retiro" })
        .eq("id", parsed.compraId)
        .eq("estado", "pendiente_pago");
      if (estadoError) throw new Error(estadoError.message);
    } else {
      throw new Error(
        "No se pudo confirmar el pago completo. Revisa los montos acordados.",
      );
    }
  }

  await emitPagoCompletoOnTransition(
    parsed.userId,
    parsed.compraId,
    previousEstado,
  );

  revalidateClient(parsed.userId);

  const { data: final } = await supabase
    .from("user_moto_compra")
    .select("estado")
    .eq("id", parsed.compraId)
    .maybeSingle();

  const estadoFinal = (final?.estado as string) ?? "lista_retiro";
  if (estadoFinal === "lista_retiro" || estadoFinal === "entregada") {
    const { ensureQuincenalCierre5Dias } = await import(
      "@/lib/payments/ensure-quincenal-cierre-5dias"
    );
    await ensureQuincenalCierre5Dias(supabase, parsed.compraId);
  }

  return { ok: true, estado: estadoFinal };
}

export async function registrarCobroPrimerPago(
  formData: FormData,
): Promise<{
  ok: true;
  cobroGrupoId: string;
  pagoId: string;
  referencia: string;
  confirmadoAt: string;
  items: { contexto: PrimerPagoConcepto; monto: number; pagoId: string }[];
  total: number;
}> {
  await requirePermiso("clientes.primer_pago");

  const session = await requireAdminSession();
  const supabase = createAdminClient();
  const confirmadoPor = session.username?.trim() || "admin";

  const parsed = z
    .object({
      userId: z.number(),
      compraId: z.string().uuid(),
      referencia: z.string().optional(),
      monto: z.number().int().positive("El monto debe ser mayor a 0"),
      concepto: z.enum(["inicial", "cuota_adelantada", "visita"]).optional(),
      fechaComprobante: z.string().optional(),
      medioPagoAdmin: z.enum(MEDIO_PAGO_ADMIN_VALUES),
      bancoOrigen: z.enum([
        "nequi",
        "davivienda",
        "bancolombia",
        "banco_bogota",
        "pse",
        "otro",
      ]),
      entradaManual: z.boolean(),
      notas: z.string().optional(),
    })
    .parse({
      userId: Number(formData.get("userId")),
      compraId: String(formData.get("compraId")),
      referencia: formData.get("referencia")
        ? String(formData.get("referencia")).trim()
        : undefined,
      monto: Number(formData.get("monto")),
      concepto: formData.get("concepto")
        ? String(formData.get("concepto"))
        : undefined,
      fechaComprobante: formData.get("fechaComprobante")
        ? String(formData.get("fechaComprobante"))
        : undefined,
      medioPagoAdmin: String(formData.get("medioPagoAdmin")) as MedioPagoAdmin,
      bancoOrigen: String(formData.get("bancoOrigen") || "nequi") as BancoOrigen,
      entradaManual: formData.get("entradaManual") === "true",
      notas: formData.get("notas") ? String(formData.get("notas")) : undefined,
    });

  const presencial = isPresencialMedio(parsed.medioPagoAdmin);
  const file = optionalImageFile(formData.get("file"));

  if (!file && !presencial) {
    throw new Error("Sube el comprobante de pago.");
  }

  await assertCajaAbiertaHoyParaPresencial(supabase, parsed.medioPagoAdmin);

  const { data: compra, error: compraError } = await supabase
    .from("user_moto_compra")
    .select(
      "id, estado, cuota_inicial_monto, monto_cuota_periodo, monto_cuota_adelantada, monto_visita_monto, admin_data",
    )
    .eq("id", parsed.compraId)
    .eq("user_id", parsed.userId)
    .maybeSingle();

  if (compraError) throw new Error(compraError.message);
  if (!compra) throw new Error("Compra no encontrada.");
  if (compra.estado !== "pendiente_pago" && compra.estado !== "lista_retiro") {
    throw new Error("No se pueden registrar cobros en este estado.");
  }

  const { data: pagos, error: pagosError } = await supabase
    .from("pagos")
    .select(
      "id, monto, contexto_pago, estado, medio_pago_admin, user_moto_compra_id, user_id, referencia, comprobante_url, origen, reportado_at, confirmado_at, confirmado_por, fecha_comprobante, tarifa_objetivo_id, notas_admin, created_at, updated_at, dias_cubiertos, medio_pago_usuario, cobro_grupo_id, recargo_datafono",
    )
    .eq("user_moto_compra_id", parsed.compraId)
    .eq("estado", "confirmado");

  if (pagosError) throw new Error(pagosError.message);

  const compraRow = compra as UserMotoCompraRow;
  const pagoRows = (pagos ?? []) as PagoRow[];
  const faltante = faltanteTotal(compraRow, pagoRows);
  const faltanteDestino = parsed.concepto
    ? faltanteConcepto(compraRow, pagoRows, parsed.concepto)
    : faltante;

  if (faltante <= 0) {
    throw new Error("El primer pago ya está cubierto.");
  }
  if (parsed.concepto && faltanteDestino <= 0) {
    throw new Error("Ese concepto ya está cubierto.");
  }
  if (parsed.monto > faltanteDestino) {
    throw new Error(
      `El monto supera lo que falta (${faltanteDestino.toLocaleString("es-CO")}).`,
    );
  }

  const allocation = allocateCobroPrimerPago(
    compraRow,
    pagoRows,
    parsed.monto,
    parsed.concepto ? { only: parsed.concepto } : undefined,
  );
  if (allocation.length === 0) {
    throw new Error("No hay conceptos pendientes para aplicar este cobro.");
  }

  let referencia = parsed.referencia?.trim() ?? "";
  if (presencial) {
    referencia = resolveReferenciaPresencial(parsed.medioPagoAdmin, referencia);
  }
  if (!referencia) {
    throw new Error("Ingresa la referencia.");
  }

  await assertReferenciaUnicaPorCliente(supabase, parsed.userId, referencia);

  let comprobanteUrl: string | null = null;
  if (file) {
    const path = `${parsed.userId}/${parsed.compraId}/${Date.now()}.${extensionFor(file.type)}`;
    const bytes = Buffer.from(await file.arrayBuffer());

    const { error: uploadError } = await supabase.storage
      .from(STORAGE_BUCKETS.pagosComprobantes)
      .upload(path, bytes, {
        contentType: file.type,
        upsert: true,
      });

    if (uploadError) {
      throw new Error(`No se pudo subir el comprobante: ${uploadError.message}`);
    }

    comprobanteUrl = getStoragePublicUrl(
      STORAGE_BUCKETS.pagosComprobantes,
      path,
    );
    if (!comprobanteUrl) {
      throw new Error("No se pudo obtener la URL del comprobante.");
    }
  }

  let fechaComprobante = parsed.fechaComprobante?.trim() ?? "";
  if (!fechaComprobante) {
    if (presencial) {
      fechaComprobante = new Date().toISOString();
    } else {
      throw new Error("Ingresa la fecha del comprobante.");
    }
  }

  const notasAdmin =
    [
      parsed.notas?.trim(),
      parsed.entradaManual ? "Entrada manual" : null,
      parsed.bancoOrigen !== "nequi" && parsed.bancoOrigen !== "davivienda"
        ? BANCO_ORIGEN_LABELS[parsed.bancoOrigen]
        : null,
      "Cobro primer pago",
    ]
      .filter(Boolean)
      .join(" � ") || null;

  const cobroGrupoId = crypto.randomUUID();
  const confirmadoAt = new Date().toISOString();
  const baseRef = normalizeReferencia(referencia);
  const previousEstado = compra.estado;

  const items: {
    contexto: PrimerPagoConcepto;
    monto: number;
    pagoId: string;
  }[] = [];

  for (let i = 0; i < allocation.length; i++) {
    const part = allocation[i]!;
    const ref =
      i === 0 ? baseRef : normalizeReferencia(`${baseRef}/${i + 1}`);

    const { data: inserted, error: insertError } = await supabase
      .from("pagos")
      .insert({
        user_moto_compra_id: parsed.compraId,
        user_id: parsed.userId,
        monto: part.monto,
        medio_pago_usuario: medioPagoUsuarioFromAdmin(parsed.medioPagoAdmin),
        medio_pago_admin: parsed.medioPagoAdmin,
        referencia: ref,
        comprobante_url: comprobanteUrl,
        origen: "admin",
        estado: "confirmado",
        confirmado_at: confirmadoAt,
        confirmado_por: confirmadoPor,
        fecha_comprobante: fechaComprobante,
        contexto_pago: part.contexto,
        notas_admin: notasAdmin,
        cobro_grupo_id: cobroGrupoId,
        recargo_datafono: recargoDatafonoParaMedio(
          parsed.medioPagoAdmin,
          part.monto,
        ),
      })
      .select("id")
      .single();

    if (insertError) {
      if (insertError.code === "23505") {
        throw new Error(
          "Esta referencia ya fue usada en otro pago de este cliente.",
        );
      }
      throw new Error(insertError.message);
    }

    await registrarCajaCobroActor({
      origen: "pago",
      ref: String(inserted.id),
      userId: session.userId ?? null,
      usuario: confirmadoPor,
    });

    items.push({
      contexto: part.contexto,
      monto: part.monto,
      pagoId: inserted.id as string,
    });
  }

  await emitPagoCompletoOnTransition(
    parsed.userId,
    parsed.compraId,
    previousEstado,
  );
  revalidateClient(parsed.userId);

  return {
    ok: true,
    cobroGrupoId,
    pagoId: items[0]!.pagoId,
    referencia: baseRef,
    confirmadoAt,
    items,
    total: parsed.monto,
  };
}
