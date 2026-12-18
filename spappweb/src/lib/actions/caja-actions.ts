"use server";
import { requirePermiso } from "@/lib/auth/acceso";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  buildCajaInforme,
  type CajaDetalleLinea,
  type CajaEgresoRow,
  type CajaInformeIngresos,
  type CajaVisitasResumen,
} from "@/lib/caja/caja-informe";
import { CONTEXTO_PAGO_LABELS, MEDIO_PAGO_ADMIN_LABELS } from "@/lib/pipeline/types";
import type { MedioPagoAdmin, MedioPagoAdminStored } from "@/lib/pipeline/types";
import { faltanteConcepto } from "@/lib/payments/primer-pago-progress";
import type { PagoRow, UserMotoCompraRow } from "@/lib/pipeline/types";
import {
  CAJA_MEDIO_EGRESO_VALUES,
  isEfectivoFisico,
} from "@/lib/caja/caja-medios";
import { recargoDatafonoParaMedio } from "@/lib/payments/recargo-datafono";
import { parsePagoMixtoMoto } from "@/lib/caja/pago-mixto-moto";
import {
  actorKey,
  loadCajaCobroActores,
  registrarCajaCobroActor,
} from "@/lib/caja/caja-cobro-actor";
import {
  matchPagoDesdeGrafo,
  type GrafoCobroHint,
} from "@/lib/caja/caja-grafo";
import { loadGrafoCobrosPunto } from "@/lib/caja/caja-grafo-load";
import {
  actorDesdeConfirmadoPor,
  cajaPuntoActorLabel,
  cobroEntraCajaPunto,
  isCajaPuntoUserId,
  mergeActor,
  type CajaCobroActor,
} from "@/lib/caja/caja-punto";
import { requireAdminSession } from "@/lib/auth/session";
import { ventanaDiaBogota } from "@/lib/caja/caja-dia";
import { partirTiques } from "@/lib/caja/consecutivos";
import { quedaEnCaja } from "@/lib/caja/fuera-de-caja";
import { createAdminClient } from "@/lib/supabase/admin";

const CAJA_SESION_SELECT =
  "id, fecha, monto_apertura, monto_cierre, notas_apertura, notas_cierre, opened_at, closed_at, opened_by, closed_by, informe_cierre";

function todayBogota(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
  }).format(new Date());
}

export interface CajaMovimientoRow {
  id: string;
  tipo: "entrada" | "salida";
  monto: number;
  concepto: string;
  createdAt: string;
  /** Quién registró el movimiento (para el recibo). */
  usuario: string | null;
}

export interface CajaResumen {
  ventasProducto: number;
  ventasMoto: number;
  entradas: number;
  salidas: number;
  cantidadVentasProducto: number;
  cantidadVentasMoto: number;
}

export interface CajaSesionState {
  id: string;
  fecha: string;
  montoApertura: number;
  montoCierre: number | null;
  notasApertura: string | null;
  notasCierre: string | null;
  openedAt: string;
  closedAt: string | null;
  abierta: boolean;
  resumen: CajaResumen;
  movimientos: CajaMovimientoRow[];
  egresos: CajaEgresoRow[];
  informe: CajaInformeIngresos;
  visitasResumen: CajaVisitasResumen;
  efectivoEsperado: number;
  diferencia: number | null;
}

function medioLabel(medio: string | null): string {
  if (!medio) return "Efectivo";
  if (medio in MEDIO_PAGO_ADMIN_LABELS) {
    return MEDIO_PAGO_ADMIN_LABELS[medio as MedioPagoAdminStored];
  }
  return medio;
}

/** `Abono moto · {modelo} · {cliente}` (también tolera legado `· {cliente} · {placa}`). */
function parseAbonoMotoConcepto(concepto: string): {
  modelo: string | null;
  clienteNombre: string | null;
} {
  const rest = concepto.replace(/^Abono moto\s*·\s*/i, "").trim();
  const parts = rest
    .split("·")
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    return { modelo: null, clienteNombre: null };
  }
  if (parts.length === 1) {
    return { modelo: null, clienteNombre: parts[0] };
  }
  const last = parts[parts.length - 1] ?? "";
  const looksLikePlaca = /^[A-Z]{2,3}\d{2,3}[A-Z]$/i.test(last);
  if (looksLikePlaca) {
    return {
      modelo: null,
      clienteNombre: parts.slice(0, -1).join(" · ") || null,
    };
  }
  return {
    modelo: parts[0] || null,
    clienteNombre: parts.slice(1).join(" · ") || null,
  };
}

function resolveClienteNombre(raw: {
  users?:
    | {
        user: string;
        visitas?:
          | { cliente_nombre: string | null; estado?: string | null }
          | { cliente_nombre: string | null; estado?: string | null }[]
          | null;
      }
    | {
        user: string;
        visitas?:
          | { cliente_nombre: string | null; estado?: string | null }
          | { cliente_nombre: string | null; estado?: string | null }[]
          | null;
      }[]
    | null;
  visitas?:
    | { cliente_nombre: string | null; estado?: string | null }
    | { cliente_nombre: string | null; estado?: string | null }[]
    | null;
}): string {
  const userRaw = raw.users;
  const user = Array.isArray(userRaw) ? userRaw[0] : userRaw;
  const visitaRaw = user?.visitas ?? raw.visitas;
  const visita = Array.isArray(visitaRaw) ? visitaRaw[0] : visitaRaw;
  return visita?.cliente_nombre?.trim() || user?.user || "Cliente";
}

/** Nombre de quien registró un movimiento manual (relación users(user)). */
function resolveUsuarioMovimiento(raw: {
  users?:
    | { user: string | null }
    | { user: string | null }[]
    | null;
}): string | null {
  const userRaw = raw.users;
  const user = Array.isArray(userRaw) ? userRaw[0] : userRaw;
  const nombre = user?.user?.trim();
  return nombre || null;
}

