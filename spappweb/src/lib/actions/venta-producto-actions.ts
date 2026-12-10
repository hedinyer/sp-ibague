"use server";
import {
  getUbicacionesInventarioSesion,
  requirePermiso,
} from "@/lib/auth/acceso";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isEfectivoFisico } from "@/lib/caja/caja-medios";
import { motivoBloqueoAnularTique } from "@/lib/caja/anular-tique-sesion";
import { cotizacionVencida, numeroCotizacion } from "@/lib/cotizacion/format";
import { requireAdminSession } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { recargoDatafonoParaMedio } from "@/lib/payments/recargo-datafono";
import {
  VENTA_MEDIO_PAGO_VALUES,
  type VentaMedioPago,
} from "@/lib/venta/medios-pago";

const ventaProductoSchema = z
  .object({
    clienteNombre: z.string().trim().min(1, "Nombre del cliente obligatorio"),
    clienteCedula: z.string().trim().optional(),
    clienteCelular: z.string().trim().min(10, "Celular inválido"),
    montoPagado: z.number().int().nonnegative().optional(),
    medioPago: z.enum(VENTA_MEDIO_PAGO_VALUES).default("efectivo"),
    notas: z.string().trim().optional(),
    /** Cotización guardada que se está cobrando (si aplica). */
    cotizacionId: z.string().uuid().optional(),
    items: z
      .array(
        z.object({
          productoId: z.number().int().positive(),
          cantidad: z.number().int().positive(),
          ubicacion: z.enum(["Soluciones", "Bera", "Bodega"]).optional(),
          /** Precio especial de esta venta; no modifica inventario. */
          precioUnitario: z.number().int().nonnegative().optional(),
        }),
      )
      .default([]),
    manoObra: z
      .array(
        z.object({
          descripcion: z.string().trim().min(2, "Describe el trabajo"),
          cantidad: z.number().int().positive(),
          precioUnitario: z.number().int().nonnegative(),
          tipo: z.enum(["mano_obra", "servicio"]).optional(),
        }),
      )
      .default([]),
  })
  .superRefine((data, ctx) => {
    if (data.items.length === 0 && data.manoObra.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "Agrega un producto o mano de obra.",
        path: ["items"],
      });
    }
  });

export type VentaProductoInput = z.input<typeof ventaProductoSchema>;

export type VentaItemTipo = "producto" | "mano_obra" | "servicio";

export interface VentaProductoItemRow {
  id: string;
  productoId: number | null;
  sku: string;
  nombre: string;
  cantidad: number;
  precioUnitario: number;
  subtotal: number;
  ubicacion: "Soluciones" | "Bera" | "Bodega";
  tipo: VentaItemTipo;
}

export interface VentaProductoRow {
  id: string;
  /** Número de tique correlativo del POS (nunca se reutiliza). */
  consecutivo: number;
  /** Si la venta se anuló, cuándo y por qué. El consecutivo se conserva. */
  anuladaAt: string | null;
  anuladaPor: number | null;
  anulacionMotivo: string | null;
  clienteNombre: string;
  clienteCedula: string | null;
  clienteCelular: string;
  total: number;
  montoPagado: number;
  medioPago: VentaMedioPago;
  /** Recargo 5% Datáfono acumulado; no forma parte del abono. */
  recargoDatafono: number;
  notas: string | null;
  createdAt: string;
  items: VentaProductoItemRow[];
  /** Selfie del cliente renting (si se resolvió por placa/celular). */
  clienteSelfieUrl: string | null;
  /** Foto de catálogo de la moto asociada. */
  motoImagenUrl: string | null;
  motoPlaca: string | null;
  motoModelo: string | null;
  motoColor: string | null;
  /** Nombre real del cliente si clienteNombre era la placa. */
  clienteNombreReal: string | null;
}

interface ResolvedLine {
  productoId: number;
  sku: string;
  nombre: string;
  cantidad: number;
  precioUnitario: number;
  subtotal: number;
  stock: number;
  ubicacion: "Soluciones" | "Bera" | "Bodega";
}

const VENTA_PRODUCTO_SELECT =
  "id, consecutivo, anulada_at, anulada_por, anulacion_motivo, cliente_nombre, cliente_cedula, cliente_celular, total, monto_pagado, medio_pago, recargo_datafono, notas, created_at";

/** Anula un tique sin borrarlo: conserva el consecutivo y deja el motivo. */
async function anularVentaPorError(
  supabase: ReturnType<typeof createAdminClient>,
  ventaId: string,
  motivo: string,
): Promise<void> {
  await supabase
    .from("ventas_producto")
    .update({ anulada_at: new Date().toISOString(), anulacion_motivo: motivo })
    .eq("id", ventaId)
    .is("anulada_at", null);
}

