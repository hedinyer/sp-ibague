import { VentaShell } from "@/components/venta/venta-shell";
import { getCajaSesionHoy } from "@/lib/actions/caja-actions";
import { cargarCotizacionEnVenta } from "@/lib/actions/cotizacion-venta-actions";
import type { VentaCotizacionCargada } from "@/lib/cotizacion/carrito-venta";

export default async function VentaPage({
  searchParams,
}: {
  searchParams: Promise<{ cotizacion?: string }>;
}) {
  const { cotizacion } = await searchParams;

  let cotizacionCargada: VentaCotizacionCargada | null = null;
  let avisoCotizacion: string | null = null;

  const [sesion, cargada] = await Promise.all([
    getCajaSesionHoy().catch(() => null),
    cotizacion
      ? cargarCotizacionEnVenta(cotizacion).catch((err: unknown) => {
          avisoCotizacion =
            err instanceof Error
              ? err.message
              : "No se pudo cargar la cotización.";
          return null;
        })
      : Promise.resolve(null),
  ]);
  cotizacionCargada = cargada;

  return (
    <div className="flex flex-col gap-6">
      <VentaShell
        initialSesion={sesion}
        cotizacion={cotizacionCargada}
        avisoCotizacion={avisoCotizacion}
      />
    </div>
  );
}
