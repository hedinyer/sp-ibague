"use server";
import {
  getUbicacionesInventarioSesion,
  requirePermiso,
} from "@/lib/auth/acceso";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { getSession, requireAdminSession } from "@/lib/auth/session";
import { approveCreditOp, rejectCreditOp } from "@/lib/admin/credit-ops";
import { assignMotoByAdminOp } from "@/lib/admin/moto-contract-ops";
import {
  emitPagoCompletoOnTransition,
  emitPipelineEvent,
} from "@/lib/agent/pipeline-events";
import { MONTO_VISITA_DEFAULT } from "@/lib/payments/visita-monto";
import { type CompraContratoInput } from "@/lib/contracts/contrato-renting-clausulas";
import {
  hojaVidaFormSchema,
  hojaVidaFormToJson,
  patchContratoDataFromHoja,
} from "@/lib/contracts/hoja-vida-schema";
import { regenerateSignedContractPdfs } from "@/lib/contracts/regenerate-signed-pdfs";
import type { ClienteSello, FrecuenciaPago } from "@/lib/pipeline/types";
import {
  appendTitularidadHistorial,
  assertCanTransferTitularidad,
} from "@/lib/admin/titularidad";
import { assertVisitadorAllowedForReferral } from "@/lib/referrals";
import { createAdminClient } from "@/lib/supabase/admin";
import { DIAS_RECOGER_BANDEJA } from "@/lib/pipeline/mora-utils";
import { resolveInventarioEditorCodigo } from "@/lib/inventario/editor-codigos";
import { isSkuCincoCifras, nextSkuCincoCifras } from "@/lib/inventario/sku";
import { STORAGE_BUCKETS } from "@/lib/supabase/storage-buckets";
import { storagePathFromPublicUrl } from "@/lib/utils/storage-urls";
import {
  generateTarifasProductoCredito,
  recalcularTarifasProductoCredito,
} from "@/lib/payments/tarifas-producto-credito";

function revalidateClient(userId: number) {
  revalidatePath("/inbox");
  revalidatePath(`/clientes/${userId}`);
  revalidatePath("/visitadores");
}

/** Las tarifas exigen monto_esperado > 0. Si la compra quedó en $0, usa el contrato. */
async function ensureCuotaPeriodoParaTarifas(
  supabase: SupabaseClient,
  compraId: string,
  userId: number,
  montoCuota: number,
  adminData: Record<string, unknown>,
): Promise<void> {
  if (montoCuota > 0) return;

  const { data: contract } = await supabase
    .from("digital_contracts")
    .select("contrato_data")
    .eq("user_id", userId)
    .eq("status", "firmado")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const fromContract = Number(
    (contract?.contrato_data as { valor_cuota?: unknown } | null)?.valor_cuota ??
      0,
  );
  if (!Number.isFinite(fromContract) || fromContract <= 0) {
    throw new Error(
      "La cuota periódica es $0 y no se pueden generar las tarifas. Pon el valor del contrato en la ficha de la moto y vuelve a marcar entregada.",
    );
  }

  const { data: adelantada } = await supabase
    .from("pagos")
    .select("id")
    .eq("user_moto_compra_id", compraId)
    .eq("contexto_pago", "cuota_adelantada")
    .eq("estado", "confirmado")
    .limit(1)
    .maybeSingle();

  const { error } = await supabase
    .from("user_moto_compra")
    .update({
      monto_cuota_periodo: fromContract,
      admin_data: {
        ...adminData,
        // sin abono de adelantada: no marcar la semana 1 como pagada
        cobra_cuota_adelantada: Boolean(adelantada),
      },
    })
    .eq("id", compraId);

  if (error) throw new Error(error.message);
}

async function assertAdmin() {
  await requireAdminSession();
  return createAdminClient();
}

function mapDbError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("foreign key") || lower.includes("violates foreign key")) {
    if (lower.includes("solicitud_repuesto_items") || lower.includes("producto_id")) {
      return "Este producto tiene solicitudes de taller asociadas. Desactívalo en lugar de eliminarlo.";
    }
    if (lower.includes("inventario_productos") || lower.includes("categoria_id")) {
      return "Esta categoría tiene productos. Elimínalos o reasígnalos primero.";
    }
    if (lower.includes("user_moto_compra") || lower.includes("bike_id")) {
      return "Esta moto tiene compras asociadas. Desactívala en lugar de eliminarla.";
    }
    return "No se puede eliminar: hay registros relacionados.";
  }
  if (lower.includes("permission denied")) {
    return "Sin permisos para actualizar en la base de datos.";
  }
  if (lower.includes("tarifas_pagadas_monto_esperado")) {
    return "La cuota periódica es $0 y no se pueden generar las tarifas. Corrígelo en la ficha de la moto.";
  }
  return message;
}

async function adminDelete(
  supabase: SupabaseClient,
  table: string,
  id: number | string,
  path: string,
) {
  const { data, error } = await supabase
    .from(table)
    .delete()
    .eq("id", id)
    .select("id");
  if (error) throw new Error(mapDbError(error.message));
  if (!data?.length) {
    throw new Error("No se eliminó nada (sin permisos o referencias activas).");
  }
  revalidatePath(path);
  return { ok: true as const };
}

type CreditActionResult =
  | { ok: true; contractId?: string }
  | { ok: false; error: string };

export async function approveCredit(
  documentId: number,
  userId: number,
): Promise<CreditActionResult> {
  await requirePermiso("hoy.credito");

  try {
    await requireAdminSession();
    const result = await approveCreditOp(documentId, userId);
    if (result.ok) revalidateClient(Number(userId));
    return result;
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "No se pudo aprobar el crédito.",
    };
  }
}

const rejectSchema = z.object({
  documentId: z.number(),
  userId: z.number(),
  motivo: z.string().min(3, "Escribe un motivo de al menos 3 caracteres"),
  betado: z.boolean(),
});

export async function rejectCredit(
  input: z.infer<typeof rejectSchema>,
): Promise<CreditActionResult> {
  await requirePermiso("hoy.credito");

  try {
    await requireAdminSession();
    const result = await rejectCreditOp(input);
    if (result.ok) revalidateClient(input.userId);
    return result;
  } catch (e) {
    if (e instanceof z.ZodError) {
      return { ok: false, error: e.issues[0]?.message ?? "Datos inválidos." };
    }
    return {
      ok: false,
      error: e instanceof Error ? e.message : "No se pudo rechazar.",
    };
  }
}

const assignMotoSchema = z.object({
  userId: z.number().int().positive(),
  documentId: z.number().int().positive(),
  bikeId: z.number().int().positive(),
  frecuencia: z.enum(["diario", "semanal", "quincenal", "mensual"]),
  placa: z.string().trim().optional(),
  chasis: z.string().trim().min(1),
  serialMotor: z.string().trim().optional(),
  referencia: z.string().trim().optional(),
  cuotaInicial: z.number().int().min(0),
  cuotaDiaria: z.number().int().positive().optional(),
  montoVisita: z.number().int().min(0).optional(),
  cobraCuotaAdelantada: z.boolean().optional(),
  cuotaAdelantada: z.number().int().min(0).optional(),
  condicion: z.enum(["nueva", "segunda_mano"]).optional(),
});

export async function assignMotoByAdmin(
  input: z.infer<typeof assignMotoSchema>,
) {
  await requirePermiso("hoy.asignar_moto");

  await requireAdminSession();
  const result = await assignMotoByAdminOp(input);
  revalidateClient(input.userId);
  return result;
}

const assignVisitSchema = z.object({
  visitaId: z.string().uuid(),
  userId: z.number(),
  visitadorId: z.number(),
  fechaProgramada: z.string().min(1),
});

const updateContractHojaVidaSchema = z.object({
  contractId: z.string().uuid(),
  userId: z.number().int().positive(),
  hojaVida: hojaVidaFormSchema,
});

/** Admin corrige hoja de vida, sincroniza contrato_data y regenera PDFs si ya está firmado. */
export async function updateContractHojaVida(
  input: z.infer<typeof updateContractHojaVidaSchema>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requirePermiso("clientes.hoja_vida");

  try {
    const parsed = updateContractHojaVidaSchema.parse(input);
    const supabase = await assertAdmin();

    const { data: existing, error: fetchError } = await supabase
      .from("digital_contracts")
      .select(
        "contrato_data, signature_path, hoja_vida_pdf_path, contrato_pdf_path, status",
      )
      .eq("id", parsed.contractId)
      .eq("user_id", parsed.userId)
      .maybeSingle();

    if (fetchError) return { ok: false, error: mapDbError(fetchError.message) };
    if (!existing) return { ok: false, error: "Contrato no encontrado." };

    const contratoData = patchContratoDataFromHoja(
      (existing.contrato_data as Record<string, unknown> | null) ?? null,
      parsed.hojaVida,
    );

    const updatePayload: Record<string, unknown> = {
      hoja_vida_data: hojaVidaFormToJson(parsed.hojaVida),
      contrato_data: contratoData,
      updated_at: new Date().toISOString(),
    };

    const signaturePath =
      typeof existing.signature_path === "string" ? existing.signature_path : null;
    if (existing.status === "firmado" && signaturePath) {
      const { data: compra } = await supabase
        .from("user_moto_compra")
        .select(
          "modelo, color, placa, chasis, serial_motor, referencia, frecuencia_pago, cuota_inicial_monto, monto_cuota_periodo, monto_visita_monto, monto_cuota_adelantada, admin_data",
        )
        .eq("user_id", parsed.userId)
        .maybeSingle();

      const compraInput: CompraContratoInput | null = compra?.placa
        ? {
            modelo: compra.modelo as string,
            color: compra.color as string,
            placa: compra.placa as string,
            chasis: (compra.chasis as string) ?? "",
            referencia: (compra.referencia as string | null) ?? null,
            frecuencia_pago: compra.frecuencia_pago as FrecuenciaPago,
            cuota_inicial_monto: compra.cuota_inicial_monto as number,
            monto_cuota_periodo: compra.monto_cuota_periodo as number,
            monto_visita_monto: Number(compra.monto_visita_monto ?? 0),
            monto_cuota_adelantada: Number(
              compra.monto_cuota_adelantada ?? 0,
            ),
            serial_motor: (compra.serial_motor as string | null) ?? null,
          }
        : null;

      const paths = await regenerateSignedContractPdfs(supabase, {
        contractId: parsed.contractId,
        userId: parsed.userId,
        hojaVida: parsed.hojaVida,
        contratoData,
        signaturePath,
        hojaVidaPdfPath:
          (existing.hoja_vida_pdf_path as string | null) ?? null,
        contratoPdfPath:
          (existing.contrato_pdf_path as string | null) ?? null,
        compra: compraInput,
      });

      updatePayload.hoja_vida_pdf_path = paths.hojaVidaPdfPath;
      updatePayload.contrato_pdf_path = paths.contratoPdfPath;
    }

    const { error } = await supabase
      .from("digital_contracts")
      .update(updatePayload)
      .eq("id", parsed.contractId)
      .eq("user_id", parsed.userId);

    if (error) return { ok: false, error: mapDbError(error.message) };
    revalidateClient(parsed.userId);
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? e.message : "No se pudo guardar la hoja de vida.",
    };
  }
}

