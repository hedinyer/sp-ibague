/**
 * Verificación del arqueo impreso: consecutivos, visitas, y que el cuadre de
 * efectivo ignore transferencias (Nequi/Davivienda no inflan lo esperado).
 */
import assert from "node:assert/strict";
import type { CajaSesionState } from "@/lib/actions/caja-actions";
import { buildCajaArqueoReceiptHtml } from "./caja-arqueo-receipt.ts";
import {
  buildCajaInforme,
  efectivoEsperadoSinApertura,
} from "../caja/caja-informe.ts";

const informe = buildCajaInforme({
  montoApertura: 150_000,
  ventasProducto: 4_000,
  ventasMoto: 0,
  entradas: 0,
  salidas: 0,
  ventasProductoRaw: [
    {
      id: "a",
      consecutivo: 57,
      clienteNombre: "Ana",
      nombres: ["Filtro"],
      monto: 1_000,
      medio: "efectivo",
      at: "2026-11-10T15:00:00Z",
    },
    {
      id: "c",
      consecutivo: 59,
      clienteNombre: "Carlos",
      nombres: ["Aceite"],
      monto: 3_000,
      medio: "efectivo",
      at: "2026-11-10T16:00:00Z",
    },
  ],
  tiquesRaw: [
    { consecutivo: 57, anuladaAt: null, anulacionMotivo: null },
    {
      consecutivo: 58,
      anuladaAt: "2026-11-10T15:30:00Z",
      anulacionMotivo: "Cobro duplicado",
    },
    { consecutivo: 59, anuladaAt: null, anulacionMotivo: null },
  ],
  hastaSesionAnterior: 56,
  pagosRaw: [
    {
      id: "visita-1",
      user_id: 12,
      cliente_nombre: "María López",
      monto: 50_000,
      medio_pago_admin: "efectivo",
      contexto_pago: "visita",
      confirmado_at: "2026-11-10T18:00:00Z",
    },
  ],
  egresosRaw: [],
});

const efectivoEsperado = informe.efectivo.esperadoEnCaja;
assert.equal(efectivoEsperado, 204_000);
assert.equal(efectivoEsperadoSinApertura(informe.efectivo), 54_000);

const sesion = {
  id: "f3972809-211e-4dda-8fc3-3aea0bcd6980",
  fecha: "2026-11-10",
  montoApertura: 150_000,
  montoCierre: efectivoEsperado,
  notasApertura: null,
  notasCierre: null,
  openedAt: "2026-11-10T14:09:25.760Z",
  closedAt: "2026-11-10T22:00:00.000Z",
  abierta: false,
  resumen: {
    ventasProducto: 4_000,
    ventasMoto: 0,
    entradas: 0,
    salidas: 0,
    cantidadVentasProducto: 2,
    cantidadVentasMoto: 0,
  },
  movimientos: [],
  egresos: [],
  informe,
  visitasResumen: {
    cobradas: [
      {
        pagoId: "visita-1",
        userId: 12,
        clienteNombre: "María López",
        monto: 50_000,
        medioLabel: "Efectivo",
        confirmadoAt: "2026-11-10T18:00:00Z",
      },
    ],
    pendientes: [],
    totalCobradoSesion: 50_000,
    totalPendiente: 0,
  },
  efectivoEsperado,
  diferencia: 0,
} as unknown as CajaSesionState;

const html = buildCajaArqueoReceiptHtml(sesion, "");

