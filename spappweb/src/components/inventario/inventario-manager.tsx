"use client";

import {
  useState,
  useTransition,
  useEffect,
  useId,
  useMemo,
  useCallback,
  useRef,
} from "react";
import { useRouter } from "next/navigation";
import {
  usePermiso,
  useUbicacionesInventario,
} from "@/components/usuarios/permisos-context";
import { toast } from "sonner";
import {
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  ListFilter,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  deleteCategoria,
  deleteProducto,
  saveCategoria,
  saveProducto,
} from "@/lib/actions/admin-actions";
import {
  descartarImagenProducto,
  refreshInventarioData,
  setProductoVerificado,
} from "@/lib/actions/inventario-actions";
import { createAnonClient } from "@/lib/supabase/anon";
import type {
  InventarioCategoriaRow,
  InventarioProductoRow,
  InventarioUbicacion,
} from "@/lib/pipeline/types";
import {
  INVENTARIO_UBICACIONES,
  formatUbicacionConGaveta,
  labelUbicacion,
  normalizeProductoStocks,
  stockEnUbicacion,
  stockManejable,
} from "@/lib/pipeline/types";
import {
  normalizeSearch,
  rankBySimilarity,
} from "@/lib/search/fuzzy-text";
import { formatCop } from "@/lib/utils/format";
import { resolveInventarioEditorCodigo } from "@/lib/inventario/editor-codigos";
import { isSkuCincoCifras, nextSkuCincoCifras } from "@/lib/inventario/sku";
import {
  MOTIVOS_EDICION_RAPIDOS,
  guardarClaveRecordada,
  leerClaveRecordada,
  olvidarClaveRecordada,
} from "@/lib/inventario/clave-recordada";
import {
  formatPrecioDesdeNumero,
  formatPrecioDesdeTexto,
  parseEnteroNoNegativo,
  parsePrecioColombiano,
  parsePrecioOpcional,
  sanitizePrecioInput,
} from "@/lib/inventario/numeros";
import { getStoragePublicUrl } from "@/lib/utils/storage-urls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  ImageFileField,
  productoUploadFolder,
  uploadImageFile,
} from "@/components/ui/image-file-field";
import { STORAGE_BUCKETS } from "@/lib/supabase/storage-buckets";
import { Textarea } from "@/components/ui/textarea";
import { TouchSelect } from "@/components/ui/touch-select";
import { ProductoInventarioCard } from "@/components/inventario/producto-inventario-card";
import { ProductoNovedadesDialog } from "@/components/inventario/producto-novedades-dialog";
import { ProductoTrasladarDialog } from "@/components/inventario/producto-trasladar-dialog";
import {
  buildInventarioExcelXlsx,
  downloadInventarioExcel,
  inventarioExcelFilename,
} from "@/lib/inventario/export-excel";

function formatMilesInput(raw: string): string {
  return formatPrecioDesdeTexto(sanitizePrecioInput(raw));
}

function parseMilesInput(raw: string): number {
  return parsePrecioColombiano(raw);
}

function formatMilesFromNumber(n: number): string {
  return formatPrecioDesdeNumero(n);
}

/** Firma liviana: solo se considera “cambio” si afecta listado o totales. */
function inventarioFingerprint(
  categorias: InventarioCategoriaRow[],
  productos: InventarioProductoRow[],
): string {
  const cats = categorias
    .map((c) => `${c.id}:${c.nombre}:${Number(c.activo)}:${c.orden}`)
    .join("|");
  const prods = productos
    .map((p) => {
      const stocks = normalizeProductoStocks(p)
        .map((s) => `${s.ubicacion}:${s.cantidad}:${s.gaveta ?? ""}`)
        .join(",");
      const modelos = (p.compatible_modelos ?? []).join(",");
      const editado = p.editado_at ?? "";
      return `${p.id}:${p.stock}:${p.costo}:${p.precio}:${p.nombre}:${p.categoria_id}:${stocks}:${p.imagen_url ?? ""}:${Number(p.activo)}:${Number(Boolean(p.verificado))}:${p.stock_minimo}:${p.descripcion ?? ""}:${modelos}:${p.gaveta ?? ""}:${editado}`;
    })
    .join("|");
  return `${cats}#${prods}`;
}

type StockPreset = "all" | "bajo" | "sin" | "con";

const STOCK_PRESETS: {
  value: StockPreset;
  label: string;
  hint: string;
}[] = [
  { value: "all", label: "Todos", hint: "Sin filtro de cantidad" },
  { value: "bajo", label: "Casi no hay", hint: "Quedan pocas unidades" },
  { value: "sin", label: "No hay", hint: "Cero unidades" },
  { value: "con", label: "Sí hay", hint: "Al menos una unidad" },
];

function parseOptionalMiles(raw: string): number | null {
  return parsePrecioOpcional(raw);
}

function inInclusiveRange(
  value: number,
  min: number | null,
  max: number | null,
): boolean {
  if (min != null && value < min) return false;
  if (max != null && value > max) return false;
  return true;
}

function SimpleRangeRow({
  idPrefix,
  question,
  tip,
  min,
  max,
  onMinChange,
  onMaxChange,
  inputMode = "numeric",
  minPlaceholder,
  maxPlaceholder,
}: {
  idPrefix: string;
  question: string;
  tip: string;
  min: string;
  max: string;
  onMinChange: (value: string) => void;
  onMaxChange: (value: string) => void;
  inputMode?: "numeric" | "decimal";
  minPlaceholder: string;
  maxPlaceholder: string;
}) {
  const minId = `${idPrefix}-desde`;
  const maxId = `${idPrefix}-hasta`;
  const tipId = `${idPrefix}-tip`;
  return (
    <fieldset className="min-w-0 rounded-lg border border-border bg-background p-3">
      <legend className="px-1 text-sm font-medium text-foreground">
        {question}
      </legend>
      <p id={tipId} className="mb-3 text-xs text-muted-foreground">
        {tip}
      </p>
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={minId}>Desde</Label>
          <Input
            id={minId}
            value={min}
            onChange={(e) => onMinChange(e.target.value)}
            placeholder={minPlaceholder}
            className="min-h-11"
            inputMode={inputMode}
            autoComplete="off"
            spellCheck={false}
            aria-describedby={tipId}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={maxId}>Hasta</Label>
          <Input
            id={maxId}
            value={max}
            onChange={(e) => onMaxChange(e.target.value)}
            placeholder={maxPlaceholder}
            className="min-h-11"
            inputMode={inputMode}
            autoComplete="off"
            spellCheck={false}
            aria-describedby={tipId}
          />
        </div>
      </div>
    </fieldset>
  );
}

