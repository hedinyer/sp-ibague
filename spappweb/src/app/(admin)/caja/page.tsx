import { CajaCuadrePanel } from "@/components/caja/caja-cuadre-panel";
import { PageHeader } from "@/components/layout/page-header";
import { getCajaSesionHoy } from "@/lib/actions/caja-actions";

export default async function CajaPage() {
  const sesion = await getCajaSesionHoy().catch(() => null);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Caja"
        description="El dinero del día. Para vender un producto y bajar el inventario, cobra en Vender."
      />
      <CajaCuadrePanel initialSesion={sesion} />
    </div>
  );
}
