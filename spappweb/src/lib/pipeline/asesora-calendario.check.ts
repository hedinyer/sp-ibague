import assert from "node:assert/strict";
import {
  applyAsesoraMarks,
  cuotasAsesoraFromMonto,
  pendingDays,
} from "./asesora-calendario.ts";

assert.equal(cuotasAsesoraFromMonto(35000, 35000), 1);
assert.equal(cuotasAsesoraFromMonto(36000, 35000), 1);
assert.equal(cuotasAsesoraFromMonto(69000, 35000), 2);
assert.equal(cuotasAsesoraFromMonto(70000, 35000), 2);

const receipts = [
  ["2026-09-19", 35000],
  ["2026-09-20", 35000],
  ["2026-09-21", 35000],
  ["2026-09-22", 35000],
  ["2026-09-23", 35000],
  ["2026-09-24", 35000],
  ["2026-09-25", 35000],
  ["2026-09-26", 35000],
  ["2026-09-27", 35000],
  ["2026-09-28", 35000],
  ["2026-09-29", 35000],
  ["2026-09-30", 35000],
  ["2026-10-01", 35000],
  ["2026-10-03", 70000],
  ["2026-10-05", 70000],
  ["2026-10-07", 70000],
  ["2026-10-09", 35000],
  ["2026-10-10", 70000],
  ["2026-10-13", 70000],
  ["2026-10-14", 35000],
  ["2026-10-15", 35000],
  ["2026-10-16", 35000],
  ["2026-10-18", 69000],
  ["2026-10-19", 36000],
  ["2026-10-20", 35000],
  ["2026-10-21", 35000],
  ["2026-10-22", 35000],
  ["2026-10-24", 70000],
  ["2026-10-26", 35000],
  ["2026-10-27", 35000],
  ["2026-10-28", 35000],
].map(([ymd, monto]) => ({ ymd: String(ymd), monto: Number(monto) }));

const marked = applyAsesoraMarks({
  inicio: "2026-09-19",
  receipts,
  cuota: 35000,
});
const huecos = pendingDays("2026-09-19", "2026-10-28", marked);
assert.deepEqual(huecos, ["2026-10-13", "2026-10-25"]);

console.log("asesora-calendario.check ok");
