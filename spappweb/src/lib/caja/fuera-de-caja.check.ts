import assert from "node:assert/strict";
import { EFECTIVO_FUERA_DE_CAJA, quedaEnCaja } from "./fuera-de-caja.ts";

assert.equal(EFECTIVO_FUERA_DE_CAJA.length, 0);
assert.equal(quedaEnCaja("pago", "cualquier-id"), true);
assert.equal(quedaEnCaja("venta", "cualquier-id"), true);

console.log("caja/fuera-de-caja.check: ok");