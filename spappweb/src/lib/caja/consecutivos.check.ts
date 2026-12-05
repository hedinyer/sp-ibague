import assert from "node:assert/strict";
import {
  auditarConsecutivos,
  consecutivosCuadran,
  formatConsecutivo,
  partirTiques,
  rangoConsecutivos,
} from "./consecutivos.ts";
import { buildCajaInforme } from "./caja-informe.ts";

const rango = (desde: number, hasta: number) =>
  Array.from({ length: hasta - desde + 1 }, (_, i) => desde + i);

assert.equal(formatConsecutivo(1), "000001");
assert.equal(formatConsecutivo(2001), "002001");
assert.equal(formatConsecutivo(null), "—");

// Turno normal: 2001..2150 = 150 transacciones.
const normal = auditarConsecutivos({
  numeros: rango(2001, 2150),
  hastaSesionAnterior: 2000,
});
assert.equal(normal.desde, 2001);
assert.equal(normal.hasta, 2150);
assert.equal(normal.cantidad, 150);
assert.equal(normal.saltos.length, 0);
assert.equal(normal.continuidadOk, true);
assert.equal(consecutivosCuadran(normal), true);
assert.equal(rangoConsecutivos(normal), "002001 – 002150");

// Hueco: el reporte salta del 150 al 155 (faltan 151..154).
const conHueco = auditarConsecutivos({
  numeros: [...rango(1, 150), ...rango(155, 160)],
  hastaSesionAnterior: 0,
});
assert.deepEqual(conHueco.saltos, [151, 152, 153, 154]);
assert.equal(conHueco.cantidad, 160);
assert.equal(conHueco.continuidadOk, true);
assert.equal(consecutivosCuadran(conHueco), false);

// Anulados: el número sigue en la secuencia y suma cero.
const conAnulado = auditarConsecutivos({
  numeros: rango(2040, 2049),
  anulados: [{ consecutivo: 2045, motivo: "Cobro duplicado", at: null }],
  hastaSesionAnterior: 2039,
});
assert.equal(conAnulado.cantidad, 10);
assert.equal(conAnulado.cantidadAnulada, 1);
assert.equal(conAnulado.anulados[0].consecutivo, 2045);
assert.deepEqual(conAnulado.saltos, []);
assert.equal(consecutivosCuadran(conAnulado), true);

// Continuidad rota: la sesión anterior cerró en 2000 y hoy arranca en 2005.
const roto = auditarConsecutivos({
  numeros: rango(2005, 2010),
  hastaSesionAnterior: 2000,
});
assert.equal(roto.continuidadOk, false);
assert.deepEqual(roto.faltantesAntes, [2001, 2002, 2003, 2004]);
assert.equal(consecutivosCuadran(roto), false);

// Sin sesión anterior no se exige continuidad.
const primera = auditarConsecutivos({
  numeros: [7, 8, 9],
  hastaSesionAnterior: null,
});
assert.equal(primera.continuidadOk, true);
assert.deepEqual(primera.faltantesAntes, []);

// Turno sin ventas.
const vacio = auditarConsecutivos({ numeros: [], hastaSesionAnterior: 58 });
assert.equal(vacio.desde, null);
assert.equal(vacio.cantidad, 0);
assert.equal(consecutivosCuadran(vacio), true);
assert.equal(rangoConsecutivos(vacio), "Sin tiques");

// Un solo tique.
const uno = auditarConsecutivos({ numeros: [59], hastaSesionAnterior: 58 });
assert.equal(rangoConsecutivos(uno), "000059");
assert.equal(uno.cantidad, 1);

// Tiques repetidos (doble lectura) no inflan el conteo.
const repetidos = auditarConsecutivos({
  numeros: [10, 10, 11, 12],
  hastaSesionAnterior: 9,
});
assert.equal(repetidos.cantidad, 3);
assert.deepEqual(repetidos.saltos, []);

// partirTiques: la anulada no suma dinero pero conserva su número.
const mezcla = [
  { id: "a", consecutivo: 1, anuladaAt: null, monto: 1000 },
  { id: "b", consecutivo: 2, anuladaAt: "2026-11-10T15:00:00Z", monto: 2000 },
  { id: "c", consecutivo: 3, anuladaAt: null, monto: 3000 },
];
const { vigentes, anulados } = partirTiques(mezcla);
assert.equal(vigentes.length, 2);
assert.equal(anulados.length, 1);
assert.equal(anulados[0].id, "b");
assert.equal(
  vigentes.reduce((s, t) => s + t.monto, 0),
  4000,
);

