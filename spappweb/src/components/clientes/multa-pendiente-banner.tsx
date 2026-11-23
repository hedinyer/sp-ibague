import type { MultaPendienteResumen } from "@/lib/pipeline/types";
import { formatCop } from "@/lib/utils/format";

export function MultaPendienteBanner({
  multas,
  compact = false,
}: {
  multas: MultaPendienteResumen[];
  compact?: boolean;
}) {
  if (multas.length === 0) return null;

  return (
    <div
      className={
        compact
          ? "rounded-md border border-orange-200 bg-orange-50 px-2 py-1.5 text-sm text-orange-950"
          : "rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm text-orange-950"
      }
    >
      <p className="font-semibold">
        {multas.length === 1 ? "Tiene una multa" : `Tiene ${multas.length} multas`}
      </p>
      <ul className={compact ? "mt-0.5" : "mt-1 flex flex-col gap-0.5"}>
        {multas.map((multa) => (
          <li key={multa.id}>
            <span className="font-medium tabular-nums">{formatCop(multa.monto)}</span>
            {multa.motivo ? ` · ${multa.motivo}` : ""}
          </li>
        ))}
      </ul>
      {compact ? null : (
        <p className="mt-1 text-xs text-orange-900/80">
          Al pagar, primero se salda la multa y el resto va a la cuota.
        </p>
      )}
    </div>
  );
}
