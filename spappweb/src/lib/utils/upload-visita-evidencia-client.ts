import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/public-env";
import { STORAGE_BUCKETS } from "@/lib/supabase/storage-buckets";
import type {
  VisitaEvidenciaFoto,
  VisitaEvidenciaVideo,
} from "@/lib/pipeline/types";
import { compressImageFile } from "@/lib/utils/compress-image-file";
import { getStoragePublicUrl } from "@/lib/utils/storage-urls";

const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const MAX_PHOTO_UPLOAD_BYTES = 3 * 1024 * 1024;
const UPLOAD_ATTEMPTS = 3;
const VIDEO_MIME = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-m4v",
]);

function buildPath(
  visitadorId: number,
  visitaId: string,
  kind: "fotos" | "videos",
  ext: string,
) {
  return `${visitadorId}/${visitaId}/${kind}/${Date.now()}.${ext}`;
}

function extensionForVideo(mime: string): string {
  switch (mime) {
    case "video/webm":
      return "webm";
    case "video/quicktime":
      return "mov";
    default:
      return "mp4";
  }
}

/**
 * Android viejo graba 3gp o deja el tipo vacío. No se copia el archivo
 * (eso tumba celulares con poca RAM); solo se elige un tipo que el bucket acepta.
 */
function videoUploadType(file: File): string {
  const type = file.type?.toLowerCase() ?? "";
  if (type && type !== "application/octet-stream" && VIDEO_MIME.has(type)) {
    return type;
  }
  const name = file.name.toLowerCase();
  if (name.endsWith(".webm")) return "video/webm";
  if (name.endsWith(".mov") || name.endsWith(".qt")) return "video/quicktime";
  return "video/mp4";
}

function validateVideo(file: File): string | null {
  if (file.size === 0) return "El video está vacío.";
  if (file.size > MAX_VIDEO_BYTES) {
    return "El video no puede superar 50 MB. Graba uno más corto o elige otro.";
  }
  return null;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** ponytail: XHR directo a Storage para barra de progreso en conexiones lentas. */
function uploadWithProgress(
  path: string,
  body: Blob,
  contentType: string,
  onProgress?: (pct: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const url = `${SUPABASE_URL.replace(/\/$/, "")}/storage/v1/object/${STORAGE_BUCKETS.visitaEvidencias}/${path}`;

    xhr.open("POST", url);
    xhr.setRequestHeader("Authorization", `Bearer ${SUPABASE_ANON_KEY}`);
    xhr.setRequestHeader("apikey", SUPABASE_ANON_KEY);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.setRequestHeader("x-upsert", "true");

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
        return;
      }
      let message = "No se pudo subir el archivo.";
      try {
        const parsed = JSON.parse(xhr.responseText) as { message?: string };
        if (parsed.message) message = parsed.message;
      } catch {
        // ignore
      }
      reject(new Error(message));
    };

    xhr.onerror = () => {
      reject(
        new Error(
          "Conexión inestable. Verifica tu señal e intenta de nuevo.",
        ),
      );
    };

    xhr.ontimeout = () => {
      reject(
        new Error(
          "La subida tardó demasiado. Prueba con mejor señal o un archivo más pequeño.",
        ),
      );
    };

    xhr.timeout = 10 * 60 * 1000;
    xhr.send(body);
  });
}

async function runWithRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < UPLOAD_ATTEMPTS; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < UPLOAD_ATTEMPTS - 1) {
        await sleep(600 * (attempt + 1));
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("No se pudo subir el archivo. Intenta de nuevo.");
}

export async function uploadVisitaPhotoFromBrowser(
  visitadorId: number,
  visitaId: string,
  file: File,
  onProgress?: (pct: number) => void,
): Promise<VisitaEvidenciaFoto> {
  if (file.size === 0) throw new Error("La foto está vacía.");

  onProgress?.(5);
  let compressed: File;
  try {
    compressed = await compressImageFile(file);
  } catch (err) {
    throw err instanceof Error
      ? err
      : new Error(
          "No se pudo optimizar la foto. Intenta de nuevo o usa la galería.",
        );
  }
  onProgress?.(15);

  if (compressed.size > MAX_PHOTO_UPLOAD_BYTES) {
    throw new Error(
      "La foto sigue siendo demasiado pesada. Toma otra con menos resolución.",
    );
  }

  const path = buildPath(visitadorId, visitaId, "fotos", "jpg");

  await runWithRetry(() =>
    uploadWithProgress(path, compressed, "image/jpeg", (pct) => {
      onProgress?.(15 + Math.round(pct * 0.85));
    }),
  );

  const url = getStoragePublicUrl(STORAGE_BUCKETS.visitaEvidencias, path);
  if (!url) throw new Error("No se pudo obtener la URL de la foto.");

  onProgress?.(100);
  return { url, captured_at: new Date().toISOString() };
}

export async function uploadVisitaVideoFromBrowser(
  visitadorId: number,
  visitaId: string,
  file: File,
  onProgress?: (pct: number) => void,
): Promise<VisitaEvidenciaVideo> {
  const error = validateVideo(file);
  if (error) throw new Error(error);

  const contentType = videoUploadType(file);
  const path = buildPath(
    visitadorId,
    visitaId,
    "videos",
    extensionForVideo(contentType),
  );

  await runWithRetry(() =>
    uploadWithProgress(path, file, contentType, onProgress),
  );

  const url = getStoragePublicUrl(STORAGE_BUCKETS.visitaEvidencias, path);
  if (!url) throw new Error("No se pudo obtener la URL del video.");

  onProgress?.(100);
  return { url, captured_at: new Date().toISOString() };
}
