export type Sede = "ibague" | "bga" | "girardot";

/** Esta app (SP Ibagué). */
export const SEDE: Sede = "ibague";

export type PermisoNodo = {
  id: string;
  label: string;
  /** Omitido = todas las sedes. */
  sede?: Sede;
  children?: PermisoNodo[];
};

export const ARBOL_PERMISOS: PermisoNodo[] = [
  {
    id: "hoy",
    label: "Hoy",
    children: [
      { id: "hoy.ver", label: "Ver tablero" },
      { id: "hoy.credito", label: "Aprobar o rechazar crédito" },
      { id: "hoy.asignar_moto", label: "Asignar moto" },
      { id: "hoy.visita", label: "Visitas" },
      { id: "hoy.pago", label: "Confirmar pago de cuota" },
      { id: "hoy.entrega", label: "Entrega" },
      { id: "hoy.compra_cancelar", label: "Cancelar compra" },
      { id: "hoy.seguimiento", label: "Seguimiento" },
      { id: "hoy.tarifa", label: "Confirmar tarifa" },
      { id: "hoy.moroso", label: "Resolver moroso" },
    ],
  },
  {
    id: "clientes",
    label: "Clientes",
    children: [
      { id: "clientes.ver", label: "Ver listado y ficha" },
      { id: "clientes.crear", label: "Crear cliente" },
      { id: "clientes.eliminar", label: "Eliminar cliente sin visita" },
      { id: "clientes.hoja_vida", label: "Hoja de vida y contrato" },
      { id: "clientes.primer_pago", label: "Primer pago" },
      { id: "clientes.frecuencia", label: "Frecuencia y cuota adelantada" },
      { id: "clientes.abono", label: "Editar o anular abono" },
      { id: "clientes.congelar", label: "Congelar cuotas" },
      { id: "clientes.refinanciar", label: "Refinanciar" },
      { id: "clientes.saldar", label: "Saldar crédito" },
      { id: "clientes.multas", label: "Multas" },
      { id: "clientes.gps", label: "Ver GPS" },
      { id: "clientes.gps_motor", label: "Cortar o prender el motor" },
      { id: "clientes.recoger", label: "Recoger moto" },
      { id: "clientes.inactivar", label: "Inactivar moto del cliente" },
      { id: "clientes.vigilado", label: "Marcar vigilado" },
      { id: "clientes.conductor", label: "Conductor y documentos" },
      { id: "clientes.titularidad", label: "Transferir titularidad" },
      { id: "clientes.extras", label: "Extras de la compra" },
      { id: "clientes.facturacion", label: "Facturación" },
    ],
  },
  {
    id: "historial_pagos",
    label: "Historial de pagos",
    children: [{ id: "historial_pagos.ver", label: "Ver" }],
  },
  {
    id: "referencia",
    label: "Motos — Referencia",
    children: [
      { id: "referencia.ver", label: "Ver" },
      { id: "referencia.editar", label: "Crear y editar" },
      { id: "referencia.borrar", label: "Borrar" },
    ],
  },
  {
    id: "garaje",
    label: "Motos — Garaje",
    children: [
      { id: "garaje.ver", label: "Ver" },
      { id: "garaje.parqueaderos", label: "Parqueaderos" },
      { id: "garaje.editar", label: "Alta y edición" },
      { id: "garaje.mantenimiento", label: "Mantenimiento" },
      { id: "garaje.borrar", label: "Borrar" },
    ],
  },
  {
    id: "recogidas",
    label: "Motos — Recogidas",
    children: [
      { id: "recogidas.ver", label: "Ver" },
      { id: "recogidas.registrar", label: "Registrar recogida" },
      { id: "recogidas.trasladar", label: "Trasladar" },
      { id: "recogidas.recibir", label: "Confirmar llegada" },
      { id: "recogidas.actualidad", label: "Cambiar actualidad" },
      { id: "recogidas.documentos", label: "Documentos" },
      { id: "recogidas.novedades", label: "Novedades" },
      { id: "recogidas.liberar", label: "Liberar para venta" },
      { id: "recogidas.devolver", label: "Devolver al cliente" },
    ],
  },
  {
    id: "contado",
    label: "Motos — Contado",
    children: [
      { id: "contado.ver", label: "Ver" },
      { id: "contado.vender", label: "Vender" },
      { id: "contado.abonar", label: "Abonar" },
      { id: "contado.editar", label: "Editar la venta" },
      { id: "contado.entregar", label: "Placa y marcar entregada" },
    ],
  },
  {
    id: "vendidas",
    label: "Motos — Vendidas",
    children: [
      { id: "vendidas.ver", label: "Ver" },
      { id: "vendidas.borrar", label: "Borrar" },
    ],
  },
  {
    id: "calle",
    label: "Motos — En calle",
    children: [
      { id: "calle.ver", label: "Ver" },
      { id: "calle.recoger", label: "Marcar recogida (legado; preferir Recogidas)" },
    ],
  },
  {
    id: "tarjetas",
    label: "Motos — Tarjetas",
    children: [
      { id: "tarjetas.ver", label: "Ver" },
      { id: "tarjetas.crear", label: "Crear y editar" },
      { id: "tarjetas.borrar", label: "Borrar" },
    ],
  },
  {
    id: "solicitudes",
    label: "Motos — Solicitudes de taller",
    children: [
      { id: "solicitudes.ver", label: "Ver" },
      { id: "solicitudes.estado", label: "Cambiar estado" },
    ],
  },
  {
    id: "venta",
    label: "Tienda — Vender",
    children: [
      { id: "venta.ver", label: "Ver y cobrar" },
      { id: "venta.borrador", label: "Borrador del carrito" },
    ],
  },
  {
    id: "cotizacion",
    label: "Tienda — Cotización",
    children: [{ id: "cotizacion.ver", label: "Crear y exportar PDF" }],
  },
  {
    id: "caja",
    label: "Tienda — Caja",
    children: [
      { id: "caja.ver", label: "Ver" },
      { id: "caja.abrir", label: "Abrir y cerrar" },
      { id: "caja.movimiento", label: "Egresos y movimientos" },
      { id: "caja.visita", label: "Cobro de visita desde caja" },
    ],
  },
  {
    id: "inventario",
    label: "Tienda — Inventario",
    children: [
      { id: "inventario.ver", label: "Ver" },
      { id: "inventario.costos", label: "Ver costos" },
      { id: "inventario.editar", label: "Crear y editar" },
      { id: "inventario.borrar", label: "Eliminar" },
      { id: "inventario.trasladar", label: "Trasladar" },
      { id: "inventario.novedades", label: "Novedades" },
      { id: "inventario.exportar", label: "Excel y PDF" },
      {
        id: "inventario.ubicaciones",
        label: "Punto donde trabaja (maneja stock)",
        children: [
          { id: "inventario.ubicacion.soluciones", label: "Soluciones Pinilla" },
          { id: "inventario.ubicacion.bera", label: "Bera" },
          { id: "inventario.ubicacion.bodega", label: "Bodega" },
        ],
      },
    ],
  },
  {
    id: "extras",
    label: "Tienda — Extras a cuotas",
    children: [
      { id: "extras.ver", label: "Ver catálogo" },
      { id: "extras.editar", label: "Crear y editar" },
      { id: "extras.borrar", label: "Borrar" },
    ],
  },
  {
    id: "historial_ventas",
    label: "Tienda — Historial",
    children: [
      { id: "historial_ventas.ver", label: "Ver" },
      { id: "historial_ventas.abonar", label: "Abonar una venta" },
      { id: "historial_ventas.anular", label: "Anular una venta" },
    ],
  },
  {
    id: "taller",
    label: "Taller",
    children: [
      { id: "taller.ver", label: "Ver tablero y orden" },
      { id: "taller.orden", label: "Crear orden y cambiar estado" },
      { id: "taller.fotos", label: "Fotos" },
      { id: "taller.tareas", label: "Tareas y zonas" },
      { id: "taller.repuestos", label: "Repuestos" },
      { id: "taller.timer", label: "Timer" },
      { id: "taller.sebastian", label: "Aprobar o rechazar repuestos" },
      { id: "taller.mecanicos", label: "Mecánicos" },
    ],
  },
  {
    id: "equipo",
    label: "Equipo",
    children: [
      { id: "equipo.ver", label: "Ver tablero" },
      { id: "equipo.editar", label: "Crear y editar visitador" },
      { id: "equipo.borrar", label: "Borrar visitador" },
    ],
  },
  {
    id: "visitador",
    label: "Portal del visitador",
    children: [
      { id: "visitador.ver", label: "Ver sus visitas" },
      { id: "visitador.completar", label: "Completar visita" },
    ],
  },
  { id: "licencias.ver", label: "Licencias" },
];

