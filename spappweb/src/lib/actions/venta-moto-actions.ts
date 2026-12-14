"use server";
import { requirePermiso } from "@/lib/auth/acceso";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdminSession } from "@/lib/auth/session";
import { isEfectivoFisico } from "@/lib/caja/caja-medios";
import { createAdminClient } from "@/lib/supabase/admin";
import { recargoDatafonoParaMedio } from "@/lib/payments/recargo-datafono";
import { parsePagoMixtoMoto } from "@/lib/caja/pago-mixto-moto";
import {
  VENTA_MEDIO_PAGO_VALUES,
  type VentaMedioPago,
} from "@/lib/venta/medios-pago";
import {
  CONTADO_TIPO_DOC,
  type ContadoClienteMatch,
  type ContadoTipoDocumento,
  contadoClienteKey,
  toContadoTipoDocumento,
} from "@/lib/venta-contado/contado-cliente";

const clienteExtraSchema = {
  clienteTipoDocumento: z.enum(CONTADO_TIPO_DOC, {
    error: "Selecciona el tipo de documento.",
  }),
  clienteDireccion: z
    .string()
    .trim()
    .min(1, "Dirección de residencia obligatoria"),
  clienteCorreo: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().trim().email("Correo electrónico inválido").optional(),
  ),
  clienteFotoUrl: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().url("URL de foto inválida").optional(),
  ),
};

const ventaMotoSchema = z.object({
  bikeId: z.number().int().positive("Selecciona una moto del catálogo."),
  modelo: z.string().trim().min(1, "Modelo obligatorio"),
  color: z.string().trim().min(1, "Color obligatorio"),
  clienteNombre: z.string().trim().min(1, "Nombre del cliente obligatorio"),
  clienteCedula: z.string().trim().min(5, "Documento inválido"),
  clienteCelular: z.string().trim().min(10, "Celular inválido"),
  ...clienteExtraSchema,
  chasis: z.string().trim().optional(),
  cuotaInicial: z.number().int().nonnegative().optional(),
  valorVenta: z.number().int().positive().optional(),
  montoPagado: z.number().int().nonnegative().optional(),
  medioPago: z
    .enum(["efectivo", "nequi", "davivienda", "bancolombia", "datafono"])
    .default("efectivo"),
  notas: z.string().trim().optional(),
}).superRefine((data, ctx) => {
  const pagado = data.montoPagado ?? 0;
  if (pagado > 0 && !data.valorVenta) {
    ctx.addIssue({
      code: "custom",
      message: "Indica el valor total de la venta.",
      path: ["valorVenta"],
    });
  }
  if (data.valorVenta != null && pagado > data.valorVenta) {
    ctx.addIssue({
      code: "custom",
      message: "El pago no puede superar el valor de venta.",
      path: ["montoPagado"],
    });
  }
});

export type VentaMotoInput = z.infer<typeof ventaMotoSchema>;

export interface VentaMotoRow {
  id: string;
  bikeId: number | null;
  modelo: string;
  color: string;
  placa: string | null;
  chasis: string | null;
  clienteNombre: string;
  clienteCedula: string;
  clienteCelular: string;
  clienteTipoDocumento: ContadoTipoDocumento | null;
  clienteDireccion: string | null;
  clienteCorreo: string | null;
  clienteFotoUrl: string | null;
  cuotaInicial: number | null;
  valorVenta: number | null;
  montoPagado: number;
  medioPago: "efectivo" | "nequi" | "davivienda" | "bancolombia" | "datafono";
  /** Recargo 5% Datáfono; no forma parte del abono. */
  recargoDatafono: number;
  notas: string | null;
  createdAt: string;
  entregadaAt: string | null;
  selfieUrl?: string | null;
  motoImagenUrl?: string | null;
}