export async function assignVisit(input: z.infer<typeof assignVisitSchema>) {
  await requirePermiso("hoy.visita");

  const parsed = assignVisitSchema.parse(input);
  const supabase = await assertAdmin();

  const [{ data: visitador, error: visitadorError }, { data: doc }] =
    await Promise.all([
      supabase
        .from("visitadores")
        .select("nombre")
        .eq("id", parsed.visitadorId)
        .maybeSingle(),
      supabase
        .from("users_documents")
        .select("referral_source")
        .eq("user_id", parsed.userId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

  if (visitadorError) throw new Error(visitadorError.message);
  if (!visitador?.nombre) throw new Error("Visitador no encontrado.");

  assertVisitadorAllowedForReferral(
    visitador.nombre as string,
    (doc?.referral_source as string | null | undefined) ?? null,
  );

  const { error } = await supabase
    .from("visitas")
    .update({
      visitador_id: parsed.visitadorId,
      fecha_programada: parsed.fechaProgramada,
      estado: "asignada",
    })
    .eq("id", parsed.visitaId);

  if (error) throw new Error(error.message);

  await emitPipelineEvent({
    userId: parsed.userId,
    kind: "visita_asignada",
    payload: {
      fechaProgramada: parsed.fechaProgramada,
      visitadorNombre: visitador.nombre as string,
    },
  });

  revalidateClient(parsed.userId);
  return { ok: true };
}

export async function completeVisit(visitaId: string, userId: number) {
  await requirePermiso("hoy.visita");

  const supabase = await assertAdmin();
  const { error } = await supabase
    .from("visitas")
    .update({ estado: "completada" })
    .eq("id", visitaId);

  if (error) throw new Error(error.message);

  await emitPipelineEvent({ userId, kind: "visita_completada" });

  revalidateClient(userId);
  return { ok: true };
}

export async function cancelVisit(visitaId: string, userId: number) {
  await requirePermiso("hoy.visita");

  const supabase = await assertAdmin();
  const { error } = await supabase
    .from("visitas")
    .update({ estado: "cancelada" })
    .eq("id", visitaId);

  if (error) throw new Error(error.message);

  await emitPipelineEvent({ userId, kind: "visita_cancelada" });

  revalidateClient(userId);
  return { ok: true };
}

const paymentSchema = z.object({
  compraId: z.string().uuid(),
  userId: z.number(),
  field: z.enum(["inicial", "cuota"]),
  value: z.boolean(),
});

export async function confirmPayment(input: z.infer<typeof paymentSchema>) {
  await requirePermiso("hoy.pago");

  const parsed = paymentSchema.parse(input);
  const supabase = await assertAdmin();

  const { data: compraBefore } = await supabase
    .from("user_moto_compra")
    .select("estado")
    .eq("id", parsed.compraId)
    .maybeSingle();

  const update =
    parsed.field === "inicial"
      ? { pago_inicial_confirmado: parsed.value }
      : { pago_cuota_confirmado: parsed.value };

  const { error } = await supabase
    .from("user_moto_compra")
    .update(update)
    .eq("id", parsed.compraId);

  if (error) throw new Error(error.message);

  await emitPagoCompletoOnTransition(
    parsed.userId,
    parsed.compraId,
    compraBefore?.estado as string | null,
  );

  revalidateClient(parsed.userId);
  return { ok: true };
}

const deliverySchema = z.object({
  compraId: z.string().uuid(),
  userId: z.number(),
  placa: z.string().min(1),
  chasis: z.string().min(1),
  serialMotor: z.string().optional(),
  referencia: z.string().optional(),
  fechaEntrega: z.string().min(1).optional(),
});

export async function updateDelivery(input: z.infer<typeof deliverySchema>) {
  await requirePermiso("hoy.entrega");

  const parsed = deliverySchema.parse(input);
  const supabase = await assertAdmin();

  const update: {
    placa: string;
    chasis: string;
    serial_motor?: string | null;
    referencia?: string | null;
    fecha_entrega?: string;
  } = {
    placa: parsed.placa.trim().toUpperCase(),
    chasis: parsed.chasis.trim(),
  };
  if (parsed.serialMotor !== undefined) {
    update.serial_motor = parsed.serialMotor.trim() || null;
  }
  if (parsed.referencia !== undefined) {
    update.referencia = parsed.referencia.trim() || null;
  }
  if (parsed.fechaEntrega) {
    update.fecha_entrega = parsed.fechaEntrega;
  }
  const { error } = await supabase
    .from("user_moto_compra")
    .update(update)
    .eq("id", parsed.compraId);

  if (error) throw new Error(error.message);
  revalidateClient(parsed.userId);
  return { ok: true };
}

export async function markDelivered(compraId: string, userId: number) {
  await requirePermiso("hoy.entrega");

  const supabase = await assertAdmin();

  const { data: compra } = await supabase
    .from("user_moto_compra")
    .select(
      "modelo, color, placa, chasis, estado, garaje_moto_id, monto_cuota_periodo, admin_data, fecha_entrega",
    )
    .eq("id", compraId)
    .maybeSingle();

  if (!compra) throw new Error("Compra no encontrada.");
  const { assertPuedeMarcarEntregada } = await import("@/lib/pipeline/mora-utils");
  assertPuedeMarcarEntregada(String(compra.estado));
  if (compra.estado === "entregada") {
    return { ok: true };
  }

  await ensureCuotaPeriodoParaTarifas(
    supabase,
    compraId,
    userId,
    Number(compra.monto_cuota_periodo ?? 0),
    (compra.admin_data as Record<string, unknown> | null) ?? {},
  );

  const entregaUpdate: { estado: "entregada"; fecha_entrega?: string } = {
    estado: "entregada",
  };
  // ponytail: muchos legados quedaron entregada sin fecha_entrega
  if (!compra.fecha_entrega) {
    entregaUpdate.fecha_entrega = new Date().toISOString().slice(0, 10);
  }

  const { error } = await supabase
    .from("user_moto_compra")
    .update(entregaUpdate)
    .eq("id", compraId)
    .neq("estado", "saldada")
    .neq("estado", "cancelada");

  if (error) throw new Error(mapDbError(error.message));

  const { ensureQuincenalCierre5Dias } = await import(
    "@/lib/payments/ensure-quincenal-cierre-5dias"
  );
  await ensureQuincenalCierre5Dias(supabase, compraId);

  // Crédito entregado: la unidad sale del patio pero sigue en cartera → en_calle.
  // Contado usa estado "vendida" (ver venta-moto / recogidas venta_contado).
  const { estadoGarajeTrasVenta } = await import("@/lib/garaje/estado-por-venta");
  const estadoGaraje = estadoGarajeTrasVenta("credito");
  const garajePatch = {
    estado: estadoGaraje,
    user_moto_compra_id: compraId,
    actualidad: null as string | null,
  };
  if (compra.garaje_moto_id) {
    await supabase
      .from("garaje_motos")
      .update(garajePatch)
      .eq("id", compra.garaje_moto_id);
    revalidatePath("/garaje");
  } else if (compra.placa) {
    const { data: unidades } = await supabase
      .from("garaje_motos")
      .update(garajePatch)
      .eq("placa", compra.placa)
      .neq("estado", estadoGaraje)
      .select("id")
      .limit(1);
    const linkedId = unidades?.[0]?.id;
    if (linkedId) {
      await supabase
        .from("user_moto_compra")
        .update({ garaje_moto_id: linkedId })
        .eq("id", compraId)
        .is("garaje_moto_id", null);
    }
    revalidatePath("/garaje");
  }

  await emitPipelineEvent({
    userId,
    kind: "entrega_marcada",
    payload: {
      moto: {
        modelo: String(compra.modelo ?? ""),
        color: String(compra.color ?? ""),
        placa: (compra.placa as string | null) ?? null,
        chasis: (compra.chasis as string | null) ?? null,
      },
    },
  });

  revalidateClient(userId);
  revalidatePath("/catalogo");
  revalidatePath("/vendidas");
  return { ok: true };
}

export async function cancelCompra(compraId: string, userId: number) {
  await requirePermiso("hoy.compra_cancelar");

  const supabase = await assertAdmin();

  const { data: compra } = await supabase
    .from("user_moto_compra")
    .select("garaje_moto_id")
    .eq("id", compraId)
    .maybeSingle();

  const { error } = await supabase
    .from("user_moto_compra")
    .update({ estado: "cancelada" })
    .eq("id", compraId);

  if (error) throw new Error(error.message);

  await supabase
    .from("morosos")
    .update({ estado: "regularizado" })
    .eq("user_moto_compra_id", compraId)
    .eq("estado", "activo");
  await supabase
    .from("motos_para_recoger")
    .update({ estado: "cancelada" })
    .eq("user_moto_compra_id", compraId)
    .in("estado", ["pendiente", "asignada"]);

  if (compra?.garaje_moto_id) {
    await supabase
      .from("garaje_motos")
      .update({ estado: "disponible" })
      .eq("id", compra.garaje_moto_id);
    revalidatePath("/garaje");
  }

  await emitPipelineEvent({ userId, kind: "compra_cancelada" });

  revalidateClient(userId);
  revalidatePath("/clientes");
  revalidatePath("/inbox");
  return { ok: true };
}

export async function setTracking(
  userId: number,
  seguimiento: boolean,
) {
  await requirePermiso("hoy.seguimiento");

  const supabase = await assertAdmin();
  const { error } = await supabase
    .from("users_tracking")
    .update({ seguimiento })
    .eq("user_id", userId);

  if (error) throw new Error(error.message);
  revalidateClient(userId);
  return { ok: true };
}

const confirmTarifaSchema = z.object({
  tarifaId: z.string().uuid(),
  userId: z.number(),
  notas: z.string().optional(),
});

export async function confirmTarifaPago(
  input: z.infer<typeof confirmTarifaSchema>,
) {
  await requirePermiso("hoy.tarifa");

  const parsed = confirmTarifaSchema.parse(input);
  const supabase = await assertAdmin();

  const { data: tarifa, error: fetchError } = await supabase
    .from("tarifas_pagadas")
    .select("id, monto_esperado, estado")
    .eq("id", parsed.tarifaId)
    .maybeSingle();

  if (fetchError) throw new Error(fetchError.message);
  if (!tarifa) throw new Error("Tarifa no encontrada.");
  if (tarifa.estado === "pagada") throw new Error("Esta tarifa ya está pagada.");
  if (tarifa.estado === "refinanciada") {
    throw new Error("Esta cuota pertenece a un contrato anterior (refinanciado).");
  }

  const { error } = await supabase
    .from("tarifas_pagadas")
    .update({
      estado: "pagada",
      monto_pagado: tarifa.monto_esperado,
      pagada_at: new Date().toISOString(),
      confirmada_por: "admin",
      notas: parsed.notas?.trim() || null,
    })
    .eq("id", parsed.tarifaId);

  if (error) throw new Error(error.message);
  revalidateClient(parsed.userId);
  return { ok: true };
}

const resolveMorosoSchema = z.object({
  morosoId: z.string().uuid(),
  userId: z.number(),
});

export async function resolveMoroso(input: z.infer<typeof resolveMorosoSchema>) {
  await requirePermiso("hoy.moroso");

  const parsed = resolveMorosoSchema.parse(input);
  const supabase = await assertAdmin();

  const { count, error: countError } = await supabase
    .from("tarifas_pagadas")
    .select("id", { count: "exact", head: true })
    .eq("user_id", parsed.userId)
    .eq("estado", "vencida");

  if (countError) throw new Error(countError.message);
  if ((count ?? 0) > 0) {
    throw new Error(
      "Aún hay cuotas vencidas sin pagar. Confírmalas antes de regularizar.",
    );
  }

  const { error } = await supabase
    .from("morosos")
    .update({ estado: "regularizado" })
    .eq("id", parsed.morosoId);

  if (error) throw new Error(error.message);
  revalidateClient(parsed.userId);
  return { ok: true };
}

const createClientSchema = z.object({
  cedula: z
    .string()
    .trim()
    .min(5, "La cédula debe tener al menos 5 dígitos")
    .max(15, "La cédula no puede superar 15 dígitos")
    .regex(/^\d+$/, "La cédula solo puede contener números"),
});

export async function createClientUser(input: z.infer<typeof createClientSchema>) {
  await requirePermiso("clientes.crear");

  const parsed = createClientSchema.parse(input);
  const supabase = await assertAdmin();
  const cedula = parsed.cedula;

  const { data: existingUser } = await supabase
    .from("users")
    .select("id")
    .eq("user", cedula)
    .maybeSingle();

  if (existingUser) {
    throw new Error("Ya existe un usuario con esa cédula.");
  }

  const { data: newUser, error } = await supabase
    .from("users")
    .insert({
      user: cedula,
      password: cedula,
      status: "normal",
    })
    .select("id, user")
    .single();

  if (error) throw new Error(error.message);

  revalidatePath("/clientes");
  revalidatePath("/inbox");
  return { ok: true, userId: newUser.id, username: newUser.user };
}

const visitadorSchema = z.object({
  id: z.number().optional(),
  nombre: z.string().min(2),
  telefono: z.string().optional(),
  fotoUrl: z.string().optional(),
  activo: z.boolean(),
  username: z.string().min(3).optional(),
  password: z.string().min(4).optional(),
});

export async function saveVisitador(input: z.infer<typeof visitadorSchema>) {
  await requirePermiso("equipo.editar");

  const parsed = visitadorSchema.parse(input);
  const supabase = await assertAdmin();

  const payload = {
    nombre: parsed.nombre.trim(),
    telefono: parsed.telefono?.trim() || null,
    foto_url: parsed.fotoUrl?.trim() || null,
    activo: parsed.activo,
  };

  if (parsed.id) {
    const { data: existing, error: fetchError } = await supabase
      .from("visitadores")
      .select("user_id")
      .eq("id", parsed.id)
      .maybeSingle();

    if (fetchError) throw new Error(fetchError.message);

    if (parsed.password?.trim() && existing?.user_id) {
      const { error: pwdError } = await supabase
        .from("users")
        .update({ password: parsed.password.trim() })
        .eq("id", existing.user_id);
      if (pwdError) throw new Error(pwdError.message);
    }

    const { error } = await supabase
      .from("visitadores")
      .update(payload)
      .eq("id", parsed.id);
    if (error) throw new Error(error.message);
  } else {
    const username = parsed.username?.trim();
    const password = parsed.password?.trim();
    if (!username || !password) {
      throw new Error("Usuario y contraseña son obligatorios al crear visitador.");
    }

    const { data: existingUser } = await supabase
      .from("users")
      .select("id")
      .eq("user", username)
      .maybeSingle();

    if (existingUser) {
      throw new Error("Ese nombre de usuario ya existe.");
    }

    const { data: newUser, error: userError } = await supabase
      .from("users")
      .insert({
        user: username,
        password,
        status: "visitador",
      })
      .select("id")
      .single();

    if (userError) throw new Error(userError.message);

    const { error } = await supabase.from("visitadores").insert({
      ...payload,
      user_id: newUser.id,
    });
    if (error) throw new Error(error.message);
  }

  revalidatePath("/visitadores");
  revalidatePath("/inbox");
  return { ok: true };
}

export async function deleteVisitador(id: number) {
  await requirePermiso("equipo.borrar");

  const parsed = z.number().int().positive().parse(id);
  const supabase = await assertAdmin();

  const { data: visitador, error: fetchError } = await supabase
    .from("visitadores")
    .select("user_id")
    .eq("id", parsed)
    .maybeSingle();

  if (fetchError) throw new Error(mapDbError(fetchError.message));

  await adminDelete(supabase, "visitadores", parsed, "/visitadores");

  if (visitador?.user_id) {
    await supabase.from("users").delete().eq("id", visitador.user_id);
  }

  revalidatePath("/inbox");
  return { ok: true };
}

const bikeSchema = z.object({
  id: z.number().optional(),
  modelo: z.string().min(1),
  color: z.string().min(1),
  imagenUrl: z.string().optional(),
  stock: z.number().int().min(0),
  cuotaInicial: z.number().int().min(0),
  cuotaDiaria: z.number().int().min(0),
  montoVisita: z.number().int().min(0).default(MONTO_VISITA_DEFAULT),
  precioVenta: z.number().int().positive().optional().nullable(),
  descripcion: z.string().optional(),
  activo: z.boolean(),
});

export async function saveBike(input: z.infer<typeof bikeSchema>) {
  await requirePermiso("referencia.editar");

  const parsed = bikeSchema.parse(input);
  const supabase = await assertAdmin();

  const payload = {
    modelo: parsed.modelo.trim(),
    color: parsed.color.trim(),
    imagen_url: parsed.imagenUrl?.trim() || null,
    stock: parsed.stock,
    cuota_inicial: parsed.cuotaInicial,
    cuota_diaria: parsed.cuotaDiaria,
    monto_visita: parsed.montoVisita,
    precio_venta: parsed.precioVenta ?? null,
    descripcion: parsed.descripcion?.trim() || null,
    activo: parsed.activo,
  };

  if (parsed.id) {
    const { error } = await supabase
      .from("bike_table")
      .update(payload)
      .eq("id", parsed.id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await supabase.from("bike_table").insert(payload);
    if (error) throw new Error(error.message);
  }

  revalidatePath("/catalogo");
  return { ok: true };
}

export async function deleteBike(id: number) {
  await requirePermiso("referencia.borrar");

  const supabase = await assertAdmin();
  return adminDelete(supabase, "bike_table", id, "/catalogo");
}

const categoriaSchema = z.object({
  id: z.number().optional(),
  nombre: z.string().min(1),
  slug: z.string().min(1),
  descripcion: z.string().optional(),
  activo: z.boolean(),
  orden: z.number().int().min(0).optional(),
});

export async function saveCategoria(input: z.infer<typeof categoriaSchema>) {
  await requirePermiso("inventario.editar");

  const parsed = categoriaSchema.parse(input);
  const supabase = await assertAdmin();

  let orden = parsed.orden;
  if (orden == null && !parsed.id) {
    const { data: last } = await supabase
      .from("inventario_categorias")
      .select("orden")
      .order("orden", { ascending: false })
      .limit(1)
      .maybeSingle();
    orden = ((last?.orden as number | undefined) ?? -1) + 1;
  }

  const payload: {
    nombre: string;
    slug: string;
    descripcion: string | null;
    activo: boolean;
    orden?: number;
  } = {
    nombre: parsed.nombre.trim(),
    slug: parsed.slug.trim().toLowerCase(),
    descripcion: parsed.descripcion?.trim() || null,
    activo: parsed.activo,
  };
  if (orden != null) payload.orden = orden;

  if (parsed.id) {
    const { error } = await supabase
      .from("inventario_categorias")
      .update(payload)
      .eq("id", parsed.id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await supabase
      .from("inventario_categorias")
      .insert({ ...payload, orden: orden ?? 0 });
    if (error) throw new Error(error.message);
  }
  revalidatePath("/inventario");
  return { ok: true };
}

export async function deleteCategoria(id: number) {
  await requirePermiso("inventario.borrar");

  const supabase = await assertAdmin();
  return adminDelete(supabase, "inventario_categorias", id, "/inventario");
}

type InventarioNovedadTipo =
  | "anotacion"
  | "edicion"
  | "eliminacion"
  | "creacion"
  | "traslado";

async function logInventarioProductoNovedad(
  supabase: SupabaseClient,
  input: {
    productoId: number;
    tipo: InventarioNovedadTipo;
    autor: string;
    contenido: string;
    detalle?: { cambios?: string[] } | null;
  },
) {
  const { error } = await supabase.from("inventario_producto_novedades").insert({
    producto_id: input.productoId,
    tipo: input.tipo,
    autor: input.autor.trim(),
    contenido: input.contenido.trim(),
    detalle: input.detalle ?? null,
  });
  if (error) throw new Error(error.message);
}

const addProductoNovedadSchema = z.object({
  productoId: z.number().int().positive(),
  autor: z.string().trim().min(1, "Indica quién escribe la anotación."),
  contenido: z.string().trim().min(1, "Escribe la anotación."),
});

export async function addProductoNovedad(
  input: z.infer<typeof addProductoNovedadSchema>,
) {
  await requirePermiso("inventario.novedades");

  const parsed = addProductoNovedadSchema.parse(input);
  const supabase = await assertAdmin();
  await logInventarioProductoNovedad(supabase, {
    productoId: parsed.productoId,
    tipo: "anotacion",
    autor: parsed.autor,
    contenido: parsed.contenido,
  });
  revalidatePath("/inventario");
  return { ok: true as const };
}

export async function fetchProductoNovedades(productoId: number) {
  await requirePermiso("inventario.novedades");

  await requireAdminSession();
  const { getProductoNovedades } = await import("@/lib/pipeline/queries");
  return getProductoNovedades(productoId);
}

const productoSchema = z
  .object({
    id: z.number().optional(),
    categoriaId: z.number().int().positive(),
    sku: z.string().optional(),
    nombre: z.string().min(1),
    descripcion: z.string().optional(),
    precio: z.number().int().min(0),
    costo: z.number().int().min(0),
    stockSoluciones: z.number().int().min(0),
    stockBera: z.number().int().min(0),
    stockBodega: z.number().int().min(0),
    stockMinimo: z.number().int().min(0),
    gaveta: z.string().optional(),
    editadoPor: z.string().optional(),
    motivoEdicion: z.string().optional(),
    imagenUrl: z.string().optional(),
    compatibleModelos: z.array(z.string()).optional(),
    activo: z.boolean(),
  })
  .superRefine((data, ctx) => {
    if (data.stockBodega > 0 && !data.gaveta?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
          message: "Indica la gaveta o el estante en Bodega.",
        path: ["gaveta"],
      });
    }
    if (data.id != null) {
      if (!data.editadoPor?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Indica la clave de quién edita.",
          path: ["editadoPor"],
        });
      } else if (!resolveInventarioEditorCodigo(data.editadoPor)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Esa clave no es válida.",
          path: ["editadoPor"],
        });
      }
      if (!data.motivoEdicion?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Indica por qué lo editas.",
          path: ["motivoEdicion"],
        });
      }
    }
  });

