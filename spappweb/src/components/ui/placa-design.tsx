"use client";

import type { ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** placadesign — placa moto CO: AAA-12A (3 letras, 2 dígitos, 1 letra). */
export function formatPlacaDesignInput(raw: string): string {
  const chars: string[] = [];
  for (const ch of raw.toUpperCase()) {
    if (chars.length >= 6) break;
    if (chars.length < 3) {
      if (/[A-Z]/.test(ch)) chars.push(ch);
    } else if (chars.length < 5) {
      if (/\d/.test(ch)) chars.push(ch);
    } else if (/[A-Z]/.test(ch)) {
      chars.push(ch);
    }
  }
  const s = chars.join("");
  return s.length > 3 ? `${s.slice(0, 3)}-${s.slice(3)}` : s;
}

export function placaDesignLimpia(q: string): string {
  return q.trim().toUpperCase().replace(/[\s-]/g, "");
}

type PlacaDesignProps = {
  id?: string;
  value: string;
  onValueChange: (formatted: string) => void;
  className?: string;
  inputProps?: Omit<
    ComponentProps<typeof Input>,
    "value" | "onChange" | "id" | "className"
  >;
};

/**
 * placadesign — input con aspecto de placa colombiana (amarillo, 2:1, COLOMBIA).
 * Usar este componente (o copiar estos tokens) cuando se pida “placadesign”.
 */
export function PlacaDesign({
  id,
  value,
  onValueChange,
  className,
  inputProps,
}: PlacaDesignProps) {
  const hintId = id ? `${id}-hint` : undefined;
  return (
    <div
      data-placadesign
      className={cn(
        "mx-auto aspect-[2/1] w-56 rounded-lg bg-[#FCDD09] p-1",
        "shadow-[0_2px_0_0_rgb(0_0_0_/0.25),0_6px_16px_rgb(0_0_0_/0.18)]",
        className,
      )}
    >
      <div className="flex h-full flex-col items-stretch justify-center rounded-md border-[3px] border-black px-2">
        <Input
          id={id}
          value={value}
          onChange={(e) => onValueChange(formatPlacaDesignInput(e.target.value))}
          placeholder="ABC-12D"
          maxLength={7}
          autoComplete="off"
          spellCheck={false}
          inputMode="text"
          aria-describedby={hintId}
          {...inputProps}
          className={cn(
            "h-auto min-h-0 flex-1 border-0 bg-transparent px-0 text-center",
            "font-black uppercase tracking-[0.08em] text-black",
            "text-[2.31rem] leading-none md:text-[2.31rem]",
            "placeholder:tracking-[0.08em] placeholder:text-black/35",
            "shadow-none outline-none",
            "focus-visible:border-0 focus-visible:ring-0",
            "dark:bg-transparent dark:text-black",
          )}
        />
        <p
          id={hintId}
          className="-mt-0.5 pb-0.5 text-center text-[8px] font-bold leading-none tracking-[0.28em] text-black"
        >
          COLOMBIA
        </p>
      </div>
    </div>
  );
}