function toRow(raw: Record<string, unknown>): VentaMotoRow {
  const bike = raw.bike_table as
    | { imagen_url?: string | null }
    | { imagen_url?: string | null }[]
    | null
    | undefined;
  const bikeOne = Array.isArray(bike) ? bike[0] : bike;

  const tipoRaw = raw.cliente_tipo_documento
    ? String(raw.cliente_tipo_documento)
    : null;
  const clienteTipoDocumento = CONTADO_TIPO_DOC.includes(
    tipoRaw as ContadoTipoDocumento,
  )
    ? (tipoRaw as ContadoTipoDocumento)
    : null;

  return {
    id: String(raw.id),
    bikeId: raw.bike_id != null ? Number(raw.bike_id) : null,
    modelo: String(raw.modelo),
    color: String(raw.color),
    placa: raw.placa ? String(raw.placa) : null,
    chasis: raw.chasis ? String(raw.chasis) : null,
    clienteNombre: String(raw.cliente_nombre),
    clienteCedula: String(raw.cliente_cedula),
    clienteCelular: String(raw.cliente_celular),
    clienteTipoDocumento,
    clienteDireccion: raw.cliente_direccion
      ? String(raw.cliente_direccion)
      : null,
    clienteCorreo: raw.cliente_correo ? String(raw.cliente_correo) : null,
    clienteFotoUrl: raw.cliente_foto_url
      ? String(raw.cliente_foto_url)
      : null,
    cuotaInicial: raw.cuota_inicial != null ? Number(raw.cuota_inicial) : null,
    valorVenta: raw.valor_venta != null ? Number(raw.valor_venta) : null,
    montoPagado: Number(raw.monto_pagado ?? 0),
    medioPago: (() => {
      const m = String(raw.medio_pago ?? "efectivo");
      if (
        m === "efectivo" ||
        m === "nequi" ||
        m === "davivienda" ||
        m === "bancolombia" ||
        m === "datafono"
      ) {
        return m;
      }
      return "efectivo";
    })(),
    recargoDatafono: Number(raw.recargo_datafono ?? 0) || 0,
    notas: raw.notas ? String(raw.notas) : null,
    createdAt: String(raw.created_at),
    entregadaAt: raw.entregada_at ? String(raw.entregada_at) : null,
    selfieUrl: raw.cliente_foto_url
      ? String(raw.cliente_foto_url)
      : raw.selfieUrl != null
        ? String(raw.selfieUrl)
        : null,
    motoImagenUrl: bikeOne?.imagen_url ? String(bikeOne.imagen_url) : null,
  };
}

const VENTA_MOTO_SELECT =
  "id, bike_id, modelo, color, placa, chasis, cliente_nombre, cliente_cedula, cliente_celular, cliente_tipo_documento, cliente_direccion, cliente_correo, cliente_foto_url, cuota_inicial, valor_venta, monto_pagado, medio_pago, recargo_datafono, notas, created_at, entregada_at, bike_table(imagen_url)";

export async function saveVentaMoto(input: VentaMotoInput): Promise<VentaMotoRow> {
  await requirePermiso("contado.vender");

  const session = await requireAdminSession();
  const parsed = ventaMotoSchema.parse(input);
  const supabase = createAdminClient();

  const { data: bike, error: bikeError } = await supabase
    .from("bike_table")
    .select("id, stock, activo")
    .eq("id", parsed.bikeId)
    .maybeSingle();

  if (bikeError) throw new Error(bikeError.message);
  if (!bike?.activo) {
    throw new Error("La moto seleccionada no está disponible en catálogo.");
  }
  if (bike.stock <= 0) {
    throw new Error("La moto seleccionada no tiene stock.");
  }

  const montoPagado = parsed.montoPagado ?? 0;
  const recargoDatafono = recargoDatafonoParaMedio(
    parsed.medioPago,
    montoPagado,
  );

  const { data, error } = await supabase
    .from("ventas_moto")
    .insert({
      bike_id: parsed.bikeId,
      modelo: parsed.modelo,
      color: parsed.color,
      placa: null,
      chasis: parsed.chasis || null,
      cliente_nombre: parsed.clienteNombre,
      cliente_cedula: parsed.clienteCedula,
      cliente_celular: parsed.clienteCelular,
      cliente_tipo_documento: parsed.clienteTipoDocumento,
      cliente_direccion: parsed.clienteDireccion,
      cliente_correo: parsed.clienteCorreo ?? null,
      cliente_foto_url: parsed.clienteFotoUrl ?? null,
      cuota_inicial: parsed.cuotaInicial ?? null,
      valor_venta: parsed.valorVenta ?? null,
      monto_pagado: montoPagado,
      medio_pago: parsed.medioPago,
      recargo_datafono: recargoDatafono,
      notas: parsed.notas || null,
    })
    .select(VENTA_MOTO_SELECT)
    .single();

  if (error) {
    if (/medio_pago_check|bancolombia/i.test(error.message)) {
      throw new Error(
        "Bancolombia aún no está habilitado en la base de datos. Corre la migración de medios de pago.",
      );
    }
    throw new Error(error.message);
  }

  const { registrarCajaCobroActor } = await import("@/lib/caja/caja-cobro-actor");
  await registrarCajaCobroActor({
    origen: "venta_moto",
    ref: String(data.id),
    userId: session.userId ?? null,
    usuario: session.username?.trim() || null,
  });

  const { data: updatedBike, error: stockError } = await supabase
    .from("bike_table")
    .update({ stock: bike.stock - 1 })
    .eq("id", parsed.bikeId)
    .eq("stock", bike.stock)
    .select("id")
    .maybeSingle();

  if (stockError || !updatedBike) {
    await supabase.from("ventas_moto").delete().eq("id", data.id);
    throw new Error("No se pudo descontar el stock. Intenta de nuevo.");
  }

  revalidatePath("/inbox");
  revalidatePath("/venta-contado");
  revalidatePath("/catalogo");
  revalidatePath("/caja");
  return toRow(data as Record<string, unknown>);
}