function resolveVisitaEstado(raw: {  users?:
    | {
        visitas?:
          | { estado?: string | null }
          | { estado?: string | null }[]
          | null;
      }
    | {
        visitas?:
          | { estado?: string | null }
          | { estado?: string | null }[]
          | null;
      }[]
    | null;
  visitas?:
    | { estado?: string | null }
    | { estado?: string | null }[]
    | null;
}): string | null {
  const userRaw = raw.users;
  const user = Array.isArray(userRaw) ? userRaw[0] : userRaw;
  const visitaRaw = user?.visitas ?? raw.visitas;
  const visita = Array.isArray(visitaRaw) ? visitaRaw[0] : visitaRaw;
  return visita?.estado ?? null;
}

async function fetchVisitasForCaja(
  diaInicio: string,
  diaFinExclusivo: string,
): Promise<CajaVisitasResumen> {
  const supabase = createAdminClient();

  const [cobradasRes, comprasRes, abonosRes] = await Promise.all([
    supabase
      .from("pagos")
      .select(
        "id, user_id, monto, medio_pago_admin, confirmado_at, users(user, visitas(cliente_nombre))",
      )
      .eq("estado", "confirmado")
      .eq("contexto_pago", "visita")
      .gte("confirmado_at", diaInicio)
      .lt("confirmado_at", diaFinExclusivo)
      .not("confirmado_at", "is", null)
      .order("confirmado_at", { ascending: false }),
    supabase
      .from("user_moto_compra")
      .select(
        "id, user_id, monto_visita_monto, users(user, visitas(cliente_nombre, estado))",
      )
      .gt("monto_visita_monto", 0)
      .eq("pago_visita_confirmado", false)
      .neq("estado", "cancelada")
      .order("seleccionado_at", { ascending: false }),
    supabase
      .from("pagos")
      .select("user_moto_compra_id, monto")
      .eq("estado", "confirmado")
      .eq("contexto_pago", "visita")
      .not("user_moto_compra_id", "is", null),
  ]);

  if (cobradasRes.error) throw new Error(cobradasRes.error.message);
  if (comprasRes.error) throw new Error(comprasRes.error.message);
  if (abonosRes.error) throw new Error(abonosRes.error.message);

  const recibidoPorCompra = new Map<string, number>();
  for (const row of abonosRes.data ?? []) {
    const compraId = String(row.user_moto_compra_id);
    recibidoPorCompra.set(
      compraId,
      (recibidoPorCompra.get(compraId) ?? 0) + Number(row.monto),
    );
  }

  const cobradas = (cobradasRes.data ?? []).map((row) => ({
    pagoId: String(row.id),
    userId: Number(row.user_id),
    clienteNombre: resolveClienteNombre(row),
    monto: Number(row.monto),
    medioLabel: medioLabel(
      row.medio_pago_admin ? String(row.medio_pago_admin) : null,
    ),
    confirmadoAt: String(row.confirmado_at),
  }));

  const pendientes = (comprasRes.data ?? [])
    .filter((row) => resolveVisitaEstado(row) === "completada")
    .map((row) => {
      const compraId = String(row.id);
      const montoEsperado = Number(row.monto_visita_monto);
      const montoRecibido = recibidoPorCompra.get(compraId) ?? 0;
      const faltante = Math.max(0, montoEsperado - montoRecibido);
      return {
        userId: Number(row.user_id),
        compraId,
        clienteNombre: resolveClienteNombre(row),
        montoEsperado,
        montoRecibido,
        faltante,
      };
    })
    .filter((row) => row.faltante > 0);

  return {
    cobradas,
    pendientes,
    totalCobradoSesion: cobradas.reduce((s, row) => s + row.monto, 0),
    totalPendiente: pendientes.reduce((s, row) => s + row.faltante, 0),
  };
}

function nombresVentaProducto(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      const row = item as {
        descripcion?: string | null;
        inventario_productos?:
          | { nombre?: string | null }
          | { nombre?: string | null }[]
          | null;
      };
      const prod = Array.isArray(row.inventario_productos)
        ? row.inventario_productos[0]
        : row.inventario_productos;
      return String(prod?.nombre || row.descripcion || "").trim();
    })
    .filter(Boolean);
}

