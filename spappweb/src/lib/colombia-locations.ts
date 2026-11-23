import { getDepartamentos, getMunicipios } from "colombia-territorial";

export const DEPARTAMENTO_DEFAULT = "Tolima";
export const CIUDAD_DEFAULT = "Ibagué";

export function listDepartamentos(): string[] {
  return getDepartamentos()
    .map((d) => d.nombre)
    .sort((a, b) => a.localeCompare(b, "es"));
}

export function listCiudades(departamento: string): string[] {
  if (!departamento) return [];
  return getMunicipios(departamento)
    .map((m) => m.nombre)
    .sort((a, b) => a.localeCompare(b, "es"));
}
