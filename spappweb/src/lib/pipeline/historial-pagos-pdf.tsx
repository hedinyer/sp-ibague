import {
  Document,
  Image,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";
import { EMPRESA_PROPIETARIA } from "@/lib/contracts/contrato-renting-clausulas";
import type { InformeCalMonth, InformeHistorial } from "@/lib/pipeline/historial-pagos-informe";

const styles = StyleSheet.create({
  page: {
    paddingTop: 40,
    paddingBottom: 48,
    paddingHorizontal: 36,
    fontSize: 9,
    fontFamily: "Helvetica",
    color: "#1a1a1a",
  },
  brand: {
    fontSize: 8,
    fontFamily: "Helvetica-Bold",
    letterSpacing: 0.6,
    color: "#0f172a",
  },
  subtitle: { fontSize: 8, color: "#64748b", marginTop: 2 },
  title: {
    fontSize: 16,
    fontFamily: "Helvetica-Bold",
    marginTop: 14,
    marginBottom: 4,
  },
  cliente: { fontSize: 12, fontFamily: "Helvetica-Bold", marginBottom: 10 },
  kpis: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 },
  kpi: {
    width: "23%",
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 4,
    padding: 8,
  },
  kpiLabel: { fontSize: 7, color: "#64748b", marginBottom: 2 },
  kpiValue: { fontSize: 10, fontFamily: "Helvetica-Bold" },
  kpiWarn: { color: "#b91c1c" },
  section: { fontSize: 11, fontFamily: "Helvetica-Bold", marginTop: 12, marginBottom: 6 },
  body: { fontSize: 8.5, lineHeight: 1.4, color: "#334155" },
  row: { flexDirection: "row", gap: 12, marginBottom: 3 },
  label: { width: 110, color: "#64748b" },
  value: { flex: 1, fontFamily: "Helvetica-Bold" },
  pendingBox: {
    marginTop: 8,
    padding: 8,
    borderWidth: 1,
    borderColor: "#fecaca",
    backgroundColor: "#fef2f2",
    borderRadius: 4,
  },
  okBox: {
    marginTop: 8,
    padding: 8,
    borderWidth: 1,
    borderColor: "#bbf7d0",
    backgroundColor: "#f0fdf4",
    borderRadius: 4,
  },
  pendingItem: { fontSize: 9, fontFamily: "Helvetica-Bold", color: "#991b1b", marginTop: 2 },
  tableHeader: {
    flexDirection: "row",
    backgroundColor: "#f1f5f9",
    paddingVertical: 5,
    paddingHorizontal: 4,
    fontFamily: "Helvetica-Bold",
    fontSize: 8,
  },
  tableRow: {
    flexDirection: "row",
    paddingVertical: 4,
    paddingHorizontal: 4,
    borderBottomWidth: 0.5,
    borderBottomColor: "#e2e8f0",
    fontSize: 8,
  },
  colNum: { width: "10%" },
  colFecha: { width: "28%" },
  colDia: { width: "22%" },
  colEstado: { width: "20%" },
  colMonto: { width: "20%", textAlign: "right" },
  monthTitle: { fontSize: 10, fontFamily: "Helvetica-Bold", marginTop: 10, marginBottom: 4 },
  weekHead: { flexDirection: "row" },
  weekHeadCell: {
    width: "14.28%",
    textAlign: "center",
    fontSize: 7,
    color: "#64748b",
    marginBottom: 2,
  },
  weekRow: { flexDirection: "row" },
  dayCell: {
    width: "14.28%",
    height: 22,
    borderWidth: 0.5,
    borderColor: "#e2e8f0",
    alignItems: "center",
    justifyContent: "center",
  },
  dayPaid: { backgroundColor: "#dcfce7" },
  dayPending: { backgroundColor: "#fecaca" },
  dayFuture: { backgroundColor: "#f8fafc" },
  dayEmpty: { backgroundColor: "#ffffff" },
  dayText: { fontSize: 8 },
  legend: { flexDirection: "row", gap: 10, marginTop: 8, fontSize: 8, color: "#475569" },
  swatch: { width: 10, height: 10, marginRight: 4, borderWidth: 0.5, borderColor: "#cbd5e1" },
  legendItem: { flexDirection: "row", alignItems: "center" },
  pagoBlock: {
    marginBottom: 12,
    paddingBottom: 10,
    borderBottomWidth: 0.5,
    borderBottomColor: "#e2e8f0",
  },
  pagoTitle: { fontSize: 10, fontFamily: "Helvetica-Bold", marginBottom: 2 },
  pagoMeta: { fontSize: 8, color: "#475569", marginBottom: 1 },
  comprobante: {
    marginTop: 6,
    maxHeight: 280,
    objectFit: "contain",
  },
  noImg: { marginTop: 6, fontSize: 8, color: "#94a3b8" },
  footer: {
    position: "absolute",
    bottom: 20,
    left: 36,
    right: 36,
    fontSize: 7,
    color: "#94a3b8",
    flexDirection: "row",
    justifyContent: "space-between",
  },
});