async function fetchSesionData(
  openedAt: string,
  _closedAt: string | null,
  sesionId: string,
  montoApertura: number,
  fecha: string,
  filtroPunto = false,
  incluirVisitas = !filtroPunto,
): Promise<{
  resumen: CajaResumen;
  movimientos: CajaMovimientoRow[];
  egresos: CajaEgresoRow[];
  informe: CajaInformeIngresos;
  visitasResumen: CajaVisitasResumen;
}> {
  const supabase = createAdminClient();
  // Ingresos solo del día calendario de la sesión (Bogotá), no de apertura→ahora.
  const { inicio: diaInicio, finExclusivo: diaFin } = ventanaDiaBogota(fecha);
  // Grafo usa lte inclusivo: último ms del día para no cruzar al siguiente.
  const diaFinInclusivo = new Date(
    new Date(diaFin).getTime() - 1,
  ).toISOString();

  const [
    vpRes,
    vmRes,
    movRes,
    pagosRes,
    egresosRes,
    tiqueAnteriorRes,
    visitasResumenRaw,
  ] = await Promise.all([
    supabase
      .from("ventas_producto")
      .select(
        "id, consecutivo, anulada_at, anulacion_motivo, cliente_nombre, monto_pagado, medio_pago, recargo_datafono, created_at, venta_producto_items(descripcion, inventario_productos(nombre))",
      )
      .gte("created_at", diaInicio)
      .lt("created_at", diaFin),
    supabase
      .from("ventas_moto")
      .select(
        "id, cliente_nombre, modelo, monto_pagado, medio_pago, recargo_datafono, notas, created_at",
      )
      .gte("created_at", diaInicio)
      .lt("created_at", diaFin),
    supabase
      .from("caja_movimientos")
      .select("id, tipo, monto, concepto, created_at, created_by, users(user)")
      .eq("sesion_id", sesionId)
      .order("created_at", { ascending: true }),
    supabase
      .from("pagos")
      .select(
        "id, user_id, user_moto_compra_id, monto, medio_pago_admin, contexto_pago, confirmado_at, confirmado_por, recargo_datafono, users(user, visitas(cliente_nombre))",
      )
      .eq("estado", "confirmado")
      .gte("confirmado_at", diaInicio)
      .lt("confirmado_at", diaFin)
      .not("confirmado_at", "is", null),
    supabase
      .from("caja_egresos")
      .select(
        "id, concepto, beneficiario, monto, medio_pago, notas, created_at, created_by",
      )
      .eq("sesion_id", sesionId)
      .order("created_at", { ascending: true }),
    supabase
      .from("ventas_producto")
      .select("consecutivo")
      .lt("created_at", openedAt)
      .order("consecutivo", { ascending: false })
      .limit(1)
      .maybeSingle(),
    !incluirVisitas
      ? Promise.resolve({
          cobradas: [],
          pendientes: [],
          totalCobradoSesion: 0,
          totalPendiente: 0,
        } satisfies CajaVisitasResumen)
      : fetchVisitasForCaja(diaInicio, diaFin),
  ]);

  if (vpRes.error) throw new Error(vpRes.error.message);
  if (vmRes.error) throw new Error(vmRes.error.message);
  if (movRes.error) throw new Error(movRes.error.message);
  if (pagosRes.error) throw new Error(pagosRes.error.message);
  if (egresosRes.error) throw new Error(egresosRes.error.message);
  if (tiqueAnteriorRes.error) throw new Error(tiqueAnteriorRes.error.message);

  const visitasResumen = visitasResumenRaw;

  const [actores, grafoHints] = filtroPunto
    ? await Promise.all([
        loadCajaCobroActores(
          ["pago", "venta_producto", "venta_moto"],
          [
            ...(pagosRes.data ?? []).map((p) => String(p.id)),
            ...(vpRes.data ?? []).map((v) => String(v.id)),
            ...(vmRes.data ?? []).map((v) => String(v.id)),
          ],
        ),
        loadGrafoCobrosPunto(diaInicio, diaFinInclusivo),
      ])
    : [new Map<string, CajaCobroActor>(), [] as GrafoCobroHint[]];

  const persistidos = new Set<string>();

  function actorDe(
    origen: "pago" | "venta_producto" | "venta_moto",
    ref: string,
    confirmadoPor?: string | null,
    grafoActor?: CajaCobroActor | null,
  ): CajaCobroActor | null {
    const actor = mergeActor(
      mergeActor(
        actorDesdeConfirmadoPor(confirmadoPor),
        actores.get(actorKey(origen, ref)) ?? null,
      ),
      grafoActor ?? null,
    );
    // Persiste el hallazgo del grafo para no depender del log en cada lectura.
    if (
      filtroPunto &&
      grafoActor &&
      !actores.has(actorKey(origen, ref)) &&
      !persistidos.has(`${origen}:${ref}`)
    ) {
      persistidos.add(`${origen}:${ref}`);
      void registrarCajaCobroActor({
        origen,
        ref,
        userId: grafoActor.userId,
        usuario: grafoActor.usuario,
      });
    }
    return actor;
  }

  function etiquetaConActor(
    etiqueta: string,
    actor: CajaCobroActor | null,
  ): string {
    if (!filtroPunto) return etiqueta;
    const quien = cajaPuntoActorLabel(actor);
    return quien ? `${etiqueta} · ${quien}` : etiqueta;
  }

  // Un tique anulado no sumó dinero, pero su número sigue en la secuencia.
  const tiques = vpRes.data ?? [];
  const tiquesVigentes = partirTiques(
    tiques.map((v) => ({
      ...v,
      anuladaAt: v.anulada_at ? String(v.anulada_at) : null,
    })),
  ).vigentes;

  const vpRows = tiquesVigentes.filter((v) => {
    if (!quedaEnCaja("venta", String(v.id))) return false;
    if (!filtroPunto) return true;
    return cobroEntraCajaPunto({
      actor: actorDe("venta_producto", String(v.id)),
    });
  });

  const vmRows = (vmRes.data ?? []).filter((v) => {
    if (!filtroPunto) return true;
    return cobroEntraCajaPunto({
      actor: actorDe("venta_moto", String(v.id)),
    });
  });

  const pagosRows = (pagosRes.data ?? []).filter((p) => {
    if (!quedaEnCaja("pago", String(p.id))) return false;
    if (!filtroPunto) return true;
    const grafoActor = matchPagoDesdeGrafo(
      {
        id: String(p.id),
        monto: Number(p.monto),
        confirmadoAt: String(p.confirmado_at),
        compraId: p.user_moto_compra_id
          ? String(p.user_moto_compra_id)
          : null,
        userId: p.user_id != null ? Number(p.user_id) : null,
        contexto: p.contexto_pago ? String(p.contexto_pago) : null,
      },
      grafoHints,
    );
    return cobroEntraCajaPunto({
      contexto: p.contexto_pago ? String(p.contexto_pago) : null,
      actor: actorDe(
        "pago",
        String(p.id),
        p.confirmado_por ? String(p.confirmado_por) : null,
        grafoActor,
      ),
    });
  });

  const ventasProducto = vpRows.reduce((sum, v) => {
    if (!isEfectivoFisico(v.medio_pago ? String(v.medio_pago) : "efectivo")) {
      return sum;
    }
    return sum + Number(v.monto_pagado ?? 0);
  }, 0);
  const ventasMotoBase = vmRows.reduce((sum, v) => {
    const mixto = parsePagoMixtoMoto(
      v.notas != null ? String(v.notas) : null,
    );
    if (mixto) return sum + mixto.efectivo;
    if (!isEfectivoFisico(v.medio_pago ? String(v.medio_pago) : "efectivo")) {
      return sum;
    }
    return sum + Number(v.monto_pagado ?? 0);
  }, 0);

  const movimientosAll: CajaMovimientoRow[] = (movRes.data ?? [])
    .filter((m) => {
      if (!filtroPunto) return true;
      return isCajaPuntoUserId(
        m.created_by != null ? Number(m.created_by) : null,
      );
    })
    .map((m) => ({
      id: String(m.id),
      tipo: m.tipo as "entrada" | "salida",
      monto: Number(m.monto),
      concepto: String(m.concepto),
      createdAt: String(m.created_at),
      usuario: resolveUsuarioMovimiento(m),
    }));

  // Abonos de moto de otro día se guardan como entrada, pero en el cuadre
  // deben verse como cobro de moto (Vender · motos + Detalle), no como
  // movimiento manual. Formato: "Abono moto · {modelo} · {cliente}".
  // Si la venta del día ya declara pago mixto con ese efectivo, el movimiento
  // es duplicado (no sumar otra vez).
  const mixtosEfectivoKeys = new Set(
    vmRows.flatMap((v) => {
      const mixto = parsePagoMixtoMoto(
        v.notas != null ? String(v.notas) : null,
      );
      if (!mixto || mixto.efectivo <= 0) return [];
      const modelo = (v.modelo ? String(v.modelo) : "").trim().toLowerCase();
      const cliente = (v.cliente_nombre ? String(v.cliente_nombre) : "")
        .trim()
        .toLowerCase();
      return [`${modelo}|${cliente}|${mixto.efectivo}`];
    }),
  );
  const abonosMoto = movimientosAll.filter((m) => {
    if (m.tipo !== "entrada" || !/^Abono moto\b/i.test(m.concepto)) {
      return false;
    }
    const parsed = parseAbonoMotoConcepto(m.concepto);
    const key = [
      (parsed.modelo ?? "").trim().toLowerCase(),
      (parsed.clienteNombre ?? "").trim().toLowerCase(),
      m.monto,
    ].join("|");
    return !mixtosEfectivoKeys.has(key);
  });
  const abonosMotoIds = new Set(
    movimientosAll
      .filter(
        (m) => m.tipo === "entrada" && /^Abono moto\b/i.test(m.concepto),
      )
      .map((m) => m.id),
  );
  const movimientos = movimientosAll.filter((m) => !abonosMotoIds.has(m.id));
  const abonosMotoMonto = abonosMoto.reduce((sum, m) => sum + m.monto, 0);
  const ventasMoto = ventasMotoBase + abonosMotoMonto;
  const ventasMotoAbonoRaw = abonosMoto.map((m) => {
    const parsed = parseAbonoMotoConcepto(m.concepto);
    return {
      id: `abono-moto-${m.id}`,
      clienteNombre: parsed.clienteNombre,
      modelo: parsed.modelo,
      monto: m.monto,
      medio: "efectivo",
      at: m.createdAt,
      recargoDatafono: 0,
    };
  });

  const entradas = movimientos
    .filter((m) => m.tipo === "entrada")
    .reduce((sum, m) => sum + m.monto, 0);
  const salidas = movimientos
    .filter((m) => m.tipo === "salida")
    .reduce((sum, m) => sum + m.monto, 0);

  // Egresos van atados a la sesión de caja: siempre entran al cuadre del
  // cajón. El filtro de punto solo aplica a cobros (ventas/pagos).
  const egresosRows = egresosRes.data ?? [];

  const fueraDeCaja: CajaDetalleLinea[] = filtroPunto
    ? []
    : [
        ...(tiquesVigentes ?? []).flatMap((v) => {
          if (quedaEnCaja("venta", String(v.id))) return [];
          const monto = Number(v.monto_pagado ?? 0);
          if (monto <= 0) return [];
          if (
            !isEfectivoFisico(v.medio_pago ? String(v.medio_pago) : "efectivo")
          ) {
            return [];
          }
          const quien = v.cliente_nombre ? String(v.cliente_nombre).trim() : "";
          return [
            {
              id: `fuera-tienda-${String(v.id)}`,
              etiqueta: quien
                ? `${String(v.consecutivo).padStart(6, "0")} · Tienda · ${quien}`
                : `${String(v.consecutivo).padStart(6, "0")} · Tienda`,
              medioLabel: "Efectivo",
              monto,
              at: String(v.created_at),
            },
          ];
        }),
        ...(pagosRes.data ?? []).flatMap((p) => {
          if (quedaEnCaja("pago", String(p.id))) return [];
          const monto = Number(p.monto);
          if (monto <= 0) return [];
          const quien = resolveClienteNombre(p);
          const contexto = p.contexto_pago ? String(p.contexto_pago) : "";
          const contextoLabel =
            contexto && contexto in CONTEXTO_PAGO_LABELS
              ? CONTEXTO_PAGO_LABELS[
                  contexto as keyof typeof CONTEXTO_PAGO_LABELS
                ]
              : "Cobro";
          return [
            {
              id: `fuera-pago-${String(p.id)}`,
              etiqueta: [quien, contextoLabel].filter(Boolean).join(" · "),
              medioLabel: "Efectivo",
              monto,
              at: String(p.confirmado_at),
            },
          ];
        }),
      ];

  const informe = buildCajaInforme({
    montoApertura,
    ventasProducto,
    ventasMoto,
    entradas,
    salidas,
    ventasProductoRaw: vpRows.map((v) => ({
      id: String(v.id),
      consecutivo: Number(v.consecutivo),
      clienteNombre: v.cliente_nombre ? String(v.cliente_nombre) : null,
      nombres: nombresVentaProducto(v.venta_producto_items),
      monto: Number(v.monto_pagado ?? 0),
      medio: v.medio_pago ? String(v.medio_pago) : null,
      at: String(v.created_at),
      recargoDatafono: Number(
        (v as { recargo_datafono?: number }).recargo_datafono ?? 0,
      ),
    })),
    // La auditoría de numeración incluye los tiques anulados: su número existe.
    tiquesRaw: tiques.map((v) => ({
      consecutivo: Number(v.consecutivo),
      anuladaAt: v.anulada_at ? String(v.anulada_at) : null,
      anulacionMotivo: v.anulacion_motivo ? String(v.anulacion_motivo) : null,
    })),
    hastaSesionAnterior: tiqueAnteriorRes.data?.consecutivo
      ? Number(tiqueAnteriorRes.data.consecutivo)
      : null,
    ventasMotoRaw: [
      ...vmRows.flatMap((v) => {
        const id = String(v.id);
        const clienteNombre = v.cliente_nombre
          ? String(v.cliente_nombre)
          : null;
        const modelo = v.modelo ? String(v.modelo) : null;
        const at = String(v.created_at);
        const recargoDatafono = Number(
          (v as { recargo_datafono?: number }).recargo_datafono ?? 0,
        );
        const mixto = parsePagoMixtoMoto(
          v.notas != null ? String(v.notas) : null,
        );
        if (mixto) {
          const rows: Array<{
            id: string;
            clienteNombre: string | null;
            modelo: string | null;
            monto: number;
            medio: string | null;
            at: string;
            recargoDatafono: number;
          }> = [];
          if (mixto.efectivo > 0) {
            rows.push({
              id: `${id}-efectivo`,
              clienteNombre,
              modelo,
              monto: mixto.efectivo,
              medio: "efectivo",
              at,
              recargoDatafono: 0,
            });
          }
          if (mixto.datafono > 0) {
            rows.push({
              id: `${id}-datafono`,
              clienteNombre,
              modelo,
              monto: mixto.datafono,
              medio: "datafono",
              at,
              recargoDatafono,
            });
          }
          return rows;
        }
        return [
          {
            id,
            clienteNombre,
            modelo,
            monto: Number(v.monto_pagado ?? 0),
            medio: v.medio_pago ? String(v.medio_pago) : null,
            at,
            recargoDatafono,
          },
        ];
      }),
      ...ventasMotoAbonoRaw,
    ],
    pagosRaw: pagosRows.map((p) => ({
      id: String(p.id),
      user_id: Number(p.user_id),
      cliente_nombre: resolveClienteNombre(p),
      monto: Number(p.monto),
      medio_pago_admin: p.medio_pago_admin
        ? String(p.medio_pago_admin)
        : null,
      contexto_pago: p.contexto_pago ? String(p.contexto_pago) : null,
      confirmado_at: String(p.confirmado_at),
      recargo_datafono: Number(
        (p as { recargo_datafono?: number }).recargo_datafono ?? 0,
      ),
    })),
    egresosRaw: egresosRows.map((e) => ({
      id: String(e.id),
      concepto: String(e.concepto),
      beneficiario: e.beneficiario ? String(e.beneficiario) : null,
      monto: Number(e.monto),
      medio_pago: String(e.medio_pago),
      notas: e.notas ? String(e.notas) : null,
      created_at: String(e.created_at),
    })),
  });

  if (filtroPunto) {
    const actorPorDetalle = new Map<string, CajaCobroActor | null>();
    for (const v of vpRows) {
      actorPorDetalle.set(
        `tienda-${String(v.id)}`,
        actorDe("venta_producto", String(v.id)),
      );
    }
    for (const v of vmRows) {
      const actor = actorDe("venta_moto", String(v.id));
      actorPorDetalle.set(`moto-${String(v.id)}`, actor);
      actorPorDetalle.set(`moto-${String(v.id)}-efectivo`, actor);
      actorPorDetalle.set(`moto-${String(v.id)}-datafono`, actor);
    }
    for (const p of pagosRows) {
      const grafoActor = matchPagoDesdeGrafo(
        {
          id: String(p.id),
          monto: Number(p.monto),
          confirmadoAt: String(p.confirmado_at),
          compraId: p.user_moto_compra_id
            ? String(p.user_moto_compra_id)
            : null,
          userId: p.user_id != null ? Number(p.user_id) : null,
          contexto: p.contexto_pago ? String(p.contexto_pago) : null,
        },
        grafoHints,
      );
      actorPorDetalle.set(
        String(p.id),
        actorDe(
          "pago",
          String(p.id),
          p.confirmado_por ? String(p.confirmado_por) : null,
          grafoActor,
        ),
      );
    }
    for (const linea of informe.detalle) {
      const actor = actorPorDetalle.get(linea.id);
      if (!actor) continue;
      linea.etiqueta = etiquetaConActor(linea.etiqueta, actor);
    }
  }

  informe.fueraDeCaja = fueraDeCaja.sort(
    (a, b) => Date.parse(a.at) - Date.parse(b.at),
  );

  return {
    resumen: {
      ventasProducto,
      ventasMoto,
      entradas,
      salidas,
      cantidadVentasProducto: vpRows.length,
      cantidadVentasMoto: vmRows.length + abonosMoto.length,
    },
    movimientos,
    egresos: informe.egresosDetalle,
    informe,
    visitasResumen,
  };
}

