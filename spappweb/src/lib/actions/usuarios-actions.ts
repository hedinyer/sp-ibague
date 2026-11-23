"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireSuper } from "@/lib/auth/acceso";
import { hojasDeSede } from "@/lib/auth/permisos";

const validos = new Set(hojasDeSede());

const saveSchema = z.object({
  id: z.number().int().positive().optional(),
  user: z.string().trim().min(2).max(80),
  password: z.string().min(4).max(80).optional(),
  status: z.enum(["admin", "visitador"]),
  activo: z.boolean(),
  accesoCompleto: z.boolean(),
  permisos: z.array(z.string()).max(200),
  alcance: z.string().trim().max(40).nullable(),
});

export type UsuarioStaff = {
  id: number;
  user: string;
  status: "admin" | "visitador" | "normal";
  activo: boolean;
  esSuper: boolean;
  /** Admin que también tiene ficha activa en visitadores. */
  esVisitador: boolean;
  permisos: string[] | null;
  tieneFila: boolean;
  alcance: string | null;
};

export type AuditoriaRow = {
  id: number;
  actorUser: string;
  objetivoId: number | null;
  accion: string;
  detalle: string;
  createdAt: string;
};

async function auditar(
  actor: string,
  objetivoId: number | null,
  accion: string,
  detalle: Record<string, unknown>,
) {
  const supabase = createAdminClient();
  await supabase.from("usuario_auditoria").insert({
    actor_user: actor,
    objetivo_id: objetivoId,
    accion,
    detalle,
  });
}

function mapStaff(
  row: {
    id: number;
    user: string;
    status: string;
    activo: boolean | null;
    es_super: boolean | null;
  },
  acceso: { permisos: string[] | null; alcance_referral: string | null } | undefined,
  esVisitador = false,
): UsuarioStaff {
  return {
    id: Number(row.id),
    user: row.user,
    status: row.status as UsuarioStaff["status"],
    activo: row.activo !== false,
    esSuper: row.es_super === true,
    esVisitador,
    permisos: acceso ? (acceso.permisos ?? null) : null,
    tieneFila: Boolean(acceso),
    alcance: acceso?.alcance_referral ?? null,
  };
}

export async function listUsuariosStaff(): Promise<UsuarioStaff[]> {
  await requireSuper();
  const supabase = createAdminClient();
  const { data: users, error } = await supabase
    .from("users")
    .select("id, user, status, activo, es_super")
    .in("status", ["admin", "visitador"])
    .order("user");
  if (error) throw new Error(error.message);
  const ids = (users ?? []).map((u) => u.id);
  const [{ data: accesos }, { data: fichas }] = await Promise.all([
    supabase
      .from("usuario_acceso")
      .select("user_id, permisos, alcance_referral")
      .in("user_id", ids.length ? ids : [-1]),
    supabase
      .from("visitadores")
      .select("user_id")
      .eq("activo", true)
      .in("user_id", ids.length ? ids : [-1]),
  ]);
  const byId = new Map((accesos ?? []).map((a) => [Number(a.user_id), a]));
  const visitadorIds = new Set(
    (fichas ?? []).map((f) => Number(f.user_id)).filter((id) => id > 0),
  );
  return (users ?? []).map((u) =>
    mapStaff(u, byId.get(Number(u.id)), visitadorIds.has(Number(u.id))),
  );
}

export async function buscarUsuariosCliente(q: string): Promise<UsuarioStaff[]> {
  await requireSuper();
  const query = q.trim();
  if (query.length < 2) return [];
  const supabase = createAdminClient();
  const { data: users, error } = await supabase
    .from("users")
    .select("id, user, status, activo, es_super")
    .eq("status", "normal")
    .ilike("user", `%${query.replace(/[%_]/g, "")}%`)
    .order("user")
    .limit(30);
  if (error) throw new Error(error.message);
  return (users ?? []).map((u) => mapStaff(u, undefined));
}

export async function listAuditoriaUsuarios(): Promise<AuditoriaRow[]> {
  await requireSuper();
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("usuario_auditoria")
    .select("id, actor_user, objetivo_id, accion, detalle, created_at")
    .order("created_at", { ascending: false })
    .limit(40);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: Number(row.id),
    actorUser: String(row.actor_user),
    objetivoId: row.objetivo_id == null ? null : Number(row.objetivo_id),
    accion: String(row.accion),
    detalle: JSON.stringify(row.detalle ?? {}),
    createdAt: String(row.created_at),
  }));
}

export async function guardarUsuario(input: z.infer<typeof saveSchema>) {
  const actor = await requireSuper();
  const parsed = saveSchema.parse(input);
  const permisos = parsed.accesoCompleto
    ? null
    : parsed.permisos.filter((id) => validos.has(id));
  const supabase = createAdminClient();

  if (parsed.id) {
    const { data: actual, error: readError } = await supabase
      .from("users")
      .select("id, user, status, es_super")
      .eq("id", parsed.id)
      .maybeSingle();
    if (readError || !actual) throw new Error("Usuario no encontrado");
    if (actual.es_super) {
      const patch: { user: string; password?: string } = { user: parsed.user };
      if (parsed.password) patch.password = parsed.password;
      const { error } = await supabase.from("users").update(patch).eq("id", parsed.id);
      if (error) throw new Error(error.message);
      await auditar(actor.username, parsed.id, "editar_super", { user: parsed.user });
      revalidatePath("/usuarios");
      return;
    }
    const patch: {
      user: string;
      status: string;
      activo: boolean;
      password?: string;
    } = {
      user: parsed.user,
      status: parsed.status,
      activo: parsed.activo,
    };
    if (parsed.password) patch.password = parsed.password;
    const { error } = await supabase.from("users").update(patch).eq("id", parsed.id);
    if (error) throw new Error(error.message);
    const { error: accesoError } = await supabase.from("usuario_acceso").upsert({
      user_id: parsed.id,
      permisos,
      alcance_referral: parsed.alcance || null,
    });
    if (accesoError) throw new Error(accesoError.message);
    await auditar(actor.username, parsed.id, "editar", {
      status: parsed.status,
      activo: parsed.activo,
      accesoCompleto: parsed.accesoCompleto,
      alcance: parsed.alcance,
    });
    revalidatePath("/usuarios");
    return;
  }

  if (!parsed.password) throw new Error("La clave es obligatoria");
  const { data: creado, error } = await supabase
    .from("users")
    .insert({
      user: parsed.user,
      password: parsed.password,
      status: parsed.status,
      activo: parsed.activo,
      es_super: false,
    })
    .select("id")
    .single();
  if (error || !creado) throw new Error(error?.message ?? "No se pudo crear");
  const { error: accesoError } = await supabase.from("usuario_acceso").insert({
    user_id: creado.id,
    permisos,
    alcance_referral: parsed.alcance || null,
  });
  if (accesoError) throw new Error(accesoError.message);
  await auditar(actor.username, Number(creado.id), "crear", {
    user: parsed.user,
    status: parsed.status,
  });
  revalidatePath("/usuarios");
}
