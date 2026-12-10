"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  Download,
  Hammer,
  MessageCircle,
  Minus,
  Package,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useUbicacionesInventario } from "@/components/usuarios/permisos-context";
import { saveVentaProducto } from "@/lib/actions/venta-producto-actions";
import {
  VENTA_MEDIO_PAGO_LABELS,
  VENTA_MEDIO_PAGO_VALUES,
  type VentaMedioPago,
} from "@/lib/venta/medios-pago";
import { printVentaProductoReceipt } from "@/lib/printing/venta-producto-receipt";
import { formatConsecutivo } from "@/lib/caja/consecutivos";
import {
  lookupProductoBySku,
  searchProductosVenta,
} from "@/lib/actions/venta-actions";
import type {
  InventarioProductoRow,
  InventarioUbicacion,
} from "@/lib/pipeline/types";
import {
  INVENTARIO_UBICACIONES,
  defaultUbicacionConStock,
  labelUbicacion,
  normalizeProductoStocks,
  stockManejable,
} from "@/lib/pipeline/types";
import {
  cartTotal,
  downloadCotizacionPdf,
  shareCotizacionWhatsApp,
  type VentaCartLine,
} from "@/lib/printing/print-venta-cotizacion-client";
import { RecargoDatafonoDesglose } from "@/components/payments/recargo-datafono-desglose";
import { formatCop, parseCopInput } from "@/lib/utils/format";
import { getStoragePublicUrl } from "@/lib/utils/storage-urls";
import { STORAGE_BUCKETS } from "@/lib/supabase/storage-buckets";
import { cn } from "@/lib/utils";
import { useClientePorPlaca } from "@/hooks/use-cliente-por-placa";
import type { VentaCotizacionCargada as CotizacionEnVenta } from "@/lib/cotizacion/carrito-venta";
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
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

type CartLine = VentaCartLine & {
  productoId: number;
  stockDisponible: number;
  ubicacion: InventarioUbicacion;
  stocksByUbicacion: Record<InventarioUbicacion, number>;
};

type CartAction =
  | {
      type: "add";
      producto: InventarioProductoRow;
      manejadas: InventarioUbicacion[];
    }
  | {
      type: "setQty";
      productoId: number;
      ubicacion: InventarioUbicacion;
      cantidad: number;
    }
  | {
      type: "setPrecio";
      productoId: number;
      ubicacion: InventarioUbicacion;
      precioUnitario: number;
    }
  | {
      type: "setUbicacion";
      productoId: number;
      from: InventarioUbicacion;
      to: InventarioUbicacion;
    }
  | { type: "remove"; productoId: number; ubicacion: InventarioUbicacion }
  | { type: "clear" };

function stocksMap(producto: InventarioProductoRow): Record<InventarioUbicacion, number> {
  const out = { Soluciones: 0, Bera: 0, Bodega: 0 } as Record<
    InventarioUbicacion,
    number
  >;
  for (const s of normalizeProductoStocks(producto)) {
    out[s.ubicacion] = s.cantidad;
  }
  return out;
}

