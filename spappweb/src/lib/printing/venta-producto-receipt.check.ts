/**
 * La tirilla de venta de tienda debe llevar el consecutivo POS bien visible:
 * es el soporte físico del tique (mismo número que audita el arqueo).
 */
import assert from "node:assert/strict";
import { buildVentaProductoReceiptHtml } from "./venta-producto-receipt.ts";
import type { VentaProductoRow } from "@/lib/actions/venta-producto-actions";

const venta: VentaProductoRow = {
  id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  consecutivo: 58,
  anuladaAt: null,
  anuladaPor: null,
  anulacionMotivo: null,
  clienteNombre: "Ana Pérez",
  clienteCedula: "123",
  clienteCelular: "3001234567",
  total: 25_000,
  montoPagado: 25_000,
  medioPago: "efectivo",
  notas: null,
  createdAt: "2026-11-10T17:00:00.000Z",
  items: [
    {
      id: "item-1",
      productoId: 1,
      sku: "ACE-01",
      nombre: "Aceite 20W50",
      cantidad: 1,
      precioUnitario: 25_000,
      subtotal: 25_000,
      ubicacion: "Soluciones",
      tipo: "producto",
    },
  ],
  clienteSelfieUrl: null,
  motoImagenUrl: null,
  motoPlaca: null,
  motoModelo: null,
  motoColor: null,
  clienteNombreReal: null,
};

const html = await buildVentaProductoReceiptHtml(venta, "http://localhost");

assert.ok(html.includes("Consecutivo"), "debe etiquetar el consecutivo");
assert.ok(html.includes("000058"), "debe mostrar el número con ceros");
assert.ok(html.includes("Aceite 20W50"), "debe listar el producto");
assert.ok(html.includes("Ana Pérez"), "debe mostrar el cliente");
assert.ok(html.includes("soporte físico"), "debe recordar que es soporte físico");
assert.ok(!html.includes("aaaaaaaa"), "no debe filtrar el UUID como folio");

const anulada: VentaProductoRow = {
  ...venta,
  anuladaAt: "2026-11-10T18:00:00.000Z",
  anulacionMotivo: "Cobro duplicado",
};
const htmlAnulada = await buildVentaProductoReceiptHtml(anulada, "");
assert.ok(htmlAnulada.includes("Tique anulado"), "marca de anulación");
assert.ok(htmlAnulada.includes("Cobro duplicado"), "motivo de anulación");
assert.ok(htmlAnulada.includes("000058"), "el anulado conserva el consecutivo");

console.log("venta-producto-receipt.check OK");
