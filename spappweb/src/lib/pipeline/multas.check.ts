import assert from "node:assert/strict";
import {
  aplicarMontoACargos,
  isMultaPendiente,
  listMultasPendientes,
  montoMultasPendientes,
  ordenCargosParaPago,
  saldoPendiente,
  tieneMultaPendiente,
} from "./multas.ts";
import type { TarifaPagadaRow } from "./types.ts";

assert.equal(saldoPendiente(30_000, null), 30_000);
assert.equal(saldoPendiente(30_000, 10_000), 20_000);
assert.equal(saldoPendiente(30_000, 30_000), 0);

const multaVencida = {
  tipo: "multa",
  estado: "vencida",
  monto_esperado: 30_000,
  monto_pagado: null,
} as const;
assert.equal(isMultaPendiente(multaVencida), true);
assert.equal(
  isMultaPendiente({ ...multaVencida, estado: "pagada", monto_pagado: 30_000 }),
  false,
);
assert.equal(
  isMultaPendiente({ ...multaVencida, tipo: "cuota" }),
  false,
);

const tarifas = [
  {
    id: "cuota-21",
    tipo: "cuota",
    estado: "vencida",
    monto_esperado: 40_000,
    monto_pagado: null,
    motivo: null,
  },
  {
    id: "multa-1",
    tipo: "multa",
    estado: "vencida",
    monto_esperado: 30_000,
    monto_pagado: null,
    motivo: "deuda mas de 5 días",
  },
] as TarifaPagadaRow[];

const multas = listMultasPendientes(tarifas);
assert.equal(multas.length, 1);
assert.equal(multas[0]?.monto, 30_000);
assert.equal(multas[0]?.motivo, "deuda mas de 5 días");
assert.equal(montoMultasPendientes(multas), 30_000);
assert.equal(tieneMultaPendiente({ multasPendientes: multas }), true);

const cargos = [
  { id: "cuota-21", tipo: "cuota" as const, saldo: 40_000 },
  { id: "cuota-22", tipo: "cuota" as const, saldo: 40_000 },
  { id: "multa-1", tipo: "multa" as const, saldo: 30_000 },
];

assert.deepEqual(
  ordenCargosParaPago(cargos, "cuota-21").map((c) => c.id),
  ["multa-1", "cuota-21", "cuota-22"],
);

// Pago de una cuota con multa: primero multa, el resto a la cuota.
assert.deepEqual(aplicarMontoACargos(cargos, 40_000, "cuota-21"), [
  { id: "multa-1", aplicado: 30_000 },
  { id: "cuota-21", aplicado: 10_000 },
]);

// Pago que cubre multa + una cuota completa.
assert.deepEqual(aplicarMontoACargos(cargos, 70_000, "cuota-21"), [
  { id: "multa-1", aplicado: 30_000 },
  { id: "cuota-21", aplicado: 40_000 },
]);

console.log("multas.check OK");