export async function getVentasContado(): Promise<VentaMotoRow[]> {
  await requirePermiso("contado.ver");

  await requireAdminSession();
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("ventas_moto")
    .select(VENTA_MOTO_SELECT)
    .is("entregada_at", null)
    .order("created_at", { ascending: false })
    .limit(200);

  if (error) throw new Error(error.message);

  const rows = ((data ?? []) as Record<string, unknown>[]).map(toRow);
  const cedulas = [
    ...new Set(rows.map((r) => r.clienteCedula.trim()).filter(Boolean)),
  ];
  if (cedulas.length === 0) return rows;

  // ponytail: users.user suele ser la cédula; basta para selfie en mostrador
  const { data: users } = await supabase
    .from("users")
    .select("id, user, users_documents(selfie_url)")
    .in("user", cedulas);

  const selfieByCedula = new Map<string, string>();
  for (const u of users ?? []) {
    const docs = u.users_documents as
      | { selfie_url?: string | null }
      | { selfie_url?: string | null }[]
      | null;
    const doc = Array.isArray(docs) ? docs[0] : docs;
    if (doc?.selfie_url) {
      selfieByCedula.set(String(u.user), String(doc.selfie_url));
    }
  }

  return rows.map((row) => ({
    ...row,
    selfieUrl:
      row.clienteFotoUrl ??
      selfieByCedula.get(row.clienteCedula.trim()) ??
      null,
  }));
}

const abonoSchema = z.object({
  id: z.string().uuid(),
  monto: z.number().int().positive("El abono debe ser mayor a cero."),
  medioPago: z.enum(VENTA_MEDIO_PAGO_VALUES).default("efectivo"),
});

async function cajaAbiertaHoy(
  supabase: ReturnType<typeof createAdminClient>,
): Promise<{ id: string; openedAt: string } | null> {
  const fecha = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
  }).format(new Date());
  const { data, error } = await supabase
    .from("caja_sesiones")
    .select("id, opened_at, closed_at")
    .eq("fecha", fecha)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || data.closed_at) return null;
  return { id: String(data.id), openedAt: String(data.opened_at) };
}

