"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  FileSpreadsheet,
  Lock,
  Unlock,
} from "lucide-react";
import { toast } from "sonner";
import {
  actualizarMontoCierreCaja,
  getCajaPuntoCuadreBySesionId,
  getCajaSesionById,
  listCajaHistorial,
  reabrirCaja,
  registrarMovimientoCaja,
  type CajaHistorialItem,
  type CajaMovimientoRow,
  type CajaSesionState,
} from "@/lib/actions/caja-actions";
import {
  CajaArqueoDialog,
  CajaCerrarDialog,
  CuadreEfectivo,
} from "@/components/caja/caja-cerrar-dialog";
import { CajaInformePanel } from "@/components/caja/caja-informe-panel";
import { CajaPagosPanel } from "@/components/caja/caja-pagos-panel";
import {
  buildCuadreExcelXlsx,
  cuadreExcelFilename,
  downloadCuadreExcel,
} from "@/lib/caja/export-cuadre-excel";
import { formatCop, formatDate } from "@/lib/utils/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

function parseCopInput(raw: string): number | undefined {
  const n = Number(raw.replace(/\D/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

function MovimientoSimple({ mov }: { mov: CajaMovimientoRow }) {
  return (
    <li className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm">
      <span className="min-w-0 truncate">
        {mov.concepto}
        <span className="block text-xs text-muted-foreground">
          {formatDate(mov.createdAt)}
          {mov.usuario ? ` · ${mov.usuario}` : ""}
        </span>
      </span>
      <span className="shrink-0 font-medium tabular-nums">
        {mov.tipo === "salida" ? "−" : "+"}
        {formatCop(mov.monto)}
      </span>
    </li>
  );
}

export function CajaHistorialPanel() {
  const router = useRouter();
  const [items, setItems] = useState<CajaHistorialItem[] | null>(null);
  const [sesion, setSesion] = useState<CajaSesionState | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [pending, startTransition] = useTransition();
  const [excelPending, startExcel] = useTransition();
  const [cerrarOpen, setCerrarOpen] = useState(false);
  const [arqueoOpen, setArqueoOpen] = useState(false);
  const [cierreEditOpen, setCierreEditOpen] = useState(false);
  const [montoCierreEdit, setMontoCierreEdit] = useState("");
  const [notasCierreEdit, setNotasCierreEdit] = useState("");
  const [movTipo, setMovTipo] = useState<"entrada" | "salida">("entrada");
  const [movMonto, setMovMonto] = useState("");
  const [movConcepto, setMovConcepto] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoadingList(true);
    void listCajaHistorial()
      .then((rows) => {
        if (!cancelled) setItems(rows);
      })
      .catch((err) => {
        if (!cancelled) {
          toast.error(
            err instanceof Error ? err.message : "No se pudo cargar el historial.",
          );
          setItems([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function openSesion(id: string) {
    startTransition(async () => {
      try {
        const next = await getCajaSesionById(id);
        if (!next) {
          toast.error("No se encontró esa caja.");
          return;
        }
        setSesion(next);
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "No se pudo abrir esa caja.",
        );
      }
    });
  }

  function handleReabrir() {
    if (!sesion) return;
    startTransition(async () => {
      try {
        const next = await reabrirCaja(sesion.id);
        setSesion(next);
        setItems((prev) =>
          prev
            ? prev.map((row) =>
                row.id === next.id
                  ? {
                      ...row,
                      abierta: true,
                      closedAt: null,
                      montoCierre: null,
                    }
                  : row,
              )
            : prev,
        );
        router.refresh();
        toast.success("Caja reabierta. Puedes editar movimientos y egresos.");
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "No se pudo reabrir la caja.",
        );
      }
    });
  }

  function handleGuardarCierre() {
    if (!sesion) return;
    const monto = parseCopInput(montoCierreEdit);
    if (monto == null) {
      toast.error("Indica un monto de cierre válido.");
      return;
    }
    startTransition(async () => {
      try {
        const next = await actualizarMontoCierreCaja({
          sesionId: sesion.id,
          montoCierre: monto,
          notas: notasCierreEdit.trim() || undefined,
        });
        setSesion(next);
        setItems((prev) =>
          prev
            ? prev.map((row) =>
                row.id === next.id
                  ? { ...row, montoCierre: next.montoCierre }
                  : row,
              )
            : prev,
        );
        setCierreEditOpen(false);
        toast.success("Monto de cierre actualizado.");
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "No se pudo guardar el cierre.",
        );
      }
    });
  }

  function handleMovimiento() {
    if (!sesion?.abierta) return;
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
        const { state } = await registrarMovimientoCaja({
          sesionId: sesion.id,
          tipo: movTipo,
          monto,
          concepto: movConcepto.trim(),
        });
        if (state) setSesion(state);
        setMovMonto("");
        setMovConcepto("");
        toast.success(
          movTipo === "entrada" ? "Entrada registrada." : "Salida registrada.",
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

  function handleExcel() {
    if (!sesion) return;
    startExcel(async () => {
      try {
        const data = await getCajaPuntoCuadreBySesionId(sesion.id);
        if (!data) {
          toast.error("No se pudo armar el cuadre de ese día.");
          return;
        }
        const bytes = buildCuadreExcelXlsx(data);
        downloadCuadreExcel(bytes, cuadreExcelFilename(data.fecha));
        toast.success("Excel del cuadre descargado.");
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "No se pudo generar el Excel.",
        );
      }
    });
  }

  if (sesion) {
    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            className="min-h-11 gap-2"
            onClick={() => setSesion(null)}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Volver al listado
          </Button>
        </div>

        <section className="flex flex-col gap-4 rounded-2xl border border-border bg-background p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold tracking-tight">
                Caja del {sesion.fecha}
                {sesion.abierta ? (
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
                )}
              </h2>
              <p className="text-sm text-muted-foreground">
                Apertura {formatDate(sesion.openedAt)}
                {sesion.closedAt ? ` · Cierre ${formatDate(sesion.closedAt)}` : ""}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Esperado en caja
              </p>
              <p className="text-2xl font-semibold tabular-nums">
                {formatCop(sesion.efectivoEsperado)}
              </p>
              <CuadreEfectivo sesion={sesion} enColumna />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11 gap-2"
              disabled={excelPending}
              onClick={handleExcel}
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              {excelPending ? "Generando…" : "Descargar Excel"}
            </Button>
            {!sesion.abierta ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={pending}
                  onClick={handleReabrir}
                >
                  Reabrir caja
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => {
                    setMontoCierreEdit(
                      sesion.montoCierre != null
                        ? String(sesion.montoCierre)
                        : "",
                    );
                    setNotasCierreEdit(sesion.notasCierre ?? "");
                    setCierreEditOpen(true);
                  }}
                >
                  Cambiar cierre
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => setArqueoOpen(true)}
                >
                  Ver arqueo
                </Button>
              </>
            ) : (
              <Button
                type="button"
                className="min-h-11 gap-2"
                onClick={() => setCerrarOpen(true)}
              >
                <Lock className="h-4 w-4" aria-hidden="true" />
                Cerrar caja
              </Button>
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-border bg-background p-4 shadow-sm">
          <CajaInformePanel
            informe={sesion.informe}
            visitasResumen={sesion.visitasResumen}
            title={sesion.abierta ? "Vista previa" : "Informe de cierre"}
          />
        </section>

        {sesion.abierta ? (
          <>
            <section className="flex flex-col gap-3 rounded-2xl border border-dashed border-border bg-muted/15 p-4 sm:p-5">
              <h3 className="text-base font-semibold">Meter o sacar plata</h3>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  className="min-h-11"
                  variant={movTipo === "entrada" ? "default" : "outline"}
                  onClick={() => setMovTipo("entrada")}
                >
                  Entrada (+)
                </Button>
                <Button
                  type="button"
                  className="min-h-11"
                  variant={movTipo === "salida" ? "default" : "outline"}
                  onClick={() => setMovTipo("salida")}
                >
                  Salida (−)
                </Button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="hist-mov-monto">Monto</Label>
                  <Input
                    id="hist-mov-monto"
                    className="min-h-11 bg-background"
                    inputMode="numeric"
                    value={movMonto}
                    onChange={(e) => setMovMonto(e.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-2 sm:col-span-2">
                  <Label htmlFor="hist-mov-concepto">Concepto</Label>
                  <Input
                    id="hist-mov-concepto"
                    className="min-h-11 bg-background"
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
                Registrar movimiento
              </Button>
            </section>

            <section className="flex flex-col gap-3">
              <h3 className="text-base font-semibold">Egresos</h3>
              <CajaPagosPanel sesion={sesion} onUpdated={setSesion} />
            </section>
          </>
        ) : null}

        <section className="flex flex-col gap-2">
          <h3 className="text-base font-semibold">Movimientos del día</h3>
          {sesion.movimientos.length > 0 ? (
            <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto rounded-2xl border border-border bg-background p-2">
              {sesion.movimientos.map((m) => (
                <MovimientoSimple key={m.id} mov={m} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              Sin movimientos manuales ese día.
            </p>
          )}
        </section>

        <Dialog open={cierreEditOpen} onOpenChange={setCierreEditOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Cambiar monto de cierre</DialogTitle>
            </DialogHeader>
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-2">
                <Label htmlFor="hist-cierre-monto">Efectivo contado</Label>
                <Input
                  id="hist-cierre-monto"
                  className="min-h-11"
                  inputMode="numeric"
                  value={montoCierreEdit}
                  onChange={(e) => setMontoCierreEdit(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="hist-cierre-notas">Notas (opcional)</Label>
                <Input
                  id="hist-cierre-notas"
                  className="min-h-11"
                  value={notasCierreEdit}
                  onChange={(e) => setNotasCierreEdit(e.target.value)}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                Esperado: {formatCop(sesion.efectivoEsperado)}
              </p>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCierreEditOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={pending}
                onClick={handleGuardarCierre}
              >
                Guardar
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <CajaCerrarDialog
          open={cerrarOpen}
          onOpenChange={setCerrarOpen}
          sesion={sesion}
          onClosed={(state) => {
            if (state) {
              setSesion(state);
              setItems((prev) =>
                prev
                  ? prev.map((row) =>
                      row.id === state.id
                        ? {
                            ...row,
                            abierta: false,
                            closedAt: state.closedAt,
                            montoCierre: state.montoCierre,
                          }
                        : row,
                    )
                  : prev,
              );
            }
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

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">Historial de caja</h2>
        <p className="text-sm text-muted-foreground">
          Días anteriores: ver cuadre, descargar Excel, reabrir o ajustar el
          cierre.
        </p>
      </div>

      {loadingList ? (
        <p className="text-sm text-muted-foreground">Cargando…</p>
      ) : !items || items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aún no hay sesiones de caja.</p>
      ) : (
        <ul className="divide-y rounded-2xl border border-border bg-background">
          {items.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                className="flex w-full min-h-14 items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40"
                disabled={pending}
                onClick={() => openSesion(row.id)}
              >
                <span className="min-w-0">
                  <span className="block font-medium tabular-nums">
                    {row.fecha}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Apertura {formatCop(row.montoApertura)}
                    {row.montoCierre != null
                      ? ` · Cierre ${formatCop(row.montoCierre)}`
                      : ""}
                  </span>
                </span>
                {row.abierta ? (
                  <Badge
                    variant="outline"
                    className="shrink-0 border-green-300 text-green-700"
                  >
                    Abierta
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="shrink-0 text-muted-foreground"
                  >
                    Cerrada
                  </Badge>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
