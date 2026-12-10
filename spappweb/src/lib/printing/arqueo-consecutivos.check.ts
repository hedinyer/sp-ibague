/**
 * Verificación del arqueo impreso: confirma que el bloque de consecutivos entra
 * en el HTML con el rango, los anulados y su motivo, y que una numeración rota
 * se marca. No toca la base: arma la sesión a mano.
 */
import assert from "node:assert/strict";
import type { CajaSesionState } from "@/lib/actions/caja-actions";
import { buildCajaArqueoReceiptHtml } from "./caja-arqueo-receipt.ts";
import { buildCajaInforme } from "../caja/caja-informe.ts";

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

const sesion = {
  id: "f3972809-211e-4dda-8fc3-3aea0bcd6980",
  fecha: "2026-11-10",
  montoApertura: 150_000,
  montoCierre: 204_000,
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
  efectivoEsperado: informe.efectivo.esperadoEnCaja,
  diferencia: 204_000 - informe.efectivo.esperadoEnCaja,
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
