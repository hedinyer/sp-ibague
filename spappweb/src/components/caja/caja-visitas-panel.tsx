"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  registrarCobroVisitaDesdeCaja,
  type CajaSesionState,
} from "@/lib/actions/caja-actions";
import {
  MEDIO_PAGO_ADMIN_LABELS,
  MEDIO_PAGO_ADMIN_OPTIONS,
  type MedioPagoAdmin,
} from "@/lib/pipeline/types";
import { formatCop, formatDate } from "@/lib/utils/format";
import { RecargoDatafonoDesglose } from "@/components/payments/recargo-datafono-desglose";
import { CajaMetrica } from "@/components/caja/caja-ui";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { TouchSelect } from "@/components/ui/touch-select";

export function CajaVisitasPanel({
  sesion,
  onUpdated,
}: {
  sesion: CajaSesionState;
  onUpdated: (next: CajaSesionState) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [medioByCompra, setMedioByCompra] = useState<
    Record<string, MedioPagoAdmin>
  >({});
  const { visitasResumen: visitas } = sesion;
  const { cobradas, pendientes, totalCobradoSesion, totalPendiente } = visitas;

  function registrarCobro(
    compraId: string,
    userId: number,
    clienteNombre: string,
    medioPagoAdmin: MedioPagoAdmin,
  ) {
    startTransition(async () => {
      try {
        const next = await registrarCobroVisitaDesdeCaja({
          sesionId: sesion.id,
          compraId,
          userId,
          medioPagoAdmin,
        });
        if (!next) return;
        onUpdated(next);
        toast.success(`Visita de ${clienteNombre} registrada en caja.`);
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "No se pudo registrar el cobro.",
        );
      }
    });
  }

  return (
    <Card className="gap-5 rounded-2xl py-5 ring-1 ring-border">
      <CardContent className="flex flex-col gap-5">
        <div
          className={
            totalPendiente > 0 ? "grid gap-2 sm:grid-cols-2" : undefined
          }
        >
          <CajaMetrica
            label={`Ingresó hoy · ${cobradas.length} visita${
              cobradas.length === 1 ? "" : "s"
            }`}
            value={formatCop(totalCobradoSesion)}
            tono="success"
          />
          {totalPendiente > 0 ? (
            <CajaMetrica
              label="Falta registrar en caja"
              value={formatCop(totalPendiente)}
              tono="warning"
              hint="Visita cobrada · pulsa Registrar ingreso"
            />
          ) : null}
        </div>

        {cobradas.length > 0 ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Ingresos de visita hoy
            </p>
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
              {cobradas.map((row) => (
                <li
                  key={row.pagoId}
                  className="flex items-center justify-between gap-3 px-4 py-3 text-sm transition-colors hover:bg-muted/40"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{row.clienteNombre}</p>
                    <p className="text-xs text-muted-foreground">
                      {row.medioLabel} · {formatDate(row.confirmadoAt)}
                    </p>
                  </div>
                  <span className="shrink-0 font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                    +{formatCop(row.monto)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
            Aún no hay visitas registradas como ingreso hoy.
          </p>
        )}

        {pendientes.length > 0 ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Visita completada · falta registrar en caja
            </p>
            <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
              {pendientes.map((row) => (
                <li
                  key={row.compraId}
                  className="flex items-center justify-between gap-3 px-4 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{row.clienteNombre}</p>
                    <p className="text-xs text-muted-foreground">
                      Visita {formatCop(row.montoEsperado)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    <TouchSelect
                      aria-label={`Medio de pago para ${row.clienteNombre}`}
                      value={medioByCompra[row.compraId] ?? "efectivo"}
                      disabled={pending}
                      onChange={(v) =>
                        setMedioByCompra((prev) => ({
                          ...prev,
                          [row.compraId]: v as MedioPagoAdmin,
                        }))
                      }
                      options={MEDIO_PAGO_ADMIN_OPTIONS.map((key) => ({
                        value: key,
                        label: MEDIO_PAGO_ADMIN_LABELS[key],
                      }))}
                      className="w-[min(100%,11rem)]"
                    />
                    <RecargoDatafonoDesglose
                      medio={medioByCompra[row.compraId] ?? "efectivo"}
                      base={row.faltante}
                    />
                    <span className="font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                      {formatCop(row.faltante)}
                    </span>
                    {sesion.abierta ? (
                      <Button
                        type="button"
                        variant="default"
                        size="sm"
                        className="h-7 px-2 text-xs"
                        disabled={pending}
                        onClick={() =>
                          registrarCobro(
                            row.compraId,
                            row.userId,
                            row.clienteNombre,
                            medioByCompra[row.compraId] ?? "efectivo",
                          )
                        }
                      >
                        {pending ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          "Registrar ingreso"
                        )}
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