function toSesionState(
  raw: Record<string, unknown>,
  resumen: CajaResumen,
  movimientos: CajaMovimientoRow[],
  egresos: CajaEgresoRow[],
  informe: CajaInformeIngresos,
  visitasResumen: CajaVisitasResumen,
): CajaSesionState {
  const montoApertura = Number(raw.monto_apertura);
  const montoCierre =
    raw.monto_cierre != null ? Number(raw.monto_cierre) : null;
  const closedAt = raw.closed_at ? String(raw.closed_at) : null;
  // Contar el cajón físico (con base). Transferencias no entran aquí.
  const efectivoEsperado = Number(informe.efectivo.esperadoEnCaja ?? 0);

  return {
    id: String(raw.id),
    fecha: String(raw.fecha),
    montoApertura,
    montoCierre,
    notasApertura: raw.notas_apertura ? String(raw.notas_apertura) : null,
    notasCierre: raw.notas_cierre ? String(raw.notas_cierre) : null,
    openedAt: String(raw.opened_at),
    closedAt,
    abierta: closedAt == null,
    resumen,
    movimientos,
    egresos,
    informe,
    visitasResumen,
    efectivoEsperado,
    diferencia: montoCierre != null ? montoCierre - efectivoEsperado : null,
  };
}

async function loadSesionStateFromRaw(
  raw: Record<string, unknown>,
  incluirVisitas: boolean,
): Promise<CajaSesionState> {
  // La caja física corresponde al punto; admin y punto ven el mismo cuadre
  // sin mezclar cobros ajenos al cajón.
  const { resumen, movimientos, egresos, informe, visitasResumen } =
    await fetchSesionData(
      String(raw.opened_at),
      raw.closed_at ? String(raw.closed_at) : null,
      String(raw.id),
      Number(raw.monto_apertura),
      String(raw.fecha),
      true,
      incluirVisitas,
    );

  return toSesionState(
    raw,
    resumen,
    movimientos,
    egresos,
    informe,
    visitasResumen,
  );
}

