/**
 * Atribuye cobros en efectivo al grupo de caja del punto usando accion_usuario.
 * El grafo guarda FormData / cuerpos de server actions con monto y medio.
 */

import { CAJA_PUNTO_USERNAMES, type CajaCobroActor } from "./caja-punto";

export type GrafoCobroHint = {
  origen: "pago";
  actor: CajaCobroActor;
  atMs: number;
  monto: number;
  compraId?: string;
  userIdCliente?: number;
  contexto?: string;
};

const VENTANA_MS = 5 * 60 * 1000;
const PUNTO_USERS = new Set(CAJA_PUNTO_USERNAMES.map((u) => u.toLowerCase()));

function norm(value: unknown): string {
  return String(value ?? "").trim();
}

function lower(value: unknown): string {
  return norm(value).toLowerCase();
}

function isPuntoUsuario(usuario: string): boolean {
  return PUNTO_USERS.has(lower(usuario));
}

/** Aplana `_1_monto` / `monto` desde detalle.campos o detalle.cuerpo. */
export function camposDesdeDetalle(
  detalle: unknown,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!detalle || typeof detalle !== "object") return out;
  const d = detalle as Record<string, unknown>;

  const campos = d.campos;
  if (campos && typeof campos === "object" && !Array.isArray(campos)) {
    for (const [k, v] of Object.entries(campos as Record<string, unknown>)) {
      if (typeof v !== "string") continue;
      const key = k.replace(/^_1_/, "");
      if (key === "0" || key.startsWith("$ACTION")) continue;
      out[key] = v;
    }
  }

  const cuerpo = d.cuerpo;
  if (typeof cuerpo === "string" && cuerpo.trim()) {
    try {
      const parsed = JSON.parse(cuerpo) as unknown;
      if (Array.isArray(parsed)) {
        const obj = parsed.find(
          (item) => item && typeof item === "object" && !Array.isArray(item),
        ) as Record<string, unknown> | undefined;
        if (obj) {
          for (const [k, v] of Object.entries(obj)) {
            if (v == null || v === "$undefined") continue;
            if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
              out[k] = String(v);
            }
          }
        }
      } else if (parsed && typeof parsed === "object") {
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (v == null || v === "$undefined") continue;
          if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
            out[k] = String(v);
          }
        }
      }
    } catch {
      // cuerpo no JSON
    }
  }

  return out;
}

function esEfectivoMedio(value: string | undefined): boolean {
  const m = lower(value);
  return !m || m === "efectivo";
}

/**
 * Extrae pistas de cobro efectivo desde filas de accion_usuario del punto.
 * Solo conserva hints con usuario del punto y medio efectivo.
 */
export function extractGrafoCobros(
  rows: Array<{
    usuario?: string | null;
    user_id?: number | null;
    detalle?: unknown;
    creado_at?: string | null;
  }>,
): GrafoCobroHint[] {
  const hints: GrafoCobroHint[] = [];

  for (const row of rows) {
    const usuario = norm(row.usuario);
    if (!isPuntoUsuario(usuario)) continue;
    const atMs = Date.parse(String(row.creado_at ?? ""));
    if (!Number.isFinite(atMs)) continue;

    const campos = camposDesdeDetalle(row.detalle);
    const monto = Math.round(Number(campos.monto) || 0);
    if (monto <= 0) continue;

    const actor: CajaCobroActor = {
      userId: row.user_id != null ? Number(row.user_id) : null,
      usuario,
    };

    const medioPagoAdmin = campos.medioPagoAdmin ?? campos.medio_pago_admin;
    const compraId = norm(campos.compraId || campos.compra_id);
    const contexto = lower(campos.contexto || campos.contexto_pago);

    if (compraId && esEfectivoMedio(medioPagoAdmin)) {
      if (contexto === "visita") continue;
      hints.push({
        origen: "pago",
        actor,
        atMs,
        monto,
        compraId,
        userIdCliente: Math.round(Number(campos.userId || campos.user_id) || 0) || undefined,
        contexto: contexto || undefined,
      });
    }
  }

  return hints;
}

function cerca(a: number, b: number, ventana = VENTANA_MS): boolean {
  return Math.abs(a - b) <= ventana;
}

/** Mejor pista de pago para un cobro confirmado. */
export function matchPagoDesdeGrafo(
  pago: {
    id: string;
    monto: number;
    confirmadoAt: string;
    compraId?: string | null;
    userId?: number | null;
    contexto?: string | null;
  },
  hints: GrafoCobroHint[],
): CajaCobroActor | null {
  const atMs = Date.parse(pago.confirmadoAt);
  if (!Number.isFinite(atMs)) return null;
  const contexto = lower(pago.contexto);
  if (contexto === "visita") return null;

  let best: { actor: CajaCobroActor; score: number } | null = null;

  for (const hint of hints) {
    if (hint.origen !== "pago") continue;
    if (hint.monto !== Math.round(pago.monto)) continue;
    if (!cerca(hint.atMs, atMs)) continue;
    if (hint.contexto && contexto && hint.contexto !== contexto) continue;

    let score = 1;
    if (hint.compraId && pago.compraId && hint.compraId === pago.compraId) {
      score += 4;
    } else if (hint.compraId && pago.compraId) {
      continue;
    }
    if (
      hint.userIdCliente &&
      pago.userId &&
      hint.userIdCliente === Number(pago.userId)
    ) {
      score += 2;
    }
    if (hint.contexto && hint.contexto === contexto) score += 1;

    if (!best || score > best.score) {
      best = { actor: hint.actor, score };
    }
  }

  return best?.actor ?? null;
}
