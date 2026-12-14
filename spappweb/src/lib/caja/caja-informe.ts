import { CONTEXTO_PAGO_LABELS, MEDIO_PAGO_ADMIN_LABELS } from "@/lib/pipeline/types";
import type { MedioPagoAdminStored } from "@/lib/pipeline/types";
import {
  CAJA_MEDIO_EGRESO_LABELS,
  classifyMedioPago,
  type CajaMedioEgreso,
} from "@/lib/caja/caja-medios";
import { auditarConsecutivos, type AuditoriaConsecutivos } from "@/lib/caja/consecutivos";
import {
  VENTA_MEDIO_PAGO_LABELS,
  type VentaMedioPago,
} from "@/lib/venta/medios-pago";

export interface CajaPagoConfirmadoRow {
  id: string;
  userId?: number;
  clienteNombre?: string;
  monto: number;
  medio: MedioPagoAdminStored | "efectivo";
  medioLabel: string;
  contexto: string | null;
  contextoLabel: string;
  confirmadoAt: string;
  /** Recargo 5% Datáfono; no forma parte del abono. */
  recargoDatafono?: number;
}

export interface CajaVisitaPendiente {
  userId: number;
  compraId: string;
  clienteNombre: string;
  montoEsperado: number;
  montoRecibido: number;
  faltante: number;
}

export interface CajaVisitaCobrada {
  pagoId: string;
  userId: number;
  clienteNombre: string;
  monto: number;
  medioLabel: string;
  confirmadoAt: string;
}

export interface CajaVisitasResumen {
  cobradas: CajaVisitaCobrada[];
  pendientes: CajaVisitaPendiente[];
  totalCobradoSesion: number;
  totalPendiente: number;
}

export interface CajaDetalleLinea {
  id: string;
  etiqueta: string;
  medioLabel: string;
  monto: number;
  at: string;
  soloFecha?: boolean;
  /** Recargo 5% Datáfono acumulado/asociado a esta línea. */
  recargoDatafono?: number;
}

export interface CajaEgresoRow {
  id: string;
  concepto: string;
  beneficiario: string | null;
  monto: number;
  medio: CajaMedioEgreso;
  medioLabel: string;
  notas: string | null;
  createdAt: string;
}

export interface CajaInformeEgresos {
  efectivo: number;
  nequi: number;
  davivienda: number;
  total: number;
  cantidad: number;
}

export interface CajaInformeIngresos {
  efectivo: {
    apertura: number;
    ventasProducto: number;
    ventasMoto: number;
    /** Tarifas cobradas en efectivo (contexto tarifa). */
    pagosTarifaEfectivo: number;
    /** Otros cobros crédito en efectivo (inicial, adelantada, producto…). */
    pagosCreditoOtros: number;
    /**
     * Compat: todos los cobros crédito en efectivo excepto visita
     * (= tarifas + otros).
     */
    pagosCredito: number;
    pagosVisitaEfectivo: number;
    entradasManuales: number;
    salidasManuales: number;
    pagosSalida: number;
    esperadoEnCaja: number;
  };
  nequi: {
    monto: number;
    cantidad: number;
    pagosCredito: number;
    pagosSalida: number;
  };
  davivienda: {
    monto: number;
    cantidad: number;
    pagosCredito: number;
    pagosSalida: number;
  };
  ingresosDia: number;
  egresosDia: number;
  netoDia: number;
  totalRecaudado: number;
  visitas: {
    monto: number;
    cantidad: number;
  };
  pagos: CajaPagoConfirmadoRow[];
  /** Cada venta o cobro del día, con la hora en que entró. */
  detalle: CajaDetalleLinea[];
  /** Cobros registrados cuyo efectivo no está en el cajón. */
  fueraDeCaja?: CajaDetalleLinea[];
  egresos: CajaInformeEgresos;
  egresosDetalle: CajaEgresoRow[];
  /** Rango y auditoría de consecutivos POS del turno (solo tiques de tienda). */
  consecutivos?: AuditoriaConsecutivos;
}

