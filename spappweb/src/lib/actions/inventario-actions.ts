"use server";
import { requirePermiso } from "@/lib/auth/acceso";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdminSession } from "@/lib/auth/session";
import {
  getAllCategorias,
  getAllProductos,
} from "@/lib/pipeline/queries";
import { createAdminClient } from "@/lib/supabase/admin";
import { STORAGE_BUCKETS } from "@/lib/supabase/storage-buckets";
import { storagePathFromPublicUrl } from "@/lib/utils/storage-urls";

export async function refreshInventarioData() {
  await requirePermiso("inventario.ver");

  await requireAdminSession();
  const [categorias, productos] = await Promise.all([
    getAllCategorias(),
    getAllProductos(),
  ]);
  return { categorias, productos };
}

export async function listInventarioProductos() {
  await requireAdminSession();
  return getAllProductos();
}

const imagenHuerfanaSchema = z.object({
  path: z.string().trim().min(1),
});

const verificadoSchema = z.object({
  productoId: z.number().int().positive(),
  verificado: z.boolean(),
});

/**
 * Borra una foto recién subida cuyo producto no llegó a guardarse.
 * Evita basura en el bucket cuando el guardado falla después de subir.
 */
export async function descartarImagenProducto(input: {
  path: string;
}): Promise<{ ok: boolean }> {
  await requirePermiso("inventario.editar");
  await requireAdminSession();

  try {
    const parsed = imagenHuerfanaSchema.parse(input);
    const supabase = createAdminClient();
    const path = storagePathFromPublicUrl(
      STORAGE_BUCKETS.inventarioImagenes,
      parsed.path,
    );
    if (!path) return { ok: false };
    const { error } = await supabase.storage
      .from(STORAGE_BUCKETS.inventarioImagenes)
      .remove([path]);
    return { ok: !error };
  } catch {
    return { ok: false };
  }
}


export async function setProductoVerificado(input: {
  productoId: number;
  verificado: boolean;
}) {
  await requirePermiso("inventario.ver");
  await requireAdminSession();

  try {
    const parsed = verificadoSchema.parse(input);
    const supabase = createAdminClient();
    const { error } = await supabase
      .from("inventario_productos")
      .update({ verificado: parsed.verificado })
      .eq("id", parsed.productoId)
      .is("eliminado_at", null);
    if (error) return { ok: false as const, error: error.message };
    revalidatePath("/inventario");
    return { ok: true as const };
  } catch (e) {
    if (e instanceof z.ZodError) {
      return {
        ok: false as const,
        error: e.issues[0]?.message ?? "Datos inválidos.",
      };
    }
    return {
      ok: false as const,
      error: e instanceof Error ? e.message : "No se pudo guardar.",
    };
  }
}
