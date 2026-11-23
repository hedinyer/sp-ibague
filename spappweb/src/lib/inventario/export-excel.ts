import type {
  InventarioCategoriaRow,
  InventarioProductoRow,
} from "@/lib/pipeline/types";
import {
  labelUbicacion,
  normalizeProductoStocks,
} from "@/lib/pipeline/types";

const XLSX_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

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

type CellValue = string | number;

function inventarioRows(
  productos: InventarioProductoRow[],
  categorias: InventarioCategoriaRow[],
  incluirCosto: boolean,
): CellValue[][] {
  const catById = new Map(categorias.map((c) => [c.id, c.nombre]));
  const headers: CellValue[] = [
    "SKU",
    "Nombre del producto",
    "Categoría",
    "Unidad",
    labelUbicacion("Soluciones"),
    labelUbicacion("Bera"),
    labelUbicacion("Bodega"),
    "Gaveta",
    "Precio",
  ];
  if (incluirCosto) headers.push("Costo");
  headers.push("Activo");

  const rows: CellValue[][] = [headers];
  for (const producto of productos) {
    const stocks = normalizeProductoStocks(producto);
    const soluciones =
      stocks.find((s) => s.ubicacion === "Soluciones")?.cantidad ?? 0;
    const bera = stocks.find((s) => s.ubicacion === "Bera")?.cantidad ?? 0;
    const bodega = stocks.find((s) => s.ubicacion === "Bodega");
    const cells: CellValue[] = [
      producto.sku ?? "",
      producto.nombre,
      producto.inventario_categorias?.nombre ??
        catById.get(producto.categoria_id) ??
        "",
      producto.stock,
      soluciones,
      bera,
      bodega?.cantidad ?? 0,
      bodega?.gaveta?.trim() || producto.gaveta?.trim() || "",
      producto.precio,
    ];
    if (incluirCosto) cells.push(producto.costo);
    cells.push(producto.activo ? "Sí" : "No");
    rows.push(cells);
  }
  return rows;
}

function sheetXml(rows: CellValue[][], sharedIndex: Map<string, number>): string {
  const lastCol = colName((rows[0]?.length ?? 1) - 1);
  const lastRow = Math.max(rows.length, 1);
  const rowXml = rows.map((cells, rowIdx) => {
    const r = rowIdx + 1;
    const cellXml = cells.map((value, colIdx) => {
      const ref = `${colName(colIdx)}${r}`;
      if (typeof value === "number" && Number.isFinite(value)) {
        return `<c r="${ref}"><v>${value}</v></c>`;
      }
      const idx = sharedIndex.get(String(value)) ?? 0;
      return `<c r="${ref}" t="s"><v>${idx}</v></c>`;
    });
    return `<row r="${r}">${cellXml.join("")}</row>`;
  });

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <dimension ref="A1:${lastCol}${lastRow}"/>
  <sheetData>
    ${rowXml.join("\n    ")}
  </sheetData>
</worksheet>`;
}

export function buildInventarioExcelXlsx(
  productos: InventarioProductoRow[],
  categorias: InventarioCategoriaRow[],
  options?: { incluirCosto?: boolean },
): Uint8Array {
  const incluirCosto = options?.incluirCosto ?? false;
  const rows = inventarioRows(productos, categorias, incluirCosto);

  const shared: string[] = [];
  const sharedIndex = new Map<string, number>();
  for (const cells of rows) {
    for (const value of cells) {
      if (typeof value === "number" && Number.isFinite(value)) continue;
      const text = String(value);
      if (sharedIndex.has(text)) continue;
      sharedIndex.set(text, shared.length);
      shared.push(text);
    }
  }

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
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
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
  <dc:title>Inventario</dc:title>
  <dc:creator>SP Soluciones</dc:creator>
</cp:coreProperties>`),
    },
    {
      name: "xl/workbook.xml",
      data: xmlUtf8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Inventario" sheetId="1" r:id="rId1"/>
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
  <fonts count="1"><font><sz val="11"/><color theme="1"/><name val="Calibri"/><family val="2"/></font></fonts>
  <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`),
    },
    {
      name: "xl/sharedStrings.xml",
      data: xmlUtf8(sst),
    },
    {
      name: "xl/worksheets/sheet1.xml",
      data: xmlUtf8(sheetXml(rows, sharedIndex)),
    },
  ];

  return buildZip(files);
}

export function inventarioExcelFilename(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `inventario-${y}-${m}-${d}.xlsx`;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

export function downloadInventarioExcel(
  bytes: Uint8Array,
  filename: string,
): void {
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
