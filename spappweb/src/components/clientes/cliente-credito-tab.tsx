"use client";

import { RentingPanel } from "@/components/pipeline/renting-panel";
import { TrackingPanel } from "@/components/pipeline/tracking-panel";
import {
  CONTEXTO_PAGO_LABELS,
  type ClientPipeline,
  type PagoHistorialRow,
} from "@/lib/pipeline/types";
import { formatCop, formatDate } from "@/lib/utils/format";

function contextoPagoLabel(pago: PagoHistorialRow): string {
  if (!pago.contexto_pago) return "—";
  const base = CONTEXTO_PAGO_LABELS[pago.contexto_pago];
  return pago.contextoDetalle ? `${base} · ${pago.contextoDetalle}` : base;
}

export function ClienteCreditoTab({ pipeline }: { pipeline: ClientPipeline }) {
  const userId = pipeline.user.id;
  const showRenting =
    pipeline.compra?.estado === "lista_retiro" ||
    pipeline.compra?.estado === "entregada";
  const historial = pipeline.pagosHistorial;
  // RentingPanel ya lista el historial cuando aplica; fallback si no hay renting.
  const showHistorialFallback = !showRenting && historial.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <TrackingPanel
        tracking={pipeline.tracking}
        userId={userId}
        moroso={pipeline.moroso}
        recoger={pipeline.recoger}
        atraso={pipeline.atraso}
      />

      {showRenting ? <RentingPanel pipeline={pipeline} userId={userId} /> : null}

      {showHistorialFallback ? (
        <section className="rounded-xl border border-border bg-card">
          <h2 className="border-b border-border px-4 py-3 text-sm font-medium">
            Historial de pagos
          </h2>
          <ul className="divide-y divide-border">
            {historial.map((pago) => (
              <li
                key={pago.id}
                className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-medium">{formatCop(pago.monto)}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDate(pago.fecha)} · {contextoPagoLabel(pago)}
                    {pago.referencia ? ` · Ref ${pago.referencia}` : ""}
                  </p>
                </div>
                {pago.variacionLabel !== "—" ? (
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {pago.variacionLabel}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {!showRenting && historial.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No hay información de crédito o pagos para mostrar todavía.
        </p>
      ) : null}
    </div>
  );
}
