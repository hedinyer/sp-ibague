"use server";
import { requirePermiso } from "@/lib/auth/acceso";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireVisitadorSession } from "@/lib/auth/visitador-session";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  isMapsLinkHost,
  parseMapsLocation,
} from "@/lib/utils/parse-maps-location";

const completeSchema = z.object({
  visitaId: z.string().uuid(),
  fotos: z
    .array(z.object({ url: z.string().url(), captured_at: z.string() }))
    .min(1),
  videos: z
    .array(z.object({ url: z.string().url(), captured_at: z.string() }))
    .min(1),
  ubicacion: z.object({
    lat: z.number(),
    lng: z.number(),
    accuracy: z.number().nullish(),
    captured_at: z.string(),
  }),
  notas: z.string().optional(),
});

export type CompleteVisitaResult =
  | { ok: true }
  | { ok: false; error: string };

/** Next usa throw para redirect/notFound. Hay que dejarlos salir. */
function rethrowNextControlFlow(error: unknown): void {
  if (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof error.digest === "string" &&
    error.digest.startsWith("NEXT_")
  ) {
    throw error;
  }
}

export async function completeVisitaVisitador(
  input: z.infer<typeof completeSchema>,
): Promise<CompleteVisitaResult> {
  try {
    await requirePermiso("visitador.completar");

    const session = await requireVisitadorSession();
    const parsed = completeSchema.parse(input);
    const supabase = createAdminClient();
    const accuracy = parsed.ubicacion.accuracy;
    const ubicacion = {
      lat: parsed.ubicacion.lat,
      lng: parsed.ubicacion.lng,
      captured_at: parsed.ubicacion.captured_at,
      ...(typeof accuracy === "number" ? { accuracy } : {}),
    };

    const { error } = await supabase.rpc("complete_visita_visitador", {
      p_visitador_id: session.visitadorId,
      p_visita_id: parsed.visitaId,
      p_evidencia_fotos: parsed.fotos,
      p_evidencia_videos: parsed.videos,
      p_ubicacion_verificada: ubicacion,
      p_notas_visita: parsed.notas?.trim() || null,
    });

    if (error) return { ok: false, error: error.message };

    revalidatePath("/visitador/mis-visitas");
    revalidatePath(`/visitador/visitas/${parsed.visitaId}`);
    revalidatePath("/visitadores");
    return { ok: true };
  } catch (error) {
    rethrowNextControlFlow(error);
    if (error instanceof z.ZodError) {
      return {
        ok: false,
        error: "Faltan datos de la visita. Revisa foto, video y ubicación.",
      };
    }
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo completar la visita.",
    };
  }
}

export type ResolveLocationResult =
  | { ok: true; lat: number; lng: number }
  | { ok: false; error: string };

/** Resuelve un link corto de Maps (WhatsApp / maps.app.goo.gl). */
export async function resolveLocationFromLink(
  raw: string,
): Promise<ResolveLocationResult> {
  try {
    await requireVisitadorSession();
    const text = raw.trim();
    const local = parseMapsLocation(text);
    if (local) return { ok: true, ...local };

    let url: URL;
    try {
      url = new URL(text);
    } catch {
      return {
        ok: false,
        error: "Pega un link de Google Maps o las coordenadas.",
      };
    }
    if (!isMapsLinkHost(url.hostname)) {
      return {
        ok: false,
        error: "Usa un link de Google Maps o WhatsApp.",
      };
    }

    const res = await fetch(url.toString(), {
      redirect: "follow",
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(8000),
    });
    const fromFinal = parseMapsLocation(res.url);
    if (fromFinal) return { ok: true, ...fromFinal };

    return {
      ok: false,
      error: "No se leyeron coordenadas en ese link.",
    };
  } catch (error) {
    rethrowNextControlFlow(error);
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "No se pudo leer el link de ubicación.",
    };
  }
}
