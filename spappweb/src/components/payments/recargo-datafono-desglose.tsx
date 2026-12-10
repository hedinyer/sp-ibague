"use client";

import {
  calcularRecargoDatafono,
  esMedioDatafono,
  totalConRecargoDatafono,
} from "@/lib/payments/recargo-datafono";
import { formatCop } from "@/lib/utils/format";

/** Desglose visual: base + 5% datáfono. El monto enviado al server sigue siendo la base. */
export function RecargoDatafonoDesglose({
  medio,
  base,
}: {
  medio: string | null | undefined;
  base: number;
}) {
  if (!esMedioDatafono(medio)) return null;
  const baseNum = Math.round(Number(base));
  if (!Number.isFinite(baseNum) || baseNum <= 0) return null;

  const recargo = calcularRecargoDatafono(baseNum);
  const total = totalConRecargoDatafono(baseNum);

  return (
    <div
      className="flex flex-col gap-0.5 text-xs tabular-nums text-muted-foreground"
      role="status"
    >
      <p>Base {formatCop(baseNum)}</p>
      <p>Recargo datáfono 5% {formatCop(recargo)}</p>
      <p className="font-medium text-foreground">
        Total a cobrar {formatCop(total)}
      </p>
    </div>
  );
}
