/**
 * Hooks de resolución para los checks.
 *
 * Los `.check.ts` corren con node directo (`--experimental-strip-types`), que no
 * conoce el alias `@/` de TypeScript ni resuelve imports sin extensión. Este
 * hook traduce `@/x` a `src/x` y prueba las extensiones que usa el repo, para
 * que un check pueda importar módulos de `src` igual que lo hace la app.
 */
import { fileURLToPath, pathToFileURL } from "node:url";
import { existsSync, statSync } from "node:fs";
import path from "node:path";

const srcDir = path.join(process.cwd(), "src");
const EXTENSIONES = [".ts", ".tsx", ".mjs", ".js", "/index.ts"];

function conExtension(base) {
  if (existsSync(base) && statSync(base).isFile()) return base;
  for (const ext of EXTENSIONES) {
    const candidato = base + ext;
    if (existsSync(candidato)) return candidato;
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  let base = null;

  if (specifier.startsWith("@/")) {
    base = path.join(srcDir, specifier.slice(2));
  } else if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    !path.extname(specifier)
  ) {
    const padre = context.parentURL ? new URL(".", context.parentURL) : null;
    if (padre) {
      // `new URL(".", ...)` ya apunta al directorio; no aplicar dirname encima.
      base = path.resolve(fileURLToPath(padre), specifier);
    }
  }

  if (base) {
    const file = conExtension(base);
    if (file) {
      return { url: pathToFileURL(file).href, shortCircuit: true };
    }
  }

  return nextResolve(specifier, context);
}
