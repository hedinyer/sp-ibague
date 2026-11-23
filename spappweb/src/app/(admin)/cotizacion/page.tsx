import { PageHeader } from "@/components/layout/page-header";
import { CotizacionTabs } from "@/components/tienda/cotizacion-tabs";
import {
  getCotizacionById,
  listCotizaciones,
  type CotizacionRow,
} from "@/lib/actions/cotizacion-actions";

export default async function CotizacionPage({
  searchParams,
}: {
  searchParams: Promise<{ editar?: string; nueva?: string }>;
}) {
  const { editar } = await searchParams;

  const iniciales = await listCotizaciones().catch(() => [] as CotizacionRow[]);
  const enEdicion = editar
    ? await getCotizacionById(editar).catch(() => null)
    : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Cotización"
        description="Arma productos y servicios, guarda la cotización con su número de serie y consúltala cuando el cliente vuelva."
      />
      <CotizacionTabs iniciales={iniciales} enEdicion={enEdicion} />
    </div>
  );
}
