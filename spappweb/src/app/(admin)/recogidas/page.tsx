import {
  getAllGarajeMotos,
  getAllGarajeParqueaderos,
} from "@/lib/pipeline/queries";
import {
  getRecogidaNovedadesByMotoIds,
  getRecogidaTrasladosPendientes,
} from "@/lib/recogidas/queries";
import { RecogidasManager } from "@/components/recogidas/recogidas-manager";
import { PageHeader } from "@/components/layout/page-header";

export default async function RecogidasPage({
  searchParams,
}: {
  searchParams: Promise<{ moto?: string }>;
}) {
  const params = await searchParams;
  const [parqueaderos, motos, traslados] = await Promise.all([
    getAllGarajeParqueaderos(),
    getAllGarajeMotos(),
    getRecogidaTrasladosPendientes(),
  ]);
  const novedadesByMoto = await getRecogidaNovedadesByMotoIds(
    motos.map((m) => m.id),
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Motos"
        description="Inventario de Ibagué. Busca por placa para cambiar el estado o traer la moto."
      />
      <RecogidasManager
        parqueaderos={parqueaderos}
        motos={motos}
        traslados={traslados}
        novedadesByMoto={novedadesByMoto}
        initialMotoId={params.moto ?? null}
      />
    </div>
  );
}
