import type {
  CajaDetalleLinea,
  CajaEgresoRow,
  CajaPagoConfirmadoRow,
} from "@/lib/caja/caja-informe";
import { classifyMedioPago } from "@/lib/caja/caja-medios";
import { interesDatafonoLabel } from "@/lib/payments/recargo-datafono";

/** Shape mínimo de movimiento; evita importar el action `"use server"`. */
export type CuadreExcelMovimiento = {
  tipo: "entrada" | "salida";
  monto: number;
  concepto: string;
  createdAt: string;
};

const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const HEADERS = [
  "POS",
  "DESCRIPCION PRODUCTO",
  "EFECTIVO",
  "EGRESOS",
  "BERAYCRE",
  "NEQUI/LLAVE",
  "REFERENCIA",
] as const;

export type CuadreExcelColumna =
  | "efectivo"
  | "egresos"
  | "beraycre"
  | "nequi"
  | "referencia";

export type CuadreExcelFila = {
  pos: string;
  descripcion: string;
  efectivo: number | null;
  egresos: number | null;
  beraycre: number | null;
  nequi: number | null;
  referencia: number | null;
};

export type CuadreExcelTotales = {
  efectivo: number;
  egresos: number;
  beraycre: number;
  nequi: number;
  /** Efectivo del día menos egresos en efectivo; excluye la base de apertura. */
  valorEntregar: number;
};

type Evento = { grupo: number; at: string; fila: CuadreExcelFila };

function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function colName(index: number): string {
  let n = index + 1;
  let name = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

function sharedTextXml(value: string): string {
  const cleaned = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
  const preserve = /^\s|\s$|\n|\t/.test(cleaned);
  const space = preserve ? ` xml:space="preserve"` : "";
  return `<si><t${space}>${escapeXml(cleaned)}</t></si>`;
}

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i]!;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(now: Date): { time: number; date: number } {
  return {
    time:
      (now.getHours() << 11) |
      (now.getMinutes() << 5) |
      Math.floor(now.getSeconds() / 2),
    date:
      ((now.getFullYear() - 1980) << 9) |
      ((now.getMonth() + 1) << 5) |
      now.getDate(),
  };
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((n, chunk) => n + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function buildZip(files: { name: string; data: Uint8Array }[], now = new Date()) {
  const encoder = new TextEncoder();
  const { time, date } = dosDateTime(now);
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const crc = crc32(file.data);
    const size = file.data.length;

    const local = new Uint8Array(30 + nameBytes.length + size);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, time, true);
    localView.setUint16(12, date, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, size, true);
    localView.setUint32(22, size, true);
    localView.setUint16(26, nameBytes.length, true);
    localView.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    local.set(file.data, 30 + nameBytes.length);
    locals.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0x0800, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, time, true);
    centralView.setUint16(14, date, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, size, true);
    centralView.setUint32(24, size, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    centralView.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centrals.push(central);

    offset += local.length;
  }

  const centralSize = centrals.reduce((n, chunk) => n + chunk.length, 0);
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, files.length, true);
  eocdView.setUint16(10, files.length, true);
  eocdView.setUint32(12, centralSize, true);
  eocdView.setUint32(16, offset, true);

  return concatBytes([...locals, ...centrals, eocd]);
}

function xmlUtf8(xml: string): Uint8Array {
  return new TextEncoder().encode(xml);
}

function parseFechaParts(fechaYmd: string): {
  y: number;
  m: number;
  d: number;
  weekday: string;
  month: string;
} {
  const parts = fechaYmd.split("-").map(Number);
  const y = parts[0] ?? 1970;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  const date = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const weekday = new Intl.DateTimeFormat("es-CO", {
    weekday: "long",
    timeZone: "UTC",
  })
    .format(date)
    .toUpperCase();
  const month = new Intl.DateTimeFormat("es-CO", {
    month: "long",
    timeZone: "UTC",
  })
    .format(date)
    .toUpperCase();
  return { y, m, d, weekday, month };
}

