import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildContratoComercial,
  type CompraContratoInput,
  type ContratoData,
} from "@/lib/contracts/contrato-renting-clausulas";
import {
  generateContratoPdf,
  generateHojaVidaPdf,
} from "@/lib/contracts/contract-pdf";
import {
  etiquetaDocCorta,
  hojaVidaFormToJson,
  type HojaVidaFormData,
} from "@/lib/contracts/hoja-vida-schema";
import type { FrecuenciaPago } from "@/lib/pipeline/types";

const BUCKET = "contract-documents";

function buildContratoDataFromStored(
  stored: Record<string, unknown>,
  compra: CompraContratoInput | null,
): ContratoData {
  const freq = (compra?.frecuencia_pago ??
    stored.frecuencia_pago ??
    "diario") as FrecuenciaPago;
  const comercial = buildContratoComercial(
    compra ?? {
      modelo: String(stored.moto_modelo ?? ""),
      color: String(stored.moto_color ?? ""),
      placa: String(stored.moto_placa ?? ""),
      chasis: String(stored.moto_chasis ?? ""),
      referencia: null,
      frecuencia_pago: freq,
      cuota_inicial_monto: Number(stored.cuota_inicial ?? 0),
      monto_cuota_periodo: Number(stored.valor_cuota ?? 0),
      monto_visita_monto: Number(stored.monto_visita ?? 0),
      monto_cuota_adelantada: Number(stored.monto_cuota_adelantada ?? 0),
      serial_motor: stored.serial_motor
        ? String(stored.serial_motor)
        : null,
    },
  );

  const motoEstado = String(stored.moto_estado ?? "").trim().toLowerCase();
  if (motoEstado === "usada" || motoEstado === "segunda") {
    comercial.estado = "Usada";
  }

  return {
    nombreContratante: String(stored.nombre_contratante ?? ""),
    cedulaContratante: String(stored.cedula_contratante ?? ""),
    tipoDocContratante: etiquetaDocCorta(
      String(stored.tipo_doc_contratante ?? stored.tipo_documento_contratante ?? ""),
    ),
    celularContratante: String(stored.celular_contratante ?? ""),
    direccionNotificaciones: String(stored.direccion_notificaciones ?? ""),
    ciudadContratante: String(stored.ciudad_contratante ?? ""),
    departamentoContratante: String(stored.departamento_contratante ?? ""),
    fechaFirmaDia: String(stored.fecha_firma_dia ?? ""),
    fechaFirmaMes: String(stored.fecha_firma_mes ?? ""),
    fechaFirmaAnio: String(stored.fecha_firma_anio ?? ""),
    ...comercial,
  };
}

/** Regenera PDFs de un contrato ya firmado (misma firma, datos actualizados). */
export async function regenerateSignedContractPdfs(
  supabase: SupabaseClient,
  args: {
    contractId: string;
    userId: number;
    hojaVida: HojaVidaFormData;
    contratoData: Record<string, unknown>;
    signaturePath: string;
    hojaVidaPdfPath: string | null;
    contratoPdfPath: string | null;
    compra: CompraContratoInput | null;
  },
): Promise<{ hojaVidaPdfPath: string; contratoPdfPath: string }> {
  const { data: sigFile, error: sigError } = await supabase.storage
    .from(BUCKET)
    .download(args.signaturePath);

  if (sigError || !sigFile) {
    throw new Error(
      `No se pudo leer la firma guardada. ${sigError?.message ?? ""}`.trim(),
    );
  }

  const signatureDataUrl = `data:image/png;base64,${Buffer.from(await sigFile.arrayBuffer()).toString("base64")}`;
  const contrato = buildContratoDataFromStored(
    {
      ...args.contratoData,
      tipo_doc_contratante: args.hojaVida.tipo_identificacion,
      celular_contratante: args.hojaVida.celular,
    },
    args.compra,
  );
  const hojaJson = hojaVidaFormToJson(args.hojaVida);

  const [hojaVidaPdf, contratoPdf] = await Promise.all([
    generateHojaVidaPdf({
      hoja: hojaJson,
      signatureDataUrl,
      comercial: {
        placa: contrato.placa,
        chasis: contrato.chasis,
        color: contrato.color,
        referencia: contrato.referencia,
        modelo: contrato.modelo,
        cuotaInicial: contrato.cuotaInicial,
        montoVisita: contrato.montoVisita,
        valorCuota: contrato.valorCuota,
        frecuenciaPago: contrato.frecuenciaPago,
        estado: contrato.estado,
      },
    }),
    generateContratoPdf({
      contrato,
      signatureDataUrl,
    }),
  ]);

  const base = `${args.userId}/${args.contractId}`;
  const hojaVidaPdfPath = args.hojaVidaPdfPath ?? `${base}/hoja_vida.pdf`;
  const contratoPdfPath = args.contratoPdfPath ?? `${base}/contrato.pdf`;

  const uploads = await Promise.all([
    supabase.storage.from(BUCKET).upload(hojaVidaPdfPath, hojaVidaPdf, {
      contentType: "application/pdf",
      upsert: true,
    }),
    supabase.storage.from(BUCKET).upload(contratoPdfPath, contratoPdf, {
      contentType: "application/pdf",
      upsert: true,
    }),
  ]);
  const uploadError = uploads.find((u) => u.error)?.error;
  if (uploadError) {
    throw new Error(`No se pudo subir el PDF regenerado. ${uploadError.message}`);
  }

  return { hojaVidaPdfPath, contratoPdfPath };
}
