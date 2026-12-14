/** Puntos de patio/traslado conocidos, agrupados por ciudad (misma lista que BGA). */
export const PARQUEADERO_CIUDAD_POR_SLUG: Record<string, string> = {
  bodega: "Bucaramanga",
  "soluciones-pinilla": "Bucaramanga",
  bera: "Bucaramanga",
  "bera-bucaramanga": "Bucaramanga",
  lavadero: "Bucaramanga",
  "calle-80": "Bogotá",
  "bogota-calle-80": "Bogotá",
  "venecia-bog": "Bogotá",
  "bogota-venecia": "Bogotá",
  "av-boyaca": "Bogotá",
  "avenida-boyaca": "Bogotá",
  "bera-av-boyaca": "Bogotá",
  chia: "Chía",
  "bera-girardot": "Girardot",
  "girardot-sg": "Girardot",
  "bera-ibague": "Ibagué",
};

export const PARQUEADERO_CIUDAD_ORDEN = [
  "Bucaramanga",
  "Bogotá",
  "Chía",
  "Girardot",
  "Ibagué",
  "Otros",
] as const;

export type ParqueaderoOption = {
  value: string;
  label: string;
  group: string;
};

export type ParqueaderoCiudadBloque = {
  ciudad: string;
  options: ParqueaderoOption[];
};

export function ciudadParqueadero(slug: string | null | undefined): string {
  if (!slug) return "Otros";
  return PARQUEADERO_CIUDAD_POR_SLUG[slug] ?? "Otros";
}

function ordenCiudad(ciudad: string): number {
  const idx = PARQUEADERO_CIUDAD_ORDEN.indexOf(
    ciudad as (typeof PARQUEADERO_CIUDAD_ORDEN)[number],
  );
  return idx >= 0 ? idx : PARQUEADERO_CIUDAD_ORDEN.length;
}

/** Opciones planas (para `<select>` / TouchSelect con `group`). */
export function optionsParqueaderosAgrupados(
  parqueaderos: Array<{ id: number; nombre: string; slug: string }>,
  opts?: { excludeId?: string },
): ParqueaderoOption[] {
  const rows = parqueaderos
    .filter((p) => String(p.id) !== opts?.excludeId)
    .map((p) => {
      const group = ciudadParqueadero(p.slug);
      return {
        value: String(p.id),
        label: p.nombre,
        group,
        orden: ordenCiudad(group),
      };
    });

  rows.sort((a, b) => {
    const byCiudad = a.orden - b.orden;
    if (byCiudad !== 0) return byCiudad;
    return a.label.localeCompare(b.label, "es");
  });

  return rows.map(({ value, label, group }) => ({ value, label, group }));
}

/** Bloques por ciudad para listas con encabezado visible. */
export function bloquesParqueaderosPorCiudad(
  parqueaderos: Array<{ id: number; nombre: string; slug: string }>,
  opts?: { excludeId?: string },
): ParqueaderoCiudadBloque[] {
  const options = optionsParqueaderosAgrupados(parqueaderos, opts);
  const blocks: ParqueaderoCiudadBloque[] = [];
  for (const option of options) {
    const last = blocks[blocks.length - 1];
    if (last && last.ciudad === option.group) {
      last.options.push(option);
      continue;
    }
    blocks.push({ ciudad: option.group, options: [option] });
  }
  return blocks;
}
