import assert from "node:assert/strict";
import {
  CAJA_PUNTO_USER_IDS,
  CAJA_PUNTO_USERNAMES,
  actorDesdeConfirmadoPor,
  cajaPuntoActorLabel,
  cobroEntraCajaPunto,
  isCajaPuntoActor,
  isCajaPuntoSession,
  isCajaPuntoUserId,
  isCajaPuntoUsername,
  mergeActor,
} from "./caja-punto.ts";

assert.deepEqual([...CAJA_PUNTO_USER_IDS], [1]);
assert.deepEqual([...CAJA_PUNTO_USERNAMES], ["adminibague"]);

assert.equal(isCajaPuntoUserId(1), true);
assert.equal(isCajaPuntoUserId(294), false);
assert.equal(isCajaPuntoUserId(null), false);
assert.equal(isCajaPuntoUsername("adminIbague"), true);
assert.equal(isCajaPuntoUsername("Olga"), false);
assert.equal(isCajaPuntoSession({ userId: 1, username: "adminIbague" }), true);
assert.equal(isCajaPuntoSession({ userId: 99, username: "otro" }), false);
assert.equal(isCajaPuntoActor({ userId: 1, usuario: "adminIbague" }), true);
assert.equal(isCajaPuntoActor({ userId: null, usuario: "admin" }), false);
assert.equal(isCajaPuntoActor(null), false);

assert.equal(
  cajaPuntoActorLabel({ userId: 1, usuario: null }),
  "adminIbague",
);
assert.equal(cajaPuntoActorLabel({ userId: null, usuario: "adminibague" }), "adminIbague");
assert.equal(cajaPuntoActorLabel(null), null);

assert.equal(actorDesdeConfirmadoPor("admin"), null);
assert.equal(actorDesdeConfirmadoPor("adminIbague")?.usuario, "adminIbague");

assert.equal(
  cobroEntraCajaPunto({
    contexto: "tarifa",
    actor: { userId: 1, usuario: "adminIbague" },
  }),
  true,
);
assert.equal(
  cobroEntraCajaPunto({
    actor: { userId: 1, usuario: "adminIbague" },
  }),
  true,
  "transferencias del punto sí se ven en caja",
);
assert.equal(
  cobroEntraCajaPunto({
    contexto: "visita",
    actor: { userId: 1, usuario: "adminIbague" },
  }),
  true,
  "visitas domiciliarias del punto sí entran a caja",
);
assert.equal(
  cobroEntraCajaPunto({
    contexto: "visita",
    actor: null,
  }),
  true,
  "visitas entran aunque no haya actor (cuadre del día)",
);
assert.equal(
  cobroEntraCajaPunto({
    contexto: "tarifa",
    actor: null,
  }),
  false,
);

const merged = mergeActor(actorDesdeConfirmadoPor("admin"), {
  userId: 1,
  usuario: "adminIbague",
});
assert.equal(merged?.userId, 1);
assert.equal(cajaPuntoActorLabel(merged), "adminIbague");

console.log("caja-punto.check OK");