/** Campos del formulario de producto que pueden rechazarse con mensaje propio. */
export type ProductoErrorCampo =
  | "nombre"
  | "sku"
  | "categoriaId"
  | "precio"
  | "costo"
  | "stockSoluciones"
  | "stockBera"
  | "stockBodega"
  | "gaveta"
  | "stockMinimo"
  | "editadoPor"
  | "motivoEdicion";

export type SaveProductoResult =
  | { ok: true; sku: string }
  | { ok: false; error: string; campo?: ProductoErrorCampo };

function campoDesdeIssue(path: PropertyKey[] | undefined): ProductoErrorCampo | undefined {
  const first = path?.[0];
  if (typeof first !== "string") return undefined;
  const validos: ProductoErrorCampo[] = [
    "nombre",
    "sku",
    "categoriaId",
    "precio",
    "costo",
    "stockSoluciones",
    "stockBera",
    "stockBodega",
    "gaveta",
    "stockMinimo",
    "editadoPor",
    "motivoEdicion",
  ];
  return validos.find((campo) => campo === first);
}

function stockTotalFromParsed(parsed: z.infer<typeof productoSchema>) {
  return parsed.stockSoluciones + parsed.stockBera + parsed.stockBodega;
}

function primaryUbicacionFromParsed(
  parsed: z.infer<typeof productoSchema>,
): "Soluciones" | "Bera" | "Bodega" {
  const entries: { u: "Soluciones" | "Bera" | "Bodega"; n: number }[] = [
    { u: "Soluciones", n: parsed.stockSoluciones },
    { u: "Bera", n: parsed.stockBera },
    { u: "Bodega", n: parsed.stockBodega },
  ];
  entries.sort((a, b) => b.n - a.n);
  return entries[0]?.u ?? "Soluciones";
}

function buildProductoEditDetalle(
  prev: {
    nombre: string;
    sku: string;
    precio: number;
    costo: number;
    stock: number;
    stock_minimo: number;
    ubicacion: string | null;
    gaveta: string | null;
    descripcion: string | null;
    activo: boolean;
    categoria_id: number;
    imagen_url: string | null;
    stocks?: { ubicacion: string; cantidad: number }[];
  },
  parsed: z.infer<typeof productoSchema>,
): { cambios: string[] } {
  const cambios: string[] = [];
  const add = (label: string, from: unknown, to: unknown) => {
    const a = from == null || from === "" ? "—" : String(from);
    const b = to == null || to === "" ? "—" : String(to);
    if (a !== b) cambios.push(`${label}: ${a} → ${b}`);
  };
  add("Nombre", prev.nombre, parsed.nombre.trim());
  add("SKU", prev.sku, parsed.sku?.trim().toUpperCase());
  add("Precio", prev.precio, parsed.precio);
  add("Costo", prev.costo, parsed.costo);
  const prevBy = new Map(
    (prev.stocks ?? []).map((s) => [s.ubicacion, s.cantidad]),
  );
  add(
    "Soluciones Pinilla",
    prevBy.get("Soluciones") ?? (prev.ubicacion === "Soluciones" ? prev.stock : 0),
    parsed.stockSoluciones,
  );
  add(
    "Bera",
    prevBy.get("Bera") ?? (prev.ubicacion === "Bera" ? prev.stock : 0),
    parsed.stockBera,
  );
  add(
    "Bodega",
    prevBy.get("Bodega") ?? (prev.ubicacion === "Bodega" ? prev.stock : 0),
    parsed.stockBodega,
  );
  add("Stock mínimo", prev.stock_minimo, parsed.stockMinimo);
  add("Gaveta", prev.gaveta, parsed.gaveta?.trim() || null);
  add("Descripción", prev.descripcion, parsed.descripcion?.trim() || null);
  add("Activo", prev.activo ? "Sí" : "No", parsed.activo ? "Sí" : "No");
  add("Categoría", prev.categoria_id, parsed.categoriaId);
  const prevImg = prev.imagen_url ? "Con foto" : "Sin foto";
  const nextImg = parsed.imagenUrl?.trim() ? "Con foto" : "Sin foto";
  if (prevImg !== nextImg) cambios.push(`Foto: ${prevImg} → ${nextImg}`);
  return { cambios };
}

async function upsertProductoStocks(
  supabase: SupabaseClient,
  productoId: number,
  parsed: z.infer<typeof productoSchema>,
  soloUbicaciones?: ("Soluciones" | "Bera" | "Bodega")[] | null,
) {
  await supabase.rpc("ensure_stock_ubicaciones", {
    p_producto_id: productoId,
  });
  const rows = [
    {
      producto_id: productoId,
      ubicacion: "Soluciones" as const,
      cantidad: parsed.stockSoluciones,
      gaveta: null as string | null,
    },
    {
      producto_id: productoId,
      ubicacion: "Bera" as const,
      cantidad: parsed.stockBera,
      gaveta: null,
    },
    {
      producto_id: productoId,
      ubicacion: "Bodega" as const,
      cantidad: parsed.stockBodega,
      gaveta: parsed.gaveta?.trim() || null,
    },
  ];
  const allowed = soloUbicaciones?.length
    ? new Set(soloUbicaciones)
    : null;
  for (const row of rows) {
    if (allowed && !allowed.has(row.ubicacion)) continue;
    const { error } = await supabase.from("inventario_stock_ubicaciones").upsert(
      { ...row, updated_at: new Date().toISOString() },
      { onConflict: "producto_id,ubicacion" },
    );
    if (error) throw new Error(error.message);
  }
  await supabase.rpc("sync_producto_stock_total", {
    p_producto_id: productoId,
  });
}

async function mergeStocksConAlcance(
  parsed: z.infer<typeof productoSchema>,
  prevStocks: { ubicacion: string; cantidad: number }[] | undefined,
): Promise<z.infer<typeof productoSchema>> {
  const allowed = await getUbicacionesInventarioSesion();
  if (!allowed) return parsed;
  const prevBy = new Map(
    (prevStocks ?? []).map((s) => [s.ubicacion, s.cantidad]),
  );
  const next = { ...parsed };
  if (!allowed.includes("Soluciones")) {
    next.stockSoluciones = prevBy.get("Soluciones") ?? 0;
  }
  if (!allowed.includes("Bera")) {
    next.stockBera = prevBy.get("Bera") ?? 0;
  }
  if (!allowed.includes("Bodega")) {
    next.stockBodega = prevBy.get("Bodega") ?? 0;
  }
  return next;
}

async function resolveProductoSku(
  supabase: SupabaseClient,
  raw: string | undefined,
  excludeId?: number,
): Promise<
  { ok: true; sku: string } | { ok: false; error: string; campo?: ProductoErrorCampo }
> {
  const candidate = (raw ?? "").trim();
  if (candidate && !isSkuCincoCifras(candidate)) {
    return {
      ok: false,
      campo: "sku",
      error: "El SKU debe ser un número único de 5 cifras.",
    };
  }

  if (candidate) {
    let query = supabase
      .from("inventario_productos")
      .select("id")
      .eq("sku", candidate);
    if (excludeId != null) query = query.neq("id", excludeId);
    const { data, error } = await query.maybeSingle();
    if (error) return { ok: false, error: error.message };
    if (data) {
      return {
        ok: false,
        campo: "sku",
        error: await skuDuplicadoMessage(supabase, candidate),
      };
    }
    return { ok: true, sku: candidate };
  }

  // Se incluyen los eliminados: el SKU sigue ocupado en la tabla (unique),
  // y reutilizarlo rompería el historial y daría error de duplicado.
  const { data, error } = await supabase
    .from("inventario_productos")
    .select("sku");
  if (error) return { ok: false, error: error.message };
  try {
    return {
      ok: true,
      sku: nextSkuCincoCifras((data ?? []).map((row) => String(row.sku ?? ""))),
    };
  } catch (e) {
    return {
      ok: false,
      campo: "sku",
      error: e instanceof Error ? e.message : "No se pudo generar el SKU.",
    };
  }
}