function parseMedioPago(raw: unknown): VentaMedioPago {
  const v = String(raw ?? "efectivo");
  return (VENTA_MEDIO_PAGO_VALUES as readonly string[]).includes(v)
    ? (v as VentaMedioPago)
    : "efectivo";
}

function toItemRow(
  raw: Record<string, unknown>,
  producto: { sku: string; nombre: string },
): VentaProductoItemRow {
  const tipoRaw = String(raw.tipo ?? "producto");
  const tipo: VentaItemTipo =
    tipoRaw === "mano_obra" || tipoRaw === "servicio" ? tipoRaw : "producto";
  const descripcion =
    typeof raw.descripcion === "string" ? raw.descripcion.trim() : "";
  return {
    id: String(raw.id),
    productoId: raw.producto_id == null ? null : Number(raw.producto_id),
    sku: producto.sku,
    nombre: descripcion || producto.nombre,
    cantidad: Number(raw.cantidad),
    precioUnitario: Number(raw.precio_unitario),
    subtotal: Number(raw.subtotal),
    ubicacion: (String(raw.ubicacion || "Soluciones") as
      | "Soluciones"
      | "Bera"
      | "Bodega"),
    tipo,
  };
}

function toVentaRow(
  raw: Record<string, unknown>,
  items: VentaProductoItemRow[],
): VentaProductoRow {
  return {
    id: String(raw.id),
    consecutivo: Number(raw.consecutivo ?? 0),
    anuladaAt: raw.anulada_at ? String(raw.anulada_at) : null,
    anuladaPor: raw.anulada_por == null ? null : Number(raw.anulada_por),
    anulacionMotivo: raw.anulacion_motivo
      ? String(raw.anulacion_motivo)
      : null,
    clienteNombre: String(raw.cliente_nombre),
    clienteCedula: raw.cliente_cedula ? String(raw.cliente_cedula) : null,
    clienteCelular: String(raw.cliente_celular),
    total: Number(raw.total),
    montoPagado: Number(raw.monto_pagado ?? 0),
    medioPago: parseMedioPago(raw.medio_pago),
    recargoDatafono: Number(raw.recargo_datafono ?? 0) || 0,
    notas: raw.notas ? String(raw.notas) : null,
    createdAt: String(raw.created_at),
    items,
    clienteSelfieUrl: null,
    motoImagenUrl: null,
    motoPlaca: null,
    motoModelo: null,
    motoColor: null,
    clienteNombreReal: null,
  };
}

function normalizePlaca(value: string): string {
  return value.replace(/[\s-]/g, "").toUpperCase();
}

function looksLikePlaca(value: string): boolean {
  return /^[A-Z]{3}\d{2}[A-Z0-9]?$/i.test(normalizePlaca(value));
}

function normalizeCelular(value: string): string {
  return value.replace(/\D/g, "");
}

function hojaNombre(hoja: Record<string, unknown> | null | undefined): string | null {
  if (!hoja) return null;
  const completo = hoja.nombre_completo;
  if (typeof completo === "string" && completo.trim()) return completo.trim();
  const nombres = typeof hoja.nombres === "string" ? hoja.nombres.trim() : "";
  const apellidos = typeof hoja.apellidos === "string" ? hoja.apellidos.trim() : "";
  const joined = `${nombres} ${apellidos}`.trim();
  return joined || null;
}

