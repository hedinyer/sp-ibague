import { listVentasProductoHistorial } from "@/lib/actions/venta-producto-actions";
import { HistorialVentasClient } from "@/components/historial-ventas/historial-ventas-client";
import { PageHeader } from "@/components/layout/page-header";

export const dynamic = "force-dynamic";

export default async function HistorialVentasPage() {
  const ventas = await listVentasProductoHistorial().catch(() => []);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Historial"
        description="Ventas de productos: ver, abonar, anular con motivo e imprimir de nuevo."
      />
      <HistorialVentasClient ventas={ventas} />
    </div>
  );
}
