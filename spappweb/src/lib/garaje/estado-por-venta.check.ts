import assert from "node:assert/strict";
import { estadoGarajeTrasVenta } from "./estado-por-venta.ts";

assert.equal(estadoGarajeTrasVenta("credito"), "en_calle");
assert.equal(estadoGarajeTrasVenta("contado"), "vendida");

console.log("estado-por-venta.check: ok");
