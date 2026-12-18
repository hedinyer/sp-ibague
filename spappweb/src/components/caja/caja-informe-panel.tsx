"use client";

import { useTransition } from "react";
import { Printer } from "lucide-react";
import { toast } from "sonner";
import { getVentaProductoById } from "@/lib/actions/venta-producto-actions";
import { formatCop, formatDate, formatDateOnly } from "@/lib/utils/format";
import {
  consecutivosCuadran,
  formatConsecutivo,
} from "@/lib/caja/consecutivos";
import {
  efectivoEsperadoSinApertura,
  type CajaDetalleLinea,
  type CajaInformeIngresos,
  type CajaVisitasResumen,
} from "@/lib/caja/caja-informe";
import { printVentaProductoReceipt } from "@/lib/printing/venta-producto-receipt";
import { Button } from "@/components/ui/button";

function Line({
  label,
  value,
  count,
  sign,
  muted,
  negative,
}: {
  label: string;
  value: number;
  count?: number;
  sign?: "+" | "−";
  muted?: boolean;
  negative?: boolean;
}) {
  if (value === 0 && (count == null || count === 0)) return null;
  return (
    <div
      className={`flex items-center justify-between text-sm ${muted ? "text-muted-foreground" : ""}`}
    >
      <span>
        {label}
        {count != null && count > 0 ? ` (${count})` : ""}
      </span>
      <span
        className={`font-medium tabular-nums ${negative ? "text-destructive" : ""}`}
      >
        {sign ? `${sign} ` : ""}
        {formatCop(value)}
      </span>
    </div>
  );
}

function ventaProductoIdFromDetalle(id: string): string | null {
  return id.startsWith("tienda-") ? id.slice("tienda-".length) : null;
}

function DetalleLinea({ linea }: { linea: CajaDetalleLinea }) {
  const cuando = linea.soloFecha ? formatDateOnly(linea.at) : formatDate(linea.at);
  const ventaId = ventaProductoIdFromDetalle(linea.id);
  const puedeImprimir = Boolean(ventaId);
  const [printing, startPrint] = useTransition();

  function reimprimir() {
    if (!puedeImprimir) return;
    startPrint(async () => {
      try {
        if (ventaId) {
          const venta = await getVentaProductoById(ventaId);
          await printVentaProductoReceipt(venta);
        }
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "No se pudo imprimir la factura.",
        );
      }
    });
  }

  const recargo = Number(linea.recargoDatafono ?? 0) || 0;

  return (
    <li className="flex items-center justify-between gap-3 rounded border border-border px-2 py-1.5">
      <div className="min-w-0">
        <p className="truncate">{linea.etiqueta}</p>
        <p className="text-xs text-muted-foreground">
          {linea.medioLabel} · {cuando}
          {recargo > 0 ? ` · recargo ${formatCop(recargo)}` : ""}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {puedeImprimir ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground"
            disabled={printing}
            aria-label={`Ver e imprimir factura ${linea.etiqueta}`}
            title="Ver e imprimir factura (PDF)"
            onClick={reimprimir}
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        ) : null}
        <span className="tabular-nums font-medium text-green-700">
          +{formatCop(linea.monto)}
        </span>
      </div>
    </li>
  );
}

