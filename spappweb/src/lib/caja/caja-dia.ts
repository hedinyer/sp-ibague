/**
 * Ventana de un día calendario en America/Bogota (UTC−5, sin DST).
 * `finExclusivo` es el inicio del día siguiente.
 */

export function dayStartBogota(fecha: string): string {
  return new Date(`${fecha}T00:00:00-05:00`).toISOString();
}

/** Inicio del día siguiente (límite exclusivo). */
export function dayEndBogota(fecha: string): string {
  const startMs = new Date(`${fecha}T00:00:00-05:00`).getTime();
  return new Date(startMs + 24 * 60 * 60 * 1000).toISOString();
}

export function ventanaDiaBogota(fecha: string): {
  inicio: string;
  finExclusivo: string;
} {
  return {
    inicio: dayStartBogota(fecha),
    finExclusivo: dayEndBogota(fecha),
  };
}
