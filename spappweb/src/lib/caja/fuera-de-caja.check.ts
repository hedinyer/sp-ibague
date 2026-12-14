import assert from "node:assert/strict";
import { EFECTIVO_FUERA_DE_CAJA, quedaEnCaja } from "./fuera-de-caja.ts";

assert.equal(quedaEnCaja("pago", "cualquier-id"), true);
assert.equal(quedaEnCaja("venta", "cualquier-id"), true);
assert.equal(EFECTIVO_FUERA_DE_CAJA.length, 0);

console.log("caja/fuera-de-caja.check: ok");
