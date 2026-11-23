"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  Download,
  FileText,
  MessageCircle,
  Minus,
  Package,
  Plus,
  Save,
  Search,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { searchProductosVenta } from "@/lib/actions/venta-actions";
import {
  saveCotizacion,
  type CotizacionRow,
} from "@/lib/actions/cotizacion-actions";
import { numeroCotizacion, vigenciaLabelISO } from "@/lib/cotizacion/format";
import type { InventarioProductoRow } from "@/lib/pipeline/types";
import {
  downloadCotizacionPdf,
  shareCotizacionWhatsApp,
  cartTotal,
  type VentaCartLine,
} from "@/lib/printing/print-venta-cotizacion-client";
import { formatCop } from "@/lib/utils/format";
import { getStoragePublicUrl } from "@/lib/utils/storage-urls";
import { STORAGE_BUCKETS } from "@/lib/supabase/storage-buckets";
import { cn } from "@/lib/utils";
import { useClientePorPlaca } from "@/hooks/use-cliente-por-placa";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type CotLine = VentaCartLine & { id: string; productoId?: number | null };

function newId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function lineasDeCotizacion(cot: CotizacionRow | null | undefined): CotLine[] {
  if (!cot) return [];
  return cot.items.map((item) => ({
    id: newId(),
    productoId: item.productoId,
    sku: item.sku ?? "",
    nombre: item.nombre,
    precioUnitario: item.precioUnitario,
    cantidad: item.cantidad,
    tipo: item.tipo,
  }));
}

