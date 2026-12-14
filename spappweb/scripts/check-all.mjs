import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const checks = [
  "src/lib/contracts/hoja-vida.check.ts",
  "src/lib/contracts/contrato.check.ts",
  "src/lib/pipeline/pipeline.check.ts",
  "src/lib/pipeline/producto-credito-paz-salvo.check.ts",
  "src/lib/pipeline/mora-utils.check.ts",
  "src/lib/pipeline/multas.check.ts",
  "src/lib/pipeline/asesora-calendario.check.ts",
  "src/lib/admin/titularidad.check.ts",
  "src/lib/garaje/stock-segunda.check.ts",
  "src/lib/garaje/estado-por-venta.check.ts",
  "src/lib/payments/primer-pago-progress.check.ts",
  "src/lib/payments/recompactar-pagos-tarifa.check.ts",
  "src/lib/payments/ensure-quincenal-cierre-5dias.check.ts",
  "src/lib/caja/caja-punto.check.ts",
  "src/lib/caja/caja-grafo.check.ts",
  "src/lib/caja/caja-dia.check.ts",
  "src/lib/caja/pago-mixto-moto.check.ts",
  "src/lib/payments/recargo-datafono.check.ts",
  "src/lib/printing/venta-moto-recibo-totales.check.ts",
  "src/lib/caja/consecutivos.check.ts",
  "src/lib/caja/anular-tique-sesion.check.ts",
  "src/lib/caja/export-cuadre-excel.check.ts",
  "src/lib/cotizacion/format.check.ts",
  "src/lib/caja/fuera-de-caja.check.ts",
  "src/lib/printing/arqueo-consecutivos.check.ts",
  "src/lib/printing/caja-movimiento-receipt.check.ts",
  "src/lib/printing/venta-producto-receipt.check.ts",
  "src/lib/moto-payment.check.ts",
  "src/lib/utils/format.check.ts",
  "src/lib/utils/parse-maps-location.check.ts",
  "src/lib/utils/site-url.check.ts",
  "src/lib/gps/ubicacionGps.check.ts",
  "src/lib/search/fuzzy-text.check.ts",
  "src/lib/inventario/numeros.check.ts",
  "src/lib/clientes/cliente-ficha-tab.check.ts",
  "src/lib/auth/permisos.check.ts",
  "src/lib/auth/admin-client-scope.check.ts",
  "src/lib/referrals.check.ts",
  "src/lib/recogidas/fuente.check.ts",
  "src/lib/recogidas/parqueadero-puntos.check.ts",
];

// El loader resuelve el alias `@/` y los imports sin extensión, que node no
// entiende por sí solo al ejecutar TypeScript de forma directa.
const loader = `--import=${pathToFileURL(path.join(root, "scripts", "ts-resolve-loader.mjs")).href}`;

function run(file) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [loader, "--experimental-strip-types", file],
      { cwd: root, stdio: "inherit", shell: false },
    );
    child.on("exit", (code) => {
      if (code === 0) resolve(undefined);
      else reject(new Error(`${file} exited ${code}`));
    });
    child.on("error", reject);
  });
}

const results = await Promise.allSettled(checks.map(run));
const failed = results.filter((r) => r.status === "rejected");
if (failed.length > 0) {
  process.exit(1);
}

console.log("check:all OK");