function medioLabel(medio: string | null): string {
  if (!medio) return "Sin medio";
  if (medio in MEDIO_PAGO_ADMIN_LABELS) {
    return MEDIO_PAGO_ADMIN_LABELS[medio as MedioPagoAdminStored];
  }
  if (medio in VENTA_MEDIO_PAGO_LABELS) {
    return VENTA_MEDIO_PAGO_LABELS[medio as VentaMedioPago];
  }
  if (medio in CAJA_MEDIO_EGRESO_LABELS) {
    return CAJA_MEDIO_EGRESO_LABELS[medio as CajaMedioEgreso];
  }
  return medio;
}

/**
 * Efectivo esperado a entregar: ingresos en efectivo del día menos egresos y
 * salidas, descontando la base de apertura.
 */
export function efectivoEsperadoSinApertura(
  efectivo: Pick<CajaInformeIngresos["efectivo"], "esperadoEnCaja" | "apertura">,
): number {
  return Number(efectivo.esperadoEnCaja ?? 0) - Number(efectivo.apertura ?? 0);
}

/** Rellena campos nuevos en informes de cierre guardados antes de ciertos cambios. */
export function normalizeCajaInforme(
  informe: CajaInformeIngresos,
): CajaInformeIngresos {
  const e = informe.efectivo ?? ({} as CajaInformeIngresos["efectivo"]);
  const pagosCredito = Number(e.pagosCredito ?? 0);
  const pagosTarifaEfectivo = Number(e.pagosTarifaEfectivo ?? 0);
  const pagosCreditoOtros = Number(
    e.pagosCreditoOtros ?? Math.max(0, pagosCredito - pagosTarifaEfectivo),
  );

  return {
    ...informe,
    efectivo: {
      ...e,
      pagosTarifaEfectivo,
      pagosCreditoOtros,
      pagosCredito,
      pagosVisitaEfectivo: Number(e.pagosVisitaEfectivo ?? 0),
    },
    detalle: informe.detalle ?? [],
    fueraDeCaja: informe.fueraDeCaja ?? [],
    consecutivos: informe.consecutivos,
  };
}

