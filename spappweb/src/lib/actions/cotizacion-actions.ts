"use server";

import { requirePermiso } from "@/lib/auth/acceso";
import { requireAdminSession } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  cotizacionVencida,
  hoyBogotaISO,
  sumarDiasISO,
} from "@/lib/cotizacion/format";
import { z } from "zod";

/**
 * Cotizaciones guardadas del mostrador.
 *
 * El consecutivo (COT-000123) lo asigna la base. Una cotización se puede cobrar
 * una sola vez: al venderla queda ligada a la venta y deja de estar vigente.
 */

const itemSchema = z.object({
  productoId: z.number().int().positive().nullable().optional(),
  tipo: z.enum(["producto", "servicio", "mano_obra"]).default("producto"),
  sku: z.string().trim().optional(),
  nombre: z.string().trim().min(1, "El ítem necesita nombre."),
  cantidad: z.number().int().positive(),
  precioUnitario: z.number().int().nonnegative(),
});

const guardarSchema = z
  .object({
    id: z.string().uuid().optional(),
    clienteNombre: z.string().trim().optional(),
    clienteCelular: z.string().trim().optional(),
    clienteCedula: z.string().trim().optional(),
    clientePlaca: z.string().trim().optional(),
    clienteModelo: z.string().trim().optional(),
    mensajeCierre: z.string().trim().optional(),
    vigenciaDias: z.number().int().positive().max(365).default(5),
    items: z.array(itemSchema).min(1, "Agrega al menos un ítem."),
  })
  .superRefine((data, ctx) => {
    data.items.forEach((item, index) => {
      if (item.tipo === "producto" && !item.productoId) {
        ctx.addIssue({
          code: "custom",
          message: "Ese repuesto no viene del inventario; búscalo otra vez.",
          path: ["items", index, "nombre"],
        });
      }
    });
  });

export type CotizacionItemTipo = "producto" | "servicio" | "mano_obra";

export interface CotizacionItemRow {
  id: string;
  productoId: number | null;
  tipo: CotizacionItemTipo;
  sku: string | null;
  nombre: string;
  cantidad: number;
  precioUnitario: number;
  subtotal: number;
}

export interface CotizacionRow {
  id: string;
  consecutivo: number;
  clienteNombre: string;
  clienteCelular: string | null;
  clienteCedula: string | null;
  clientePlaca: string | null;
  clienteModelo: string | null;
  mensajeCierre: string | null;
  vigenciaDias: number;
  /** YYYY-MM-DD */
  vigenciaHasta: string;
  total: number;
  estado: "vigente" | "vendida";
  ventaProductoId: string | null;
  createdAt: string;
  items: CotizacionItemRow[];
}

const COTIZACION_SELECT =
  "id, consecutivo, cliente_nombre, cliente_celular, cliente_cedula, cliente_placa, cliente_modelo, mensaje_cierre, vigencia_dias, vigencia_hasta, total, estado, venta_producto_id, created_at, cotizacion_items(id, producto_id, tipo, sku, nombre, cantidad, precio_unitario, subtotal, orden)";

function toItemRow(raw: Record<string, unknown>): CotizacionItemRow {
  const tipoRaw = String(raw.tipo ?? "producto");
  const tipo: CotizacionItemTipo =
    tipoRaw === "servicio" || tipoRaw === "mano_obra" ? tipoRaw : "producto";
  return {
    id: String(raw.id),
    productoId: raw.producto_id == null ? null : Number(raw.producto_id),
    tipo,
    sku: raw.sku ? String(raw.sku) : null,
    nombre: String(raw.nombre),
    cantidad: Number(raw.cantidad),
    precioUnitario: Number(raw.precio_unitario),
    subtotal: Number(raw.subtotal),
  };
}

function toCotizacionRow(raw: Record<string, unknown>): CotizacionRow {
  const itemsRaw =
    (raw.cotizacion_items as Record<string, unknown>[] | null) ?? [];
  const items = [...itemsRaw]
    .sort((a, b) => Number(a.orden ?? 0) - Number(b.orden ?? 0))
    .map(toItemRow);
  return {
    id: String(raw.id),
    consecutivo: Number(raw.consecutivo ?? 0),
    clienteNombre: String(raw.cliente_nombre ?? "Cliente"),
    clienteCelular: raw.cliente_celular ? String(raw.cliente_celular) : null,
    clienteCedula: raw.cliente_cedula ? String(raw.cliente_cedula) : null,
    clientePlaca: raw.cliente_placa ? String(raw.cliente_placa) : null,
    clienteModelo: raw.cliente_modelo ? String(raw.cliente_modelo) : null,
    mensajeCierre: raw.mensaje_cierre ? String(raw.mensaje_cierre) : null,
    vigenciaDias: Number(raw.vigencia_dias ?? 5),
    vigenciaHasta: String(raw.vigencia_hasta ?? "").slice(0, 10),
    total: Number(raw.total ?? 0),
    estado: String(raw.estado ?? "vigente") === "vendida" ? "vendida" : "vigente",
    ventaProductoId: raw.venta_producto_id
      ? String(raw.venta_producto_id)
      : null,
    createdAt: String(raw.created_at),
    items,
  };
}