export async function addAbonoVentaMoto(
  id: string,
  monto: number,
  medioPago: VentaMedioPago = "efectivo",
): Promise<VentaMotoRow> {
  await requirePermiso("contado.abonar");

  const session = await requireAdminSession();
  const parsed = abonoSchema.parse({ id, monto, medioPago });
  const supabase = createAdminClient();

  const { data: current, error: fetchError } = await supabase
    .from("ventas_moto")
    .select(VENTA_MOTO_SELECT)
    .eq("id", parsed.id)
    .single();

  if (fetchError || !current) {
    throw new Error(fetchError?.message ?? "Venta no encontrada.");
  }

  const row = toRow(current as Record<string, unknown>);
  if (row.valorVenta == null) {
    throw new Error("Esta venta no tiene precio definido.");
  }

  const nuevoPagado = row.montoPagado + parsed.monto;
  if (nuevoPagado > row.valorVenta) {
    const saldo = row.valorVenta - row.montoPagado;
    throw new Error(
      `El abono supera el saldo pendiente (${saldo.toLocaleString("es-CO")}).`,
    );
  }

  const recargoAbono = recargoDatafonoParaMedio(
    parsed.medioPago,
    parsed.monto,
  );
  const recargoPrevio = row.recargoDatafono;
  const nuevoRecargo = recargoPrevio + recargoAbono;
  const abonoNota = `Abono ${new Intl.DateTimeFormat("es-CO", { dateStyle: "short", timeStyle: "short", timeZone: "America/Bogota" }).format(new Date())}: $${parsed.monto.toLocaleString("es-CO")} · medio_pago=${parsed.medioPago}`;
  const notasPrevias = row.notas;
  const notas = notasPrevias ? `${notasPrevias}\n${abonoNota}` : abonoNota;

  // Igual que tienda: la caja solo mira created_at de la venta. Un abono en
  // efectivo de otro día se registra como entrada de la sesión abierta.
  // Si la venta ya trae "Pago mixto" con tramo efectivo, ese efectivo ya
  // entra al cuadre vía el split: no crear otra entrada "Abono moto".
  const caja = await cajaAbiertaHoy(supabase);
  const createdAt = new Date(row.createdAt).getTime();
  const ventaEnSesion =
    caja != null && createdAt >= new Date(caja.openedAt).getTime();
  const mixto = parsePagoMixtoMoto(row.notas);
  const ventaYaCuentaEfectivo =
    ventaEnSesion &&
    (isEfectivoFisico(row.medioPago) ||
      (mixto != null && mixto.efectivo > 0));
  const abonoEfectivo = isEfectivoFisico(parsed.medioPago);
  const registrarEntrada = abonoEfectivo && !ventaYaCuentaEfectivo;

  if (abonoEfectivo && !caja) {
    throw new Error("Abre la caja para registrar un abono en efectivo.");
  }

  const { data, error } = await supabase
    .from("ventas_moto")
    .update({
      monto_pagado: nuevoPagado,
      medio_pago: parsed.medioPago,
      recargo_datafono: nuevoRecargo,
      notas,
    })
    .eq("id", parsed.id)
    .select(VENTA_MOTO_SELECT)
    .single();

  if (error) {
    if (/medio_pago_check|bancolombia/i.test(error.message)) {
      throw new Error(
        "Bancolombia aún no está habilitado en la base de datos. Corre la migración de medios de pago.",
      );
    }
    throw new Error(error.message);
  }

  if (registrarEntrada && caja) {
    const nombre = row.clienteNombre.trim() || "cliente";
    const modelo = row.modelo.trim() || "Moto";
    const concepto = `Abono moto · ${modelo} · ${nombre}`.slice(0, 180);
    const { error: movError } = await supabase.from("caja_movimientos").insert({
      sesion_id: caja.id,
      tipo: "entrada",
      monto: parsed.monto,
      concepto,
      created_by: session.userId ?? null,
    });
    if (movError) {
      await supabase
        .from("ventas_moto")
        .update({
          monto_pagado: row.montoPagado,
          medio_pago: row.medioPago,
          recargo_datafono: recargoPrevio,
          notas: notasPrevias,
        })
        .eq("id", parsed.id);
      throw new Error(movError.message);
    }
  }

  revalidatePath("/inbox");
  revalidatePath("/venta-contado");
  revalidatePath("/caja");
  return toRow(data as Record<string, unknown>);
}

const placaSchema = z.object({
  id: z.string().uuid(),
  placa: z
    .string()
    .trim()
    .min(5, "Placa inválida.")
    .max(10, "Placa inválida.")
    .transform((s) => s.toUpperCase()),
});