async function skuDuplicadoMessage(
  supabase: SupabaseClient,
  sku: string,
): Promise<string> {
  const { data } = await supabase
    .from("inventario_productos")
    .select("nombre, sku")
    .eq("sku", sku)
    .maybeSingle();
  if (data?.nombre) {
    return `Ya existe «${data.nombre}» con el código ${data.sku}. Ábrelo o cámbiale el SKU en Más opciones.`;
  }
  return "Ya existe un producto con ese SKU. Cámbialo en Más opciones o ajusta el nombre.";
}

export async function saveProducto(
  input: z.infer<typeof productoSchema>,
): Promise<SaveProductoResult> {
  await requirePermiso("inventario.editar");

  try {
    let parsed = productoSchema.parse(input);
    const supabase = await assertAdmin();
    const alcanceUbicaciones = await getUbicacionesInventarioSesion();
    const skuResolved = await resolveProductoSku(
      supabase,
      parsed.sku,
      parsed.id,
    );
    if (!skuResolved.ok) {
      return { ok: false as const, error: skuResolved.error, campo: skuResolved.campo };
    }
    const sku = skuResolved.sku;
    if (parsed.id) {
      const productoId = parsed.id;
      const autor =
        resolveInventarioEditorCodigo(parsed.editadoPor ?? "") ?? null;
      const { data: prev, error: prevError } = await supabase
        .from("inventario_productos")
        .select(
          "nombre, sku, precio, costo, stock, stock_minimo, ubicacion, gaveta, descripcion, activo, categoria_id, imagen_url, inventario_stock_ubicaciones(ubicacion, cantidad)",
        )
        .eq("id", productoId)
        .single();
      if (prevError) return { ok: false as const, error: prevError.message };
      const prevRow = prev as typeof prev & {
        inventario_stock_ubicaciones?: { ubicacion: string; cantidad: number }[];
      };
      parsed = await mergeStocksConAlcance(
        parsed,
        prevRow.inventario_stock_ubicaciones,
      );
      const total = stockTotalFromParsed(parsed);
      const ubicacion = primaryUbicacionFromParsed(parsed);
      const payload: Record<string, unknown> = {
        categoria_id: parsed.categoriaId,
        sku,
        nombre: parsed.nombre.trim(),
        descripcion: parsed.descripcion?.trim() || null,
        precio: parsed.precio,
        costo: parsed.costo,
        stock: total,
        stock_minimo: parsed.stockMinimo,
        ubicacion,
        gaveta: parsed.gaveta?.trim() || null,
        imagen_url: parsed.imagenUrl?.trim() || null,
        compatible_modelos: parsed.compatibleModelos ?? [],
        activo: parsed.activo,
        editado_por: autor,
        motivo_edicion: parsed.motivoEdicion?.trim() || null,
        editado_at: new Date().toISOString(),
      };
      const { error } = await supabase
        .from("inventario_productos")
        .update(payload)
        .eq("id", productoId);
      if (error) {
        if (error.code === "23505") {
          return {
            ok: false as const,
            campo: "sku" as const,
            error: await skuDuplicadoMessage(supabase, sku),
          };
        }
        return { ok: false as const, error: error.message };
      }
      try {
        await upsertProductoStocks(
          supabase,
          productoId,
          parsed,
          alcanceUbicaciones,
        );
      } catch (stockErr) {
        return {
          ok: false as const,
          error:
            stockErr instanceof Error
              ? stockErr.message
              : "No se pudo guardar el stock por sede.",
        };
      }
      await logInventarioProductoNovedad(supabase, {
        productoId,
        tipo: "edicion",
        autor: autor!,
        contenido: parsed.motivoEdicion!.trim(),
        detalle: buildProductoEditDetalle(
          {
            ...prevRow,
            stocks: prevRow.inventario_stock_ubicaciones,
          },
          parsed,
        ),
      });
    } else {
      parsed = await mergeStocksConAlcance(parsed, undefined);
      const total = stockTotalFromParsed(parsed);
      const ubicacion = primaryUbicacionFromParsed(parsed);
      const payload: Record<string, unknown> = {
        categoria_id: parsed.categoriaId,
        sku,
        nombre: parsed.nombre.trim(),
        descripcion: parsed.descripcion?.trim() || null,
        precio: parsed.precio,
        costo: parsed.costo,
        stock: total,
        stock_minimo: parsed.stockMinimo,
        ubicacion,
        gaveta: parsed.gaveta?.trim() || null,
        imagen_url: parsed.imagenUrl?.trim() || null,
        compatible_modelos: parsed.compatibleModelos ?? [],
        activo: parsed.activo,
      };
      const session = await getSession();
      const { data: created, error } = await supabase
        .from("inventario_productos")
        .insert(payload)
        .select("id")
        .single();
      if (error) {
        if (error.code === "23505") {
          return {
            ok: false as const,
            campo: "sku" as const,
            error: await skuDuplicadoMessage(supabase, sku),
          };
        }
        return { ok: false as const, error: error.message };
      }
      try {
        await upsertProductoStocks(
          supabase,
          created.id as number,
          parsed,
          alcanceUbicaciones,
        );
      } catch (stockErr) {
        return {
          ok: false as const,
          error:
            stockErr instanceof Error
              ? stockErr.message
              : "No se pudo guardar el stock por sede.",
        };
      }
      await logInventarioProductoNovedad(supabase, {
        productoId: created.id as number,
        tipo: "creacion",
        autor: session.username?.trim() || "Administración",
        contenido: `Producto creado: ${parsed.nombre.trim()} (${sku}).`,
      });
    }
    revalidatePath("/inventario");
    return { ok: true as const, sku };
  } catch (e) {
    if (e instanceof z.ZodError) {
      const issue = e.issues[0];
      return {
        ok: false as const,
        error: issue?.message ?? "Datos inválidos.",
        campo: campoDesdeIssue(issue?.path),
      };
    }
    return {
      ok: false as const,
      error: e instanceof Error ? e.message : "Error al guardar.",
    };
  }
}

const deleteProductoSchema = z
  .object({
    id: z.number().int().positive(),
    eliminadoPor: z.string().trim().min(1, "Indica la clave de quién elimina."),
    motivoEliminacion: z
      .string()
      .trim()
      .min(1, "Indica por qué eliminas el producto."),
  })
  .superRefine((data, ctx) => {
    if (
      data.eliminadoPor &&
      !resolveInventarioEditorCodigo(data.eliminadoPor)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Esa clave no es válida.",
        path: ["eliminadoPor"],
      });
    }
  });

export async function deleteProducto(
  input: z.infer<typeof deleteProductoSchema>,
) {
  await requirePermiso("inventario.borrar");

  const parsed = deleteProductoSchema.parse(input);
  const autor = resolveInventarioEditorCodigo(parsed.eliminadoPor)!;
  const supabase = await assertAdmin();
  const { data, error } = await supabase
    .from("inventario_productos")
    .update({
      activo: false,
      eliminado_por: autor,
      motivo_eliminacion: parsed.motivoEliminacion,
      eliminado_at: new Date().toISOString(),
    })
    .eq("id", parsed.id)
    .is("eliminado_at", null)
    .select("id");
  if (error) throw new Error(mapDbError(error.message));
  if (!data?.length) {
    throw new Error("No se eliminó nada (ya estaba eliminado o sin permisos).");
  }
  await logInventarioProductoNovedad(supabase, {
    productoId: parsed.id,
    tipo: "eliminacion",
    autor,
    contenido: parsed.motivoEliminacion,
  });
  revalidatePath("/inventario");
  return { ok: true };
}

const updateSolicitudSchema = z.object({
  solicitudId: z.string().uuid(),
  estado: z.enum(["pendiente", "en_proceso", "completada", "cancelada"]),
  notasAdmin: z.string().optional(),
});

export async function updateSolicitudEstado(
  input: z.infer<typeof updateSolicitudSchema>,
) {
  await requirePermiso("solicitudes.estado");

  const parsed = updateSolicitudSchema.parse(input);
  const supabase = await assertAdmin();
  const { error } = await supabase
    .from("solicitudes_taller")
    .update({
      estado: parsed.estado,
      notas_admin: parsed.notasAdmin?.trim() || null,
    })
    .eq("id", parsed.solicitudId);
  if (error) throw new Error(error.message);
  revalidatePath("/solicitudes");
  revalidatePath("/inbox");
  return { ok: true };
}

const garajeParqueaderoSchema = z.object({
  id: z.number().optional(),
  nombre: z.string().min(1),
  slug: z.string().min(1),
  activo: z.boolean(),
  orden: z.number().int().min(0),
  direccion: z.string().optional(),
});

export async function saveGarajeParqueadero(
  input: z.infer<typeof garajeParqueaderoSchema>,
) {
  await requirePermiso("garaje.parqueaderos");

  const parsed = garajeParqueaderoSchema.parse(input);
  const supabase = await assertAdmin();
  const payload = {
    nombre: parsed.nombre.trim(),
    slug: parsed.slug.trim().toLowerCase(),
    activo: parsed.activo,
    orden: parsed.orden,
    direccion: parsed.direccion?.trim() || null,
  };
  if (parsed.id) {
    const { error } = await supabase
      .from("garaje_parqueaderos")
      .update(payload)
      .eq("id", parsed.id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await supabase
      .from("garaje_parqueaderos")
      .insert(payload);
    if (error) throw new Error(error.message);
  }
  revalidatePath("/garaje");
  return { ok: true };
}

export async function deleteGarajeParqueadero(id: number) {
  await requirePermiso("garaje.parqueaderos");

  const supabase = await assertAdmin();
  const { count, error: countError } = await supabase
    .from("garaje_motos")
    .select("id", { count: "exact", head: true })
    .eq("parqueadero_id", id);
  if (countError) throw new Error(countError.message);
  if ((count ?? 0) > 0) {
    throw new Error("No se puede eliminar: hay motos asignadas a este parqueadero.");
  }
  return adminDelete(supabase, "garaje_parqueaderos", id, "/garaje");
}

const garajeMotoSchema = z
  .object({
    id: z.string().uuid().optional(),
    parqueaderoId: z.number().int().positive().nullable(),
    placa: z.string().optional(),
    placaFotoUrl: z.string().optional(),
    referencia: z.string().min(1),
    modelo: z.string().min(1),
    color: z.string().min(1),
    origen: z.enum(["manual", "recuperacion"]),
    condicion: z.enum(["nueva", "segunda_mano", "recuperada"]),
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
    cuotaInicial: z.number().int().nonnegative().nullable().optional(),
    cuotaDiaria: z.number().int().nonnegative().nullable().optional(),
    montoVisita: z.number().int().nonnegative().nullable().optional(),
    notas: z.string().optional(),
  });

export async function saveGarajeMoto(
  input: z.infer<typeof garajeMotoSchema>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requirePermiso("garaje.editar");

  try {
    const parsed = garajeMotoSchema.parse(input);
    const supabase = createAdminClient();
    const payload = {
      parqueadero_id: parsed.parqueaderoId,
      placa: parsed.placa?.trim() || null,
      placa_foto_url: parsed.placaFotoUrl?.trim() || null,
      referencia: parsed.referencia.trim(),
      modelo: parsed.modelo.trim(),
      color: parsed.color.trim(),
      origen: parsed.origen,
      condicion: parsed.condicion,
      estado: parsed.estado,
      cuota_inicial: parsed.cuotaInicial ?? null,
      cuota_diaria: parsed.cuotaDiaria ?? null,
      monto_visita: parsed.montoVisita ?? null,
      notas: parsed.notas?.trim() || null,
    };
    if (parsed.id) {
      const { error } = await supabase
        .from("garaje_motos")
        .update(payload)
        .eq("id", parsed.id);
      if (error) return { ok: false, error: error.message };
    } else {
      const { error } = await supabase.from("garaje_motos").insert({
        ...payload,
        origen: parsed.origen ?? "manual",
      });
      if (error) return { ok: false, error: error.message };
    }
    revalidatePath("/garaje");
    revalidatePath("/recogidas");
    return { ok: true };
  } catch (e) {
    if (e instanceof z.ZodError) {
      return {
        ok: false,
        error: e.issues[0]?.message ?? "Datos inválidos.",
      };
    }
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Error al guardar la moto.",
    };
  }
}

export async function deleteGarajeMoto(id: string) {
  await requirePermiso("garaje.borrar");

  const supabase = await assertAdmin();
  return adminDelete(supabase, "garaje_motos", id, "/garaje");
}

const liberarGarajeSchema = z.object({
  garajeMotoId: z.string().uuid(),
});

/** Plazo de 3 días vencido → pasa a mantenimiento antes de reventa. */
export async function liberarGarajeMotoParaVenta(
  input: z.infer<typeof liberarGarajeSchema>,
) {
  await requirePermiso(["garaje.liberar", "recogidas.liberar"]);

  const parsed = liberarGarajeSchema.parse(input);
  const supabase = await assertAdmin();

  const { data: moto, error: fetchError } = await supabase
    .from("garaje_motos")
    .select("id, estado, moto_para_recoger_id, user_moto_compra_id")
    .eq("id", parsed.garajeMotoId)
    .maybeSingle();
  if (fetchError) throw new Error(fetchError.message);
  if (!moto) throw new Error("Moto no encontrada en garaje.");
  if (moto.estado !== "retenida") {
    throw new Error("Solo se pueden liberar motos retenidas.");
  }

  if (moto.moto_para_recoger_id) {
    const { data: recoger } = await supabase
      .from("motos_para_recoger")
      .select("fecha_recogida")
      .eq("id", moto.moto_para_recoger_id)
      .maybeSingle();
    const { getPlazoRecuperacion } = await import("@/lib/pipeline/mora-utils");
    const plazo = getPlazoRecuperacion(recoger?.fecha_recogida);
    if (!plazo.plazoVencido) {
      throw new Error(
        `Aún quedan ${plazo.diasRestantes} día(s) de plazo para que el cliente recupere la moto.`,
      );
    }
  }

  const { error } = await supabase
    .from("garaje_motos")
    .update({ estado: "en_mantenimiento", actualidad: null })
    .eq("id", parsed.garajeMotoId);
  if (error) throw new Error(error.message);

  if (moto.user_moto_compra_id) {
    const { error: compraError } = await supabase
      .from("user_moto_compra")
      .update({ estado_fisico: "en_patio" })
      .eq("id", moto.user_moto_compra_id);
    if (compraError) throw new Error(compraError.message);
  }

  revalidatePath("/garaje");
  revalidatePath("/recogidas");
  revalidatePath("/vendidas");
  return { ok: true };
}