export function buildCajaInforme(input: {
  montoApertura: number;
  ventasProducto: number;
  ventasMoto: number;
  entradas: number;
  salidas: number;
  ventasProductoRaw?: Array<{
    id: string;
    consecutivo?: number | null;
    clienteNombre: string | null;
    nombres: string[];
    monto: number;
    medio: string | null;
    at: string;
    recargoDatafono?: number;
  }>;
  ventasMotoRaw?: Array<{
    id: string;
    clienteNombre: string | null;
    modelo: string | null;
    monto: number;
    medio: string | null;
    at: string;
    recargoDatafono?: number;
  }>;
  pagosRaw: Array<{
    id: string;
    user_id?: number;
    cliente_nombre?: string | null;
    monto: number;
    medio_pago_admin: string | null;
    contexto_pago: string | null;
    confirmado_at: string;
    recargo_datafono?: number;
  }>;
  /**
   * Todos los tiques de tienda del turno, anulados incluidos. La numeración se
   * audita con ellos aunque la venta anulada no sume dinero.
   */
  tiquesRaw?: Array<{
    consecutivo: number;
    anuladaAt: string | null;
    anulacionMotivo: string | null;
  }>;
  /** Último consecutivo del turno anterior, para verificar continuidad. */
  hastaSesionAnterior?: number | null;
  egresosRaw: Array<{
    id: string;
    concepto: string;
    beneficiario: string | null;
    monto: number;
    medio_pago: string;
    notas: string | null;
    created_at: string;
  }>;
}): CajaInformeIngresos {
  const pagos: CajaPagoConfirmadoRow[] = input.pagosRaw.map((p) => {
    const contexto = p.contexto_pago;
    const contextoLabel =
      contexto && contexto in CONTEXTO_PAGO_LABELS
        ? CONTEXTO_PAGO_LABELS[contexto as keyof typeof CONTEXTO_PAGO_LABELS]
        : "Pago crédito";
    return {
      id: p.id,
      userId: p.user_id,
      clienteNombre: p.cliente_nombre ?? undefined,
      monto: p.monto,
      medio: (p.medio_pago_admin ?? "efectivo") as MedioPagoAdminStored | "efectivo",
      medioLabel: medioLabel(p.medio_pago_admin),
      contexto,
      contextoLabel,
      confirmadoAt: p.confirmado_at,
      recargoDatafono: Number(p.recargo_datafono ?? 0) || 0,
    };
  });

  const egresosDetalle: CajaEgresoRow[] = input.egresosRaw.map((e) => ({
    id: e.id,
    concepto: e.concepto,
    beneficiario: e.beneficiario,
    monto: e.monto,
    medio: e.medio_pago as CajaMedioEgreso,
    medioLabel: CAJA_MEDIO_EGRESO_LABELS[e.medio_pago as CajaMedioEgreso],
    notas: e.notas,
    createdAt: e.created_at,
  }));

  let pagosEfectivo = 0;
  let pagosTarifaEfectivo = 0;
  let pagosCreditoOtros = 0;
  let pagosVisitaEfectivo = 0;
  let pagosNequi = 0;
  let pagosDavivienda = 0;
  let pagosOtros = 0;
  let pagosVisita = 0;
  let countVisita = 0;
  let countNequi = 0;
  let countDavivienda = 0;

  for (const p of pagos) {
    const kind = classifyMedioPago(p.medio);
    const isVisita = p.contexto === "visita";
    const isTarifa = p.contexto === "tarifa";

    if (isVisita) {
      pagosVisita += p.monto;
      countVisita += 1;
      if (kind === "efectivo") pagosVisitaEfectivo += p.monto;
    }

    if (kind === "efectivo") {
      pagosEfectivo += p.monto;
      if (!isVisita) {
        if (isTarifa) pagosTarifaEfectivo += p.monto;
        else pagosCreditoOtros += p.monto;
      }
    } else if (kind === "nequi") {
      pagosNequi += p.monto;
      countNequi += 1;
    } else if (kind === "davivienda") {
      pagosDavivienda += p.monto;
      countDavivienda += 1;
    } else {
      // datáfono / otros: no suman al cajón, sí al recaudado del día
      pagosOtros += p.monto + (p.recargoDatafono ?? 0);
    }
  }

  // Ventas tienda/moto por transferencia también van a Nequi/Davivienda
  // (antes solo aparecían si el cobro venía de `pagos`).
  let ventasTransferNequi = 0;
  let ventasTransferDavivienda = 0;
  let ventasTransferOtros = 0;
  for (const v of [
    ...(input.ventasProductoRaw ?? []),
    ...(input.ventasMotoRaw ?? []),
  ]) {
    if (v.monto <= 0) continue;
    const kind = classifyMedioPago(v.medio);
    if (kind === "nequi") {
      ventasTransferNequi += v.monto;
      countNequi += 1;
    } else if (kind === "davivienda") {
      ventasTransferDavivienda += v.monto;
      countDavivienda += 1;
    } else if (kind === "otro") {
      ventasTransferOtros += v.monto + (v.recargoDatafono ?? 0);
    }
  }
  const totalNequi = pagosNequi + ventasTransferNequi;
  const totalDavivienda = pagosDavivienda + ventasTransferDavivienda;
  const totalOtros = pagosOtros + ventasTransferOtros;

  const pagosCreditoEfectivo = pagosTarifaEfectivo + pagosCreditoOtros;

  let egresoEfectivo = 0;
  let egresoNequi = 0;
  let egresoDavivienda = 0;

  for (const e of egresosDetalle) {
    if (e.medio === "efectivo") egresoEfectivo += e.monto;
    else if (e.medio === "nequi") egresoNequi += e.monto;
    else if (e.medio === "davivienda") egresoDavivienda += e.monto;
  }

  const detalle: CajaDetalleLinea[] = [];

  for (const v of input.ventasProductoRaw ?? []) {
    // Incluye facturas en $0 (fiado / cobro vacío) para trazabilidad y Excel.
    if (v.monto < 0) continue;
    const cosas = v.nombres.filter(Boolean).slice(0, 2).join(", ");
    const quien = v.clienteNombre?.trim();
    const que = cosas || quien || "Productos";
    const tique =
      v.consecutivo != null
        ? `${String(v.consecutivo).padStart(6, "0")} · `
        : "";
    detalle.push({
      id: `tienda-${v.id}`,
      etiqueta:
        quien && cosas
          ? `${tique}Tienda · ${cosas} · ${quien}`
          : `${tique}Tienda · ${que}`,
      medioLabel: medioLabel(v.medio),
      monto: v.monto,
      at: v.at,
      recargoDatafono: v.recargoDatafono ?? 0,
    });
  }

  for (const v of input.ventasMotoRaw ?? []) {
    if (v.monto < 0) continue;
    const quien = v.clienteNombre?.trim();
    const modelo = v.modelo?.trim();
    const medio = medioLabel(v.medio);
    // Medio en la etiqueta: en Excel cada fila mixto (efectivo/datáfono) se lee aparte.
    detalle.push({
      id: `moto-${v.id}`,
      etiqueta: ["Moto", modelo, quien, medio].filter(Boolean).join(" · "),
      medioLabel: medio,
      monto: v.monto,
      at: v.at,
      recargoDatafono: v.recargoDatafono ?? 0,
    });
  }

  for (const p of pagos) {
    detalle.push({
      id: p.id,
      etiqueta: [p.clienteNombre, p.contextoLabel].filter(Boolean).join(" · "),
      medioLabel: p.medioLabel,
      monto: p.monto,
      at: p.confirmadoAt,
      recargoDatafono: p.recargoDatafono ?? 0,
    });
  }

  detalle.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

  const egresosDia =
    egresoEfectivo + egresoNequi + egresoDavivienda;

  // ventasProducto/Moto en input ya son solo efectivo físico.
  const ingresosDia =
    input.ventasProducto +
    input.ventasMoto +
    pagosEfectivo +
    totalNequi +
    totalDavivienda +
    totalOtros +
    input.entradas -
    input.salidas;

  const esperadoEnCaja =
    input.montoApertura +
    input.ventasProducto +
    input.ventasMoto +
    pagosEfectivo +
    input.entradas -
    input.salidas -
    egresoEfectivo;

  return {
    efectivo: {
      apertura: input.montoApertura,
      ventasProducto: input.ventasProducto,
      ventasMoto: input.ventasMoto,
      pagosTarifaEfectivo,
      pagosCreditoOtros,
      pagosCredito: pagosCreditoEfectivo,
      pagosVisitaEfectivo,
      entradasManuales: input.entradas,
      salidasManuales: input.salidas,
      pagosSalida: egresoEfectivo,
      esperadoEnCaja,
    },
    nequi: {
      monto: totalNequi,
      cantidad: countNequi,
      pagosCredito: totalNequi,
      pagosSalida: egresoNequi,
    },
    davivienda: {
      monto: totalDavivienda,
      cantidad: countDavivienda,
      pagosCredito: totalDavivienda,
      pagosSalida: egresoDavivienda,
    },
    ingresosDia,
    egresosDia,
    netoDia: ingresosDia - egresosDia,
    totalRecaudado: ingresosDia + input.montoApertura,
    visitas: {
      monto: pagosVisita,
      cantidad: countVisita,
    },
    pagos,
    detalle,
    consecutivos: auditarConsecutivos({
      numeros: (input.tiquesRaw ?? []).map((t) => t.consecutivo),
      anulados: (input.tiquesRaw ?? [])
        .filter((t) => t.anuladaAt != null)
        .map((t) => ({
          consecutivo: t.consecutivo,
          motivo: t.anulacionMotivo,
          at: t.anuladaAt,
        })),
      hastaSesionAnterior: input.hastaSesionAnterior ?? null,
    }),
    egresos: {
      efectivo: egresoEfectivo,
      nequi: egresoNequi,
      davivienda: egresoDavivienda,
      total: egresosDia,
      cantidad: egresosDetalle.length,
    },
    egresosDetalle,
  };
}
