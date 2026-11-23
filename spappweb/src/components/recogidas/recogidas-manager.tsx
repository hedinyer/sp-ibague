"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowRightLeft,
  Bike,
  Loader2,
  Plus,
  User,
} from "lucide-react";
import {
  buscarMotosParaRecoger,
  asegurarFichaMoto,
  confirmarRecogidaTrasladoItem,
  confirmarRecogidaTrasladoLote,
  type RecogidaSearchHit,
} from "@/lib/actions/recogida-actions";
import { getPlazoRecuperacion } from "@/lib/pipeline/mora-utils";
import {
  etiquetaEstadoInventario,
  etiquetaEstadoReal,
} from "@/lib/recogidas/estado-etiqueta";
import {
  RECOGIDA_FUENTE_LABELS,
  type GarajeMotoRow,
  type GarajeParqueaderoRow,
  type RecogidaFuente,
  type RecogidaNovedadRow,
  type RecogidaTrasladoRow,
} from "@/lib/pipeline/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  PlacaDesign,
  placaDesignLimpia,
} from "@/components/ui/placa-design";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TouchSelect } from "@/components/ui/touch-select";
import { RegistrarRecogidaDialog } from "@/components/recogidas/registrar-recogida-dialog";
import { TrasladoDialog } from "@/components/recogidas/traslado-dialog";
import { RecogidaFichaPanel } from "@/components/recogidas/recogida-ficha-sheet";

type UniversalRow =
  | { kind: "local"; key: string; moto: GarajeMotoRow }
  | { kind: "remote"; key: string; hit: RecogidaSearchHit };

function hitKey(hit: RecogidaSearchHit) {
  return `${hit.fuente}:${hit.refId}`;
}

function FotoThumb({
  src,
  alt,
  fallback,
}: {
  src: string | null | undefined;
  alt: string;
  fallback: "user" | "bike";
}) {
  return (
    <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-border bg-muted/50">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-muted-foreground">
          {fallback === "user" ? (
            <User className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Bike className="h-4 w-4" aria-hidden="true" />
          )}
        </div>
      )}
    </div>
  );
}

function HitFotos({
  placa,
  modelo,
  nombre,
  motoUrl,
  selfieUrl,
}: {
  placa: string | null;
  modelo: string;
  nombre: string;
  motoUrl: string | null | undefined;
  selfieUrl: string | null | undefined;
}) {
  return (
    <div className="flex shrink-0 gap-1.5">
      <FotoThumb
        src={motoUrl}
        alt={`Moto ${placa ?? modelo}`}
        fallback="bike"
      />
      <FotoThumb src={selfieUrl} alt={`Foto de ${nombre}`} fallback="user" />
    </div>
  );
}

function MotoFotos({ moto }: { moto: GarajeMotoRow }) {
  const nombre = moto.origen_user_name ?? moto.cliente_nombre ?? "cliente";
  return (
    <div className="flex shrink-0 gap-1.5">
      <FotoThumb
        src={moto.moto_imagen_url}
        alt={`Moto ${moto.placa ?? moto.modelo}`}
        fallback="bike"
      />
      <FotoThumb
        src={moto.origen_user_selfie_url}
        alt={`Foto de ${nombre}`}
        fallback="user"
      />
    </div>
  );
}

const FILAS_POR_PAGINA = 40;

function useEscritorio() {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia("(min-width: 1024px)");
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(min-width: 1024px)").matches,
    () => true,
  );
}

function CargarMas({ onVisible }: { onVisible: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) onVisible();
    }, { rootMargin: "480px" });
    obs.observe(el);
    return () => obs.disconnect();
  }, [onVisible]);
  return (
    <div ref={ref} className="flex justify-center py-3">
      <p className="text-sm text-muted-foreground">Cargando más…</p>
    </div>
  );
}

/** Misma clave para el inventario local y las etiquetas de estado. */
function claveEstado(estado: string | null | undefined): string {
  const l = (estado ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/_/g, " ");
  if (
    l === "en garaje" ||
    l === "disponible" ||
    l === "en mantenimiento" ||
    l.includes("patio")
  ) {
    return "patio";
  }
  if (l.includes("recog") || l.includes("reten")) return "retenida";
  if (l.includes("vendid") || l.includes("saldad")) return "vendida";
  if (l.includes("devuel")) return "devuelta";
  if (l.includes("baja") || l.includes("robad")) return "baja";
  if (l.includes("calle")) return "calle";
  if (l.includes("activ") || l.includes("transit")) return "activo";
  return "otro";
}

