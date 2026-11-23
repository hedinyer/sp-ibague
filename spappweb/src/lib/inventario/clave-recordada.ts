import { resolveInventarioEditorCodigo } from "@/lib/inventario/editor-codigos";

/**
 * Clave personal del editor de inventario recordada en este dispositivo.
 *
 * Se guarda solo la clave que ya es válida según `INVENTARIO_EDITOR_CODIGOS`;
 * así un cambio de claves invalida lo guardado y no queda un dato viejo.
 * `localStorage` primero para que sobreviva si Android mata el navegador.
 */
const STORAGE_KEY = "inventario:clave-editor";

function stores(): Storage[] {
  if (typeof window === "undefined") return [];
  const found: Storage[] = [];
  for (const pick of [() => window.localStorage, () => window.sessionStorage]) {
    try {
      const store = pick();
      if (store) found.push(store);
    } catch {
      // modo privado o storage bloqueado
    }
  }
  return found;
}

/** Clave guardada, o null si no hay o ya no es válida. */
export function leerClaveRecordada(): string | null {
  for (const store of stores()) {
    try {
      const raw = store.getItem(STORAGE_KEY)?.trim() ?? "";
      if (!raw) continue;
      if (resolveInventarioEditorCodigo(raw)) return raw;
      store.removeItem(STORAGE_KEY);
    } catch {
      // ignorar almacenamiento no disponible
    }
  }
  return null;
}

/** Guarda la clave si es válida. Devuelve false si no lo es. */
export function guardarClaveRecordada(clave: string): boolean {
  const key = clave.trim();
  if (!resolveInventarioEditorCodigo(key)) return false;
  let ok = false;
  for (const store of stores()) {
    try {
      store.setItem(STORAGE_KEY, key);
      ok = true;
    } catch {
      // ignorar almacenamiento no disponible
    }
  }
  return ok;
}

export function olvidarClaveRecordada(): void {
  for (const store of stores()) {
    try {
      store.removeItem(STORAGE_KEY);
    } catch {
      // ignorar almacenamiento no disponible
    }
  }
}

/** Nombre de quien firma con esa clave, o null. */
export function autorDeClave(clave: string): string | null {
  return resolveInventarioEditorCodigo(clave);
}

/** Motivos de edición de un toque (el usuario puede escribir otro). */
export const MOTIVOS_EDICION_RAPIDOS = [
  "Corregí el precio",
  "Corregí el costo",
  "Corregí el stock",
  "Cambié la foto",
  "Corregí el nombre",
] as const;