/** Prefijos más largos primero. `__super__` solo lo abre el superusuario. */
const RUTAS: { prefix: string; id: string; sede?: Sede }[] = [
  { prefix: "/usuarios", id: "__super__" },
  { prefix: "/taller/sebastian", id: "taller.sebastian" },
  { prefix: "/taller/mecanicos", id: "taller.mecanicos" },
  { prefix: "/taller", id: "taller.ver" },
  { prefix: "/crear-cliente", id: "clientes.crear" },
  { prefix: "/clientes", id: "clientes.ver" },
  { prefix: "/historial-pagos", id: "historial_pagos.ver" },
  { prefix: "/catalogo", id: "referencia.ver" },
  { prefix: "/garaje", id: "garaje.ver" },
  { prefix: "/recogidas", id: "recogidas.ver" },
  { prefix: "/venta-contado", id: "contado.ver" },
  { prefix: "/motos-vendidas", id: "vendidas.ver" },
  { prefix: "/vendidas", id: "calle.ver" },
  { prefix: "/tarjetas-propiedad", id: "tarjetas.ver" },
  { prefix: "/solicitudes", id: "solicitudes.ver" },
  { prefix: "/historial-ventas", id: "historial_ventas.ver" },
  { prefix: "/productos-credito", id: "extras.ver" },
  { prefix: "/inventario", id: "inventario.ver" },
  { prefix: "/caja", id: "caja.ver" },
  { prefix: "/cotizacion", id: "cotizacion.ver" },
  { prefix: "/venta", id: "venta.ver" },
  { prefix: "/inbox", id: "hoy.ver" },
  { prefix: "/visitadores", id: "equipo.ver" },
  { prefix: "/visitador", id: "visitador.ver" },
];