/** Retenidas primero; después patio, calle y el resto de estados. */
function rangoEstado(estado: string | null | undefined): number {
  const l = (estado ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/_/g, " ");
  if (l.includes("reten") || l.includes("recog")) return 0;
  if (
    l.includes("patio") ||
    l === "en garaje" ||
    l === "disponible" ||
    l.includes("manten")
  ) {
    return 1;
  }
  if (l.includes("calle")) return 2;
  if (l.includes("inactiv")) return 6;
  if (l.includes("activ") || l.includes("transit")) return 3;
  if (l.includes("vendid") || l.includes("saldad")) return 4;
  if (l.includes("devuel")) return 5;
  if (l.includes("baja") || l.includes("robad")) return 7;
  return 8;
}

function compararPlaca(
  a: string | null | undefined,
  b: string | null | undefined,
) {
  return (a ?? "").localeCompare(b ?? "", "es");
}

function pasaEstado(estado: string | null | undefined, filtro: string) {
  if (filtro === "all") return true;
  return claveEstado(estado) === filtro;
}

function pasaUbicacion(
  parqueaderoId: number | null | undefined,
  filtro: string,
  esExterna: boolean,
) {
  if (filtro === "all") return true;
  if (esExterna) return filtro === "none";
  if (filtro === "none") return parqueaderoId == null;
  return String(parqueaderoId ?? "") === filtro;
}

function docsIncompletos(m: GarajeMotoRow) {
  return !m.doc_manifiesto_path || !m.apple_id || !m.gps_imei;
}

type FiltrosMotos = {
  estado: string;
  ubicacion: string;
  docs: boolean;
};

function motoPasaFiltros(
  m: GarajeMotoRow,
  filtro: FiltrosMotos,
  estadoLabel?: string,
) {
  if (!pasaEstado(estadoLabel ?? etiquetaEstadoInventario(m), filtro.estado))
    return false;
  if (!pasaUbicacion(m.parqueadero_id, filtro.ubicacion, false)) return false;
  if (filtro.docs && !docsIncompletos(m)) return false;
  return true;
}

function externaPasaFiltros(
  fuente: string,
  estadoLabel: string,
  filtro: FiltrosMotos,
) {
  if (!pasaEstado(estadoLabel, filtro.estado)) return false;
  if (!pasaUbicacion(null, filtro.ubicacion, true)) return false;
  if (filtro.docs) return false;
  return true;
}

function estadoInventarioLabel(m: GarajeMotoRow) {
  return etiquetaEstadoInventario(m);
}

