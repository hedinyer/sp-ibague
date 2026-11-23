/**
 * Admins con vista de clientes limitada a un referral_source.
 *
 * Los mapas por ID / usuario están vacíos en SP Ibagué: el alcance se define en
 * `usuario_acceso.alcance`. Si se necesita un fallback hardcoded, agrégalo aquí.
 * Después de entregada/saldada el admin scoped ya no ve al cliente (mora/recoger
 * queda para admin pleno).
 */
const ADMIN_CLIENT_REFERRAL_SCOPE: Record<number, string> = {};

const ADMIN_CLIENT_REFERRAL_SCOPE_BY_USER: Record<string, string> = {};

/** Colas post-entrega que un admin scoped no ve. */
export const SCOPED_ADMIN_HIDDEN_QUEUES = [
  "morosos",
  "recoger",
  "motos_sin_visita",
] as const;

/** Extras compartidos por todo captador scoped (además de su ?ref=). */
export const SCOPED_ADMIN_SHARED_EXTRAS: readonly string[] = [];

/** Referrals extras por scope (además de SCOPED_ADMIN_SHARED_EXTRAS). */
export const SCOPED_ADMIN_EXTRA_REFERRALS: Record<string, readonly string[]> =
  {};

export const SCOPED_ADMIN_POST_DELIVERY_ESTADOS = [
  "entregada",
  "saldada",
] as const;

export function referralMatchesAdminScope(
  referralSource: string | null | undefined,
  scope: string | null,
): boolean {
  if (!scope) return true;
  return (referralSource ?? "").trim().toLowerCase() === scope;
}

/** Scope propio + extras compartidos + extras por captador. */
export function referralAllowedForScopedAdmin(
  referralSource: string | null | undefined,
  scope: string | null,
): boolean {
  if (!scope) return true;
  const slug = (referralSource ?? "").trim().toLowerCase();
  if (slug === scope) return true;
  if (SCOPED_ADMIN_SHARED_EXTRAS.includes(slug)) {
    return true;
  }
  return (SCOPED_ADMIN_EXTRA_REFERRALS[scope] ?? []).includes(slug);
}

export function isPostDeliveryCompraEstado(
  estado: string | null | undefined,
): boolean {
  return (
    !!estado &&
    (SCOPED_ADMIN_POST_DELIVERY_ESTADOS as readonly string[]).includes(estado)
  );
}

export function resolveAdminClientReferralScope(session: {
  isLoggedIn?: boolean;
  userId?: number;
  username?: string;
}): string | null {
  if (!session.isLoggedIn) return null;
  if (session.userId != null && ADMIN_CLIENT_REFERRAL_SCOPE[session.userId]) {
    return ADMIN_CLIENT_REFERRAL_SCOPE[session.userId];
  }
  const username = session.username?.trim().toLowerCase();
  if (username && ADMIN_CLIENT_REFERRAL_SCOPE_BY_USER[username]) {
    return ADMIN_CLIENT_REFERRAL_SCOPE_BY_USER[username];
  }
  return null;
}

/** null = ve todos los clientes (admin pleno). */
export async function getAdminClientReferralScope(): Promise<string | null> {
  try {
    const { getSession } = await import("@/lib/auth/session");
    const session = await getSession();
    if (session.isLoggedIn && session.userId != null) {
      const { loadAcceso } = await import("@/lib/auth/acceso");
      const acceso = await loadAcceso(session.userId);
      if (acceso.tieneFila) return acceso.alcance;
    }
    return resolveAdminClientReferralScope(session);
  } catch {
    return null;
  }
}
