import { estadoTrasAplicaciones } from "./recompactar-pagos-tarifa.ts";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

assert(
  estadoTrasAplicaciones({
    sumAplicado: 42_000,
    montoEsperado: 42_000,
    fechaVencimiento: "2026-12-08",
    hoyBogota: "2026-12-12",
  }) === "pagada",
  "completa → pagada",
);

assert(
  estadoTrasAplicaciones({
    sumAplicado: 0,
    montoEsperado: 42_000,
    fechaVencimiento: "2026-12-08",
    hoyBogota: "2026-12-12",
  }) === "vencida",
  "sin pago y vencida → vencida",
);

assert(
  estadoTrasAplicaciones({
    sumAplicado: 0,
    montoEsperado: 42_000,
    fechaVencimiento: "2026-12-14",
    hoyBogota: "2026-12-12",
  }) === "pendiente",
  "sin pago y futura → pendiente",
);

assert(
  estadoTrasAplicaciones({
    sumAplicado: 10_000,
    montoEsperado: 42_000,
    fechaVencimiento: "2026-12-14",
    hoyBogota: "2026-12-12",
  }) === "pendiente",
  "parcial futura → pendiente",
);

// Fantasma: cuota marcada pagada sin apps restantes → al reset debe vencida.
assert(
  estadoTrasAplicaciones({
    sumAplicado: 0,
    montoEsperado: 42_000,
    fechaVencimiento: "2026-12-10",
    hoyBogota: "2026-12-12",
  }) === "vencida",
  "fantasma sin apps y fecha pasada → vencida",
);

console.log("recompactar-pagos-tarifa.check OK");
