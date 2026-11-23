import { getAllVendidasMotos } from "@/lib/pipeline/queries";
import { VendidasManager } from "@/components/vendidas/vendidas-manager";
import { PageHeader } from "@/components/layout/page-header";

export default async function VendidasPage() {
  const motos = await getAllVendidasMotos();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="En calle"
        description="Cartera en calle: mora y enlace a Motos cuando toque recuperar."
      />
      <VendidasManager motos={motos} />
    </div>
  );
}
