"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { PackageIcon, WrenchIcon } from "lucide-react";
import {
  buscarProductosAlistamiento,
  guardarAlistamiento,
  listarMecanicosAlistamiento,
} from "@/lib/actions/recogida-actions";
import { imprimirAlistamiento } from "@/lib/printing/alistamiento-print";
import { formatCop } from "@/lib/utils/format";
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
import { TouchSelect } from "@/components/ui/touch-select";

type Hit = {
  id: number;
  nombre: string;
  sku: string;
  precio: number;
  costo: number;
  stock: number;
  imagenUrl: string | null;
};

type Linea = {
  key: string;
  tipo: "producto" | "mano_obra";
  productoId: number | null;
  nombre: string;
  cantidad: number;
  precio: number;
  costo: number;
  imagenUrl: string | null;
};

export function AlistamientoDialog({
  garajeMotoId,
  placa,
  modelo,
  color,
  onSaved,
}: {
  garajeMotoId: string;
  placa: string | null;
  modelo: string | null;
  color: string | null;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [moNombre, setMoNombre] = useState("");
  const [moValor, setMoValor] = useState("");
  const [mecanicoId, setMecanicoId] = useState("");
  const [mecanicos, setMecanicos] = useState<Array<{ id: number; nombre: string }>>(
    [],
  );
  const [mecanicosListos, setMecanicosListos] = useState(false);
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!open) return;
    void listarMecanicosAlistamiento()
      .then(setMecanicos)
      .catch(() => setMecanicos([]))
      .finally(() => setMecanicosListos(true));
  }, [open]);

  const totalCosto = lineas.reduce(
    (sum, l) => sum + (l.tipo === "producto" ? l.cantidad * l.costo : 0),
    0,
  );
  const totalVenta = lineas.reduce(
    (sum, l) => sum + (l.tipo === "producto" ? l.cantidad * l.precio : 0),
    0,
  );
  const totalManoObra = lineas.reduce(
    (sum, l) => sum + (l.tipo === "mano_obra" ? l.precio : 0),
    0,
  );

  function onQuery(value: string) {
    setQ(value);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const texto = value.trim();
      if (texto.length < 2) {
        setHits([]);
        return;
      }
      void buscarProductosAlistamiento(texto)
        .then(setHits)
        .catch(() => setHits([]));
    }, 250);
  }

  function addProducto(hit: Hit) {
    setLineas((prev) => {
      const ya = prev.find((l) => l.productoId === hit.id);
      if (ya) {
        return prev.map((l) =>
          l.productoId === hit.id ? { ...l, cantidad: l.cantidad + 1 } : l,
        );
      }
      return [
        ...prev,
        {
          key: `p-${hit.id}`,
          tipo: "producto",
          productoId: hit.id,
          nombre: hit.nombre,
          cantidad: 1,
          precio: hit.precio,
          costo: hit.costo,
          imagenUrl: hit.imagenUrl,
        },
      ];
    });
    setQ("");
    setHits([]);
  }

  function addManoObra() {
    const nombre = moNombre.trim();
    const precio = Number(moValor.replace(/\D/g, ""));
    if (nombre.length < 2) {
      toast.error("Escribe la mano de obra.");
      return;
    }
    if (!Number.isFinite(precio) || precio < 0) {
      toast.error("Indica el valor de la mano de obra.");
      return;
    }
    setLineas((prev) => [
      ...prev,
      {
        key: `m-${Date.now()}`,
        tipo: "mano_obra",
        productoId: null,
        nombre,
        cantidad: 1,
        precio,
        costo: 0,
        imagenUrl: null,
      },
    ]);
    setMoNombre("");
    setMoValor("");
  }

  function guardar() {
    const mecanico = Number(mecanicoId);
    if (!Number.isInteger(mecanico) || mecanico <= 0) {
      toast.error("Elige el mecánico que va a alistar la moto.");
      return;
    }
    startTransition(async () => {
      try {
        const res = await guardarAlistamiento({
          garajeMotoId,
          mecanicoId: mecanico,
          lineas: lineas.map((l) =>
            l.tipo === "producto"
              ? {
                  tipo: "producto" as const,
                  productoId: l.productoId!,
                  cantidad: l.cantidad,
                }
              : {
                  tipo: "mano_obra" as const,
                  nombre: l.nombre,
                  precio: l.precio,
                },
          ),
        });
        const desconto = lineas.some((l) => l.tipo === "producto");
        const hoja = {
          placa,
          modelo,
          color,
          mecanico: res.mecanico,
          creadoPor: res.creadoPor,
          creadoAt: new Date().toISOString(),
          totalCosto: res.totalCosto,
          totalVenta: res.total,
          totalManoObra: res.totalManoObra,
          items: lineas.map((l) => ({
            tipo: l.tipo,
            nombre: l.nombre,
            cantidad: l.cantidad,
          })),
        };
        toast.success(
          desconto
            ? `Alistamiento guardado. Stock descontado. Quedó con ${res.mecanico}.`
            : `Alistamiento guardado. Quedó con ${res.mecanico}.`,
        );
        setOpen(false);
        setLineas([]);
        setMecanicoId("");
        onSaved();
        try {
          await imprimirAlistamiento(hoja);
        } catch {
          toast.error("Alistamiento guardado. No se pudo imprimir.");
        }
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo guardar.");
      }
    });
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="min-h-11 w-full"
        onClick={() => setOpen(true)}
      >
        <WrenchIcon data-icon="inline-start" />
        Alistamiento de moto
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[92dvh] min-h-[70dvh] flex-col sm:max-w-3xl sm:min-h-[36rem]">
          <DialogHeader>
            <DialogTitle>Alistamiento de moto</DialogTitle>
            <DialogDescription>
              Los productos se descuentan del inventario al guardar. El
              mecánico queda con la moto para alistarla.
            </DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="alistamiento-mecanico">Mecánico</Label>
              <TouchSelect
                id="alistamiento-mecanico"
                aria-label="Mecánico"
                value={mecanicoId}
                onChange={setMecanicoId}
                placeholder="Elige mecánico"
                options={mecanicos.map((m) => ({
                  value: String(m.id),
                  label: m.nombre,
                }))}
              />
              {mecanicosListos && mecanicos.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No hay mecánicos activos.
                </p>
              ) : null}
            </div>
            <Input
              value={q}
              onChange={(e) => onQuery(e.target.value)}
              placeholder="Buscar producto"
              aria-label="Buscar producto"
              className="min-h-11"
            />
            {hits.length > 0 ? (
              <ul
                className="flex max-h-[min(28rem,50dvh)] flex-col overflow-y-auto rounded-xl border border-border"
                role="listbox"
                aria-label="Resultados de búsqueda"
              >
                {hits.map((hit) => (
                  <li key={hit.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={false}
                      className="flex w-full items-center gap-4 border-b border-border px-3 py-3 text-left last:border-b-0 hover:bg-muted"
                      onClick={() => addProducto(hit)}
                    >
                      <ProductoFoto src={hit.imagenUrl} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-base font-medium">
                          {hit.nombre}
                        </span>
                        <span className="mt-1 block text-sm text-muted-foreground">
                          {hit.sku} · stock {hit.stock}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-sm">
                        <span className="block text-muted-foreground">
                          Costo {formatCop(hit.costo)}
                        </span>
                        <span className="mt-1 block text-base">
                          Venta {formatCop(hit.precio)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="flex gap-2">
              <Input
                value={moNombre}
                onChange={(e) => setMoNombre(e.target.value)}
                placeholder="Mano de obra"
                aria-label="Mano de obra"
                className="min-h-11"
              />
              <Input
                value={moValor}
                onChange={(e) => setMoValor(e.target.value)}
                inputMode="numeric"
                placeholder="Valor"
                aria-label="Valor de la mano de obra"
                className="min-h-11 w-32"
              />
              <Button type="button" variant="outline" onClick={addManoObra}>
                Agregar
              </Button>
            </div>
            {lineas.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {lineas.map((linea) => (
                  <li
                    key={linea.key}
                    className="flex items-center gap-3 rounded-xl border border-border px-3 py-2 text-sm"
                  >
                    {linea.tipo === "producto" ? (
                      <ProductoFoto src={linea.imagenUrl} compact />
                    ) : null}
                    <span className="min-w-0 flex-1">
                      {linea.nombre}
                      {linea.tipo === "mano_obra" ? (
                        <span className="ml-2 text-xs text-muted-foreground">
                          Mano de obra
                        </span>
                      ) : null}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {linea.tipo === "producto" ? (
                        <span className="flex items-center gap-1">
                          <button
                            type="button"
                            className="size-8 rounded-md border border-border"
                            aria-label="Quitar uno"
                            onClick={() =>
                              setLineas((prev) =>
                                prev.flatMap((l) => {
                                  if (l.key !== linea.key) return [l];
                                  if (l.cantidad <= 1) return [];
                                  return [{ ...l, cantidad: l.cantidad - 1 }];
                                }),
                              )
                            }
                          >
                            −
                          </button>
                          <span className="w-5 text-center">{linea.cantidad}</span>
                          <button
                            type="button"
                            className="size-8 rounded-md border border-border"
                            aria-label="Agregar uno"
                            onClick={() =>
                              setLineas((prev) =>
                                prev.map((l) =>
                                  l.key === linea.key
                                    ? { ...l, cantidad: l.cantidad + 1 }
                                    : l,
                                ),
                              )
                            }
                          >
                            +
                          </button>
                        </span>
                      ) : null}
                      <span className="text-right">
                        {linea.tipo === "producto" ? (
                          <>
                            <span className="block text-xs text-muted-foreground">
                              Costo {formatCop(linea.cantidad * linea.costo)}
                            </span>
                            <span className="block">
                              Venta {formatCop(linea.cantidad * linea.precio)}
                            </span>
                          </>
                        ) : (
                          <span className="block">
                            {formatCop(linea.precio)}
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        className="text-xs text-muted-foreground underline"
                        onClick={() =>
                          setLineas((prev) =>
                            prev.filter((l) => l.key !== linea.key),
                          )
                        }
                      >
                        Quitar
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                Agrega un producto o mano de obra.
              </p>
            )}
            <div className="rounded-xl border border-border px-3 py-3">
              <div className="grid grid-cols-2 gap-3">
                <p>
                  <span className="block text-xs text-muted-foreground">
                    Costo de productos
                  </span>
                  <span className="text-base font-medium">
                    {formatCop(totalCosto)}
                  </span>
                </p>
                <p>
                  <span className="block text-xs text-muted-foreground">
                    Valor de venta
                  </span>
                  <span className="text-base font-medium">
                    {formatCop(totalVenta)}
                  </span>
                </p>
              </div>
              <p className="mt-3 border-t border-border pt-3">
                <span className="block text-xs text-muted-foreground">
                  Mano de obra
                </span>
                <span className="text-base font-medium">
                  {formatCop(totalManoObra)}
                </span>
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              disabled={pending || lineas.length === 0 || !mecanicoId}
              onClick={guardar}
            >
              Guardar alistamiento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function ProductoFoto({
  src,
  compact = false,
}: {
  src: string | null;
  compact?: boolean;
}) {
  return (
    <span
      className={
        compact
          ? "relative size-12 shrink-0 overflow-hidden rounded-lg bg-muted outline outline-1 outline-black/10 dark:outline-white/10"
          : "relative size-28 shrink-0 overflow-hidden rounded-lg bg-muted outline outline-1 outline-black/10 sm:size-32 dark:outline-white/10"
      }
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="h-full w-full object-cover" />
      ) : (
        <span className="flex h-full w-full items-center justify-center text-muted-foreground">
          <PackageIcon className={compact ? "size-5" : "size-10"} />
        </span>
      )}
    </span>
  );
}