const updateVentaMotoSchema = z
  .object({
    id: z.string().uuid(),
    clienteNombre: z.string().trim().min(1, "Nombre del cliente obligatorio"),
    clienteCedula: z.string().trim().min(5, "Documento inválido"),
    clienteCelular: z.string().trim().min(10, "Celular inválido"),
    ...clienteExtraSchema,
    chasis: z.string().trim().optional(),
    valorVenta: z.number().int().positive().optional(),
    montoPagado: z.number().int().nonnegative(),
    placa: z
      .string()
      .trim()
      .max(10, "Placa inválida.")
      .transform((s) => (s ? s.toUpperCase() : null)),
    notas: z.string().trim().optional(),
  })
  .superRefine((data, ctx) => {
    const pagado = data.montoPagado;
    if (pagado > 0 && !data.valorVenta) {
      ctx.addIssue({
        code: "custom",
        message: "Indica el valor total de la venta.",
        path: ["valorVenta"],
      });
    }
    if (data.valorVenta != null && pagado > data.valorVenta) {
      ctx.addIssue({
        code: "custom",
        message: "El pago no puede superar el valor de venta.",
        path: ["montoPagado"],
      });
    }
  });

export type UpdateVentaMotoInput = z.infer<typeof updateVentaMotoSchema>;

export async function updateVentaMoto(
  input: UpdateVentaMotoInput,
): Promise<VentaMotoRow> {
  await requirePermiso("contado.editar");

  await requireAdminSession();
  const parsed = updateVentaMotoSchema.parse(input);
  const supabase = createAdminClient();

  const { data: current, error: fetchError } = await supabase
    .from("ventas_moto")
    .select(VENTA_MOTO_SELECT)
    .eq("id", parsed.id)
    .single();

  if (fetchError || !current) {
    throw new Error(fetchError?.message ?? "Venta no encontrada.");
  }

  const medioActual = String(
    (current as { medio_pago?: string }).medio_pago ?? "efectivo",
  );
  const { data, error } = await supabase
    .from("ventas_moto")
    .update({
      cliente_nombre: parsed.clienteNombre,
      cliente_cedula: parsed.clienteCedula,
      cliente_celular: parsed.clienteCelular,
      cliente_tipo_documento: parsed.clienteTipoDocumento,
      cliente_direccion: parsed.clienteDireccion,
      cliente_correo: parsed.clienteCorreo ?? null,
      cliente_foto_url:
        parsed.clienteFotoUrl !== undefined
          ? (parsed.clienteFotoUrl ?? null)
          : ((current as { cliente_foto_url?: string | null }).cliente_foto_url ??
            null),
      chasis: parsed.chasis || null,
      valor_venta: parsed.valorVenta ?? null,
      monto_pagado: parsed.montoPagado,
      recargo_datafono: recargoDatafonoParaMedio(
        medioActual,
        parsed.montoPagado,
      ),
      placa: parsed.placa,
      notas: parsed.notas || null,
    })
    .eq("id", parsed.id)
    .select(VENTA_MOTO_SELECT)
    .single();

  if (error) throw new Error(error.message);

  revalidatePath("/inbox");
  revalidatePath("/venta-contado");
  revalidatePath("/caja");
  return toRow(data as Record<string, unknown>);
}

export async function setPlacaVentaMoto(
  id: string,
  placa: string,
): Promise<VentaMotoRow> {
  await requirePermiso("contado.entregar");

  await requireAdminSession();
  const parsed = placaSchema.parse({ id, placa });
  const supabase = createAdminClient();

  const { data, error } = await supabase
    .from("ventas_moto")
    .update({ placa: parsed.placa })
    .eq("id", parsed.id)
    .select(VENTA_MOTO_SELECT)
    .single();

  if (error) throw new Error(error.message);

  revalidatePath("/inbox");
  revalidatePath("/venta-contado");
  return toRow(data as Record<string, unknown>);
}

const marcarEntregadaSchema = z.object({
  id: z.string().uuid(),
});