function extraerPosYDescripcion(etiqueta: string): {
  pos: string;
  descripcion: string;
} {
  const trimmed = etiqueta.trim();
  const match = /^(\d{5,6})\s*·\s*(.+)$/.exec(trimmed);
  if (match) {
    return {
      pos: match[1]!,
      descripcion: match[2]!.trim().toUpperCase(),
    };
  }
  return { pos: "", descripcion: trimmed.toUpperCase() };
}

function makeFila(
  descripcion: string,
  col: CuadreExcelColumna,
  monto: number,
  pos = "",
): CuadreExcelFila {
  return {
    pos,
    descripcion,
    efectivo: col === "efectivo" ? monto : null,
    egresos: col === "egresos" ? monto : null,
    beraycre: col === "beraycre" ? monto : null,
    nequi: col === "nequi" ? monto : null,
    referencia: col === "referencia" ? monto : null,
  };
}

/** Clasifica el medio mostrado en detalle/egresos hacia las columnas del Excel. */
export function columnaMedioCuadre(
  medioLabel: string | null | undefined,
): Exclude<CuadreExcelColumna, "referencia" | "egresos"> | "otro" {
  const s = (medioLabel ?? "").trim().toLowerCase();
  if (!s || s === "efectivo" || s === "sin medio") return "efectivo";
  if (s.includes("nequi") || s.includes("llave")) return "nequi";
  if (
    s.includes("davivienda") ||
    s.includes("daviplata") ||
    s.includes("bancolombia") ||
    s.includes("datáfono") ||
    s.includes("datafono") ||
    s.includes("transfer")
  ) {
    return "beraycre";
  }
  return "otro";
}

export function tituloCuadreExcel(fechaYmd: string): string {
  const { y, d, weekday, month } = parseFechaParts(fechaYmd);
  return `CAJA BERA-SOLUCIONES PINILLA ${weekday} ${d} DE ${month} DE ${y}`;
}

export function subtituloSaldoExcel(fechaYmd: string): string {
  const { y, month } = parseFechaParts(fechaYmd);
  return `SALDO DE ${month} DE ${y}`;
}

