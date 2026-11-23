"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import {
  buscarMotosParaRecoger,
  registrarRecogida,
  type RecogidaSearchHit,
} from "@/lib/actions/recogida-actions";
import { RECOGIDA_FUENTE_LABELS } from "@/lib/recogidas/fuente";
import type { GarajeParqueaderoRow } from "@/lib/pipeline/types";
import { formatCop } from "@/lib/utils/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  PlacaDesign,
  placaDesignLimpia,
} from "@/components/ui/placa-design";
import { TouchSelect } from "@/components/ui/touch-select";

function hitKey(hit: RecogidaSearchHit) {
  return `${hit.fuente}:${hit.refId}`;
}

/** Tecleo de placa incompleta: no mostrar toasts de error aún. */
function esPlacaIncompleta(q: string): boolean {
  const p = placaDesignLimpia(q);
  return p.length >= 1 && p.length < 6;
}

export function RegistrarRecogidaDialog({
  open,
  onOpenChange,
  parqueaderos,
  initialHit = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  parqueaderos: GarajeParqueaderoRow[];
  /** Resultado ya elegido desde la búsqueda de Motos. */
  initialHit?: RecogidaSearchHit | null;
}) {
  const router = useRouter();
  const formId = useId();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<RecogidaSearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<RecogidaSearchHit | null>(null);
  const [parqueaderoId, setParqueaderoId] = useState("");
  const [direccion, setDireccion] = useState("");
  /** Sync: el efecto de búsqueda no debe pisar el hit precargado en el mismo tick. */
  const skipSearchRef = useRef(false);

  const activos = parqueaderos.filter((p) => p.activo);
  const selectedParq = activos.find((p) => String(p.id) === parqueaderoId);
  const esParticular = selectedParq?.slug === "parqueadero-particular";
  const puedeMarcar =
    !!selected &&
    !!parqueaderoId &&
    (!esParticular || direccion.trim().length >= 5);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setHits([]);
      setSelected(null);
      setParqueaderoId("");
      setDireccion("");
      skipSearchRef.current = false;
      return;
    }
    if (initialHit) {
      setSelected(initialHit);
      setQuery(initialHit.placa ?? "");
      setHits([initialHit]);
      skipSearchRef.current = true;
    }
  }, [open, initialHit]);

  useEffect(() => {
    if (!open) return;
    if (skipSearchRef.current) {
      skipSearchRef.current = false;
      return;
    }
    const q = placaDesignLimpia(query);
    if (q.length < 2) {
      setHits([]);
      setSearching(false);
      return;
    }
    const placaCorta = esPlacaIncompleta(query);
    let cancelled = false;
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const result = await buscarMotosParaRecoger(q);
        if (!cancelled) {
          setHits(result.hits);
          if (initialHit && result.hits.some((h) => hitKey(h) === hitKey(initialHit))) {
            setSelected(initialHit);
          }
          if (!placaCorta) {
            for (const w of result.warnings) toast.message(w);
          }
        }
      } catch (e) {
        if (!cancelled && !placaCorta) {
          toast.error(e instanceof Error ? e.message : "No se pudo buscar.");
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 280);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query, open, initialHit]);

  function handleSubmit() {
    if (!selected) {
      toast.error("Elige una moto.");
      return;
    }
    if (!parqueaderoId) {
      toast.error("Elige la ubicación de almacenamiento.");
      return;
    }
    startTransition(async () => {
      try {
        const base = {
          parqueaderoId: Number(parqueaderoId),
          direccionParticular: esParticular ? direccion : undefined,
        };
        const result = await registrarRecogida({
          ...base,
          fuente: selected.fuente,
          compraId: selected.refId,
        });
        toast.success("Moto marcada como recogida.");
        onOpenChange(false);
        router.push(`/recogidas?moto=${result.garajeMotoId}`);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo registrar.");
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto bg-background sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Registrar recogida</DialogTitle>
          <DialogDescription>
            Busca en el inventario de Ibagué. Elige dónde se
            almacena y marca la recogida en un solo paso.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${formId}-buscar`}>Placa</Label>
            <PlacaDesign
              id={`${formId}-buscar`}
              value={query}
              onValueChange={setQuery}
            />
          </div>

          {searching ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Buscando…
            </p>
          ) : null}

          {hits.length > 0 ? (
            <ul
              className="flex max-h-48 flex-col gap-2 overflow-y-auto"
              role="listbox"
              aria-label="Resultados"
            >
              {hits.map((hit) => {
                const active = selected
                  ? hitKey(selected) === hitKey(hit)
                  : false;
                return (
                  <li key={hitKey(hit)}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={
                        active
                          ? "flex min-h-11 w-full flex-col rounded-lg border border-primary bg-primary/5 px-3 py-2 text-left text-sm"
                          : "flex min-h-11 w-full flex-col rounded-lg border border-border px-3 py-2 text-left text-sm hover:bg-muted/50"
                      }
                      onClick={() => setSelected(hit)}
                    >
                      <span className="flex flex-wrap items-center gap-2 font-medium">
                        {hit.placa ?? "Sin placa"} · {hit.modelo} {hit.color}
                        <Badge variant="outline" className="font-normal">
                          {RECOGIDA_FUENTE_LABELS[hit.fuente]}
                        </Badge>
                        <Badge
                          variant="outline"
                          className={
                            hit.estadoLabel.toLowerCase() === "activo"
                              ? "border-emerald-300 font-normal text-emerald-800"
                              : "font-normal text-muted-foreground"
                          }
                        >
                          {hit.estadoLabel}
                        </Badge>
                      </span>
                      <span className="text-muted-foreground">
                        {hit.userName}
                        {hit.clienteCedula ? ` · ${hit.clienteCedula}` : ""}
                        {hit.fechaOrden ? ` · ${hit.fechaOrden}` : ""}
                        {hit.diasAtraso > 0
                          ? ` · ${hit.diasAtraso} días · ${formatCop(hit.montoAdeudado)}`
                          : ""}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${formId}-ubicacion`}>Ubicación</Label>
            <TouchSelect
              id={`${formId}-ubicacion`}
              aria-label="Ubicación de almacenamiento"
              value={parqueaderoId}
              onChange={setParqueaderoId}
              placeholder="Elige ubicación"
              options={activos.map((p) => ({
                value: String(p.id),
                label: p.nombre,
              }))}
            />
          </div>

          {esParticular ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${formId}-direccion`}>
                Dirección del parqueadero
              </Label>
              <Input
                id={`${formId}-direccion`}
                value={direccion}
                onChange={(e) => setDireccion(e.target.value)}
                placeholder="Calle, barrio, ciudad…"
                className="min-h-11"
              />
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => onOpenChange(false)}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            className="min-h-11 bg-primary text-primary-foreground hover:bg-primary/80"
            disabled={pending || !puedeMarcar}
            onClick={handleSubmit}
          >
            {pending ? "Guardando…" : "Marcar recogida"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