export async function marcarEntregadaVentaMoto(
  id: string,
): Promise<VentaMotoRow> {
  await requirePermiso("contado.entregar");

  await requireAdminSession();
  const parsed = marcarEntregadaSchema.parse({ id });
  const supabase = createAdminClient();

  const { data: current, error: fetchError } = await supabase
    .from("ventas_moto")
    .select(VENTA_MOTO_SELECT)
    .eq("id", parsed.id)
    .single();

  if (fetchError || !current) {
    throw new Error(fetchError?.message ?? "Venta no encontrada.");
  }

  const row = toRow(current as Record<string, unknown>);
  if (row.entregadaAt) {
    throw new Error("Esta moto ya está marcada como entregada.");
  }

  const { data, error } = await supabase
    .from("ventas_moto")
    .update({ entregada_at: new Date().toISOString() })
    .eq("id", parsed.id)
    .is("entregada_at", null)
    .select(VENTA_MOTO_SELECT)
    .single();

  if (error) throw new Error(error.message);
  if (!data) throw new Error("No se pudo marcar como entregada.");

  // Contado entregado: si hay ficha de garaje por placa → vendida.
  const { estadoGarajeTrasVenta } = await import("@/lib/garaje/estado-por-venta");
  const estadoGaraje = estadoGarajeTrasVenta("contado");
  const placa = row.placa?.trim() || null;
  if (placa) {
    await supabase
      .from("garaje_motos")
      .update({ estado: estadoGaraje })
      .eq("placa", placa)
      .neq("estado", estadoGaraje);
    revalidatePath("/garaje");
  }

  revalidatePath("/inbox");
  revalidatePath("/venta-contado");
  revalidatePath("/historial-ventas");
  return toRow(data as Record<string, unknown>);
}

const CONTADO_CLIENTE_SELECT =
  "id, cliente_nombre, cliente_cedula, cliente_celular, cliente_tipo_documento, cliente_direccion, cliente_correo, cliente_foto_url, created_at";

function fillMatch(
  current: ContadoClienteMatch | undefined,
  next: ContadoClienteMatch,
): ContadoClienteMatch {
  if (!current) return next;
  const preferNext = next.origen === "contado" && current.origen !== "contado";
  const a = preferNext ? next : current;
  const b = preferNext ? current : next;
  return {
    ...a,
    clienteNombre: a.clienteNombre || b.clienteNombre,
    clienteCedula: a.clienteCedula || b.clienteCedula,
    clienteCelular: a.clienteCelular || b.clienteCelular,
    clienteDireccion: a.clienteDireccion || b.clienteDireccion,
    clienteCorreo: a.clienteCorreo || b.clienteCorreo,
    clienteFotoUrl: a.clienteFotoUrl || b.clienteFotoUrl,
  };
}

function matchFromContado(raw: Record<string, unknown>): ContadoClienteMatch | null {
  const clienteNombre = String(raw.cliente_nombre ?? "").trim();
  const clienteCedula = String(raw.cliente_cedula ?? "").trim();
  if (!clienteNombre && !clienteCedula) return null;
  return {
    id: `contado:${String(raw.id)}`,
    clienteNombre,
    clienteCedula,
    clienteCelular: String(raw.cliente_celular ?? "").trim(),
    clienteTipoDocumento: toContadoTipoDocumento(
      raw.cliente_tipo_documento ? String(raw.cliente_tipo_documento) : null,
    ),
    clienteDireccion: String(raw.cliente_direccion ?? "").trim(),
    clienteCorreo: String(raw.cliente_correo ?? "").trim(),
    clienteFotoUrl: raw.cliente_foto_url ? String(raw.cliente_foto_url) : null,
    origen: "contado",
  };
}

function matchFromHoja(
  userId: number,
  hoja: Record<string, unknown> | null | undefined,
  selfieUrl: string | null,
): ContadoClienteMatch | null {
  if (!hoja) return null;
  const clienteNombre = String(hoja.nombre_completo ?? "").trim();
  const clienteCedula = String(hoja.numero_identificacion ?? "").trim();
  if (!clienteNombre && !clienteCedula) return null;
  const calle = String(hoja.direccion ?? "").trim();
  const barrio = String(hoja.barrio ?? "").trim();
  return {
    id: `credito:${userId}`,
    clienteNombre,
    clienteCedula,
    clienteCelular: String(hoja.celular ?? "").trim(),
    clienteTipoDocumento: toContadoTipoDocumento(
      hoja.tipo_identificacion ? String(hoja.tipo_identificacion) : null,
    ),
    clienteDireccion: [calle, barrio].filter(Boolean).join(", "),
    clienteCorreo: String(hoja.correo ?? "").trim(),
    clienteFotoUrl: selfieUrl,
    origen: "credito",
  };
}

