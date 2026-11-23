/**
 * Auditoría de consecutivos POS.
 *
 * Regla de oro: los consecutivos no se borran ni se saltan. Una venta que no
 * debe contar se anula, pero conserva su número para que el rango del turno
 * siga siendo continuo y auditable.
 */

export interface ConsecutivoAnulado {
  consecutivo: number;
  motivo: string | null;
  at: string | null;
}

export interface AuditoriaConsecutivos {
  /** Primer tique del turno (null si no hubo ventas). */
  desde: number | null;
  /** Último tique del turno. */
  hasta: number | null;
  /** Tiques emitidos en el rango, anulados incluidos. */
  cantidad: number;
  /** Cuántos de esos tiques están anulados. */
  cantidadAnulada: number;
  anulados: ConsecutivoAnulado[];
  /** Números que faltan dentro del rango del turno. */
  saltos: number[];
  /** Números que faltan entre el cierre anterior y el primer tique de hoy. */
  faltantesAntes: number[];
  /** El turno arranca en el consecutivo siguiente al cierre anterior. */
  continuidadOk: boolean;
}

/** Tique 123 → "000123". */
export function formatConsecutivo(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return String(Math.trunc(n)).padStart(6, "0");
}

function rangoFaltante(desde: number, hasta: number, presentes: Set<number>) {
  const faltan: number[] = [];
  for (let n = desde; n <= hasta; n += 1) {
    if (!presentes.has(n)) faltan.push(n);
  }
  return faltan;
}

/**
 * Audita los tiques de un turno.
 *
 * @param numeros Tiques emitidos en el turno, anulados incluidos.
 * @param anulados Detalle de los anulados (para justificar el cero).
 * @param hastaSesionAnterior Último consecutivo del cierre anterior, si existe.
 */
export function auditarConsecutivos(input: {
  numeros: number[];
  anulados?: ConsecutivoAnulado[];
  hastaSesionAnterior?: number | null;
}): AuditoriaConsecutivos {
  const presentes = new Set(
    input.numeros.filter((n) => Number.isFinite(n)).map((n) => Math.trunc(n)),
  );
  const anulados = [...(input.anulados ?? [])].sort(
    (a, b) => a.consecutivo - b.consecutivo,
  );
  const hastaAnterior = input.hastaSesionAnterior ?? null;

  if (presentes.size === 0) {
    return {
      desde: null,
      hasta: null,
      cantidad: 0,
      cantidadAnulada: anulados.length,
      anulados,
      saltos: [],
      faltantesAntes: [],
      continuidadOk: true,
    };
  }

  const orden = [...presentes].sort((a, b) => a - b);
  const desde = orden[0];
  const hasta = orden[orden.length - 1];

  const faltantesAntes =
    hastaAnterior != null && desde > hastaAnterior + 1
      ? rangoFaltante(hastaAnterior + 1, desde - 1, presentes)
      : [];

  return {
    desde,
    hasta,
    cantidad: hasta - desde + 1,
    cantidadAnulada: anulados.length,
    anulados,
    saltos: rangoFaltante(desde, hasta, presentes),
    faltantesAntes,
    continuidadOk: hastaAnterior == null || desde === hastaAnterior + 1,
  };
}

/** El turno cuadra en numeración: sin saltos y pegado al cierre anterior. */
export function consecutivosCuadran(a: AuditoriaConsecutivos | null): boolean {
  if (!a) return true;
  return a.saltos.length === 0 && a.continuidadOk;
}

/**
 * Separa los tiques del turno en vigentes y anulados.
 *
 * Regla contable: un tique anulado conserva su número (cuenta en la numeración)
 * pero no suma dinero al cuadre.
 */
export function partirTiques<T extends { anuladaAt: string | null }>(
  tiques: T[],
): { vigentes: T[]; anulados: T[] } {
  const vigentes: T[] = [];
  const anulados: T[] = [];
  for (const t of tiques) {
    if (t.anuladaAt == null) vigentes.push(t);
    else anulados.push(t);
  }
  return { vigentes, anulados };
}

/** Texto corto para tirillas y paneles: "000200 – 000215". */
export function rangoConsecutivos(a: AuditoriaConsecutivos | null): string {
  if (!a || a.desde == null || a.hasta == null) return "Sin tiques";
  if (a.desde === a.hasta) return formatConsecutivo(a.desde);
  return `${formatConsecutivo(a.desde)} – ${formatConsecutivo(a.hasta)}`;
}