export async function getCajaSesionHoy(): Promise<CajaSesionState | null> {
  await requirePermiso("caja.ver");

  await requireAdminSession();
  const supabase = createAdminClient();
  const fecha = todayBogota();

  const { data, error } = await supabase
    .from("caja_sesiones")
    .select(CAJA_SESION_SELECT)
    .eq("fecha", fecha)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) return null;

  // Visitas domiciliarias cobradas en mostrador entran al cuadre del punto.
  return loadSesionStateFromRaw(data as Record<string, unknown>, true);
}

/**
 * Solo “¿caja abierta hoy?” — sin cuadre/grafo.
 * Para soft-nav de /venta y badges; el informe completo sigue en getCajaSesionHoy.
 */
export async function getCajaAbiertaHoy(): Promise<boolean> {
  await requirePermiso("caja.ver");
  await requireAdminSession();

  const supabase = createAdminClient();
  const fecha = todayBogota();

  const { data, error } = await supabase
    .from("caja_sesiones")
    .select("id, closed_at")
    .eq("fecha", fecha)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) return false;
  return data.closed_at == null;
}

export type CajaHistorialItem = {
  id: string;
  fecha: string;
  montoApertura: number;
  montoCierre: number | null;
  openedAt: string;
  closedAt: string | null;
  abierta: boolean;
};

