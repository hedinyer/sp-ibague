import {
  CONTEXTO_PAGO_LABELS,
  FRECUENCIA_LABELS,
  MEDIO_PAGO_ADMIN_LABELS,
  type ClientPipeline,
  type ContextoPago,
  type PagoRow,
  type TarifaPagadaRow,
} from "@/lib/pipeline/types";
import {
  addDaysYmd,
  applyAsesoraMarks,
  enumerateDays,
  pendingDays,
  todayBogotaYmd,
  weekdayIndexUtc,
  ymdFromInstant,
} from "@/lib/pipeline/asesora-calendario";
import { formatCop } from "@/lib/utils/format-cop";
import { formatDate, formatDateOnly } from "@/lib/utils/format-date";

const WEEKDAYS_SHORT = ["L", "M", "M", "J", "V", "S", "D"];
const WEEKDAYS_LONG = [
  "domingo",
  "lunes",
  "martes",
  "miércoles",
  "jueves",
  "viernes",
  "sábado",
];
const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

const CONTEXTOS_NO_CUOTA: ContextoPago[] = [
  "inicial",
  "visita",
  "liquidacion",
  "producto_inicial",
  "producto_cuota",
];

export type InformePago = {
  id: string;
  fechaLabel: string;
  ymd: string | null;
  monto: number;
  montoLabel: string;
  cuotas: 1 | 2 | 0;
  contexto: string;
  medio: string;
  referencia: string | null;
  comprobanteUrl: string | null;
  imageDataUri: string | null;
};

export type InformeCalMonth = {
  title: string;
  weekdayHeaders: string[];
  cells: { label: string; tone: "empty" | "paid" | "pending" | "future" }[];
};

export type InformeTalonarioRow = {
  numero: number;
  fecha: string;
  weekday: string;
  estado: string;
  monto: string;
};

export type InformeHistorial = {
  generadoEn: string;
  clienteNombre: string;
  cedula: string;
  celular: string;
  moto: string;
  placa: string;
  frecuencia: string;
  esDiario: boolean;
  cuotaLabel: string;
  cuota: number;
  fechaEntrega: string;
  inicioCuotas: string;
  totalPagadoLabel: string;
  cuotasCubiertas: number;
  diasHastaHoy: number;
  pendientes: { ymd: string; label: string }[];
  adeudadoLabel: string;
  criterio: string;
  conclusion: string;
  calendarMonths: InformeCalMonth[];
  talonario: InformeTalonarioRow[];
  pagos: InformePago[];
};

function isCuotaTarifa(tarifa: TarifaPagadaRow): boolean {
  return tarifa.tipo !== "multa";
}

function isPagoDeCuota(pago: PagoRow): boolean {
  if (!pago.contexto_pago) return true;
  return !CONTEXTOS_NO_CUOTA.includes(pago.contexto_pago);
}

function weekdayLong(ymd: string): string {
  return WEEKDAYS_LONG[weekdayIndexUtc(ymd)] ?? "";
}

function formatYmdHuman(ymd: string): string {
  return `${weekdayLong(ymd)} ${formatDateOnly(ymd)}`;
}

function medioLabel(pago: PagoRow): string {
  if (pago.medio_pago_admin) {
    return MEDIO_PAGO_ADMIN_LABELS[pago.medio_pago_admin] ?? pago.medio_pago_admin;
  }
  return "—";
}

function contextoLabel(pago: PagoRow): string {
  if (!pago.contexto_pago) return "Pago";
  return CONTEXTO_PAGO_LABELS[pago.contexto_pago];
}

