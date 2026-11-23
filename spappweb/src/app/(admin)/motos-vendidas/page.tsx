import { getGarajeMotosVendidas } from "@/lib/pipeline/queries";
import { MotosVendidasTable } from "@/components/vendidas/motos-vendidas-table";
import { PageHeader } from "@/components/layout/page-header";

export default async function MotosVendidasPage() {
  const motos = await getGarajeMotosVendidas();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Vendidas"
        description="Todas las ventas cerradas: crédito entregado, contado entregado y patio marcado vendido. Una fila por placa."
      />
      <MotosVendidasTable motos={motos} />
    </div>
  );
}