/** Sesiones recientes para el historial (más nuevas primero). */
export async function listCajaHistorial(
  limit = 60,
): Promise<CajaHistorialItem[]> {
  await requirePermiso("caja.ver");
  await requireAdminSession();

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("caja_sesiones")
    .select("id, fecha, monto_apertura, monto_cierre, opened_at, closed_at")
    .order("fecha", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 120));

  if (error) throw new Error(error.message);

  return (data ?? []).map((row) => {
    const closedAt = row.closed_at ? String(row.closed_at) : null;
    return {
      id: String(row.id),
      fecha: String(row.fecha),
      montoApertura: Number(row.monto_apertura),
      montoCierre: row.monto_cierre != null ? Number(row.monto_cierre) : null,
      openedAt: String(row.opened_at),
      closedAt,
      abierta: closedAt == null,
    };
  });
}

/** Carga una sesión por id (hoy o días anteriores). */
export async function getCajaSesionById(
  sesionId: string,
): Promise<CajaSesionState | null> {
  await requirePermiso("caja.ver");

  await requireAdminSession();
  const id = z.string().uuid().parse(sesionId);
  const supabase = createAdminClient();

  const { data, error } = await supabase
    .from("caja_sesiones")
    .select(CAJA_SESION_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) return null;

  return loadSesionStateFromRaw(data as Record<string, unknown>, true);
}

type CajaPuntoCuadre = {
  fecha: string;
  montoApertura: number;
  detalle: CajaInformeIngresos["detalle"];
  egresos: CajaEgresoRow[];
  movimientos: CajaMovimientoRow[];
  pagos: CajaInformeIngresos["pagos"];
};

async function buildCajaPuntoCuadreFromRaw(
  raw: Record<string, unknown>,
): Promise<CajaPuntoCuadre> {
  const { movimientos, egresos, informe } = await fetchSesionData(
    String(raw.opened_at),
    raw.closed_at ? String(raw.closed_at) : null,
    String(raw.id),
    Number(raw.monto_apertura),
    String(raw.fecha),
    true,
  );

  return {
    fecha: String(raw.fecha),
    montoApertura: Number(raw.monto_apertura),
    detalle: informe.detalle ?? [],
    egresos,
    movimientos,
    pagos: informe.pagos ?? [],
  };
}

/**
 * Datos del cuadre del punto para el Excel CAJA BERA-SOLUCIONES PINILLA:
 * excluye cobros de otros usuarios y transferencias ajenas al cajón físico.
 */
export async function getCajaPuntoCuadreHoy(): Promise<CajaPuntoCuadre | null> {
  await requirePermiso("caja.ver");
  await requireAdminSession();
  const supabase = createAdminClient();
  const fecha = todayBogota();

  const { data, error } = await supabase
    .from("caja_sesiones")
    .select(CAJA_SESION_SELECT)
    .eq("fecha", fecha)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) return null;

  return buildCajaPuntoCuadreFromRaw(data as Record<string, unknown>);
}

/** Excel / cuadre de una sesión concreta (historial). */
export async function getCajaPuntoCuadreBySesionId(
  sesionId: string,
): Promise<CajaPuntoCuadre | null> {
  await requirePermiso("caja.ver");
  await requireAdminSession();
  const id = z.string().uuid().parse(sesionId);
  const supabase = createAdminClient();

  const { data, error } = await supabase
    .from("caja_sesiones")
    .select(CAJA_SESION_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) return null;

  return buildCajaPuntoCuadreFromRaw(data as Record<string, unknown>);
}

const aperturaSchema = z.object({
  montoApertura: z.number().int().positive("El efectivo inicial debe ser mayor a 0."),
  notas: z.string().trim().optional(),
});

export async function abrirCaja(input: z.infer<typeof aperturaSchema>) {
  await requirePermiso("caja.abrir");

  const session = await requireAdminSession();
  const parsed = aperturaSchema.parse(input);
  const supabase = createAdminClient();
  const fecha = todayBogota();

  const { data: existing } = await supabase
    .from("caja_sesiones")
    .select("id, closed_at")
    .eq("fecha", fecha)
    .maybeSingle();

  if (existing && !existing.closed_at) {
    throw new Error("La caja de hoy ya está abierta.");
  }
  if (existing?.closed_at) {
    throw new Error("La caja de hoy ya fue cerrada.");
  }

  const { data, error } = await supabase
    .from("caja_sesiones")
    .insert({
      fecha,
      monto_apertura: parsed.montoApertura,
      notas_apertura: parsed.notas || null,
      opened_by: session.userId ?? null,
    })
    .select(CAJA_SESION_SELECT)
    .single();

  if (error || !data) throw new Error(error?.message ?? "No se pudo abrir la caja.");

  revalidatePath("/caja");
  revalidatePath("/venta");
  return getCajaSesionHoy();
}

const cierreSchema = z.object({
  sesionId: z.string().uuid(),
  montoCierre: z.number().int().nonnegative(),
  notas: z.string().trim().optional(),
});