export async function searchContadoClientes(
  query: string,
): Promise<ContadoClienteMatch[]> {
  await requirePermiso("contado.ver");

  await requireAdminSession();
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const safe = trimmed.replace(/[%_\\,"()]/g, "").slice(0, 60);
  if (safe.length < 2) return [];

  const pattern = `%${safe}%`;
  const supabase = createAdminClient();
  const byKey = new Map<string, ContadoClienteMatch>();

  function addMatch(match: ContadoClienteMatch | null) {
    if (!match) return;
    const key = contadoClienteKey(match.clienteCedula, match.clienteNombre);
    if (!key) return;
    byKey.set(key, fillMatch(byKey.get(key), match));
  }

  const [
    { data: ventas },
    { data: byNombre },
    { data: byCedula },
    { data: byCelular },
    { data: byCorreo },
    { data: byDireccion },
    { data: byUser },
  ] = await Promise.all([
    supabase
      .from("ventas_moto")
      .select(CONTADO_CLIENTE_SELECT)
      .or(
        [
          `cliente_nombre.ilike."${pattern}"`,
          `cliente_cedula.ilike."${pattern}"`,
          `cliente_celular.ilike."${pattern}"`,
          `cliente_direccion.ilike."${pattern}"`,
          `cliente_correo.ilike."${pattern}"`,
        ].join(","),
      )
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("digital_contracts")
      .select("user_id, hoja_vida_data, created_at")
      .filter("hoja_vida_data->>nombre_completo", "ilike", pattern)
      .limit(15),
    supabase
      .from("digital_contracts")
      .select("user_id, hoja_vida_data, created_at")
      .filter("hoja_vida_data->>numero_identificacion", "ilike", pattern)
      .limit(15),
    supabase
      .from("digital_contracts")
      .select("user_id, hoja_vida_data, created_at")
      .filter("hoja_vida_data->>celular", "ilike", pattern)
      .limit(15),
    supabase
      .from("digital_contracts")
      .select("user_id, hoja_vida_data, created_at")
      .filter("hoja_vida_data->>correo", "ilike", pattern)
      .limit(15),
    supabase
      .from("digital_contracts")
      .select("user_id, hoja_vida_data, created_at")
      .filter("hoja_vida_data->>direccion", "ilike", pattern)
      .limit(15),
    supabase.from("users").select("id").ilike("user", pattern).limit(15),
  ]);

  for (const row of ventas ?? []) {
    addMatch(matchFromContado(row as Record<string, unknown>));
  }

  const userIds = new Set<number>();
  const latestHoja = new Map<number, Record<string, unknown>>();
  const latestAt = new Map<number, number>();

  for (const row of [
    ...(byNombre ?? []),
    ...(byCedula ?? []),
    ...(byCelular ?? []),
    ...(byCorreo ?? []),
    ...(byDireccion ?? []),
  ]) {
    const userId = Number(row.user_id);
    if (!Number.isFinite(userId)) continue;
    userIds.add(userId);
    const at = row.created_at ? new Date(String(row.created_at)).getTime() : 0;
    if ((latestAt.get(userId) ?? -1) < at) {
      latestAt.set(userId, at);
      latestHoja.set(
        userId,
        (row.hoja_vida_data as Record<string, unknown> | null) ?? {},
      );
    }
  }
  for (const row of byUser ?? []) {
    userIds.add(Number(row.id));
  }

  if (userIds.size > 0) {
    const { data: users } = await supabase
      .from("users")
      .select(
        "id, users_documents(selfie_url), digital_contracts(hoja_vida_data, created_at)",
      )
      .in("id", [...userIds]);

    for (const user of users ?? []) {
      const userId = Number(user.id);
      const docs = user.users_documents as
        | { selfie_url?: string | null }
        | { selfie_url?: string | null }[]
        | null;
      const doc = Array.isArray(docs) ? docs[0] : docs;
      const selfieUrl = doc?.selfie_url ? String(doc.selfie_url) : null;

      const contracts = Array.isArray(user.digital_contracts)
        ? user.digital_contracts
        : user.digital_contracts
          ? [user.digital_contracts]
          : [];
      const latest = [...contracts].sort(
        (a, b) =>
          new Date(String(b.created_at)).getTime() -
          new Date(String(a.created_at)).getTime(),
      )[0];
      const hoja =
        (latest?.hoja_vida_data as Record<string, unknown> | undefined) ??
        latestHoja.get(userId);

      addMatch(matchFromHoja(userId, hoja, selfieUrl));
    }
  }

  return [...byKey.values()].slice(0, 8);
}
