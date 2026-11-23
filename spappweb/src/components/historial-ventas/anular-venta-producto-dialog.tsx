"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban } from "lucide-react";
import { toast } from "sonner";
import {
  anularVentaProducto,
  type VentaProductoRow,
} from "@/lib/actions/venta-producto-actions";
import { formatConsecutivo } from "@/lib/caja/consecutivos";
import { formatCop } from "@/lib/utils/format";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface AnularVentaProductoDialogProps {
  venta: VentaProductoRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AnularVentaProductoDialog({
  venta,
  open,
  onOpenChange,
}: AnularVentaProductoDialogProps) {
  return (
    <Dialog open={open && venta != null} onOpenChange={onOpenChange}>
      <DialogContent className="bg-background sm:max-w-sm">
        {venta ? (
          <AnularForm
            key={venta.id}
            venta={venta}
            onOpenChange={onOpenChange}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function AnularForm({
  venta,
  onOpenChange,
}: {
  venta: VentaProductoRow;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [motivo, setMotivo] = useState("");
  const tique = formatConsecutivo(venta.consecutivo);
  const puedeAnular = motivo.trim().length >= 5;

  function submit() {
    if (!puedeAnular) {
      toast.error("Explica el motivo de la anulación.");
      return;
    }
    startTransition(async () => {
      try {
        await anularVentaProducto({ id: venta.id, motivo: motivo.trim() });
        toast.success(`Tique ${tique} anulado.`);
        onOpenChange(false);
        router.refresh();
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "No se pudo anular el tique.",
        );
      }
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Anular tique {tique}</DialogTitle>
        <p className="text-sm text-muted-foreground">
          {venta.clienteNombreReal ?? venta.clienteNombre}
        </p>
      </DialogHeader>

      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          El consecutivo no se borra: el tique queda anulado con su motivo y el
          stock vuelve al inventario. El dinero deja de sumar en la caja.
        </p>
        <dl className="flex flex-col gap-2 rounded-lg border border-border bg-muted/50 p-3 text-sm">
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Total</dt>
            <dd className="font-medium tabular-nums">
              {formatCop(venta.total)}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">Pagado</dt>
            <dd className="font-medium tabular-nums">
              {formatCop(venta.montoPagado)}
            </dd>
          </div>
        </dl>
        <div className="flex flex-col gap-2">
          <Label htmlFor="anular-venta-motivo">Motivo</Label>
          <Textarea
            id="anular-venta-motivo"
            rows={3}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Cobro duplicado, cliente devolvió, error de digitación…"
            autoFocus
          />
          <p className="text-xs text-muted-foreground">
            Mínimo 5 caracteres para habilitar la anulación.
          </p>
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
          variant="destructive"
          onClick={submit}
          disabled={pending || !puedeAnular}
        >
          <Ban className="mr-2 h-4 w-4" aria-hidden="true" />
          {pending ? "Anulando…" : "Anular tique"}
        </Button>
      </DialogFooter>
    </>
  );
}
