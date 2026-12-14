import assert from "node:assert/strict";
import {
  formatPagoMixtoMotoNota,
  parsePagoMixtoMoto,
} from "./pago-mixto-moto.ts";

assert.equal(parsePagoMixtoMoto(null), null);
assert.equal(parsePagoMixtoMoto("MILAN NEGRA"), null);

const parsed = parsePagoMixtoMoto(
  "MILAN NEGRA\nPago mixto: efectivo=1625000; datafono=3474000\nAbono viejo",
);
assert.deepEqual(parsed, { efectivo: 1625000, datafono: 3474000 });

assert.equal(
  formatPagoMixtoMotoNota({ efectivo: 1625000, datafono: 3474000 }),
  "Pago mixto: efectivo=1625000; datafono=3474000",
);

console.log("caja/pago-mixto-moto.check.ts: ok");
