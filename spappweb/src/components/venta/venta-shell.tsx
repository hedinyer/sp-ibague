"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Lock, Unlock } from "lucide-react";
import { toast } from "sonner";
import {
  getCajaSesionHoy,
  type CajaSesionState,
} from "@/lib/actions/caja-actions";
import type { VentaCotizacionCargada } from "@/lib/cotizacion/carrito-venta";
import { VentaManager } from "@/components/venta/venta-manager";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const CajaCerrarDialog = dynamic(() =>
  import("@/components/caja/caja-cerrar-dialog").then((m) => ({
    default: m.CajaCerrarDialog,
  })),
);
const CajaArqueoDialog = dynamic(() =>
  import("@/components/caja/caja-cerrar-dialog").then((m) => ({
    default: m.CajaArqueoDialog,
  })),
);

export function VentaShell({
  cajaAbiertaInicial,
  cotizacion,
  avisoCotizacion,
}: {
  cajaAbiertaInicial: boolean;
  /** Cotización cargada desde el historial (/venta?cotizacion=<id>). */
  cotizacion?: VentaCotizacionCargada | null;
  /** Por qué no se pudo cargar la cotización pedida. */
  avisoCotizacion?: string | null;
}) {
  const router = useRouter();
  const [cajaAbierta, setCajaAbierta] = useState(cajaAbiertaInicial);
  const [cajaFromServer, setCajaFromServer] = useState(cajaAbiertaInicial);
  const [sesion, setSesion] = useState<CajaSesionState | null>(null);
  const [cerrarOpen, setCerrarOpen] = useState(false);
  const [arqueoOpen, setArqueoOpen] = useState(false);
  const [pendingCerrar, setPendingCerrar] = useState(false);

  if (cajaAbiertaInicial !== cajaFromServer) {
    setCajaFromServer(cajaAbiertaInicial);
    setCajaAbierta(cajaAbiertaInicial);
  }

  async function openCerrarCaja() {
    if (pendingCerrar) return;
    setPendingCerrar(true);
    try {
      const state = await getCajaSesionHoy();
      setSesion(state);
      const abierta = Boolean(state?.abierta);
      setCajaAbierta(abierta);
      if (!abierta || !state) {
        toast.message("La caja ya no está abierta.");
        return;
      }
      setCerrarOpen(true);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "No se pudo cargar el cuadre.",
      );
    } finally {
      setPendingCerrar(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Vender"
        description="Busca el producto, suma mano de obra si aplica y cobra."
        action={
          <div className="flex flex-wrap items-center gap-2">
            {cajaAbierta ? (
              <Badge
                variant="outline"
                className="min-h-9 border-green-300 px-3 text-green-700"
              >
                <Unlock className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Caja abierta
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="min-h-9 border-amber-300 px-3 text-amber-800"
              >
                <Lock className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Caja cerrada
              </Badge>
            )}
            {cajaAbierta ? (
              <Button
                type="button"
                variant="outline"
                className="min-h-11 gap-2"
                disabled={pendingCerrar}
                onClick={openCerrarCaja}
              >
                <Lock className="h-4 w-4" aria-hidden="true" />
                {pendingCerrar ? "Cargando…" : "Cerrar caja"}
              </Button>
            ) : null}
          </div>
        }
      />

      {!cajaAbierta ? (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-xl border border-amber-300/80 bg-amber-50 px-4 py-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0">
            <p className="text-base font-semibold text-amber-950">
              Caja aún no abierta
            </p>
            <p className="text-sm text-amber-900/90 text-pretty">
              Abre la caja con el efectivo inicial para poder cobrar ventas.
            </p>
          </div>
          <Button
            asChild
            className="min-h-11 shrink-0 bg-amber-600 text-white hover:bg-amber-700"
          >
            <Link href="/caja">Abrir caja</Link>
          </Button>
        </div>
      ) : null}

      {avisoCotizacion ? (
        <div
          role="status"
          className="flex flex-col gap-1 rounded-xl border border-amber-300/80 bg-amber-50 px-4 py-3 text-amber-950"
        >
          <p className="text-base font-semibold">Cotización no cargada</p>
          <p className="text-sm text-pretty">{avisoCotizacion}</p>
        </div>
      ) : null}

      <VentaManager
        cajaAbierta={cajaAbierta}
        cotizacionInicial={cotizacion ?? null}
      />

      <CajaCerrarDialog
        open={cerrarOpen}
        onOpenChange={setCerrarOpen}
        sesion={sesion}
        onClosed={(state) => {
          setSesion(state);
          setCajaAbierta(Boolean(state.abierta));
          setArqueoOpen(true);
          router.refresh();
        }}
      />
      <CajaArqueoDialog
        open={arqueoOpen}
        onOpenChange={setArqueoOpen}
        sesion={sesion}
      />
    </div>
  );
}
