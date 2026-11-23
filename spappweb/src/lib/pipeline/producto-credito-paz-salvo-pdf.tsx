import {
  Document,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
} from "@react-pdf/renderer";
import type { PazSalvoProductoCredito } from "@/lib/pipeline/producto-credito-paz-salvo";
import { formatCop } from "@/lib/utils/format-cop";
import { formatDateOnly } from "@/lib/utils/format-date";

const styles = StyleSheet.create({
  page: {
    paddingTop: 48,
    paddingBottom: 48,
    paddingHorizontal: 48,
    fontSize: 10,
    fontFamily: "Helvetica",
    color: "#1a1a1a",
  },
  title: {
    fontSize: 14,
    fontFamily: "Helvetica-Bold",
    textAlign: "center",
    marginBottom: 4,
    color: "#0f172a",
  },
  subtitle: {
    fontSize: 10,
    textAlign: "center",
    color: "#64748b",
    marginBottom: 20,
  },
  body: { fontSize: 10, lineHeight: 1.55, color: "#334155", marginBottom: 16 },
  box: {
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 4,
    padding: 12,
    marginBottom: 28,
  },
  row: { flexDirection: "row", marginBottom: 4 },
  label: { width: 130, color: "#64748b" },
  value: { flex: 1, fontFamily: "Helvetica-Bold" },
  selloWrap: {
    marginTop: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  sello: {
    width: 150,
    height: 150,
    borderWidth: 3,
    borderColor: "#15803d",
    borderRadius: 75,
    alignItems: "center",
    justifyContent: "center",
    transform: "rotate(-12deg)",
  },
  selloInner: {
    width: 128,
    height: 128,
    borderWidth: 1.5,
    borderColor: "#15803d",
    borderRadius: 64,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  selloTop: {
    fontSize: 8,
    fontFamily: "Helvetica-Bold",
    color: "#15803d",
    letterSpacing: 1.5,
    marginBottom: 4,
  },
  selloMain: {
    fontSize: 14,
    fontFamily: "Helvetica-Bold",
    color: "#15803d",
    textAlign: "center",
    letterSpacing: 1,
  },
  selloSub: {
    fontSize: 8,
    fontFamily: "Helvetica-Bold",
    color: "#15803d",
    marginTop: 4,
    letterSpacing: 1,
  },
  nota: {
    marginTop: 28,
    fontSize: 8,
    color: "#94a3b8",
    textAlign: "center",
    lineHeight: 1.4,
  },
});

function Field({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

function emitidoLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "long",
    timeZone: "America/Bogota",
  }).format(d);
}

function periodoLabel(inicio: string | null, fin: string | null): string {
  if (!inicio && !fin) return "—";
  if (inicio && fin && inicio !== fin) {
    return `${formatDateOnly(inicio)} — ${formatDateOnly(fin)}`;
  }
  return formatDateOnly(inicio ?? fin);
}

function SelloPazYSalvo() {
  return (
    <View style={styles.selloWrap}>
      <View style={styles.sello}>
        <View style={styles.selloInner}>
          <Text style={styles.selloTop}>PRODUCTO</Text>
          <Text style={styles.selloMain}>PAZ Y SALVO</Text>
          <Text style={styles.selloSub}>CANCELADO</Text>
        </View>
      </View>
    </View>
  );
}

export function PazSalvoProductoCreditoDoc({
  data,
}: {
  data: PazSalvoProductoCredito;
}) {
  const producto =
    data.cantidad > 1
      ? `${data.productoNombre} × ${data.cantidad}`
      : data.productoNombre;

  return (
    <Document
      title={`Paz y salvo — ${data.productoNombre}`}
      subject="Paz y salvo producto a crédito"
    >
      <Page size="LETTER" style={styles.page}>
        <Text style={styles.title}>Comprobante de producto a crédito</Text>
        <Text style={styles.subtitle}>Sin saldo pendiente</Text>

        <Text style={styles.body}>
          Se certifica que el cliente relacionado a continuación canceló la
          totalidad de las cuotas diarias del talonario de este producto a
          crédito.
        </Text>

        <View style={styles.box}>
          <Field label="Cliente" value={data.clienteNombre} />
          <Field label="Documento" value={data.clienteCedula || "—"} />
          <Field label="Producto" value={producto} />
          <Field label="Placa asociada" value={data.placa ?? "—"} />
          <Field
            label="Cuotas"
            value={`${data.periodos} de ${data.periodos} pagadas`}
          />
          <Field label="Cuota diaria" value={formatCop(data.cuotaDiaria)} />
          <Field
            label="Periodo"
            value={periodoLabel(data.fechaInicio, data.fechaFin)}
          />
          <Field label="Total cancelado" value={formatCop(data.totalPagado)} />
          <Field label="Expedido" value={emitidoLabel(data.emitidoAt)} />
        </View>

        <SelloPazYSalvo />

        <Text style={styles.nota}>
          Aplica solo a este producto. No sustituye el estado de cuenta del
          crédito de la moto, si existiere.
        </Text>
      </Page>
    </Document>
  );
}

export async function renderPazSalvoProductoCreditoPdf(
  data: PazSalvoProductoCredito,
): Promise<Buffer> {
  return renderToBuffer(<PazSalvoProductoCreditoDoc data={data} />);
}