const devolverGarajeSchema = z.object({
  garajeMotoId: z.string().uuid(),
});

/** Cliente pagó parte de la deuda → moto vuelve al cliente. */
export async function devolverGarajeMotoAlCliente(
  input: z.infer<typeof devolverGarajeSchema>,
) {
  await requirePermiso(["garaje.devolver", "recogidas.devolver"]);

  const parsed = devolverGarajeSchema.parse(input);
  const supabase = await assertAdmin();

  const { data: moto, error: fetchError } = await supabase
    .from("garaje_motos")
    .select(
      "id, estado, user_moto_compra_id, moto_para_recoger_id, fuente, fuente_ref",
    )
    .eq("id", parsed.garajeMotoId)
    .maybeSingle();
  if (fetchError) throw new Error(fetchError.message);
  if (!moto) throw new Error("Moto no encontrada en garaje.");
  if (moto.estado !== "retenida") {
    throw new Error("Solo se pueden devolver motos retenidas.");
  }

  const { error } = await supabase
    .from("garaje_motos")
    .update({
      estado: "devuelta",
      actualidad: "devuelta",
      parqueadero_id: null,
    })
    .eq("id", parsed.garajeMotoId);
  if (error) throw new Error(error.message);

  if (moto.user_moto_compra_id) {
    await supabase
      .from("user_moto_compra")
      .update({ estado_fisico: "activa" })
      .eq("id", moto.user_moto_compra_id);
  }

  if (moto.moto_para_recoger_id) {
    await supabase
      .from("motos_para_recoger")
      .update({ estado: "cancelada", notas: "Moto devuelta al cliente tras pago parcial." })
      .eq("id", moto.moto_para_recoger_id);
  }

  revalidatePath("/garaje");
  revalidatePath("/recogidas");
  revalidatePath("/vendidas");
  if (moto.user_moto_compra_id) {
    const { data: compra } = await supabase
      .from("user_moto_compra")
      .select("user_id")
      .eq("id", moto.user_moto_compra_id)
      .maybeSingle();
    if (compra?.user_id) revalidateClient(compra.user_id as number);
  }
  return { ok: true };
}

const addMantenimientoSchema = z.object({
  garajeMotoId: z.string().uuid(),
  productoId: z.number().int().positive(),
  cantidad: z.number().int().positive(),
  notas: z.string().optional(),
});

export async function addGarajeMantenimientoItem(
  input: z.infer<typeof addMantenimientoSchema>,
) {
  await requirePermiso("garaje.mantenimiento");

  const parsed = addMantenimientoSchema.parse(input);
  const session = await requireAdminSession();
  const supabase = createAdminClient();

  const { data: moto } = await supabase
    .from("garaje_motos")
    .select("id, estado")
    .eq("id", parsed.garajeMotoId)
    .maybeSingle();
  if (!moto) throw new Error("Moto no encontrada.");
  if (moto.estado !== "en_mantenimiento" && moto.estado !== "disponible") {
    throw new Error("La moto debe estar en mantenimiento o disponible.");
  }

  const { data: producto, error: prodError } = await supabase
    .from("inventario_productos")
    .select("id, stock, costo, nombre")
    .eq("id", parsed.productoId)
    .maybeSingle();
  if (prodError) throw new Error(prodError.message);
  if (!producto) throw new Error("Producto no encontrado.");
  if ((producto.stock as number) < parsed.cantidad) {
    throw new Error(
      `Stock insuficiente de ${producto.nombre} (hay ${producto.stock}).`,
    );
  }

  const { error: stockError } = await supabase.rpc(
    "descontar_stock_fifo_ubicaciones",
    {
      p_producto_id: parsed.productoId,
      p_cantidad: parsed.cantidad,
    },
  );
  if (stockError) throw new Error(stockError.message);

  const { error: insertError } = await supabase
    .from("garaje_mantenimiento_items")
    .insert({
      garaje_moto_id: parsed.garajeMotoId,
      producto_id: parsed.productoId,
      cantidad: parsed.cantidad,
      costo_unitario: (producto.costo as number) ?? 0,
      notas: parsed.notas?.trim() || null,
      created_by: session.username ?? "admin",
    });
  if (insertError) {
    await supabase.rpc("devolver_stock_ubicacion", {
      p_producto_id: parsed.productoId,
      p_cantidad: parsed.cantidad,
      p_ubicacion: "Soluciones",
    });
    throw new Error(insertError.message);
  }

  if (moto.estado === "disponible") {
    await supabase
      .from("garaje_motos")
      .update({ estado: "en_mantenimiento" })
      .eq("id", parsed.garajeMotoId);
  }

  revalidatePath("/garaje");
  revalidatePath("/inventario");
  return { ok: true };
}

export async function removeGarajeMantenimientoItem(itemId: string) {
  await requirePermiso("garaje.mantenimiento");

  await requireAdminSession();
  const supabase = createAdminClient();

  const { data: item, error: fetchError } = await supabase
    .from("garaje_mantenimiento_items")
    .select("id, producto_id, cantidad")
    .eq("id", itemId)
    .maybeSingle();
  if (fetchError) throw new Error(fetchError.message);
  if (!item) throw new Error("Ítem no encontrado.");

  const { data: producto } = await supabase
    .from("inventario_productos")
    .select("stock")
    .eq("id", item.producto_id)
    .maybeSingle();

  const { error: delError } = await supabase
    .from("garaje_mantenimiento_items")
    .delete()
    .eq("id", itemId);
  if (delError) throw new Error(delError.message);

  if (producto) {
    await supabase.rpc("devolver_stock_ubicacion", {
      p_producto_id: item.producto_id,
      p_cantidad: item.cantidad,
      p_ubicacion: "Soluciones",
    });
  }

  revalidatePath("/garaje");
  revalidatePath("/inventario");
  return { ok: true };
}

const terminarMantenimientoSchema = z.object({
  garajeMotoId: z.string().uuid(),
  cuotaInicial: z.number().int().positive(),
  cuotaDiaria: z.number().int().positive(),
  montoVisita: z.number().int().nonnegative().optional(),
});

export async function terminarGarajeMantenimiento(
  input: z.infer<typeof terminarMantenimientoSchema>,
) {
  await requirePermiso("garaje.mantenimiento");

  const parsed = terminarMantenimientoSchema.parse(input);
  const supabase = await assertAdmin();

  const { data: moto } = await supabase
    .from("garaje_motos")
    .select("id, estado")
    .eq("id", parsed.garajeMotoId)
    .maybeSingle();
  if (!moto) throw new Error("Moto no encontrada.");
  if (moto.estado !== "en_mantenimiento") {
    throw new Error("La moto no está en mantenimiento.");
  }

  const { error } = await supabase
    .from("garaje_motos")
    .update({
      estado: "disponible",
      cuota_inicial: parsed.cuotaInicial,
      cuota_diaria: parsed.cuotaDiaria,
      monto_visita: parsed.montoVisita ?? MONTO_VISITA_DEFAULT,
    })
    .eq("id", parsed.garajeMotoId);
  if (error) throw new Error(error.message);

  revalidatePath("/garaje");
  return { ok: true };
}

const markMotoRecogidaSchema = z.object({
  recogerId: z.string().uuid(),
  userId: z.number(),
});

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

export async function markMotoRecogida(
  input: z.infer<typeof markMotoRecogidaSchema>,
) {
  await requirePermiso(["clientes.recoger","calle.recoger"]);

  const parsed = markMotoRecogidaSchema.parse(input);
  const supabase = await assertAdmin();

  const { data: existing, error: fetchError } = await supabase
    .from("motos_para_recoger")
    .select("id, estado")
    .eq("id", parsed.recogerId)
    .maybeSingle();
  if (fetchError) throw new Error(fetchError.message);
  if (!existing) throw new Error("Registro de recogida no encontrado.");
  if (existing.estado === "recogida") {
    throw new Error("Esta moto ya fue marcada como recogida.");
  }

  const { error } = await supabase
    .from("motos_para_recoger")
    .update({
      estado: "recogida",
      fecha_recogida: new Date().toISOString(),
    })
    .eq("id", parsed.recogerId);
  if (error) throw new Error(error.message);

  await syncCompraEstadoFisicoRecogida(supabase, parsed.userId);

  const { data: compra } = await supabase
    .from("user_moto_compra")
    .select("id, modelo, color, placa, referencia, chasis")
    .eq("user_id", parsed.userId)
    .eq("estado", "entregada")
    .maybeSingle();
  if (compra) {
    const { data: existingGaraje } = await supabase
      .from("garaje_motos")
      .select("id")
      .eq("user_moto_compra_id", compra.id)
      .maybeSingle();
    if (existingGaraje) {
      await supabase
        .from("garaje_motos")
        .update({
          estado: "retenida",
          actualidad: "recogida",
          origen: "recuperacion",
          condicion: "recuperada",
          moto_para_recoger_id: parsed.recogerId,
        })
        .eq("id", existingGaraje.id);
    } else {
      await supabase.from("garaje_motos").insert({
        placa: compra.placa,
        referencia:
          (compra.referencia as string | null)?.trim() ||
          (compra.chasis as string | null)?.trim() ||
          "sin-referencia",
        modelo: compra.modelo,
        color: compra.color,
        origen: "recuperacion",
        condicion: "recuperada",
        estado: "retenida",
        actualidad: "recogida",
        moto_para_recoger_id: parsed.recogerId,
        user_moto_compra_id: compra.id,
        notas: "Creada al marcar recogida (asignar ubicación en Motos).",
      });
    }
  }

  revalidatePath("/garaje");
  revalidatePath("/recogidas");
  revalidatePath("/clientes");
  revalidatePath("/inbox");
  revalidateClient(parsed.userId);
  return { ok: true };
}

const markMotoRecogidaByUserSchema = z.object({
  userId: z.number().int().positive(),
});

/** Marca recogida por userId: crea/reactiva fila en motos_para_recoger si falta. */
export async function markMotoRecogidaByUserId(
  input: z.infer<typeof markMotoRecogidaByUserSchema>,
) {
  await requirePermiso(["clientes.recoger","calle.recoger"]);

  const parsed = markMotoRecogidaByUserSchema.parse(input);
  const supabase = await assertAdmin();

  const { data: compra, error: compraError } = await supabase
    .from("user_moto_compra")
    .select("id, estado, estado_fisico")
    .eq("user_id", parsed.userId)
    .eq("estado", "entregada")
    .maybeSingle();
  if (compraError) throw new Error(compraError.message);
  if (!compra) throw new Error("Compra entregada no encontrada.");
  if (compra.estado_fisico === "recogida") {
    throw new Error("Esta moto ya fue marcada como recogida.");
  }

  const { data: atraso } = await supabase
    .from("atrasos")
    .select("dias_atraso, monto_adeudado")
    .eq("user_moto_compra_id", compra.id)
    .maybeSingle();

  const dias = Number(atraso?.dias_atraso) || 0;
  const monto = Number(atraso?.monto_adeudado) || 0;
  if (monto <= 0 || dias < DIAS_RECOGER_BANDEJA) {
    throw new Error(
      "Solo se puede marcar recogida con 4+ días de atraso y saldo pendiente.",
    );
  }

  const { data: existing } = await supabase
    .from("motos_para_recoger")
    .select("id, estado")
    .eq("user_moto_compra_id", compra.id)
    .order("fecha_ingreso", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existing?.estado === "recogida") {
    await syncCompraEstadoFisicoRecogida(supabase, parsed.userId);
    throw new Error("Esta moto ya fue marcada como recogida.");
  }

  const fechaRecogida = new Date().toISOString();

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
  } else {
    const { data: moroso } = await supabase
      .from("morosos")
      .select("id")
      .eq("user_moto_compra_id", compra.id)
      .order("fecha_ingreso", { ascending: false })
      .limit(1)
      .maybeSingle();

    const { error } = await supabase.from("motos_para_recoger").insert({
      user_moto_compra_id: compra.id,
      user_id: parsed.userId,
      moroso_id: moroso?.id ?? null,
      dias_atraso: dias,
      monto_adeudado: monto,
      estado: "recogida",
      fecha_recogida: fechaRecogida,
    });
    if (error) throw new Error(error.message);
  }

  await syncCompraEstadoFisicoRecogida(supabase, parsed.userId);

  const { data: existingGaraje } = await supabase
    .from("garaje_motos")
    .select("id")
    .eq("user_moto_compra_id", compra.id)
    .maybeSingle();
  const { data: recogerRow } = await supabase
    .from("motos_para_recoger")
    .select("id")
    .eq("user_moto_compra_id", compra.id)
    .eq("estado", "recogida")
    .order("fecha_recogida", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: compraDatos } = await supabase
    .from("user_moto_compra")
    .select("modelo, color, placa, referencia, chasis")
    .eq("id", compra.id)
    .maybeSingle();

  if (compraDatos) {
    const payload = {
      placa: compraDatos.placa,
      referencia:
        (compraDatos.referencia as string | null)?.trim() ||
        (compraDatos.chasis as string | null)?.trim() ||
        "sin-referencia",
      modelo: compraDatos.modelo as string,
      color: compraDatos.color as string,
      origen: "recuperacion" as const,
      condicion: "recuperada" as const,
      estado: "retenida" as const,
      actualidad: "recogida" as const,
      moto_para_recoger_id: recogerRow?.id ?? null,
      user_moto_compra_id: compra.id,
      notas: "Creada al marcar recogida (asignar ubicación en Motos).",
    };
    if (existingGaraje) {
      await supabase
        .from("garaje_motos")
        .update(payload)
        .eq("id", existingGaraje.id);
    } else {
      await supabase.from("garaje_motos").insert(payload);
    }
  }

  revalidatePath("/garaje");
  revalidatePath("/recogidas");
  revalidatePath("/clientes");
  revalidatePath("/inbox");
  revalidateClient(parsed.userId);
  return { ok: true };
}

