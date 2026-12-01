import assert from "node:assert/strict";
import {
  dayEndBogota,
  dayStartBogota,
  ventanaDiaBogota,
} from "./caja-dia.ts";

assert.equal(dayStartBogota("2026-11-23"), "2026-11-23T05:00:00.000Z");
assert.equal(dayEndBogota("2026-11-23"), "2026-11-24T05:00:00.000Z");
assert.equal(dayStartBogota("2026-11-24"), "2026-11-24T05:00:00.000Z");
assert.equal(dayEndBogota("2026-11-24"), "2026-11-25T05:00:00.000Z");

const v = ventanaDiaBogota("2026-11-23");
assert.equal(v.inicio, dayStartBogota("2026-11-23"));
assert.equal(v.finExclusivo, dayEndBogota("2026-11-23"));
assert.ok(v.inicio < v.finExclusivo);

console.log("caja/caja-dia.check: ok");
