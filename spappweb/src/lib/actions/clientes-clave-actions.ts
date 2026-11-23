"use server";

const CLAVE_ACCIONES_CLIENTE = "0707";

/** Bloquea recoger, cancelar, activar, fiscalía, tránsito y eliminar en el listado. */
export async function assertClaveAccionesCliente(
  clave: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (clave.trim() !== CLAVE_ACCIONES_CLIENTE) {
    return { ok: false, error: "Clave incorrecta." };
  }
  return { ok: true };
}