function monthTitle(ymd: string): string {
  const [y, m] = ymd.split("-").map(Number);
  const name = MONTHS[m - 1] ?? "";
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${y}`;
}

function buildCalendarMonths(
  inicio: string,
  hoy: string,
  marked: Set<string>,
  pending: Set<string>,
): InformeCalMonth[] {
  const months: InformeCalMonth[] = [];
  let cursor = `${inicio.slice(0, 7)}-01`;
  const lastMonth = `${hoy.slice(0, 7)}-01`;
  while (cursor <= lastMonth) {
    const [y, m] = cursor.split("-").map(Number);
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const firstWeekday = weekdayIndexUtc(cursor);
    const mondayOffset = (firstWeekday + 6) % 7;
    const cells: InformeCalMonth["cells"] = [];
    for (let i = 0; i < mondayOffset; i++) {
      cells.push({ label: "", tone: "empty" });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const ymd = `${cursor.slice(0, 8)}${String(day).padStart(2, "0")}`;
      let tone: InformeCalMonth["cells"][number]["tone"] = "empty";
      if (ymd >= inicio && ymd <= hoy) {
        tone = pending.has(ymd) ? "pending" : marked.has(ymd) ? "paid" : "pending";
      } else if (ymd > hoy && ymd.slice(0, 7) === hoy.slice(0, 7)) {
        tone = "future";
      }
      cells.push({ label: String(day), tone });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ label: "", tone: "empty" });
    }
    months.push({
      title: monthTitle(cursor),
      weekdayHeaders: WEEKDAYS_SHORT,
      cells,
    });
    cursor =
      m === 12
        ? `${y + 1}-01-01`
        : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  }
  return months;
}

function sortPagosAsc(pagos: PagoRow[]): PagoRow[] {
  return [...pagos].sort((a, b) => {
    const da = ymdFromInstant(a.fecha_comprobante ?? a.confirmado_at) ?? "";
    const db = ymdFromInstant(b.fecha_comprobante ?? b.confirmado_at) ?? "";
    if (da !== db) return da.localeCompare(db);
    return (a.confirmado_at ?? "").localeCompare(b.confirmado_at ?? "");
  });
}

export function buildInformeHistorial(
  pipeline: ClientPipeline,
  hoy = todayBogotaYmd(),
): InformeHistorial {
  const compra = pipeline.compra;
  if (!compra) {
    throw new Error("Este cliente no tiene cartera de renting.");
  }

  const cuota = compra.monto_cuota_periodo;
  const esDiario = compra.frecuencia_pago === "diario";
  const cuotas = pipeline.tarifas.filter(isCuotaTarifa);
  const inicio =
    cuotas[0]?.fecha_vencimiento?.slice(0, 10) ??
    ymdFromInstant(compra.fecha_entrega) ??
    hoy;

  const pagosAsc = sortPagosAsc(pipeline.pagos);
  const receipts = pagosAsc
    .filter(isPagoDeCuota)
    .map((pago) => {
      const ymd = ymdFromInstant(pago.fecha_comprobante ?? pago.confirmado_at);
      return ymd ? { ymd, monto: pago.monto } : null;
    })
    .filter((row): row is { ymd: string; monto: number } => row != null);

  const marked = esDiario
    ? applyAsesoraMarks({ inicio, receipts, cuota })
    : new Set(
        cuotas
          .filter((t) => t.estado === "pagada" && t.fecha_vencimiento <= hoy)
          .map((t) => t.fecha_vencimiento.slice(0, 10)),
      );

  const pendientesYmd = esDiario
    ? pendingDays(inicio, hoy, marked)
    : cuotas
        .filter(
          (t) =>
            t.fecha_vencimiento <= hoy &&
            t.estado !== "pagada" &&
            t.estado !== "refinanciada",
        )
        .map((t) => t.fecha_vencimiento.slice(0, 10));

  const pendingSet = new Set(pendientesYmd);
  const diasHastaHoy = enumerateDays(inicio, hoy).length;
  const cuotasCubiertas = esDiario
    ? [...marked].filter((d) => d >= inicio && d <= hoy).length
    : cuotas.filter((t) => t.estado === "pagada").length;

  const totalPagado = pipeline.pagos.reduce((sum, p) => sum + p.monto, 0);
  const adeudado = pendientesYmd.length * cuota;

  const criterio = esDiario
    ? "Un pago de una cuota cubre el día del comprobante. Un pago de dos cuotas cubre primero los dos días anteriores si estaban libres; el sobrante queda en el día del comprobante. Un pago de una cuota no rellena huecos viejos."
    : "Pendientes según el talonario: cuotas con vencimiento hasta hoy que no están pagadas.";

  const pendientes = pendientesYmd.map((ymd) => ({
    ymd,
    label: formatYmdHuman(ymd),
  }));

  const conclusion =
    pendientes.length === 0
      ? "A la fecha de este informe no hay cuotas pendientes según el criterio anterior."
      : `A la fecha de este informe quedan pendientes ${pendientes.length} cuota${pendientes.length === 1 ? "" : "s"} (${formatCop(adeudado)}): ${pendientes.map((p) => p.label).join("; ")}.`;

  const talonario: InformeTalonarioRow[] = esDiario
    ? enumerateDays(inicio, hoy).map((ymd, i) => ({
        numero: i + 1,
        fecha: formatDateOnly(ymd),
        weekday: weekdayLong(ymd),
        estado: pendingSet.has(ymd) ? "Pendiente" : "Cubierto",
        monto: formatCop(cuota),
      }))
    : cuotas
        .filter((t) => t.fecha_vencimiento <= addDaysYmd(hoy, 14))
        .map((t) => ({
          numero: t.numero_periodo,
          fecha: formatDateOnly(t.fecha_vencimiento),
          weekday: weekdayLong(t.fecha_vencimiento.slice(0, 10)),
          estado:
            t.estado === "pagada"
              ? "Pagada"
              : t.fecha_vencimiento <= hoy
                ? "Pendiente"
                : "Por vencer",
          monto: formatCop(t.monto_esperado),
        }));

  const pagos: InformePago[] = pagosAsc.map((pago) => {
    const ymd = ymdFromInstant(pago.fecha_comprobante ?? pago.confirmado_at);
    return {
      id: pago.id,
      fechaLabel: formatDate(pago.fecha_comprobante ?? pago.confirmado_at),
      ymd,
      monto: pago.monto,
      montoLabel: formatCop(pago.monto),
      cuotas: isPagoDeCuota(pago) ? (pago.monto >= cuota * 2 - 1000 ? 2 : 1) : 0,
      contexto: contextoLabel(pago),
      medio: medioLabel(pago),
      referencia: pago.referencia,
      comprobanteUrl: pago.comprobante_url,
      imageDataUri: null,
    };
  });

  return {
    generadoEn: formatDate(new Date().toISOString()),
    clienteNombre: pipeline.displayName,
    cedula: pipeline.user.user,
    celular: pipeline.visita?.cliente_celular?.trim() || "—",
    moto: `${compra.modelo} · ${compra.color}`,
    placa: compra.placa?.trim() || "—",
    frecuencia: FRECUENCIA_LABELS[compra.frecuencia_pago],
    esDiario,
    cuotaLabel: formatCop(cuota),
    cuota,
    fechaEntrega: formatDateOnly(compra.fecha_entrega),
    inicioCuotas: formatDateOnly(inicio),
    totalPagadoLabel: formatCop(totalPagado),
    cuotasCubiertas,
    diasHastaHoy,
    pendientes,
    adeudadoLabel: formatCop(adeudado),
    criterio,
    conclusion,
    calendarMonths: esDiario
      ? buildCalendarMonths(inicio, hoy, marked, pendingSet)
      : [],
    talonario,
    pagos,
  };
}
