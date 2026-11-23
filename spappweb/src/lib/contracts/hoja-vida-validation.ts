import type { HojaVidaFormData } from "@/lib/contracts/hoja-vida-schema";

export function isFullName(value: string): boolean {
  const words = value
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  return words.length >= 2;
}

const BIRTH_DATE_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;

/** Inserta / automáticamente mientras escribe (igual que la app móvil). */
export function formatBirthDateInput(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (!digits) return "";

  let formatted = "";
  for (let i = 0; i < digits.length && i < 8; i++) {
    if (i === 2 || i === 4) formatted += "/";
    formatted += digits[i];
  }
  return formatted;
}

export function isValidBirthDate(value: string): boolean {
  const match = value.trim().match(BIRTH_DATE_RE);
  if (!match) return false;
  const year = Number(match[3]);
  return year >= 1900;
}

/** Solo dígitos; compara por los últimos 10 (ignora prefijo 57). */
export function phoneDigits(value: string): string {
  return value.replace(/\D/g, "");
}

export function samePhone(a: string, b: string): boolean {
  const da = phoneDigits(a);
  const db = phoneDigits(b);
  if (da.length < 10 || db.length < 10) return false;
  return da.slice(-10) === db.slice(-10);
}

function referenciaComplete(r: { nombre: string; celular: string }): boolean {
  return isFullName(r.nombre) && r.celular.trim().length >= 10;
}

/** Mensaje si el celular de una referencia choca con el del solicitante u otra referencia. */
export function referenciaCelularConflict(
  form: HojaVidaFormData,
  index: 0 | 1,
): string | null {
  const celular = form.referencias[index]?.celular ?? "";
  if (celular.trim().length < 10) return null;

  if (samePhone(celular, form.celular)) {
    return "El celular de la referencia no puede ser el mismo que el tuyo.";
  }

  const other = form.referencias[index === 0 ? 1 : 0];
  if (
    other?.celular.trim().length >= 10 &&
    samePhone(celular, other.celular)
  ) {
    return "Las dos referencias deben tener celulares diferentes.";
  }

  if (
    form.celular_jefe.trim().length >= 10 &&
    samePhone(celular, form.celular_jefe)
  ) {
    return "El celular de la referencia no puede ser el mismo que el del jefe.";
  }

  return null;
}

export function jefeCelularConflict(form: HojaVidaFormData): string | null {
  if (form.celular_jefe.trim().length < 10) return null;
  if (samePhone(form.celular_jefe, form.celular)) {
    return "El celular del jefe no puede ser el mismo que el tuyo.";
  }
  for (const r of form.referencias) {
    if (r.celular.trim().length >= 10 && samePhone(form.celular_jefe, r.celular)) {
      return "El celular del jefe no puede repetir el de una referencia personal.";
    }
  }
  return null;
}

export function isHojaVidaComplete(form: HojaVidaFormData): boolean {
  if (!isFullName(form.nombre_completo)) return false;
  if (!form.tipo_identificacion) return false;
  if (form.numero_identificacion.trim().length === 0) return false;
  if (!isValidBirthDate(form.fecha_nacimiento)) return false;
  if (form.celular.trim().length < 10) return false;
  if (form.direccion.trim().length === 0 || form.barrio.trim().length === 0) {
    return false;
  }
  if (form.correo.trim().length === 0 || !form.correo.includes("@")) {
    return false;
  }
  if (form.trabaja_empresa == null) return false;
  if (form.trabaja_empresa === true) {
    if (form.nombre_empresa.trim().length === 0) return false;
    if (!isFullName(form.nombre_jefe)) return false;
    if (form.celular_jefe.trim().length < 10) return false;
    if (jefeCelularConflict(form)) return false;
  } else if (form.independiente !== true && form.habilidad.trim().length === 0) {
    return false;
  }
  if (!form.estado_civil) return false;
  if (form.estado_civil === "casado" || form.estado_civil === "union_libre") {
    if (
      !isFullName(form.nombre_conyuge) ||
      form.celular_conyuge.trim().length < 10
    ) {
      return false;
    }
  }
  if (!form.referencias.every(referenciaComplete)) return false;
  if (referenciaCelularConflict(form, 0)) return false;
  if (referenciaCelularConflict(form, 1)) return false;
  return true;
}

export function blocksNewDocumentSubmission(doc: {
  estado_solicitud: string;
  betado: boolean;
} | null): string | null {
  if (!doc) return null;
  if (doc.estado_solicitud === "pendiente") {
    return "Ya tienes una solicitud en proceso.";
  }
  if (doc.estado_solicitud === "aceptada") {
    return "Tu solicitud ya fue aprobada.";
  }
  if (doc.estado_solicitud === "rechazada" && doc.betado) {
    return "No puedes volver a solicitar crédito.";
  }
  return null;
}

export function canResubmitDocument(doc: {
  estado_solicitud: string;
  betado: boolean;
}): boolean {
  return doc.estado_solicitud === "rechazada" && !doc.betado;
}
