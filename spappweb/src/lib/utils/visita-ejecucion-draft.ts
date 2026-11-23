import type {
  VisitaEvidenciaFoto,
  VisitaEvidenciaVideo,
  VisitaUbicacionVerificada,
} from "@/lib/pipeline/types";

export type VisitaEjecucionDraft = {
  fotos: VisitaEvidenciaFoto[];
  videos: VisitaEvidenciaVideo[];
  ubicacion: VisitaUbicacionVerificada | null;
  notas: string;
  savedAt: string;
};

function draftKey(visitaId: string) {
  return `visita-draft:${visitaId}`;
}

/** localStorage primero: sobrevive si Android mata el navegador al abrir la cámara. */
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

function writeTo(store: Storage, key: string, raw: string) {
  store.setItem(key, raw);
}

export function loadVisitaEjecucionDraft(
  visitaId: string,
): VisitaEjecucionDraft | null {
  const key = draftKey(visitaId);

  for (const store of stores()) {
    if (!store) continue;
    try {
      const raw = store.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<VisitaEjecucionDraft>;
      if (!Array.isArray(parsed.fotos) || !Array.isArray(parsed.videos)) {
        continue;
      }
      return {
        fotos: parsed.fotos,
        videos: parsed.videos,
        ubicacion: parsed.ubicacion ?? null,
        notas: typeof parsed.notas === "string" ? parsed.notas : "",
        savedAt:
          typeof parsed.savedAt === "string"
            ? parsed.savedAt
            : new Date().toISOString(),
      };
    } catch {
      // ignore corrupt draft
    }
  }
  return null;
}

export function saveVisitaEjecucionDraft(
  visitaId: string,
  draft: Omit<VisitaEjecucionDraft, "savedAt">,
): void {
  const key = draftKey(visitaId);
  const payload: VisitaEjecucionDraft = {
    ...draft,
    savedAt: new Date().toISOString(),
  };
  const raw = JSON.stringify(payload);
  for (const store of stores()) {
    try {
      writeTo(store, key, raw);
    } catch {
      // quota / private mode
    }
  }
}

export function clearVisitaEjecucionDraft(visitaId: string): void {
  const key = draftKey(visitaId);
  for (const store of stores()) {
    try {
      store?.removeItem(key);
    } catch {
      // ignore
    }
  }
}
