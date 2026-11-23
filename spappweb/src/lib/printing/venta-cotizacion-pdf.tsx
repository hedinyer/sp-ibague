import {
  Document,
  Image,
  Page,
  StyleSheet,
  Text,
  View,
} from "@react-pdf/renderer";

export type CotizacionLineTipo = "producto" | "mano_obra" | "servicio";

export type VentaCartLine = {
  sku: string;
  nombre: string;
  precioUnitario: number;
  cantidad: number;
  tipo?: CotizacionLineTipo;
};

export type CotizacionCliente = {
  nombre: string;
  celular?: string;
  cedula?: string;
  placa?: string;
  modelo?: string;
};

export type CotizacionPdfInput = {
  lines: VentaCartLine[];
  total: number;
  fecha: string;
  vigenciaHasta: string;
  cliente: CotizacionCliente;
  logoBeraUrl: string;
  logoSolucionesUrl: string;
  folio: string;
  mensajeCierre?: string;
};

function formatCopPdf(amount: number): string {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

function tipoLabel(tipo: CotizacionLineTipo | undefined): string {
  if (tipo === "servicio" || tipo === "mano_obra") return "Servicio";
  return "Repuesto";
}

const brand = {
  ink: "#0f172a",
  muted: "#64748b",
  line: "#e2e8f0",
  soft: "#f8fafc",
  accent: "#0ea5e9",
  accentDark: "#0369a1",
  warn: "#b45309",
  warnBg: "#fffbeb",
  ok: "#047857",
};

const styles = StyleSheet.create({
  page: {
    paddingTop: 36,
    paddingBottom: 48,
    paddingHorizontal: 40,
    fontSize: 10,
    color: brand.ink,
    fontFamily: "Helvetica",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 18,
    paddingBottom: 14,
    borderBottomWidth: 2,
    borderBottomColor: brand.ink,
  },
  logos: { flexDirection: "row", alignItems: "center", gap: 14 },
  logo: { height: 38, objectFit: "contain" },
  headerMeta: { alignItems: "flex-end" },
  brandName: {
    fontSize: 11,
    fontFamily: "Helvetica-Bold",
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  brandSub: { fontSize: 8, color: brand.muted, marginTop: 2 },
  folio: {
    marginTop: 6,
    fontSize: 8,
    color: brand.accentDark,
    fontFamily: "Helvetica-Bold",
  },
  hero: {
    backgroundColor: brand.soft,
    borderRadius: 8,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: brand.line,
  },
  heroTitle: {
    fontSize: 18,
    fontFamily: "Helvetica-Bold",
    marginBottom: 4,
  },
  heroLead: {
    fontSize: 10,
    color: brand.muted,
    lineHeight: 1.45,
    marginBottom: 8,
  },
  heroRow: { flexDirection: "row", gap: 16 },
  heroCol: { flex: 1 },
  label: {
    fontSize: 7,
    color: brand.muted,
    textTransform: "uppercase",
    letterSpacing: 0.8,
    marginBottom: 2,
    fontFamily: "Helvetica-Bold",
  },
  value: { fontSize: 10, fontFamily: "Helvetica-Bold" },
  fomo: {
    marginTop: 10,
    backgroundColor: brand.warnBg,
    borderLeftWidth: 3,
    borderLeftColor: brand.warn,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 4,
  },
  fomoText: {
    fontSize: 9,
    color: brand.warn,
    fontFamily: "Helvetica-Bold",
    lineHeight: 1.4,
  },
  sectionTitle: {
    fontSize: 11,
    fontFamily: "Helvetica-Bold",
    marginBottom: 8,
    marginTop: 4,
  },
  tableHeader: {
    flexDirection: "row",
    backgroundColor: brand.ink,
    color: "#fff",
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
    fontFamily: "Helvetica-Bold",
    fontSize: 8,
  },
  row: {
    flexDirection: "row",
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderBottomWidth: 0.5,
    borderBottomColor: brand.line,
    fontSize: 9,
    alignItems: "center",
  },
  rowAlt: { backgroundColor: brand.soft },
  colTipo: { width: "14%" },
  colNombre: { width: "38%" },
  colCant: { width: "10%", textAlign: "center" },
  colPrecio: { width: "19%", textAlign: "right" },
  colSubtotal: { width: "19%", textAlign: "right" },
  tipoPill: {
    fontSize: 7,
    fontFamily: "Helvetica-Bold",
    color: brand.accentDark,
    textTransform: "uppercase",
  },
  totalsBox: {
    marginTop: 12,
    alignSelf: "flex-end",
    width: 220,
    backgroundColor: brand.soft,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: brand.line,
    padding: 12,
  },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  totalLabel: { fontSize: 9, color: brand.muted },
  totalValue: { fontSize: 9, fontFamily: "Helvetica-Bold" },
  granTotal: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: brand.line,
  },
  granTotalLabel: { fontSize: 11, fontFamily: "Helvetica-Bold" },
  granTotalValue: {
    fontSize: 13,
    fontFamily: "Helvetica-Bold",
    color: brand.accentDark,
  },
  benefits: {
    marginTop: 16,
    flexDirection: "row",
    gap: 8,
  },
  benefit: {
    flex: 1,
    borderWidth: 1,
    borderColor: brand.line,
    borderRadius: 6,
    padding: 8,
    backgroundColor: "#fff",
  },
  benefitTitle: {
    fontSize: 8,
    fontFamily: "Helvetica-Bold",
    color: brand.ok,
    marginBottom: 3,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  benefitText: { fontSize: 8, color: brand.muted, lineHeight: 1.35 },
  cta: {
    marginTop: 16,
    backgroundColor: brand.ink,
    borderRadius: 8,
    padding: 14,
  },
  ctaTitle: {
    color: "#fff",
    fontSize: 12,
    fontFamily: "Helvetica-Bold",
    marginBottom: 4,
  },
  ctaBody: { color: "#cbd5e1", fontSize: 9, lineHeight: 1.45 },
  footer: {
    position: "absolute",
    bottom: 24,
    left: 40,
    right: 40,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7,
    color: brand.muted,
    borderTopWidth: 1,
    borderTopColor: brand.line,
    paddingTop: 8,
  },
});

export function VentaCotizacionPdfDoc({
  lines,
  total,
  fecha,
  vigenciaHasta,
  cliente,
  logoBeraUrl,
  logoSolucionesUrl,
  folio,
  mensajeCierre,
}: CotizacionPdfInput) {
  const nombre = cliente.nombre.trim() || "Cliente";
  const cierre =
    mensajeCierre?.trim() ||
    "Agenda hoy y asegura estos precios: cupos de taller y stock de repuestos se mueven rápido. Quienes confirman primero, salen rodando primero.";

  return (
    <Document>
      <Page size="LETTER" style={styles.page}>
        <View style={styles.header}>
          <View style={styles.logos}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image */}
            <Image src={logoBeraUrl} style={styles.logo} />
            {/* eslint-disable-next-line jsx-a11y/alt-text */}
            <Image src={logoSolucionesUrl} style={styles.logo} />
          </View>
          <View style={styles.headerMeta}>
            <Text style={styles.brandName}>Soluciones Pinilla · Bera</Text>
            <Text style={styles.brandSub}>Repuestos · Taller · Confianza</Text>
            <Text style={styles.folio}>Cotización {folio}</Text>
          </View>
        </View>

        <View style={styles.hero}>
          <Text style={styles.heroTitle}>Tu moto lista, sin sorpresas</Text>
          <Text style={styles.heroLead}>
            {nombre}, preparamos esta propuesta con repuestos y mano de obra
            pensados para que recuperes potencia, seguridad y tranquilidad al
            menor costo real — no al precio más barato que luego se repara dos
            veces.
          </Text>
          <View style={styles.heroRow}>
            <View style={styles.heroCol}>
              <Text style={styles.label}>Cliente</Text>
              <Text style={styles.value}>{nombre}</Text>
              {cliente.celular ? (
                <Text style={{ fontSize: 8, color: brand.muted, marginTop: 2 }}>
                  {cliente.celular}
                  {cliente.cedula ? ` · CC ${cliente.cedula}` : ""}
                </Text>
              ) : null}
            </View>
            <View style={styles.heroCol}>
              <Text style={styles.label}>Moto</Text>
              <Text style={styles.value}>
                {cliente.placa || cliente.modelo
                  ? [cliente.placa, cliente.modelo].filter(Boolean).join(" · ")
                  : "Por confirmar"}
              </Text>
            </View>
            <View style={styles.heroCol}>
              <Text style={styles.label}>Emitida</Text>
              <Text style={styles.value}>{fecha}</Text>
            </View>
          </View>
          <View style={styles.fomo}>
            <Text style={styles.fomoText}>
              Precios vigentes solo hasta {vigenciaHasta}. Después de esa fecha
              el stock, la agenda del taller y las tarifas pueden cambiar — y
              esta cotización deja de aplicar.
            </Text>
          </View>
        </View>

        <Text style={styles.sectionTitle}>Detalle de la propuesta</Text>
        <View style={styles.tableHeader}>
          <Text style={styles.colTipo}>Tipo</Text>
          <Text style={styles.colNombre}>Descripción</Text>
          <Text style={styles.colCant}>Cant.</Text>
          <Text style={styles.colPrecio}>P. unit.</Text>
          <Text style={styles.colSubtotal}>Subtotal</Text>
        </View>
        {lines.map((line, i) => (
          <View
            key={`${line.sku}-${i}`}
            style={i % 2 === 1 ? [styles.row, styles.rowAlt] : styles.row}
          >
            <Text style={[styles.colTipo, styles.tipoPill]}>
              {tipoLabel(line.tipo)}
            </Text>
            <View style={styles.colNombre}>
              <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 9 }}>
                {line.nombre}
              </Text>
              {line.sku && line.tipo === "producto" ? (
                <Text style={{ fontSize: 7, color: brand.muted, marginTop: 1 }}>
                  SKU {line.sku}
                </Text>
              ) : null}
            </View>
            <Text style={styles.colCant}>{line.cantidad}</Text>
            <Text style={styles.colPrecio}>
              {formatCopPdf(line.precioUnitario)}
            </Text>
            <Text style={styles.colSubtotal}>
              {formatCopPdf(line.precioUnitario * line.cantidad)}
            </Text>
          </View>
        ))}

        <View style={styles.totalsBox}>
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Ítems</Text>
            <Text style={styles.totalValue}>{lines.length}</Text>
          </View>
          <View style={styles.granTotal}>
            <Text style={styles.granTotalLabel}>Total</Text>
            <Text style={styles.granTotalValue}>{formatCopPdf(total)}</Text>
          </View>
        </View>

        <View style={styles.benefits}>
          <View style={styles.benefit}>
            <Text style={styles.benefitTitle}>Decisión fácil</Text>
            <Text style={styles.benefitText}>
              Todo en un solo lugar: repuestos + mano de obra. Sin vueltas ni
              presupuestos incompletos.
            </Text>
          </View>
          <View style={styles.benefit}>
            <Text style={styles.benefitTitle}>Menos riesgo</Text>
            <Text style={styles.benefitText}>
              Intervenir a tiempo evita fallas costosas en carretera y paradas
              que te quitan el día.
            </Text>
          </View>
          <View style={styles.benefit}>
            <Text style={styles.benefitTitle}>Prueba social</Text>
            <Text style={styles.benefitText}>
              Talleres Bera y Soluciones Pinilla: experiencia local en motos que
              trabajan todos los días.
            </Text>
          </View>
        </View>

        <View style={styles.cta}>
          <Text style={styles.ctaTitle}>Confirma ahora y asegura tu cupo</Text>
          <Text style={styles.ctaBody}>{cierre}</Text>
        </View>

        <View style={styles.footer} fixed>
          <Text>Soluciones Pinilla · Bera — Cotización {folio}</Text>
          <Text
            render={({ pageNumber, totalPages }) =>
              `Pág. ${pageNumber} de ${totalPages}`
            }
          />
        </View>
      </Page>
    </Document>
  );
}
