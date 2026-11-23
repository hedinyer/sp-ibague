/**
 * Comprobación de la lógica pura de cotizaciones.
 * Ejecutar: node --experimental-strip-types src/lib/cotizacion/format.check.ts
 */
import assert from "node:assert/strict";
import {
  cotizacionVencida,
  hoyBogotaISO,
  numeroCotizacion,
  sumarDiasISO,
  vigenciaLabelISO,
} from "./format.ts";

assert.equal(numeroCotizacion(1), "COT-000001");
assert.equal(numeroCotizacion(42), "COT-000042");
assert.equal(numeroCotizacion(1234567), "COT-1234567");
assert.equal(numeroCotizacion(null), "COT-—");

// Suma de días sin saltos por huso horario.
assert.equal(sumarDiasISO("2026-11-10", 5), "2026-11-15");
assert.equal(sumarDiasISO("2026-12-30", 5), "2027-01-04");
assert.equal(sumarDiasISO("2026-02-27", 1), "2026-02-28");
assert.equal(sumarDiasISO("2028-02-28", 1), "2028-02-29");

// Vencida solo cuando el último día ya pasó.
assert.equal(cotizacionVencida("2026-11-15", "2026-11-10"), false);
assert.equal(cotizacionVencida("2026-11-15", "2026-11-15"), false);
assert.equal(cotizacionVencida("2026-11-15", "2026-11-16"), true);

// Etiqueta legible de la fecha guardada.
assert.equal(vigenciaLabelISO("2026-11-15"), "domingo, 15 de noviembre");
assert.equal(vigenciaLabelISO("2026-11-15T00:00:00"), "domingo, 15 de noviembre");

// Hoy en Bogotá: 2026-11-11 02:00 UTC todavía es 10 de noviembre allá.
assert.equal(hoyBogotaISO(new Date("2026-11-11T02:00:00Z")), "2026-11-10");
assert.equal(hoyBogotaISO(new Date("2026-11-11T06:00:00Z")), "2026-11-11");

console.log("cotizacion/format: OK");