export async function cerrarCaja(input: z.infer<typeof cierreSchema>) {
  await requirePermiso("caja.abrir");

  const session = await requireAdminSession();
  const parsed = cierreSchema.parse(input);
  const supabase = createAdminClient();

  const { data: sesion, error: fetchError } = await supabase
    .from("caja_sesiones")
    .select(CAJA_SESION_SELECT)
    .eq("id", parsed.sesionId)
    .maybeSingle();

  if (fetchError) throw new Error(fetchError.message);
  if (!sesion) throw new Error("Sesión de caja no encontrada.");
  if (sesion.closed_at) throw new Error("La caja ya está cerrada.");

  const raw = sesion as Record<string, unknown>;
  const [completo, filtrado] = await Promise.all([
    fetchSesionData(
      String(raw.opened_at),
      null,
      parsed.sesionId,
      Number(raw.monto_apertura),
      String(raw.fecha),
      false,
    ),
    fetchSesionData(
      String(raw.opened_at),
      null,
      parsed.sesionId,
      Number(raw.monto_apertura),
      String(raw.fecha),
      true,
      false,
    ),
  ]);

  // Persiste el informe pleno para auditoría; el cuadre físico es el cajón
  // (con base), solo billetes — sin Nequi/Davivienda.
  const informeVista = filtrado.informe;
  const efectivoEsperado = Number(informeVista.efectivo.esperadoEnCaja ?? 0);
  const closedAt = new Date().toISOString();

  const { error } = await supabase
    .from("caja_sesiones")
    .update({
      monto_cierre: parsed.montoCierre,
      notas_cierre: parsed.notas || null,
      closed_at: closedAt,
      closed_by: session.userId ?? null,
      informe_cierre: completo.informe,
    })
    .eq("id", parsed.sesionId)
    .is("closed_at", null);

  if (error) throw new Error(error.message);

  revalidatePath("/caja");
  revalidatePath("/venta");

  const state = await getCajaSesionById(parsed.sesionId);
  return {
    state,
    informe: informeVista,
    efectivoEsperado,
    diferencia: parsed.montoCierre - efectivoEsperado,
  };
}

/** Reabre una caja cerrada para editar egresos/movimientos y volver a cerrar. */
export async function reabrirCaja(sesionId: string): Promise<CajaSesionState> {
  await requirePermiso("caja.abrir");
  await requireAdminSession();

  const id = z.string().uuid().parse(sesionId);
  const supabase = createAdminClient();

  const { data: sesion, error: fetchError } = await supabase
    .from("caja_sesiones")
    .select("id, closed_at")
    .eq("id", id)
    .maybeSingle();

  if (fetchError) throw new Error(fetchError.message);
  if (!sesion) throw new Error("Sesión de caja no encontrada.");
  if (!sesion.closed_at) throw new Error("La caja ya está abierta.");

  const { error } = await supabase
    .from("caja_sesiones")
    .update({
      closed_at: null,
      closed_by: null,
      monto_cierre: null,
      notas_cierre: null,
      informe_cierre: null,
    })
    .eq("id", id)
    .not("closed_at", "is", null);

  if (error) throw new Error(error.message);

  revalidatePath("/caja");
  revalidatePath("/venta");

  const state = await getCajaSesionById(id);
  if (!state) throw new Error("No se pudo cargar la caja reabierta.");
  return state;
}

const montoCierreSchema = z.object({
  sesionId: z.string().uuid(),
  montoCierre: z.number().int().nonnegative(),
  notas: z.string().trim().optional(),
});

/** Ajusta el monto de cierre de una caja ya cerrada (sin reabrir). */
export async function actualizarMontoCierreCaja(
  input: z.infer<typeof montoCierreSchema>,
): Promise<CajaSesionState> {
  await requirePermiso("caja.abrir");
  await requireAdminSession();

  const parsed = montoCierreSchema.parse(input);
  const supabase = createAdminClient();

  const { data: sesion, error: fetchError } = await supabase
    .from("caja_sesiones")
    .select("id, closed_at")
    .eq("id", parsed.sesionId)
    .maybeSingle();

  if (fetchError) throw new Error(fetchError.message);
  if (!sesion) throw new Error("Sesión de caja no encontrada.");
  if (!sesion.closed_at) {
    throw new Error("La caja está abierta. Usa cerrar caja o reabre y cierra.");
  }

  const { error } = await supabase
    .from("caja_sesiones")
    .update({
      monto_cierre: parsed.montoCierre,
      notas_cierre: parsed.notas || null,
    })
    .eq("id", parsed.sesionId)
    .not("closed_at", "is", null);

  if (error) throw new Error(error.message);

  revalidatePath("/caja");
  const state = await getCajaSesionById(parsed.sesionId);
  if (!state) throw new Error("No se pudo cargar la caja.");
  return state;
}

const movimientoSchema = z.object({
  sesionId: z.string().uuid(),
  tipo: z.enum(["entrada", "salida"]),
  monto: z.number().int().positive(),
  concepto: z.string().trim().min(1, "Indica el concepto."),
});

export async function registrarMovimientoCaja(
  input: z.infer<typeof movimientoSchema>,
) {
  await requirePermiso("caja.movimiento");

  const session = await requireAdminSession();
  const parsed = movimientoSchema.parse(input);
  const supabase = createAdminClient();

  const { data: sesion, error: fetchError } = await supabase
    .from("caja_sesiones")
    .select("id, closed_at")
    .eq("id", parsed.sesionId)
    .maybeSingle();

  if (fetchError) throw new Error(fetchError.message);
  if (!sesion) throw new Error("Sesión de caja no encontrada.");
  if (sesion.closed_at) throw new Error("La caja está cerrada.");

  const { data: creado, error } = await supabase
    .from("caja_movimientos")
    .insert({
      sesion_id: parsed.sesionId,
      tipo: parsed.tipo,
      monto: parsed.monto,
      concepto: parsed.concepto,
      created_by: session.userId ?? null,
    })
    .select("id")
    .single();

  if (error) throw new Error(error.message);

  revalidatePath("/caja");
  const state = await getCajaSesionById(parsed.sesionId);

  // Se devuelve el movimiento para poder imprimir su recibo de una vez.
  const movimiento: CajaMovimientoRow | null = creado?.id
    ? {
        id: String(creado.id),
        tipo: parsed.tipo,
        monto: parsed.monto,
        concepto: parsed.concepto,
        createdAt: new Date().toISOString(),
        usuario: session.username?.trim() || null,
      }
    : null;

  return { state, movimiento };
}

