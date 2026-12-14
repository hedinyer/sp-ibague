import assert from "node:assert/strict";
import {
  baseDesdeRecargoDatafono,
  calcularRecargoDatafono,
  esMedioDatafono,
  interesDatafonoLabel,
  recargoDatafonoParaMedio,
  totalCobradoConRecargoGuardado,
  totalConRecargoDatafono,
} from "./recargo-datafono.ts";

assert.equal(esMedioDatafono("datafono"), true);
assert.equal(esMedioDatafono("Datáfono"), false);
assert.equal(esMedioDatafono("efectivo"), false);
assert.equal(esMedioDatafono(null), false);

assert.equal(calcularRecargoDatafono(5_300_000), 265_000);
assert.equal(calcularRecargoDatafono(0), 0);
assert.equal(calcularRecargoDatafono(1), 0);
assert.equal(calcularRecargoDatafono(10), 1);
assert.equal(calcularRecargoDatafono(50_000), 2_500);
assert.equal(calcularRecargoDatafono(-100), 0);

assert.equal(totalConRecargoDatafono(5_300_000), 5_565_000);
assert.equal(totalConRecargoDatafono(50_000), 52_500);

assert.equal(recargoDatafonoParaMedio("datafono", 5_300_000), 265_000);
assert.equal(recargoDatafonoParaMedio("efectivo", 5_300_000), 0);
assert.equal(recargoDatafonoParaMedio("nequi", 50_000), 0);

assert.equal(
  interesDatafonoLabel(5_300_000),
  "INTERES POR PAGO CON TARJETA DE CREDITO 5% (5,300,000)",
);

assert.equal(totalCobradoConRecargoGuardado(5_099_000, 173_700), 5_272_700);
assert.equal(baseDesdeRecargoDatafono(173_700), 3_474_000);
assert.equal(baseDesdeRecargoDatafono(0), 0);
// No recalcular 5% sobre el pagado completo en mixtos.
assert.notEqual(
  totalCobradoConRecargoGuardado(5_099_000, 173_700),
  totalConRecargoDatafono(5_099_000),
);

console.log("recargo-datafono.check.ts: ok");
