"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import {
  ArrowDownCircle,
  ArrowUpCircle,
  FileSpreadsheet,
  Lock,
  Printer,
  Unlock,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import {
  abrirCaja,
  getCajaPuntoCuadreHoy,
  getCajaSesionHoy,
  registrarMovimientoCaja,
  type CajaMovimientoRow,
  type CajaSesionState,
} from "@/lib/actions/caja-actions";
import {
  CajaArqueoDialog,
  CajaCerrarDialog,
  CuadreEfectivo,
} from "@/components/caja/caja-cerrar-dialog";
import { CajaHistorialPanel } from "@/components/caja/caja-historial-panel";
import { CajaInformePanel } from "@/components/caja/caja-informe-panel";
import { CajaPagosPanel } from "@/components/caja/caja-pagos-panel";
import { CajaVisitasPanel } from "@/components/caja/caja-visitas-panel";
import {
  buildCuadreExcelXlsx,
  cuadreExcelFilename,
  downloadCuadreExcel,
} from "@/lib/caja/export-cuadre-excel";
import { formatCop, formatDate } from "@/lib/utils/format";
import { printCajaMovimientoReceipt } from "@/lib/printing/caja-movimiento-receipt";
import { printOpenCashDrawer } from "@/lib/printing/open-cash-drawer";
import { cn } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";

type CajaVista = "cuadre" | "visitas" | "movimientos" | "historial";

const CAJA_VISTAS: { id: CajaVista; label: string }[] = [
  { id: "cuadre", label: "Cuadre" },
  { id: "visitas", label: "Visitas" },
  { id: "movimientos", label: "Movimientos" },
  { id: "historial", label: "Historial" },
];

