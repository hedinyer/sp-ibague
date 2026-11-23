import "server-only";

import { timingSafeEqual } from "node:crypto";
import { getIronSession, type SessionOptions } from "iron-session";
import { cookies } from "next/headers";
import { getSession } from "@/lib/auth/session";
import { getVisitadorSession } from "@/lib/auth/visitador-session";
import { createAdminClient } from "@/lib/supabase/admin";
import { SESSION_SECRET } from "@/lib/supabase/env";

/** Solo en el servidor. No importar este archivo desde un componente de cliente. */
const ACCIONES_CLAVE = "7ixZ9PM";

const TIPOS = new Set(["clic", "texto", "navegacion", "accion"]);
const CLAVE_SECRETA = /password|contrase|token|authorization|secret|cookie|clave/i;

export const accionesVistaOptions: SessionOptions = {
  password: SESSION_SECRET,
  cookieName: "spapp_acciones_vista",
  cookieOptions: {
    secure: process.env.NODE_ENV === "production",
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 12,
  },
};

export async function getAccionesVista() {
  return getIronSession<{ abierta?: boolean }>(
    await cookies(),
    accionesVistaOptions,
  );
}

export function claveAccionesOk(raw: string): boolean {
  const clave = raw.trim();
  const a = Buffer.from(clave);
  const b = Buffer.from(ACCIONES_CLAVE);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export type EventoEntrante = {
  tipo?: string;
  ruta?: string;
  etiqueta?: string;
  detalle?: unknown;
};

function recortar(value: string, max: number): string {
  return value.length > max ? value.slice(0, max) : value;
}

function ocultarEnTexto(value: string): string {
  if (/postgres(ql)?:\/\//i.test(value) || value.includes(ACCIONES_CLAVE)) {
    return "[omitido]";
  }
  return value
    .replace(
      /("(?:password|contrase\w*|token|authorization|secret|cookie)"\s*:\s*")[^"]*/gi,
      "$1[omitido]",
    )
    .replace(
      /((?:password|contrase\w*|token|secret|cookie|clave)=)[^&\s"]*/gi,
      "$1[omitido]",
    );
}

export function redactar(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[recortado]";
  if (typeof value === "string") return recortar(ocultarEnTexto(value), 1500);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (value == null) return null;
  if (Array.isArray(value)) {
    return value.slice(0, 30).map((item) => redactar(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value).slice(0, 40)) {
      out[key] = CLAVE_SECRETA.test(key) ? "[omitido]" : redactar(item, depth + 1);
    }
    return out;
  }
  return null;
}

async function quien(): Promise<{ user_id: number | null; usuario: string | null }> {
  try {
    const admin = await getSession();
    if (admin.isLoggedIn && admin.userId != null) {
      return { user_id: admin.userId, usuario: admin.username?.trim() || null };
    }
  } catch {
    // sin sesión admin
  }
  try {
    const visitador = await getVisitadorSession();
    if (visitador.isLoggedIn && visitador.userId != null) {
      return {
        user_id: visitador.userId,
        usuario: visitador.username?.trim() || null,
      };
    }
  } catch {
    // sin sesión de visitador
  }
  return { user_id: null, usuario: null };
}

export async function registrarEventos(eventos: EventoEntrante[]): Promise<void> {
  const lote = eventos.slice(0, 40).flatMap((evento) => {
    const tipo = String(evento.tipo ?? "");
    if (!TIPOS.has(tipo)) return [];
    const detalle = redactar(evento.detalle ?? {});
    return [
      {
        user_id: null as number | null,
        usuario: null as string | null,
        ruta: recortar(String(evento.ruta ?? ""), 300),
        tipo,
        etiqueta: recortar(String(evento.etiqueta ?? ""), 400),
        detalle: detalle && typeof detalle === "object" ? detalle : {},
      },
    ];
  });
  if (lote.length === 0) return;
  const actor = await quien();
  for (const fila of lote) {
    fila.user_id = actor.user_id;
    fila.usuario = actor.usuario;
  }
  const { error } = await createAdminClient().from("accion_usuario").insert(lote);
  if (error) console.error("[accion_usuario]", error.message);
}