const inactivarMotoSchema = z.object({
  userId: z.number().int().positive(),
});

/** Plazo de recuperación vencido → libera moto retenida para mantenimiento/reventa. */
export async function inactivarMotoCliente(
  input: z.infer<typeof inactivarMotoSchema>,
) {
  await requirePermiso("clientes.inactivar");

  const parsed = inactivarMotoSchema.parse(input);
  const supabase = await assertAdmin();

  const { data: compra, error: compraError } = await supabase
    .from("user_moto_compra")
    .select("id")
    .eq("user_id", parsed.userId)
    .eq("estado", "entregada")
    .maybeSingle();
  if (compraError) throw new Error(compraError.message);
  if (!compra) throw new Error("Compra entregada no encontrada.");

  const { data: garaje, error: garajeError } = await supabase
    .from("garaje_motos")
    .select("id, estado")
    .eq("user_moto_compra_id", compra.id)
    .eq("estado", "retenida")
    .maybeSingle();
  if (garajeError) throw new Error(garajeError.message);
  if (!garaje) {
    throw new Error(
      "No hay moto retenida en garaje para este cliente. Márcala como recogida primero.",
    );
  }

  const result = await liberarGarajeMotoParaVenta({ garajeMotoId: garaje.id });
  revalidatePath("/clientes");
  revalidateClient(parsed.userId);
  return result;
}

const vendidaEstadoFisicoSchema = z.object({
  compraId: z.string().uuid(),
  userId: z.number(),
  estadoFisico: z.enum([
    "activa",
    "recogida",
    "robada",
    "en_transito",
    "en_patio",
  ]),
});

/** @deprecated Usar registrarRecogida en /recogidas. En calle es solo lectura. */
export async function updateVendidaEstadoFisico(
  _input: z.infer<typeof vendidaEstadoFisicoSchema>,
) {
  throw new Error(
    "El estado físico se gestiona en Motos. Abre la moto por placa y cambia el estado.",
  );
}

function addStoragePath(
  bucket: string,
  paths: Set<string>,
  value: string | null | undefined,
) {
  const path = storagePathFromPublicUrl(bucket, value);
  if (path) paths.add(path);
}

async function removeStorageBucket(
  supabase: SupabaseClient,
  bucket: string,
  paths: Set<string>,
) {
  if (paths.size === 0) return;
  await supabase.storage.from(bucket).remove([...paths]);
}

const setClienteVigiladoSchema = z.object({
  userId: z.number().int().positive(),
  vigilado: z.boolean(),
  nota: z.string().optional(),
});

/** Marca o quita vigilancia constante; la nota es obligatoria al activar. */
export async function setClienteVigilado(
  input: z.infer<typeof setClienteVigiladoSchema>,
) {
  await requirePermiso("clientes.vigilado");

  const parsed = setClienteVigiladoSchema.parse(input);
  const supabase = await assertAdmin();

  const nota = (parsed.nota ?? "").trim();
  if (parsed.vigilado && !nota) {
    throw new Error("Indica el motivo de la vigilancia.");
  }

  const { data: existing, error: fetchError } = await supabase
    .from("users")
    .select("id, nota_vigilancia")
    .eq("id", parsed.userId)
    .maybeSingle();
  if (fetchError) throw new Error(fetchError.message);
  if (!existing) throw new Error("Cliente no encontrado.");

  const update: { vigilado: boolean; nota_vigilancia?: string | null } = {
    vigilado: parsed.vigilado,
  };
  if (parsed.vigilado) {
    update.nota_vigilancia = nota;
  }
  // Al quitar, conserva la última nota por si se reactiva.

  const { error } = await supabase
    .from("users")
    .update(update)
    .eq("id", parsed.userId);
  if (error) throw new Error(error.message);

  revalidatePath("/clientes");
  revalidateClient(parsed.userId);
  return { ok: true };
}

const setClienteSelloSchema = z.object({
  userId: z.number().int().positive(),
  sello: z.enum(["fiscalia", "transito"]),
});

/** Marca el sello Fiscalía o Tránsito en la tarjeta del cliente. */
export async function setClienteSello(
  input: z.infer<typeof setClienteSelloSchema>,
) {
  await requirePermiso("clientes.ver");

  const parsed = setClienteSelloSchema.parse(input);
  const supabase = await assertAdmin();
  const sello: ClienteSello = parsed.sello;

  const { data: existing, error: fetchError } = await supabase
    .from("users")
    .select("id")
    .eq("id", parsed.userId)
    .maybeSingle();
  if (fetchError) throw new Error(fetchError.message);
  if (!existing) throw new Error("Cliente no encontrado.");

  const { error } = await supabase
    .from("users")
    .update({ sello })
    .eq("id", parsed.userId);
  if (error) throw new Error(error.message);

  revalidatePath("/clientes");
  revalidateClient(parsed.userId);
  return { ok: true };
}

const activarClienteSchema = z.object({
  userId: z.number().int().positive(),
});

/**
 * Quita sellos (fiscalía/tránsito), reactiva contrato cancelado y
 * devuelve moto recogida a estado físico activa.
 */
export async function activarCliente(
  input: z.infer<typeof activarClienteSchema>,
) {
  await requirePermiso("clientes.ver");

  const parsed = activarClienteSchema.parse(input);
  const supabase = await assertAdmin();

  const { data: existing, error: fetchError } = await supabase
    .from("users")
    .select("id, sello")
    .eq("id", parsed.userId)
    .maybeSingle();
  if (fetchError) throw new Error(fetchError.message);
  if (!existing) throw new Error("Cliente no encontrado.");

  if (existing.sello) {
    const { error: selloError } = await supabase
      .from("users")
      .update({ sello: null })
      .eq("id", parsed.userId);
    if (selloError) throw new Error(selloError.message);
  }

  const { data: compras, error: comprasError } = await supabase
    .from("user_moto_compra")
    .select("id, estado, estado_fisico")
    .eq("user_id", parsed.userId)
    .order("seleccionado_at", { ascending: false });
  if (comprasError) throw new Error(comprasError.message);

  for (const compra of compras ?? []) {
    const patch: {
      estado?: "entregada";
      estado_fisico?: "activa";
    } = {};
    if (compra.estado === "cancelada") {
      patch.estado = "entregada";
    }
    if (compra.estado_fisico === "recogida" || compra.estado === "cancelada") {
      patch.estado_fisico = "activa";
    }
    if (Object.keys(patch).length > 0) {
      const { error } = await supabase
        .from("user_moto_compra")
        .update(patch)
        .eq("id", compra.id);
      if (error) throw new Error(error.message);
    }

    const { data: retenidas } = await supabase
      .from("garaje_motos")
      .select("id")
      .eq("user_moto_compra_id", compra.id)
      .eq("estado", "retenida");
    for (const retenida of retenidas ?? []) {
      const { error } = await supabase
        .from("garaje_motos")
        .update({
          estado: "devuelta",
          actualidad: "devuelta",
          parqueadero_id: null,
        })
        .eq("id", retenida.id);
      if (error) throw new Error(error.message);
    }

    const { error: recogError } = await supabase
      .from("motos_para_recoger")
      .update({
        estado: "cancelada",
        notas: "Cliente reactivado (activa).",
      })
      .eq("user_moto_compra_id", compra.id)
      .eq("estado", "recogida");
    if (recogError) throw new Error(recogError.message);
  }

  revalidatePath("/clientes");
  revalidatePath("/garaje");
  revalidatePath("/recogidas");
  revalidatePath("/inbox");
  revalidateClient(parsed.userId);
  return { ok: true };
}

export async function deleteClienteSinVisita(userId: number) {
  await requirePermiso("clientes.eliminar");

  const parsed = z.number().int().positive().parse(userId);
  const supabase = await assertAdmin();

  const { data: userRow, error: userFetchError } = await supabase
    .from("users")
    .select("id, status")
    .eq("id", parsed)
    .maybeSingle();
  if (userFetchError) throw new Error(mapDbError(userFetchError.message));
  if (!userRow) throw new Error("Cliente no encontrado.");
  if (userRow.status !== "normal") {
    throw new Error("Solo se pueden eliminar clientes.");
  }

  const [
    { data: docs },
    { data: contracts },
    { data: visitas },
    { data: pagos },
    { data: compras },
  ] = await Promise.all([
    supabase
      .from("users_documents")
      .select("document_front_url, document_back_url, selfie_url")
      .eq("user_id", parsed),
    supabase
      .from("digital_contracts")
      .select("signature_path, hoja_vida_pdf_path, contrato_pdf_path")
      .eq("user_id", parsed),
    supabase
      .from("visitas")
      .select("evidencia_fotos, evidencia_videos")
      .eq("user_id", parsed),
    supabase.from("pagos").select("comprobante_url").eq("user_id", parsed),
    supabase.from("user_moto_compra").select("id").eq("user_id", parsed),
  ]);

  const compraIds = (compras ?? []).map((row) => row.id as string);

  const userDocPaths = new Set<string>();
  for (const doc of docs ?? []) {
    for (const url of [
      doc.document_front_url,
      doc.document_back_url,
      doc.selfie_url,
    ]) {
      addStoragePath(STORAGE_BUCKETS.userDocuments, userDocPaths, url as string);
    }
  }

  const contractPaths = new Set<string>();
  for (const contract of contracts ?? []) {
    for (const path of [
      contract.signature_path,
      contract.hoja_vida_pdf_path,
      contract.contrato_pdf_path,
    ]) {
      if (path) contractPaths.add(path as string);
    }
  }

  const visitaPaths = new Set<string>();
  for (const visita of visitas ?? []) {
    for (const foto of (visita.evidencia_fotos as { url?: string }[]) ?? []) {
      addStoragePath(STORAGE_BUCKETS.visitaEvidencias, visitaPaths, foto.url);
    }
    for (const video of (visita.evidencia_videos as { url?: string }[]) ?? []) {
      addStoragePath(STORAGE_BUCKETS.visitaEvidencias, visitaPaths, video.url);
    }
  }

  const pagoPaths = new Set<string>();
  for (const pago of pagos ?? []) {
    addStoragePath(
      STORAGE_BUCKETS.pagosComprobantes,
      pagoPaths,
      pago.comprobante_url as string | null,
    );
  }

  const garajePaths = new Set<string>();
  if (compraIds.length > 0) {
    const { data: garajeRows } = await supabase
      .from("garaje_motos")
      .select("placa_foto_url")
      .in("user_moto_compra_id", compraIds);
    for (const row of garajeRows ?? []) {
      addStoragePath(
        STORAGE_BUCKETS.garajeImagenes,
        garajePaths,
        row.placa_foto_url as string | null,
      );
    }
    const { error: garajeError } = await supabase
      .from("garaje_motos")
      .delete()
      .in("user_moto_compra_id", compraIds);
    if (garajeError) throw new Error(mapDbError(garajeError.message));
  }

  const { error: contractsError } = await supabase
    .from("digital_contracts")
    .delete()
    .eq("user_id", parsed);
  if (contractsError) throw new Error(mapDbError(contractsError.message));

  const { error: docsError } = await supabase
    .from("users_documents")
    .delete()
    .eq("user_id", parsed);
  if (docsError) throw new Error(mapDbError(docsError.message));

  const relatedDeletes = await Promise.all([
    supabase.from("visitas").delete().eq("user_id", parsed),
    supabase.from("user_moto_compra").delete().eq("user_id", parsed),
    supabase.from("users_tracking").delete().eq("user_id", parsed),
    supabase.from("pipeline_events").delete().eq("user_id", parsed),
    supabase.from("solicitudes_taller").delete().eq("user_id", parsed),
    supabase.from("compra_productos_credito").delete().eq("user_id", parsed),
  ]);
  for (const { error } of relatedDeletes) {
    if (error) throw new Error(mapDbError(error.message));
  }

  const { data: deleted, error: userError } = await supabase
    .from("users")
    .delete()
    .eq("id", parsed)
    .select("id");
  if (userError) throw new Error(mapDbError(userError.message));
  if (!deleted?.length) throw new Error("Cliente no encontrado.");

  await removeStorageBucket(supabase, STORAGE_BUCKETS.userDocuments, userDocPaths);
  const { data: folderFiles } = await supabase.storage
    .from(STORAGE_BUCKETS.userDocuments)
    .list(String(parsed));
  if (folderFiles?.length) {
    await supabase.storage
      .from(STORAGE_BUCKETS.userDocuments)
      .remove(folderFiles.map((f) => `${parsed}/${f.name}`));
  }

  await removeStorageBucket(supabase, "contract-documents", contractPaths);
  await removeStorageBucket(supabase, STORAGE_BUCKETS.visitaEvidencias, visitaPaths);
  await removeStorageBucket(supabase, STORAGE_BUCKETS.pagosComprobantes, pagoPaths);
  await removeStorageBucket(supabase, STORAGE_BUCKETS.garajeImagenes, garajePaths);

  revalidatePath("/inbox");
  revalidatePath("/clientes");
  revalidatePath("/vendidas");
  revalidatePath("/garaje");
  revalidateClient(parsed);
  return { ok: true };
}

