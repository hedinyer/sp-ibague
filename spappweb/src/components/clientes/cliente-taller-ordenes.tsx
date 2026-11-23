import Link from "next/link";
import {
  ORDEN_ESTADO_LABEL,
  type OrdenTallerClienteItem,
} from "@/lib/taller/types";

export function ClienteTallerOrdenes({
  ordenes,
}: {
  ordenes: OrdenTallerClienteItem[];
}) {
  if (ordenes.length === 0) return null;

  return (
    <section className="rounded-xl border border-border bg-card">
      <h2 className="border-b border-border px-4 py-3 text-sm font-medium">
        Taller
      </h2>
      <ul>
        {ordenes.map((orden) => (
          <li
            key={orden.id}
            className="flex items-center justify-between gap-3 border-b border-border px-4 py-2.5 last:border-b-0"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">
                {orden.placa?.trim() || `Orden #${orden.numero}`}
                {orden.modelo ? ` · ${orden.modelo}` : ""}
              </p>
              <p className="text-xs text-muted-foreground">
                {ORDEN_ESTADO_LABEL[orden.estado]} ·{" "}
                {new Date(orden.created_at).toLocaleDateString("es-CO")}
              </p>
            </div>
            <Link
              href={`/taller/${orden.id}`}
              aria-label={`Abrir orden ${orden.placa?.trim() || `#${orden.numero}`}`}
              className="shrink-0 text-sm font-medium underline-offset-4 hover:underline"
            >
              Abrir
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