function Kpi({
  label,
  value,
  warn,
}: {
  label: string;
  value: string;
  warn?: boolean;
}) {
  return (
    <View style={styles.kpi}>
      <Text style={styles.kpiLabel}>{label}</Text>
      <Text style={warn ? [styles.kpiValue, styles.kpiWarn] : styles.kpiValue}>
        {value}
      </Text>
    </View>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

function CalendarMonth({ month }: { month: InformeCalMonth }) {
  const rows: InformeCalMonth["cells"][] = [];
  for (let i = 0; i < month.cells.length; i += 7) {
    rows.push(month.cells.slice(i, i + 7));
  }
  return (
    <View wrap={false}>
      <Text style={styles.monthTitle}>{month.title}</Text>
      <View style={styles.weekHead}>
        {month.weekdayHeaders.map((d, i) => (
          <Text key={`${d}-${i}`} style={styles.weekHeadCell}>
            {d}
          </Text>
        ))}
      </View>
      {rows.map((row, ri) => (
        <View key={ri} style={styles.weekRow}>
          {row.map((cell, ci) => (
            <View
              key={ci}
              style={[
                styles.dayCell,
                cell.tone === "paid"
                  ? styles.dayPaid
                  : cell.tone === "pending"
                    ? styles.dayPending
                    : cell.tone === "future"
                      ? styles.dayFuture
                      : styles.dayEmpty,
              ]}
            >
              <Text style={styles.dayText}>{cell.label}</Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

function Footer({ informe }: { informe: InformeHistorial }) {
  return (
    <View style={styles.footer} fixed>
      <Text>
        {EMPRESA_PROPIETARIA.razonSocial} · {informe.placa} · {informe.cedula}
      </Text>
      <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
    </View>
  );
}

export function HistorialPagosPdfDoc({ informe }: { informe: InformeHistorial }) {
  return (
    <Document
      title={`Historial de pagos · ${informe.clienteNombre}`}
      author={EMPRESA_PROPIETARIA.razonSocial}
    >
      <Page size="LETTER" style={styles.page}>
        <Text style={styles.brand}>{EMPRESA_PROPIETARIA.razonSocial}</Text>
        <Text style={styles.subtitle}>Informe generado {informe.generadoEn}</Text>
        <Text style={styles.title}>Historial de pagos</Text>
        <Text style={styles.cliente}>{informe.clienteNombre}</Text>

        <Field label="Documento" value={informe.cedula} />
        <Field label="Celular" value={informe.celular} />
        <Field label="Moto" value={informe.moto} />
        <Field label="Placa" value={informe.placa} />
        <Field label="Frecuencia" value={informe.frecuencia} />
        <Field label="Cuota" value={informe.cuotaLabel} />
        <Field label="Entrega" value={informe.fechaEntrega} />
        <Field label="Inicio de cuotas" value={informe.inicioCuotas} />

        <View style={styles.kpis}>
          <Kpi label="Total pagado" value={informe.totalPagadoLabel} />
          <Kpi
            label="Cuotas cubiertas"
            value={`${informe.cuotasCubiertas} / ${informe.diasHastaHoy || informe.cuotasCubiertas}`}
          />
          <Kpi
            label="Pendientes"
            value={String(informe.pendientes.length)}
            warn={informe.pendientes.length > 0}
          />
          <Kpi
            label="Adeudado"
            value={informe.adeudadoLabel}
            warn={informe.pendientes.length > 0}
          />
        </View>

        <Text style={styles.section}>Criterio de asignación</Text>
        <Text style={styles.body}>{informe.criterio}</Text>

        <View style={informe.pendientes.length > 0 ? styles.pendingBox : styles.okBox}>
          <Text style={styles.body}>{informe.conclusion}</Text>
          {informe.pendientes.map((p) => (
            <Text key={p.ymd} style={styles.pendingItem}>
              · {p.label}
            </Text>
          ))}
        </View>
        <Footer informe={informe} />
      </Page>

      {informe.calendarMonths.length > 0 ? (
        <Page size="LETTER" style={styles.page}>
          <Text style={styles.brand}>{EMPRESA_PROPIETARIA.razonSocial}</Text>
          <Text style={styles.title}>Calendario de cuotas</Text>
          <Text style={styles.body}>
            Verde: cubierto. Rojo: pendiente. Gris: día futuro.
          </Text>
          {informe.calendarMonths.map((month) => (
            <CalendarMonth key={month.title} month={month} />
          ))}
          <View style={styles.legend}>
            <View style={styles.legendItem}>
              <View style={[styles.swatch, styles.dayPaid]} />
              <Text>Cubierto</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.swatch, styles.dayPending]} />
              <Text>Pendiente</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.swatch, styles.dayFuture]} />
              <Text>Futuro</Text>
            </View>
          </View>
          <Footer informe={informe} />
        </Page>
      ) : null}

      <Page size="LETTER" style={styles.page}>
        <Text style={styles.brand}>{EMPRESA_PROPIETARIA.razonSocial}</Text>
        <Text style={styles.title}>Talonario</Text>
        <View style={styles.tableHeader}>
          <Text style={styles.colNum}>#</Text>
          <Text style={styles.colFecha}>Fecha</Text>
          <Text style={styles.colDia}>Día</Text>
          <Text style={styles.colEstado}>Estado</Text>
          <Text style={styles.colMonto}>Cuota</Text>
        </View>
        {informe.talonario.map((row) => (
          <View key={`${row.numero}-${row.fecha}`} style={styles.tableRow} wrap={false}>
            <Text style={styles.colNum}>{row.numero}</Text>
            <Text style={styles.colFecha}>{row.fecha}</Text>
            <Text style={styles.colDia}>{row.weekday}</Text>
            <Text
              style={[
                styles.colEstado,
                row.estado === "Pendiente" ? styles.kpiWarn : {},
              ]}
            >
              {row.estado}
            </Text>
            <Text style={styles.colMonto}>{row.monto}</Text>
          </View>
        ))}
        <Footer informe={informe} />
      </Page>

      <Page size="LETTER" style={styles.page}>
        <Text style={styles.brand}>{EMPRESA_PROPIETARIA.razonSocial}</Text>
        <Text style={styles.title}>Pagos y comprobantes</Text>
        {informe.pagos.length === 0 ? (
          <Text style={styles.body}>No hay pagos confirmados.</Text>
        ) : (
          informe.pagos.map((pago, i) => (
            <View key={pago.id} style={styles.pagoBlock} wrap={false}>
              <Text style={styles.pagoTitle}>
                {i + 1}. {pago.fechaLabel} · {pago.montoLabel}
                {pago.cuotas > 0 ? ` · ${pago.cuotas} cuota${pago.cuotas === 1 ? "" : "s"}` : ""}
              </Text>
              <Text style={styles.pagoMeta}>{pago.contexto}</Text>
              <Text style={styles.pagoMeta}>Medio: {pago.medio}</Text>
              {pago.referencia ? (
                <Text style={styles.pagoMeta}>Ref: {pago.referencia}</Text>
              ) : null}
              {pago.imageDataUri ? (
                // eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image
                <Image src={pago.imageDataUri} style={styles.comprobante} />
              ) : (
                <Text style={styles.noImg}>Sin imagen de comprobante</Text>
              )}
            </View>
          ))
        )}
        <Footer informe={informe} />
      </Page>
    </Document>
  );
}

export async function renderHistorialPagosPdf(
  informe: InformeHistorial,
): Promise<Buffer> {
  return renderToBuffer(<HistorialPagosPdfDoc informe={informe} />);
}
