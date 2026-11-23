/** Calendario de cuotas diarias según el criterio de la asesora.
 *
 * n = 2 si el monto cubre ~2 cuotas; si no, 1.
 * 1 cuota: cubre el día del comprobante (Bogotá).
 * 2 cuotas: llena huecos solo en {D-2, D-1}; el sobrante cubre D.
 * Un pago de 1 cuota nunca rellena huecos viejos.
 */

export function todayBogotaYmd(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
  }).format(new Date());
}

export function ymdFromInstant(value: string | null | undefined): string | null {
  if (!value) return null;
  const raw = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
  }).format(d);
}

export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function weekdayIndexUtc(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function enumerateDays(from: string, to: string): string[] {
  if (from > to) return [];
  const out: string[] = [];
  let cur = from;
  while (cur <= to) {
    out.push(cur);
    cur = addDaysYmd(cur, 1);
  }
  return out;
}

/** 2 cuotas si el monto llega al doble menos $1.000 (69k con cuota de 35k). */
export function cuotasAsesoraFromMonto(monto: number, cuota: number): 1 | 2 {
  if (cuota <= 0) return 1;
  return monto >= cuota * 2 - 1000 ? 2 : 1;
}

export type AsesoraReceipt = { ymd: string; monto: number };

export function applyAsesoraMarks(args: {
  inicio: string;
  receipts: AsesoraReceipt[];
  cuota: number;
}): Set<string> {
  const marked = new Set<string>();
  for (const receipt of args.receipts) {
    const d = receipt.ymd;
    const n = cuotasAsesoraFromMonto(receipt.monto, args.cuota);
    if (n === 1) {
      marked.add(d);
      continue;
    }
    let left = 2;
    for (const k of [2, 1] as const) {
      const day = addDaysYmd(d, -k);
      if (day >= args.inicio && !marked.has(day)) {
        marked.add(day);
        left -= 1;
      }
    }
    if (left > 0) marked.add(d);
  }
  return marked;
}

export function pendingDays(
  inicio: string,
  hoy: string,
  marked: Set<string>,
): string[] {
  return enumerateDays(inicio, hoy).filter((day) => !marked.has(day));
}
