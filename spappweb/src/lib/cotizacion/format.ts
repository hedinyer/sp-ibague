/** Serie de cotizaciones: 42 → "COT-000042". */
export function numeroCotizacion(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "COT-—";
  return `COT-${String(Math.trunc(n)).padStart(6, "0")}`;
}

/** Hoy en Bogotá como YYYY-MM-DD (comparable con la columna date). */
export function hoyBogotaISO(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Suma días a un YYYY-MM-DD sin cruzar husos horarios. */
export function sumarDiasISO(iso: string, dias: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const base = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
  base.setUTCDate(base.getUTCDate() + dias);
  return base.toISOString().slice(0, 10);
}

/** La cotización venció si su último día quedó atrás. */
export function cotizacionVencida(
  vigenciaHasta: string,
  hoy = hoyBogotaISO(),
): boolean {
  return vigenciaHasta.slice(0, 10) < hoy;
}

/** "miércoles, 12 de noviembre" a partir de YYYY-MM-DD. */
export function vigenciaLabelISO(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const fecha = new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1, 12));
  return new Intl.DateTimeFormat("es-CO", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(fecha);
}

/** "12 nov 2026, 3:40 p. m." para las listas. */
export function fechaCorta(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Bogota",
  }).format(d);
}