function cartReducer(state: CartLine[], action: CartAction): CartLine[] {
  switch (action.type) {
    case "clear":
      return [];
    case "remove":
      return state.filter(
        (l) =>
          !(
            l.productoId === action.productoId &&
            l.ubicacion === action.ubicacion
          ),
      );
    case "setQty": {
      if (action.cantidad <= 0) {
        return state.filter(
          (l) =>
            !(
              l.productoId === action.productoId &&
              l.ubicacion === action.ubicacion
            ),
        );
      }
      return state.map((l) => {
        if (
          l.productoId !== action.productoId ||
          l.ubicacion !== action.ubicacion
        ) {
          return l;
        }
        const qty = Math.min(action.cantidad, l.stockDisponible);
        return { ...l, cantidad: qty };
      });
    }
    case "setPrecio": {
      if (!Number.isFinite(action.precioUnitario) || action.precioUnitario < 0) {
        return state;
      }
      return state.map((l) => {
        if (
          l.productoId !== action.productoId ||
          l.ubicacion !== action.ubicacion
        ) {
          return l;
        }
        return { ...l, precioUnitario: Math.round(action.precioUnitario) };
      });
    }
    case "setUbicacion": {
      if (action.from === action.to) return state;
      const moving = state.find(
        (l) =>
          l.productoId === action.productoId && l.ubicacion === action.from,
      );
      if (!moving) return state;
      const destStock = moving.stocksByUbicacion[action.to] ?? 0;
      if (destStock <= 0) return state;
      const without = state.filter(
        (l) =>
          !(
            l.productoId === action.productoId &&
            l.ubicacion === action.from
          ),
      );
      const existing = without.find(
        (l) =>
          l.productoId === action.productoId && l.ubicacion === action.to,
      );
      if (existing) {
        return without.map((l) =>
          l.productoId === action.productoId && l.ubicacion === action.to
            ? {
                ...l,
                cantidad: Math.min(
                  l.cantidad + moving.cantidad,
                  destStock,
                ),
                stockDisponible: destStock,
              }
            : l,
        );
      }
      return [
        ...without,
        {
          ...moving,
          ubicacion: action.to,
          stockDisponible: destStock,
          cantidad: Math.min(moving.cantidad, destStock),
        },
      ];
    }
    case "add": {
      if (stockManejable(action.producto, action.manejadas) <= 0) return state;
      const byUbi = stocksMap(action.producto);
      const ubicacion = defaultUbicacionConStock(
        action.producto,
        action.manejadas,
      );
      if (!ubicacion || !action.manejadas.includes(ubicacion)) return state;
      const stockDisponible = byUbi[ubicacion];
      const existing = state.find(
        (l) =>
          l.productoId === action.producto.id && l.ubicacion === ubicacion,
      );
      if (existing) {
        if (existing.cantidad >= existing.stockDisponible) return state;
        return state.map((l) =>
          l.productoId === action.producto.id && l.ubicacion === ubicacion
            ? {
                ...l,
                cantidad: Math.min(l.cantidad + 1, stockDisponible),
                stockDisponible,
                stocksByUbicacion: byUbi,
              }
            : l,
        );
      }
      return [
        ...state,
        {
          productoId: action.producto.id,
          sku: action.producto.sku,
          nombre: action.producto.nombre,
          precioUnitario: Math.max(
            action.producto.precio,
            action.producto.costo,
          ),
          cantidad: 1,
          stockDisponible,
          ubicacion,
          stocksByUbicacion: byUbi,
        },
      ];
    }
    default:
      return state;
  }
}

type MoLine = {
  id: string;
  descripcion: string;
  cantidad: number;
  precioUnitario: number;
  /** "servicio" viene de una cotización; "mano_obra" es lo normal. */
  tipo?: "mano_obra" | "servicio";
};

