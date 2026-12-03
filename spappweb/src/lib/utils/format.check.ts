import assert from "node:assert/strict";
import { parseCopInput } from "./format-cop.ts";
import { formatDate, formatDateOnly, parseDateOnlyYmd } from "./format-date.ts";

assert.deepEqual(parseDateOnlyYmd("2026-08-24"), { y: 2026, m: 8, d: 24 });
assert.deepEqual(parseDateOnlyYmd("2026-08-24T00:00:00.000Z"), {
  y: 2026,
  m: 8,
  d: 24,
});

const shown = formatDateOnly("2026-08-24");
assert.match(shown, /24/);
assert.doesNotMatch(shown, /23/);

const dated = formatDate("2026-09-24T19:30:00-05:00");
assert.match(dated, /24/);
assert.match(dated, /30/);
assert.doesNotMatch(dated, /[\u00a0\u202f]/);

assert.equal(parseCopInput(""), undefined);
assert.equal(parseCopInput("   "), undefined);
assert.equal(parseCopInput("$."), undefined);
assert.equal(parseCopInput("0"), 0);
assert.equal(parseCopInput("25.000"), 25000);
assert.equal(parseCopInput("$ 25.000"), 25000);
assert.equal(parseCopInput("") ?? 25000, 25000);
assert.equal(parseCopInput("0") ?? 25000, 0);

console.log("format.check OK");
