export const CLIENTE_FICHA_TABS = [
  "resumen",
  "credito",
  "documentos",
  "taller",
  "ops",
] as const;

export type ClienteFichaTab = (typeof CLIENTE_FICHA_TABS)[number];

export function parseClienteFichaTab(
  raw: string | null | undefined,
): ClienteFichaTab {
  if (raw && (CLIENTE_FICHA_TABS as readonly string[]).includes(raw)) {
    return raw as ClienteFichaTab;
  }
  return "resumen";
}
