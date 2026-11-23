"use client";

import { useMemo, useState, useTransition } from "react";
import { Ban, CircleDollarSign, Printer, Search, User } from "lucide-react";
import { toast } from "sonner";
import { type VentaProductoRow } from "@/lib/actions/venta-producto-actions";
import { VENTA_MEDIO_PAGO_LABELS } from "@/lib/venta/medios-pago";
import { formatConsecutivo } from "@/lib/caja/consecutivos";
import { printVentaProductoReceipt } from "@/lib/printing/venta-producto-receipt";
import { formatCop, formatDate } from "@/lib/utils/format";
import { AbonoVentaProductoDialog } from "@/components/historial-ventas/abono-venta-producto-dialog";
import { AnularVentaProductoDialog } from "@/components/historial-ventas/anular-venta-producto-dialog";
import { usePermiso } from "@/components/usuarios/permisos-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function searchableText(venta: VentaProductoRow): string {
  return normalize(
    [
      formatConsecutivo(venta.consecutivo),
      String(venta.consecutivo),
      venta.clienteNombre,
      venta.clienteNombreReal ?? "",
      venta.clienteCedula ?? "",
      venta.clienteCelular,
      venta.motoPlaca ?? "",
      venta.motoModelo ?? "",
      venta.medioPago,
      VENTA_MEDIO_PAGO_LABELS[venta.medioPago],
      venta.notas ?? "",
      ...venta.items.flatMap((i) => [i.nombre, i.sku]),
    ].join(" "),
  );
}

export function HistorialVentasClient({
  ventas,
}: {
  ventas: VentaProductoRow[];
}) {
  const [query, setQuery] = useState("");
  const [abonoVenta, setAbonoVenta] = useState<VentaProductoRow | null>(null);
  const [anularVenta, setAnularVenta] = useState<VentaProductoRow | null>(
    null,
  );
  const puedeAnular = usePermiso("historial_ventas.anular");

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return ventas;
    const terms = q.split(/\s+/);
    return ventas.filter((venta) => {
      const haystack = searchableText(venta);
      return terms.every((term) => haystack.includes(term));
    });
  }, [ventas, query]);

  const totalVendido = filtered
    .filter((v) => !v.anuladaAt)
    .reduce((sum, v) => sum + v.total, 0);
  const totalUnidades = filtered
    .filter((v) => !v.anuladaAt)
    .reduce(
      (sum, v) => sum + v.items.reduce((s, i) => s + i.cantidad, 0),
      0,
    );

  const anuladas = filtered.filter((v) => v.anuladaAt).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="relative" role="search">
        <label htmlFor="historial-buscar" className="sr-only">
          Buscar en el historial
        </label>
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          id="historial-buscar"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar por cliente, placa, producto, medio…"
          className="min-h-11 pl-9"
          inputMode="search"
          autoComplete="off"
        />
      </div>

      {ventas.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-4">
          <Stat label="Ventas" value={String(filtered.length - anuladas)} />
          <Stat label="Anuladas" value={String(anuladas)} />
          <Stat label="Unidades" value={String(totalUnidades)} />
          <Stat label="Total" value={formatCop(totalVendido)} />
        </div>
      ) : null}
      <p className="text-sm text-muted-foreground" role="status">
        {query.trim()
          ? `Quedan ${filtered.length} de ${ventas.length} ventas`
          : `${ventas.length} ventas`}
      </p>

      {filtered.length === 0 ? (
        <Empty className="border border-dashed border-border">
          <EmptyHeader>
            <EmptyTitle>
              {ventas.length === 0 ? "Aún no hay ventas" : "No aparece nada"}
            </EmptyTitle>
            <EmptyDescription>
              {ventas.length === 0
                ? "Cuando vendas en Vender, aparecen aquí."
                : "Prueba otra búsqueda o bórrala."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {filtered.map((venta) => (
            <VentaCard
              key={venta.id}
              venta={venta}
              puedeAnular={puedeAnular}
              onAbonar={() => setAbonoVenta(venta)}
              onAnular={() => setAnularVenta(venta)}
            />
          ))}
        </div>
      )}

      <AbonoVentaProductoDialog
        venta={abonoVenta}
        open={abonoVenta != null}
        onOpenChange={(open) => {
          if (!open) setAbonoVenta(null);
        }}
      />

      <AnularVentaProductoDialog
        venta={anularVenta}
        open={anularVenta != null}
        onOpenChange={(open) => {
          if (!open) setAnularVenta(null);
        }}
      />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card className="border-border shadow-none">
      <CardContent className="p-4">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="mt-1 text-lg font-semibold">{value}</p>
      </CardContent>
    </Card>
  );
}

