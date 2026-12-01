import { CajaCuadrePanel } from "@/components/caja/caja-cuadre-panel";
import { PageHeader } from "@/components/layout/page-header";

// Shell-first: no esperamos getCajaSesionHoy en RSC (bloqueaba soft-nav).
// El panel carga la sesión en el cliente al montar.
export default function CajaPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Caja"
        description="El dinero del día. Recibos en Epson TM-T20IV; el cajón se abre al imprimir (RJ11 → puerto DK)."
      />
      <CajaCuadrePanel />
    </div>
  );
}