async function enrichVentasConClienteMoto(
  supabase: ReturnType<typeof createAdminClient>,
  ventas: VentaProductoRow[],
): Promise<VentaProductoRow[]> {
  if (ventas.length === 0) return ventas;

  const plates = [
    ...new Set(
      ventas
        .map((v) => normalizePlaca(v.clienteNombre))
        .filter((p) => looksLikePlaca(p)),
    ),
  ];

  const { data: comprasRaw } = await supabase
    .from("user_moto_compra")
    .select("placa, modelo, color, user_id, bike_id, bike_table(imagen_url)")
    .in("estado", ["entregada", "saldada"])
    .not("placa", "is", null);

  const compraByPlaca = new Map<
    string,
    {
      placa: string;
      modelo: string;
      color: string;
      userId: number;
      motoImagenUrl: string | null;
    }
  >();

  for (const row of comprasRaw ?? []) {
    const placa = row.placa ? normalizePlaca(String(row.placa)) : "";
    if (!placa) continue;
    const bike = row.bike_table as { imagen_url?: string | null } | null;
    compraByPlaca.set(placa, {
      placa,
      modelo: String(row.modelo ?? ""),
      color: String(row.color ?? ""),
      userId: Number(row.user_id),
      motoImagenUrl: bike?.imagen_url ? String(bike.imagen_url) : null,
    });
  }

  type CompraMatch = {
    placa: string;
    modelo: string;
    color: string;
    userId: number;
    motoImagenUrl: string | null;
  };

  const compraByUserId = new Map<number, CompraMatch>();
  for (const c of compraByPlaca.values()) {
    if (!compraByUserId.has(c.userId)) compraByUserId.set(c.userId, c);
  }

  const userIds = new Set<number>();
  for (const plate of plates) {
    const c = compraByPlaca.get(plate);
    if (c) userIds.add(c.userId);
  }

  // También por celular cuando el nombre no es placa
  const celulares = [
    ...new Set(
      ventas
        .filter((v) => !looksLikePlaca(v.clienteNombre))
        .map((v) => normalizeCelular(v.clienteCelular))
        .filter((c) => c.length >= 10),
    ),
  ];

  const userIdByCelular = new Map<string, number>();
  if (celulares.length > 0) {
    const { data: visitas } = await supabase
      .from("visitas")
      .select("user_id, cliente_celular")
      .not("cliente_celular", "is", null)
      .limit(2000);
    for (const v of visitas ?? []) {
      const cel = normalizeCelular(String(v.cliente_celular ?? ""));
      if (celulares.includes(cel) && v.user_id != null) {
        userIdByCelular.set(cel, Number(v.user_id));
        userIds.add(Number(v.user_id));
      }
    }
  }

  const selfieByUser = new Map<number, string>();
  const nombreByUser = new Map<number, string>();
  if (userIds.size > 0) {
    const ids = [...userIds];
    const [{ data: docs }, { data: contracts }] = await Promise.all([
      supabase
        .from("users_documents")
        .select("user_id, selfie_url")
        .in("user_id", ids),
      supabase
        .from("digital_contracts")
        .select("user_id, hoja_vida_data")
        .in("user_id", ids)
        .eq("status", "firmado"),
    ]);
    for (const d of docs ?? []) {
      if (d.selfie_url) selfieByUser.set(Number(d.user_id), String(d.selfie_url));
    }
    for (const c of contracts ?? []) {
      const nombre = hojaNombre(c.hoja_vida_data as Record<string, unknown> | null);
      if (nombre) nombreByUser.set(Number(c.user_id), nombre);
    }
  }

  return ventas.map((venta) => {
    const placaKey = normalizePlaca(venta.clienteNombre);
    let match: CompraMatch | undefined = looksLikePlaca(placaKey)
      ? compraByPlaca.get(placaKey)
      : undefined;
    if (!match) {
      const uid = userIdByCelular.get(normalizeCelular(venta.clienteCelular));
      if (uid != null) match = compraByUserId.get(uid);
    }
    if (!match) return venta;

    return {
      ...venta,
      clienteSelfieUrl: selfieByUser.get(match.userId) ?? null,
      motoImagenUrl: match.motoImagenUrl,
      motoPlaca: match.placa,
      motoModelo: match.modelo || null,
      motoColor: match.color || null,
      clienteNombreReal: nombreByUser.get(match.userId) ?? null,
    };
  });
}

const VENTA_PRODUCTO_CON_ITEMS_SELECT =
  "id, consecutivo, anulada_at, anulada_por, anulacion_motivo, cliente_nombre, cliente_cedula, cliente_celular, total, monto_pagado, medio_pago, recargo_datafono, notas, created_at, venta_producto_items(id, producto_id, cantidad, precio_unitario, subtotal, ubicacion, tipo, descripcion, inventario_productos(sku, nombre))";

function mapVentaProductoConItems(
  raw: Record<string, unknown>,
): VentaProductoRow {
  const rawItems =
    (raw.venta_producto_items as Record<string, unknown>[] | null) ?? [];
  const items = rawItems.map((item) => {
    const prod = item.inventario_productos as
      | { sku?: string | null; nombre?: string | null }
      | null;
    const tipo = String(item.tipo ?? "producto");
    const skuFallback =
      tipo === "mano_obra" ? "MO" : tipo === "servicio" ? "SERV" : "—";
    return toItemRow(item, {
      sku: prod?.sku ? String(prod.sku) : skuFallback,
      nombre: prod?.nombre
        ? String(prod.nombre)
        : tipo === "producto"
          ? "Producto eliminado"
          : "Servicio",
    });
  });
  return toVentaRow(raw, items);
}

export async function listVentasProductoHistorial(
  limit = 200,
): Promise<VentaProductoRow[]> {
  await requirePermiso("historial_ventas.ver");

  await requireAdminSession();
  const supabase = createAdminClient();

  const { data, error } = await supabase
    .from("ventas_producto")
    .select(VENTA_PRODUCTO_CON_ITEMS_SELECT)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(error.message);

  const ventas = (data ?? []).map((raw) =>
    mapVentaProductoConItems(raw as Record<string, unknown>),
  );

  return enrichVentasConClienteMoto(supabase, ventas);
}

