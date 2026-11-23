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

// La caja compartida del punto es opt-in: por defecto nadie pertenece al grupo.
assert.equal(CAJA_PUNTO_USER_IDS.length, 0);
assert.equal(CAJA_PUNTO_USERNAMES.length, 0);

assert.equal(isCajaPuntoUserId(294), false);
assert.equal(isCajaPuntoUserId(null), false);
assert.equal(isCajaPuntoUsername("Olga"), false);
assert.equal(isCajaPuntoSession({ userId: 1, username: "admin" }), false);
assert.equal(isCajaPuntoActor({ userId: null, usuario: "admin" }), false);
assert.equal(isCajaPuntoActor(null), false);

assert.equal(cajaPuntoActorLabel({ userId: null, usuario: "juss" }), "juss");
assert.equal(cajaPuntoActorLabel(null), null);

assert.equal(actorDesdeConfirmadoPor("admin"), null);
assert.equal(actorDesdeConfirmadoPor("Ana")?.usuario, "Ana");

const isEfectivo = (m: string | null | undefined) => !m || m === "efectivo";

assert.equal(
  cobroEntraCajaPunto({
    medio: "efectivo",
    contexto: "tarifa",
    actor: { userId: 304, usuario: "Ana" },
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
  userId: 295,
  usuario: "Ana",
});
assert.equal(merged?.userId, 295);
assert.equal(cajaPuntoActorLabel(merged), "Ana");

console.log("caja-punto.check OK");