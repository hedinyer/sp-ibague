import assert from "node:assert/strict";
import {
  formatPrecioDesdeNumero,
  formatPrecioDesdeTexto,
  parseEnteroNoNegativo,
  parsePrecioColombiano,
  parsePrecioOpcional,
  sanitizePrecioInput,
} from "./numeros.ts";

// Lo que se escribe: solo cifras, puntos y comas.
assert.equal(sanitizePrecioInput("$80.000,50"), "80.000,50");
assert.equal(sanitizePrecioInput("  80 000  "), "80000");
assert.equal(sanitizePrecioInput("abc"), "");

// Pegar con formato no multiplica por mil.
assert.equal(parsePrecioColombiano("80.000"), 80000);
assert.equal(parsePrecioColombiano("$80.000,50"), 80000);
assert.equal(parsePrecioColombiano("80.000,50"), 80000);
assert.equal(parsePrecioColombiano("80000"), 80000);
assert.equal(parsePrecioColombiano("1.234.567"), 1234567);
assert.equal(parsePrecioColombiano("80,50"), 80);
assert.equal(parsePrecioColombiano("0"), 0);
assert.equal(parsePrecioColombiano("COP 12.500"), 12500);

// Sin cifras o negativo: inválido.
assert.ok(Number.isNaN(parsePrecioColombiano("")));
assert.ok(Number.isNaN(parsePrecioColombiano("   ")));
assert.ok(Number.isNaN(parsePrecioColombiano("abc")));
assert.ok(Number.isNaN(parsePrecioColombiano("-5000")));
assert.ok(Number.isNaN(parsePrecioColombiano("$")));

// Rangos opcionales de los filtros.
assert.equal(parsePrecioOpcional(""), null);
assert.equal(parsePrecioOpcional("10.000"), 10000);
assert.equal(parsePrecioOpcional("texto"), null);

// Formateo de ida y vuelta.
assert.equal(formatPrecioDesdeTexto("80000"), "80.000");
assert.equal(formatPrecioDesdeTexto("$80.000,50"), "80.000");
assert.equal(formatPrecioDesdeTexto(""), "");
assert.equal(formatPrecioDesdeNumero(80000), "80.000");
assert.equal(formatPrecioDesdeNumero(0), "0");
assert.equal(formatPrecioDesdeNumero(Number.NaN), "");

// Unidades y stock mínimo: enteros.
assert.equal(parseEnteroNoNegativo("12"), 12);
assert.equal(parseEnteroNoNegativo(" 3 und "), 3);
assert.equal(parseEnteroNoNegativo("0"), 0);
assert.ok(Number.isNaN(parseEnteroNoNegativo("")));
assert.ok(Number.isNaN(parseEnteroNoNegativo("dos")));

console.log("numeros.check OK");
