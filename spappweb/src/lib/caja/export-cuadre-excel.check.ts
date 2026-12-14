import assert from "node:assert/strict";
import { efectivoEsperadoSinApertura } from "./caja-informe.ts";
import {
  buildCuadreExcelFilas,
  buildCuadreExcelXlsx,
  columnaMedioCuadre,
  subtituloSaldoExcel,
  tituloCuadreExcel,
} from "./export-cuadre-excel.ts";

assert.equal(columnaMedioCuadre("Efectivo"), "efectivo");
assert.equal(columnaMedioCuadre("Nequi"), "nequi");
assert.equal(columnaMedioCuadre("Nequi / llave"), "nequi");
assert.equal(columnaMedioCuadre("Davivienda / Daviplata"), "beraycre");

assert.equal(
  tituloCuadreExcel("2026-11-19"),
  "CAJA BERA-SOLUCIONES PINILLA JUEVES 19 DE NOVIEMBRE DE 2026",
);
assert.equal(subtituloSaldoExcel("2026-11-19"), "SALDO DE NOVIEMBRE DE 2026");

const { filas, totales } = buildCuadreExcelFilas({
  montoApertura: 500_000,
  detalle: [
    {
      id: "t1",
      etiqueta: "000107 · Tienda · Aceite · Franco Guerrero",
      medioLabel: "Efectivo",
      monto: 106_000,
      at: "2026-11-19T15:00:00.000Z",
    },
    {
      id: "2",
      etiqueta: "Pago tarifa KFM60I",
      medioLabel: "Efectivo",
      monto: 500_000,
      at: "2026-11-19T16:00:00.000Z",
    },
    {
      id: "3",
      etiqueta: "Cobro Nequi",
      medioLabel: "Nequi",
      monto: 10_000,
      at: "2026-11-19T17:00:00.000Z",
    },
  ],
  egresos: [
    {
      id: "e1",
      concepto: "GASOLINA",
      beneficiario: "RAFAEL HERRERA",
      monto: 20_000,
      medio: "efectivo",
      medioLabel: "Efectivo",
      notas: null,
      createdAt: "2026-11-19T14:00:00.000Z",
    },
    {
      id: "e2",
      concepto: "COMPRA REPUESTOS",
      beneficiario: "JEFFERSON",
      monto: 127_600,
      medio: "nequi",
      medioLabel: "Nequi",
      notas: null,
      createdAt: "2026-11-19T18:00:00.000Z",
    },
  ],
  movimientos: [
    {
      tipo: "entrada",
      monto: 153_000,
      concepto: "TARIFA TIM88H",
      createdAt: "2026-11-19T15:30:00.000Z",
    },
  ],
  pagos: [
    {
      id: "v1",
      clienteNombre: "Carlos",
      monto: 25_000,
      medio: "efectivo",
      medioLabel: "Efectivo",
      contexto: "visita",
      contextoLabel: "Visita",
      confirmadoAt: "2026-11-19T16:30:00.000Z",
    },
  ],
});

// Orden agrupado: primero egresos, luego efectivo, luego nequi/beraycre.
assert.equal(filas[0]?.egresos, 20_000);
assert.equal(filas[1]?.pos, "000107");
assert.equal(filas[1]?.descripcion, "TIENDA · ACEITE · FRANCO GUERRERO");
assert.equal(filas[filas.length - 1]?.nequi, 127_600);

// Base de apertura (500.000) NO entra en EFECTIVO, así que valorEntregar
// ya descuenta la apertura (= esperadoEnCaja - montoApertura).
assert.equal(totales.efectivo, 106_000 + 500_000 + 153_000 + 25_000);
assert.equal(totales.egresos, 20_000);
assert.equal(totales.nequi, 10_000 + 127_600);
assert.equal(totales.valorEntregar, totales.efectivo - totales.egresos);
assert.equal(
  efectivoEsperadoSinApertura({
    apertura: 500_000,
    esperadoEnCaja: 500_000 + 941_000 - 91_000,
  }),
  850_000,
);

const bytes = buildCuadreExcelXlsx({
  fecha: "2026-11-19",
  montoApertura: 500_000,
  detalle: [
    {
      id: "t1",
      etiqueta: "000107 · Tienda · Aceite · Franco Guerrero",
      medioLabel: "Efectivo",
      monto: 106_000,
      at: "2026-11-19T15:00:00.000Z",
    },
  ],
  egresos: [],
  movimientos: [],
});
assert.ok(bytes.byteLength > 200);
assert.equal(bytes[0], 0x50);
assert.equal(bytes[1], 0x4b);

