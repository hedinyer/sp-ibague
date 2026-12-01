import { VentaShell } from "@/components/venta/venta-shell";
import { getCajaAbiertaHoy } from "@/lib/actions/caja-actions";
import { cargarCotizacionEnVenta } from "@/lib/actions/cotizacion-venta-actions";

export default async function VentaPage({
  searchParams,
}: {
  searchParams: Promise<{ cotizacion?: string }>;
}) {
  const { cotizacion } = await searchParams;

  let avisoCotizacion: string | null = null;

  const [cajaAbierta, cotizacionCargada] = await Promise.all([
    getCajaAbiertaHoy().catch(() => false),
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

  return (
    <div className="flex flex-col gap-6">
      <VentaShell
        cajaAbiertaInicial={cajaAbierta}
        cotizacion={cotizacionCargada}
        avisoCotizacion={avisoCotizacion}
      />
    </div>
  );
}
