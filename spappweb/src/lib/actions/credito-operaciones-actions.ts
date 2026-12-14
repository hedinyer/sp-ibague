"use server";
import { requirePermiso } from "@/lib/auth/acceso";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdminSession } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { STORAGE_BUCKETS } from "@/lib/supabase/storage-buckets";
import {
  isReferenciaDuplicada,
  normalizeReferencia,
} from "@/lib/payments/referencia";
import { getStoragePublicUrl } from "@/lib/utils/storage-urls";
import type { MedioPagoAdmin } from "@/lib/pipeline/types";

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

const MEDIO_PAGO_ADMIN_VALUES = [
  "nequi_nicolas",
  "davivienda",
  "bancolombia",
  "efectivo",
  "datafono",
] as const;

function revalidateClient(userId: number) {
  revalidatePath("/inbox");
  revalidatePath("/caja");
  revalidatePath(`/clientes/${userId}`);
}

async function assertAdmin() {
  const session = await requireAdminSession();
  return {
    supabase: createAdminClient(),
    admin: session.username ?? "admin",
    userId: session.userId ?? null,
  };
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

async function assertReferenciaUnicaPorCliente(
  supabase: Awaited<ReturnType<typeof createAdminClient>>,
  userId: number,
  referencia: string,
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

  if (
    isReferenciaDuplicada(
      normalizada,
      (data ?? []).map((p) => p.referencia),
    )
  ) {
    throw new Error("Esa referencia ya está registrada para este cliente.");
  }
}

const congelarCuotasSchema = z.object({
  userId: z.number().int().positive(),
  compraId: z.string().uuid(),
  dias: z.number().int().min(1).max(365),
  observaciones: z.string().max(2000).optional(),
});

export async function congelarCuotas(
  input: z.infer<typeof congelarCuotasSchema>,
): Promise<{ cuotasAfectadas: number }> {
  await requirePermiso("clientes.congelar");

  const parsed = congelarCuotasSchema.parse(input);
  const { supabase, admin } = await assertAdmin();

  const { data, error } = await supabase.rpc("congelar_cuotas_compra", {
    p_compra_id: parsed.compraId,
    p_dias: parsed.dias,
    p_observaciones: parsed.observaciones ?? null,
    p_admin: admin,
  });

  if (error) throw new Error(error.message);

  revalidateClient(parsed.userId);
  return { cuotasAfectadas: Number(data) };
}

const refinanciarCreditoSchema = z.object({
  userId: z.number().int().positive(),
  compraId: z.string().uuid(),
  fechaRefinanciacion: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida."),
  dias: z.number().int().min(1).max(1095),
  cuotaDiaria: z.number().int().min(1),
});

export async function refinanciarCredito(
  input: z.infer<typeof refinanciarCreditoSchema>,
): Promise<{
  tarifasArchivadas: number;
  tarifasCreadas: number;
  periodos: number;
  montoPeriodo: number;
}> {
  await requirePermiso("clientes.refinanciar");

  const parsed = refinanciarCreditoSchema.parse(input);
  const { supabase, admin } = await assertAdmin();

  const { data: compra, error: compraError } = await supabase
    .from("user_moto_compra")
    .select("id, estado")
    .eq("id", parsed.compraId)
    .eq("user_id", parsed.userId)
    .maybeSingle();

  if (compraError) throw new Error(compraError.message);
  if (!compra) throw new Error("Compra no encontrada.");
  if (compra.estado !== "entregada") {
    throw new Error("Solo se puede refinanciar un crédito entregado.");
  }

  const { data, error } = await supabase.rpc("refinanciar_compra", {
    p_compra_id: parsed.compraId,
    p_fecha_refinanciacion: parsed.fechaRefinanciacion,
    p_dias: parsed.dias,
    p_cuota_diaria: parsed.cuotaDiaria,
    p_admin: admin,
  });

  if (error) throw new Error(error.message);

  const result = (data ?? {}) as {
    tarifasArchivadas?: number;
    tarifasBorradas?: number;
    tarifasCreadas?: number;
    periodos?: number;
    montoPeriodo?: number;
  };

  revalidateClient(parsed.userId);
  return {
    tarifasArchivadas: Number(
      result.tarifasArchivadas ?? result.tarifasBorradas ?? 0,
    ),
    tarifasCreadas: Number(result.tarifasCreadas ?? 0),
    periodos: Number(result.periodos ?? 0),
    montoPeriodo: Number(result.montoPeriodo ?? 0),
  };
}

export async function saldarCredito(
  formData: FormData,
): Promise<{ pagoId: string; confirmadoAt: string }> {
  await requirePermiso("clientes.saldar");

  const userId = Number(formData.get("userId"));
  const compraId = String(formData.get("compraId"));
  const monto = Number(formData.get("monto"));
  const medioPagoAdmin = String(
    formData.get("medioPagoAdmin"),
  ) as MedioPagoAdmin;
  const referenciaRaw = formData.get("referencia")
    ? String(formData.get("referencia"))
    : "";
  const notas = formData.get("notas") ? String(formData.get("notas")) : undefined;
  const fechaComprobante = formData.get("fechaComprobante")
    ? String(formData.get("fechaComprobante"))
    : undefined;

  if (!Number.isFinite(userId) || userId <= 0) {
    throw new Error("Cliente inválido.");
  }
  if (!compraId) throw new Error("Compra inválida.");
  if (!Number.isFinite(monto) || monto <= 0) {
    throw new Error("Ingresa un monto válido.");
  }
  if (!MEDIO_PAGO_ADMIN_VALUES.includes(medioPagoAdmin)) {
    throw new Error("Medio de pago inválido.");
  }

  const presencial = isPresencialMedio(medioPagoAdmin);
  const file = optionalImageFile(formData.get("file"));

  if (!file && !presencial) {
    throw new Error("Sube el comprobante de pago.");
  }

  let referencia = referenciaRaw.trim();
  if (presencial) {
    referencia = resolveReferenciaPresencial(medioPagoAdmin, referencia);
  }
  if (!referencia) {
    throw new Error("Ingresa la referencia.");
  }

  const { supabase, admin, userId: adminUserId } = await assertAdmin();
  await assertReferenciaUnicaPorCliente(supabase, userId, referencia);

  let comprobanteUrl: string | null = null;
  if (file) {
    const path = `${userId}/${compraId}/${Date.now()}.${extensionFor(file.type)}`;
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

  let fechaIso: string | null = null;
  if (fechaComprobante?.trim()) {
    const d = new Date(fechaComprobante);
    if (Number.isNaN(d.getTime())) {
      throw new Error("Fecha inválida.");
    }
    fechaIso = d.toISOString();
  } else if (presencial) {
    fechaIso = new Date().toISOString();
  }

  const { data: pagoId, error } = await supabase.rpc("saldar_credito_compra", {
    p_compra_id: compraId,
    p_user_id: userId,
    p_monto: monto,
    p_medio_pago_admin: medioPagoAdmin,
    p_referencia: normalizeReferencia(referencia),
    p_comprobante_url: comprobanteUrl,
    p_notas_admin: notas?.trim() || null,
    p_confirmado_por: admin,
    p_fecha_comprobante: fechaIso,
  });

  if (error) throw new Error(error.message);
  if (!pagoId) throw new Error("No se registró el pago de liquidación.");

  const { registrarCajaCobroActor } = await import("@/lib/caja/caja-cobro-actor");
  await registrarCajaCobroActor({
    origen: "pago",
    ref: String(pagoId),
    userId: adminUserId,
    usuario: admin,
  });

  const confirmadoAt = fechaIso ?? new Date().toISOString();
  revalidateClient(userId);
  return { pagoId: String(pagoId), confirmadoAt };
}

const registrarMultaSchema = z.object({
  userId: z.number().int().positive(),
  compraId: z.string().uuid(),
  monto: z.number().int().positive(),
  motivo: z.string().trim().min(1).max(500),
});

export async function registrarMulta(
  input: z.infer<typeof registrarMultaSchema>,
): Promise<{ tarifaId: string }> {
  await requirePermiso("clientes.multas");

  const parsed = registrarMultaSchema.parse(input);
  const { supabase, admin } = await assertAdmin();

  const { data: compra, error: compraError } = await supabase
    .from("user_moto_compra")
    .select("id, user_id, estado")
    .eq("id", parsed.compraId)
    .eq("user_id", parsed.userId)
    .maybeSingle();

  if (compraError) throw new Error(compraError.message);
  if (!compra) throw new Error("Compra no encontrada.");
  if (compra.estado !== "entregada") {
    throw new Error("Solo se pueden agregar multas a créditos entregados.");
  }

  const { data: maxRow, error: maxError } = await supabase
    .from("tarifas_pagadas")
    .select("numero_periodo")
    .eq("user_moto_compra_id", parsed.compraId)
    .order("numero_periodo", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (maxError) throw new Error(maxError.message);

  const nextPeriodo = (maxRow?.numero_periodo ?? 0) + 1;
  const hoyBogota = new Date().toLocaleDateString("en-CA", {
    timeZone: "America/Bogota",
  });

  const { data: tarifa, error } = await supabase
    .from("tarifas_pagadas")
    .insert({
      user_moto_compra_id: parsed.compraId,
      user_id: parsed.userId,
      numero_periodo: nextPeriodo,
      fecha_vencimiento: hoyBogota,
      monto_esperado: parsed.monto,
      monto_pagado: null,
      estado: "vencida",
      tipo: "multa",
      motivo: parsed.motivo.trim(),
      notas: null,
      confirmada_por: admin,
    })
    .select("id")
    .single();

  if (error) throw new Error(error.message);
  if (!tarifa?.id) throw new Error("No se pudo registrar la multa.");

  revalidateClient(parsed.userId);
  return { tarifaId: tarifa.id };
}

const anularMultaSchema = z.object({
  userId: z.number().int().positive(),
  tarifaId: z.string().uuid(),
});

export async function anularMulta(
  input: z.infer<typeof anularMultaSchema>,
): Promise<{ ok: true }> {
  await requirePermiso("clientes.multas");

  const parsed = anularMultaSchema.parse(input);
  const { supabase } = await assertAdmin();

  const { data: tarifa, error: fetchError } = await supabase
    .from("tarifas_pagadas")
    .select("id, user_id, tipo, estado")
    .eq("id", parsed.tarifaId)
    .eq("user_id", parsed.userId)
    .maybeSingle();

  if (fetchError) throw new Error(fetchError.message);
  if (!tarifa) throw new Error("Multa no encontrada.");
  if (tarifa.tipo !== "multa") {
    throw new Error("Solo se pueden anular filas de tipo multa.");
  }
  if (tarifa.estado === "pagada") {
    throw new Error("No se puede anular una multa ya pagada.");
  }

  const { error } = await supabase
    .from("tarifas_pagadas")
    .delete()
    .eq("id", parsed.tarifaId)
    .eq("tipo", "multa");

  if (error) throw new Error(error.message);

  revalidateClient(parsed.userId);
  return { ok: true };
}
