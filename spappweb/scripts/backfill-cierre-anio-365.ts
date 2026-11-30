/**
 * Backfill cuota de cierre a 365 días en compras lista_retiro/entregada.
 * Run: npx tsx scripts/backfill-cierre-anio-365.ts
 */
import Module from "node:module";

const req = Module.prototype.require;
Module.prototype.require = function (this: NodeModule, id: string) {
  if (id === "server-only") return {};
  return req.apply(this, arguments as unknown as [string]);
};

async function main() {
  const { createAdminClient } = await import("../src/lib/supabase/admin");
  const { ensureCierreAnio365 } = await import(
    "../src/lib/payments/ensure-quincenal-cierre-5dias"
  );

  const supabase = createAdminClient();
  const { data: compras, error } = await supabase
    .from("user_moto_compra")
    .select("id, placa, modelo, frecuencia_pago, estado")
    .in("estado", ["lista_retiro", "entregada"])
    .in("frecuencia_pago", ["semanal", "quincenal", "mensual"]);

  if (error) throw new Error(error.message);
  if (!compras?.length) {
    console.log("Sin compras activas semanal/quincenal/mensual.");
    return;
  }

  for (const c of compras) {
    const r = await ensureCierreAnio365(supabase, c.id as string);
    console.log(
      `${r.added ? "ADD" : "OK "} ${c.placa} ${c.modelo} ${c.frecuencia_pago}`,
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