export function buildCuadreExcelFilas(input: {
  montoApertura: number;
  detalle: CajaDetalleLinea[];
  egresos: CajaEgresoRow[];
  movimientos: CuadreExcelMovimiento[];
  pagos?: CajaPagoConfirmadoRow[];
}): { filas: CuadreExcelFila[]; totales: CuadreExcelTotales } {
  const eventos: Evento[] = [];

  // 1) Egresos y salidas en efectivo primero (igual que la plantilla manual).
  for (const e of input.egresos) {
    if (e.monto <= 0) continue;
    const quien = e.beneficiario?.trim();
    const label = quien ? `${e.concepto} ${quien}` : e.concepto;
    const bucket = columnaMedioCuadre(e.medio);
    const col: CuadreExcelColumna =
      bucket === "nequi"
        ? "nequi"
        : bucket === "beraycre" || bucket === "otro"
          ? "beraycre"
          : "egresos";
    eventos.push({
      grupo: col === "egresos" ? 1 : 3,
      at: e.createdAt,
      fila: makeFila(label.trim().toUpperCase(), col, e.monto),
    });
  }

  for (const m of input.movimientos) {
    if (m.monto <= 0) continue;
    const isEntrada = m.tipo === "entrada";
    const col: CuadreExcelColumna = isEntrada ? "efectivo" : "egresos";
    eventos.push({
      grupo: isEntrada ? 2 : 1,
      at: m.createdAt,
      fila: makeFila(m.concepto.trim().toUpperCase(), col, m.monto),
    });
  }

  // 2) Ingresos en efectivo (tienda, tarifas) y luego transferencias.
  // Facturas en $0 también van al Excel (auditoría de tiques / fiado).
  for (const linea of input.detalle) {
    if (linea.monto < 0) continue;
    const bucket = columnaMedioCuadre(linea.medioLabel);
    const col: CuadreExcelColumna =
      bucket === "nequi"
        ? "nequi"
        : bucket === "beraycre" || bucket === "otro"
          ? "beraycre"
          : "efectivo";
    const { pos, descripcion } = extraerPosYDescripcion(linea.etiqueta);
    const grupo = col === "efectivo" ? 2 : 3;
    eventos.push({
      grupo,
      at: linea.at,
      fila: makeFila(descripcion, col, linea.monto, pos),
    });
    const recargo = Number(linea.recargoDatafono ?? 0);
    if (recargo > 0) {
      eventos.push({
        grupo,
        at: linea.at,
        fila: makeFila(interesDatafonoLabel(linea.monto), "beraycre", recargo),
      });
    }
  }

  // Visitas que aún no están en detalle (legado / cuadres sin visita en detalle).
  // Si ya vienen en detalle, no se duplican.
  const idsEnDetalle = new Set(input.detalle.map((linea) => linea.id));
  for (const p of input.pagos ?? []) {
    if (p.contexto !== "visita" || p.monto <= 0) continue;
    if (idsEnDetalle.has(p.id)) continue;
    const kind = classifyMedioPago(p.medio);
    const label = [p.clienteNombre, p.contextoLabel]
      .filter(Boolean)
      .join(" · ")
      .toUpperCase();
    const bucket = columnaMedioCuadre(p.medioLabel);
    const col: CuadreExcelColumna =
      kind === "efectivo"
        ? "efectivo"
        : bucket === "nequi"
          ? "nequi"
          : "beraycre";
    const grupo = col === "efectivo" ? 2 : 3;
    eventos.push({
      grupo,
      at: p.confirmadoAt,
      fila: makeFila(label || "VISITA", col, p.monto),
    });
    const recargo = Number(p.recargoDatafono ?? 0);
    if (recargo > 0) {
      eventos.push({
        grupo,
        at: p.confirmadoAt,
        fila: makeFila(interesDatafonoLabel(p.monto), "beraycre", recargo),
      });
    }
  }

  eventos.sort((a, b) => {
    if (a.grupo !== b.grupo) return a.grupo - b.grupo;
    return Date.parse(a.at) - Date.parse(b.at);
  });

  const filas = eventos.map((e) => e.fila);

  let efectivo = 0;
  let egresos = 0;
  let beraycre = 0;
  let nequi = 0;
  for (const f of filas) {
    if (f.efectivo != null) efectivo += f.efectivo;
    if (f.egresos != null) egresos += f.egresos;
    if (f.beraycre != null) beraycre += f.beraycre;
    if (f.nequi != null) nequi += f.nequi;
  }

  return {
    filas,
    totales: {
      efectivo,
      egresos,
      beraycre,
      nequi,
      valorEntregar: efectivo - egresos,
    },
  };
}

/**
 * Estilos (indices de cellXfs):
 *  0: Normal (default)
 *  1: Título rosa (bold 11pt, center, rosa #F4CCCC, borde fino)
 *  2: Encabezado col centrado (bold 10pt, center, rosa #F4CCCC, borde fino)
 *  3: Encabezado col izq (bold 10pt, left, rosa #F4CCCC, borde fino)
 *  4: Texto izq normal (10pt, left, blanco, borde fino)
 *  5: Texto centro normal (10pt, center, blanco, borde fino)
 *  6: Texto izq bold blanco (bold 10pt, left, blanco, borde fino)
 *  7: Texto izq bold rosa (bold 10pt, left, rosa #F4CCCC, borde fino)
 *  8: Moneda normal blanco (10pt, right, "$ "#,##0, blanco, borde fino)
 *  9: Moneda bold rosa (bold 10pt, right, "$ "#,##0, rosa #F4CCCC, borde fino)
 * 10: Celda vacía rosa (rosa #F4CCCC, borde fino)
 */
const STYLE = {
  TITLE: 1,
  HEADER_CENTER: 2,
  HEADER_LEFT: 3,
  TEXT_LEFT: 4,
  TEXT_CENTER: 5,
  TEXT_BOLD_WHITE: 6,
  TEXT_BOLD_PINK: 7,
  MONEY_WHITE: 8,
  MONEY_BOLD_PINK: 9,
  EMPTY_PINK: 10,
} as const;

type CellSpec =
  | { kind: "empty"; style: number }
  | { kind: "text"; value: string; style: number }
  | { kind: "number"; value: number; style: number }
  | { kind: "formula"; formula: string; cached: number; style: number };

