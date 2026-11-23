"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  lookupClientePorPlacaAction,
  type ClientePorPlacaHit,
} from "@/lib/actions/cliente-placa-actions";
import { normalizarPlaca } from "@/lib/gps/placaGps";

function looksLikePlaca(q: string): boolean {
  const p = normalizarPlaca(q);
  return /^[A-Z]{3}\d{2}[A-Z0-9]?$/.test(p);
}

/** Al escribir una placa válida, rellena datos desde el inventario local. */
export function useClientePorPlaca(
  placa: string,
  onFill: (hit: ClientePorPlacaHit) => void,
  enabled = true,
) {
  const [pending, startTransition] = useTransition();
  const [fuente, setFuente] = useState<"local" | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const lastOkRef = useRef("");
  const seqRef = useRef(0);
  const onFillRef = useRef(onFill);
  onFillRef.current = onFill;

  const buscar = useCallback(
    (raw?: string, opts?: { silent?: boolean }) => {
      if (!enabled) return;
      const norm = normalizarPlaca(raw ?? placa);
      if (!looksLikePlaca(norm)) {
        setFuente(null);
        setStatus(null);
        return;
      }

      const seq = ++seqRef.current;
      startTransition(async () => {
        try {
          const hit = await lookupClientePorPlacaAction(norm);
          if (seq !== seqRef.current) return;
          if (!hit) {
            setFuente(null);
            setStatus("No encontramos esa placa");
            if (!opts?.silent) {
              toast.message("No encontramos esa placa");
            }
            return;
          }
          lastOkRef.current = normalizarPlaca(hit.placa) || norm;
          setFuente(hit.fuente);
          setStatus("Datos cargados");
          onFillRef.current(hit);
          if (!opts?.silent) {
            toast.success(`Datos de ${hit.nombre}`);
          }
        } catch (err) {
          if (seq !== seqRef.current) return;
          setFuente(null);
          setStatus("No se pudo buscar la placa");
          toast.error(
            err instanceof Error ? err.message : "No se pudo buscar la placa",
          );
        }
      });
    },
    [enabled, placa],
  );

  useEffect(() => {
    if (!enabled) return;
    const norm = normalizarPlaca(placa);
    if (!looksLikePlaca(norm)) {
      setFuente(null);
      setStatus(null);
      return;
    }
    if (norm === lastOkRef.current) return;

    const t = window.setTimeout(() => buscar(norm, { silent: false }), 350);
    return () => window.clearTimeout(t);
  }, [placa, enabled, buscar]);

  return { pending, fuente, status, buscar };
}