/** Una venta para reimprimir la tirilla (caja o historial). */
export async function getVentaProductoById(
  id: string,
): Promise<VentaProductoRow> {
  await requirePermiso(["caja.ver", "historial_ventas.ver", "venta.ver"]);
  await requireAdminSession();
  const supabase = createAdminClient();

  const { data, error } = await supabase
    .from("ventas_producto")
    .select(VENTA_PRODUCTO_CON_ITEMS_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) throw new Error("Venta no encontrada.");

  const [enriched] = await enrichVentasConClienteMoto(supabase, [
    mapVentaProductoConItems(data as Record<string, unknown>),
  ]);
  return enriched;
}

export async function saveVentaProducto(
  input: VentaProductoInput,
): Promise<VentaProductoRow> {
  await requirePermiso("venta.ver");

  const session = await requireAdminSession();
  const { getCajaSesionHoy } = await import("@/lib/actions/caja-actions");
  const caja = await getCajaSesionHoy();
  if (!caja?.abierta) {
    throw new Error("Abre la caja para cobrar.");
  }
  const parsed = ventaProductoSchema.parse(input);
  const manejadas = await getUbicacionesInventarioSesion();
  const supabase = createAdminClient();

  // Cotización guardada: mientras siga vigente se cobra el precio pactado.
  let cotizacion: {
    id: string;
    consecutivo: number;
    precios: Map<number, number>;
  } | null = null;
  if (parsed.cotizacionId) {
    const { data: cotRaw, error: cotError } = await supabase
      .from("cotizaciones")
      .select(
        "id, consecutivo, estado, vigencia_hasta, cotizacion_items(producto_id, precio_unitario)",
      )
      .eq("id", parsed.cotizacionId)
      .maybeSingle();
    if (cotError) throw new Error(cotError.message);
    if (!cotRaw) throw new Error("Cotización no encontrada.");
    if (String(cotRaw.estado) === "vendida") {
      throw new Error(
        "Esa cotización ya se vendió. Abre el historial para ver la venta.",
      );
    }
    const precios = new Map<number, number>();
    if (!cotizacionVencida(String(cotRaw.vigencia_hasta))) {
      const rows =
        (cotRaw.cotizacion_items as
          | { producto_id: number | null; precio_unitario: number }[]
          | null) ?? [];
      for (const row of rows) {
        if (row.producto_id != null) {
          precios.set(Number(row.producto_id), Number(row.precio_unitario));
        }
      }
    }
    cotizacion = {
      id: String(cotRaw.id),
      consecutivo: Number(cotRaw.consecutivo),
      precios,
    };
  }

  const lines: ResolvedLine[] = [];
  if (parsed.items.length > 0) {
    const ids = [...new Set(parsed.items.map((i) => i.productoId))];
    const { data: productos, error: prodError } = await supabase
      .from("inventario_productos")
      .select(
        "id, sku, nombre, precio, costo, stock, activo, inventario_stock_ubicaciones(ubicacion, cantidad)",
      )
      .in("id", ids);

    if (prodError) throw new Error(prodError.message);

    const byId = new Map(
      (productos ?? []).map((p) => [Number(p.id), p as Record<string, unknown>]),
    );

    type QtyKey = string;
    const qtyByKey = new Map<
      QtyKey,
      {
        productoId: number;
        ubicacion: "Soluciones" | "Bera" | "Bodega";
        cantidad: number;
        precioUnitario?: number;
      }
    >();
    for (const item of parsed.items) {
      const raw = byId.get(item.productoId);
      const stocks = Array.isArray(raw?.inventario_stock_ubicaciones)
        ? (raw!.inventario_stock_ubicaciones as {
            ubicacion: string;
            cantidad: number;
          }[])
        : [];
      let ubicacion = item.ubicacion;
      if (!ubicacion) {
        const preferidas =
          manejadas ?? (["Soluciones", "Bera", "Bodega"] as const);
        const prefer = preferidas
          .map((u) => stocks.find((s) => s.ubicacion === u && s.cantidad > 0))
          .find(Boolean);
        const any = stocks.find((s) => s.cantidad > 0);
        ubicacion =
          (prefer?.ubicacion as "Soluciones" | "Bera" | "Bodega" | undefined) ??
          (any?.ubicacion as "Soluciones" | "Bera" | "Bodega" | undefined) ??
          "Soluciones";
      }
      if (manejadas && !manejadas.includes(ubicacion)) {
        throw new Error("Solo puedes vender stock de tu punto de trabajo.");
      }
      const key = `${item.productoId}:${ubicacion}`;
      const prev = qtyByKey.get(key);
      if (prev) {
        prev.cantidad += item.cantidad;
        if (item.precioUnitario != null) {
          prev.precioUnitario = item.precioUnitario;
        }
      } else {
        qtyByKey.set(key, {
          productoId: item.productoId,
          ubicacion,
          cantidad: item.cantidad,
          precioUnitario: item.precioUnitario,
        });
      }
    }

    for (const {
      productoId,
      ubicacion,
      cantidad,
      precioUnitario: precioEspecial,
    } of qtyByKey.values()) {
      const raw = byId.get(productoId);
      if (!raw || !raw.activo) {
        throw new Error(`Producto #${productoId} no disponible.`);
      }
      const stocks = Array.isArray(raw.inventario_stock_ubicaciones)
        ? (raw.inventario_stock_ubicaciones as {
            ubicacion: string;
            cantidad: number;
          }[])
        : [];
      const stockUbi =
        stocks.find((s) => s.ubicacion === ubicacion)?.cantidad ??
        (raw.ubicacion === ubicacion ? Number(raw.stock) : 0);
      if (stockUbi < cantidad) {
        const label =
          ubicacion === "Soluciones" ? "Soluciones Pinilla" : ubicacion;
        throw new Error(
          `Stock insuficiente de ${String(raw.nombre)} en ${label} (disponible: ${stockUbi}).`,
        );
      }
      const precioInventario = Math.max(
        Number(raw.precio) || 0,
        Number(raw.costo) || 0,
      );
      // Precio especial de esta venta > cotización vigente > inventario.
      // Nunca escribe de vuelta al producto en inventario.
      const precioUnitario =
        precioEspecial ??
        cotizacion?.precios.get(productoId) ??
        precioInventario;
      lines.push({
        productoId,
        sku: String(raw.sku),
        nombre: String(raw.nombre),
        cantidad,
        precioUnitario,
        subtotal: precioUnitario * cantidad,
        stock: stockUbi,
        ubicacion,
      });
    }
  }

  const moLines = parsed.manoObra.map((item) => ({
    descripcion: item.descripcion,
    cantidad: item.cantidad,
    precioUnitario: item.precioUnitario,
    tipo: item.tipo === "servicio" ? ("servicio" as const) : ("mano_obra" as const),
    subtotal: item.cantidad * item.precioUnitario,
  }));

  const total =
    lines.reduce((sum, l) => sum + l.subtotal, 0) +
    moLines.reduce((sum, l) => sum + l.subtotal, 0);
  const montoPagado = parsed.montoPagado ?? total;
  if (montoPagado > total) {
    throw new Error("El pago no puede superar el total de la venta.");
  }

  // El número de cotización queda en la nota del tique para poder rastrearlo.
  const notasConCotizacion = cotizacion
    ? [`Cotización ${numeroCotizacion(cotizacion.consecutivo)}`, parsed.notas]
        .filter(Boolean)
        .join(" · ")
    : parsed.notas;

  const recargoDatafono = recargoDatafonoParaMedio(
    parsed.medioPago,
    montoPagado,
  );

  const { data: ventaRaw, error: ventaError } = await supabase
    .from("ventas_producto")
    .insert({
      cliente_nombre: parsed.clienteNombre,
      cliente_cedula: parsed.clienteCedula || null,
      cliente_celular: parsed.clienteCelular,
      total,
      monto_pagado: montoPagado,
      medio_pago: parsed.medioPago,
      recargo_datafono: recargoDatafono,
      notas: notasConCotizacion || null,
    })
    .select(VENTA_PRODUCTO_SELECT)
    .single();

  if (ventaError || !ventaRaw) throw new Error(ventaError?.message ?? "Error al guardar.");

  const ventaId = String(ventaRaw.id);

  const { registrarCajaCobroActor } = await import("@/lib/caja/caja-cobro-actor");
  await registrarCajaCobroActor({
    origen: "venta_producto",
    ref: ventaId,
    userId: session.userId ?? null,
    usuario: session.username?.trim() || null,
  });

  const insertRows = [
    ...lines.map((l) => ({
      venta_id: ventaId,
      producto_id: l.productoId,
      cantidad: l.cantidad,
      precio_unitario: l.precioUnitario,
      subtotal: l.subtotal,
      ubicacion: l.ubicacion,
      tipo: "producto" as const,
      descripcion: null as string | null,
    })),
    ...moLines.map((l) => ({
      venta_id: ventaId,
      producto_id: null as number | null,
      cantidad: l.cantidad,
      precio_unitario: l.precioUnitario,
      subtotal: l.subtotal,
      ubicacion: "Soluciones" as const,
      tipo: l.tipo,
      descripcion: l.descripcion,
    })),
  ];

  const { data: insertedItems, error: itemsError } = await supabase
    .from("venta_producto_items")
    .insert(insertRows)
    .select(
      "id, producto_id, cantidad, precio_unitario, subtotal, ubicacion, tipo, descripcion",
    );

  if (itemsError || !insertedItems) {
    await anularVentaPorError(
      supabase,
      ventaId,
      "Error del sistema al guardar ítems",
    );
    throw new Error(itemsError?.message ?? "Error al guardar ítems.");
  }

  const decremented: {
    productoId: number;
    ubicacion: "Soluciones" | "Bera" | "Bodega";
    cantidad: number;
  }[] = [];
  try {
    for (const line of lines) {
      const { error: stockError } = await supabase.rpc(
        "descontar_stock_ubicacion",
        {
          p_producto_id: line.productoId,
          p_ubicacion: line.ubicacion,
          p_cantidad: line.cantidad,
        },
      );
      if (stockError) {
        throw new Error(
          `No se pudo descontar stock de ${line.nombre}. ${stockError.message}`,
        );
      }
      decremented.push({
        productoId: line.productoId,
        ubicacion: line.ubicacion,
        cantidad: line.cantidad,
      });
    }
  } catch (err) {
    for (const d of [...decremented].reverse()) {
      await supabase.rpc("devolver_stock_ubicacion", {
        p_producto_id: d.productoId,
        p_cantidad: d.cantidad,
        p_ubicacion: d.ubicacion,
      });
    }
    await supabase.from("venta_producto_items").delete().eq("venta_id", ventaId);
    await anularVentaPorError(
      supabase,
      ventaId,
      "Error del sistema al descontar stock",
    );
    throw err instanceof Error ? err : new Error("No se pudo descontar stock.");
  }

  const itemRows = (insertedItems as Record<string, unknown>[]).map((raw) => {
    const tipo = String(raw.tipo ?? "producto");
    if (tipo === "mano_obra" || tipo === "servicio") {
      return toItemRow(raw, {
        sku: tipo === "servicio" ? "SERV" : "MO",
        nombre: tipo === "servicio" ? "Servicio" : "Mano de obra",
      });
    }
    const line = lines.find(
      (l) =>
        l.productoId === Number(raw.producto_id) &&
        l.ubicacion === String(raw.ubicacion),
    )!;
    return toItemRow(raw, { sku: line.sku, nombre: line.nombre });
  });

  if (cotizacion) {
    // Marca final de la cotización. Si otra caja la vendió mientras se cobraba,
    // se devuelve el stock y se anula este tique para no cobrar dos veces.
    const { data: marcada, error: marcaError } = await supabase
      .from("cotizaciones")
      .update({ estado: "vendida", venta_producto_id: ventaId })
      .eq("id", cotizacion.id)
      .eq("estado", "vigente")
      .select("id");

    if (marcaError || !marcada || marcada.length === 0) {
      for (const d of [...decremented].reverse()) {
        await supabase.rpc("devolver_stock_ubicacion", {
          p_producto_id: d.productoId,
          p_cantidad: d.cantidad,
          p_ubicacion: d.ubicacion,
        });
      }
      await supabase
        .from("venta_producto_items")
        .delete()
        .eq("venta_id", ventaId);
      await anularVentaPorError(
        supabase,
        ventaId,
        "La cotización ya se había vendido en otra caja",
      );
      throw new Error(
        marcaError?.message ??
          "Esa cotización ya se vendió en otra caja. Revisa el historial.",
      );
    }
  }

  revalidatePath("/inbox");
  revalidatePath("/inventario");
  revalidatePath("/venta");
  revalidatePath("/caja");
  revalidatePath("/historial-ventas");
  revalidatePath("/cotizacion");

  return toVentaRow(ventaRaw as Record<string, unknown>, itemRows);
}