export function arbolDeSede(sede: Sede = SEDE): PermisoNodo[] {
  return ARBOL_PERMISOS.filter((n) => !n.sede || n.sede === sede).map((n) => ({
    ...n,
    children: n.children?.filter((c) => !c.sede || c.sede === sede),
  }));
}

export function hojasDe(nodo: PermisoNodo): string[] {
  if (!nodo.children?.length) return [nodo.id];
  return nodo.children.flatMap(hojasDe);
}

export function hojasDeSede(sede: Sede = SEDE): string[] {
  return arbolDeSede(sede).flatMap(hojasDe);
}

export function arbolVisitador(sede: Sede = SEDE): PermisoNodo[] {
  return arbolDeSede(sede).filter((n) => n.id === "visitador");
}

const VISITADOR_BASE = ["visitador.ver", "visitador.completar"];

export function tienePermiso(
  permisos: string[] | null,
  id: string,
  esSuper: boolean,
  rol: "admin" | "visitador" = "admin",
): boolean {
  if (esSuper) return true;
  if (rol === "visitador") {
    const lista = permisos ?? VISITADOR_BASE;
    return lista.includes(id);
  }
  if (permisos == null) return true;
  return permisos.includes(id);
}

export type UbicacionInventarioPermiso = "Soluciones" | "Bera" | "Bodega";

export const PERMISO_POR_UBICACION: Record<UbicacionInventarioPermiso, string> = {
  Soluciones: "inventario.ubicacion.soluciones",
  Bera: "inventario.ubicacion.bera",
  Bodega: "inventario.ubicacion.bodega",
};

/** null = todas. Si no marcó ninguna ubicación, también todas (compat). */
export function ubicacionesInventarioPermitidas(
  permisos: string[] | null,
  esSuper: boolean,
): UbicacionInventarioPermiso[] | null {
  if (esSuper || permisos == null) return null;
  const elegidas = (
    Object.keys(PERMISO_POR_UBICACION) as UbicacionInventarioPermiso[]
  ).filter((u) => permisos.includes(PERMISO_POR_UBICACION[u]));
  return elegidas.length === 0 ? null : elegidas;
}

export function permisoDeRuta(pathname: string, sede: Sede = SEDE): string | null {
  const hit = RUTAS.find((r) => {
    if (r.sede && r.sede !== sede) return false;
    return pathname === r.prefix || pathname.startsWith(`${r.prefix}/`);
  });
  return hit?.id ?? null;
}

export function rutaPermitida(
  pathname: string,
  permisos: string[] | null,
  esSuper: boolean,
  sede: Sede = SEDE,
): boolean {
  const id = permisoDeRuta(pathname, sede);
  if (!id) return true;
  if (id === "__super__") return esSuper;
  return tienePermiso(permisos, id, esSuper, "admin");
}

export function primeraRuta(
  permisos: string[] | null,
  esSuper: boolean,
  sede: Sede = SEDE,
): string | null {
  if (esSuper) return "/inbox";
  for (const r of RUTAS) {
    if (r.id === "__super__") continue;
    if (r.sede && r.sede !== sede) continue;
    if (r.prefix.startsWith("/visitador")) continue;
    if (tienePermiso(permisos, r.id, false, "admin")) return r.prefix;
  }
  return null;
}
