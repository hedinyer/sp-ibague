"use client";

import { MapPin } from "lucide-react";
import { cn } from "@/lib/utils";
import { bloquesParqueaderosPorCiudad } from "@/lib/recogidas/parqueadero-puntos";

export function ParqueaderoCiudadSelect({
  id,
  value,
  onChange,
  parqueaderos,
  excludeId,
  className,
  "aria-label": ariaLabel,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  parqueaderos: Array<{ id: number; nombre: string; slug: string }>;
  excludeId?: string;
  className?: string;
  "aria-label"?: string;
}) {
  const bloques = bloquesParqueaderosPorCiudad(parqueaderos, { excludeId });

  return (
    <div
      id={id}
      role="listbox"
      aria-label={ariaLabel}
      className={cn(
        "max-h-56 space-y-3 overflow-y-auto overscroll-contain rounded-2xl bg-muted/30 p-2 ring-1 ring-border/80",
        className,
      )}
    >
      {bloques.length === 0 ? (
        <p className="px-3 py-3 text-sm text-muted-foreground">
          No hay puntos disponibles.
        </p>
      ) : (
        bloques.map((bloque) => (
          <section
            key={bloque.ciudad}
            role="group"
            aria-label={bloque.ciudad}
            className="overflow-hidden rounded-2xl bg-card shadow-[0_1px_2px_oklch(0_0_0/0.04),0_4px_16px_oklch(0_0_0/0.06)] ring-1 ring-foreground/6"
          >
            <header className="sticky top-0 z-[1] flex items-center justify-between gap-2 border-b border-border/80 bg-primary px-3 py-2.5 text-primary-foreground">
              <p className="font-heading text-sm font-semibold tracking-tight">
                {bloque.ciudad}
              </p>
              <span className="shrink-0 rounded-full bg-primary-foreground/15 px-2 py-0.5 text-xs tabular-nums text-primary-foreground/80">
                {bloque.options.length}{" "}
                {bloque.options.length === 1 ? "punto" : "puntos"}
              </span>
            </header>
            <ul className="flex flex-col border-l-[3px] border-primary/25 pl-1">
              {bloque.options.map((option) => {
                const selected = value === option.value;
                return (
                  <li
                    key={option.value}
                    className="border-b border-border/50 last:border-b-0"
                  >
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      className={cn(
                        "flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left text-sm touch-manipulation outline-none hover:bg-muted/70 focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 motion-safe:active:scale-[0.99]",
                        selected && "bg-muted font-medium",
                      )}
                      onClick={() => onChange(option.value)}
                    >
                      <MapPin
                        className={cn(
                          "size-3.5 shrink-0 text-muted-foreground",
                          selected && "text-foreground",
                        )}
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {option.label}
                      </span>
                      {selected ? (
                        <span className="shrink-0 text-xs text-muted-foreground">
                          Elegido
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
