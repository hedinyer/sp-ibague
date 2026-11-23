"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Check,
  FileDown,
  History,
  Loader2,
  Pencil,
  Search,
  ShoppingCart,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  listCotizaciones,
  type CotizacionRow,
} from "@/lib/actions/cotizacion-actions";
import {
  cotizacionVencida,
  fechaCorta,
  hoyBogotaISO,
  numeroCotizacion,
} from "@/lib/cotizacion/format";
import {
  downloadCotizacionPdf,
  type VentaCartLine,
} from "@/lib/printing/print-venta-cotizacion-client";
import { formatCop } from "@/lib/utils/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type EstadoVista = "vigente" | "vencida" | "vendida";

function estadoDe(cot: CotizacionRow, hoy: string): EstadoVista {
  if (cot.estado === "vendida") return "vendida";
  return cotizacionVencida(cot.vigenciaHasta, hoy) ? "vencida" : "vigente";
}

function lineasDe(cot: CotizacionRow): VentaCartLine[] {
  return cot.items.map((item) => ({
    sku: item.sku ?? "",
    nombre: item.nombre,
    precioUnitario: item.precioUnitario,
    cantidad: item.cantidad,
    tipo: item.tipo,
  }));
}

const ESTADO_LABEL: Record<EstadoVista, string> = {
  vigente: "Vigente",
  vencida: "Vencida",
  vendida: "Vendida",
};

export function CotizacionesHistorial({
  initial,
  onEditar,
}: {
  initial: CotizacionRow[];
  onEditar?: (cot: CotizacionRow) => void;
}) {
  const [rows, setRows] = useState<CotizacionRow[]>(initial);
  const [q, setQ] = useState("");
  const [buscado, setBuscado] = useState("");
  const [pending, startTransition] = useTransition();
  const [reimprimiendo, setReimprimiendo] = useState<string | null>(null);
  const hoy = useMemo(() => hoyBogotaISO(), []);

  const buscar = useCallback((texto: string) => {
    startTransition(async () => {
      try {
        const data = await listCotizaciones(texto);
        setRows(data);
        setBuscado(texto.trim());
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "No se pudo buscar.",
        );
      }
    });
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      if (q.trim() === buscado) return;
      buscar(q);
    }, 300);
    return () => window.clearTimeout(t);
  }, [q, buscado, buscar]);

  async function reimprimir(cot: CotizacionRow) {
    setReimprimiendo(cot.id);
    try {
      await downloadCotizacionPdf({
        lines: lineasDe(cot),
        cliente: {
          nombre: cot.clienteNombre,
          celular: cot.clienteCelular ?? undefined,
          cedula: cot.clienteCedula ?? undefined,
          placa: cot.clientePlaca ?? undefined,
          modelo: cot.clienteModelo ?? undefined,
        },
        mensajeCierre: cot.mensajeCierre ?? undefined,
        vigenciaDias: cot.vigenciaDias,
        folio: numeroCotizacion(cot.consecutivo),
        vigenciaHastaISO: cot.vigenciaHasta,
      });
      toast.success(`PDF de ${numeroCotizacion(cot.consecutivo)} descargado`);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "No se pudo generar el PDF.",
      );
    } finally {
      setReimprimiendo(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por serie (COT-000042), placa, nombre, cédula o celular…"
            className="min-h-11 pl-9 pr-9"
            aria-label="Buscar cotizaciones"
            autoComplete="off"
          />
          {q ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="absolute right-1.5 top-1/2 -translate-y-1/2"
              aria-label="Limpiar búsqueda"
              onClick={() => setQ("")}
            >
              <X aria-hidden="true" />
            </Button>
          ) : null}
        </div>
        <p
          className="flex items-center gap-2 text-sm text-muted-foreground"
          role="status"
        >
          {pending ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : null}
          {rows.length} {rows.length === 1 ? "cotización" : "cotizaciones"}
        </p>
      </div>

      {rows.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-muted/20 px-4 py-12 text-center">
          <History className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
          <p className="text-sm text-muted-foreground text-pretty">
            {buscado
              ? `No hay cotizaciones que coincidan con «${buscado}».`
              : "Aún no hay cotizaciones guardadas. Arma una y guarda para verla aquí."}
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((cot) => {
            const estado = estadoDe(cot, hoy);
            const folio = numeroCotizacion(cot.consecutivo);
            const puedeVender = estado !== "vendida";
            return (
              <li
                key={cot.id}
                className="flex flex-col gap-3 rounded-xl border border-border bg-background px-3 py-3 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold tabular-nums">{folio}</span>
                      <Badge
                        variant="outline"
                        className={
                          estado === "vigente"
                            ? "border-green-300 text-green-700"
                            : estado === "vencida"
                              ? "border-amber-300 text-amber-800"
                              : "border-border text-muted-foreground"
                        }
                      >
                        {estado === "vigente" ? (
                          <Check className="mr-1 h-3 w-3" aria-hidden="true" />
                        ) : (
                          <AlertCircle
                            className="mr-1 h-3 w-3"
                            aria-hidden="true"
                          />
                        )}
                        {ESTADO_LABEL[estado]}
                      </Badge>
                    </div>
                    <p className="mt-1 truncate text-base font-medium">
                      {cot.clienteNombre}
                      {cot.clientePlaca ? (
                        <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs font-semibold uppercase">
                          {cot.clientePlaca}
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {fechaCorta(cot.createdAt)} ·{" "}
                      {cot.items.length}{" "}
                      {cot.items.length === 1 ? "ítem" : "ítems"} · vence{" "}
                      {cot.vigenciaHasta}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {cot.items
                        .map((i) => `${i.cantidad}× ${i.nombre}`)
                        .join(" · ")}
                    </p>
                  </div>
                  <p className="shrink-0 text-lg font-bold tabular-nums">
                    {formatCop(cot.total)}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {puedeVender ? (
                    <Button asChild className="min-h-11 gap-2">
                      <Link href={`/venta?cotizacion=${cot.id}`}>
                        <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                        Vender
                      </Link>
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 gap-2"
                    disabled={reimprimiendo === cot.id}
                    onClick={() => void reimprimir(cot)}
                  >
                    <FileDown className="h-4 w-4" aria-hidden="true" />
                    {reimprimiendo === cot.id ? "Generando…" : "PDF"}
                  </Button>
                  {estado === "vigente" ? (
                    <Button
                      type="button"
                      variant="ghost"
                      className="min-h-11 gap-2"
                      onClick={() => onEditar?.(cot)}
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                      Editar
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
