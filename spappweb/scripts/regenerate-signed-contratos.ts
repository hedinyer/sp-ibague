/**
 * Regenera PDFs de contratos firmados con la plantilla actual de Ibagué
 * (texto Girardot + ciudad Ibagué; quincenal=24, mensual=12).
 * Run: npx tsx scripts/regenerate-signed-contratos.ts
 */
import Module from "node:module";

const req = Module.prototype.require;
Module.prototype.require = function (this: NodeModule, id: string) {
  if (id === "server-only") return {};
  return req.apply(this, arguments as unknown as [string]);
};

async function main() {
  const { createAdminClient } = await import("../src/lib/supabase/admin");
  const { parseHojaVidaForm } = await import(
    "../src/lib/contracts/hoja-vida-schema"
  );
  const { regenerateSignedContractPdfs } = await import(
    "../src/lib/contracts/regenerate-signed-pdfs"
  );
  const { buildContratoComercial } = await import(
    "../src/lib/contracts/contrato-renting-clausulas"
  );

  const supabase = createAdminClient();

  const { data: contracts, error } = await supabase
    .from("digital_contracts")
    .select(
      "id, user_id, hoja_vida_data, contrato_data, signature_path, hoja_vida_pdf_path, contrato_pdf_path",
    )
    .eq("status", "firmado")
    .not("signature_path", "is", null);

  if (error) throw new Error(error.message);
  if (!contracts?.length) {
    console.log("No hay contratos firmados.");
    return;
  }

  console.log(`Regenerando ${contracts.length} contrato(s)…`);

  for (const row of contracts) {
    const signaturePath = row.signature_path as string;
    const userId = row.user_id as number;
    const hojaVida = parseHojaVidaForm(
      (row.hoja_vida_data as Record<string, unknown>) ?? {},
    );
    const { data: compra } = await supabase
      .from("user_moto_compra")
      .select(
        "modelo, color, placa, chasis, serial_motor, referencia, frecuencia_pago, cuota_inicial_monto, monto_cuota_periodo, monto_visita_monto, monto_cuota_adelantada",
      )
      .eq("user_id", userId)
      .maybeSingle();

    const compraInput =
      compra?.placa && compra.chasis
        ? {
            modelo: compra.modelo as string,
            color: compra.color as string,
            placa: compra.placa as string,
            chasis: compra.chasis as string,
            referencia: (compra.referencia as string | null) ?? null,
            frecuencia_pago: compra.frecuencia_pago as
              | "diario"
              | "semanal"
              | "quincenal"
              | "mensual",
            cuota_inicial_monto: compra.cuota_inicial_monto as number,
            monto_cuota_periodo: compra.monto_cuota_periodo as number,
            monto_visita_monto: Number(compra.monto_visita_monto ?? 0),
            monto_cuota_adelantada: Number(
              compra.monto_cuota_adelantada ?? 0,
            ),
            serial_motor: (compra.serial_motor as string | null) ?? null,
          }
        : null;

    const comercial = compraInput ? buildContratoComercial(compraInput) : null;
    const prev = (row.contrato_data as Record<string, unknown>) ?? {};

    const contratoData: Record<string, unknown> = {
      ...prev,
      celular_contratante: hojaVida.celular,
      ...(comercial
        ? {
            total_contrato: comercial.totalContrato,
            forma_pago_inicial: comercial.formaPagoInicial,
            forma_pago_saldo: comercial.formaPagoSaldo,
            medios_pago: comercial.mediosPago,
            duracion_texto: comercial.duracionTexto,
            valor_cuota: compraInput!.monto_cuota_periodo,
            cuota_inicial: compraInput!.cuota_inicial_monto,
            monto_visita: compraInput!.monto_visita_monto ?? 0,
            monto_cuota_adelantada: compraInput!.monto_cuota_adelantada ?? 0,
            serial_motor: compraInput!.serial_motor ?? null,
            frecuencia_pago: compraInput!.frecuencia_pago,
            moto_modelo: comercial.modelo,
            moto_color: comercial.color,
            moto_placa: comercial.placa,
            moto_chasis: comercial.chasis,
            moto_estado: comercial.estado,
            // quincenal=24, mensual=12, semanal=52, diario=365
            num_periodos:
              compraInput!.frecuencia_pago === "quincenal"
                ? 24
                : compraInput!.frecuencia_pago === "semanal"
                  ? 52
                  : compraInput!.frecuencia_pago === "mensual"
                    ? 12
                    : 365,
            dias_contrato: null,
          }
        : {}),
    };

    const paths = await regenerateSignedContractPdfs(supabase, {
      contractId: row.id as string,
      userId,
      hojaVida,
      contratoData,
      signaturePath,
      hojaVidaPdfPath: (row.hoja_vida_pdf_path as string | null) ?? null,
      contratoPdfPath: (row.contrato_pdf_path as string | null) ?? null,
      compra: compraInput,
    });

    const { error: updateError } = await supabase
      .from("digital_contracts")
      .update({
        contrato_data: contratoData,
        hoja_vida_pdf_path: paths.hojaVidaPdfPath,
        contrato_pdf_path: paths.contratoPdfPath,
        updated_at: new Date().toISOString(),
      })
      .eq("id", row.id);
    if (updateError) throw new Error(updateError.message);

    console.log(
      `OK user ${userId} ${hojaVida.nombre_completo}` +
        (comercial
          ? ` · ${compraInput!.frecuencia_pago} · ${comercial.totalContrato} · ${comercial.formaPagoSaldo.slice(0, 80)}…`
          : ""),
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