type RowSpec = {
  height: number;
  cells: [
    CellSpec,
    CellSpec,
    CellSpec,
    CellSpec,
    CellSpec,
    CellSpec,
    CellSpec,
  ];
};

function moneyOrEmpty(value: number | null, style: number): CellSpec {
  if (value == null) return { kind: "empty", style };
  return { kind: "number", value, style };
}

function sheetXml(
  rows: RowSpec[],
  sharedIndex: Map<string, number>,
  descColWidth: number,
): string {
  const lastCol = colName(6);
  const lastRow = Math.max(rows.length, 1);

  const rowXml = rows.map((row, rowIdx) => {
    const r = rowIdx + 1;
    const cellXml = row.cells.map((cell, colIdx) => {
      const ref = `${colName(colIdx)}${r}`;
      if (cell.kind === "empty") {
        return `<c r="${ref}" s="${cell.style}"/>`;
      }
      if (cell.kind === "number") {
        return `<c r="${ref}" s="${cell.style}"><v>${cell.value}</v></c>`;
      }
      if (cell.kind === "formula") {
        return `<c r="${ref}" s="${cell.style}"><f>${escapeXml(cell.formula)}</f><v>${cell.cached}</v></c>`;
      }
      const idx = sharedIndex.get(cell.value) ?? 0;
      return `<c r="${ref}" s="${cell.style}" t="s"><v>${idx}</v></c>`;
    });
    return `<row r="${r}" ht="${row.height}" customHeight="1">${cellXml.join("")}</row>`;
  });

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetPr>
    <pageSetUpPr fitToPage="1"/>
  </sheetPr>
  <dimension ref="A1:${lastCol}${lastRow}"/>
  <sheetViews>
    <sheetView workbookViewId="0" showGridLines="1"/>
  </sheetViews>
  <cols>
    <col min="1" max="1" width="10" customWidth="1"/>
    <col min="2" max="2" width="${descColWidth}" customWidth="1"/>
    <col min="3" max="3" width="16" customWidth="1"/>
    <col min="4" max="4" width="16" customWidth="1"/>
    <col min="5" max="5" width="16" customWidth="1"/>
    <col min="6" max="6" width="16" customWidth="1"/>
    <col min="7" max="7" width="16" customWidth="1"/>
  </cols>
  <sheetData>
    ${rowXml.join("\n    ")}
  </sheetData>
  <mergeCells count="1">
    <mergeCell ref="A1:G1"/>
  </mergeCells>
  <pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
}