export function InventarioManager({
  categorias: categoriasInitial,
  productos: productosInitial,
}: {
  categorias: InventarioCategoriaRow[];
  productos: InventarioProductoRow[];
}) {
  const router = useRouter();
  const [categorias, setCategorias] = useState(categoriasInitial);
  const [productos, setProductos] = useState(productosInitial);
  const [catOpen, setCatOpen] = useState(false);
  const [prodOpen, setProdOpen] = useState(false);
  const [editingCat, setEditingCat] = useState<InventarioCategoriaRow | null>(
    null,
  );
  const [editingProd, setEditingProd] = useState<InventarioProductoRow | null>(
    null,
  );
  const [photoPreview, setPhotoPreview] = useState<{
    url: string;
    nombre: string;
  } | null>(null);
  const [deletingProd, setDeletingProd] =
    useState<InventarioProductoRow | null>(null);
  const [novedadesProd, setNovedadesProd] =
    useState<InventarioProductoRow | null>(null);
  const [trasladarProd, setTrasladarProd] =
    useState<InventarioProductoRow | null>(null);
  const [nombreQuery, setNombreQuery] = useState("");
  const [categoriaQuery, setCategoriaQuery] = useState("");
  const [filtrosOpen, setFiltrosOpen] = useState(false);
  const [numerosOpen, setNumerosOpen] = useState(false);
  const [categoriaFiltro, setCategoriaFiltro] = useState("all");
  const [ubicacionFiltro, setUbicacionFiltro] = useState("all");
  const [stockPreset, setStockPreset] = useState<StockPreset>("all");
  const [stockMin, setStockMin] = useState("");
  const [stockMax, setStockMax] = useState("");
  const [costoMin, setCostoMin] = useState("");
  const [costoMax, setCostoMax] = useState("");
  const [precioMin, setPrecioMin] = useState("");
  const [precioMax, setPrecioMax] = useState("");
  const [mostrarCostos, setMostrarCostos] = useState(false);
  const puedeCostos = usePermiso("inventario.costos");
  const costosVisibles = puedeCostos && mostrarCostos;
  const ubicacionesManejadas = useUbicacionesInventario();
  const [pending, startTransition] = useTransition();
  const refreshDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshingRef = useRef(false);
  const pendingRefreshRef = useRef(false);
  const fingerprintRef = useRef(
    inventarioFingerprint(categoriasInitial, productosInitial),
  );

  useEffect(() => {
    const next = inventarioFingerprint(categoriasInitial, productosInitial);
    if (next === fingerprintRef.current) return;
    fingerprintRef.current = next;
    setCategorias(categoriasInitial);
    setProductos(productosInitial);
  }, [categoriasInitial, productosInitial]);

  const applyInventarioData = useCallback(
    (data: {
      categorias: InventarioCategoriaRow[];
      productos: InventarioProductoRow[];
    }) => {
      const next = inventarioFingerprint(data.categorias, data.productos);
      if (next === fingerprintRef.current) return;
      fingerprintRef.current = next;
      setCategorias(data.categorias);
      setProductos(data.productos);
    },
    [],
  );

  const refreshInventarioLive = useCallback(
    (immediate = false) => {
      if (refreshDebounceRef.current) clearTimeout(refreshDebounceRef.current);

      const run = () => {
        if (refreshingRef.current) {
          pendingRefreshRef.current = true;
          return;
        }
        refreshingRef.current = true;
        void refreshInventarioData()
          .then(applyInventarioData)
          .catch(() => undefined)
          .finally(() => {
            refreshingRef.current = false;
            if (pendingRefreshRef.current) {
              pendingRefreshRef.current = false;
              run();
            }
          });
      };

      if (immediate) {
        run();
        return;
      }
      refreshDebounceRef.current = setTimeout(run, 300);
    },
    [applyInventarioData],
  );

  // Solo socket (Supabase Realtime): sin polling periódico.
  useEffect(() => {
    const supabase = createAnonClient();
    const channel = supabase
      .channel("inventario_live")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "inventario_productos" },
        () => refreshInventarioLive(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "inventario_categorias" },
        () => refreshInventarioLive(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "inventario_stock_ubicaciones" },
        () => refreshInventarioLive(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "inventario_traslados" },
        () => refreshInventarioLive(),
      );

    void channel.subscribe();

    return () => {
      if (refreshDebounceRef.current) clearTimeout(refreshDebounceRef.current);
      void supabase.removeChannel(channel);
    };
  }, [refreshInventarioLive]);

  const categoriasActivas = useMemo(
    () =>
      [...categorias]
        .filter((c) => c.activo)
        .sort((a, b) =>
          a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }),
        ),
    [categorias],
  );

  const categoriasFiltradas = useMemo(() => {
    const q = normalizeSearch(categoriaQuery.trim());
    const list = [...categorias].sort((a, b) =>
      a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }),
    );
    if (!q) return list;
    return list.filter(
      (c) =>
        normalizeSearch(c.nombre).includes(q) ||
        normalizeSearch(c.slug).includes(q),
    );
  }, [categorias, categoriaQuery]);

  const productosIndex = useMemo(
    () =>
      productos.map((producto) => ({
        producto,
        haystack: normalizeSearch(producto.nombre),
      })),
    [productos],
  );

  const filtrosAvanzadosActivos = useMemo(() => {
    let n = 0;
    if (categoriaFiltro !== "all") n += 1;
    if (ubicacionFiltro !== "all") n += 1;
    if (stockPreset !== "all") n += 1;
    if (stockMin.trim() || stockMax.trim()) n += 1;
    if (costoMin.trim() || costoMax.trim()) n += 1;
    if (precioMin.trim() || precioMax.trim()) n += 1;
    return n;
  }, [
    categoriaFiltro,
    ubicacionFiltro,
    stockPreset,
    stockMin,
    stockMax,
    costoMin,
    costoMax,
    precioMin,
    precioMax,
  ]);

  const hayFiltros =
    Boolean(nombreQuery.trim()) || filtrosAvanzadosActivos > 0;

  const { productosFiltrados, busquedaAproximada } = useMemo(() => {
    const q = normalizeSearch(nombreQuery.trim());
    const terms = q ? q.split(/\s+/).filter(Boolean) : [];
    const sMin = parseOptionalMiles(stockMin);
    const sMax = parseOptionalMiles(stockMax);
    const cMin = parseOptionalMiles(costoMin);
    const cMax = parseOptionalMiles(costoMax);
    const pMin = parseOptionalMiles(precioMin);
    const pMax = parseOptionalMiles(precioMax);
    const categoriaId =
      categoriaFiltro === "all" ? null : Number(categoriaFiltro);

    function matchesAdvanced(producto: InventarioProductoRow): boolean {
      if (categoriaId != null && producto.categoria_id !== categoriaId) {
        return false;
      }
      if (
        ubicacionFiltro !== "all" &&
        stockEnUbicacion(
          producto,
          ubicacionFiltro as InventarioUbicacion,
        ) <= 0
      ) {
        return false;
      }
      const stockEnPunto = stockManejable(producto, ubicacionesManejadas);
      if (stockPreset === "sin" && stockEnPunto !== 0) return false;
      if (stockPreset === "con" && stockEnPunto <= 0) return false;
      if (stockPreset === "bajo" && stockEnPunto > producto.stock_minimo) {
        return false;
      }
      if (!inInclusiveRange(stockEnPunto, sMin, sMax)) return false;
      if (!inInclusiveRange(producto.costo, cMin, cMax)) return false;
      if (!inInclusiveRange(producto.precio, pMin, pMax)) return false;
      return true;
    }

    const afterAdvanced = productosIndex.filter(({ producto }) =>
      matchesAdvanced(producto),
    );

    const exactos = afterAdvanced
      .filter(
        ({ haystack }) =>
          terms.length === 0 || terms.every((term) => haystack.includes(term)),
      )
      .map(({ producto }) => producto)
      .sort((a, b) =>
        a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }),
      );

    if (terms.length === 0 || exactos.length > 0) {
      return { productosFiltrados: exactos, busquedaAproximada: false };
    }

    const ranked = rankBySimilarity(
      nombreQuery.trim(),
      afterAdvanced,
      (row) => row.haystack,
      { threshold: 0.45, limit: 20 },
    );

    const aproximadosOrdered = [...ranked]
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.item.producto.nombre.localeCompare(
          b.item.producto.nombre,
          "es",
          { sensitivity: "base" },
        );
      })
      .map(({ item }) => item.producto);

    return {
      productosFiltrados: aproximadosOrdered,
      busquedaAproximada: aproximadosOrdered.length > 0,
    };
  }, [
    nombreQuery,
    productosIndex,
    categoriaFiltro,
    ubicacionFiltro,
    stockPreset,
    stockMin,
    stockMax,
    costoMin,
    costoMax,
    precioMin,
    precioMax,
    ubicacionesManejadas,
  ]);

  function clearFiltrosAvanzados() {
    setCategoriaFiltro("all");
    setUbicacionFiltro("all");
    setStockPreset("all");
    setStockMin("");
    setStockMax("");
    setCostoMin("");
    setCostoMax("");
    setPrecioMin("");
    setPrecioMax("");
    setNumerosOpen(false);
  }

  function clearTodosLosFiltros() {
    setNombreQuery("");
    clearFiltrosAvanzados();
  }

  const hayRangosNumericos =
    Boolean(stockMin.trim() || stockMax.trim()) ||
    Boolean(costoMin.trim() || costoMax.trim()) ||
    Boolean(precioMin.trim() || precioMax.trim());

  const filtrosActivosChips = useMemo(() => {
    const chips: { key: string; label: string; onClear: () => void }[] = [];
    if (nombreQuery.trim()) {
      chips.push({
        key: "nombre",
        label: `Nombre: ${nombreQuery.trim()}`,
        onClear: () => setNombreQuery(""),
      });
    }
    if (stockPreset !== "all") {
      const preset = STOCK_PRESETS.find((p) => p.value === stockPreset);
      chips.push({
        key: "stock",
        label: preset?.label ?? "Cantidad",
        onClear: () => setStockPreset("all"),
      });
    }
    if (categoriaFiltro !== "all") {
      const cat = categorias.find((c) => String(c.id) === categoriaFiltro);
      chips.push({
        key: "categoria",
        label: `Tipo: ${cat?.nombre ?? "categoría"}`,
        onClear: () => setCategoriaFiltro("all"),
      });
    }
    if (ubicacionFiltro !== "all") {
      chips.push({
        key: "ubicacion",
        label: `Lugar: ${labelUbicacion(ubicacionFiltro as InventarioUbicacion)}`,
        onClear: () => setUbicacionFiltro("all"),
      });
    }
    if (stockMin.trim() || stockMax.trim()) {
      chips.push({
        key: "stock-rango",
        label: `Unidades ${stockMin || "…"} a ${stockMax || "…"}`,
        onClear: () => {
          setStockMin("");
          setStockMax("");
        },
      });
    }
    if (costoMin.trim() || costoMax.trim()) {
      chips.push({
        key: "costo",
        label: `Costo ${costoMin || "…"} a ${costoMax || "…"}`,
        onClear: () => {
          setCostoMin("");
          setCostoMax("");
        },
      });
    }
    if (precioMin.trim() || precioMax.trim()) {
      chips.push({
        key: "precio",
        label: `Venta ${precioMin || "…"} a ${precioMax || "…"}`,
        onClear: () => {
          setPrecioMin("");
          setPrecioMax("");
        },
      });
    }
    return chips;
  }, [
    nombreQuery,
    stockPreset,
    categoriaFiltro,
    ubicacionFiltro,
    stockMin,
    stockMax,
    costoMin,
    costoMax,
    precioMin,
    precioMax,
    categorias,
  ]);

  const valorInventario = useMemo(() => {
    let costo = 0;
    let venta = 0;
    for (const p of productos) {
      const qty = stockManejable(p, ubicacionesManejadas);
      if (qty <= 0) continue;
      costo += qty * p.costo;
      venta += qty * p.precio;
    }
    return { costo, venta };
  }, [productos, ubicacionesManejadas]);

  function descargarExcel() {
    if (productos.length === 0) {
      toast.error("No hay productos para descargar.");
      return;
    }
    const xlsx = buildInventarioExcelXlsx(productos, categorias, {
      incluirCosto: costosVisibles,
    });
    downloadInventarioExcel(xlsx, inventarioExcelFilename());
    toast.success("Excel del inventario descargado.");
  }

  function openPhoto(p: InventarioProductoRow) {
    const img = getStoragePublicUrl(
      STORAGE_BUCKETS.inventarioImagenes,
      p.imagen_url,
    );
    if (!img) {
      toast.message("Este producto no tiene foto.");
      return;
    }
    setPhotoPreview({ url: img, nombre: p.nombre });
  }

  function toggleVerificado(productoId: number) {
    const current = productos.find((row) => row.id === productoId);
    const next = !current?.verificado;
    setProductos((list) => {
      const updated = list.map((row) =>
        row.id === productoId ? { ...row, verificado: next } : row,
      );
      fingerprintRef.current = inventarioFingerprint(categorias, updated);
      return updated;
    });
    void setProductoVerificado({
      productoId,
      verificado: next,
    }).then((res) => {
      if (res.ok) return;
      setProductos((list) => {
        const reverted = list.map((row) =>
          row.id === productoId ? { ...row, verificado: !next } : row,
        );
        fingerprintRef.current = inventarioFingerprint(categorias, reverted);
        return reverted;
      });
      toast.error(res.error);
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <div
        className="ml-auto text-right tabular-nums"
        aria-label="Valor total del inventario"
      >
        <p className="flex items-center justify-end gap-1 text-xs text-muted-foreground">
          <span>
            Costo{" "}
            <span className="font-medium text-foreground">
              {costosVisibles ? formatCop(valorInventario.costo) : "••••"}
            </span>
          </span>
          {puedeCostos ? (
          <button
            type="button"
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            aria-label={
              mostrarCostos
                ? "Ocultar costos del inventario"
                : "Mostrar costos del inventario"
            }
            aria-pressed={mostrarCostos}
            onClick={() => setMostrarCostos((v) => !v)}
          >
            {mostrarCostos ? (
              <EyeOff className="size-3.5" aria-hidden="true" />
            ) : (
              <Eye className="size-3.5" aria-hidden="true" />
            )}
          </button>
          ) : null}
        </p>
        <p className="text-xs text-muted-foreground">
          Venta{" "}
          <span className="font-medium text-foreground">
            {formatCop(valorInventario.venta)}
          </span>
        </p>
      </div>
      <Tabs defaultValue="productos">
        <TabsList className="w-full max-w-full overflow-x-auto">
          <TabsTrigger value="productos">Productos</TabsTrigger>
          <TabsTrigger value="categorias">Categorías</TabsTrigger>
        </TabsList>

        <TabsContent value="productos" className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1" role="search">
              <label htmlFor="inventario-buscar-nombre" className="sr-only">
                Buscar producto por nombre
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="inventario-buscar-nombre"
                value={nombreQuery}
                onChange={(e) => setNombreQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && nombreQuery) {
                    e.preventDefault();
                    setNombreQuery("");
                  }
                }}
                placeholder="Buscar por nombre…"
                className="min-h-11 pl-9 pr-9"
                inputMode="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                aria-describedby={
                  busquedaAproximada ? "inventario-buscar-status" : undefined
                }
              />
              {nombreQuery ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2"
                  aria-label="Borrar búsqueda"
                  onClick={() => setNombreQuery("")}
                >
                  <X aria-hidden="true" />
                </Button>
              ) : null}
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                onClick={descargarExcel}
              >
                <Download data-icon="inline-start" aria-hidden="true" />
                Excel
              </Button>
              <Button
                type="button"
                variant={filtrosOpen || filtrosAvanzadosActivos > 0 ? "default" : "outline"}
                className="min-h-11"
                aria-expanded={filtrosOpen}
                aria-controls="inventario-filtros-avanzados"
                onClick={() => setFiltrosOpen((open) => !open)}
              >
                <ListFilter data-icon="inline-start" aria-hidden="true" />
                {filtrosOpen ? "Ocultar filtros" : "Filtrar"}
                {filtrosAvanzadosActivos > 0 ? (
                  <Badge
                    variant="secondary"
                    className="ml-1 tabular-nums"
                  >
                    {filtrosAvanzadosActivos}
                    <span className="sr-only"> activos</span>
                  </Badge>
                ) : null}
              </Button>
              <Button
                className="min-h-11"
                onClick={() => {
                  setEditingProd(null);
                  setProdOpen(true);
                }}
              >
                <Plus data-icon="inline-start" aria-hidden="true" />
                Nuevo producto
              </Button>
            </div>
          </div>

          {filtrosActivosChips.length > 0 ? (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm text-muted-foreground">Estás viendo:</p>
                {filtrosActivosChips.map((chip) => (
                  <Button
                    key={chip.key}
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="min-h-11 max-w-full gap-1.5"
                    onClick={chip.onClear}
                    aria-label={`Quitar filtro ${chip.label}`}
                  >
                    <span className="truncate">{chip.label}</span>
                    <X className="size-3.5 shrink-0" aria-hidden="true" />
                  </Button>
                ))}
                {filtrosActivosChips.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-11"
                    onClick={clearTodosLosFiltros}
                  >
                    Quitar todo
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}

          <div
            id="inventario-filtros-avanzados"
            hidden={!filtrosOpen}
            className="flex flex-col gap-5 rounded-xl border border-border bg-background p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-foreground">
                  Mostrar solo…
                </h2>
                <p className="text-sm text-muted-foreground">
                  Elige una opción. Si no sabes, deja “Todos”.
                </p>
              </div>
              {filtrosAvanzadosActivos > 0 ? (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={clearFiltrosAvanzados}
                >
                  Quitar filtros
                </Button>
              ) : null}
            </div>

            <div className="flex flex-col gap-2">
              <p
                id="inventario-filtro-stock-label"
                className="text-sm font-medium text-foreground"
              >
                1. ¿Cuántos quedan?
              </p>
              <div
                role="group"
                aria-labelledby="inventario-filtro-stock-label"
                className="grid grid-cols-2 gap-2 sm:grid-cols-4"
              >
                {STOCK_PRESETS.map((preset) => {
                  const pressed = stockPreset === preset.value;
                  return (
                    <Button
                      key={preset.value}
                      type="button"
                      variant={pressed ? "default" : "outline"}
                      className="min-h-12 flex-col gap-0.5 px-2 py-2 text-sm whitespace-normal"
                      aria-pressed={pressed}
                      title={preset.hint}
                      onClick={() => setStockPreset(preset.value)}
                    >
                      <span>{preset.label}</span>
                    </Button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label
                  htmlFor="inventario-filtro-categoria"
                  className="text-sm font-medium text-foreground"
                >
                  2. ¿Qué tipo de producto?
                </Label>
                <TouchSelect
                  id="inventario-filtro-categoria"
                  aria-label="Qué tipo de producto"
                  value={categoriaFiltro}
                  onChange={setCategoriaFiltro}
                  options={[
                    { value: "all", label: "Todos los tipos" },
                    ...categoriasActivas.map((c) => ({
                      value: String(c.id),
                      label: c.nombre,
                    })),
                  ]}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label
                  htmlFor="inventario-filtro-ubicacion"
                  className="text-sm font-medium text-foreground"
                >
                  3. ¿Dónde está?
                </Label>
                <TouchSelect
                  id="inventario-filtro-ubicacion"
                  aria-label="Dónde está el producto"
                  value={ubicacionFiltro}
                  onChange={setUbicacionFiltro}
                  options={[
                    { value: "all", label: "En cualquier lugar" },
                    ...INVENTARIO_UBICACIONES.map((u) => ({
                      value: u,
                      label: labelUbicacion(u),
                    })),
                  ]}
                />
              </div>
            </div>

            <div className="flex flex-col gap-3 border-t border-border pt-4">
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 justify-between px-0 hover:bg-transparent"
                aria-expanded={numerosOpen}
                aria-controls="inventario-filtros-numeros"
                onClick={() => setNumerosOpen((open) => !open)}
              >
                <span className="text-left text-sm font-medium">
                  {numerosOpen
                    ? "Ocultar cantidad y precios"
                    : "También filtrar por cantidad o precios"}
                  {hayRangosNumericos && !numerosOpen ? (
                    <span className="ml-1 text-muted-foreground">(activos)</span>
                  ) : null}
                </span>
                <ChevronDown
                  className={`size-4 shrink-0 transition-transform ${
                    numerosOpen ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </Button>

              <div
                id="inventario-filtros-numeros"
                hidden={!numerosOpen}
                className="flex flex-col gap-3"
              >
                <p className="text-sm text-muted-foreground">
                  Solo si lo necesitas. Si no, déjalos vacíos.
                </p>
                <SimpleRangeRow
                  idPrefix="inventario-filtro-cantidad"
                  question="¿Cuántas unidades?"
                  tip="Ejemplo: desde 1 hasta 5"
                  min={stockMin}
                  max={stockMax}
                  onMinChange={(v) => setStockMin(v.replace(/\D/g, ""))}
                  onMaxChange={(v) => setStockMax(v.replace(/\D/g, ""))}
                  minPlaceholder="Ej. 1"
                  maxPlaceholder="Ej. 5"
                />
                <SimpleRangeRow
                  idPrefix="inventario-filtro-costo"
                  question="¿Cuánto te costó?"
                  tip="En pesos. Déjalos vacíos si no importa."
                  min={costoMin}
                  max={costoMax}
                  onMinChange={(v) => setCostoMin(formatMilesInput(v))}
                  onMaxChange={(v) => setCostoMax(formatMilesInput(v))}
                  inputMode="decimal"
                  minPlaceholder="Ej. 10.000"
                  maxPlaceholder="Ej. 50.000"
                />
                <SimpleRangeRow
                  idPrefix="inventario-filtro-precio"
                  question="¿A cuánto lo vendes?"
                  tip="En pesos. Déjalos vacíos si no importa."
                  min={precioMin}
                  max={precioMax}
                  onMinChange={(v) => setPrecioMin(formatMilesInput(v))}
                  onMaxChange={(v) => setPrecioMax(formatMilesInput(v))}
                  inputMode="decimal"
                  minPlaceholder="Ej. 20.000"
                  maxPlaceholder="Ej. 80.000"
                />
              </div>
            </div>
          </div>

          <p
            id="inventario-buscar-status"
            className="text-sm text-muted-foreground"
            role="status"
          >
            {busquedaAproximada
              ? `No hay coincidencia exacta. Mostrando ${productosFiltrados.length} productos parecidos`
              : hayFiltros
                ? `Quedan ${productosFiltrados.length} de ${productos.length} productos`
                : `${productos.length} productos`}
          </p>
          {busquedaAproximada ? (
            <p className="text-sm text-muted-foreground">
              Parecidos a lo que escribiste. Si no es el producto, prueba otra
              palabra o{" "}
              <button
                type="button"
                className="font-medium text-foreground underline underline-offset-2 focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                onClick={clearTodosLosFiltros}
              >
                quita los filtros
              </button>
              .
            </p>
          ) : null}
          {productos.length === 0 ? (
            <Empty className="border border-dashed border-border">
              <EmptyHeader>
                <EmptyTitle>Inventario vacío</EmptyTitle>
                <EmptyDescription>
                  Aún no hay productos. Crea el primero con Nuevo producto.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : productosFiltrados.length === 0 ? (
            <Empty className="border border-dashed border-border">
              <EmptyHeader>
                <EmptyTitle>No aparece nada</EmptyTitle>
                <EmptyDescription>
                  Con lo que elegiste no hay productos.{" "}
                  <button
                    type="button"
                    className="font-medium text-foreground underline underline-offset-2 focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                    onClick={clearTodosLosFiltros}
                  >
                    Quitar todos los filtros
                  </button>
                  .
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="flex flex-col gap-4">
              {productosFiltrados.map((p) => (
                <li key={p.id}>
                  <ProductoInventarioCard
                    product={p}
                    categoriaNombre={
                      categorias.find((c) => c.id === p.categoria_id)?.nombre
                    }
                    mostrarCosto={costosVisibles}
                    onToggleMostrarCosto={() =>
                      setMostrarCostos((v) => !v)
                    }
                    onEdit={() => {
                      setEditingProd(p);
                      setProdOpen(true);
                    }}
                    onDelete={() => setDeletingProd(p)}
                    onNovedades={() => setNovedadesProd(p)}
                    onTrasladar={() => setTrasladarProd(p)}
                    onPhoto={() => openPhoto(p)}
                    onToggleVerificado={() => toggleVerificado(p.id)}
                  />
                </li>
              ))}
            </ul>
          )}
        </TabsContent>

        <TabsContent value="categorias" className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1" role="search">
              <label htmlFor="inventario-buscar-categoria" className="sr-only">
                Buscar categoría por nombre
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="inventario-buscar-categoria"
                value={categoriaQuery}
                onChange={(e) => setCategoriaQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && categoriaQuery) {
                    e.preventDefault();
                    setCategoriaQuery("");
                  }
                }}
                placeholder="Buscar categoría…"
                className="min-h-11 pl-9 pr-9"
                inputMode="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
              />
              {categoriaQuery ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2"
                  aria-label="Borrar búsqueda"
                  onClick={() => setCategoriaQuery("")}
                >
                  <X aria-hidden="true" />
                </Button>
              ) : null}
            </div>
            <Button
              className="min-h-11 shrink-0"
              onClick={() => {
                setEditingCat(null);
                setCatOpen(true);
              }}
            >
              <Plus data-icon="inline-start" />
              Nueva categoría
            </Button>
          </div>

          {categoriasFiltradas.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>
                  {categoriaQuery.trim()
                    ? "Sin categorías con ese nombre"
                    : "Aún no hay categorías"}
                </EmptyTitle>
                <EmptyDescription>
                  {categoriaQuery.trim()
                    ? "Prueba otro término o borra la búsqueda."
                    : "Crea la primera con Nueva categoría."}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <>
          <div className="hidden overflow-x-auto rounded-lg border border-border lg:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nombre</TableHead>
                  <TableHead>Slug</TableHead>
                  <TableHead>Orden</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead className="w-24" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {categoriasFiltradas.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium">{c.nombre}</TableCell>
                    <TableCell>{c.slug}</TableCell>
                    <TableCell>{c.orden}</TableCell>
                    <TableCell>
                      <Badge variant={c.activo ? "outline" : "secondary"}>
                        {c.activo ? "Activa" : "Inactiva"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Editar categoría ${c.nombre}`}
                          onClick={() => {
                            setEditingCat(c);
                            setCatOpen(true);
                          }}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Eliminar categoría ${c.nombre}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent className="bg-background">
                            <AlertDialogHeader>
                              <AlertDialogTitle>
                                ¿Eliminar categoría?
                              </AlertDialogTitle>
                              <AlertDialogDescription>
                                {c.nombre}
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancelar</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() =>
                                  startTransition(async () => {
                                    try {
                                      await deleteCategoria(c.id);
                                      toast.success("Categoría eliminada.");
                                      refreshInventarioLive(true);
                                      router.refresh();
                                    } catch (e) {
                                      toast.error(
                                        e instanceof Error
                                          ? e.message
                                          : "No se pudo eliminar.",
                                      );
                                    }
                                  })
                                }
                              >
                                Eliminar
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-col gap-3 lg:hidden">
            {categoriasFiltradas.map((c) => (
              <div
                key={c.id}
                className="rounded-lg border border-border p-4 text-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium">{c.nombre}</p>
                  <Badge variant={c.activo ? "outline" : "secondary"}>
                    {c.activo ? "Activa" : "Inactiva"}
                  </Badge>
                </div>
                <dl className="mt-3 flex flex-col gap-1.5">
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Slug</dt>
                    <dd>{c.slug}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Orden</dt>
                    <dd>{c.orden}</dd>
                  </div>
                </dl>
                <div className="mt-3 flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1"
                    onClick={() => {
                      setEditingCat(c);
                      setCatOpen(true);
                    }}
                  >
                    <Pencil className="mr-1 h-4 w-4" />
                    Editar
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="outline" size="sm" className="flex-1">
                        <Trash2 className="mr-1 h-4 w-4" />
                        Eliminar
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent className="bg-background">
                      <AlertDialogHeader>
                        <AlertDialogTitle>¿Eliminar categoría?</AlertDialogTitle>
                        <AlertDialogDescription>
                          {c.nombre}
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancelar</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={() =>
                            startTransition(async () => {
                              try {
                                await deleteCategoria(c.id);
                                toast.success("Categoría eliminada.");
                                refreshInventarioLive(true);
                                router.refresh();
                              } catch (e) {
                                toast.error(
                                  e instanceof Error
                                    ? e.message
                                    : "No se pudo eliminar.",
                                );
                              }
                            })
                          }
                        >
                          Eliminar
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>
            ))}
          </div>
            </>
          )}
        </TabsContent>

        <CategoriaDialog
          open={catOpen}
          onOpenChange={setCatOpen}
          editing={editingCat}
          pending={pending}
          onSave={(form) =>
            startTransition(async () => {
              try {
                await saveCategoria(form);
                toast.success(
                  editingCat ? "Categoría actualizada." : "Categoría creada.",
                );
                refreshInventarioLive(true);
                router.refresh();
                setCatOpen(false);
              } catch (e) {
                toast.error(
                  e instanceof Error ? e.message : "Error al guardar.",
                );
              }
            })
          }
        />

        <ProductoDialog
          open={prodOpen}
          onOpenChange={setProdOpen}
          editing={editingProd}
          categorias={categorias}
          productos={productos}
          ubicacionesManejadas={ubicacionesManejadas}
          pending={pending}
          onSave={(form) =>
            new Promise((resolve) => {
              startTransition(async () => {
                let imagenSubida: string | null = null;
                try {
                  let imagenUrl = form.imagenUrl;
                  if (form.imageFile) {
                    imagenUrl = await uploadImageFile(
                      STORAGE_BUCKETS.inventarioImagenes,
                      productoUploadFolder(form.sku, form.nombre),
                      form.imageFile,
                    );
                    imagenSubida = imagenUrl;
                  }
                  const result = await saveProducto({ ...form, imagenUrl });
                  if (!result.ok) {
                    // No dejar la foto huérfana en el bucket si el guardado falló.
                    if (imagenSubida) {
                      void descartarImagenProducto({ path: imagenSubida });
                      imagenSubida = null;
                    }
                    toast.error(result.error);
                    resolve({
                      ok: false,
                      error: result.error,
                      campo: result.campo,
                    });
                    return;
                  }
                  toast.success(
                    editingProd
                      ? "Producto actualizado."
                      : `Producto creado · SKU ${result.sku}`,
                  );
                  refreshInventarioLive(true);
                  router.refresh();
                  setProdOpen(false);
                  resolve({ ok: true });
                } catch (e) {
                  if (imagenSubida) {
                    void descartarImagenProducto({ path: imagenSubida });
                  }
                  const mensaje =
                    e instanceof Error ? e.message : "Error al guardar.";
                  toast.error(mensaje);
                  resolve({ ok: false, error: mensaje });
                }
              });
            })
          }
        />

        <Dialog
          open={!!photoPreview}
          onOpenChange={(open) => {
            if (!open) setPhotoPreview(null);
          }}
        >
          <DialogContent className="max-w-lg bg-background">
            <DialogHeader>
              <DialogTitle>{photoPreview?.nombre ?? "Foto"}</DialogTitle>
              <DialogDescription>Vista de la foto del producto</DialogDescription>
            </DialogHeader>
            {photoPreview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={photoPreview.url}
                alt={`Foto de ${photoPreview.nombre}`}
                className="max-h-[70vh] w-full rounded object-contain"
              />
            ) : null}
          </DialogContent>
        </Dialog>

        <DeleteProductoDialog
          product={deletingProd}
          open={!!deletingProd}
          pending={pending}
          onOpenChange={(open) => {
            if (!open) setDeletingProd(null);
          }}
          onConfirm={(form) =>
            startTransition(async () => {
              try {
                await deleteProducto(form);
                toast.success("Producto eliminado.");
                setDeletingProd(null);
                refreshInventarioLive(true);
                router.refresh();
              } catch (e) {
                toast.error(
                  e instanceof Error ? e.message : "No se pudo eliminar.",
                );
              }
            })
          }
        />

        <ProductoNovedadesDialog
          product={novedadesProd}
          open={!!novedadesProd}
          onOpenChange={(open) => {
            if (!open) setNovedadesProd(null);
          }}
        />

        <ProductoTrasladarDialog
          product={trasladarProd}
          open={!!trasladarProd}
          onOpenChange={(open) => {
            if (!open) setTrasladarProd(null);
          }}
          onDone={() => {
            refreshInventarioLive(true);
            router.refresh();
          }}
        />
      </Tabs>
    </div>
  );
}