const egresoSchema = z.object({
  sesionId: z.string().uuid(),
  concepto: z.string().trim().min(1, "Indica el concepto del pago."),
  beneficiario: z.string().trim().optional(),
  monto: z.number().int().positive(),
  medioPago: z.enum(CAJA_MEDIO_EGRESO_VALUES),
  notas: z.string().trim().optional(),
});

export async function registrarEgresoCaja(input: z.infer<typeof egresoSchema>) {
  await requirePermiso("caja.movimiento");

  const session = await requireAdminSession();
  const parsed = egresoSchema.parse(input);
  const supabase = createAdminClient();

  const { data: sesion, error: fetchError } = await supabase
    .from("caja_sesiones")
    .select("id, closed_at")
    .eq("id", parsed.sesionId)
    .maybeSingle();

  if (fetchError) throw new Error(fetchError.message);
  if (!sesion) throw new Error("Sesión de caja no encontrada.");
  if (sesion.closed_at) throw new Error("La caja está cerrada.");

  const { error } = await supabase.from("caja_egresos").insert({
    sesion_id: parsed.sesionId,
    concepto: parsed.concepto,
    beneficiario: parsed.beneficiario || null,
    monto: parsed.monto,
    medio_pago: parsed.medioPago,
    notas: parsed.notas || null,
    created_by: session.userId ?? null,
  });

  if (error) throw new Error(error.message);

  revalidatePath("/caja");
  return getCajaSesionById(parsed.sesionId);
}

const cobroVisitaSchema = z.object({
  sesionId: z.string().uuid(),
  compraId: z.string().uuid(),
  userId: z.number().int().positive(),
  medioPagoAdmin: z
    .enum(["efectivo", "datafono", "nequi_nicolas", "davivienda", "bancolombia"])
    .optional()
    .default("efectivo"),
});

function medioPagoUsuarioFromAdmin(
  medio: MedioPagoAdmin,
): "nequi" | "davivienda" | "bancolombia" | "efectivo" | "datafono" {
  if (medio === "davivienda") return "davivienda";
  if (medio === "bancolombia") return "bancolombia";
  if (medio === "efectivo") return "efectivo";
  if (medio === "datafono") return "datafono";
  return "nequi";
}

export async function registrarCobroVisitaDesdeCaja(
  input: z.infer<typeof cobroVisitaSchema>,
): Promise<CajaSesionState | null> {
  await requirePermiso("caja.visita");

  const session = await requireAdminSession();
  const parsed = cobroVisitaSchema.parse(input);
  const supabase = createAdminClient();
  const confirmadoPor = session.username?.trim() || "admin";

  const { data: sesion, error: sesionError } = await supabase
    .from("caja_sesiones")
    .select("id, closed_at")
    .eq("id", parsed.sesionId)
    .maybeSingle();

  if (sesionError) throw new Error(sesionError.message);
  if (!sesion) throw new Error("Sesión de caja no encontrada.");
  if (sesion.closed_at) throw new Error("La caja está cerrada.");

  const { data: compra, error: compraError } = await supabase
    .from("user_moto_compra")
    .select(
      "id, user_id, monto_visita_monto, estado, cuota_inicial_monto, monto_cuota_periodo",
    )
    .eq("id", parsed.compraId)
    .eq("user_id", parsed.userId)
    .maybeSingle();

  if (compraError) throw new Error(compraError.message);
  if (!compra) throw new Error("Compra no encontrada.");
  if (compra.estado === "cancelada") {
    throw new Error("No se puede registrar la visita en este estado.");
  }

  const { data: pagos, error: pagosError } = await supabase
    .from("pagos")
    .select(
      "id, monto, contexto_pago, estado, medio_pago_admin, user_moto_compra_id, user_id, referencia, comprobante_url, origen, reportado_at, confirmado_at, confirmado_por, fecha_comprobante, tarifa_objetivo_id, notas_admin, created_at, updated_at, dias_cubiertos, medio_pago_usuario, recargo_datafono",
    )
    .eq("user_moto_compra_id", parsed.compraId)
    .eq("estado", "confirmado");

  if (pagosError) throw new Error(pagosError.message);

  const faltante = faltanteConcepto(
    compra as UserMotoCompraRow,
    (pagos ?? []) as PagoRow[],
    "visita",
  );

  if (faltante <= 0) {
    throw new Error("La visita de este cliente ya está registrada como cobrada.");
  }

  const now = new Date().toISOString();
  const referencia = `VIS-${Date.now()}`;

  const { data: pagoInsertado, error: insertError } = await supabase
    .from("pagos")
    .insert({
      user_moto_compra_id: parsed.compraId,
      user_id: parsed.userId,
      monto: faltante,
      medio_pago_usuario: medioPagoUsuarioFromAdmin(parsed.medioPagoAdmin),
      medio_pago_admin: parsed.medioPagoAdmin,
      referencia,
      comprobante_url: null,
      origen: "admin",
      estado: "confirmado",
      confirmado_at: now,
      confirmado_por: confirmadoPor,
      fecha_comprobante: now,
      contexto_pago: "visita",
      notas_admin: "Cobro visita · registrado en caja",
      recargo_datafono: recargoDatafonoParaMedio(
        parsed.medioPagoAdmin,
        faltante,
      ),
    })
    .select("id")
    .single();

  if (insertError) throw new Error(insertError.message);

  if (pagoInsertado?.id) {
    const { registrarCajaCobroActor } = await import(
      "@/lib/caja/caja-cobro-actor"
    );
    await registrarCajaCobroActor({
      origen: "pago",
      ref: String(pagoInsertado.id),
      userId: session.userId ?? null,
      usuario: confirmadoPor,
    });
  }

  revalidatePath("/caja");
  revalidatePath(`/clientes/${parsed.userId}`);
  revalidatePath("/inbox");
  return getCajaSesionById(parsed.sesionId);
}
