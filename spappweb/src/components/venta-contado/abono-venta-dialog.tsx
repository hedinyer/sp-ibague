"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  addAbonoVentaMoto,
  type VentaMotoRow,
} from "@/lib/actions/venta-moto-actions";
import {
  VENTA_MEDIO_PAGO_LABELS,
  VENTA_MEDIO_PAGO_VALUES,
  type VentaMedioPago,
} from "@/lib/venta/medios-pago";
import { printVentaMotoReceipt } from "@/lib/printing/venta-moto-receipt";
import { formatCop } from "@/lib/utils/format";
import { RecargoDatafonoDesglose } from "@/components/payments/recargo-datafono-desglose";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface AbonoVentaDialogProps {
  venta: VentaMotoRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

function saldoRestante(venta: VentaMotoRow): number {
  if (venta.valorVenta == null) return 0;
  return Math.max(0, venta.valorVenta - venta.montoPagado);
}

export function AbonoVentaDialog({
  venta,
  open,
  onOpenChange,
  onSuccess,
}: AbonoVentaDialogProps) {
  return (
    <Dialog open={open && venta != null} onOpenChange={onOpenChange}>
      <DialogContent className="bg-background sm:max-w-sm">
        {venta ? (
          <AbonoForm
            key={venta.id}
            venta={venta}
            onOpenChange={onOpenChange}
            onSuccess={onSuccess}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function AbonoForm({
  venta,
  onOpenChange,
  onSuccess,
}: {
  venta: VentaMotoRow;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const saldo = saldoRestante(venta);
  const [monto, setMonto] = useState(() => String(saldo));
  const [medioPago, setMedioPago] = useState<VentaMedioPago>("efectivo");

  function parseMonto(raw: string): number {
    return Number(raw.replace(/\D/g, ""));
  }

  function submit() {
    const montoNum = parseMonto(monto);
    if (!montoNum || montoNum <= 0) {
      toast.error("Indica un monto válido.");
      return;
    }
    if (montoNum > saldo) {
      toast.error(`El abono no puede superar el saldo (${formatCop(saldo)}).`);
      return;
    }

    startTransition(async () => {
      try {
        const updated = await addAbonoVentaMoto(
          venta.id,
          montoNum,
          medioPago,
        );
        await printVentaMotoReceipt(updated);
        toast.success(
          saldoRestante(updated) > 0
            ? "Abono registrado e impreso."
            : "Venta saldada e impresa.",
        );
        onOpenChange(false);
        onSuccess?.();
        router.refresh();
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "No se pudo registrar.",
        );
      }
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Registrar abono</DialogTitle>
        <p className="text-sm text-muted-foreground">{venta.clienteNombre}</p>
      </DialogHeader>

      <div className="flex flex-col gap-4">
        <dl className="flex flex-col gap-2 rounded-lg border border-border bg-muted/50 p-3 text-sm">
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Precio</dt>
            <dd className="font-medium tabular-nums">
              {venta.valorVenta != null ? formatCop(venta.valorVenta) : "—"}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Pagado</dt>
            <dd className="font-medium tabular-nums">
              {formatCop(venta.montoPagado)}
            </dd>
          </div>
          <div className="flex justify-between gap-2 border-t border-border pt-2">
            <dt className="font-medium text-foreground">Saldo</dt>
            <dd className="font-semibold tabular-nums text-amber-700">
              {formatCop(saldo)}
            </dd>
          </div>
        </dl>

        <div className="flex flex-col gap-2">
          <Label htmlFor="abono-monto">Monto del abono</Label>
          <Input
            id="abono-monto"
            inputMode="numeric"
            value={monto}
            onChange={(e) => setMonto(e.target.value)}
            placeholder="0"
            autoFocus
          />
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-9"
              disabled={pending || saldo <= 0}
              onClick={() => setMonto(String(saldo))}
            >
              Todo ({formatCop(saldo)})
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <Label>Medio de pago</Label>
          <div
            role="group"
            aria-label="Medio de pago del abono"
            className="flex flex-wrap gap-2"
          >
            {VENTA_MEDIO_PAGO_VALUES.map((m) => (
              <Button
                key={m}
                type="button"
                className="min-h-11"
                variant={medioPago === m ? "default" : "outline"}
                aria-pressed={medioPago === m}
                disabled={pending}
                onClick={() => setMedioPago(m)}
              >
                {VENTA_MEDIO_PAGO_LABELS[m]}
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Solo efectivo entra al cuadre de la caja de hoy.
          </p>
          <RecargoDatafonoDesglose medio={medioPago} base={parseMonto(monto)} />
        </div>
      </div>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={() => onOpenChange(false)}
          disabled={pending}
        >
          Cancelar
        </Button>
        <Button
          type="button"
          className="bg-primary text-primary-foreground hover:bg-primary/80"
          onClick={submit}
          disabled={pending || saldo <= 0}
        >
          {pending ? "Guardando…" : "Registrar e imprimir"}
        </Button>
      </DialogFooter>
    </>
  );
}
