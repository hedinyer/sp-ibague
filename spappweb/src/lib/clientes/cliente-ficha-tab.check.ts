import assert from "node:assert/strict";
import { parseClienteFichaTab } from "./cliente-ficha-tab.ts";

assert.equal(parseClienteFichaTab("credito"), "credito");
assert.equal(parseClienteFichaTab("ops"), "ops");
assert.equal(parseClienteFichaTab(null), "resumen");
assert.equal(parseClienteFichaTab(undefined), "resumen");
assert.equal(parseClienteFichaTab(""), "resumen");
assert.equal(parseClienteFichaTab("nope"), "resumen");
assert.equal(parseClienteFichaTab("RESUMEN"), "resumen"); // case: treat unknown → resumen (no upper)

console.log("cliente-ficha-tab.check OK");
