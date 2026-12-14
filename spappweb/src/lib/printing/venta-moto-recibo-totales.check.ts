import assert from "node:assert/strict";
import { totalesReciboVentaMoto } from "./venta-moto-recibo-totales.ts";

// Pago 100% datáfono: base = pagado, total = pagado + 5%.
const full = totalesReciboVentaMoto({
  montoPagado: 2_650_000,
  medioPago: "datafono",
  recargoDatafono: 132_500,
  notas: null,
});
assert.equal(full.baseDatafono, 2_650_000);
assert.equal(full.recargo, 132_500);
assert.equal(full.totalCobrado, 2_782_500);
assert.deepEqual(full.medios, [{ label: "Datáfono", monto: 2_650_000 }]);

// Mixto Abreu: no aplicar 5% sobre los 5.099.000.
const mixto = totalesReciboVentaMoto({
  montoPagado: 5_099_000,
  medioPago: "datafono",
  recargoDatafono: 173_700,
  notas:
    "MILAN NEGRA\nPago mixto: efectivo=1625000; datafono=3474000\nAbono …",
});
assert.equal(mixto.baseDatafono, 3_474_000);
assert.equal(mixto.recargo, 173_700);
assert.equal(mixto.totalCobrado, 5_272_700);
assert.deepEqual(mixto.medios, [
  { label: "Efectivo", monto: 1_625_000 },
  { label: "Datáfono", monto: 3_474_000 },
]);
assert.notEqual(mixto.totalCobrado, 5_099_000 + Math.round(5_099_000 * 0.05));

// Efectivo sin recargo.
const cash = totalesReciboVentaMoto({
  montoPagado: 1_000_000,
  medioPago: "efectivo",
  recargoDatafono: 0,
});
assert.equal(cash.baseDatafono, 0);
assert.equal(cash.totalCobrado, 1_000_000);
assert.deepEqual(cash.medios, [{ label: "Efectivo", monto: 1_000_000 }]);

console.log("venta-moto-recibo-totales.check.ts: ok");
