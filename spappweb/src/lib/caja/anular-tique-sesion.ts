/**
 * Un tique pertenece a la sesión de caja más reciente cuya apertura es
 * anterior o igual a su `created_at`. Solo esa sesión decide si el arqueo
 * ya quedó congelado — no la caja de "hoy".
 */
export type SesionCajaParaAnular = {
  openedAt: string;
  closedAt: string | null;
};

export function sesionDueñaDeVenta<T extends { openedAt: string }>(
  createdAt: string,
  sesiones: T[],
): T | null {
  const t = new Date(createdAt).getTime();
  if (Number.isNaN(t)) return null;

  let best: T | null = null;
  let bestTs = -Infinity;
  for (const s of sesiones) {
    const opened = new Date(s.openedAt).getTime();
    if (Number.isNaN(opened) || opened > t) continue;
    if (opened >= bestTs) {
      best = s;
      bestTs = opened;
    }
  }
  return best;
}

/** `null` = se puede anular; string = mensaje de bloqueo. */
export function motivoBloqueoAnularTique(opts: {
  tique: string;
  sesionDueña: SesionCajaParaAnular | null;
}): string | null {
  if (!opts.sesionDueña) {
    return `No hay sesión de caja asociada al tique ${opts.tique}.`;
  }
  if (opts.sesionDueña.closedAt) {
    return `El tique ${opts.tique} es de un turno ya cerrado: su arqueo está congelado.`;
  }
  return null;
}
