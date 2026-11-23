import { getVentasContado } from "@/lib/actions/venta-moto-actions";
import { getAvailableBikes } from "@/lib/pipeline/queries";
import { VentaContadoManager } from "@/components/venta-contado/venta-contado-manager";
import { PageHeader } from "@/components/layout/page-header";

export default async function VentaContadoPage({
  searchParams,
}: {
  searchParams: Promise<{
    nuevo?: string;
    bikeId?: string;
    modelo?: string;
    color?: string;
  }>;
}) {
  const params = await searchParams;
  const [ventas, bikes] = await Promise.all([
    getVentasContado(),
    getAvailableBikes(),
  ]);

  let initialBikeId = params.bikeId?.trim() || undefined;
  if (
    !initialBikeId &&
    params.modelo?.trim() &&
    params.color?.trim()
  ) {
    const match = bikes.find(
      (b) =>
        b.modelo === params.modelo?.trim() &&
        b.color === params.color?.trim(),
    );
    if (match) initialBikeId = String(match.id);
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Contado"
        description="Cola de cobro en mostrador (sin entregar). Al entregar pasan a Vendidas."
      />
      <VentaContadoManager
        ventas={ventas}
        bikes={bikes}
        openNuevo={params.nuevo === "1"}
        initialBikeId={initialBikeId}
      />
    </div>
  );
}
