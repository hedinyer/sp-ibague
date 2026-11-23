/**
 * Recibo de movimiento manual de caja: comprueba que distingue entrada de
 * salida con el signo y el color correctos, que lleva concepto, monto, quién lo
 * registró y el folio, y que escapa texto del concepto (un concepto con < o &
 * no debe romper el HTML).
 */
import assert from "node:assert/strict";
import {
  buildCajaMovimientoReceiptHtml,
  folioMovimiento,
} from "./caja-movimiento-receipt.ts";

const ID = "6bd598a4-6594-4c43-aa8a-dc7fae5b5951";

assert.equal(folioMovimiento(ID), "6BD598A4");

const entrada = await buildCajaMovimientoReceiptHtml({
  id: ID,
  tipo: "entrada",
  monto: 50_000,
  concepto: "Cambio para el turno",
  createdAt: "2026-11-10T16:47:01.027Z",
  usuario: "Juss",
  fechaSesion: "2026-11-10",
});

assert.ok(entrada.includes("ENTRADA DE EFECTIVO"), "falta el tipo entrada");
assert.ok(!entrada.includes("SALIDA DE EFECTIVO"), "no debe decir salida");
assert.ok(entrada.includes("Cambio para el turno"), "falta el concepto");
assert.ok(entrada.includes("Juss"), "falta quién registró");
assert.ok(entrada.includes("Caja del día"), "falta la fecha de la caja");
// La fecha de la sesión debe salir legible (10/11/2026), no cruda en ISO.
assert.ok(!entrada.includes(">2026-11-10<"), "la fecha de la caja no debe ir cruda");
assert.ok(entrada.includes("10/11/2026"), "la fecha de la caja debe ser legible");
assert.ok(entrada.includes("6BD598A4"), "falta el folio");
assert.ok(entrada.includes("+$"), "la entrada debe llevar signo +");
assert.ok(entrada.includes("#15803d"), "la entrada va en verde");
assert.ok(entrada.includes("no es factura"), "debe aclarar que no es factura");

const salida = await buildCajaMovimientoReceiptHtml({
  id: ID,
  tipo: "salida",
  monto: 12_500,
  concepto: "Retiro para proveedor",
  createdAt: "2026-11-10T17:00:00.000Z",
  usuario: null,
  fechaSesion: null,
});

assert.ok(salida.includes("SALIDA DE EFECTIVO"), "falta el tipo salida");
assert.ok(salida.includes("−$"), "la salida debe llevar signo menos");
assert.ok(salida.includes("#b91c1c"), "la salida va en rojo");
// Sin usuario no se inventa una fila vacía.
assert.ok(!salida.includes(">Registró<"), "no debe mostrar fila sin usuario");

// El concepto se escapa: nada de inyectar HTML desde un campo de texto libre.
const conHtml = await buildCajaMovimientoReceiptHtml({
  id: ID,
  tipo: "salida",
  monto: 1_000,
  concepto: '<script>alert("x")</script> & más',
  createdAt: "2026-11-10T17:00:00.000Z",
  usuario: null,
});
assert.ok(!conHtml.includes("<script>"), "el concepto debe escapar <script>");
assert.ok(conHtml.includes("&lt;script&gt;"), "debe quedar escapado");
assert.ok(conHtml.includes("&amp; más"), "debe escapar el ampersand");

console.log("caja-movimiento-receipt.check OK");