export function CotizacionManager({
  initial,
  onGuardada,
}: {
  initial?: CotizacionRow | null;
  onGuardada?: (cot: CotizacionRow) => void;
}) {
  const [cotizacionId, setCotizacionId] = useState<string | null>(
    initial?.id ?? null,
  );
  const [folio, setFolio] = useState<string | null>(
    initial ? numeroCotizacion(initial.consecutivo) : null,
  );
  const [lines, setLines] = useState<CotLine[]>(() =>
    lineasDeCotizacion(initial),
  );
  const [tab, setTab] = useState("productos");
  const [busqueda, setBusqueda] = useState("");
  const [resultados, setResultados] = useState<InventarioProductoRow[]>([]);
  const [listaAbierta, setListaAbierta] = useState(false);
  const [searchPending, startSearch] = useTransition();
  const [exportPending, startExport] = useTransition();
  const busquedaRef = useRef<HTMLInputElement>(null);

  const [servNombre, setServNombre] = useState("");
  const [servPrecio, setServPrecio] = useState("");
  const [servCant, setServCant] = useState("1");

  const [clienteNombre, setClienteNombre] = useState(
    initial?.clienteNombre && initial.clienteNombre !== "Cliente"
      ? initial.clienteNombre
      : "",
  );
  const [clienteCelular, setClienteCelular] = useState(
    initial?.clienteCelular ?? "",
  );
  const [clienteCedula, setClienteCedula] = useState(
    initial?.clienteCedula ?? "",
  );
  const [clientePlaca, setClientePlaca] = useState(initial?.clientePlaca ?? "");
  const [clienteModelo, setClienteModelo] = useState(
    initial?.clienteModelo ?? "",
  );
  const [mensajeCierre, setMensajeCierre] = useState(
    initial?.mensajeCierre ||
      "Agenda hoy y asegura estos precios: cupos de taller y stock de repuestos se mueven rápido. Quienes confirman primero, salen rodando primero.",
  );
  const [vigenciaDias, setVigenciaDias] = useState(
    initial ? String(initial.vigenciaDias) : "5",
  );
  /** Fecha guardada de la cotización en edición (para no recalcularla). */
  const [vigenciaGuardada, setVigenciaGuardada] = useState<string | null>(
    initial?.vigenciaHasta ?? null,
  );

  const {
    pending: placaPending,
    status: placaStatus,
    buscar: buscarPlaca,
  } = useClientePorPlaca(clientePlaca, (hit) => {
    setClientePlaca(hit.placa);
    setClienteNombre(hit.nombre);
    setClienteCedula(hit.cedula ?? "");
    setClienteCelular(hit.celular ?? "");
    if (hit.modelo) setClienteModelo(hit.modelo);
  });

  const total = useMemo(() => cartTotal(lines), [lines]);

  useEffect(() => {
    const q = busqueda.trim();
    if (q.length < 2) return;
    const t = window.setTimeout(() => {
      startSearch(async () => {
        try {
          const rows = await searchProductosVenta(q);
          setResultados(rows);
          setListaAbierta(true);
        } catch {
          setResultados([]);
        }
      });
    }, 280);
    return () => window.clearTimeout(t);
  }, [busqueda]);

  const addProducto = useCallback((producto: InventarioProductoRow) => {
    const precio = Math.max(producto.precio, producto.costo);
    setLines((prev) => {
      const existing = prev.find(
        (l) => l.tipo === "producto" && l.sku === producto.sku,
      );
      if (existing) {
        return prev.map((l) =>
          l.id === existing.id ? { ...l, cantidad: l.cantidad + 1 } : l,
        );
      }
      return [
        ...prev,
        {
          id: newId(),
          productoId: producto.id,
          sku: producto.sku || `P-${producto.id}`,
          nombre: producto.nombre,
          precioUnitario: precio,
          cantidad: 1,
          tipo: "producto" as const,
        },
      ];
    });
    setBusqueda("");
    setResultados([]);
    setListaAbierta(false);
    toast.success(`${producto.nombre} agregado`);
  }, []);

  function addServicio(
    nombre: string,
    precio: number,
    tipo: "servicio" | "mano_obra" = "servicio",
  ) {
    const n = nombre.trim();
    if (n.length < 2) {
      toast.error("Nombre del servicio demasiado corto.");
      return;
    }
    if (!Number.isFinite(precio) || precio < 0) {
      toast.error("Precio inválido.");
      return;
    }
    const q = Math.max(1, Number(servCant) || 1);
    setLines((prev) => [
      ...prev,
      {
        id: newId(),
        sku: tipo === "mano_obra" ? "MO" : "SERV",
        nombre: n,
        precioUnitario: Math.round(precio),
        cantidad: q,
        tipo,
      },
    ]);
    setServNombre("");
    setServPrecio("");
    setServCant("1");
    toast.success("Servicio agregado");
  }

  function clientePayload() {
    return {
      nombre: clienteNombre.trim() || "Cliente",
      celular: clienteCelular.trim() || undefined,
      cedula: clienteCedula.trim() || undefined,
      placa: clientePlaca.trim() || undefined,
      modelo: clienteModelo.trim() || undefined,
    };
  }

  /**
   * Guarda la cotización antes de exportar para que el PDF salga con su
   * número de serie real y quede disponible en el historial.
   */
  async function guardar(): Promise<CotizacionRow> {
    const guardada = await saveCotizacion({
      id: cotizacionId ?? undefined,
      clienteNombre: clienteNombre.trim() || undefined,
      clienteCelular: clienteCelular.trim() || undefined,
      clienteCedula: clienteCedula.trim() || undefined,
      clientePlaca: clientePlaca.trim() || undefined,
      clienteModelo: clienteModelo.trim() || undefined,
      mensajeCierre: mensajeCierre.trim() || undefined,
      vigenciaDias: Math.max(1, Number(vigenciaDias) || 5),
      items: lines.map((line) => ({
        productoId: line.productoId ?? null,
        tipo: line.tipo ?? "producto",
        sku: line.sku || undefined,
        nombre: line.nombre,
        cantidad: line.cantidad,
        precioUnitario: line.precioUnitario,
      })),
    });
    setCotizacionId(guardada.id);
    setFolio(numeroCotizacion(guardada.consecutivo));
    setVigenciaGuardada(guardada.vigenciaHasta);
    onGuardada?.(guardada);
    return guardada;
  }

  function exportOpts(guardada: CotizacionRow) {
    return {
      lines,
      cliente: clientePayload(),
      mensajeCierre: mensajeCierre.trim() || undefined,
      vigenciaDias: Math.max(1, Number(vigenciaDias) || 5),
      folio: numeroCotizacion(guardada.consecutivo),
      vigenciaHastaISO: guardada.vigenciaHasta,
    };
  }

  function descargar() {
    if (lines.length === 0) {
      toast.error("Agrega productos o servicios.");
      return;
    }
    startExport(async () => {
      try {
        const guardada = await guardar();
        await downloadCotizacionPdf(exportOpts(guardada));
        toast.success(`PDF de ${numeroCotizacion(guardada.consecutivo)} listo`);
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "No se pudo generar el PDF.",
        );
      }
    });
  }

  function whatsapp() {
    if (lines.length === 0) {
      toast.error("Agrega productos o servicios.");
      return;
    }
    if (clienteCelular.replace(/\D/g, "").length < 10) {
      toast.error("Celular del cliente (mínimo 10 dígitos) para WhatsApp.");
      return;
    }
    startExport(async () => {
      try {
        const guardada = await guardar();
        await shareCotizacionWhatsApp(exportOpts(guardada));
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "No se pudo compartir.",
        );
      }
    });
  }

  function guardarSolo() {
    if (lines.length === 0) {
      toast.error("Agrega productos o servicios.");
      return;
    }
    startExport(async () => {
      try {
        const guardada = await guardar();
        toast.success(`Guardada como ${numeroCotizacion(guardada.consecutivo)}`);
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "No se pudo guardar.",
        );
      }
    });
  }

  const vigenciaTexto = vigenciaGuardada ? vigenciaLabelISO(vigenciaGuardada) : null;

  return (
    <div className="flex flex-col gap-6 pb-8">
      {folio ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-muted/20 px-4 py-3">
          <div>
            <p className="text-xs text-muted-foreground">Número de serie</p>
            <p className="text-lg font-semibold tabular-nums">{folio}</p>
          </div>
          {vigenciaTexto ? (
            <p className="text-sm text-muted-foreground">
              Vigente hasta {vigenciaTexto}
            </p>
          ) : null}
        </div>
      ) : null}
      <section
        className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-4 shadow-sm sm:p-5"
        aria-labelledby="cot-cliente-titulo"
      >
        <div>
          <h2
            id="cot-cliente-titulo"
            className="text-base font-semibold text-foreground"
          >
            Datos del cliente
          </h2>
          <p className="text-sm text-muted-foreground text-pretty">
            Escribe la placa primero: si ya existe, el resto se
            completa solo. El celular sirve para WhatsApp.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="flex flex-col gap-2">
            <Label htmlFor="cot-placa">Placa</Label>
            <div className="flex gap-2">
              <Input
                id="cot-placa"
                className="min-h-11 uppercase"
                value={clientePlaca}
                onChange={(e) => setClientePlaca(e.target.value.toUpperCase())}
                onBlur={() => buscarPlaca()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    buscarPlaca();
                  }
                }}
                placeholder="Ej. TIM88H"
                autoComplete="off"
                spellCheck={false}
              />
              <Button
                type="button"
                variant="outline"
                className="min-h-11 shrink-0"
                disabled={placaPending || clientePlaca.trim().length < 5}
                onClick={() => buscarPlaca()}
              >
                {placaPending ? "…" : "Buscar"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground" role="status">
              {placaPending
                ? "Buscando placa…"
                : placaStatus ||
                  "Al escribir la placa se rellenan nombre, cédula y celular"}
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="cot-nombre">Nombre</Label>
            <Input
              id="cot-nombre"
              className="min-h-11"
              value={clienteNombre}
              onChange={(e) => setClienteNombre(e.target.value)}
              placeholder="Nombre del cliente"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="cot-celular">Celular</Label>
            <Input
              id="cot-celular"
              className="min-h-11"
              inputMode="tel"
              value={clienteCelular}
              onChange={(e) => setClienteCelular(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="cot-cedula">Cédula (opcional)</Label>
            <Input
              id="cot-cedula"
              className="min-h-11"
              inputMode="numeric"
              value={clienteCedula}
              onChange={(e) => setClienteCedula(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="cot-modelo">Modelo (opcional)</Label>
            <Input
              id="cot-modelo"
              className="min-h-11"
              value={clienteModelo}
              onChange={(e) => setClienteModelo(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="cot-vigencia">Vigencia (días)</Label>
            <Input
              id="cot-vigencia"
              className="min-h-11"
              inputMode="numeric"
              value={vigenciaDias}
              onChange={(e) => setVigenciaDias(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2 sm:col-span-2 lg:col-span-3">
            <Label htmlFor="cot-mensaje">Cierre persuasivo del PDF</Label>
            <Textarea
              id="cot-mensaje"
              value={mensajeCierre}
              onChange={(e) => setMensajeCierre(e.target.value)}
              rows={2}
              className="min-h-20 resize-y"
            />
          </div>
        </div>
      </section>

      <section
        className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-4 shadow-sm sm:p-5"
        aria-labelledby="cot-items-titulo"
      >
        <div>
          <h2
            id="cot-items-titulo"
            className="text-base font-semibold text-foreground"
          >
            Armar cotización
          </h2>
          <p className="text-sm text-muted-foreground text-pretty">
            Mezcla repuestos del inventario y servicios de mecánica.
          </p>
        </div>

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="h-auto w-full flex-wrap justify-start gap-1">
            <TabsTrigger value="productos" className="min-h-10 gap-1.5">
              <Package className="h-4 w-4" aria-hidden="true" />
              Productos
            </TabsTrigger>
            <TabsTrigger value="servicios" className="min-h-10 gap-1.5">
              <Wrench className="h-4 w-4" aria-hidden="true" />
              Servicios
            </TabsTrigger>
          </TabsList>

          <TabsContent value="productos" className="mt-3 flex flex-col gap-3">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                ref={busquedaRef}
                type="search"
                value={busqueda}
                onChange={(e) => {
                  const v = e.target.value;
                  setBusqueda(v);
                  if (v.trim().length < 2) {
                    setResultados([]);
                    setListaAbierta(false);
                  }
                }}
                placeholder="Buscar repuesto por nombre o SKU…"
                className="min-h-11 pl-9 pr-9"
                autoComplete="off"
              />
              {busqueda ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2"
                  aria-label="Borrar búsqueda"
                  onClick={() => {
                    setBusqueda("");
                    setResultados([]);
                    setListaAbierta(false);
                  }}
                >
                  <X aria-hidden="true" />
                </Button>
              ) : null}
            </div>
            {listaAbierta ? (
              <ul
                className="max-h-[min(22rem,45dvh)] overflow-y-auto rounded-xl border border-border bg-muted/20"
                role="listbox"
              >
                {searchPending && resultados.length === 0 ? (
                  <li className="px-4 py-3 text-sm text-muted-foreground">
                    Buscando…
                  </li>
                ) : null}
                {!searchPending && resultados.length === 0 ? (
                  <li className="px-4 py-3 text-sm text-muted-foreground">
                    Sin resultados.
                  </li>
                ) : null}
                {resultados.map((p) => {
                  const precio = Math.max(p.precio, p.costo);
                  const img = getStoragePublicUrl(
                    STORAGE_BUCKETS.inventarioImagenes,
                    p.imagen_url,
                  );
                  return (
                    <li key={p.id} role="option" aria-selected={false}>
                      <button
                        type="button"
                        className="flex w-full items-center gap-3 border-b border-border px-3 py-3 text-left last:border-0 hover:bg-background"
                        onClick={() => addProducto(p)}
                      >
                        <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-muted">
                          {img ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={img}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                              <Package className="h-6 w-6" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <span className="block font-medium">{p.nombre}</span>
                          <span className="text-sm text-muted-foreground">
                            {formatCop(precio)}
                            {p.sku ? ` · ${p.sku}` : null}
                          </span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </TabsContent>

          <TabsContent value="servicios" className="mt-3 flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-[1fr_8rem_5rem_auto]">
              <div className="flex flex-col gap-2">
                <Label htmlFor="cot-serv-nombre">Servicio o mano de obra</Label>
                <Input
                  id="cot-serv-nombre"
                  className="min-h-11"
                  value={servNombre}
                  onChange={(e) => setServNombre(e.target.value)}
                  placeholder="Ej. Mano de obra — kit de arrastre"
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="cot-serv-precio">Precio</Label>
                <Input
                  id="cot-serv-precio"
                  className="min-h-11"
                  inputMode="numeric"
                  value={servPrecio}
                  onChange={(e) => setServPrecio(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="cot-serv-cant">Cant.</Label>
                <Input
                  id="cot-serv-cant"
                  className="min-h-11"
                  inputMode="numeric"
                  value={servCant}
                  onChange={(e) => setServCant(e.target.value)}
                />
              </div>
              <div className="flex items-end">
                <Button
                  type="button"
                  className="min-h-11 w-full gap-2"
                  onClick={() =>
                    addServicio(
                      servNombre,
                      Number(servPrecio.replace(/\D/g, "")),
                      /mano\s*de\s*obra/i.test(servNombre)
                        ? "mano_obra"
                        : "servicio",
                    )
                  }
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Agregar
                </Button>
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </section>

      <section
        className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-4 shadow-sm sm:p-5"
        aria-labelledby="cot-lista-titulo"
      >
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2
              id="cot-lista-titulo"
              className="text-base font-semibold text-foreground"
            >
              Resumen
            </h2>
            <p className="text-sm text-muted-foreground" role="status">
              {lines.length === 0
                ? "Vacío — agrega productos o servicios"
                : `${lines.length} ${lines.length === 1 ? "ítem" : "ítems"} · ${formatCop(total)}`}
            </p>
          </div>
          {lines.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              className="min-h-11"
              onClick={() => setLines([])}
            >
              Vaciar
            </Button>
          ) : null}
        </div>

        {lines.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-10 text-center text-sm text-muted-foreground text-pretty">
            La cotización aún no tiene ítems. Busca un repuesto o elige un
            servicio de mecánica.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {lines.map((line) => (
              <li
                key={line.id}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-muted/15 px-3 py-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{line.nombre}</p>
                  <p className="text-xs text-muted-foreground">
                    {line.tipo === "producto" ? "Repuesto" : "Servicio"}
                    {" · "}
                    {formatCop(line.precioUnitario)} c/u
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="min-h-11 min-w-11"
                    aria-label="Quitar una"
                    onClick={() =>
                      setLines((prev) =>
                        prev
                          .map((l) =>
                            l.id === line.id
                              ? { ...l, cantidad: l.cantidad - 1 }
                              : l,
                          )
                          .filter((l) => l.cantidad > 0),
                      )
                    }
                  >
                    <Minus className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <span className="min-w-10 text-center font-semibold tabular-nums">
                    {line.cantidad}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="min-h-11 min-w-11"
                    aria-label="Agregar una"
                    onClick={() =>
                      setLines((prev) =>
                        prev.map((l) =>
                          l.id === line.id
                            ? { ...l, cantidad: l.cantidad + 1 }
                            : l,
                        ),
                      )
                    }
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
                <p className="w-24 shrink-0 text-right font-semibold tabular-nums">
                  {formatCop(line.precioUnitario * line.cantidad)}
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="min-h-11 min-w-11"
                  aria-label={`Quitar ${line.nombre}`}
                  onClick={() =>
                    setLines((prev) => prev.filter((l) => l.id !== line.id))
                  }
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}

        <div
          className={cn(
            "flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between",
          )}
        >
          <div>
            <p className="text-xs text-muted-foreground">Total cotizado</p>
            <p className="text-2xl font-bold tabular-nums">{formatCop(total)}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11 gap-2"
              disabled={exportPending || lines.length === 0}
              onClick={guardarSolo}
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {cotizacionId ? "Guardar cambios" : "Guardar cotización"}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 gap-2"
              disabled={exportPending || lines.length === 0}
              onClick={descargar}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              {exportPending ? "Generando…" : "Descargar PDF"}
            </Button>
            <Button
              type="button"
              className="min-h-11 gap-2"
              disabled={exportPending || lines.length === 0}
              onClick={whatsapp}
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              Enviar por WhatsApp
            </Button>
          </div>
        </div>

        <p className="flex items-start gap-2 text-xs text-muted-foreground text-pretty">
          <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          El PDF incluye logos Bera y Soluciones Pinilla, vigencia con urgencia
          y un cierre pensado para que el cliente confirme rápido.
        </p>
      </section>
    </div>
  );
}
