import type { ComponentType, ReactNode } from "react";
import { cn } from "@/lib/utils";

type Tono = "neutral" | "success" | "warning" | "danger" | "info";

const TONO_ICONO: Record<Tono, string> = {
  neutral:
    "bg-muted text-muted-foreground ring-1 ring-border dark:bg-muted/60",
  success:
    "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900",
  warning:
    "bg-amber-50 text-amber-700 ring-1 ring-amber-100 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900",
  danger:
    "bg-destructive/10 text-destructive ring-1 ring-destructive/15 dark:bg-destructive/20 dark:ring-destructive/25",
  info: "bg-sky-50 text-sky-700 ring-1 ring-sky-100 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-900",
};

const TONO_BADGE: Record<Tono, string> = {
  neutral: "bg-muted text-muted-foreground",
  success:
    "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
  warning:
    "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
  danger: "bg-destructive/10 text-destructive dark:bg-destructive/20",
  info: "bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300",
};

const TONO_VALOR: Record<Tono, string> = {
  neutral: "text-foreground",
  success: "text-emerald-700 dark:text-emerald-300",
  warning: "text-amber-700 dark:text-amber-300",
  danger: "text-destructive",
  info: "text-sky-700 dark:text-sky-300",
};

/** Icono cuadrado redondeado, como los featured icons de Untitled UI. */
export function CajaFeaturedIcon({
  icon: Icon,
  tono = "neutral",
  className,
}: {
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" }>;
  tono?: Tono;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "flex size-10 shrink-0 items-center justify-center rounded-xl",
        TONO_ICONO[tono],
        className,
      )}
    >
      <Icon className="size-5" aria-hidden="true" />
    </span>
  );
}

/** Badge suave con punto de color, en vez de borde de color. */
export function CajaBadge({
  children,
  tono = "neutral",
}: {
  children: ReactNode;
  tono?: Tono;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        TONO_BADGE[tono],
      )}
    >
      <span className="size-1.5 rounded-full bg-current opacity-70" />
      {children}
    </span>
  );
}

/** Cifra grande con etiqueta pequeña. */
export function CajaMetrica({
  label,
  value,
  hint,
  tono = "neutral",
  className,
}: {
  label: ReactNode;
  value: string;
  hint?: ReactNode;
  tono?: Tono;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-1 rounded-xl bg-muted/40 px-4 py-3",
        className,
      )}
    >
      <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <span
        className={cn(
          "text-2xl leading-tight font-semibold tabular-nums tracking-tight",
          TONO_VALOR[tono],
        )}
      >
        {value}
      </span>
      {hint ? (
        <span className="text-xs text-muted-foreground">{hint}</span>
      ) : null}
    </div>
  );
}

/** Fila de desglose: etiqueta a la izquierda, cifra tabular a la derecha. */
export function CajaFila({
  label,
  value,
  muted,
  tono = "neutral",
  fuerte,
  className,
}: {
  label: ReactNode;
  value: string;
  muted?: boolean;
  tono?: Tono;
  fuerte?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 py-2 text-sm",
        className,
      )}
    >
      <span className={muted ? "text-muted-foreground" : "text-foreground"}>
        {label}
      </span>
      <span
        className={cn(
          "shrink-0 tabular-nums",
          fuerte ? "font-semibold" : "font-medium",
          TONO_VALOR[tono],
        )}
      >
        {value}
      </span>
    </div>
  );
}

/** Cabecera titulo + descripción de una sección. */
export function CajaSeccionHeader({
  titulo,
  descripcion,
  id,
  accion,
}: {
  titulo: ReactNode;
  descripcion?: ReactNode;
  id?: string;
  accion?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h3 id={id} className="text-base font-semibold text-foreground">
          {titulo}
        </h3>
        {descripcion ? (
          <p className="text-sm text-muted-foreground text-pretty">
            {descripcion}
          </p>
        ) : null}
      </div>
      {accion ? <div className="shrink-0">{accion}</div> : null}
    </div>
  );
}

/** Card base de Caja: una sola superficie, sin caja dentro de caja. */
export function CajaCard({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-4 rounded-2xl border border-border bg-background p-4 shadow-xs sm:p-5",
        className,
      )}
    >
      {children}
    </div>
  );
}