function PhotoThumb({ src, alt }: { src: string | null; alt: string }) {
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt={alt} className="h-full w-full object-cover" />
    );
  }
  return (
    <div className="flex h-full w-full items-center justify-center bg-muted text-muted-foreground">
      <User className="h-8 w-8" aria-hidden="true" />
    </div>
  );
}

function VentaCard({
  venta,
  puedeAnular,
  onAbonar,
  onAnular,
}: {
  venta: VentaProductoRow;
  puedeAnular: boolean;
  onAbonar: () => void;
  onAnular: () => void;
}) {
  const [printing, startPrint] = useTransition();
  const anulada = venta.anuladaAt != null;
  const saldo = venta.total - venta.montoPagado;
  const titulo =
    venta.clienteNombreReal ??
    (venta.motoPlaca && venta.clienteNombre.toUpperCase() === venta.motoPlaca
      ? venta.motoPlaca
      : venta.clienteNombre);
  const subtituloParts = [
    venta.motoPlaca && venta.clienteNombreReal
      ? `Placa ${venta.motoPlaca}`
      : null,
    venta.motoModelo
      ? `${venta.motoModelo}${venta.motoColor ? ` · ${venta.motoColor}` : ""}`
      : null,
    venta.clienteCelular,
    venta.clienteCedula ? `CC ${venta.clienteCedula}` : null,
  ].filter(Boolean);

  function handlePrint() {
    startPrint(async () => {
      try {
        await printVentaProductoReceipt(venta);
      } catch {
        toast.error("No se pudo abrir la impresión de la factura.");
      }
    });
  }

  return (
    <Card className="border-border shadow-none">
      <CardContent className="flex flex-col gap-3 p-4">
        <div className="flex items-start gap-3">
          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-border">
            <PhotoThumb src={venta.clienteSelfieUrl} alt={`Foto de ${titulo}`} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 font-medium">
              <span className="tabular-nums text-xs text-muted-foreground">
                {formatConsecutivo(venta.consecutivo)}
              </span>
              <span className="truncate">{titulo}</span>
            </p>
            {subtituloParts.length > 0 ? (
              <p className="text-xs text-muted-foreground">
                {subtituloParts.join(" · ")}
              </p>
            ) : null}
            <p className="mt-1 text-xs text-muted-foreground">
              {formatDate(venta.createdAt)} ·{" "}
              {VENTA_MEDIO_PAGO_LABELS[venta.medioPago]}
            </p>
            {anulada ? (
              <p className="mt-1 text-xs font-medium text-destructive">
                Anulada
                {venta.anulacionMotivo ? ` · ${venta.anulacionMotivo}` : ""}
              </p>
            ) : null}
          </div>
          <p
            className={`shrink-0 text-base font-semibold tabular-nums ${
              anulada ? "text-muted-foreground line-through" : ""
            }`}
          >
            {formatCop(venta.total)}
          </p>
        </div>
        <ul className="flex flex-col gap-1 border-t border-border pt-3 text-sm">
          {venta.items.map((item) => (
            <li key={item.id} className="flex justify-between gap-2">
              <span className="truncate">
                {item.cantidad}× {item.nombre}
              </span>
              <span className="shrink-0 tabular-nums">
                {formatCop(item.precioUnitario * item.cantidad)}
              </span>
            </li>
          ))}
        </ul>
        {saldo > 0 && !anulada ? (
          <p className="text-xs text-amber-700">
            Falta por pagar {formatCop(saldo)}
          </p>
        ) : null}
        <div className="flex flex-col gap-2 sm:flex-row">
          {saldo > 0 && !anulada ? (
            <Button
              type="button"
              className="min-h-11 w-full bg-primary text-primary-foreground hover:bg-primary/80 sm:flex-1"
              onClick={onAbonar}
            >
              <CircleDollarSign className="mr-2 h-4 w-4" aria-hidden="true" />
              Abonar
            </Button>
          ) : null}
          {!anulada && puedeAnular ? (
            <Button
              type="button"
              variant="outline"
              className="min-h-11 w-full sm:flex-1"
              onClick={onAnular}
            >
              <Ban className="mr-2 h-4 w-4" aria-hidden="true" />
              Anular
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            className="min-h-11 w-full sm:flex-1"
            disabled={printing}
            onClick={handlePrint}
          >
            <Printer className="mr-2 h-4 w-4" aria-hidden="true" />
            {printing ? "Imprimiendo…" : "Reimprimir"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
