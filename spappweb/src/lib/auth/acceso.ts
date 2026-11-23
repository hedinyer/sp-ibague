import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAgentAuthorized } from "@/lib/agent/auth";
import { headers } from "next/headers";
import { getSession, hasAdminAccess } from "@/lib/auth/session";
import { getVisitadorSession, hasVisitadorAccess } from "@/lib/auth/visitador-session";
import {
  tienePermiso,
  ubicacionesInventarioPermitidas,
  type UbicacionInventarioPermiso,
} from "@/lib/auth/permisos";

export type AccesoUsuario = {
  activo: boolean;
  esSuper: boolean;
  status: string;
  /** null = sin fila o permisos null (acceso completo del rol). */
  permisos: string[] | null;
  tieneFila: boolean;
  alcance: string | null;
};

export const loadAcceso = cache(async (userId: number): Promise<AccesoUsuario> => {
  const supabase = createAdminClient();
  const [{ data: user }, { data: fila }] = await Promise.all([
    supabase
      .from("users")
      .select("id, status, es_super, activo")
      .eq("id", userId)
      .maybeSingle(),
    supabase
      .from("usuario_acceso")
      .select("permisos, alcance_referral")
      .eq("user_id", userId)
      .maybeSingle(),
  ]);
  if (!user) {
    return {
      activo: false,
      esSuper: false,
      status: "",
      permisos: [],
      tieneFila: false,
      alcance: null,
    };
  }
  return {
    activo: user.activo !== false,
    esSuper: user.es_super === true,
    status: String(user.status ?? ""),
    permisos: fila ? ((fila.permisos as string[] | null) ?? null) : null,
    tieneFila: Boolean(fila),
    alcance: fila?.alcance_referral ? String(fila.alcance_referral) : null,
  };
});

async function agentePleno(): Promise<boolean> {
  try {
    const h = await headers();
    if (isAgentAuthorized(h.get("authorization"))) return true;
  } catch {
    // sin headers
  }
  try {
    const { isInAgentContext } = await import("@/lib/agent/agent-context");
    return isInAgentContext();
  } catch {
    return false;
  }
}

function sinPermiso(): never {
  redirect("/sin-permiso");
}

export async function requirePermiso(id: string | readonly string[]): Promise<void> {
  if (await agentePleno()) return;
  const ids = typeof id === "string" ? [id] : [...id];
  const soloVisitador = ids.every((item) => item.startsWith("visitador."));
  const session = await getSession();
  if (!soloVisitador && hasAdminAccess(session) && session.userId != null) {
    const acceso = await loadAcceso(session.userId);
    if (!acceso.activo) sinPermiso();
    const rol = acceso.status === "visitador" ? "visitador" : "admin";
    if (ids.some((item) => tienePermiso(acceso.permisos, item, acceso.esSuper, rol))) {
      return;
    }
    sinPermiso();
  }
  const visitador = await getVisitadorSession();
  if (hasVisitadorAccess(visitador)) {
    const acceso = await loadAcceso(visitador.userId);
    if (!acceso.activo) sinPermiso();
    if (ids.some((item) => tienePermiso(acceso.permisos, item, false, "visitador"))) {
      return;
    }
  }
  throw new Error("No autorizado");
}

export async function requireSuper(): Promise<{ userId: number; username: string }> {
  const session = await getSession();
  if (!hasAdminAccess(session) || session.userId == null) {
    throw new Error("No autorizado");
  }
  const acceso = await loadAcceso(session.userId);
  if (!acceso.activo || !acceso.esSuper) sinPermiso();
  return { userId: session.userId, username: session.username ?? "" };
}

/** null = todas las sedes de inventario. */
export async function getUbicacionesInventarioSesion(): Promise<
  UbicacionInventarioPermiso[] | null
> {
  if (await agentePleno()) return null;
  const session = await getSession();
  if (!hasAdminAccess(session) || session.userId == null) return null;
  const acceso = await loadAcceso(session.userId);
  return ubicacionesInventarioPermitidas(acceso.permisos, acceso.esSuper);
}