function slugFromNombre(nombre: string): string {
  return nombre
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function DeleteProductoDialog({
  product,
  open,
  pending,
  onOpenChange,
  onConfirm,
}: {
  product: InventarioProductoRow | null;
  open: boolean;
  pending: boolean;
  onOpenChange: (v: boolean) => void;
  onConfirm: (form: {
    id: number;
    eliminadoPor: string;
    motivoEliminacion: string;
  }) => void;
}) {
  const formId = useId();
  const porId = `${formId}-eliminado-por`;
  const motivoId = `${formId}-motivo`;
  const [eliminadoPor, setEliminadoPor] = useState("");
  const [motivo, setMotivo] = useState("");
  const [errors, setErrors] = useState<{
    eliminadoPor?: string;
    motivo?: string;
  }>({});
  // Reinicio durante el render: evita setState dentro de useEffect.
  const [abiertoPara, setAbiertoPara] = useState<number | null>(null);
  if (open && abiertoPara !== product?.id) {
    setAbiertoPara(product?.id ?? null);
    setEliminadoPor(leerClaveRecordada() ?? "");
    setMotivo("");
    setErrors({});
  } else if (!open && abiertoPara !== null) {
    setAbiertoPara(null);
  }

  function handleSubmit() {
    if (!product) return;
    const next: { eliminadoPor?: string; motivo?: string } = {};
    const autor = resolveInventarioEditorCodigo(eliminadoPor);
    if (!eliminadoPor.trim()) {
      next.eliminadoPor = "Escribe tu clave.";
    } else if (!autor) {
      next.eliminadoPor = "Esa clave no es válida.";
    }
    if (!motivo.trim()) {
      next.motivo = "Explica por qué lo eliminas.";
    }
    setErrors(next);
    if (Object.keys(next).length > 0) {
      if (next.eliminadoPor) document.getElementById(porId)?.focus();
      else document.getElementById(motivoId)?.focus();
      return;
    }
    if (autor) guardarClaveRecordada(eliminadoPor);
    onConfirm({
      id: product.id,
      eliminadoPor: eliminadoPor.trim(),
      motivoEliminacion: motivo.trim(),
    });
  }

  const autorResuelto = resolveInventarioEditorCodigo(eliminadoPor);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-background sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Eliminar producto</DialogTitle>
          <DialogDescription>
            {product
              ? `Vas a eliminar “${product.nombre}”. Indica tu clave y por qué.`
              : "Indica tu clave y por qué."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="flex flex-col gap-2">
            <Field
              id={porId}
              label="Tu clave"
              value={eliminadoPor}
              onChange={(v) => {
                setEliminadoPor(v);
                if (errors.eliminadoPor) {
                  setErrors((prev) => {
                    const next = { ...prev };
                    delete next.eliminadoPor;
                    return next;
                  });
                }
              }}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Ej. 0929"
              error={errors.eliminadoPor}
            />
            {autorResuelto && !errors.eliminadoPor ? (
              <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <span>Firmas como {autorResuelto}.</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 px-2"
                  onClick={() => {
                    olvidarClaveRecordada();
                    setEliminadoPor("");
                    queueMicrotask(() => document.getElementById(porId)?.focus());
                  }}
                >
                  Usar otra clave
                </Button>
              </div>
            ) : null}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={motivoId}>Por qué lo eliminas</Label>
            <Textarea
              id={motivoId}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              aria-invalid={!!errors.motivo}
              aria-describedby={
                errors.motivo ? `${motivoId}-error` : undefined
              }
              className="min-h-20 touch-manipulation text-base md:text-sm"
            />
            {errors.motivo ? (
              <p
                id={`${motivoId}-error`}
                className="text-sm text-destructive"
                role="alert"
              >
                {errors.motivo}
              </p>
            ) : null}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={handleSubmit}
          >
            Eliminar producto
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CategoriaDialog({
  open,
  onOpenChange,
  editing,
  pending,
  onSave,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  editing: InventarioCategoriaRow | null;
  pending: boolean;
  onSave: (form: {
    id?: number;
    nombre: string;
    slug: string;
    descripcion: string;
    activo: boolean;
    orden?: number;
  }) => void;
}) {
  const formId = useId();
  const nombreId = `${formId}-nombre`;
  const slugId = `${formId}-slug`;
  const descId = `${formId}-desc`;
  const activoId = `${formId}-activo`;

  const [nombre, setNombre] = useState("");
  const [slug, setSlug] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [activo, setActivo] = useState(true);
  const [slugTouched, setSlugTouched] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [errors, setErrors] = useState<{ nombre?: string; slug?: string }>({});

  // Reinicio durante el render al abrir: evita setState dentro de useEffect.
  const [abiertaPara, setAbiertaPara] = useState<number | "nueva" | null>(null);
  const claveApertura = editing?.id ?? "nueva";
  if (open && abiertaPara !== claveApertura) {
    setAbiertaPara(claveApertura);
    setNombre(editing?.nombre ?? "");
    setSlug(editing?.slug ?? "");
    setDescripcion(editing?.descripcion ?? "");
    setActivo(editing?.activo ?? true);
    setSlugTouched(!!editing?.slug);
    setMoreOpen(false);
    setErrors({});
  } else if (!open && abiertaPara !== null) {
    setAbiertaPara(null);
  }

  function handleNombreChange(value: string) {
    setNombre(value);
    if (!slugTouched) {
      setSlug(slugFromNombre(value));
    }
  }

  function focusField(id: string) {
    document.getElementById(id)?.focus();
  }

  function handleSubmit() {
    const next: { nombre?: string; slug?: string } = {};
    if (!nombre.trim()) {
      next.nombre = "Escribe el nombre de la categoría.";
    }
    const resolvedSlug = slug.trim() || slugFromNombre(nombre);
    if (!resolvedSlug) {
      next.slug = "El código se genera del nombre; revísalo en Más opciones.";
    }
    setErrors(next);
    if (Object.keys(next).length > 0) {
      if (next.nombre) focusField(nombreId);
      else if (next.slug) {
        setMoreOpen(true);
        queueMicrotask(() => focusField(slugId));
      }
      return;
    }

    onSave({
      id: editing?.id,
      nombre,
      slug: resolvedSlug,
      descripcion,
      activo,
      ...(editing ? { orden: editing.orden } : {}),
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-background">
        <DialogHeader>
          <DialogTitle>
            {editing ? "Editar categoría" : "Nueva categoría"}
          </DialogTitle>
          <DialogDescription>
            Ponle un nombre a la categoría.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Field
            id={nombreId}
            label="Nombre"
            value={nombre}
            onChange={handleNombreChange}
            error={errors.nombre}
          />

          <div>
            <Button
              type="button"
              variant="ghost"
              className="h-auto w-full justify-between px-0 py-2 font-medium"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
            >
              Más opciones
              <ChevronDown
                className={`h-4 w-4 transition-transform ${moreOpen ? "rotate-180" : ""}`}
              />
            </Button>
            {moreOpen ? (
              <div className="mt-2 grid gap-4">
                <Field
                  id={slugId}
                  label="Código (slug)"
                  value={slug}
                  onChange={(v) => {
                    setSlugTouched(true);
                    setSlug(v);
                  }}
                  error={errors.slug}
                />
                <div className="flex flex-col gap-2">
                  <Label htmlFor={descId}>Descripción</Label>
                  <Textarea
                    id={descId}
                    value={descripcion}
                    onChange={(e) => setDescripcion(e.target.value)}
                    className="min-h-24 touch-manipulation text-base md:text-sm"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id={activoId}
                    checked={activo}
                    onCheckedChange={setActivo}
                  />
                  <Label htmlFor={activoId}>Categoría activa</Label>
                </div>
              </div>
            ) : null}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            className="bg-primary text-primary-foreground hover:bg-primary/80"
            disabled={pending}
            onClick={handleSubmit}
          >
            Guardar categoría
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type ProductoFormErrors = {
  nombre?: string;
  stockSoluciones?: string;
  stockBera?: string;
  stockBodega?: string;
  costo?: string;
  precio?: string;
  gaveta?: string;
  categoriaId?: string;
  sku?: string;
  stockMinimo?: string;
  editadoPor?: string;
  motivoEdicion?: string;
};

function ProductoDialog({
  open,
  onOpenChange,
  editing,
  categorias,
  productos,
  ubicacionesManejadas,
  pending,
  onSave,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  editing: InventarioProductoRow | null;
  categorias: InventarioCategoriaRow[];
  productos: InventarioProductoRow[];
  ubicacionesManejadas: InventarioUbicacion[];
  pending: boolean;
  onSave: (form: {
    id?: number;
    categoriaId: number;
    sku: string;
    nombre: string;
    descripcion: string;
    precio: number;
    costo: number;
    stockSoluciones: number;
    stockBera: number;
    stockBodega: number;
    stockMinimo: number;
    gaveta?: string;
    editadoPor?: string;
    motivoEdicion?: string;
    imagenUrl: string;
    imageFile: File | null;
    compatibleModelos: string[];
    activo: boolean;
  }) => Promise<{ ok: boolean; error?: string; campo?: string }>;
}) {
  const formId = useId();
  const isEditing = editing != null;

  const categoriasOrdenadas = useMemo(
    () =>
      [...categorias].sort((a, b) =>
        a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }),
      ),
    [categorias],
  );

  const otrosProductos = useMemo(
    () =>
      editing ? productos.filter((p) => p.id !== editing.id) : productos,
    [productos, editing],
  );

  const [categoriaId, setCategoriaId] = useState("");
  const [sku, setSku] = useState("");
  const [migrarSku, setMigrarSku] = useState(false);
  const [skuManual, setSkuManual] = useState(false);
  const [nombre, setNombre] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [precio, setPrecio] = useState("");
  const [costo, setCosto] = useState("");
  const [stockSoluciones, setStockSoluciones] = useState("0");
  const [stockBera, setStockBera] = useState("0");
  const [stockBodega, setStockBodega] = useState("0");
  const [stockMinimo, setStockMinimo] = useState("0");
  const [gaveta, setGaveta] = useState("");
  const [editadoPor, setEditadoPor] = useState("");
  const [motivoEdicion, setMotivoEdicion] = useState("");
  const [imagenUrl, setImagenUrl] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [modelos, setModelos] = useState("");
  const [activo, setActivo] = useState(true);
  const [moreOpen, setMoreOpen] = useState(false);
  const [errors, setErrors] = useState<ProductoFormErrors>({});
  const [intentoGuardar, setIntentoGuardar] = useState(false);

  const nombreId = `${formId}-nombre`;
  const stockSolucionesId = `${formId}-stock-soluciones`;
  const stockBeraId = `${formId}-stock-bera`;
  const stockBodegaId = `${formId}-stock-bodega`;
  const costoId = `${formId}-costo`;
  const precioId = `${formId}-precio`;
  const skuId = `${formId}-sku`;
  const gavetaId = `${formId}-gaveta`;
  const categoriaFieldId = `${formId}-categoria`;
  const editadoPorId = `${formId}-editado-por`;
  const motivoEdicionId = `${formId}-motivo-edicion`;

  const skuSugerido = useMemo(() => {
    // Solo orientativo: el servidor asigna el libre real, contando eliminados.
    try {
      return nextSkuCincoCifras(productos.map((p) => p.sku));
    } catch {
      return "";
    }
  }, [productos]);

  function focusField(id: string) {
    document.getElementById(id)?.focus();
  }

  function parseStockField(raw: string): number | null {
    if (raw.trim() === "") return null;
    const n = Number(raw.replace(/\D/g, ""));
    return Number.isFinite(n) && n >= 0 ? n : null;
  }

  function load() {
    setCategoriaId(
      String(editing?.categoria_id ?? categoriasOrdenadas[0]?.id ?? ""),
    );
    const skuGuardado = editing?.sku?.trim() ?? "";
    if (editing && skuGuardado && !isSkuCincoCifras(skuGuardado)) {
      // SKU viejo (alfabético): el servidor asigna uno libre de 5 cifras.
      setMigrarSku(true);
      setSku("");
    } else {
      setMigrarSku(false);
      setSku(skuGuardado);
    }
    setSkuManual(false);
    setNombre(editing?.nombre ?? "");
    setDescripcion(editing?.descripcion ?? "");
    setPrecio(editing ? formatMilesFromNumber(editing.precio) : "");
    setCosto(editing ? formatMilesFromNumber(editing.costo ?? 0) : "");
    if (editing) {
      const stocks = normalizeProductoStocks(editing);
      setStockSoluciones(
        String(stocks.find((s) => s.ubicacion === "Soluciones")?.cantidad ?? 0),
      );
      setStockBera(
        String(stocks.find((s) => s.ubicacion === "Bera")?.cantidad ?? 0),
      );
      setStockBodega(
        String(stocks.find((s) => s.ubicacion === "Bodega")?.cantidad ?? 0),
      );
      setGaveta(
        stocks.find((s) => s.ubicacion === "Bodega")?.gaveta ??
          editing.gaveta ??
          "",
      );
    } else {
      setStockSoluciones("0");
      setStockBera("0");
      setStockBodega("0");
      setGaveta("");
    }
    setStockMinimo(String(editing?.stock_minimo ?? 0));
    setEditadoPor(leerClaveRecordada() ?? "");
    setMotivoEdicion("");
    setImagenUrl(editing?.imagen_url ?? "");
    setImageFile(null);
    setModelos((editing?.compatible_modelos ?? []).join(", "));
    setActivo(editing?.activo ?? true);
    setMoreOpen(false);
    setErrors({});
    setIntentoGuardar(false);
  }

  const [abiertoParaProd, setAbiertoParaProd] = useState<
    number | "nuevo" | null
  >(null);
  const claveAperturaProd = editing?.id ?? "nuevo";
  if (open && abiertoParaProd !== claveAperturaProd) {
    setAbiertoParaProd(claveAperturaProd);
    load();
  } else if (!open && abiertoParaProd !== null) {
    setAbiertoParaProd(null);
  }

  const nombreExactoExistente = useMemo(() => {
    const key = normalizeSearch(nombre.trim());
    if (!key) return null;
    return (
      otrosProductos.find((p) => normalizeSearch(p.nombre) === key) ?? null
    );
  }, [nombre, otrosProductos]);

  const skuExistente = useMemo(() => {
    if (!skuManual || !sku.trim()) return null;
    return (
      otrosProductos.find(
        (p) => p.sku.trim().toUpperCase() === sku.trim().toUpperCase(),
      ) ?? null
    );
  }, [sku, skuManual, otrosProductos]);

  const nombreSugerencias = useMemo(() => {
    const q = nombre.trim();
    if (q.length < 2) return [];
    return rankBySimilarity(q, otrosProductos, (p) => p.nombre, {
      threshold: 0.4,
      limit: 6,
    }).map((r) => r.item);
  }, [nombre, otrosProductos]);

  // En edición se avisa del nombre repetido pero no se bloquea: hay productos
  // históricos ya duplicados que deben poder corregirse.
  const nombreBloqueado = !isEditing && nombreExactoExistente != null;

  function handleNombreChange(value: string) {
    setNombre(value);
    if (errors.nombre) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next.nombre;
        return next;
      });
    }
  }

  function validate(): ProductoFormErrors {
    const next: ProductoFormErrors = {};
    if (!nombre.trim()) next.nombre = "Escribe el nombre del producto.";
    else if (nombreBloqueado && nombreExactoExistente) {
      next.nombre = `Ya existe «${nombreExactoExistente.nombre}». Usa otro nombre.`;
    }
    if (
      ubicacionesManejadas.includes("Soluciones") &&
      parseStockField(stockSoluciones) == null
    ) {
      next.stockSoluciones = "Indica unidades en Soluciones Pinilla (0 o más).";
    }
    if (
      ubicacionesManejadas.includes("Bera") &&
      parseStockField(stockBera) == null
    ) {
      next.stockBera = "Indica unidades en Bera (0 o más).";
    }
    if (ubicacionesManejadas.includes("Bodega")) {
      const bodegaNum = parseStockField(stockBodega);
      if (bodegaNum == null) {
        next.stockBodega = "Indica unidades en Bodega (0 o más).";
      } else if (bodegaNum > 0 && !gaveta.trim()) {
        next.gaveta = "Indica la gaveta o el estante en Bodega.";
      }
    }
    const costoNum = parseMilesInput(costo);
    if (costo.trim() === "" || !Number.isFinite(costoNum) || costoNum < 0) {
      next.costo = "Indica cuánto te costó (0 o más).";
    }
    const precioNum = parseMilesInput(precio);
    if (precio.trim() === "" || !Number.isFinite(precioNum) || precioNum < 0) {
      next.precio = "Indica a cuánto lo vendes (0 o más).";
    }
    const minimoNum = parseEnteroNoNegativo(stockMinimo);
    if (!Number.isFinite(minimoNum)) {
      next.stockMinimo = "Solo números enteros (0 o más).";
    }
    if (!categoriaId) next.categoriaId = "Elige una categoría.";
    if (isEditing) {
      const autor = resolveInventarioEditorCodigo(editadoPor);
      if (!editadoPor.trim()) {
        next.editadoPor = "Escribe tu clave.";
      } else if (!autor) {
        next.editadoPor = "Esa clave no es válida.";
      }
      if (!motivoEdicion.trim()) {
        next.motivoEdicion = "Explica por qué editas este producto.";
      }
    }
    if (isEditing && !migrarSku) {
      if (!isSkuCincoCifras(sku)) {
        next.sku = "El SKU debe ser un número único de 5 cifras.";
      } else if (skuExistente) {
        next.sku = `Ese SKU ya lo tiene «${skuExistente.nombre}».`;
      }
    } else if (migrarSku) {
      // SKU viejo: vacío = el servidor asigna el siguiente libre.
      if (sku.trim() && !isSkuCincoCifras(sku)) {
        next.sku = "El SKU debe ser un número único de 5 cifras.";
      } else if (skuExistente) {
        next.sku = `Ese SKU ya lo tiene «${skuExistente.nombre}».`;
      }
    } else if (skuManual) {
      if (!isSkuCincoCifras(sku)) {
        next.sku = "El SKU debe ser un número único de 5 cifras.";
      } else if (skuExistente) {
        next.sku = `Ese SKU ya lo tiene «${skuExistente.nombre}».`;
      }
    } else if (!skuSugerido) {
      next.sku = "No quedan SKU de 5 cifras disponibles.";
    }
    return next;
  }

  /** Lleva el foco al primer campo con error, abriendo Más opciones si hace falta. */
  function focusPrimerError(next: ProductoFormErrors) {
    if (next.editadoPor) focusField(editadoPorId);
    else if (next.motivoEdicion) focusField(motivoEdicionId);
    else if (next.nombre) focusField(nombreId);
    else if (next.stockSoluciones) focusField(stockSolucionesId);
    else if (next.stockBera) focusField(stockBeraId);
    else if (next.stockBodega) focusField(stockBodegaId);
    else if (next.costo) focusField(costoId);
    else if (next.precio) focusField(precioId);
    else if (next.gaveta) focusField(gavetaId);
    else if (next.categoriaId) focusField(categoriaFieldId);
    else if (next.stockMinimo) {
      setMoreOpen(true);
      queueMicrotask(() => focusField(`${formId}-minimo`));
    } else if (next.sku) {
      setMoreOpen(true);
      queueMicrotask(() => focusField(skuId));
    }
  }

  /** Texto corto de cada campo para el resumen del footer. */
  const ETIQUETA_CAMPO: Record<keyof ProductoFormErrors, string> = {
    nombre: "el nombre",
    stockSoluciones: "las unidades en Soluciones Pinilla",
    stockBera: "las unidades en Bera",
    stockBodega: "las unidades en Bodega",
    costo: "cuánto te costó",
    precio: "a cuánto lo vendes",
    gaveta: "la gaveta o estante",
    categoriaId: "la categoría",
    sku: "el SKU",
    stockMinimo: "el aviso de pocas unidades",
    editadoPor: "tu clave",
    motivoEdicion: "por qué lo editas",
  };

  function handleSubmit() {
    setIntentoGuardar(true);
    const next = validate();
    setErrors(next);
    const faltantes = (Object.keys(next) as (keyof ProductoFormErrors)[]).map(
      (campo) => ETIQUETA_CAMPO[campo],
    );
    if (faltantes.length > 0) {
      focusPrimerError(next);
      return;
    }

    const autorValido = resolveInventarioEditorCodigo(editadoPor);
    if (isEditing && autorValido) guardarClaveRecordada(editadoPor);

    // Editar con SKU viejo: vacío → el servidor asigna el siguiente libre.
    const resolvedSku = migrarSku
      ? sku.trim()
      : isEditing || skuManual
        ? sku.trim()
        : "";
    const bodegaQty = ubicacionesManejadas.includes("Bodega")
      ? (parseStockField(stockBodega) ?? 0)
      : 0;
    const minimoNum = parseEnteroNoNegativo(stockMinimo);
    void Promise.resolve(
      onSave({
        id: editing?.id,
        categoriaId: Number(categoriaId),
        sku: resolvedSku,
        nombre,
        descripcion,
        precio: parseMilesInput(precio),
        costo: parseMilesInput(costo),
        stockSoluciones: ubicacionesManejadas.includes("Soluciones")
          ? (parseStockField(stockSoluciones) ?? 0)
          : 0,
        stockBera: ubicacionesManejadas.includes("Bera")
          ? (parseStockField(stockBera) ?? 0)
          : 0,
        stockBodega: bodegaQty,
        stockMinimo: Number.isFinite(minimoNum) ? minimoNum : 0,
        gaveta: ubicacionesManejadas.includes("Bodega")
          ? gaveta.trim() || undefined
          : undefined,
        editadoPor: isEditing ? editadoPor.trim() : undefined,
        motivoEdicion: isEditing ? motivoEdicion.trim() : undefined,
        imagenUrl,
        imageFile,
        compatibleModelos: modelos
          .split(",")
          .map((m) => m.trim())
          .filter(Boolean),
        activo,
      }),
    ).then((res) => {
      // El servidor puede rechazar un campo puntual: se marca en el formulario.
      if (!res || res.ok) return;
      if (!res.campo || !(res.campo in ETIQUETA_CAMPO)) return;
      const campo = res.campo as keyof ProductoFormErrors;
      const mensaje = res.error ?? "Revisa este campo.";
      setErrors((prev) => ({ ...prev, [campo]: mensaje }));
      focusPrimerError({ [campo]: mensaje });
    });
  }

  // Se recalcula con cada tecla: el resumen del footer nunca queda viejo.
  const resumenFaltantes = useMemo(() => {
    if (!intentoGuardar) return [] as string[];
    const pendientes = validate();
    const claves = Object.keys(pendientes);
    // Todo resuelto: se descartan mensajes viejos (incluidos los del servidor).
    if (claves.length === 0) return [] as string[];
    const combinados = new Set<string>([...claves, ...Object.keys(errors)]);
    return [...combinados]
      .filter((campo) => campo in ETIQUETA_CAMPO)
      .map((campo) => ETIQUETA_CAMPO[campo as keyof ProductoFormErrors]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    intentoGuardar,
    nombre,
    stockSoluciones,
    stockBera,
    stockBodega,
    costo,
    precio,
    gaveta,
    categoriaId,
    sku,
    skuManual,
    migrarSku,
    stockMinimo,
    editadoPor,
    motivoEdicion,
    nombreBloqueado,
    skuExistente,
    skuSugerido,
    ubicacionesManejadas,
    isEditing,
    errors,
  ]);

  const autorEdicionResuelto = isEditing
    ? resolveInventarioEditorCodigo(editadoPor)
    : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="bg-background sm:max-w-2xl md:max-w-3xl"
        onPointerDownOutside={(e) => {
          const node = e.target as Node | null;
          const el =
            node instanceof Element ? node : node?.parentElement ?? null;
          if (el?.closest("[data-touch-select-portal]")) {
            e.preventDefault();
          }
        }}
        onInteractOutside={(e) => {
          const node = e.target as Node | null;
          const el =
            node instanceof Element ? node : node?.parentElement ?? null;
          if (el?.closest("[data-touch-select-portal]")) {
            e.preventDefault();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {editing ? "Editar producto" : "Nuevo producto"}
          </DialogTitle>
          <DialogDescription>
            {isEditing
              ? "Indica tu clave, por qué editas y los datos del producto."
              : "Solo nombre, categoría, costo y precio. El SKU se asigna solo."}
          </DialogDescription>
        </DialogHeader>

        {/* El footer queda fijo: el scroll vive aquí dentro, no en el diálogo. */}
        <form
          className="grid min-h-0 gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            handleSubmit();
          }}
        >
          <div className="flex max-h-[60dvh] min-h-0 flex-col gap-5 overflow-y-auto pr-1 sm:max-h-[58dvh]">
            <div
              className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2.5"
              role="status"
            >
            <span className="text-sm text-muted-foreground">SKU</span>
            <Badge variant="secondary" className="font-mono tabular-nums">
              {isEditing
                ? sku.trim() || "—"
                : skuManual && sku.trim()
                  ? sku.trim()
                  : skuSugerido || "—"}
            </Badge>
            {!isEditing ? (
              <span className="text-sm text-muted-foreground">
                {skuManual
                  ? "Definido a mano en Más opciones"
                  : "Se asigna automáticamente al guardar"}
              </span>
            ) : migrarSku ? (
              <span className="text-sm text-muted-foreground">
                El código viejo no era de 5 cifras. Al guardar se asigna uno
                nuevo libre
                {sku.trim() ? (
                  <>
                    :{" "}
                    <span className="font-mono font-medium text-foreground">
                      {sku.trim()}
                    </span>
                  </>
                ) : null}
                .
              </span>
            ) : null}
          </div>

          {isEditing ? (
            <section
              aria-labelledby={`${formId}-sec-edicion`}
              className="grid gap-3 sm:grid-cols-2"
            >
              <h3
                id={`${formId}-sec-edicion`}
                className="text-sm font-medium text-foreground sm:col-span-2"
              >
                Motivo de la edición
              </h3>
              <div className="flex flex-col gap-2">
                <Field
                  id={editadoPorId}
                  label="Tu clave"
                  value={editadoPor}
                  onChange={(v) => {
                    setEditadoPor(v);
                    if (errors.editadoPor) {
                      setErrors((prev) => {
                        const next = { ...prev };
                        delete next.editadoPor;
                        return next;
                      });
                    }
                  }}
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="Ej. 0929"
                  error={errors.editadoPor}
                />
                {autorEdicionResuelto && !errors.editadoPor ? (
                  <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    <span>Firmas como {autorEdicionResuelto}.</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 px-2"
                      onClick={() => {
                        olvidarClaveRecordada();
                        setEditadoPor("");
                        queueMicrotask(() => focusField(editadoPorId));
                      }}
                    >
                      Usar otra clave
                    </Button>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Se recuerda en este dispositivo para la próxima edición.
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor={motivoEdicionId}>Por qué lo editas</Label>
                <Textarea
                  id={motivoEdicionId}
                  value={motivoEdicion}
                  onChange={(e) => {
                    setMotivoEdicion(e.target.value);
                    if (errors.motivoEdicion) {
                      setErrors((prev) => {
                        const next = { ...prev };
                        delete next.motivoEdicion;
                        return next;
                      });
                    }
                  }}
                  aria-invalid={!!errors.motivoEdicion}
                  aria-describedby={
                    errors.motivoEdicion
                      ? `${motivoEdicionId}-error`
                      : undefined
                  }
                  className="min-h-11 touch-manipulation text-base md:text-sm"
                />
                <div className="flex flex-wrap gap-2">
                  {MOTIVOS_EDICION_RAPIDOS.map((motivo) => (
                    <Button
                      key={motivo}
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9"
                      onClick={() => {
                        setMotivoEdicion(motivo);
                        if (errors.motivoEdicion) {
                          setErrors((prev) => {
                            const next = { ...prev };
                            delete next.motivoEdicion;
                            return next;
                          });
                        }
                      }}
                    >
                      {motivo}
                    </Button>
                  ))}
                </div>
                {errors.motivoEdicion ? (
                  <p
                    id={`${motivoEdicionId}-error`}
                    className="text-sm text-destructive"
                    role="alert"
                  >
                    {errors.motivoEdicion}
                  </p>
                ) : null}
              </div>
            </section>
          ) : null}

          <section
            aria-labelledby={`${formId}-sec-datos`}
            className="grid gap-3 sm:grid-cols-2"
          >
            <h3
              id={`${formId}-sec-datos`}
              className="text-sm font-medium text-foreground sm:col-span-2"
            >
              Datos del producto
            </h3>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor={nombreId}>Nombre</Label>
              <Input
                id={nombreId}
                value={nombre}
                onChange={(e) => handleNombreChange(e.target.value)}
                autoComplete="off"
                autoFocus={!isEditing}
                placeholder="Ej. Aceite 4T 20W50"
                aria-invalid={!!errors.nombre || nombreBloqueado}
                aria-describedby={
                  errors.nombre || nombreBloqueado
                    ? `${nombreId}-aviso`
                    : nombreSugerencias.length > 0
                      ? `${nombreId}-sugerencias`
                      : undefined
                }
                className="min-h-11 touch-manipulation text-base md:text-sm"
              />
              {nombreBloqueado && nombreExactoExistente ? (
                <p
                  id={`${nombreId}-aviso`}
                  className="text-sm font-medium text-destructive"
                  role="alert"
                >
                  Ya existe «{nombreExactoExistente.nombre}». Pon un nombre
                  diferente o edita ese producto.
                </p>
              ) : isEditing && nombreExactoExistente ? (
                <p
                  id={`${nombreId}-aviso`}
                  className="text-sm text-muted-foreground"
                >
                  Ya hay otro producto con ese nombre («
                  {nombreExactoExistente.nombre}», SKU{" "}
                  {nombreExactoExistente.sku}). Puedes guardarlo igual.
                </p>
              ) : errors.nombre ? (
                <p
                  id={`${nombreId}-aviso`}
                  className="text-sm text-destructive"
                  role="alert"
                >
                  {errors.nombre}
                </p>
              ) : null}
              {!nombreExactoExistente && nombreSugerencias.length > 0 ? (
                <div
                  id={`${nombreId}-sugerencias`}
                  className="rounded-md border border-border bg-muted/40 px-3 py-2"
                >
                  <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                    Productos parecidos en inventario
                  </p>
                  <ul className="flex flex-col gap-1">
                    {nombreSugerencias.map((p) => (
                      <li
                        key={p.id}
                        className="text-sm leading-snug text-foreground"
                      >
                        <span className="font-medium">{p.nombre}</span>
                        <span className="text-muted-foreground">
                          {" "}
                          · SKU {p.sku} · {p.stock} und
                          {normalizeProductoStocks(p)
                            .filter((s) => s.cantidad > 0)
                            .map(
                              (s) =>
                                ` · ${formatUbicacionConGaveta(s.ubicacion, s.gaveta)} ${s.cantidad}`,
                            )
                            .join("")}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor={categoriaFieldId}>Categoría</Label>
              <TouchSelect
                id={categoriaFieldId}
                aria-label="Categoría"
                aria-invalid={!!errors.categoriaId}
                value={categoriaId}
                onChange={setCategoriaId}
                searchable
                searchPlaceholder="Buscar categoría…"
                options={categoriasOrdenadas.map((c) => ({
                  value: String(c.id),
                  label: c.nombre,
                }))}
              />
              {errors.categoriaId ? (
                <p className="text-sm text-destructive" role="alert">
                  {errors.categoriaId}
                </p>
              ) : null}
            </div>
            <Field
              id={costoId}
              label="Cuánto te costó"
              value={costo}
              onChange={(v) => setCosto(formatMilesInput(v))}
              inputMode="decimal"
              placeholder="Ej. 50.000"
              error={errors.costo}
            />
            <Field
              id={precioId}
              label="A cuánto lo vendes"
              value={precio}
              onChange={(v) => setPrecio(formatMilesInput(v))}
              inputMode="decimal"
              placeholder="Ej. 80.000"
              error={errors.precio}
            />
          </section>

          <section
            aria-labelledby={`${formId}-sec-lugar`}
            className="grid gap-3 sm:grid-cols-2 md:grid-cols-3"
          >
            <div className="sm:col-span-2 md:col-span-3">
              <h3
                id={`${formId}-sec-lugar`}
                className="text-sm font-medium text-foreground"
              >
                Stock por sede
              </h3>
              {!isEditing ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  Puedes dejarlo en 0 y cargarlo después.
                </p>
              ) : null}
            </div>
            <Field
              id={stockSolucionesId}
              label={
                ubicacionesManejadas.includes("Soluciones")
                  ? "Soluciones Pinilla"
                  : "Soluciones Pinilla (solo consulta)"
              }
              value={stockSoluciones}
              onChange={(v) => setStockSoluciones(v.replace(/\D/g, ""))}
              inputMode="numeric"
              placeholder="0"
              error={errors.stockSoluciones}
              disabled={!ubicacionesManejadas.includes("Soluciones")}
            />
            <Field
              id={stockBeraId}
              label={
                ubicacionesManejadas.includes("Bera")
                  ? "Bera"
                  : "Bera (solo consulta)"
              }
              value={stockBera}
              onChange={(v) => setStockBera(v.replace(/\D/g, ""))}
              inputMode="numeric"
              placeholder="0"
              error={errors.stockBera}
              disabled={!ubicacionesManejadas.includes("Bera")}
            />
            <div className="grid gap-3">
              <Field
                id={stockBodegaId}
                label={
                  ubicacionesManejadas.includes("Bodega")
                    ? "Bodega"
                    : "Bodega (solo consulta)"
                }
                value={stockBodega}
                onChange={(v) => setStockBodega(v.replace(/\D/g, ""))}
                inputMode="numeric"
                placeholder="0"
                error={errors.stockBodega}
                disabled={!ubicacionesManejadas.includes("Bodega")}
              />
              {ubicacionesManejadas.includes("Bodega") ? (
                <Field
                  id={gavetaId}
                  label="Gaveta o estante"
                  value={gaveta}
                  onChange={setGaveta}
                  placeholder="Ej. 12"
                  error={errors.gaveta}
                />
              ) : gaveta ? (
                <p className="text-sm text-muted-foreground">
                  Gaveta: {gaveta}
                </p>
              ) : null}
            </div>
          </section>

          <section className="grid gap-2">
            <Button
              type="button"
              variant="ghost"
              className="h-auto w-full justify-between px-0 py-2 font-medium"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
            >
              Más opciones
              <ChevronDown
                className={`h-4 w-4 transition-transform ${moreOpen ? "rotate-180" : ""}`}
                aria-hidden
              />
            </Button>
            {moreOpen ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {isEditing && !migrarSku ? (
                  <Field
                    id={skuId}
                    label="SKU (5 cifras)"
                    value={sku}
                    onChange={(v) => setSku(v.replace(/\D/g, "").slice(0, 5))}
                    error={errors.sku}
                    inputMode="numeric"
                  />
                ) : (
                  <div className="flex flex-col gap-2">
                    <Field
                      id={skuId}
                      label={
                        migrarSku ? "SKU nuevo (opcional)" : "SKU (opcional)"
                      }
                      value={skuManual || migrarSku ? sku : skuSugerido}
                      onChange={(v) => {
                        setSkuManual(true);
                        setSku(v.replace(/\D/g, "").slice(0, 5));
                        if (errors.sku) {
                          setErrors((prev) => {
                            const next = { ...prev };
                            delete next.sku;
                            return next;
                          });
                        }
                      }}
                      error={errors.sku}
                      inputMode="numeric"
                      placeholder={skuSugerido || "10000"}
                    />
                    {skuManual ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="self-start"
                        onClick={() => {
                          setSkuManual(false);
                          setSku("");
                          if (errors.sku) {
                            setErrors((prev) => {
                              const next = { ...prev };
                              delete next.sku;
                              return next;
                            });
                          }
                        }}
                      >
                        Volver a SKU automático
                      </Button>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Déjalo así: al guardar se usa el siguiente libre.
                      </p>
                    )}
                  </div>
                )}
                <Field
                  id={`${formId}-minimo`}
                  label="Aviso cuando queden pocas"
                  value={stockMinimo}
                  onChange={(v) => setStockMinimo(v.replace(/\D/g, ""))}
                  inputMode="numeric"
                  placeholder="0"
                  error={errors.stockMinimo}
                />
                <div className="sm:col-span-2">
                  <ImageFileField
                    label="Foto del producto"
                    existingUrl={imagenUrl}
                    file={imageFile}
                    onFileChange={setImageFile}
                    disabled={pending}
                    enableCamera
                    fileInputId="inventario-producto-file"
                    cameraInputId="inventario-producto-camera"
                  />
                </div>
                <div className="sm:col-span-2">
                  <Field
                    id={`${formId}-modelos`}
                    label="Modelos compatibles (separados por coma)"
                    value={modelos}
                    onChange={setModelos}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label htmlFor={`${formId}-desc`}>Descripción</Label>
                  <Textarea
                    id={`${formId}-desc`}
                    value={descripcion}
                    onChange={(e) => setDescripcion(e.target.value)}
                    className="mt-2 min-h-24 touch-manipulation text-base md:text-sm"
                  />
                </div>
                <div className="flex items-center gap-2 sm:col-span-2">
                  <Switch
                    id={`${formId}-activo`}
                    checked={activo}
                    onCheckedChange={setActivo}
                  />
                  <Label htmlFor={`${formId}-activo`}>Activo en tienda</Label>
                </div>
              </div>
            ) : null}
          </section>
          </div>

          <DialogFooter className="flex-col sm:flex-row sm:items-center">
            {resumenFaltantes.length > 0 ? (
              <p
                className="text-sm font-medium text-destructive sm:mr-auto"
                role="alert"
              >
                Falta {resumenFaltantes.join(", ")}.
              </p>
            ) : (
              <p className="hidden text-sm text-muted-foreground sm:mr-auto sm:block">
                Revisa los datos y pulsa {isEditing ? "Guardar cambios" : "Guardar producto"}.
              </p>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              className="bg-primary text-primary-foreground hover:bg-primary/80"
              disabled={pending}
            >
              {pending
                ? "Guardando…"
                : isEditing
                  ? "Guardar cambios"
                  : "Guardar producto"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  type = "text",
  inputMode,
  placeholder,
  autoComplete,
  error,
  className,
  disabled,
}: {
  id?: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  inputMode?: "numeric" | "text" | "decimal" | "tel";
  placeholder?: string;
  autoComplete?: string;
  error?: string;
  className?: string;
  disabled?: boolean;
}) {
  const errorId = id && error ? `${id}-error` : undefined;
  return (
    <div className={`flex flex-col gap-2 ${className ?? ""}`}>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        inputMode={inputMode}
        placeholder={placeholder}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        readOnly={disabled}
        aria-invalid={!!error}
        aria-describedby={errorId}
        className="min-h-11 touch-manipulation text-base md:text-sm"
      />
      {error ? (
        <p id={errorId} className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