// Regla contable de punta a punta: la anulada no entra al efectivo esperado,
// pero sí aparece en la auditoría de numeración.
const informe = buildCajaInforme({
  montoApertura: 100_000,
  ventasProducto: 4000, // solo las vigentes
  ventasMoto: 0,
  entradas: 0,
  salidas: 0,
  ventasProductoRaw: [
    { id: "a", consecutivo: 1, clienteNombre: "Ana", nombres: ["Filtro"], monto: 1000, medio: "efectivo", at: "2026-11-10T15:00:00Z" },
    { id: "c", consecutivo: 3, clienteNombre: "Carlos", nombres: ["Aceite"], monto: 3000, medio: "efectivo", at: "2026-11-10T16:00:00Z" },
  ],
  tiquesRaw: [
    { consecutivo: 1, anuladaAt: null, anulacionMotivo: null },
    { consecutivo: 2, anuladaAt: "2026-11-10T15:30:00Z", anulacionMotivo: "Cobro duplicado" },
    { consecutivo: 3, anuladaAt: null, anulacionMotivo: null },
  ],
  hastaSesionAnterior: 0,
  pagosRaw: [],
  egresosRaw: [],
});
assert.equal(informe.efectivo.esperadoEnCaja, 104_000);
assert.equal(informe.efectivo.ventasProducto, 4000);
assert.equal(informe.consecutivos?.cantidadAnulada, 1);
assert.equal(informe.consecutivos?.anulados[0].motivo, "Cobro duplicado");
assert.equal(informe.consecutivos?.cantidad, 3);
assert.equal(consecutivosCuadran(informe.consecutivos ?? null), true);
// El detalle lista tiques vigentes (incluye $0); la anulada no.
assert.equal(informe.detalle.length, 2);
// Y muestra el número de tique, no el UUID.
assert.ok(informe.detalle.every((d) => /^\d{6} · /.test(d.etiqueta)));

// Venta tienda por Davivienda: sale en detalle y en bucket davivienda,
// sin inflar el efectivo esperado del cajón.
const conTransfer = buildCajaInforme({
  montoApertura: 100_000,
  ventasProducto: 0,
  ventasMoto: 0,
  entradas: 0,
  salidas: 0,
  ventasProductoRaw: [
    {
      id: "casco",
      consecutivo: 3,
      clienteNombre: "Valentina",
      nombres: ["CASCO"],
      monto: 70_000,
      medio: "davivienda",
      at: "2026-12-03T21:37:47.430Z",
    },
  ],
  tiquesRaw: [{ consecutivo: 3, anuladaAt: null, anulacionMotivo: null }],
  pagosRaw: [],
  egresosRaw: [],
});
assert.equal(conTransfer.detalle.length, 1);
assert.equal(conTransfer.davivienda.monto, 70_000);
assert.equal(conTransfer.davivienda.cantidad, 1);
assert.equal(conTransfer.ingresosDia, 70_000);
assert.equal(conTransfer.efectivo.esperadoEnCaja, 100_000);
assert.equal(conTransfer.efectivo.ventasProducto, 0);

// Factura en $0: aparece en detalle (Excel) sin mover totales.
const conCero = buildCajaInforme({
  montoApertura: 100_000,
  ventasProducto: 0,
  ventasMoto: 0,
  entradas: 0,
  salidas: 0,
  ventasProductoRaw: [
    {
      id: "fiado",
      consecutivo: 4,
      clienteNombre: "Jonathan",
      nombres: ["Guaya"],
      monto: 0,
      medio: "efectivo",
      at: "2026-12-02T20:27:46.920Z",
    },
  ],
  tiquesRaw: [{ consecutivo: 4, anuladaAt: null, anulacionMotivo: null }],
  pagosRaw: [],
  egresosRaw: [],
});
assert.equal(conCero.detalle.length, 1);
assert.equal(conCero.detalle[0]?.monto, 0);
assert.equal(conCero.ingresosDia, 0);
assert.equal(conCero.efectivo.esperadoEnCaja, 100_000);

console.log("consecutivos.check OK");