function newMoId() {
  return `mo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function VentaManager({
  cajaAbierta,
  cotizacionInicial,
}: {
  cajaAbierta: boolean;
  /** Cotización cargada desde el historial (/venta?cotizacion=<id>). */
  cotizacionInicial?: CotizacionEnVenta | null;
}) {
  const ubicacionesPermitidas = useUbicacionesInventario();
  const [lines, dispatch] = useReducer(
    cartReducer,
    cotizacionInicial?.lineas ?? [],
    (initial) => initial as CartLine[],
  );
  const [moLines, setMoLines] = useState<MoLine[]>(() =>
    (cotizacionInicial?.servicios ?? []).map((s) => ({
      id: newMoId(),
      descripcion: s.descripcion,
      cantidad: s.cantidad,
      precioUnitario: s.precioUnitario,
      tipo: s.tipo,
    })),
  );
  const [cotizacion, setCotizacion] = useState<CotizacionEnVenta | null>(
    cotizacionInicial ?? null,
  );
  const [moDesc, setMoDesc] = useState("");
  const [moPrecio, setMoPrecio] = useState("");
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [resultados, setResultados] = useState<InventarioProductoRow[]>([]);
  const [listaAbierta, setListaAbierta] = useState(false);
  const [clientePlaca, setClientePlaca] = useState(
    cotizacionInicial?.cliente.placa ?? "",
  );
  const [clienteNombre, setClienteNombre] = useState(
    cotizacionInicial?.cliente.nombre ?? "",
  );
  const [clienteCedula, setClienteCedula] = useState(
    cotizacionInicial?.cliente.cedula ?? "",
  );
  const [clienteCelular, setClienteCelular] = useState(
    cotizacionInicial?.cliente.celular ?? "",
  );
  const [montoPagado, setMontoPagado] = useState("");
  const [medioPago, setMedioPago] = useState<VentaMedioPago>("efectivo");
  const [notas, setNotas] = useState("");
  const [cotizarOpen, setCotizarOpen] = useState(false);
  const [searchPending, startSearchTransition] = useTransition();
  const [facturarPending, startFacturarTransition] = useTransition();
  const [cotizarPending, startCotizarTransition] = useTransition();

  const avisosMostrados = useRef(false);
  useEffect(() => {
    if (avisosMostrados.current) return;
    avisosMostrados.current = true;
    for (const aviso of cotizacionInicial?.avisos ?? []) {
      toast.warning(aviso);
    }
  }, [cotizacionInicial]);

  const {
    pending: placaPending,
    status: placaStatus,
    buscar: buscarPlaca,
  } = useClientePorPlaca(
    clientePlaca,
    (hit) => {
      setClientePlaca(hit.placa);
      setClienteNombre(hit.nombre);
      setClienteCedula(hit.cedula ?? "");
      setClienteCelular(hit.celular ?? "");
    },
    checkoutOpen && cajaAbierta,
  );

  const busquedaRef = useRef<HTMLInputElement>(null);
  const searchSeqRef = useRef(0);

  const total = useMemo(
    () =>
      cartTotal(lines) +
      moLines.reduce((sum, l) => sum + l.precioUnitario * l.cantidad, 0),
    [lines, moLines],
  );
  const itemCount = useMemo(
    () =>
      lines.reduce((n, l) => n + l.cantidad, 0) +
      moLines.reduce((n, l) => n + l.cantidad, 0),
    [lines, moLines],
  );
  const tieneLineas = lines.length > 0 || moLines.length > 0;

  /** Aviso de cotización cargada: folio y si los precios siguen vigentes. */
  const avisoCotizacion = useMemo(() => {
    if (!cotizacion) return null;
    return cotizacion.vencida
      ? `Cotización ${cotizacion.folio} vencida: los repuestos se cobran al precio de inventario.`
      : `Precios de cotización ${cotizacion.folio}`;
  }, [cotizacion]);

  function addManoObra() {
    const d = moDesc.trim();
    const p = Number(moPrecio.replace(/\D/g, ""));
    if (d.length < 2) {
      toast.error("Describe el trabajo.");
      return;
    }
    if (!Number.isFinite(p) || p < 0) {
      toast.error("Indica el precio de la mano de obra.");
      return;
    }
    setMoLines((prev) => [
      ...prev,
      {
        id: newMoId(),
        descripcion: d,
        cantidad: 1,
        precioUnitario: Math.round(p),
      },
    ]);
    setMoDesc("");
    setMoPrecio("");
    toast.success("Mano de obra agregada");
  }

  const addProduct = useCallback((producto: InventarioProductoRow) => {
    const manejable = stockManejable(producto, ubicacionesPermitidas);
    if (manejable <= 0) {
      toast.error("No hay unidades en tu punto de trabajo.");
      return;
    }
    const existing = lines.find(
      (l) =>
        l.productoId === producto.id &&
        ubicacionesPermitidas.includes(l.ubicacion),
    );
    if (existing && existing.cantidad >= existing.stockDisponible) {
      toast.error(`Solo hay ${existing.stockDisponible} en tu punto.`);
      return;
    }
    dispatch({ type: "add", producto, manejadas: ubicacionesPermitidas });
    toast.success(`${producto.nombre} agregado`);
    setBusqueda("");
    setResultados([]);
    setListaAbierta(false);
    busquedaRef.current?.focus();
  }, [lines, ubicacionesPermitidas]);

  const runSearch = useCallback((q: string) => {
    const trimmed = q.trim();
    if (trimmed.length < 2) {
      setResultados([]);
      setListaAbierta(false);
      return;
    }
    const seq = ++searchSeqRef.current;
    startSearchTransition(async () => {
      try {
        const rows = await searchProductosVenta(trimmed);
        if (seq !== searchSeqRef.current) return;
        setResultados(rows);
        setListaAbierta(true);
      } catch {
        if (seq !== searchSeqRef.current) return;
        setResultados([]);
        setListaAbierta(true);
      }
    });
  }, []);

  useEffect(() => {
    const q = busqueda.trim();
    if (q.length < 2) {
      return;
    }
    const t = window.setTimeout(() => runSearch(q), 250);
    return () => window.clearTimeout(t);
  }, [busqueda, runSearch]);

  const resultadosVisibles =
    busqueda.trim().length < 2 ? [] : resultados;
  const listaAbiertaVisible =
    busqueda.trim().length >= 2 && listaAbierta;

  async function resolverBusqueda() {
    const q = busqueda.trim();
    if (!q) {
      toast.message("Escribe el nombre o el código del producto.");
      return;
    }

    startSearchTransition(async () => {
      try {
        try {
          const bySku = await lookupProductoBySku(q);
          addProduct(bySku);
          return;
        } catch {
          /* fall through to search */
        }
        const rows = await searchProductosVenta(q);
        if (rows.length === 0) {
          toast.error("No encontramos ese producto.");
          setResultados([]);
          setListaAbierta(false);
          return;
        }
        if (rows.length === 1) {
          addProduct(rows[0]);
          return;
        }
        setResultados(rows);
        setListaAbierta(true);
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "No se pudo buscar.",
        );
      }
    });
  }

  function lineasCotizacion(): VentaCartLine[] {
    return [
      ...lines.map((l) => ({
        sku: l.sku,
        nombre: l.nombre,
        precioUnitario: l.precioUnitario,
        cantidad: l.cantidad,
        tipo: "producto" as const,
      })),
      ...moLines.map((l) => ({
        sku: l.tipo === "servicio" ? "SERV" : "MO",
        nombre: l.descripcion,
        precioUnitario: l.precioUnitario,
        cantidad: l.cantidad,
        tipo: l.tipo === "servicio" ? ("servicio" as const) : ("mano_obra" as const),
      })),
    ];
  }

  function cotizacionOpts() {
    return {
      lines: lineasCotizacion(),
      cliente: {
        nombre: clienteNombre.trim() || "Cliente",
        celular: clienteCelular.trim() || undefined,
        cedula: clienteCedula.trim() || undefined,
        placa: clientePlaca.trim() || undefined,
      },
    };
  }

  function abrirCotizar() {
    if (!tieneLineas) {
      toast.error("Agrega un producto o mano de obra.");
      return;
    }
    setCotizarOpen(true);
  }

  function descargarCotizacion() {
    startCotizarTransition(async () => {
      try {
        await downloadCotizacionPdf(cotizacionOpts());
        toast.success("PDF de cotización descargado.");
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "No se pudo generar el PDF.",
        );
      }
    });
  }

  function enviarCotizacionWhatsApp() {
    if (clienteCelular.replace(/\D/g, "").length < 10) {
      toast.error("Escribe un celular válido (10 dígitos o más) para WhatsApp.");
      return;
    }
    startCotizarTransition(async () => {
      try {
        await shareCotizacionWhatsApp(cotizacionOpts());
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "No se pudo compartir.",
        );
      }
    });
  }

  function facturar() {
    if (!cajaAbierta) {
      toast.error("Abre la caja para cobrar.");
      return;
    }
    if (!tieneLineas) {
      toast.error("Agrega un producto o mano de obra.");
      return;
    }
    if (!clienteNombre.trim()) {
      toast.error("Escribe el nombre del cliente.");
      return;
    }
    if (clienteCelular.trim().length < 10) {
      toast.error("Escribe un celular válido (10 dígitos o más).");
      return;
    }
    const pagado = parseCopInput(montoPagado) ?? total;
    if (pagado > total) {
      toast.error("El pago no puede ser mayor que el total.");
      return;
    }

    const placaNota = clientePlaca.trim().toUpperCase();
    const notasBase = notas.trim();
    const notasFinal = placaNota
      ? notasBase
        ? `Placa ${placaNota} · ${notasBase}`
        : `Placa ${placaNota}`
      : notasBase || undefined;

    startFacturarTransition(async () => {
      try {
        const venta = await saveVentaProducto({
          clienteNombre: clienteNombre.trim(),
          clienteCedula: clienteCedula.trim() || undefined,
          clienteCelular: clienteCelular.trim(),
          montoPagado: pagado,
          medioPago,
          notas: notasFinal,
          cotizacionId: cotizacion?.id,
          items: lines.map((l) => ({
            productoId: l.productoId,
            cantidad: l.cantidad,
            ubicacion: l.ubicacion,
            precioUnitario: l.precioUnitario,
          })),
          manoObra: moLines.map((l) => ({
            descripcion: l.descripcion,
            cantidad: l.cantidad,
            precioUnitario: l.precioUnitario,
            tipo: l.tipo,
          })),
        });
        await printVentaProductoReceipt(venta);
        toast.success(
          `Tique ${formatConsecutivo(venta.consecutivo)} emitido${
            lines.length > 0 ? " · inventario actualizado" : ""
          }.`,
        );
        dispatch({ type: "clear" });
        setMoLines([]);
        setMoDesc("");
        setMoPrecio("");
        setClientePlaca("");
        setClienteNombre("");
        setClienteCedula("");
        setClienteCelular("");
        setMontoPagado("");
        setMedioPago("efectivo");
        setNotas("");
        setCotizacion(null);
        setCheckoutOpen(false);
        busquedaRef.current?.focus();
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "No se pudo facturar.",
        );
      }
    });
  }

  return (
    <div className="flex flex-col gap-6 pb-28">
      {avisoCotizacion ? (
        <div
          role="status"
          className={cn(
            "flex flex-wrap items-start justify-between gap-2 rounded-xl border px-4 py-3",
            cotizacion?.vencida
              ? "border-amber-300/80 bg-amber-50 text-amber-950"
              : "border-green-300/80 bg-green-50 text-green-950",
          )}
        >
          <p className="text-sm font-medium text-pretty">{avisoCotizacion}</p>
          <Button
            type="button"
            variant="ghost"
            className="min-h-9 shrink-0"
            onClick={() => setCotizacion(null)}
          >
            Quitar cotización
          </Button>
        </div>
      ) : null}
      <section
        className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-4 shadow-sm sm:p-5"
        aria-labelledby="venta-buscar-titulo"
      >
        <div>
          <h2
            id="venta-buscar-titulo"
            className="text-base font-semibold text-foreground"
          >
            ¿Qué vas a vender?
          </h2>
          <p className="text-sm text-muted-foreground text-pretty">
            Escribe el nombre o el código. Elige en la lista o pulsa Agregar.
          </p>
        </div>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="venta-buscar-producto"
              ref={busquedaRef}
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Ej. aceite, bombillo, SKU…"
              className="min-h-11 pl-9 pr-9"
              autoComplete="off"
              spellCheck={false}
              aria-labelledby="venta-buscar-titulo"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void resolverBusqueda();
                }
                if (e.key === "Escape") {
                  setListaAbierta(false);
                  setBusqueda("");
                  setResultados([]);
                }
              }}
              onFocus={() => {
                if (resultados.length > 0) setListaAbierta(true);
              }}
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
                  busquedaRef.current?.focus();
                }}
              >
                <X aria-hidden="true" />
              </Button>
            ) : null}
          </div>
          <Button
            type="button"
            className="min-h-11 shrink-0 active:scale-[0.96] motion-reduce:active:scale-100"
            onClick={() => void resolverBusqueda()}
            disabled={searchPending}
          >
            Agregar
          </Button>
        </div>

        {listaAbiertaVisible ? (
          <ul
            className="max-h-[min(28rem,55dvh)] overflow-y-auto rounded-xl border border-border bg-muted/20"
            role="listbox"
            aria-label="Resultados de búsqueda"
          >
            {searchPending && resultadosVisibles.length === 0 ? (
              <li className="px-4 py-3 text-sm text-muted-foreground">
                Buscando…
              </li>
            ) : null}
            {!searchPending && resultadosVisibles.length === 0 ? (
              <li className="px-4 py-3 text-sm text-muted-foreground">
                No hay productos con ese nombre. Prueba otro término.
              </li>
            ) : null}
            {resultadosVisibles.map((p) => {
              const stockEnPunto = stockManejable(p, ubicacionesPermitidas);
              const sinStock = stockEnPunto <= 0;
              const precio = Math.max(p.precio, p.costo);
              const img = getStoragePublicUrl(
                STORAGE_BUCKETS.inventarioImagenes,
                p.imagen_url,
              );
              const stocks = normalizeProductoStocks(p);
              return (
                <li key={p.id} role="option" aria-selected={false}>
                  <button
                    type="button"
                    className={cn(
                      "flex w-full items-center gap-4 border-b border-border px-3 py-3 text-left last:border-0 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                      sinStock
                        ? "cursor-not-allowed opacity-50"
                        : "hover:bg-background",
                    )}
                    disabled={sinStock}
                    onClick={() => addProduct(p)}
                  >
                    <div className="relative h-28 w-28 shrink-0 overflow-hidden rounded-lg bg-muted outline outline-1 outline-black/10 sm:h-32 sm:w-32">
                      {img ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={img}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div
                          className="flex h-full w-full items-center justify-center text-muted-foreground"
                          aria-hidden="true"
                        >
                          <Package className="h-10 w-10" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="block text-base font-medium">
                        {p.nombre}
                      </span>
                      <span className="mt-1 block text-sm text-muted-foreground">
                        {formatCop(precio)}
                        {" · "}
                        {sinStock
                          ? "Sin existencias en tu punto"
                          : `Hay ${stockEnPunto}`}
                        {p.sku ? ` · ${p.sku}` : null}
                      </span>
                      {!sinStock ? (
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {stocks
                            .filter((s) => s.cantidad > 0)
                            .map(
                              (s) =>
                                `${labelUbicacion(s.ubicacion)} ${s.cantidad}`,
                            )
                            .join(" · ")}
                        </span>
                      ) : null}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </section>

      <section
        className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-4 shadow-sm sm:p-5"
        aria-labelledby="venta-mo-titulo"
      >
        <div>
          <h2
            id="venta-mo-titulo"
            className="flex items-center gap-2 text-base font-semibold text-foreground"
          >
            <Hammer className="h-4 w-4" aria-hidden="true" />
            Mano de obra
            <span className="font-normal text-muted-foreground">
              (opcional)
            </span>
          </h2>
          <p className="text-sm text-muted-foreground text-pretty">
            Suma al total y sale en la factura. No descuenta inventario.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_8rem_auto]">
          <div className="flex flex-col gap-2">
            <Label htmlFor="venta-mo-desc">Descripción</Label>
            <Input
              id="venta-mo-desc"
              className="min-h-11"
              value={moDesc}
              onChange={(e) => setMoDesc(e.target.value)}
              placeholder="Ej. instalación de repuesto"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addManoObra();
                }
              }}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="venta-mo-precio">Precio</Label>
            <Input
              id="venta-mo-precio"
              className="min-h-11"
              inputMode="numeric"
              value={moPrecio}
              onChange={(e) => setMoPrecio(e.target.value)}
              placeholder="45000"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addManoObra();
                }
              }}
            />
          </div>
          <div className="flex items-end">
            <Button
              type="button"
              variant="outline"
              className="min-h-11 w-full gap-2"
              onClick={addManoObra}
            >
              Agregar
            </Button>
          </div>
        </div>
      </section>

      <section
        className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-4 shadow-sm sm:p-5"
        aria-labelledby="venta-carrito-titulo"
      >
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2
              id="venta-carrito-titulo"
              className="text-base font-semibold text-foreground"
            >
              Carrito
            </h2>
            <p className="text-sm text-muted-foreground" role="status">
              {!tieneLineas
                ? "Vacío — busca un producto o agrega mano de obra"
                : `${itemCount} ${itemCount === 1 ? "unidad" : "unidades"} · ${formatCop(total)} · puedes editar el precio solo para esta venta`}
            </p>
          </div>
          {tieneLineas ? (
            <Button
              type="button"
              variant="ghost"
              className="min-h-11"
              onClick={() => {
                dispatch({ type: "clear" });
                setMoLines([]);
                setCotizacion(null);
              }}
            >
              Vaciar
            </Button>
          ) : null}
        </div>

        {!tieneLineas ? (
          <p className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-10 text-center text-sm text-muted-foreground text-pretty">
            Aún no hay nada. Busca un producto o agrega mano de obra.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {lines.map((line) => (
              <li
                key={`${line.productoId}:${line.ubicacion}`}
                className="flex flex-col gap-3 rounded-xl border border-border bg-muted/15 px-3 py-3"
              >
                <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{line.nombre}</p>
                  </div>
                  <div
                    className="flex items-center gap-1"
                    role="group"
                    aria-label={`Cantidad de ${line.nombre}`}
                  >
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="min-h-11 min-w-11"
                      aria-label={`Quitar una de ${line.nombre}`}
                      onClick={() =>
                        dispatch({
                          type: "setQty",
                          productoId: line.productoId,
                          ubicacion: line.ubicacion,
                          cantidad: line.cantidad - 1,
                        })
                      }
                    >
                      <Minus className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <span
                      className="min-w-10 text-center text-base font-semibold tabular-nums"
                      aria-live="polite"
                    >
                      {line.cantidad}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="min-h-11 min-w-11"
                      aria-label={`Agregar una de ${line.nombre}`}
                      disabled={line.cantidad >= line.stockDisponible}
                      onClick={() =>
                        dispatch({
                          type: "setQty",
                          productoId: line.productoId,
                          ubicacion: line.ubicacion,
                          cantidad: line.cantidad + 1,
                        })
                      }
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                  <div className="flex w-28 shrink-0 flex-col items-end gap-0.5">
                    <Label
                      htmlFor={`venta-precio-${line.productoId}-${line.ubicacion}`}
                      className="sr-only"
                    >
                      Precio unitario de {line.nombre}
                    </Label>
                    <Input
                      id={`venta-precio-${line.productoId}-${line.ubicacion}`}
                      className="h-11 w-28 text-right font-semibold tabular-nums"
                      inputMode="numeric"
                      value={
                        line.precioUnitario === 0
                          ? ""
                          : String(line.precioUnitario)
                      }
                      placeholder="0"
                      onChange={(e) => {
                        const n = parseCopInput(e.target.value);
                        if (n === undefined) return;
                        dispatch({
                          type: "setPrecio",
                          productoId: line.productoId,
                          ubicacion: line.ubicacion,
                          precioUnitario: n,
                        });
                      }}
                      onFocus={(e) => e.currentTarget.select()}
                      aria-label={`Precio unitario de ${line.nombre}`}
                    />
                    <p className="text-[11px] text-muted-foreground tabular-nums">
                      {line.cantidad > 1
                        ? `= ${formatCop(line.precioUnitario * line.cantidad)}`
                        : "c/u"}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="min-h-11 min-w-11"
                    aria-label={`Quitar ${line.nombre} del carrito`}
                    onClick={() =>
                      dispatch({
                        type: "remove",
                        productoId: line.productoId,
                        ubicacion: line.ubicacion,
                      })
                    }
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  {INVENTARIO_UBICACIONES.map((u) => {
                    const n = line.stocksByUbicacion[u] ?? 0;
                    return `${labelUbicacion(u)} ${n}`;
                  }).join(" · ")}
                </p>
                {ubicacionesPermitidas.filter(
                  (u) => (line.stocksByUbicacion[u] ?? 0) > 0,
                ).length <= 1 ? (
                  <p className="text-xs text-muted-foreground">
                    Se descuenta de {labelUbicacion(line.ubicacion)} (
                    {line.stockDisponible})
                  </p>
                ) : (
                  <div className="flex flex-col gap-1.5 sm:max-w-xs">
                    <Label
                      htmlFor={`venta-sede-${line.productoId}-${line.ubicacion}`}
                      className="text-xs"
                    >
                      Descontar de tu punto
                    </Label>
                    <select
                      id={`venta-sede-${line.productoId}-${line.ubicacion}`}
                      className="flex h-11 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={line.ubicacion}
                      onChange={(e) =>
                        dispatch({
                          type: "setUbicacion",
                          productoId: line.productoId,
                          from: line.ubicacion,
                          to: e.target.value as InventarioUbicacion,
                        })
                      }
                      aria-label={`Sede de descuento para ${line.nombre}`}
                    >
                      {ubicacionesPermitidas.map((u) => {
                        const available = line.stocksByUbicacion[u] ?? 0;
                        return (
                          <option key={u} value={u} disabled={available <= 0}>
                            {labelUbicacion(u)} ({available})
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}
              </li>
            ))}
            {moLines.map((line) => (
              <li
                key={line.id}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-muted/15 px-3 py-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{line.descripcion}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Mano de obra · {formatCop(line.precioUnitario)}
                  </p>
                </div>
                <p className="w-24 shrink-0 text-right font-semibold tabular-nums">
                  {formatCop(line.precioUnitario * line.cantidad)}
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="min-h-11 min-w-11"
                  aria-label={`Quitar ${line.descripcion}`}
                  onClick={() =>
                    setMoLines((prev) => prev.filter((l) => l.id !== line.id))
                  }
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm supports-[backdrop-filter]:bg-background/85">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4">
          <div>
            <p className="text-xs text-muted-foreground">Total</p>
            <p className="text-3xl font-bold tracking-tight tabular-nums text-foreground">
              {formatCop(total)}
            </p>
            {!cajaAbierta ? (
              <p className="mt-0.5 text-xs text-amber-800" role="status">
                Abre la caja para cobrar.
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              size="lg"
              variant="outline"
              className="min-h-12 px-3"
              disabled={!tieneLineas}
              title={
                tieneLineas
                  ? "Cotizar este carrito"
                  : "Agrega productos o mano de obra"
              }
              onClick={abrirCotizar}
            >
              Cotizar
            </Button>
            <Button
              type="button"
              size="lg"
              className="min-h-12 min-w-28 active:scale-[0.96] motion-reduce:active:scale-100"
              disabled={!tieneLineas || !cajaAbierta}
              aria-disabled={!tieneLineas || !cajaAbierta}
              title={
                !cajaAbierta
                  ? "Abre la caja para cobrar"
                  : !tieneLineas
                    ? "Agrega productos o mano de obra"
                    : undefined
              }
              onClick={() => {
                if (!cajaAbierta) {
                  toast.error("Abre la caja para cobrar.");
                  return;
                }
                setCheckoutOpen(true);
              }}
            >
              Cobrar
            </Button>
          </div>
        </div>
      </div>

      <Dialog open={cotizarOpen} onOpenChange={setCotizarOpen}>
        <DialogContent className="bg-background sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cotizar {formatCop(total)}</DialogTitle>
            <DialogDescription>
              Usa el carrito actual. No cobra ni descuenta inventario.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="cotizar-nombre">Nombre</Label>
              <Input
                id="cotizar-nombre"
                className="min-h-11"
                value={clienteNombre}
                onChange={(e) => setClienteNombre(e.target.value)}
                placeholder="Cliente"
                autoComplete="name"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="cotizar-celular">Celular</Label>
              <Input
                id="cotizar-celular"
                className="min-h-11"
                inputMode="tel"
                value={clienteCelular}
                onChange={(e) => setClienteCelular(e.target.value)}
                placeholder="Para WhatsApp"
                autoComplete="tel"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="cotizar-placa">Placa</Label>
              <Input
                id="cotizar-placa"
                className="min-h-11 uppercase"
                value={clientePlaca}
                onChange={(e) => setClientePlaca(e.target.value.toUpperCase())}
                autoComplete="off"
                spellCheck={false}
              />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={cotizarPending || !tieneLineas}
              onClick={descargarCotizacion}
            >
              <Download className="mr-2 h-4 w-4" aria-hidden="true" />
              {cotizarPending ? "Generando…" : "Descargar PDF"}
            </Button>
            <Button
              type="button"
              className="min-h-11"
              disabled={cotizarPending || !tieneLineas}
              onClick={enviarCotizacionWhatsApp}
            >
              <MessageCircle className="mr-2 h-4 w-4" aria-hidden="true" />
              WhatsApp
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Sheet
        open={checkoutOpen && cajaAbierta}
        onOpenChange={(open) => {
          if (!cajaAbierta && open) return;
          setCheckoutOpen(open);
        }}
      >
        <SheetContent side="bottom" className="max-h-[90dvh] overflow-y-auto">
          <SheetHeader>
            <SheetTitle>Cobrar {formatCop(total)}</SheetTitle>
          </SheetHeader>

          <div className="grid gap-3 px-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="venta-cliente-placa">Placa (opcional)</Label>
              <div className="flex gap-2">
                <Input
                  id="venta-cliente-placa"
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
                  placeholder="Ej. TIM88H — rellena datos si existe"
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
                    "Si la placa ya existe, nombre, cédula y celular se llenan solos."}
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="venta-cliente-nombre">Nombre del cliente</Label>
              <Input
                id="venta-cliente-nombre"
                className="min-h-11"
                value={clienteNombre}
                onChange={(e) => setClienteNombre(e.target.value)}
                autoComplete="name"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="venta-cliente-celular">Celular</Label>
              <Input
                id="venta-cliente-celular"
                className="min-h-11"
                inputMode="tel"
                value={clienteCelular}
                onChange={(e) => setClienteCelular(e.target.value)}
                autoComplete="tel"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="venta-cliente-cedula">Cédula (opcional)</Label>
              <Input
                id="venta-cliente-cedula"
                className="min-h-11"
                inputMode="numeric"
                value={clienteCedula}
                onChange={(e) => setClienteCedula(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="venta-monto-pagado">¿Cuánto pagó?</Label>
              <Input
                id="venta-monto-pagado"
                className="min-h-11"
                inputMode="numeric"
                placeholder={String(total)}
                value={montoPagado}
                onChange={(e) => setMontoPagado(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Vacío = cobró el total ({formatCop(total)}).
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label>Medio de pago</Label>
              <div
                role="group"
                aria-label="Medio de pago"
                className="flex flex-wrap gap-2"
              >
                {VENTA_MEDIO_PAGO_VALUES.map((m) => (
                  <Button
                    key={m}
                    type="button"
                    className="min-h-11"
                    variant={medioPago === m ? "default" : "outline"}
                    aria-pressed={medioPago === m}
                    onClick={() => setMedioPago(m)}
                  >
                    {VENTA_MEDIO_PAGO_LABELS[m]}
                  </Button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Solo efectivo entra al cuadre de caja.
              </p>
              <RecargoDatafonoDesglose
                medio={medioPago}
                base={parseCopInput(montoPagado) ?? total}
              />
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-11 w-fit"
                disabled={total <= 0}
                onClick={() => setMontoPagado(String(total))}
              >
                Pagó todo
              </Button>
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="venta-notas">Nota (opcional)</Label>
              <Input
                id="venta-notas"
                className="min-h-11"
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
              />
            </div>
          </div>

          <SheetFooter>
            <Button
              type="button"
              className="min-h-12 w-full gap-2 active:scale-[0.96] motion-reduce:active:scale-100"
              disabled={facturarPending || !tieneLineas || !cajaAbierta}
              onClick={facturar}
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              {facturarPending ? "Facturando…" : "Facturar e imprimir"}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  );
}
