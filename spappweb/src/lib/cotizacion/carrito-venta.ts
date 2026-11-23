import type {
  InventarioProductoRow,
  InventarioUbicacion,
} from "@/lib/pipeline/types";
import {
  defaultUbicacionConStock,
  normalizeProductoStocks,
} from "@/lib/pipeline/types";
import type { CotizacionRow } from "@/lib/actions/cotizacion-actions";
import { cotizacionVencida, numeroCotizacion } from "@/lib/cotizacion/format";

/** Línea de repuesto lista para el carrito de Vender. */
export interface VentaCotizacionLinea {
  productoId: number;
  sku: string;
  nombre: string;
  precioUnitario: number;
  cantidad: number;
  stockDisponible: number;
  ubicacion: InventarioUbicacion;
  stocksByUbicacion: Record<InventarioUbicacion, number>;
}

export interface VentaCotizacionServicio {
  descripcion: string;
  cantidad: number;
  precioUnitario: number;
  tipo: "mano_obra" | "servicio";
}

export interface VentaCotizacionCargada {
  id: string;
  folio: string;
  vigenciaHasta: string;
  vencida: boolean;
  cliente: {
    nombre: string;
    celular: string;
    cedula: string;
    placa: string;
  };
  lineas: VentaCotizacionLinea[];
  servicios: VentaCotizacionServicio[];
  /** Ítems que no se pudieron cargar (sin stock, inactivos, borrados). */
  avisos: string[];
}

/**
 * Traduce una cotización guardada al carrito de Vender.
 *
 * Los repuestos conservan el precio cotizado; si la cotización ya venció se
 * avisa, porque el servidor cobrará el precio de inventario.
 */
export function armarCarritoDesdeCotizacion(
  cot: CotizacionRow,
  productos: InventarioProductoRow[],
  manejadas: InventarioUbicacion[] | null,
): VentaCotizacionCargada {
  const byId = new Map(productos.map((p) => [p.id, p]));
  const lineas: VentaCotizacionLinea[] = [];
  const servicios: VentaCotizacionServicio[] = [];
  const avisos: string[] = [];

  for (const item of cot.items) {
    if (item.tipo !== "producto") {
      servicios.push({
        descripcion: item.nombre,
        cantidad: item.cantidad,
        precioUnitario: item.precioUnitario,
        tipo: item.tipo === "servicio" ? "servicio" : "mano_obra",
      });
      continue;
    }

    const producto = item.productoId ? byId.get(item.productoId) : undefined;
    if (!producto || !producto.activo) {
      avisos.push(`${item.nombre}: ya no está disponible en inventario.`);
      continue;
    }

    const stocks = normalizeProductoStocks(producto);
    const byUbi = { Soluciones: 0, Bera: 0, Bodega: 0 } as Record<
      InventarioUbicacion,
      number
    >;
    for (const s of stocks) byUbi[s.ubicacion] = s.cantidad;

    const disponibles = manejadas ?? (["Soluciones", "Bera", "Bodega"] as const);
    const stockDisponible = disponibles.reduce(
      (n, u) => n + (byUbi[u] ?? 0),
      0,
    );
    const ubicacion = defaultUbicacionConStock(producto, manejadas);
    if (stockDisponible <= 0 || !ubicacion) {
      avisos.push(`${item.nombre}: sin stock en tu punto de trabajo.`);
      continue;
    }
    // Menos unidades que las cotizadas en esa sede: se cobra lo que hay.
    const enSede = byUbi[ubicacion] ?? 0;
    const cantidad = Math.min(item.cantidad, enSede);
    if (cantidad < item.cantidad) {
      avisos.push(
        `${item.nombre}: solo hay ${cantidad} de ${item.cantidad} cotizadas.`,
      );
    }

    lineas.push({
      productoId: producto.id,
      sku: producto.sku || item.sku || `P-${producto.id}`,
      nombre: producto.nombre,
      precioUnitario: item.precioUnitario,
      cantidad,
      stockDisponible: enSede,
      ubicacion,
      stocksByUbicacion: byUbi,
    });
  }

  // Repuestos que el usuario no puede vender desde su sede.
  const totalRepuestos = lineas.reduce(
    (sum, l) => sum + l.precioUnitario * l.cantidad,
    0,
  );
  if (totalRepuestos === 0 && servicios.length === 0) {
    avisos.push("Ningún ítem de la cotización quedó disponible.");
  }

  return {
    id: cot.id,
    folio: numeroCotizacion(cot.consecutivo),
    vigenciaHasta: cot.vigenciaHasta,
    vencida: cotizacionVencida(cot.vigenciaHasta),
    cliente: {
      nombre: cot.clienteNombre === "Cliente" ? "" : cot.clienteNombre,
      celular: cot.clienteCelular ?? "",
      cedula: cot.clienteCedula ?? "",
      placa: cot.clientePlaca ?? "",
    },
    lineas,
    servicios,
    avisos,
  };
}
