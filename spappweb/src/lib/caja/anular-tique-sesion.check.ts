import assert from "node:assert/strict";
import {
  motivoBloqueoAnularTique,
  sesionDueñaDeVenta,
} from "./anular-tique-sesion.ts";

const ayer = {
  openedAt: "2026-11-19T14:18:06.093Z",
  closedAt: null as string | null,
};
const hoy = {
  openedAt: "2026-11-20T13:55:46.913Z",
  closedAt: null as string | null,
};
const ayerCerrada = {
  openedAt: "2026-11-19T14:18:06.093Z",
  closedAt: "2026-11-19T23:00:00.000Z",
};

const tique97 = "2026-11-19T14:18:50.973Z";

// El tique de ayer pertenece a la sesión de ayer, no a la de hoy.
const dueña = sesionDueñaDeVenta(tique97, [hoy, ayer]);
assert.equal(dueña?.openedAt, ayer.openedAt);

// Con la sesión dueña aún abierta, anular debe estar permitido (el bug
// anterior exigía created_at >= opened_at de "hoy" y bloqueaba esto).
assert.equal(
  motivoBloqueoAnularTique({ tique: "000097", sesionDueña: dueña }),
  null,
);

// Si el turno dueño ya cerró, el arqueo queda congelado.
assert.match(
  motivoBloqueoAnularTique({
    tique: "000097",
    sesionDueña: ayerCerrada,
  }) ?? "",
  /turno ya cerrado/,
);

assert.match(
  motivoBloqueoAnularTique({ tique: "000097", sesionDueña: null }) ?? "",
  /No hay sesión/,
);

// Un tique de hoy cae en la sesión de hoy.
assert.equal(
  sesionDueñaDeVenta("2026-11-20T14:03:53.390Z", [hoy, ayer])?.openedAt,
  hoy.openedAt,
);

console.log("anular-tique-sesion.check.ts: ok");
