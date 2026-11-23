"use server";
import { requirePermiso } from "@/lib/auth/acceso";

import { requireAdminSession } from "@/lib/auth/session";
import { getAllBikes, getInboxQueues } from "@/lib/pipeline/queries";

export async function refreshInboxQueues() {
  await requirePermiso("hoy.ver");

  await requireAdminSession();
  return getInboxQueues();
}

export async function listBikesForVenta() {
  await requirePermiso("hoy.ver");
  await requireAdminSession();
  return getAllBikes();
}