function parseCopInput(raw: string): number | undefined {
  const n = Number(raw.replace(/\D/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

function MovimientoRow({
  mov,
  fechaSesion,
}: {
  mov: CajaMovimientoRow;
  fechaSesion: string | null;
}) {
  const [printing, startPrint] = useTransition();

  function handlePrint() {
    startPrint(async () => {
      try {
        await printCajaMovimientoReceipt({
          id: mov.id,
          tipo: mov.tipo,
          monto: mov.monto,
          concepto: mov.concepto,
          createdAt: mov.createdAt,
          usuario: mov.usuario,
          fechaSesion,
        });
      } catch {
        toast.error("No se pudo abrir la impresión del recibo.");
      }
    });
  }

  return (
    <li className="flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-sm hover:bg-muted/40">
      <span className="flex min-w-0 flex-col">
        <span className="flex items-center gap-1.5 truncate">
          {mov.tipo === "entrada" ? (
            <ArrowDownCircle
              className="h-3.5 w-3.5 shrink-0 text-green-600"
              aria-hidden="true"
            />
          ) : (
            <ArrowUpCircle
              className="h-3.5 w-3.5 shrink-0 text-destructive"
              aria-hidden="true"
            />
          )}
          {mov.concepto}
        </span>
        <span className="pl-5 text-xs text-muted-foreground">
          {formatDate(mov.createdAt)}
          {mov.usuario ? ` · ${mov.usuario}` : ""}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1">
        <span className="font-medium tabular-nums">
          {mov.tipo === "salida" ? "−" : "+"}
          {formatCop(mov.monto)}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-9 w-9 shrink-0"
          disabled={printing}
          onClick={handlePrint}
          aria-label={`Imprimir recibo de ${mov.concepto}`}
          title="Imprimir recibo"
        >
          <Printer className="h-4 w-4" aria-hidden="true" />
        </Button>
      </span>
    </li>
  );
}

export function CajaCuadrePanel() {
  const [sesion, setSesion] = useState<CajaSesionState | null>(null);
  const [cargando, setCargando] = useState(true);
  const [vista, setVista] = useState<CajaVista>("cuadre");
  const [excelPending, startExcelTransition] = useTransition();
  const [montoApertura, setMontoApertura] = useState("");
  const [notasApertura, setNotasApertura] = useState("");
  const [movTipo, setMovTipo] = useState<"entrada" | "salida">("entrada");
  const [movMonto, setMovMonto] = useState("");
  const [movConcepto, setMovConcepto] = useState("");
  const [arqueoOpen, setArqueoOpen] = useState(false);
  const [cerrarOpen, setCerrarOpen] = useState(false);
  const [confirmAbrirOpen, setConfirmAbrirOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [drawerPending, startDrawerTransition] = useTransition();

  // Shell-first: la sesión se carga en el cliente al montar (la página no
  // bloquea soft-nav esperando el cuadre completo).
  useEffect(() => {
    let cancelled = false;
    void getCajaSesionHoy()
      .then((state) => {
        if (!cancelled) setSesion(state);
      })
      .catch((err) => {
        if (!cancelled) {
          toast.error(
            err instanceof Error ? err.message : "No se pudo cargar el cuadre.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setCargando(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // El historial puede reabrir/editar la caja de hoy: al salir de esa vista
  // se vuelve a leer la sesión para que el cuadre refleje el cambio.
  function cambiarVista(next: CajaVista) {
    if (vista === "historial" && next !== "historial") {
      void getCajaSesionHoy()
        .then(setSesion)
        .catch(() => {});
    }
    setVista(next);
  }

  const montoAperturaNum = useMemo(
    () => parseCopInput(montoApertura),
    [montoApertura],
  );

  const puedeAbrir = montoAperturaNum != null && montoAperturaNum > 0;

  function requestAbrir() {
    if (montoAperturaNum == null || montoAperturaNum <= 0) {
      toast.error("El efectivo inicial debe ser mayor a 0.");
      return;
    }
    setConfirmAbrirOpen(true);
  }

  function handleAbrir() {
    const monto = parseCopInput(montoApertura);
    if (monto == null || monto <= 0) {
      toast.error("El efectivo inicial debe ser mayor a 0.");
      return;
    }
    startTransition(async () => {
      try {
        const next = await abrirCaja({
          montoApertura: monto,
          notas: notasApertura.trim() || undefined,
        });
        setSesion(next);
        setMontoApertura("");
        setNotasApertura("");
        setConfirmAbrirOpen(false);
        toast.success("Caja abierta.");
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "No se pudo abrir la caja.",
        );
      }
    });
  }

  function handleMovimiento() {
    if (!sesion) return;
    const monto = parseCopInput(movMonto);
    if (monto == null || monto <= 0) {
      toast.error("Indica un monto válido.");
      return;
    }
    if (!movConcepto.trim()) {
      toast.error("Indica el concepto del movimiento.");
      return;
    }
    startTransition(async () => {
      try {
        const { state, movimiento } = await registrarMovimientoCaja({
          sesionId: sesion.id,
          tipo: movTipo,
          monto,
          concepto: movConcepto.trim(),
        });
        setSesion(state);
        setMovMonto("");
        setMovConcepto("");

        const esEntrada = movTipo === "entrada";
        if (!movimiento) {
          toast.success(esEntrada ? "Entrada registrada." : "Salida registrada.");
          return;
        }

        // El recibo suele entregarse al cliente o a quien recibe el dinero:
        // se ofrece imprimir en el mismo momento del registro.
        toast.success(
          esEntrada ? "Entrada registrada." : "Salida registrada.",
          {
            action: {
              label: "Imprimir recibo",
              onClick: () => {
                void printCajaMovimientoReceipt({
                  id: movimiento.id,
                  tipo: movimiento.tipo,
                  monto: movimiento.monto,
                  concepto: movimiento.concepto,
                  createdAt: movimiento.createdAt,
                  usuario: movimiento.usuario,
                  fechaSesion: state?.fecha ?? sesion.fecha,
                }).catch(() => {
                  toast.error("No se pudo abrir la impresión del recibo.");
                });
              },
            },
            duration: 8000,
          },
        );
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : "No se pudo registrar el movimiento.",
        );
      }
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <nav
        aria-label="Caja: secciones"
        className="flex w-full gap-1 overflow-x-auto rounded-xl bg-muted p-1"
      >
        {CAJA_VISTAS.map(({ id, label }) => {
          const active = vista === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => cambiarVista(id)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "min-h-11 shrink-0 touch-manipulation rounded-lg px-3 py-2 text-center text-sm font-medium transition-colors sm:flex-1",
                active
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          );
        })}
      </nav>

      {cargando && vista !== "historial" ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      ) : null}

      {!cargando && vista === "cuadre" ? (
        <div className="flex flex-col gap-6">
          <section
            className="flex flex-col gap-4 rounded-2xl border border-border bg-background p-4 shadow-sm sm:p-5"
            aria-labelledby="caja-dinero-titulo"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2
                  id="caja-dinero-titulo"
                  className="flex flex-wrap items-center gap-2 text-lg font-semibold tracking-tight text-foreground"
                >
                  Dinero del día
                  {sesion ? (
                    sesion.abierta ? (
                      <Badge
                        variant="outline"
                        className="border-green-300 text-green-700"
                      >
                        <Unlock className="mr-1 h-3 w-3" aria-hidden="true" />
                        Abierta
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="border-border text-muted-foreground"
                      >
                        <Lock className="mr-1 h-3 w-3" aria-hidden="true" />
                        Cerrada
                      </Badge>
                    )
                  ) : (
                    <Badge
                      variant="outline"
                      className="border-amber-300 text-amber-700"
                    >
                      Sin abrir
                    </Badge>
                  )}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground text-pretty">
                  {sesion
                    ? `Apertura: ${formatDate(sesion.openedAt)}${
                        sesion.closedAt
                          ? ` · Cierre: ${formatDate(sesion.closedAt)}`
                          : ""
                      }`
                    : "Cuenta el efectivo y abre la caja para empezar el día."}
                </p>
              </div>
              {sesion?.abierta ? (
                <div className="rounded-xl border border-border bg-muted/30 px-4 py-3 text-right">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Esperado en caja
                  </p>
                  <p className="text-2xl font-bold tabular-nums tracking-tight">
                    {formatCop(sesion.efectivoEsperado)}
                  </p>
                </div>
              ) : null}
            </div>

            {!sesion ? (
              <div className="flex flex-col gap-3 rounded-xl border border-dashed border-amber-300/70 bg-amber-50/60 p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="caja-apertura-monto">
                      ¿Cuánto efectivo hay ahora?
                    </Label>
                    <Input
                      id="caja-apertura-monto"
                      className="min-h-11 bg-background"
                      inputMode="numeric"
                      placeholder="Ej. 200.000"
                      value={montoApertura}
                      onChange={(e) => setMontoApertura(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-col gap-2 sm:col-span-2">
                    <Label htmlFor="caja-apertura-notas">Nota (opcional)</Label>
                    <Textarea
                      id="caja-apertura-notas"
                      rows={2}
                      className="bg-background"
                      value={notasApertura}
                      onChange={(e) => setNotasApertura(e.target.value)}
                    />
                  </div>
                </div>
                <Button
                  type="button"
                  className="min-h-11 gap-2 active:scale-[0.96] motion-reduce:active:scale-100"
                  disabled={!puedeAbrir || pending}
                  onClick={requestAbrir}
                >
                  <Unlock className="h-4 w-4" aria-hidden="true" />
                  {pending ? "Abriendo…" : "Abrir caja"}
                </Button>
              </div>
            ) : (
              <CuadreEfectivo sesion={sesion} />
            )}
          </section>

          <section
            className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-4 shadow-sm sm:p-5"
            aria-labelledby="caja-cajon-titulo"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3
                  id="caja-cajon-titulo"
                  className="text-base font-semibold text-foreground"
                >
                  Cajón e impresora
                </h3>
                <p className="mt-1 text-sm text-muted-foreground text-pretty">
                  El cajón 3nStar va al puerto DK de la Epson (RJ11), no al PC.
                  En el driver de la impresora activa “abrir cajón después de
                  imprimir” y elige la TM-T20IV al imprimir.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 gap-2"
                disabled={drawerPending}
                onClick={() => {
                  startDrawerTransition(async () => {
                    try {
                      await printOpenCashDrawer();
                    } catch {
                      toast.error(
                        "No se pudo abrir la impresión. Elige la Epson TM-T20IV en el diálogo.",
                      );
                    }
                  });
                }}
              >
                <Wallet className="h-4 w-4" aria-hidden="true" />
                {drawerPending ? "Imprimiendo…" : "Abrir cajón"}
              </Button>
            </div>
          </section>

          {sesion ? (
            <section
              className="flex flex-col gap-3"
              aria-labelledby="caja-resumen-titulo"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3
                    id="caja-resumen-titulo"
                    className="text-base font-semibold text-foreground"
                  >
                    Resumen
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Cómo va el dinero del día.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 gap-2"
                  disabled={excelPending}
                  onClick={() => {
                    startExcelTransition(async () => {
                      try {
                        const data = await getCajaPuntoCuadreHoy();
                        if (!data) {
                          toast.error("No hay una sesión de caja activa hoy.");
                          return;
                        }
                        const bytes = buildCuadreExcelXlsx(data);
                        downloadCuadreExcel(
                          bytes,
                          cuadreExcelFilename(data.fecha),
                        );
                        toast.success("Excel del cuadre descargado.");
                      } catch (err) {
                        toast.error(
                          err instanceof Error
                            ? err.message
                            : "No se pudo generar el Excel.",
                        );
                      }
                    });
                  }}
                >
                  <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                  {excelPending ? "Generando…" : "Descargar Excel"}
                </Button>
              </div>
              <div className="rounded-2xl border border-border bg-background p-4 shadow-sm">
                <CajaInformePanel
                  informe={sesion.informe}
                  visitasResumen={sesion.visitasResumen}
                  title={sesion.abierta ? "Vista previa" : "Informe de cierre"}
                />
              </div>
              {!sesion.abierta ? (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 w-fit"
                  onClick={() => setArqueoOpen(true)}
                >
                  Ver e imprimir arqueo
                </Button>
              ) : null}
            </section>
          ) : null}

          {sesion?.abierta ? (
            <section
              className="flex flex-col gap-3 rounded-2xl border border-border bg-background p-4 shadow-sm sm:p-5"
              aria-labelledby="caja-cierre-titulo"
            >
              <div>
                <h3
                  id="caja-cierre-titulo"
                  className="text-base font-semibold text-foreground"
                >
                  Cerrar el día
                </h3>
                <p className="text-sm text-muted-foreground text-pretty">
                  Cuenta el efectivo, cierra la caja e imprime el arqueo.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-sm text-muted-foreground">
                  Esperado:{" "}
                  <span className="font-semibold tabular-nums text-foreground">
                    {formatCop(sesion.efectivoEsperado)}
                  </span>
                </p>
                <Button
                  type="button"
                  className="min-h-11 gap-2 active:scale-[0.96] motion-reduce:active:scale-100"
                  onClick={() => setCerrarOpen(true)}
                >
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  Cerrar caja
                </Button>
              </div>
            </section>
          ) : null}

          {sesion && !sesion.abierta && sesion.notasCierre ? (
            <p className="text-sm text-muted-foreground">
              <span className="font-medium text-foreground">
                Notas de cierre:
              </span>{" "}
              {sesion.notasCierre}
            </p>
          ) : null}
        </div>
      ) : null}

      {!cargando && vista === "visitas" ? (
        sesion ? (
          <section
            className="flex flex-col gap-3"
            aria-labelledby="caja-visitas-titulo"
          >
            <div>
              <h3
                id="caja-visitas-titulo"
                className="text-base font-semibold text-foreground"
              >
                Cobros de visitas
              </h3>
              <p className="text-sm text-muted-foreground">
                Pagos que llegan por visitadores.
              </p>
            </div>
            <CajaVisitasPanel sesion={sesion} onUpdated={setSesion} />
          </section>
        ) : (
          <p className="text-sm text-muted-foreground">
            Abre la caja para registrar cobros de visitas.
          </p>
        )
      ) : null}

      {vista === "historial" ? <CajaHistorialPanel /> : null}

      {!cargando && vista === "movimientos" ? (
        sesion ? (
          <div className="flex flex-col gap-6">
            {sesion.abierta ? (
              <section
                className="flex flex-col gap-3 rounded-2xl border border-dashed border-border bg-muted/15 p-4 sm:p-5"
                aria-labelledby="caja-meter-sacar-titulo"
              >
                <div>
                  <h3
                    id="caja-meter-sacar-titulo"
                    className="text-base font-semibold text-foreground"
                  >
                    Meter o sacar plata
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Solo movimientos manuales (cambio, retiro, gasto menor).
                  </p>
                </div>
                <div
                  role="group"
                  aria-label="Tipo de movimiento"
                  className="flex flex-wrap gap-2"
                >
                  <Button
                    type="button"
                    className="min-h-11"
                    variant={movTipo === "entrada" ? "default" : "outline"}
                    aria-pressed={movTipo === "entrada"}
                    onClick={() => setMovTipo("entrada")}
                  >
                    Meter plata
                  </Button>
                  <Button
                    type="button"
                    className="min-h-11"
                    variant={movTipo === "salida" ? "default" : "outline"}
                    aria-pressed={movTipo === "salida"}
                    onClick={() => setMovTipo("salida")}
                  >
                    Sacar plata
                  </Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="caja-mov-monto">¿Cuánto?</Label>
                    <Input
                      id="caja-mov-monto"
                      className="min-h-11 bg-background"
                      inputMode="numeric"
                      value={movMonto}
                      onChange={(e) => setMovMonto(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-col gap-2 sm:col-span-2">
                    <Label htmlFor="caja-mov-concepto">¿Para qué?</Label>
                    <Input
                      id="caja-mov-concepto"
                      className="min-h-11 bg-background"
                      placeholder="Ej. cambio, retiro, gasto menor…"
                      value={movConcepto}
                      onChange={(e) => setMovConcepto(e.target.value)}
                    />
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 w-fit"
                  disabled={pending}
                  onClick={handleMovimiento}
                >
                  {movTipo === "entrada"
                    ? "Registrar entrada"
                    : "Registrar salida"}
                </Button>
              </section>
            ) : null}

            {sesion.abierta ? (
              <section
                className="flex flex-col gap-3"
                aria-labelledby="caja-egresos-titulo"
              >
                <div>
                  <h3
                    id="caja-egresos-titulo"
                    className="text-base font-semibold text-foreground"
                  >
                    Otros egresos
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    Gastos registrados fuera del cuadre manual.
                  </p>
                </div>
                <CajaPagosPanel sesion={sesion} onUpdated={setSesion} />
              </section>
            ) : null}

            <section
              className="flex flex-col gap-2"
              aria-labelledby="caja-movs-titulo"
            >
              <h3
                id="caja-movs-titulo"
                className="text-base font-semibold text-foreground"
              >
                Movimientos del día
              </h3>
              {sesion.movimientos.length > 0 ? (
                <ul className="flex max-h-96 flex-col gap-1.5 overflow-y-auto rounded-2xl border border-border bg-background p-2">
                  {sesion.movimientos.map((m) => (
                    <MovimientoRow
                      key={m.id}
                      mov={m}
                      fechaSesion={sesion.fecha}
                    />
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Aún no hay movimientos manuales hoy.
                </p>
              )}
            </section>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Abre la caja para meter o sacar plata.
          </p>
        )
      ) : null}

      <AlertDialog open={confirmAbrirOpen} onOpenChange={setConfirmAbrirOpen}>
        <AlertDialogContent className="border-2 border-amber-400 bg-amber-50 sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-center text-lg text-amber-950">
              ¿El efectivo inicial es correcto?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-center text-amber-900">
              Mira bien el valor antes de abrir la caja. Si está mal, el cuadre
              del día saldrá errado.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-2 text-center">
            <p className="caja-monto-blink rounded-xl px-4 py-5 text-3xl font-black tabular-nums tracking-tight sm:text-4xl">
              {formatCop(montoAperturaNum ?? 0)}
            </p>
            <p className="text-xs font-medium uppercase tracking-wide text-amber-800">
              Confirma solo si contaste este efectivo
            </p>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>
              Revisar monto
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={pending}
              className="bg-amber-600 text-white hover:bg-amber-700"
              onClick={(e) => {
                e.preventDefault();
                handleAbrir();
              }}
            >
              {pending ? "Abriendo…" : "Sí, es correcto — abrir caja"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <CajaCerrarDialog
        open={cerrarOpen}
        onOpenChange={setCerrarOpen}
        sesion={sesion}
        onClosed={(state) => {
          setSesion(state);
          setArqueoOpen(true);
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
