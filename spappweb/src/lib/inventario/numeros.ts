/**
 * Números del inventario en formato colombiano.
 *
 * El problema que resuelven: al pegar «$80.000,50» en un campo que solo borra
 * lo no numérico quedaba 8.000.050. Aquí se separa «lo que se escribe» de
 * «lo que se guarda»: el input se limpia a caracteres de número y el valor se
 * interpreta con puntos de miles y coma decimal.
 */

const CON_MILES_O_DECIMAL = /^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/;
const DECIMAL_CON_COMA = /^\d+(?:,\d{1,2})$/;
const DECIMAL_CON_PUNTO = /^\d+\.\d{1,2}$/;

/** Deja solo dígitos, puntos y comas: lo que se puede escribir en el input. */
export function sanitizePrecioInput(raw: string | null | undefined): string {
  return String(raw ?? "")
    .replace(/[^\d.,]/g, "")
    .slice(0, 18);
}

/**
 * Interpreta un monto escrito a la colombiana.
 * Devuelve NaN si no hay cifras o si el valor es negativo.
 */
export function parsePrecioColombiano(raw: string | null | undefined): number {
  const texto = String(raw ?? "").trim();
  if (!texto) return Number.NaN;

  const limpio = texto.replace(/[^\d.,-]/g, "");
  if (!limpio || limpio.startsWith("-")) return Number.NaN;

  const sinSigno = limpio.replace(/-/g, "");
  if (!sinSigno) return Number.NaN;

  if (
    CON_MILES_O_DECIMAL.test(sinSigno) ||
    DECIMAL_CON_COMA.test(sinSigno) ||
    DECIMAL_CON_PUNTO.test(sinSigno)
  ) {
    const entero = sinSigno.split(",")[0]!.replace(/\./g, "");
    const n = Number(entero);
    return Number.isFinite(n) ? n : Number.NaN;
  }

  const digitos = sinSigno.replace(/\D/g, "");
  if (!digitos) return Number.NaN;
  const n = Number(digitos);
  return Number.isFinite(n) ? n : Number.NaN;
}

/** Igual que parsePrecioColombiano pero devuelve null cuando está vacío. */
export function parsePrecioOpcional(
  raw: string | null | undefined,
): number | null {
  if (!String(raw ?? "").trim()) return null;
  const n = parsePrecioColombiano(raw);
  return Number.isFinite(n) ? n : null;
}

/** Formatea con puntos de miles; "" si no hay cifras. */
export function formatPrecioDesdeTexto(raw: string | null | undefined): string {
  const n = parsePrecioColombiano(raw);
  if (!Number.isFinite(n)) return "";
  return n.toLocaleString("es-CO");
}

/** Formatea un número ya guardado; "" si no es finito. */
export function formatPrecioDesdeNumero(n: number): string {
  if (!Number.isFinite(n)) return "";
  return n.toLocaleString("es-CO");
}

/** Enteros no negativos (unidades, stock mínimo): NaN si no hay cifras. */
export function parseEnteroNoNegativo(
  raw: string | null | undefined,
): number {
  const digitos = String(raw ?? "").replace(/\D/g, "");
  if (!digitos) return Number.NaN;
  const n = Number(digitos);
  return Number.isFinite(n) ? n : Number.NaN;
}
