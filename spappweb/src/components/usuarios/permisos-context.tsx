"use client";

import { createContext, useContext, useMemo } from "react";
import {
  tienePermiso,
  ubicacionesInventarioPermitidas,
  type UbicacionInventarioPermiso,
} from "@/lib/auth/permisos";
import { INVENTARIO_UBICACIONES } from "@/lib/pipeline/types";

type Valor = {
  permisos: string[] | null;
  esSuper: boolean;
};

const PermisosContext = createContext<Valor>({ permisos: null, esSuper: false });

export function PermisosProvider({
  permisos,
  esSuper,
  children,
}: Valor & { children: React.ReactNode }) {
  return (
    <PermisosContext.Provider value={{ permisos, esSuper }}>
      {children}
    </PermisosContext.Provider>
  );
}

export function usePermiso(id: string): boolean {
  const { permisos, esSuper } = useContext(PermisosContext);
  return tienePermiso(permisos, id, esSuper, "admin");
}

export function usePermisosValor() {
  return useContext(PermisosContext);
}

/**
 * Puntos cuyo stock puede manejar (editar / vender / sacar en traslado).
 * Si no hay recorte, las tres. Siempre puede ver cantidades en todos.
 */
export function useUbicacionesInventario(): UbicacionInventarioPermiso[] {
  const { permisos, esSuper } = useContext(PermisosContext);
  return useMemo(() => {
    const scoped = ubicacionesInventarioPermitidas(permisos, esSuper);
    return scoped ?? [...INVENTARIO_UBICACIONES];
  }, [permisos, esSuper]);
}