export async function deleteVendidaMoto(compraId: string, userId: number) {
  await requirePermiso("vendidas.borrar");

  const supabase = await assertAdmin();

  const { error: garajeError } = await supabase
    .from("garaje_motos")
    .delete()
    .eq("user_moto_compra_id", compraId);
  if (garajeError) throw new Error(mapDbError(garajeError.message));

  const { data, error } = await supabase
    .from("user_moto_compra")
    .delete()
    .eq("id", compraId)
    .select("id");
  if (error) throw new Error(mapDbError(error.message));
  if (!data?.length) throw new Error("Compra no encontrada.");

  revalidatePath("/vendidas");
  revalidatePath("/garaje");
  revalidatePath("/inbox");
  revalidateClient(userId);
  return { ok: true };
}

const productoCreditoSchema = z.object({
  id: z.number().optional(),
  nombre: z.string().min(1),
  descripcion: z.string().optional(),
  cuotaInicial: z.number().int().min(0),
  cuotaDiaria: z.number().int().positive(),
  plazoDias: z.number().int().positive(),
  imagenUrl: z.string().optional(),
  activo: z.boolean(),
  orden: z.number().int().min(0),
});

export async function saveProductoCredito(
  input: z.infer<typeof productoCreditoSchema>,
) {
  await requirePermiso("extras.editar");

  const parsed = productoCreditoSchema.parse(input);
  const supabase = await assertAdmin();
  const payload = {
    nombre: parsed.nombre.trim(),
    descripcion: parsed.descripcion?.trim() || null,
    cuota_inicial: parsed.cuotaInicial,
    cuota_diaria: parsed.cuotaDiaria,
    plazo_dias: parsed.plazoDias,
    imagen_url: parsed.imagenUrl?.trim() || null,
    activo: parsed.activo,
    orden: parsed.orden,
  };
  if (parsed.id) {
    const { error } = await supabase
      .from("productos_credito")
      .update(payload)
      .eq("id", parsed.id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await supabase.from("productos_credito").insert(payload);
    if (error) throw new Error(error.message);
  }
  revalidatePath("/productos-credito");
  return { ok: true };
}

export async function deleteProductoCredito(id: number) {
  await requirePermiso("extras.borrar");

  const supabase = await assertAdmin();
  return adminDelete(supabase, "productos_credito", id, "/productos-credito");
}

const addCompraProductoCreditoSchema = z.object({
  compraId: z.string().uuid(),
  userId: z.number().int().positive(),
  productoCreditoId: z.number().int().positive().optional(),
  inventarioProductoId: z.number().int().positive().optional(),
  ubicacion: z.enum(["Soluciones", "Bera", "Bodega"]).optional(),
  nombre: z.string().trim().min(1).optional(),
  cuotaInicial: z.number().int().min(0).optional(),
  cuotaDiaria: z.number().int().positive().optional(),
  plazoDias: z.number().int().positive().optional(),
  cantidad: z.number().int().positive().default(1),
  notas: z.string().trim().optional(),
});

export async function addCompraProductoCredito(
  input: z.infer<typeof addCompraProductoCreditoSchema>,
) {
  await requirePermiso("clientes.extras");

  const parsed = addCompraProductoCreditoSchema.parse(input);
  const supabase = await assertAdmin();

  const { data: compra, error: compraError } = await supabase
    .from("user_moto_compra")
    .select("id, user_id, estado")
    .eq("id", parsed.compraId)
    .single();

  if (compraError || !compra) throw new Error("Compra no encontrada.");
  if (
    compra.estado !== "pendiente_pago" &&
    compra.estado !== "entregada" &&
    compra.estado !== "saldada"
  ) {
    throw new Error("No se pueden agregar productos en este estado de compra.");
  }
  if (compra.estado === "cancelada") {
    throw new Error("La compra está cancelada.");
  }

  let nombre = parsed.nombre?.trim() ?? "";
  let cuotaInicial = parsed.cuotaInicial ?? 0;
  let cuotaDiaria = parsed.cuotaDiaria ?? 0;
  let plazoDias = parsed.plazoDias ?? 0;
  let productoCreditoId: number | null = parsed.productoCreditoId ?? null;
  let inventarioProductoId: number | null =
    parsed.inventarioProductoId ?? null;
  let ubicacion: string | null = parsed.ubicacion ?? null;
  let stockDescontado = false;

  if (!inventarioProductoId && !productoCreditoId && nombre) {
    const nombreKey = nombre.replace(/\s+/g, " ").replace(/[%_\\]/g, "");
    if (!nombreKey) {
      throw new Error("Indica el nombre del producto.");
    }
    const { data: exactos, error: exactError } = await supabase
      .from("inventario_productos")
      .select("id, nombre")
      .is("eliminado_at", null)
      .neq("activo", false)
      .ilike("nombre", nombreKey);
    if (exactError) throw new Error(exactError.message);
    if ((exactos?.length ?? 0) === 1) {
      inventarioProductoId = Number(exactos![0].id);
      nombre = String(exactos![0].nombre);
    } else if (nombreKey.length >= 4) {
      const { data: parecidos, error: parecidosError } = await supabase
        .from("inventario_productos")
        .select("id, nombre")
        .is("eliminado_at", null)
        .neq("activo", false)
        .ilike("nombre", `%${nombreKey}%`)
        .limit(6);
      if (parecidosError) throw new Error(parecidosError.message);
      if ((parecidos?.length ?? 0) === 1) {
        inventarioProductoId = Number(parecidos![0].id);
        nombre = String(parecidos![0].nombre);
      } else if ((parecidos?.length ?? 0) > 1) {
        const lista = parecidos!
          .slice(0, 4)
          .map((p) => String(p.nombre))
          .join(", ");
        throw new Error(
          `Ese nombre está en inventario (${lista}). Elige el producto para descontar el stock.`,
        );
      }
    }
  }

  if (inventarioProductoId && !ubicacion) {
    const { data: stockRows, error: stockListError } = await supabase
      .from("inventario_stock_ubicaciones")
      .select("ubicacion, cantidad")
      .eq("producto_id", inventarioProductoId);
    if (stockListError) throw new Error(stockListError.message);
    const orden = ["Soluciones", "Bera", "Bodega"] as const;
    ubicacion =
      orden.find((sede) => {
        const row = (stockRows ?? []).find((s) => s.ubicacion === sede);
        return row != null && Number(row.cantidad) >= parsed.cantidad;
      }) ?? null;
    if (!ubicacion) {
      throw new Error("No hay stock suficiente en ninguna sede.");
    }
  }

  if (inventarioProductoId) {
    const { data: inv, error: invError } = await supabase
      .from("inventario_productos")
      .select("id, nombre, precio, activo, eliminado_at")
      .eq("id", inventarioProductoId)
      .maybeSingle();
    if (invError) throw new Error(invError.message);
    if (!inv || inv.eliminado_at || inv.activo === false) {
      throw new Error("El producto de inventario no está disponible.");
    }

    const { data: stockRow } = await supabase
      .from("inventario_stock_ubicaciones")
      .select("cantidad")
      .eq("producto_id", inventarioProductoId)
      .eq("ubicacion", ubicacion)
      .maybeSingle();

    let stockQty = stockRow ? Number(stockRow.cantidad) : 0;
    if (!stockRow) {
      const { data: legacy } = await supabase
        .from("inventario_productos")
        .select("stock, ubicacion")
        .eq("id", inventarioProductoId)
        .maybeSingle();
      if (legacy && String(legacy.ubicacion) === ubicacion) {
        stockQty = Number(legacy.stock) || 0;
      }
    }

    if (stockQty < parsed.cantidad) {
      throw new Error(
        `Stock insuficiente en ${ubicacion} (hay ${stockQty}).`,
      );
    }

    nombre = nombre || String(inv.nombre);
    inventarioProductoId = inv.id as number;

    const { error: stockError } = await supabase.rpc(
      "descontar_stock_ubicacion",
      {
        p_producto_id: inventarioProductoId,
        p_ubicacion: ubicacion,
        p_cantidad: parsed.cantidad,
      },
    );
    if (stockError) {
      throw new Error(
        `No se pudo descontar stock. ${stockError.message}`,
      );
    }
    stockDescontado = true;
  } else if (parsed.productoCreditoId) {
    const { data: catalogo, error: catError } = await supabase
      .from("productos_credito")
      .select("id, nombre, cuota_inicial, cuota_diaria, plazo_dias, activo")
      .eq("id", parsed.productoCreditoId)
      .maybeSingle();

    if (catError) throw new Error(catError.message);
    if (!catalogo || !catalogo.activo) {
      throw new Error("El producto del catálogo no está disponible.");
    }

    nombre = nombre || (catalogo.nombre as string);
    cuotaInicial = parsed.cuotaInicial ?? (catalogo.cuota_inicial as number);
    cuotaDiaria = parsed.cuotaDiaria ?? (catalogo.cuota_diaria as number);
    plazoDias =
      parsed.plazoDias ??
      (catalogo.plazo_dias != null ? Number(catalogo.plazo_dias) : 0);
    productoCreditoId = catalogo.id as number;
  }

  if (!nombre) throw new Error("Indica el nombre del producto.");
  if (cuotaDiaria <= 0) throw new Error("La cuota diaria debe ser mayor a cero.");
  if (plazoDias <= 0) {
    throw new Error("Indica por cuántos días se paga la cuota diaria.");
  }

  try {
    const { data: inserted, error: insertError } = await supabase
      .from("compra_productos_credito")
      .insert({
        user_moto_compra_id: parsed.compraId,
        user_id: parsed.userId,
        producto_credito_id: productoCreditoId,
        inventario_producto_id: inventarioProductoId,
        ubicacion,
        nombre,
        cuota_inicial_monto: cuotaInicial,
        cuota_diaria_monto: cuotaDiaria,
        plazo_dias: plazoDias,
        cantidad: parsed.cantidad,
        notas: parsed.notas?.trim() || null,
      })
      .select("id")
      .single();

    if (insertError || !inserted) throw new Error(insertError?.message ?? "No se pudo crear el producto.");

    await generateTarifasProductoCredito(supabase, {
      compraProductoCreditoId: inserted.id as string,
      userId: parsed.userId,
      plazoDias,
      montoPorDia: cuotaDiaria * parsed.cantidad,
    });
  } catch (err) {
    if (stockDescontado && inventarioProductoId && ubicacion) {
      await supabase.rpc("devolver_stock_ubicacion", {
        p_producto_id: inventarioProductoId,
        p_ubicacion: ubicacion,
        p_cantidad: parsed.cantidad,
      });
    }
    throw err instanceof Error ? err : new Error("No se pudo agregar el producto.");
  }

  revalidateClient(parsed.userId);
  revalidatePath("/inventario");
  return { ok: true as const, descontoStock: stockDescontado };
}

export async function removeCompraProductoCredito(
  itemId: string,
  userId: number,
) {
  await requirePermiso("clientes.extras");

  const supabase = await assertAdmin();

  const { data: item, error: fetchError } = await supabase
    .from("compra_productos_credito")
    .select(
      "id, user_moto_compra_id, inventario_producto_id, ubicacion, cantidad",
    )
    .eq("id", itemId)
    .single();

  if (fetchError || !item) throw new Error("Producto no encontrado.");

  const { data: compra } = await supabase
    .from("user_moto_compra")
    .select("estado")
    .eq("id", item.user_moto_compra_id)
    .single();

  if (
    compra?.estado !== "pendiente_pago" &&
    compra?.estado !== "entregada" &&
    compra?.estado !== "saldada"
  ) {
    throw new Error("No se puede quitar el producto en este estado.");
  }

  const { count: pagosCount } = await supabase
    .from("pagos")
    .select("id", { count: "exact", head: true })
    .eq("compra_producto_credito_id", itemId)
    .eq("estado", "confirmado");

  if ((pagosCount ?? 0) > 0) {
    throw new Error("No se puede quitar: ya hay pagos registrados.");
  }

  const { count: pagadasCount } = await supabase
    .from("tarifas_producto_credito")
    .select("id", { count: "exact", head: true })
    .eq("compra_producto_credito_id", itemId)
    .eq("estado", "pagada");

  if ((pagadasCount ?? 0) > 0) {
    throw new Error("No se puede quitar: el talonario ya tiene cuotas pagadas.");
  }

  await supabase
    .from("tarifas_producto_credito")
    .delete()
    .eq("compra_producto_credito_id", itemId);

  const { error } = await supabase
    .from("compra_productos_credito")
    .delete()
    .eq("id", itemId);

  if (error) throw new Error(error.message);

  if (item.inventario_producto_id && item.ubicacion) {
    const { error: stockError } = await supabase.rpc(
      "devolver_stock_ubicacion",
      {
        p_producto_id: item.inventario_producto_id,
        p_ubicacion: item.ubicacion,
        p_cantidad: item.cantidad,
      },
    );
    if (stockError) {
      throw new Error(
        `Producto quitado pero no se pudo devolver stock: ${stockError.message}`,
      );
    }
  }

  revalidateClient(userId);
  revalidatePath("/inventario");
  return { ok: true };
}

const setCompraProductoCreditoPlazoSchema = z.object({
  itemId: z.string().uuid(),
  userId: z.number().int().positive(),
  plazoDias: z.number().int().positive(),
});

export async function setCompraProductoCreditoPlazo(
  input: z.infer<typeof setCompraProductoCreditoPlazoSchema>,
) {
  await requirePermiso("clientes.extras");

  const parsed = setCompraProductoCreditoPlazoSchema.parse(input);
  const supabase = await assertAdmin();

  const { data: item, error: fetchError } = await supabase
    .from("compra_productos_credito")
    .select("id, user_id, cuota_diaria_monto, cantidad, plazo_dias")
    .eq("id", parsed.itemId)
    .maybeSingle();
  if (fetchError) throw new Error(fetchError.message);
  if (!item) throw new Error("Producto no encontrado.");

  const { count: pagadasCount } = await supabase
    .from("tarifas_producto_credito")
    .select("id", { count: "exact", head: true })
    .eq("compra_producto_credito_id", parsed.itemId)
    .neq("estado", "pendiente");

  if ((pagadasCount ?? 0) > 0) {
    throw new Error(
      "No se puede cambiar el plazo: ya hay cuotas del talonario aplicadas.",
    );
  }

  await supabase
    .from("tarifas_producto_credito")
    .delete()
    .eq("compra_producto_credito_id", parsed.itemId);

  const { error } = await supabase
    .from("compra_productos_credito")
    .update({ plazo_dias: parsed.plazoDias })
    .eq("id", parsed.itemId);
  if (error) throw new Error(error.message);

  await generateTarifasProductoCredito(supabase, {
    compraProductoCreditoId: parsed.itemId,
    userId: parsed.userId,
    plazoDias: parsed.plazoDias,
    montoPorDia:
      Number(item.cuota_diaria_monto) * Number(item.cantidad),
  });

  revalidateClient(parsed.userId);
  return { ok: true as const };
}

export type MotoDocumentoTipo = "tarjeta" | "soat" | "tecno";

const MOTO_DOC_META: Record<
  MotoDocumentoTipo,
  { column: "doc_tarjeta_propiedad_path" | "doc_soat_path" | "doc_tecno_path"; file: string }
> = {
  tarjeta: { column: "doc_tarjeta_propiedad_path", file: "tarjeta.pdf" },
  soat: { column: "doc_soat_path", file: "soat.pdf" },
  tecno: { column: "doc_tecno_path", file: "tecno.pdf" },
};

const MOTO_DOC_MAX_BYTES = 10 * 1024 * 1024;

export async function uploadMotoDocumento(formData: FormData) {
  await requirePermiso("clientes.hoja_vida");

  const supabase = await assertAdmin();
  const compraId = String(formData.get("compraId") ?? "");
  const userId = Number(formData.get("userId"));
  const tipo = String(formData.get("tipo") ?? "") as MotoDocumentoTipo;
  const file = formData.get("file");

  if (!compraId || !Number.isFinite(userId)) {
    throw new Error("Datos de compra inválidos.");
  }
  if (!(tipo in MOTO_DOC_META)) {
    throw new Error("Tipo de documento no válido.");
  }
  if (!(file instanceof File) || file.size === 0) {
    throw new Error("Selecciona un PDF.");
  }
  if (file.type !== "application/pdf") {
    throw new Error("Solo se aceptan archivos PDF.");
  }
  if (file.size > MOTO_DOC_MAX_BYTES) {
    throw new Error("El PDF no puede superar 10 MB.");
  }

  const { data: compra, error: fetchError } = await supabase
    .from("user_moto_compra")
    .select("id, user_id, estado")
    .eq("id", compraId)
    .eq("user_id", userId)
    .maybeSingle();

  if (fetchError || !compra) throw new Error("Compra no encontrada.");
  if (compra.estado !== "entregada" && compra.estado !== "saldada") {
    throw new Error("Solo se pueden subir documentos tras la entrega.");
  }

  const meta = MOTO_DOC_META[tipo];
  const path = `${compraId}/${meta.file}`;
  const bytes = Buffer.from(await file.arrayBuffer());

  const { error: uploadError } = await supabase.storage
    .from(STORAGE_BUCKETS.motoDocumentos)
    .upload(path, bytes, {
      contentType: "application/pdf",
      upsert: true,
    });

  if (uploadError) {
    throw new Error(`No se pudo subir el PDF: ${uploadError.message}`);
  }

  const { error: updateError } = await supabase
    .from("user_moto_compra")
    .update({ [meta.column]: path })
    .eq("id", compraId)
    .eq("user_id", userId);

  if (updateError) throw new Error(updateError.message);

  revalidateClient(userId);
  return { ok: true as const, path };
}

export async function getMotoDocumentoDownloadUrls(compraId: string, userId: number) {
  await requirePermiso("clientes.hoja_vida");

  const supabase = await assertAdmin();

  const { data: compra, error } = await supabase
    .from("user_moto_compra")
    .select(
      "id, user_id, estado, placa, doc_tarjeta_propiedad_path, doc_soat_path, doc_tecno_path",
    )
    .eq("id", compraId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !compra) throw new Error("Compra no encontrada.");
  if (compra.estado !== "entregada" && compra.estado !== "saldada") {
    throw new Error("Solo se pueden enviar documentos tras la entrega.");
  }

  const items: { tipo: MotoDocumentoTipo; label: string; filename: string; url: string }[] =
    [];
  const placa = (compra.placa ?? "moto").replace(/\s+/g, "");

  const candidates: { tipo: MotoDocumentoTipo; label: string; path: string | null }[] = [
    {
      tipo: "tarjeta",
      label: "Tarjeta de propiedad",
      path: compra.doc_tarjeta_propiedad_path,
    },
    { tipo: "soat", label: "SOAT", path: compra.doc_soat_path },
    { tipo: "tecno", label: "Tecnomecánica", path: compra.doc_tecno_path },
  ];

  for (const c of candidates) {
    if (!c.path) continue;
    const { data, error: signError } = await supabase.storage
      .from(STORAGE_BUCKETS.motoDocumentos)
      .createSignedUrl(c.path, 120);
    if (signError || !data?.signedUrl) {
      throw new Error(`No se pudo preparar ${c.label}: ${signError?.message ?? "sin URL"}`);
    }
    items.push({
      tipo: c.tipo,
      label: c.label,
      filename: `${c.tipo}-${placa}.pdf`,
      url: data.signedUrl,
    });
  }

  if (items.length === 0) {
    throw new Error("No hay documentos cargados para enviar.");
  }

  return {
    placa: compra.placa,
    items,
  };
}

const transferirTitularidadSchema = z.object({
  compraId: z.string().uuid(),
  fromUserId: z.number().int().positive(),
  toUserId: z.number().int().positive(),
  motivo: z.string().max(500).optional(),
});

const TITULARIDAD_USER_ID_TABLES = [
  "tarifas_pagadas",
  "pagos",
  "morosos",
  "motos_para_recoger",
  "congelamientos_cuotas",
  "compra_productos_credito",
  "solicitudes_taller",
] as const;

export async function transferirTitularidad(
  input: z.infer<typeof transferirTitularidadSchema>,
): Promise<{ ok: true; toUserId: number }> {
  await requirePermiso("clientes.titularidad");

  const session = await requireAdminSession();
  const supabase = createAdminClient();
  const parsed = transferirTitularidadSchema.parse(input);

  const { data: compra, error: compraError } = await supabase
    .from("user_moto_compra")
    .select("id, user_id, estado, admin_data")
    .eq("id", parsed.compraId)
    .maybeSingle();

  if (compraError) throw new Error(compraError.message);
  if (!compra || Number(compra.user_id) !== parsed.fromUserId) {
    throw new Error("Compra no encontrada para este cliente.");
  }

  const [{ data: fromUser }, { data: toUser }, { data: destCompra }] =
    await Promise.all([
      supabase
        .from("users")
        .select("id, user")
        .eq("id", parsed.fromUserId)
        .maybeSingle(),
      supabase
        .from("users")
        .select("id, user")
        .eq("id", parsed.toUserId)
        .maybeSingle(),
      supabase
        .from("user_moto_compra")
        .select("id")
        .eq("user_id", parsed.toUserId)
        .maybeSingle(),
    ]);

  assertCanTransferTitularidad({
    fromUserId: parsed.fromUserId,
    toUserId: parsed.toUserId,
    compraEstado: compra.estado as string,
    destinoTieneCompra: Boolean(destCompra),
    destinoExiste: Boolean(toUser),
  });

  if (!fromUser) throw new Error("Cliente origen no encontrado.");

  const adminData = appendTitularidadHistorial(
    (compra.admin_data as Record<string, unknown>) ?? {},
    {
      from_user_id: parsed.fromUserId,
      to_user_id: parsed.toUserId,
      from_user: String(fromUser.user),
      to_user: String(toUser!.user),
      motivo: parsed.motivo?.trim() || null,
      at: new Date().toISOString(),
      by: session.username ?? null,
    },
  );

  const { error: updateCompraError } = await supabase
    .from("user_moto_compra")
    .update({ user_id: parsed.toUserId, admin_data: adminData })
    .eq("id", parsed.compraId)
    .eq("user_id", parsed.fromUserId);

  if (updateCompraError) {
    if (updateCompraError.message.toLowerCase().includes("unique")) {
      throw new Error("El destino ya tiene una moto asignada.");
    }
    throw new Error(updateCompraError.message);
  }

  for (const table of TITULARIDAD_USER_ID_TABLES) {
    const { error } = await supabase
      .from(table)
      .update({ user_id: parsed.toUserId })
      .eq("user_moto_compra_id", parsed.compraId);
    if (error) throw new Error(`${table}: ${error.message}`);
  }

  revalidateClient(parsed.fromUserId);
  revalidateClient(parsed.toUserId);
  revalidatePath("/clientes");
  revalidatePath("/vendidas");
  revalidatePath("/inbox");

  return { ok: true, toUserId: parsed.toUserId };
}

const saveConductorInfoSchema = z.object({
  compraId: z.string().uuid(),
  userId: z.number().int().positive(),
  nombre: z.string().trim().min(2, "Nombre del conductor obligatorio."),
  cedula: z.string().trim().min(5, "Cédula del conductor obligatoria."),
  celular: z.string().trim().optional(),
  notas: z.string().trim().optional(),
});

/** Guarda datos de texto del conductor en admin_data (no borra docs ya subidos). */
export async function saveConductorInfo(
  input: z.infer<typeof saveConductorInfoSchema>,
) {
  await requirePermiso("clientes.conductor");

  const parsed = saveConductorInfoSchema.parse(input);
  const supabase = await assertAdmin();

  const { data: compra, error } = await supabase
    .from("user_moto_compra")
    .select("id, user_id, admin_data")
    .eq("id", parsed.compraId)
    .eq("user_id", parsed.userId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!compra) throw new Error("Compra no encontrada.");

  const prev = (compra.admin_data as Record<string, unknown> | null) ?? {};
  const prevConductor =
    prev.conductor && typeof prev.conductor === "object" && !Array.isArray(prev.conductor)
      ? (prev.conductor as Record<string, unknown>)
      : {};

  const admin_data = {
    ...prev,
    conductor: {
      ...prevConductor,
      nombre: parsed.nombre,
      cedula: parsed.cedula,
      celular: parsed.celular?.trim() || null,
      notas: parsed.notas?.trim() || null,
      cedula_url:
        typeof prevConductor.cedula_url === "string"
          ? prevConductor.cedula_url
          : null,
      foto_url:
        typeof prevConductor.foto_url === "string"
          ? prevConductor.foto_url
          : null,
      updated_at: new Date().toISOString(),
    },
  };

  const { error: updateError } = await supabase
    .from("user_moto_compra")
    .update({ admin_data })
    .eq("id", parsed.compraId)
    .eq("user_id", parsed.userId);

  if (updateError) throw new Error(updateError.message);

  revalidateClient(parsed.userId);
  revalidatePath("/clientes");
  return { ok: true as const };
}

const saveConductorDocumentoSchema = z.object({
  compraId: z.string().uuid(),
  userId: z.number().int().positive(),
  tipo: z.enum(["cedula", "foto"]),
  url: z.string().url(),
});

/** Adjunta URL pública de cédula o foto del conductor en admin_data. */
export async function saveConductorDocumento(
  input: z.infer<typeof saveConductorDocumentoSchema>,
) {
  await requirePermiso("clientes.conductor");

  const parsed = saveConductorDocumentoSchema.parse(input);
  const supabase = await assertAdmin();

  const { data: compra, error } = await supabase
    .from("user_moto_compra")
    .select("id, user_id, admin_data")
    .eq("id", parsed.compraId)
    .eq("user_id", parsed.userId)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!compra) throw new Error("Compra no encontrada.");

  const prev = (compra.admin_data as Record<string, unknown> | null) ?? {};
  const prevConductor =
    prev.conductor && typeof prev.conductor === "object" && !Array.isArray(prev.conductor)
      ? (prev.conductor as Record<string, unknown>)
      : {};

  const admin_data = {
    ...prev,
    conductor: {
      ...prevConductor,
      nombre:
        typeof prevConductor.nombre === "string" ? prevConductor.nombre : "",
      cedula:
        typeof prevConductor.cedula === "string" ? prevConductor.cedula : "",
      celular:
        typeof prevConductor.celular === "string"
          ? prevConductor.celular
          : null,
      notas:
        typeof prevConductor.notas === "string" ? prevConductor.notas : null,
      cedula_url:
        parsed.tipo === "cedula"
          ? parsed.url
          : typeof prevConductor.cedula_url === "string"
            ? prevConductor.cedula_url
            : null,
      foto_url:
        parsed.tipo === "foto"
          ? parsed.url
          : typeof prevConductor.foto_url === "string"
            ? prevConductor.foto_url
            : null,
      updated_at: new Date().toISOString(),
    },
  };

  const { error: updateError } = await supabase
    .from("user_moto_compra")
    .update({ admin_data })
    .eq("id", parsed.compraId)
    .eq("user_id", parsed.userId);

  if (updateError) throw new Error(updateError.message);

  revalidateClient(parsed.userId);
  revalidatePath("/clientes");
  return { ok: true as const };
}

