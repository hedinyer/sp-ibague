import {
  buildPazSalvoProductoCredito,
  talonarioProductoCompleto,
} from "./producto-credito-paz-salvo.ts";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

assert(!talonarioProductoCompleto([]), "vacío no completo");
assert(
  !talonarioProductoCompleto([{ estado: "pagada" }, { estado: "pendiente" }]),
  "pendiente no completo",
);
assert(
  talonarioProductoCompleto([{ estado: "pagada" }, { estado: "pagada" }]),
  "todas pagadas",
);

try {
  buildPazSalvoProductoCredito({
    clienteNombre: "Ana",
    clienteCedula: "1",
    productoNombre: "Casco",
    cantidad: 1,
    cuotaDiaria: 5000,
    tarifas: [{ estado: "pendiente", numero_periodo: 1, fecha_vencimiento: "2026-01-01", monto_esperado: 5000, monto_pagado: null }],
  });
  throw new Error("debió fallar con pendiente");
} catch (e) {
  assert(
    e instanceof Error && e.message.includes("pendientes"),
    "error pendientes",
  );
}

const ok = buildPazSalvoProductoCredito({
  clienteNombre: " Ana ",
  clienteCedula: "123",
  productoNombre: "Casco",
  cantidad: 2,
  placa: "ABC123",
  cuotaDiaria: 10000,
  tarifas: [
    {
      estado: "pagada",
      numero_periodo: 2,
      fecha_vencimiento: "2026-01-02",
      monto_esperado: 10000,
      monto_pagado: 10000,
    },
    {
      estado: "pagada",
      numero_periodo: 1,
      fecha_vencimiento: "2026-01-01",
      monto_esperado: 10000,
      monto_pagado: null,
    },
  ],
  emitidoAt: "2026-11-07T15:00:00.000Z",
});

assert(ok.clienteNombre === "Ana", "trim nombre");
assert(ok.periodos === 2, "periodos");
assert(ok.totalPagado === 20000, "total");
assert(ok.fechaInicio === "2026-01-01", "inicio ordenado");
assert(ok.fechaFin === "2026-01-02", "fin ordenado");
assert(ok.cantidad === 2, "cantidad");

console.log("producto-credito-paz-salvo.check OK");
