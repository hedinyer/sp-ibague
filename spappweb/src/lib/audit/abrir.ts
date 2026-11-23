"use server";

import { redirect } from "next/navigation";
import { claveAccionesOk, getAccionesVista } from "@/lib/audit/registrar";

export async function abrirAcciones(formData: FormData) {
  const clave = String(formData.get("clave") ?? "");
  if (!claveAccionesOk(clave)) redirect("/acciones_usuarios?e=1");
  const vista = await getAccionesVista();
  vista.abierta = true;
  await vista.save();
  redirect("/acciones_usuarios");
}