export function buildCuadreExcelXlsx(input: {
  fecha: string;
  montoApertura: number;
  detalle: CajaDetalleLinea[];
  egresos: CajaEgresoRow[];
  movimientos: CuadreExcelMovimiento[];
  pagos?: CajaPagoConfirmadoRow[];
}): Uint8Array {
  const titulo = tituloCuadreExcel(input.fecha);
  const subtitulo = subtituloSaldoExcel(input.fecha);
  const { filas, totales } = buildCuadreExcelFilas(input);

  const rows: RowSpec[] = [];

  // Fila 1: Título unificado A1:G1 (solo A1 lleva texto; B1:G1 vacías con estilo)
  rows.push({
    height: 24,
    cells: [
      { kind: "text", value: titulo, style: STYLE.TITLE },
      { kind: "empty", style: STYLE.TITLE },
      { kind: "empty", style: STYLE.TITLE },
      { kind: "empty", style: STYLE.TITLE },
      { kind: "empty", style: STYLE.TITLE },
      { kind: "empty", style: STYLE.TITLE },
      { kind: "empty", style: STYLE.TITLE },
    ],
  });

  // Fila 2: Encabezados
  rows.push({
    height: 21,
    cells: [
      { kind: "text", value: HEADERS[0], style: STYLE.HEADER_CENTER },
      { kind: "text", value: HEADERS[1], style: STYLE.HEADER_LEFT },
      { kind: "text", value: HEADERS[2], style: STYLE.HEADER_CENTER },
      { kind: "text", value: HEADERS[3], style: STYLE.HEADER_CENTER },
      { kind: "text", value: HEADERS[4], style: STYLE.HEADER_CENTER },
      { kind: "text", value: HEADERS[5], style: STYLE.HEADER_CENTER },
      { kind: "text", value: HEADERS[6], style: STYLE.HEADER_CENTER },
    ],
  });

  // Fila 3: BASE INICIAL (en REFERENCIA con fondo rosa, igual a la plantilla)
  rows.push({
    height: 19,
    cells: [
      { kind: "empty", style: STYLE.TEXT_CENTER },
      { kind: "text", value: "BASE INICIAL", style: STYLE.TEXT_BOLD_WHITE },
      { kind: "empty", style: STYLE.MONEY_WHITE },
      { kind: "empty", style: STYLE.MONEY_WHITE },
      { kind: "empty", style: STYLE.MONEY_WHITE },
      { kind: "empty", style: STYLE.MONEY_WHITE },
      {
        kind: "number",
        value: input.montoApertura,
        style: STYLE.MONEY_BOLD_PINK,
      },
    ],
  });

  // Fila 4: SALDO DEL MES (franja rosa en A:B como en la plantilla)
  rows.push({
    height: 19,
    cells: [
      { kind: "empty", style: STYLE.EMPTY_PINK },
      { kind: "text", value: subtitulo, style: STYLE.TEXT_BOLD_PINK },
      { kind: "empty", style: STYLE.MONEY_WHITE },
      { kind: "empty", style: STYLE.MONEY_WHITE },
      { kind: "empty", style: STYLE.MONEY_WHITE },
      { kind: "empty", style: STYLE.MONEY_WHITE },
      { kind: "empty", style: STYLE.MONEY_WHITE },
    ],
  });

  const firstDataRow = 5;
  for (const f of filas) {
    rows.push({
      height: 19,
      cells: [
        f.pos
          ? { kind: "text", value: f.pos, style: STYLE.TEXT_CENTER }
          : { kind: "empty", style: STYLE.TEXT_CENTER },
        { kind: "text", value: f.descripcion, style: STYLE.TEXT_LEFT },
        moneyOrEmpty(f.efectivo, STYLE.MONEY_WHITE),
        moneyOrEmpty(f.egresos, STYLE.MONEY_WHITE),
        moneyOrEmpty(f.beraycre, STYLE.MONEY_WHITE),
        moneyOrEmpty(f.nequi, STYLE.MONEY_WHITE),
        moneyOrEmpty(f.referencia, STYLE.MONEY_WHITE),
      ],
    });
  }
  const lastDataRow = firstDataRow + filas.length - 1;
  const totalRowNum = rows.length + 1;

  const sumCell = (col: string, cached: number): CellSpec =>
    filas.length > 0
      ? {
          kind: "formula",
          formula: `SUM(${col}${firstDataRow}:${col}${lastDataRow})`,
          cached,
          style: STYLE.MONEY_BOLD_PINK,
        }
      : { kind: "number", value: 0, style: STYLE.MONEY_BOLD_PINK };

  // Fila GRAN TOTAL (fondo rosa en toda la fila, etiqueta en columna B)
  rows.push({
    height: 21,
    cells: [
      { kind: "empty", style: STYLE.EMPTY_PINK },
      { kind: "text", value: "GRAN TOTAL", style: STYLE.TEXT_BOLD_PINK },
      sumCell("C", totales.efectivo),
      sumCell("D", totales.egresos),
      sumCell("E", totales.beraycre),
      sumCell("F", totales.nequi),
      { kind: "empty", style: STYLE.EMPTY_PINK },
    ],
  });

  // Fila VALOR A ENTREGAR CUADRE DIARIO SIN INCLUIR BASE (valor rosa en col D)
  // Efectivo del día (C) menos Egresos (D): la base de apertura ($500.000) está
  // en REFERENCIA (G3) y queda por fuera, igual que (Efectivo en caja - Base).
  rows.push({
    height: 21,
    cells: [
      { kind: "empty", style: STYLE.TEXT_CENTER },
      {
        kind: "text",
        value: "VALOR A ENTREGAR CUADRE DIARIO SIN INCLUIR BASE",
        style: STYLE.TEXT_BOLD_WHITE,
      },
      { kind: "empty", style: STYLE.MONEY_WHITE },
      {
        kind: "formula",
        formula: `C${totalRowNum}-D${totalRowNum}`,
        cached: totales.valorEntregar,
        style: STYLE.MONEY_BOLD_PINK,
      },
      { kind: "empty", style: STYLE.MONEY_WHITE },
      { kind: "empty", style: STYLE.MONEY_WHITE },
      { kind: "empty", style: STYLE.MONEY_WHITE },
    ],
  });

  // Shared strings table (estándar OOXML compatible con todos los visores)
  const shared: string[] = [];
  const sharedIndex = new Map<string, number>();
  let maxDescLen = "VALOR A ENTREGAR CUADRE DIARIO SIN INCLUIR BASE".length;
  for (const row of rows) {
    const descCell = row.cells[1];
    if (descCell.kind === "text" && descCell.value.length > maxDescLen) {
      maxDescLen = descCell.value.length;
    }
    for (const cell of row.cells) {
      if (cell.kind !== "text") continue;
      if (sharedIndex.has(cell.value)) continue;
      sharedIndex.set(cell.value, shared.length);
      shared.push(cell.value);
    }
  }
  const descColWidth = Math.min(72, Math.max(52, Math.ceil(maxDescLen * 1.08) + 4));

  const sst = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${shared.length}" uniqueCount="${shared.length}">
  ${shared.map(sharedTextXml).join("\n  ")}
</sst>`;

  const files = [
    {
      name: "[Content_Types].xml",
      data: xmlUtf8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`),
    },
    {
      name: "_rels/.rels",
      data: xmlUtf8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`),
    },
    {
      name: "docProps/app.xml",
      data: xmlUtf8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">
  <Application>Microsoft Excel</Application>
</Properties>`),
    },
    {
      name: "docProps/core.xml",
      data: xmlUtf8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <dc:title>Cuadre de caja</dc:title>
  <dc:creator>SP Soluciones</dc:creator>
</cp:coreProperties>`),
    },
    {
      name: "xl/workbook.xml",
      data: xmlUtf8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Cuadre" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`),
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: xmlUtf8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
</Relationships>`),
    },
    {
      name: "xl/styles.xml",
      data: xmlUtf8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1">
    <numFmt numFmtId="164" formatCode="&quot;$ &quot;#,##0;-&quot;$ &quot;#,##0;&quot;$ &quot;0"/>
  </numFmts>
  <fonts count="3">
    <font><sz val="10"/><color rgb="FF000000"/><name val="Arial"/><family val="2"/></font>
    <font><b/><sz val="11"/><color rgb="FF000000"/><name val="Arial"/><family val="2"/></font>
    <font><b/><sz val="10"/><color rgb="FF000000"/><name val="Arial"/><family val="2"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF4CCCC"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FF000000"/></left>
      <right style="thin"><color rgb="FF000000"/></right>
      <top style="thin"><color rgb="FF000000"/></top>
      <bottom style="thin"><color rgb="FF000000"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="11">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center"/>
    </xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center"/>
    </xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center"/>
    </xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center"/>
    </xf>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center"/>
    </xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="right" vertical="center"/>
    </xf>
    <xf numFmtId="164" fontId="2" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="right" vertical="center"/>
    </xf>
    <xf numFmtId="0" fontId="0" fillId="2" borderId="1" xfId="0" applyFill="1" applyBorder="1"/>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`),
    },
    {
      name: "xl/sharedStrings.xml",
      data: xmlUtf8(sst),
    },
    {
      name: "xl/worksheets/sheet1.xml",
      data: xmlUtf8(sheetXml(rows, sharedIndex, descColWidth)),
    },
  ];

  return buildZip(files);
}

export function cuadreExcelFilename(fechaYmd: string): string {
  return `cuadre-caja-${fechaYmd}.xlsx`;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

export function downloadCuadreExcel(bytes: Uint8Array, filename: string): void {
  const file = new File([toArrayBuffer(bytes)], filename, { type: XLSX_MIME });
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2500);
}
