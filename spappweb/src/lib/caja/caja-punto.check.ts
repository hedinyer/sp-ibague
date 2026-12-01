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

const isEfectivo = (m: string | null | undefined) => !m || m === "efectivo";

assert.equal(
  cobroEntraCajaPunto({
    medio: "efectivo",
    contexto: "tarifa",
    actor: { userId: 1, usuario: "adminIbague" },
    isEfectivo,
  }),
  true,
);
assert.equal(
  cobroEntraCajaPunto({
    medio: "efectivo",
    contexto: "visita",
    actor: { userId: 1, usuario: "adminIbague" },
    isEfectivo,
  }),
  false,
);
assert.equal(
  cobroEntraCajaPunto({
    medio: "efectivo",
    contexto: "tarifa",
    actor: null,
    isEfectivo,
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
