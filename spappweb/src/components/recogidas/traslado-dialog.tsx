"use client";

import { useEffect, useId, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { crearRecogidaTraslado } from "@/lib/actions/recogida-actions";
import { normalizarPlaca } from "@/lib/gps/placaGps";
import type {
  GarajeMotoRow,
  GarajeParqueaderoRow,
} from "@/lib/pipeline/types";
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
import { Textarea } from "@/components/ui/textarea";
import { TouchSelect } from "@/components/ui/touch-select";

export function TrasladoDialog({
  open,
  onOpenChange,
  parqueaderos,
  motos,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  parqueaderos: GarajeParqueaderoRow[];
  motos: GarajeMotoRow[];
}) {
  const router = useRouter();
  const formId = useId();
  const [pending, startTransition] = useTransition();
  const [origenId, setOrigenId] = useState("");
  const [destinoId, setDestinoId] = useState("");
  const [direccion, setDireccion] = useState("");
  const [notas, setNotas] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [placaQ, setPlacaQ] = useState("");

  const activos = parqueaderos.filter((p) => p.activo);
  const destino = activos.find((p) => String(p.id) === destinoId);
  const esParticular = destino?.slug === "parqueadero-particular";

  const trasladables = useMemo(
    () => motos.filter((m) => m.estado === "retenida"),
    [motos],
  );

  const candidatas = useMemo(
    () =>
      trasladables.filter(
        (m) =>
          m.parqueadero_id != null && String(m.parqueadero_id) === origenId,
      ),
    [trasladables, origenId],
  );

  const placaNorm = normalizarPlaca(placaQ);
  const coincidencias = useMemo(() => {
    if (placaNorm.length < 2) return [];
    return trasladables
      .filter(
        (m) =>
          !selected.includes(m.id) &&
          normalizarPlaca(m.placa ?? "").includes(placaNorm),
      )
      .slice(0, 8);
  }, [trasladables, placaNorm, selected]);

  const agregadas = useMemo(
    () =>
      selected
        .map((id) => motos.find((m) => m.id === id))
        .filter((m): m is GarajeMotoRow => m != null),
    [motos, selected],
  );

  useEffect(() => {
    if (!open) {
      setOrigenId("");
      setDestinoId("");
      setDireccion("");
      setNotas("");
      setSelected([]);
      setPlacaQ("");
    }
  }, [open]);

  function toggle(id: string) {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function agregarPlaca(moto: GarajeMotoRow) {
    const origenMoto =
      moto.parqueadero_id == null ? "" : String(moto.parqueadero_id);
    if (origenMoto && selected.length > 0 && origenId && origenId !== origenMoto) {
      toast.error(
        "Esa placa está en otro lugar. El traslado sale de un solo origen.",
      );
      return;
    }
    if (origenMoto && (!origenId || selected.length === 0)) {
      setOrigenId(origenMoto);
    }
    setSelected((prev) => (prev.includes(moto.id) ? prev : [...prev, moto.id]));
    setPlacaQ("");
  }

  function handleSubmit() {
    if (!origenId || !destinoId) {
      toast.error("Elige origen y destino.");
      return;
    }
    if (!selected.length) {
      toast.error("Elige al menos una moto.");
      return;
    }
    startTransition(async () => {
      try {
        await crearRecogidaTraslado({
          origenParqueaderoId: Number(origenId),
          destinoParqueaderoId: Number(destinoId),
          destinoDireccion: esParticular ? direccion : undefined,
          garajeMotoIds: selected,
          notas: notas || undefined,
        });
        toast.success("Traslado enviado. Confirma la llegada al recibir.");
        onOpenChange(false);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo crear.");
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto bg-background sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Trasladar motos</DialogTitle>
          <DialogDescription>
            Envía una o varias motos. Quien recibe confirma llegada de un golpe o
            unidad por unidad.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${formId}-origen`}>Desde</Label>
            <TouchSelect
              id={`${formId}-origen`}
              aria-label="Origen del traslado"
              value={origenId}
              onChange={(value) => {
                setOrigenId(value);
                setSelected((prev) =>
                  prev.filter((id) => {
                    const moto = motos.find((m) => m.id === id);
                    if (!moto) return false;
                    return (
                      moto.parqueadero_id == null ||
                      String(moto.parqueadero_id) === value
                    );
                  }),
                );
              }}
              placeholder="Origen"
              options={activos.map((p) => ({
                value: String(p.id),
                label: p.nombre,
              }))}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${formId}-destino`}>Hacia</Label>
            <TouchSelect
              id={`${formId}-destino`}
              aria-label="Destino del traslado"
              value={destinoId}
              onChange={setDestinoId}
              placeholder="Destino"
              options={activos
                .filter((p) => String(p.id) !== origenId)
                .map((p) => ({
                  value: String(p.id),
                  label: p.nombre,
                }))}
            />
          </div>
          {esParticular ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${formId}-dir`}>Dirección destino</Label>
              <Input
                id={`${formId}-dir`}
                value={direccion}
                onChange={(e) => setDireccion(e.target.value)}
                className="min-h-11"
              />
            </div>
          ) : null}

          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium">Motos a enviar</legend>
            <Input
              value={placaQ}
              onChange={(e) => setPlacaQ(e.target.value)}
              placeholder="Buscar placa"
              aria-label="Buscar placa"
              className="min-h-11"
              autoCapitalize="characters"
            />
            {placaNorm.length >= 2 ? (
              coincidencias.length > 0 ? (
                <ul className="flex flex-col overflow-hidden rounded-lg border border-border">
                  {coincidencias.map((m) => (
                    <li key={m.id}>
                      <button
                        type="button"
                        className="flex w-full items-center justify-between gap-3 border-b border-border px-3 py-2 text-left last:border-b-0 hover:bg-muted"
                        onClick={() => agregarPlaca(m)}
                      >
                        <span className="min-w-0 text-sm">
                          <span className="block font-medium">
                            {m.placa ?? "Sin placa"}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {m.modelo} {m.color} ·{" "}
                            {m.parqueadero_nombre ?? "Sin ubicación"}
                          </span>
                        </span>
                        <span className="shrink-0 text-xs">Agregar</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No hay una moto retenida con esa placa.
                </p>
              )
            ) : null}
            {agregadas.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {agregadas.map((m) => (
                  <li
                    key={m.id}
                    className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-border px-3"
                  >
                    <span className="min-w-0 text-sm">
                      {m.placa ?? "Sin placa"} · {m.modelo} {m.color}
                    </span>
                    <button
                      type="button"
                      className="shrink-0 text-xs text-muted-foreground underline"
                      onClick={() => toggle(m.id)}
                    >
                      Quitar
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {!origenId ? (
              <p className="text-sm text-muted-foreground">
                Busca una placa o elige el origen para ver las de ese lugar.
              </p>
            ) : candidatas.every((m) => selected.includes(m.id)) ? (
              agregadas.length > 0 || placaNorm.length >= 2 ? null : (
                <p className="text-sm text-muted-foreground">
                  No hay motos retenidas en ese origen.
                </p>
              )
            ) : (
              candidatas
                .filter((m) => !selected.includes(m.id))
                .map((m) => (
                <label
                  key={m.id}
                  className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-border px-3"
                >
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={selected.includes(m.id)}
                    onChange={() => toggle(m.id)}
                  />
                  <span className="text-sm">
                    {m.placa ?? "Sin placa"} · {m.modelo} {m.color}
                  </span>
                </label>
              ))
            )}
          </fieldset>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${formId}-notas`}>Notas</Label>
            <Textarea
              id={`${formId}-notas`}
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              rows={2}
            />
          </div>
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
            disabled={pending}
            onClick={handleSubmit}
          >
            {pending ? "Enviando…" : "Enviar traslado"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