export function RecogidasManager({
  parqueaderos,
  motos,
  traslados,
  novedadesByMoto,
  initialMotoId,
}: {
  parqueaderos: GarajeParqueaderoRow[];
  motos: GarajeMotoRow[];
  traslados: RecogidaTrasladoRow[];
  novedadesByMoto: Record<string, RecogidaNovedadRow[]>;
  initialMotoId: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busqueda, setBusqueda] = useState("");
  const [filtroEstado, setFiltroEstado] = useState("all");
  const [filtroUbicacion, setFiltroUbicacion] = useState("all");
  const [soloDocsIncompletos, setSoloDocsIncompletos] = useState(false);
  const [ventana, setVentana] = useState({ clave: "", pagina: 1 });
  const [registrarOpen, setRegistrarOpen] = useState(false);
  const [registrarHit, setRegistrarHit] = useState<RecogidaSearchHit | null>(
    null,
  );
  const [trasladoOpen, setTrasladoOpen] = useState(false);
  const [fichaId, setFichaId] = useState<string | null>(initialMotoId);
  const [statusMsg, setStatusMsg] = useState("");
  const [searchHits, setSearchHits] = useState<RecogidaSearchHit[]>([]);
  const [searching, setSearching] = useState(false);

  const qBusqueda = placaDesignLimpia(busqueda);
  const modoUniversal = qBusqueda.length >= 2;

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      if (cancelled) return;
      if (qBusqueda.length < 6) {
        setSearchHits([]);
        setSearching(false);
        return;
      }
      setSearching(true);
      void buscarMotosParaRecoger(qBusqueda, { includeRecogidas: true })
        .then((result) => {
          if (cancelled) return;
          setSearchHits(result.hits);
          for (const w of result.warnings) toast.message(w);
        })
        .catch((e: unknown) => {
          if (cancelled) return;
          setSearchHits([]);
          toast.error(e instanceof Error ? e.message : "No se pudo buscar.");
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [qBusqueda]);

  const filtros: FiltrosMotos = useMemo(
    () => ({
      estado: filtroEstado,
      ubicacion: filtroUbicacion,
      docs: soloDocsIncompletos,
    }),
    [filtroEstado, filtroUbicacion, soloDocsIncompletos],
  );

  const filtradas = useMemo(
    () =>
      motos
        .filter((m) => motoPasaFiltros(m, filtros))
        .sort((a, b) => {
          const rango =
            rangoEstado(etiquetaEstadoInventario(a)) -
            rangoEstado(etiquetaEstadoInventario(b));
          if (rango !== 0) return rango;
          return compararPlaca(a.placa, b.placa);
        }),
    [motos, filtros],
  );

  const universalRows = useMemo((): UniversalRow[] => {
    if (!modoUniversal) return [];

    const localRefs = new Set(
      motos
        .filter((m) => m.fuente && m.fuente_ref)
        .map((m) => `${m.fuente}:${m.fuente_ref}`),
    );

    const rows: UniversalRow[] = [];

    for (const m of motos) {
      const p = placaDesignLimpia(m.placa ?? "");
      if (!p.includes(qBusqueda)) continue;
      rows.push({ kind: "local", key: `local:${m.id}`, moto: m });
    }

    for (const hit of searchHits) {
      if (localRefs.has(`${hit.fuente}:${hit.refId}`)) continue;
      rows.push({ kind: "remote", key: hitKey(hit), hit });
    }

    const fechaContrato = new Map(
      searchHits.map((hit) => [`${hit.fuente}:${hit.refId}`, hit.fechaOrden ?? ""]),
    );
    const fechaFila = (row: UniversalRow) => {
      if (row.kind === "remote") return row.hit.fechaOrden ?? "";
      const ligada =
        row.moto.fuente && row.moto.fuente_ref
          ? fechaContrato.get(`${row.moto.fuente}:${row.moto.fuente_ref}`)
          : "";
      return ligada || (row.moto.created_at || "").slice(0, 10);
    };

    rows.sort((a, b) => {
      const fa = fechaFila(a);
      const fb = fechaFila(b);
      if (fa !== fb) return fb.localeCompare(fa);
      const pa = a.kind === "local" ? a.moto.placa : a.hit.placa;
      const pb = b.kind === "local" ? b.moto.placa : b.hit.placa;
      return compararPlaca(pa, pb);
    });

    return rows;
  }, [modoUniversal, motos, qBusqueda, searchHits]);

  const estadoPorRef = useMemo(() => {
    const map = new Map<string, string>();
    for (const hit of searchHits) {
      map.set(`${hit.fuente}:${hit.refId}`, hit.estadoLabel);
    }
    return map;
  }, [searchHits]);

  const estadoDeBusqueda = useCallback(
    (m: GarajeMotoRow) => {
      const deFuente =
        m.fuente && m.fuente_ref
          ? estadoPorRef.get(`${m.fuente}:${m.fuente_ref}`)
          : undefined;
      return etiquetaEstadoReal(m, deFuente);
    },
    [estadoPorRef],
  );

  const universalVisibles = useMemo(() => {
    if (qBusqueda.length >= 6 && searching) return [];
    return universalRows
      .filter((row) =>
        row.kind === "local"
          ? motoPasaFiltros(row.moto, filtros, estadoDeBusqueda(row.moto))
          : externaPasaFiltros(row.hit.fuente, row.hit.estadoLabel, filtros),
      )
      .slice(0, 1);
  }, [universalRows, filtros, qBusqueda, searching, estadoDeBusqueda]);

  const openFicha = useCallback((id: string) => {
    setFichaId(id);
    window.history.replaceState(
      window.history.state,
      "",
      `/recogidas?moto=${id}`,
    );
  }, []);

  const closeFicha = useCallback(() => {
    setFichaId(null);
    window.history.replaceState(window.history.state, "", "/recogidas");
  }, []);

  const openRegistrar = useCallback((hit?: RecogidaSearchHit | null) => {
    setRegistrarHit(hit ?? null);
    setRegistrarOpen(true);
  }, []);

  const [abriendo, setAbriendo] = useState<string | null>(null);

  const abrirExterna = useCallback(
    (hit: RecogidaSearchHit) => {
      const key = hitKey(hit);
      setAbriendo(key);
      void asegurarFichaMoto({
        fuente: hit.fuente,
        refId: hit.refId,
        placa: hit.placa,
        modelo: hit.modelo,
        color: hit.color,
        clienteNombre: hit.userName,
        clienteCedula: hit.clienteCedula,
        referencia: hit.referencia,
        estadoLabel: hit.estadoLabel,
      })
        .then(({ garajeMotoId }) => {
          openFicha(garajeMotoId);
          router.refresh();
        })
        .catch((e: unknown) => {
          toast.error(e instanceof Error ? e.message : "No se pudo abrir.");
        })
        .finally(() => setAbriendo(null));
    },
    [openFicha, router],
  );

  function alEscribirPlaca(value: string) {
    setBusqueda(value);
  }

  const totalVisibles = modoUniversal
    ? universalVisibles.length
    : filtradas.length;
  const filtroClave = `${filtroEstado}\0${filtroUbicacion}\0${soloDocsIncompletos}\0${qBusqueda}`;
  const pagina = ventana.clave === filtroClave ? ventana.pagina : 1;
  const cupo = pagina * FILAS_POR_PAGINA;
  const localesVentana = filtradas.slice(0, cupo);
  const universalVentana = universalVisibles.slice(0, cupo);
  const hayMas = cupo < totalVisibles;
  const cargarMas = useCallback(() => {
    setVentana((prev) => {
      const actual = prev.clave === filtroClave ? prev.pagina : 1;
      return { clave: filtroClave, pagina: actual + 1 };
    });
  }, [filtroClave]);
  const escritorio = useEscritorio();

  const listadoVacio =
    modoUniversal && !searching && universalVisibles.length === 0;

  return (
    <div className="flex flex-col gap-4">
      <div role="status" aria-live="polite" className="sr-only">
        {statusMsg}
      </div>

      <Tabs defaultValue="motos">
        <TabsList className="h-auto w-full max-w-full gap-1 overflow-x-auto p-1">
          <TabsTrigger
            value="motos"
            className="min-h-11 flex-1 touch-manipulation px-3 sm:min-h-8"
          >
            Motos
          </TabsTrigger>
          <TabsTrigger
            value="traslados"
            className="min-h-11 flex-1 touch-manipulation px-3 sm:min-h-8"
          >
            Traslados
            {traslados.length > 0 ? (
              <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900">
                {traslados.length}
              </span>
            ) : null}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="motos" className="flex flex-col gap-4">
          <div className="flex flex-col items-center gap-5">
            <div className="flex w-full flex-col items-center gap-1.5">
              <Label htmlFor="recogidas-buscar" className="text-center">
                Placa
              </Label>
              <PlacaDesign
                id="recogidas-buscar"
                value={busqueda}
                onValueChange={alEscribirPlaca}
              />
              <p className="max-w-md text-center text-xs text-muted-foreground">
                Buscador de placas · Inventario Ibagué
              </p>
            </div>

            {!fichaId ? (
              <>
                <div className="flex w-full max-w-3xl flex-col items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-center">
                  <div className="flex min-w-[10rem] flex-1 flex-col gap-1 sm:max-w-[14rem]">
                    <Label>Estado</Label>
                    <TouchSelect
                      aria-label="Filtrar por estado"
                      value={filtroEstado}
                      onChange={setFiltroEstado}
                      options={[
                        { value: "all", label: "Todas" },
                        { value: "activo", label: "Activo" },
                        { value: "patio", label: "En patio" },
                        { value: "calle", label: "En calle" },
                        { value: "retenida", label: "Retenidas" },
                        { value: "vendida", label: "Vendidas" },
                        { value: "devuelta", label: "Devueltas" },
                        { value: "baja", label: "Baja" },
                      ]}
                    />
                  </div>
                  <div className="flex min-w-[10rem] flex-1 flex-col gap-1 sm:max-w-[14rem]">
                    <Label>Ubicación</Label>
                    <TouchSelect
                      aria-label="Filtrar por ubicación"
                      value={filtroUbicacion}
                      onChange={setFiltroUbicacion}
                      options={[
                        { value: "all", label: "Todas" },
                        { value: "none", label: "Sin asignar" },
                        ...parqueaderos.map((p) => ({
                          value: String(p.id),
                          label: p.nombre,
                        })),
                      ]}
                    />
                  </div>
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 text-sm sm:self-end">
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={soloDocsIncompletos}
                      onChange={(e) =>
                        setSoloDocsIncompletos(e.target.checked)
                      }
                    />
                    Documentos incompletos
                  </label>
                </div>
                <p className="text-center text-sm text-muted-foreground">
                  {totalVisibles} {totalVisibles === 1 ? "moto" : "motos"}
                </p>

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    onClick={() => setTrasladoOpen(true)}
                  >
                    <ArrowRightLeft className="mr-2 h-4 w-4" aria-hidden="true" />
                    Trasladar
                  </Button>
                  <Button
                    type="button"
                    className="min-h-11 bg-primary text-primary-foreground hover:bg-primary/80"
                    onClick={() => openRegistrar(null)}
                  >
                    <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                    Registrar recogida
                  </Button>
                  <Button type="button" variant="outline" className="min-h-11" asChild>
                    <Link href="/garaje/nueva">
                      <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                      Agregar al inventario
                    </Link>
                  </Button>
                </div>
              </>
            ) : null}
          </div>

          {fichaId ? (
            <RecogidaFichaPanel
              motoId={fichaId}
              motoInicial={motos.find((m) => m.id === fichaId) ?? null}
              parqueaderos={parqueaderos}
              onClose={closeFicha}
            />
          ) : searching && universalVisibles.length === 0 ? (
            <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Buscando en las cuatro sedes…
            </p>
          ) : listadoVacio ? (
            <Empty className="border border-dashed border-border">
              <EmptyHeader>
                <EmptyTitle>
                  {!modoUniversal && motos.length === 0
                    ? "Sin motos"
                    : "Sin resultados"}
                </EmptyTitle>
                <EmptyDescription>
                  {!modoUniversal && motos.length === 0
                    ? "Agrega la primera moto al inventario."
                    : modoUniversal
                      ? "Esa placa no está en el inventario de Ibagué."
                      : "Prueba otros filtros o la búsqueda."}
                </EmptyDescription>
              </EmptyHeader>
              {modoUniversal && qBusqueda.length >= 5 ? (
                <Button type="button" className="min-h-11" asChild>
                  <Link
                    href={`/garaje/nueva?placa=${encodeURIComponent(qBusqueda)}`}
                  >
                    <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                    Agregar {qBusqueda} al inventario
                  </Link>
                </Button>
              ) : null}
            </Empty>
          ) : modoUniversal ? (
            <>
              {searching ? (
                <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Buscando en otras sedes…
                </p>
              ) : null}
              {escritorio ? (
              <div className="overflow-x-auto rounded-lg border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-28">Fotos</TableHead>
                      <TableHead>Placa</TableHead>
                      <TableHead>Cliente</TableHead>
                      <TableHead>Fuente</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead className="w-40" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {universalVentana.map((row) =>
                      row.kind === "local" ? (
                        <TableRow key={row.key}>
                          <TableCell>
                            <MotoFotos moto={row.moto} />
                          </TableCell>
                          <TableCell className="font-medium">
                            {row.moto.placa ?? "Sin placa"}
                            <div className="text-xs text-muted-foreground">
                              {row.moto.modelo} {row.moto.color}
                            </div>
                          </TableCell>
                          <TableCell>
                            {row.moto.origen_user_name ??
                              row.moto.cliente_nombre ??
                              "—"}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="font-normal">
                              {
                                RECOGIDA_FUENTE_LABELS[
                                  (row.moto.fuente ?? "bga") as RecogidaFuente
                                ]
                              }
                            </Badge>
                          </TableCell>
                          <TableCell>
                            {estadoDeBusqueda(row.moto)}
                          </TableCell>
                          <TableCell>
                            <Button
                              type="button"
                              variant="outline"
                              className="min-h-11"
                              onClick={() => openFicha(row.moto.id)}
                            >
                              Abrir
                            </Button>
                          </TableCell>
                        </TableRow>
                      ) : (
                        <TableRow key={row.key}>
                          <TableCell>
                            <HitFotos
                              placa={row.hit.placa}
                              modelo={row.hit.modelo}
                              nombre={row.hit.userName}
                              motoUrl={row.hit.motoImagenUrl}
                              selfieUrl={row.hit.selfieUrl}
                            />
                          </TableCell>
                          <TableCell className="font-medium">
                            {row.hit.placa ?? "Sin placa"}
                            <div className="text-xs text-muted-foreground">
                              {row.hit.modelo} {row.hit.color}
                            </div>
                          </TableCell>
                          <TableCell>{row.hit.userName}</TableCell>
                          <TableCell>
                            <Badge variant="outline" className="font-normal">
                              {RECOGIDA_FUENTE_LABELS[row.hit.fuente]}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant="outline"
                              className={
                                row.hit.estadoLabel.toLowerCase() === "activo"
                                  ? "border-emerald-300 font-normal text-emerald-800"
                                  : "font-normal"
                              }
                            >
                              {row.hit.estadoLabel}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                variant="outline"
                                className="min-h-11"
                                disabled={abriendo === hitKey(row.hit)}
                                onClick={() => abrirExterna(row.hit)}
                              >
                                Abrir
                              </Button>
                              <Button
                                type="button"
                                className="min-h-11"
                                onClick={() => openRegistrar(row.hit)}
                              >
                                Registrar recogida
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ),
                    )}
                  </TableBody>
                </Table>
              </div>
              ) : (
              <ul className="flex flex-col gap-3">
                {universalVentana.map((row) =>
                  row.kind === "local" ? (
                    <li
                      key={row.key}
                      className="rounded-xl border border-border p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 gap-3">
                          <MotoFotos moto={row.moto} />
                          <div>
                          <p className="font-medium">
                            {row.moto.placa ?? "Sin placa"}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {row.moto.modelo} {row.moto.color}
                          </p>
                          <p className="mt-1 text-sm">
                            {row.moto.origen_user_name ??
                              row.moto.cliente_nombre ??
                              "—"}
                          </p>
                          <Badge
                            variant="outline"
                            className="mt-1 font-normal"
                          >
                            {
                              RECOGIDA_FUENTE_LABELS[
                                (row.moto.fuente ?? "bga") as RecogidaFuente
                              ]
                            }
                            </Badge>
                          </div>
                        </div>
                        <Badge variant="outline">
                          {estadoDeBusqueda(row.moto)}
                        </Badge>
                      </div>
                      <Button
                        type="button"
                        className="mt-3 min-h-11 w-full"
                        variant="outline"
                        onClick={() => openFicha(row.moto.id)}
                      >
                        Abrir ficha
                      </Button>
                    </li>
                  ) : (
                    <li
                      key={row.key}
                      className="rounded-xl border border-border p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 gap-3">
                          <HitFotos
                            placa={row.hit.placa}
                            modelo={row.hit.modelo}
                            nombre={row.hit.userName}
                            motoUrl={row.hit.motoImagenUrl}
                            selfieUrl={row.hit.selfieUrl}
                          />
                          <div>
                          <p className="font-medium">
                            {row.hit.placa ?? "Sin placa"}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {row.hit.modelo} {row.hit.color}
                          </p>
                          <p className="mt-1 text-sm">{row.hit.userName}</p>
                          <Badge
                            variant="outline"
                            className="mt-1 font-normal"
                          >
                            {RECOGIDA_FUENTE_LABELS[row.hit.fuente]}
                          </Badge>
                          </div>
                        </div>
                        <Badge variant="outline">{row.hit.estadoLabel}</Badge>
                      </div>
                      <div className="mt-3 flex flex-col gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11 w-full"
                          disabled={abriendo === hitKey(row.hit)}
                          onClick={() => abrirExterna(row.hit)}
                        >
                          Abrir ficha
                        </Button>
                        <Button
                          type="button"
                          className="min-h-11 w-full"
                          onClick={() => openRegistrar(row.hit)}
                        >
                          Registrar recogida
                        </Button>
                      </div>
                    </li>
                  ),
                )}
              </ul>
              )}
              {hayMas ? <CargarMas key={pagina} onVisible={cargarMas} /> : null}
            </>
          ) : (
            <>
              {filtradas.length > 0 && escritorio ? (
              <div className="overflow-x-auto rounded-lg border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-28">Fotos</TableHead>
                      <TableHead>Placa</TableHead>
                      <TableHead>Cliente</TableHead>
                      <TableHead>Ubicación</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead>Plazo</TableHead>
                      <TableHead>Novedades</TableHead>
                      <TableHead className="w-28" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {localesVentana.map((m) => {
                      const plazo =
                        m.estado === "retenida"
                          ? getPlazoRecuperacion(m.fecha_recogida)
                          : null;
                      const nov = novedadesByMoto[m.id]?.length ?? 0;
                      return (
                        <TableRow key={m.id}>
                          <TableCell>
                            <MotoFotos moto={m} />
                          </TableCell>
                          <TableCell className="font-medium">
                            {m.placa ?? "Sin placa"}
                            <div className="text-xs text-muted-foreground">
                              {m.modelo} {m.color}
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-col gap-1">
                              {m.origen_user_id &&
                              (m.fuente ?? "bga") === "bga" ? (
                                <Link
                                  href={`/clientes/${m.origen_user_id}`}
                                  className="underline underline-offset-2"
                                >
                                  {m.origen_user_name ?? `#${m.origen_user_id}`}
                                </Link>
                              ) : (
                                <span>
                                  {m.origen_user_name ??
                                    m.cliente_nombre ??
                                    "—"}
                                </span>
                              )}
                              <Badge
                                variant="outline"
                                className="w-fit font-normal"
                              >
                                {
                                  RECOGIDA_FUENTE_LABELS[
                                    (m.fuente ?? "bga") as RecogidaFuente
                                  ]
                                }
                              </Badge>
                            </div>
                          </TableCell>
                          <TableCell>
                            {m.parqueadero_nombre ?? (
                              <span className="text-muted-foreground">
                                Sin asignar
                              </span>
                            )}
                          </TableCell>
                          <TableCell>{estadoInventarioLabel(m)}</TableCell>
                          <TableCell>
                            {plazo ? (
                              <Badge
                                variant="outline"
                                className={
                                  plazo.plazoVencido
                                    ? "border-red-300 text-red-800"
                                    : "border-amber-300 text-amber-800"
                                }
                              >
                                {plazo.plazoVencido
                                  ? "Vencido"
                                  : `${plazo.diasRestantes}d`}
                              </Badge>
                            ) : (
                              "—"
                            )}
                          </TableCell>
                          <TableCell>{nov}</TableCell>
                          <TableCell>
                            <Button
                              type="button"
                              variant="outline"
                              className="min-h-11"
                              onClick={() => openFicha(m.id)}
                            >
                              Abrir
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
              ) : filtradas.length > 0 ? (
              <ul className="flex flex-col gap-3">
                {localesVentana.map((m) => {
                  const plazo =
                    m.estado === "retenida"
                      ? getPlazoRecuperacion(m.fecha_recogida)
                      : null;
                  return (
                    <li
                      key={m.id}
                      className="rounded-xl border border-border p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 gap-3">
                          <MotoFotos moto={m} />
                          <div>
                          <p className="font-medium">
                            {m.placa ?? "Sin placa"}
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {m.modelo} {m.color}
                          </p>
                          <p className="mt-1 text-sm">
                            {m.origen_user_name ?? m.cliente_nombre ?? "—"}
                          </p>
                          <Badge
                            variant="outline"
                            className="mt-1 font-normal"
                          >
                            {
                              RECOGIDA_FUENTE_LABELS[
                                (m.fuente ?? "bga") as RecogidaFuente
                              ]
                            }
                            </Badge>
                          </div>
                        </div>
                        <Badge variant="outline">
                          {estadoInventarioLabel(m)}
                        </Badge>
                      </div>
                      <p className="mt-2 text-sm">
                        {m.parqueadero_nombre ?? "Sin ubicación"}
                        {plazo
                          ? plazo.plazoVencido
                            ? " · Plazo vencido"
                            : ` · ${plazo.diasRestantes}d restantes`
                          : ""}
                      </p>
                      <Button
                        type="button"
                        className="mt-3 min-h-11 w-full"
                        variant="outline"
                        onClick={() => openFicha(m.id)}
                      >
                        Abrir ficha
                      </Button>
                    </li>
                  );
                })}
              </ul>
              ) : null}
              {hayMas ? <CargarMas key={pagina} onVisible={cargarMas} /> : null}
              {filtradas.length === 0 ? (
                <Empty className="border border-dashed border-border">
                  <EmptyHeader>
                    <EmptyTitle>
                      {motos.length === 0 ? "Sin motos" : "Sin resultados"}
                    </EmptyTitle>
                    <EmptyDescription>
                      {motos.length === 0
                        ? "Agrega la primera moto al inventario."
                        : "Prueba otros filtros o la búsqueda."}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : null}
            </>
          )}
        </TabsContent>

        <TabsContent value="traslados" className="flex flex-col gap-4">
          {traslados.length === 0 ? (
            <Empty className="border border-dashed border-border">
              <EmptyHeader>
                <EmptyTitle>Sin traslados pendientes</EmptyTitle>
                <EmptyDescription>
                  Cuando envíes motos, aparecerán aquí para confirmar llegada.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            traslados.map((t) => (
              <article
                key={t.id}
                className="flex flex-col gap-3 rounded-xl border border-border p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">
                      {t.origen_nombre} → {t.destino_nombre}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {new Date(t.created_at).toLocaleString("es-CO")}
                      {t.creado_por ? ` · ${t.creado_por}` : ""}
                    </p>
                    {t.destino_direccion ? (
                      <p className="text-sm">{t.destino_direccion}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      className="min-h-11"
                      disabled={pending}
                      onClick={() =>
                        startTransition(async () => {
                          try {
                            const r = await confirmarRecogidaTrasladoLote({
                              trasladoId: t.id,
                              resultado: "recibida",
                            });
                            setStatusMsg(
                              `${r.count} moto(s) marcadas como recibidas.`,
                            );
                            toast.success("Llegada confirmada.");
                            router.refresh();
                          } catch (e) {
                            toast.error(
                              e instanceof Error
                                ? e.message
                                : "No se pudo confirmar.",
                            );
                          }
                        })
                      }
                    >
                      Recibir todas
                    </Button>
                  </div>
                </div>
                <ul className="flex flex-col gap-2">
                  {t.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-col gap-2 rounded-lg border border-border px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="text-sm">
                        <p className="font-medium">
                          {item.placa ?? "Sin placa"} · {item.modelo}{" "}
                          {item.color}
                        </p>
                        <p className="text-muted-foreground">
                          {item.estado === "enviada"
                            ? "En camino"
                            : item.estado === "recibida"
                              ? "Recibida"
                              : "No llegó"}
                        </p>
                      </div>
                      {item.estado === "enviada" ? (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            className="min-h-11"
                            disabled={pending}
                            onClick={() =>
                              startTransition(async () => {
                                try {
                                  await confirmarRecogidaTrasladoItem({
                                    itemId: item.id,
                                    resultado: "recibida",
                                  });
                                  setStatusMsg(
                                    `${item.placa ?? "Moto"} recibida.`,
                                  );
                                  toast.success("Recibida.");
                                  router.refresh();
                                } catch (e) {
                                  toast.error(
                                    e instanceof Error
                                      ? e.message
                                      : "Error al confirmar.",
                                  );
                                }
                              })
                            }
                          >
                            Llegó
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            className="min-h-11"
                            disabled={pending}
                            onClick={() =>
                              startTransition(async () => {
                                try {
                                  await confirmarRecogidaTrasladoItem({
                                    itemId: item.id,
                                    resultado: "no_llego",
                                  });
                                  setStatusMsg(
                                    `${item.placa ?? "Moto"} marcada como no llegó.`,
                                  );
                                  toast.success("Marcada como no llegó.");
                                  router.refresh();
                                } catch (e) {
                                  toast.error(
                                    e instanceof Error
                                      ? e.message
                                      : "Error al confirmar.",
                                  );
                                }
                              })
                            }
                          >
                            No llegó
                          </Button>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </article>
            ))
          )}
        </TabsContent>
      </Tabs>

      <RegistrarRecogidaDialog
        open={registrarOpen}
        onOpenChange={(open) => {
          setRegistrarOpen(open);
          if (!open) setRegistrarHit(null);
        }}
        parqueaderos={parqueaderos}
        initialHit={registrarHit}
      />
      <TrasladoDialog
        open={trasladoOpen}
        onOpenChange={setTrasladoOpen}
        parqueaderos={parqueaderos}
        motos={motos}
      />
    </div>
  );
}
