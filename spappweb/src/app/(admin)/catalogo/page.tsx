import { getAllBikes } from "@/lib/pipeline/queries";
import { CatalogoManager } from "@/components/catalogo/catalogo-manager";
import { PageHeader } from "@/components/layout/page-header";

export default async function CatalogoPage() {
  const bikes = await getAllBikes();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Referencia"
        description="Catálogo de modelos: foto, color, precios y stock nuevo."
      />
      <CatalogoManager bikes={bikes} />
    </div>
  );
}
