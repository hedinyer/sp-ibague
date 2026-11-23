import "server-only";

import { getClientPipeline } from "@/lib/pipeline/queries";
import {
  buildPazSalvoProductoCredito,
  talonarioProductoCompleto,
} from "@/lib/pipeline/producto-credito-paz-salvo";
import { renderPazSalvoProductoCreditoPdf } from "@/lib/pipeline/producto-credito-paz-salvo-pdf";

function slug(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

export async function generatePazSalvoProductoCreditoPdf(
  userId: number,
  compraProductoCreditoId: string,
): Promise<{ buffer: Buffer; filename: string }> {
  const pipeline = await getClientPipeline(userId);
  if (!pipeline) {
    throw new Error("Cliente no encontrado.");
  }

  const item = pipeline.compraProductosCredito.find(
    (p) => p.id === compraProductoCreditoId,
  );
  if (!item || item.user_id !== userId) {
    throw new Error("Producto a crédito no encontrado.");
  }

  const tarifas = pipeline.tarifasProductoCredito.filter(
    (t) => t.compra_producto_credito_id === item.id,
  );
  if (!talonarioProductoCompleto(tarifas)) {
    throw new Error("El producto aún tiene cuotas pendientes.");
  }

  const data = buildPazSalvoProductoCredito({
    clienteNombre: pipeline.displayName || pipeline.user.user,
    clienteCedula: pipeline.user.user,
    productoNombre: item.nombre,
    cantidad: item.cantidad,
    placa: pipeline.compra?.placa ?? null,
    cuotaDiaria: item.cuota_diaria_monto * item.cantidad,
    tarifas,
  });

  const buffer = await renderPazSalvoProductoCreditoPdf(data);
  const who = slug(
    `${data.productoNombre}-${data.clienteNombre || String(userId)}`,
  );
  return {
    buffer,
    filename: `paz-y-salvo-${who}.pdf`,
  };
}
