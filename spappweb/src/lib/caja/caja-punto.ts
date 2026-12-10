/**
 * Caja compartida del punto de venta (Ibagué).
 * Por ahora solo adminIbague; cuando haya más cajeros, agrégalos aquí.
 * Ven el efectivo (y transferencias) que registra cualquiera del grupo,
 * incluidas visitas domiciliarias cobradas en el mostrador.
 */

export const CAJA_PUNTO_USER_IDS = [1] as const;

export const CAJA_PUNTO_USERNAMES = ["adminibague"] as const;

export type CajaCobroOrigen = "pago" | "venta_producto" | "venta_moto";

export type CajaCobroActor = {
  userId: number | null;
  usuario: string | null;
};

const USERNAME_BY_ID: Record<number, string> = {
  1: "adminIbague",
};

function normUser(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}

export function isCajaPuntoUserId(
  userId: number | null | undefined,
): boolean {
  if (userId == null || !Number.isFinite(userId)) return false;
  return (CAJA_PUNTO_USER_IDS as readonly number[]).includes(userId);
}

export function isCajaPuntoUsername(
  username: string | null | undefined,
): boolean {
  const u = normUser(username);
  return (CAJA_PUNTO_USERNAMES as readonly string[]).includes(u);
}

export function isCajaPuntoSession(session: {
  userId?: number | null;
  username?: string | null;
}): boolean {
  return (
    isCajaPuntoUserId(session.userId) || isCajaPuntoUsername(session.username)
  );
}

export function isCajaPuntoActor(actor: CajaCobroActor | null | undefined): boolean {
  if (!actor) return false;
  if (isCajaPuntoUserId(actor.userId)) return true;
  return isCajaPuntoUsername(actor.usuario);
}

/** Etiqueta corta para el detalle. */
export function cajaPuntoActorLabel(
  actor: CajaCobroActor | null | undefined,
): string | null {
  if (!actor) return null;
  if (actor.userId != null && USERNAME_BY_ID[actor.userId]) {
    return USERNAME_BY_ID[actor.userId]!;
  }
  const u = (actor.usuario ?? "").trim();
  if (!u) return null;
  if (u.toLowerCase() === "adminibague") return "adminIbague";
  return u;
}

/**
 * Un cobro del punto aparece en el informe de caja si lo registró alguien
 * del grupo (tarifas, primer pago, etc.). Las visitas domiciliarias siempre
 * entran: son efectivo/transferencia del día que debe cuadrar el cajón.
 * El medio no filtra visibilidad: solo el efectivo físico suma al cajón
 * (`isEfectivoFisico`).
 */
export function cobroEntraCajaPunto(input: {
  contexto?: string | null | undefined;
  actor: CajaCobroActor | null | undefined;
}): boolean {
  if ((input.contexto ?? "").trim().toLowerCase() === "visita") return true;
  return isCajaPuntoActor(input.actor);
}

export function actorDesdeConfirmadoPor(
  confirmadoPor: string | null | undefined,
): CajaCobroActor | null {
  const raw = (confirmadoPor ?? "").trim();
  if (!raw || raw.toLowerCase() === "admin") return null;
  return { userId: null, usuario: raw };
}

export function mergeActor(
  primary: CajaCobroActor | null | undefined,
  fallback: CajaCobroActor | null | undefined,
): CajaCobroActor | null {
  const hasPrimary =
    primary != null &&
    (primary.userId != null || (primary.usuario ?? "").trim().length > 0);
  if (hasPrimary && primary) {
    return {
      userId: primary.userId ?? fallback?.userId ?? null,
      usuario: (primary.usuario ?? "").trim() || fallback?.usuario || null,
    };
  }
  if (
    fallback != null &&
    (fallback.userId != null || (fallback.usuario ?? "").trim().length > 0)
  ) {
    return fallback;
  }
  return null;
}