assert.ok(html.includes("Tiques del turno"), "falta el bloque de tiques");
assert.ok(html.includes("000057"), "falta el tique inicial");
assert.ok(html.includes("000059"), "falta el tique final");
assert.ok(html.includes("Cobro duplicado"), "falta el motivo del anulado");
assert.ok(html.includes("Visitas domiciliarias"), "falta el bloque de visitas");
assert.ok(html.includes("María López"), "falta el cliente de la visita");
assert.ok(
  informe.detalle.some((d) => d.id === "visita-1"),
  "la visita debe aparecer en el detalle del informe",
);
assert.ok(html.includes("Cuadra"), "el arqueo de 204.000 debe cuadrar");
assert.ok(!html.includes("Numeración rota"), "no debe marcar numeración rota");
assert.ok(
  html.includes("Efectivo en caja (solo billetes)"),
  "el bloque de efectivo debe dejar claro que son billetes",
);
assert.ok(
  html.includes("Transferencias (no entran al cajón)"),
  "las transferencias van aparte del cajón",
);
assert.ok(
  !html.includes("Ingresos del día"),
  "ingresos mixtos no deben mezclarse en el arqueo de efectivo",
);
assert.ok(
  !html.includes("Neto del día"),
  "neto mixto no debe mezclarse en el arqueo de efectivo",
);

// Caso del PDF de Ibagué: Nequi 168k + egreso efectivo 62.920 no debe
// meter las transferencias en el esperado del cajón.
const conNequi = buildCajaInforme({
  montoApertura: 500_000,
  ventasProducto: 0,
  ventasMoto: 0,
  entradas: 0,
  salidas: 0,
  ventasProductoRaw: [],
  tiquesRaw: [],
  pagosRaw: [
    {
      id: "n1",
      user_id: 1,
      cliente_nombre: "Cliente Nequi",
      monto: 168_000,
      medio_pago_admin: "nequi_nicolas",
      contexto_pago: "tarifa",
      confirmado_at: "2026-12-18T15:00:00Z",
    },
  ],
  egresosRaw: [
    {
      id: "e1",
      concepto: "Gasolina",
      beneficiario: null,
      monto: 62_920,
      medio_pago: "efectivo",
      notas: null,
      created_at: "2026-12-18T16:00:00Z",
    },
  ],
});
assert.equal(conNequi.nequi.monto, 168_000);
assert.equal(conNequi.efectivo.pagosSalida, 62_920);
assert.equal(conNequi.efectivo.esperadoEnCaja, 437_080);
assert.equal(efectivoEsperadoSinApertura(conNequi.efectivo), -62_920);

const esperadoCajon = conNequi.efectivo.esperadoEnCaja;
const htmlNequi = buildCajaArqueoReceiptHtml(
  {
    ...sesion,
    montoApertura: 500_000,
    montoCierre: esperadoCajon,
    informe: conNequi,
    efectivoEsperado: esperadoCajon,
    diferencia: 0,
    visitasResumen: {
      cobradas: [],
      pendientes: [],
      totalCobradoSesion: 0,
      totalPendiente: 0,
    },
  },
  "",
);
assert.ok(htmlNequi.includes("Nequi ingresos"), "debe listar Nequi aparte");
assert.ok(htmlNequi.includes("Cuadra"), "cajón 437.080 debe cuadrar sin Nequi");
assert.ok(
  htmlNequi.includes("437") || htmlNequi.includes("437.080"),
  "esperado = apertura − egreso efectivo",
);
assert.ok(
  !htmlNequi.includes("Ingresos del día"),
  "168k Nequi no debe colarse como ingreso de efectivo",
);

// Numeración rota: falta el 58 dentro del rango.
const roto = buildCajaArqueoReceiptHtml(
  {
    ...sesion,
    informe: buildCajaInforme({
      montoApertura: 150_000,
      ventasProducto: 4_000,
      ventasMoto: 0,
      entradas: 0,
      salidas: 0,
      ventasProductoRaw: [],
      tiquesRaw: [
        { consecutivo: 57, anuladaAt: null, anulacionMotivo: null },
        { consecutivo: 59, anuladaAt: null, anulacionMotivo: null },
      ],
      hastaSesionAnterior: 56,
      pagosRaw: [],
      egresosRaw: [],
    }),
  },
  "",
);
assert.ok(roto.includes("Numeración rota"), "debe alertar cuando falta un tique");

console.log("arqueo-consecutivos.check OK");