// Verifica XML interno: fórmulas reales SUM y resta C-D, sharedStrings y color rosa.
const text = new TextDecoder("latin1").decode(bytes);
assert.ok(text.includes("SUM(C5:C5)"), "falta fórmula SUM en GRAN TOTAL");
assert.ok(text.includes("C6-D6"), "falta fórmula de valor a entregar");
assert.ok(text.includes("FFF4CCCC"), "falta relleno rosa de la plantilla");
assert.ok(text.includes("sharedStrings.xml"), "falta tabla sharedStrings");

// Facturas en $0 deben salir en el Excel (POS + descripción + 0 en efectivo).
const { filas: filasCero } = buildCuadreExcelFilas({
  montoApertura: 500_000,
  detalle: [
    {
      id: "tienda-fiado",
      etiqueta: "000002 · Tienda · Guaya · Jonathan",
      medioLabel: "Efectivo",
      monto: 0,
      at: "2026-12-02T20:27:46.920Z",
    },
  ],
  egresos: [],
  movimientos: [],
});
assert.equal(filasCero.length, 1);
assert.equal(filasCero[0]?.pos, "000002");
assert.equal(filasCero[0]?.efectivo, 0);

// Datáfono: fila base + fila de interés 5% en BERAYCRE.
const { filas: filasDatafono, totales: totDatafono } = buildCuadreExcelFilas({
  montoApertura: 500_000,
  detalle: [
    {
      id: "moto-1",
      etiqueta: "Moto · SBR 150 · Wislenny",
      medioLabel: "Datáfono",
      monto: 2_650_000,
      at: "2026-12-09T20:00:00.000Z",
      recargoDatafono: 0,
    },
    {
      id: "moto-2",
      etiqueta: "Moto · SBR 150 · Wislenny",
      medioLabel: "Datáfono",
      monto: 2_650_000,
      at: "2026-12-09T20:00:01.000Z",
      recargoDatafono: 265_000,
    },
  ],
  egresos: [],
  movimientos: [],
});
assert.equal(filasDatafono.length, 3);
assert.equal(filasDatafono[0]?.beraycre, 2_650_000);
assert.equal(filasDatafono[1]?.beraycre, 2_650_000);
assert.equal(
  filasDatafono[2]?.descripcion,
  "INTERES POR PAGO CON TARJETA DE CREDITO 5% (2,650,000)",
);
assert.equal(filasDatafono[2]?.beraycre, 265_000);
assert.equal(totDatafono.beraycre, 5_565_000);

// Pago mixto moto: efectivo en cajón + datáfono/interés en BERAYCRE.
const { filas: filasMixto, totales: totMixto } = buildCuadreExcelFilas({
  montoApertura: 500_000,
  detalle: [
    {
      id: "moto-abreu-efectivo",
      etiqueta: "Moto · MILAN · JOSE ANTONIO · Efectivo",
      medioLabel: "Efectivo",
      monto: 1_625_000,
      at: "2026-12-14T17:31:16.000Z",
      recargoDatafono: 0,
    },
    {
      id: "moto-abreu-datafono",
      etiqueta: "Moto · MILAN · JOSE ANTONIO · Datáfono",
      medioLabel: "Datáfono",
      monto: 3_474_000,
      at: "2026-12-14T17:31:16.000Z",
      recargoDatafono: 173_700,
    },
  ],
  egresos: [],
  movimientos: [],
});
assert.equal(filasMixto.length, 3);
assert.equal(filasMixto[0]?.efectivo, 1_625_000);
assert.equal(filasMixto[0]?.descripcion, "MOTO · MILAN · JOSE ANTONIO · EFECTIVO");
assert.equal(filasMixto[1]?.beraycre, 3_474_000);
assert.equal(filasMixto[1]?.descripcion, "MOTO · MILAN · JOSE ANTONIO · DATÁFONO");
assert.equal(filasMixto[2]?.beraycre, 173_700);
assert.equal(totMixto.efectivo, 1_625_000);
assert.equal(totMixto.beraycre, 3_647_700);

// Visita ya en detalle: no se duplica desde pagos.
const { filas: filasVisita, totales: totVisita } = buildCuadreExcelFilas({
  montoApertura: 0,
  detalle: [
    {
      id: "visita-1",
      etiqueta: "Juan Manuel · Visita domiciliaria",
      medioLabel: "Efectivo",
      monto: 50_000,
      at: "2026-12-10T15:00:00.000Z",
    },
  ],
  egresos: [],
  movimientos: [],
  pagos: [
    {
      id: "visita-1",
      clienteNombre: "Juan Manuel",
      monto: 50_000,
      medio: "efectivo",
      medioLabel: "Efectivo",
      contexto: "visita",
      contextoLabel: "Visita domiciliaria",
      confirmadoAt: "2026-12-10T15:00:00.000Z",
    },
  ],
});
assert.equal(filasVisita.length, 1);
assert.equal(totVisita.efectivo, 50_000);

console.log("export-cuadre-excel.check.ts: ok");