const abonoVentaProductoSchema = z.object({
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

export async function addAbonoVentaProducto(
  id: string,
  monto: number,
  medioPago: VentaMedioPago = "efectivo",
): Promise<VentaProductoRow> {
  await requirePermiso("historial_ventas.abonar");

  const session = await requireAdminSession();
  const parsed = abonoVentaProductoSchema.parse({ id, monto, medioPago });
  const supabase = createAdminClient();

  const { data: current, error: fetchError } = await supabase
    .from("ventas_producto")
    .select(
      "id, consecutivo, anulada_at, anulada_por, anulacion_motivo, cliente_nombre, cliente_cedula, cliente_celular, total, monto_pagado, medio_pago, recargo_datafono, notas, created_at, venta_producto_items(id, producto_id, cantidad, precio_unitario, subtotal, ubicacion, tipo, descripcion, inventario_productos(sku, nombre))",
    )
    .eq("id", parsed.id)
    .single();

  if (fetchError || !current) {
    throw new Error(fetchError?.message ?? "Venta no encontrada.");
  }
  if (current.anulada_at) {
    throw new Error(
      `El tique ${String(current.consecutivo).padStart(6, "0")} está anulado: no acepta abonos.`,
    );
  }

  const total = Number(current.total);
  const montoPagado = Number(current.monto_pagado ?? 0);
  const saldo = Math.max(0, total - montoPagado);
  if (saldo <= 0) {
    throw new Error("Esta venta ya está pagada por completo.");
  }
  if (parsed.monto > saldo) {
    throw new Error(
      `El abono supera el saldo pendiente (${saldo.toLocaleString("es-CO")}).`,
    );
  }

  const nuevoPagado = montoPagado + parsed.monto;
  const recargoAbono = recargoDatafonoParaMedio(
    parsed.medioPago,
    parsed.monto,
  );
  const recargoPrevio = Number(current.recargo_datafono ?? 0) || 0;
  const nuevoRecargo = recargoPrevio + recargoAbono;
  const abonoNota = `Abono ${new Intl.DateTimeFormat("es-CO", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Bogota",
  }).format(new Date())}: $${parsed.monto.toLocaleString("es-CO")} · medio_pago=${parsed.medioPago}`;
  const notasPrevias = current.notas ? String(current.notas) : null;
  const notas = notasPrevias ? `${notasPrevias}\n${abonoNota}` : abonoNota;

  // ponytail: no hay tabla de abonos ni medio en caja_movimientos. Las entradas
  // manuales suman todas al efectivo del día (registrarMovimientoCaja). El cuadre
  // de ventas_producto solo mira created_at de la sesión y el medio de la venta.
  // Por eso un abono en efectivo de otro día (o de una venta que no cuenta como
  // efectivo) se inserta como entrada. Queda fuera, a propósito:
  // - abono no efectivo: no entra a nequi/davivienda (esos buckets salen de `pagos`);
  // - abono no efectivo sobre una venta en efectivo de esta misma sesión: el
  //   monto_pagado completo sigue contando como efectivo del medio original.
  const caja = await cajaAbiertaHoy(supabase);
  const createdAt = new Date(String(current.created_at)).getTime();
  const ventaEnSesion =
    caja != null && createdAt >= new Date(caja.openedAt).getTime();
  const ventaYaCuentaEfectivo =
    ventaEnSesion && isEfectivoFisico(parseMedioPago(current.medio_pago));
  const abonoEfectivo = isEfectivoFisico(parsed.medioPago);
  const registrarEntrada = abonoEfectivo && !ventaYaCuentaEfectivo;

  if (abonoEfectivo && !caja) {
    throw new Error("Abre la caja para registrar un abono en efectivo.");
  }

  const { data: updated, error: updateError } = await supabase
    .from("ventas_producto")
    .update({
      monto_pagado: nuevoPagado,
      recargo_datafono: nuevoRecargo,
      notas,
    })
    .eq("id", parsed.id)
    .is("anulada_at", null)
    .select(VENTA_PRODUCTO_SELECT)
    .single();

  if (updateError || !updated) {
    throw new Error(
      updateError?.message ??
        "No se pudo registrar el abono: la venta pudo haber sido anulada.",
    );
  }

  if (registrarEntrada && caja) {
    const nombre = String(current.cliente_nombre || "cliente").trim() || "cliente";
    const { error: movError } = await supabase.from("caja_movimientos").insert({
      sesion_id: caja.id,
      tipo: "entrada",
      monto: parsed.monto,
      concepto: `Abono tienda · ${nombre}`.slice(0, 180),
      created_by: session.userId ?? null,
    });
    if (movError) {
      await supabase
        .from("ventas_producto")
        .update({
          monto_pagado: montoPagado,
          recargo_datafono: recargoPrevio,
          notas: notasPrevias,
        })
        .eq("id", parsed.id);
      throw new Error(movError.message);
    }
  }

  const rawItems =
    (current.venta_producto_items as Record<string, unknown>[] | null) ?? [];
  const items = rawItems.map((item) => {
    const prod = item.inventario_productos as
      | { sku?: string | null; nombre?: string | null }
      | null;
    const tipo = String(item.tipo ?? "producto");
    return toItemRow(item, {
      sku: prod?.sku
        ? String(prod.sku)
        : tipo === "mano_obra"
          ? "MO"
          : tipo === "servicio"
            ? "SERV"
            : "—",
      nombre: prod?.nombre
        ? String(prod.nombre)
        : tipo === "producto"
          ? "Producto eliminado"
          : "Servicio",
    });
  });

  const [enriched] = await enrichVentasConClienteMoto(supabase, [
    toVentaRow(updated as Record<string, unknown>, items),
  ]);

  revalidatePath("/historial-ventas");
  revalidatePath("/caja");
  revalidatePath("/inbox");

  return enriched;
}

const anularVentaSchema = z.object({
  id: z.string().uuid(),
  motivo: z
    .string()
    .trim()
    .min(5, "Explica el motivo de la anulación (mínimo 5 caracteres)."),
});

/**
 * Anula un tique del POS. El registro se conserva con su consecutivo, así el
 * rango del turno sigue sin huecos y la anulación queda justificada.
 */
export async function anularVentaProducto(
  input: z.infer<typeof anularVentaSchema>,
): Promise<VentaProductoRow> {
  await requirePermiso("historial_ventas.anular");

  const session = await requireAdminSession();
  const parsed = anularVentaSchema.parse(input);
  const supabase = createAdminClient();

  const { data: current, error: fetchError } = await supabase
    .from("ventas_producto")
    .select(
      "id, consecutivo, anulada_at, monto_pagado, notas, cliente_nombre, cliente_cedula, cliente_celular, total, medio_pago, created_at, venta_producto_items(id, producto_id, cantidad, precio_unitario, subtotal, ubicacion, tipo, descripcion, inventario_productos(sku, nombre))",
    )
    .eq("id", parsed.id)
    .single();

  if (fetchError || !current) {
    throw new Error(fetchError?.message ?? "Venta no encontrada.");
  }

  const tique = String(current.consecutivo).padStart(6, "0");
  if (current.anulada_at) {
    throw new Error(`El tique ${tique} ya está anulado.`);
  }

  // La sesión dueña es la más reciente con opened_at <= created_at del tique.
  // No usar la caja de "hoy": si ayer no se cerró, el tique sigue anulable
  // aunque hoy ya hayan abierto otra sesión.
  const { data: sesionRaw, error: sesionError } = await supabase
    .from("caja_sesiones")
    .select("id, opened_at, closed_at")
    .lte("opened_at", String(current.created_at))
    .order("opened_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (sesionError) throw new Error(sesionError.message);

  const bloqueo = motivoBloqueoAnularTique({
    tique,
    sesionDueña: sesionRaw
      ? {
          openedAt: String(sesionRaw.opened_at),
          closedAt: sesionRaw.closed_at
            ? String(sesionRaw.closed_at)
            : null,
        }
      : null,
  });
  if (bloqueo) throw new Error(bloqueo);

  // Un abono ya cobrado (y quizá metido a la caja) no se puede deshacer anulando
  // el tique: primero hay que reintegrar el dinero.
  if (
    current.notas &&
    /(^|\n)Abono \d/.test(String(current.notas))
  ) {
    throw new Error(
      `El tique ${tique} tiene abonos registrados: reintegra el dinero antes de anularlo.`,
    );
  }

  const itemRowsRaw = (current.venta_producto_items ?? []) as Record<
    string,
    unknown
  >[];

  // Anular + devolver stock en una sola transacción: si algo falla no queda a
  // medias (el inventario no se descuadra).
  const { error: rpcError } = await supabase.rpc("pos_anular_tique", {
    p_venta_id: parsed.id,
    p_usuario: session.userId ?? null,
    p_motivo: parsed.motivo,
  });
  if (rpcError) throw new Error(rpcError.message);

  const { data: anulada } = await supabase
    .from("ventas_producto")
    .select(VENTA_PRODUCTO_SELECT)
    .eq("id", parsed.id)
    .single();

  const itemRows = itemRowsRaw.map((item) => {
    const prod = item.inventario_productos as
      | { sku?: string | null; nombre?: string | null }
      | null;
    const tipo = String(item.tipo ?? "producto");
    return toItemRow(item, {
      sku: prod?.sku
        ? String(prod.sku)
        : tipo === "mano_obra"
          ? "MO"
          : tipo === "servicio"
            ? "SERV"
            : "—",
      nombre: prod?.nombre
        ? String(prod.nombre)
        : tipo === "producto"
          ? "Producto eliminado"
          : "Servicio",
    });
  });

  revalidatePath("/historial-ventas");
  revalidatePath("/inventario");
  revalidatePath("/caja");
  revalidatePath("/inbox");
  revalidatePath("/venta");

  return toVentaRow(
    (anulada ?? current) as Record<string, unknown>,
    itemRows,
  );
}
