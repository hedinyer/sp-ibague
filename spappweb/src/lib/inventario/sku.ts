/** SKU de inventario: número único de 5 cifras (10000–99999). */
export const SKU_CINCO_CIFRAS_MIN = 10000;
export const SKU_CINCO_CIFRAS_MAX = 99999;

export function isSkuCincoCifras(sku: string): boolean {
  return /^[1-9]\d{4}$/.test(sku.trim());
}

export function nextSkuCincoCifras(existing: string[]): string {
  const used = new Set<number>();
  for (const raw of existing) {
    const sku = raw.trim();
    if (!isSkuCincoCifras(sku)) continue;
    used.add(Number(sku));
  }
  for (let n = SKU_CINCO_CIFRAS_MIN; n <= SKU_CINCO_CIFRAS_MAX; n++) {
    if (!used.has(n)) return String(n);
  }
  throw new Error("No quedan SKU de 5 cifras disponibles.");
}
