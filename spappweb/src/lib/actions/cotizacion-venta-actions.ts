"use server";

import { requirePermiso } from "@/lib/auth/acceso";
import { requireAdminSession } from "@/lib/auth/session";
import { getCotizacionById } from "@/lib/actions/cotizacion-actions";
import { getProductosByIds } from "@/lib/pipeline/queries";
import { getUbicacionesInventarioSesion } from "@/lib/auth/acceso";
import { numeroCotizacion } from "@/lib/cotizacion/format";
import {
  armarCarritoDesdeCotizacion,
  type VentaCotizacionCargada,
} from "@/lib/cotizacion/carrito-venta";

/** Cotización traducida al carrito de Vender, con stock real de cada sede. */
export async function cargarCotizacionEnVenta(
  id: string,
): Promise<VentaCotizacionCargada> {
  await requirePermiso(["venta.ver", "cotizacion.ver"]);
  await requireAdminSession();

  const cot = await getCotizacionById(id);
  if (cot.estado === "vendida") {
    throw new Error(
      `La cotización ${numeroCotizacion(cot.consecutivo)} ya se vendió; su tique está en el historial.`,
    );
  }
  const ids = cot.items
    .filter((item) => item.tipo === "producto" && item.productoId != null)
    .map((item) => Number(item.productoId));
  const productos = await getProductosByIds(ids);
  const manejadas = await getUbicacionesInventarioSesion();

  return armarCarritoDesdeCotizacion(cot, productos, manejadas);
}
