import assert from "node:assert/strict";
import {
  hojasDeSede,
  permisoDeRuta,
  primeraRuta,
  rutaPermitida,
  tienePermiso,
} from "./permisos.ts";

assert.equal(tienePermiso(null, "caja.ver", false), true);
assert.equal(tienePermiso([], "caja.ver", false), false);
assert.equal(tienePermiso(["caja.ver"], "caja.ver", false), true);
assert.equal(tienePermiso([], "caja.egreso", true), true);
assert.equal(tienePermiso(null, "hoy.credito", false, "visitador"), false);
assert.equal(tienePermiso(null, "visitador.ver", false, "visitador"), true);

assert.equal(permisoDeRuta("/venta"), "venta.ver");
assert.equal(permisoDeRuta("/venta-contado"), "contado.ver");
assert.equal(permisoDeRuta("/taller/sebastian"), "taller.sebastian");
assert.equal(permisoDeRuta("/railweb"), null);
assert.equal(permisoDeRuta("/jhon"), null);
assert.equal(permisoDeRuta("/usuarios"), "__super__");

assert.equal(rutaPermitida("/caja", ["inventario.ver"], false), false);
assert.equal(rutaPermitida("/inventario", ["inventario.ver"], false), true);
assert.equal(rutaPermitida("/usuarios", null, false), false);
assert.equal(rutaPermitida("/usuarios", null, true), true);
assert.equal(primeraRuta(["inventario.ver"], false), "/inventario");
assert.equal(primeraRuta([], false), null);
assert.ok(hojasDeSede("ibague").includes("caja.ver"));
assert.equal(hojasDeSede("ibague").includes("jhon.ver"), false);

console.log("permisos.check: ok");