/** Guarda o actualiza una cotización y devuelve la fila con su número. */
export async function saveCotizacion(
  input: z.input<typeof guardarSchema>,
): Promise<CotizacionRow> {
  await requirePermiso("cotizacion.ver");
  await requireAdminSession();

  const parsed = guardarSchema.parse(input);
  const supabase = createAdminClient();

  const total = parsed.items.reduce(
    (sum, item) => sum + item.precioUnitario * item.cantidad,
    0,
  );
  const hoy = hoyBogotaISO();
  const cabecera = {
    cliente_nombre: parsed.clienteNombre?.trim() || "Cliente",
    cliente_celular: parsed.clienteCelular?.trim() || null,
    cliente_cedula: parsed.clienteCedula?.trim() || null,
    cliente_placa: parsed.clientePlaca?.trim().toUpperCase() || null,
    cliente_modelo: parsed.clienteModelo?.trim() || null,
    mensaje_cierre: parsed.mensajeCierre?.trim() || null,
    vigencia_dias: parsed.vigenciaDias,
    vigencia_hasta: sumarDiasISO(hoy, parsed.vigenciaDias),
    total,
  };

  const itemRows = parsed.items.map((item, index) => ({
    producto_id: item.tipo === "producto" ? item.productoId ?? null : null,
    tipo: item.tipo,
    sku: item.sku?.trim() || null,
    nombre: item.nombre,
    cantidad: item.cantidad,
    precio_unitario: item.precioUnitario,
    subtotal: item.precioUnitario * item.cantidad,
    orden: index,
  }));

  let cotizacionId = parsed.id ?? "";

  if (cotizacionId) {
    // Solo se corrige mientras siga vigente y sin vender.
    const { data: actual, error: actualError } = await supabase
      .from("cotizaciones")
      .select("id, estado, vigencia_hasta")
      .eq("id", cotizacionId)
      .maybeSingle();
    if (actualError) throw new Error(actualError.message);
    if (!actual) throw new Error("Cotización no encontrada.");
    if (String(actual.estado) === "vendida") {
      throw new Error("Esa cotización ya se vendió; no se puede modificar.");
    }
    if (cotizacionVencida(String(actual.vigencia_hasta), hoy)) {
      throw new Error("Esa cotización venció; crea una nueva.");
    }

    const { data: actualizado, error: updateError } = await supabase
      .from("cotizaciones")
      .update(cabecera)
      .eq("id", cotizacionId)
      .eq("estado", "vigente")
      .select("id");
    if (updateError) throw new Error(updateError.message);
    if (!actualizado || actualizado.length === 0) {
      throw new Error(
        "Esa cotización acaba de venderse en otra caja; ya no se puede editar.",
      );
    }

    const { error: deleteError } = await supabase
      .from("cotizacion_items")
      .delete()
      .eq("cotizacion_id", cotizacionId);
    if (deleteError) throw new Error(deleteError.message);
  } else {
    const { data: created, error: insertError } = await supabase
      .from("cotizaciones")
      .insert(cabecera)
      .select("id")
      .single();
    if (insertError || !created) {
      throw new Error(insertError?.message ?? "No se pudo guardar la cotización.");
    }
    cotizacionId = String(created.id);
  }

  const { error: itemsError } = await supabase
    .from("cotizacion_items")
    .insert(itemRows.map((row) => ({ ...row, cotizacion_id: cotizacionId })));
  if (itemsError) throw new Error(itemsError.message);

  const { data: full, error: fullError } = await supabase
    .from("cotizaciones")
    .select(COTIZACION_SELECT)
    .eq("id", cotizacionId)
    .single();
  if (fullError || !full) {
    throw new Error(fullError?.message ?? "No se pudo leer la cotización.");
  }
  return toCotizacionRow(full as Record<string, unknown>);
}

/** Cotización lista para cargar en Vender. */
export async function getCotizacionById(id: string): Promise<CotizacionRow> {
  await requirePermiso(["cotizacion.ver", "venta.ver"]);
  await requireAdminSession();

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("cotizaciones")
    .select(COTIZACION_SELECT)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Cotización no encontrada.");
  return toCotizacionRow(data as Record<string, unknown>);
}

function soloDigitos(value: string): string {
  return value.replace(/\D/g, "");
}

/**
 * Historial: busca por serie (42 / COT-000042), placa, nombre, cédula o
 * celular. Sin texto devuelve las más recientes.
 */
export async function listCotizaciones(
  q = "",
  limit = 80,
): Promise<CotizacionRow[]> {
  await requirePermiso(["cotizacion.ver", "venta.ver"]);
  await requireAdminSession();

  const supabase = createAdminClient();
  const texto = q.trim();

  let query = supabase
    .from("cotizaciones")
    .select(COTIZACION_SELECT)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (texto) {
    const digitos = soloDigitos(texto);
    const safe = texto.replace(/[%_,()\\]/g, " ").trim();
    const filtros: string[] = [];
    if (safe) {
      const pattern = `%${safe}%`;
      filtros.push(`cliente_nombre.ilike.${pattern}`);
      filtros.push(`cliente_placa.ilike.${pattern}`);
      filtros.push(`cliente_cedula.ilike.${pattern}`);
      filtros.push(`cliente_celular.ilike.${pattern}`);
    }
    // "COT-000042" o "42": búsqueda por número de serie.
    if (digitos && digitos.length <= 9) {
      filtros.push(`consecutivo.eq.${Number(digitos)}`);
    }
    if (filtros.length === 0) return [];
    query = query.or(filtros.join(","));
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map(toCotizacionRow);
}
