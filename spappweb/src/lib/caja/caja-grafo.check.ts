import assert from "node:assert/strict";
import {
  camposDesdeDetalle,
  extractGrafoCobros,
  matchPagoDesdeGrafo,
  type GrafoCobroHint,
} from "./caja-grafo.ts";

const camposForm = camposDesdeDetalle({
  campos: {
    "0": '["$K1"]',
    _1_monto: "37000",
    _1_userId: "158",
    _1_compraId: "5d540f67-6fb9-4b6f-807f-709e4a75840d",
    _1_contexto: "tarifa",
    _1_medioPagoAdmin: "efectivo",
  },
  metodo: "POST",
});
assert.equal(camposForm.monto, "37000");
assert.equal(camposForm.compraId, "5d540f67-6fb9-4b6f-807f-709e4a75840d");
assert.equal(camposForm.medioPagoAdmin, "efectivo");

// Sin grupo de caja del punto configurado no se atribuye nada.
const hintsVacios = extractGrafoCobros([
  {
    usuario: "Ana",
    user_id: 304,
    creado_at: "2026-11-09T14:29:36.638Z",
    detalle: {
      campos: {
        _1_monto: "37000",
        _1_compraId: "5d540f67-6fb9-4b6f-807f-709e4a75840d",
        _1_medioPagoAdmin: "efectivo",
      },
    },
  },
]);
assert.equal(hintsVacios.length, 0);

const hints: GrafoCobroHint[] = [
  {
    origen: "pago",
    actor: { userId: 304, usuario: "Ana" },
    atMs: Date.parse("2026-11-09T14:29:36.638Z"),
    monto: 37000,
    compraId: "5d540f67-6fb9-4b6f-807f-709e4a75840d",
    userIdCliente: 158,
    contexto: "tarifa",
  },
];

const actorPago = matchPagoDesdeGrafo(
  {
    id: "21f376f7-5e4a-4fac-9990-47d55d0a6770",
    monto: 37000,
    confirmadoAt: "2026-11-09T14:29:36.199Z",
    compraId: "5d540f67-6fb9-4b6f-807f-709e4a75840d",
    userId: 158,
    contexto: "tarifa",
  },
  hints,
);
assert.equal(actorPago?.usuario, "Ana");

const otroMonto = matchPagoDesdeGrafo(
  {
    id: "f7a6ca28-7561-4e42-8f7e-fa59ff7e13b5",
    monto: 38000,
    confirmadoAt: "2026-11-09T14:05:38.993Z",
    compraId: "b54b4e0c-842f-4d53-86fd-ab49ddbdb1cf",
    userId: 273,
    contexto: "tarifa",
  },
  hints,
);
assert.equal(otroMonto, null);

console.log("caja-grafo.check OK");