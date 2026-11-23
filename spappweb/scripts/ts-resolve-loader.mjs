/**
 * Registra los hooks de resolución antes de ejecutar un check.
 * Se usa con `node --import ./scripts/ts-resolve-loader.mjs archivo.check.ts`.
 */
import { register } from "node:module";
import { pathToFileURL } from "node:url";

register("./ts-resolve-hooks.mjs", pathToFileURL(import.meta.filename));