function Consecutivos({ informe }: { informe: CajaInformeIngresos }) {
  const a = informe.consecutivos;
  if (!a) return null;
  const cuadra = consecutivosCuadran(a);
  const totalSaltos = a.saltos.length + a.faltantesAntes.length;

  return (
    <div
      className={`flex flex-col gap-1 rounded-lg border p-3 ${
        cuadra ? "border-border bg-background" : "border-destructive/40 bg-destructive/5"
      }`}
    >
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        Tiques del turno
      </p>
      {a.desde == null ? (
        <p className="text-sm text-muted-foreground">Sin ventas de tienda.</p>
      ) : (
        <>
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Del</span>
            <span className="font-mono font-semibold tabular-nums">
              {formatConsecutivo(a.desde)}
            </span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Al</span>
            <span className="font-mono font-semibold tabular-nums">
              {formatConsecutivo(a.hasta)}
            </span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Tiques del rango</span>
            <span className="tabular-nums">{a.cantidad}</span>
          </div>
          {a.cantidadAnulada > 0 ? (
            <div className="flex flex-col gap-1 border-t border-border pt-2">
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Anulados</span>
                <span className="tabular-nums text-destructive">
                  {a.cantidadAnulada}
                </span>
              </div>
              <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground">
                {a.anulados.map((t) => (
                  <li key={t.consecutivo} className="flex gap-2">
                    <span className="font-mono tabular-nums">
                      {formatConsecutivo(t.consecutivo)}
                    </span>
                    <span className="min-w-0 truncate">
                      {t.motivo ?? "Sin motivo"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {!cuadra ? (
            <div className="border-t border-destructive/30 pt-2 text-xs font-medium text-destructive">
              Numeración rota: {totalSaltos} número
              {totalSaltos === 1 ? "" : "s"} sin tique
              {a.faltantesAntes.length > 0
                ? ` (antes del turno: ${a.faltantesAntes
                    .map((n) => formatConsecutivo(n))
                    .join(", ")})`
                : ""}
              {a.saltos.length > 0
                ? ` (dentro del turno: ${a.saltos
                    .map((n) => formatConsecutivo(n))
                    .join(", ")})`
                : ""}
              .
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

export function CajaInformePanel({
  informe,
  visitasResumen,
  title = "Informe de ingresos",
  compact = false,
}: {
  informe: CajaInformeIngresos;
  visitasResumen?: Pick<
    CajaVisitasResumen,
    "totalPendiente" | "pendientes" | "cobradas" | "totalCobradoSesion"
  >;
  title?: string;
  compact?: boolean;
}) {
  const { efectivo, nequi, davivienda, egresos } = informe;
  const visitasPendientes = visitasResumen?.totalPendiente ?? 0;
  const visitasCobradas = visitasResumen?.cobradas ?? [];
  const showVisitasBlock =
    informe.visitas.monto > 0 ||
    informe.visitas.cantidad > 0 ||
    visitasCobradas.length > 0 ||
    visitasPendientes > 0;
  const tieneTransferenciasIn = nequi.monto > 0 || davivienda.monto > 0;
  const tieneTransferenciasOut =
    nequi.pagosSalida > 0 || davivienda.pagosSalida > 0;
  const detalle = informe.detalle ?? [];

  return (
    <div className="flex flex-col gap-3">
      {title ? <p className="text-sm font-semibold">{title}</p> : null}

      <div className="flex flex-col gap-2 rounded-lg border border-border bg-background p-3">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Ingresos · efectivo en caja
        </p>
        <Line label="Apertura" value={efectivo.apertura} sign="+" muted />
        <Line label="Tienda · productos" value={efectivo.ventasProducto} sign="+" />
        <Line label="Vender · motos" value={efectivo.ventasMoto} sign="+" />
        <Line
          label="Tarifas (efectivo)"
          value={efectivo.pagosTarifaEfectivo ?? 0}
          sign="+"
        />
        <Line
          label="Otros cobros crédito (efectivo)"
          value={efectivo.pagosCreditoOtros ?? 0}
          sign="+"
        />
        <Line
          label="Visitas domiciliarias (efectivo)"
          value={efectivo.pagosVisitaEfectivo ?? 0}
          sign="+"
        />
        <Line label="Entradas manuales" value={efectivo.entradasManuales} sign="+" />
        <Line label="Salidas manuales" value={efectivo.salidasManuales} sign="−" negative />
        <Line label="Pagos registrados (efectivo)" value={efectivo.pagosSalida} sign="−" negative />
        {!compact ? (
          <div className="flex flex-col gap-1 border-t border-border pt-2">
            <div className="flex items-center justify-between text-sm font-semibold">
              <span>Efectivo esperado en cajón</span>
              <span className="tabular-nums">
                {formatCop(efectivo.esperadoEnCaja)}
              </span>
            </div>
            {efectivo.apertura > 0 ? (
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Del día (sin base, Excel)</span>
                <span className="font-medium tabular-nums">
                  {formatCop(efectivoEsperadoSinApertura(efectivo))}
                </span>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {showVisitasBlock ? (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-background p-3">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Visitas domiciliarias
          </p>
          <Line
            label="Cobradas hoy"
            value={informe.visitas.monto}
            count={informe.visitas.cantidad}
            sign="+"
          />
          <Line
            label="De ellas en efectivo"
            value={efectivo.pagosVisitaEfectivo ?? 0}
            sign="+"
          />
          {visitasPendientes > 0 ? (
            <Line
              label="Completadas · falta registrar"
              value={visitasPendientes}
              muted
            />
          ) : null}
          {!compact && visitasCobradas.length > 0 ? (
            <ul className="mt-1 flex max-h-40 flex-col gap-1 overflow-y-auto border-t border-border pt-2 text-sm">
              {visitasCobradas.map((v) => (
                <li
                  key={v.pagoId}
                  className="flex items-center justify-between gap-3"
                >
                  <span className="min-w-0 truncate">
                    {v.clienteNombre}
                    <span className="text-muted-foreground">
                      {" "}
                      · {v.medioLabel}
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {formatCop(v.monto)}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <Consecutivos informe={informe} />

      {(informe.fueraDeCaja ?? []).length > 0 ? (
        <div className="flex flex-col gap-1 rounded-lg border border-border bg-muted/40 p-3">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Registrado, no está en el cajón
          </p>
          {(informe.fueraDeCaja ?? []).map((linea) => (
            <div
              key={linea.id}
              className="flex items-center justify-between gap-3 text-sm text-muted-foreground"
            >
              <span className="min-w-0 truncate">{linea.etiqueta}</span>
              <span className="shrink-0 tabular-nums">{formatCop(linea.monto)}</span>
            </div>
          ))}
        </div>
      ) : null}

      {tieneTransferenciasIn ? (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-background p-3">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Ingresos · transferencias (no entran al cajón)
          </p>
          <Line
            label="Nequi"
            value={nequi.monto}
            count={nequi.cantidad}
            sign="+"
          />
          <Line
            label="Davivienda / Daviplata"
            value={davivienda.monto}
            count={davivienda.cantidad}
            sign="+"
          />
        </div>
      ) : null}

      {egresos.total > 0 ? (
        <div className="flex flex-col gap-2 rounded-lg border border-red-100 bg-red-50/50 p-3">
          <p className="text-xs font-medium uppercase tracking-wide text-red-700">
            Pagos / salidas del día
          </p>
          <Line
            label="Efectivo"
            value={egresos.efectivo}
            sign="−"
            negative
          />
          <Line label="Nequi" value={egresos.nequi} sign="−" negative />
          <Line
            label="Davivienda / Daviplata"
            value={egresos.davivienda}
            sign="−"
            negative
          />
          <div className="flex items-center justify-between border-t border-red-100 pt-2 text-sm font-semibold text-red-700">
            <span>Total pagos ({egresos.cantidad})</span>
            <span className="tabular-nums">−{formatCop(egresos.total)}</span>
          </div>
        </div>
      ) : null}

      {tieneTransferenciasOut && !compact ? (
        <p className="text-xs text-muted-foreground">
          Los pagos por Nequi o Davivienda no afectan el efectivo físico en caja.
        </p>
      ) : null}

      <div className="flex flex-col gap-1 rounded-lg border border-border bg-muted/50 p-3">
        <div className="flex items-center justify-between text-sm font-semibold">
          <span>Ingresos del día (efectivo + transferencias)</span>
          <span className="tabular-nums text-green-700">
            +{formatCop(informe.ingresosDia)}
          </span>
        </div>
        {egresos.total > 0 ? (
          <div className="flex items-center justify-between text-sm font-semibold">
            <span>Pagos del día</span>
            <span className="tabular-nums text-destructive">
              −{formatCop(informe.egresosDia)}
            </span>
          </div>
        ) : null}
        <div className="flex items-center justify-between border-t border-border pt-2 text-sm font-bold">
          <span>Neto del día</span>
          <span
            className={`tabular-nums ${informe.netoDia >= 0 ? "text-green-700" : "text-destructive"}`}
          >
            {formatCop(informe.netoDia)}
          </span>
        </div>
        {!compact ? (
          <div className="flex items-center justify-between border-t border-border pt-2 text-sm">
            <span className="text-muted-foreground">Total con apertura</span>
            <span className="font-medium tabular-nums">
              {formatCop(informe.totalRecaudado)}
            </span>
          </div>
        ) : null}
      </div>

      {!compact && detalle.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="text-xs font-medium text-muted-foreground">Detalle</p>
          <ul className="flex max-h-96 flex-col gap-1 overflow-y-auto text-sm">
            {detalle.map((p) => (
              <DetalleLinea key={p.id} linea={p} />
            ))}
          </ul>
        </div>
      ) : null}

      {!compact && informe.egresosDetalle.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="text-xs font-medium text-muted-foreground">
            Detalle de pagos
          </p>
          <ul className="max-h-32 flex flex-col gap-1 overflow-y-auto text-sm">
            {informe.egresosDetalle.map((e) => (
              <li
                key={e.id}
                className="flex items-center justify-between gap-3 rounded border border-border px-2 py-1.5"
              >
                <div className="min-w-0">
                  <p className="truncate">
                    {e.concepto}
                    {e.beneficiario ? ` · ${e.beneficiario}` : ""}
                    <span className="text-muted-foreground"> ({e.medioLabel})</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatDate(e.createdAt)}
                  </p>
                </div>
                <span className="shrink-0 tabular-nums font-medium text-destructive">
                  −{formatCop(e.monto)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
