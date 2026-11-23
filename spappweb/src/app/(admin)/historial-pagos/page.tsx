import { HistorialPagosClient } from "@/components/historial-pagos/historial-pagos-client";
import { PageHeader } from "@/components/layout/page-header";
import { listHistorialPagos } from "@/lib/actions/historial-pagos-actions";

function todayBogota(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
  }).format(new Date());
}

export default async function HistorialPagosPage() {
  const hoy = todayBogota();
  const initial = await listHistorialPagos({
    fechaDesde: hoy,
    fechaHasta: hoy,
  });

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <PageHeader
        title="Historial de pagos"
        description="Pagos ya confirmados. Filtra por día o por cliente."
      />
      <HistorialPagosClient
        initialRows={initial.rows}
        initialTotalMonto={initial.totalMonto}
        initialTruncated={initial.truncated}
      />
    </div>
  );
}
