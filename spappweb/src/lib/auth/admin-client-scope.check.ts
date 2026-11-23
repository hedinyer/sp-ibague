import assert from "node:assert";
import {
  isPostDeliveryCompraEstado,
  referralAllowedForScopedAdmin,
  referralMatchesAdminScope,
  resolveAdminClientReferralScope,
  SCOPED_ADMIN_HIDDEN_QUEUES,
  SCOPED_ADMIN_SHARED_EXTRAS,
} from "./admin-client-scope.ts";

assert.equal(referralMatchesAdminScope("ana", null), true);
assert.equal(referralMatchesAdminScope("ana", "ana"), true);
assert.equal(referralMatchesAdminScope("otro", "ana"), false);
assert.equal(referralAllowedForScopedAdmin("ana", "ana"), true);
assert.equal(referralAllowedForScopedAdmin("otro", "ana"), false);
assert.equal(referralAllowedForScopedAdmin("otro", null), true);
assert.equal(SCOPED_ADMIN_SHARED_EXTRAS.length, 0);

assert.equal(isPostDeliveryCompraEstado("entregada"), true);
assert.equal(isPostDeliveryCompraEstado("saldada"), true);
assert.equal(isPostDeliveryCompraEstado("lista_retiro"), false);
assert.equal(isPostDeliveryCompraEstado("pendiente_pago"), false);

assert.ok(SCOPED_ADMIN_HIDDEN_QUEUES.includes("morosos"));
assert.ok(SCOPED_ADMIN_HIDDEN_QUEUES.includes("recoger"));
assert.ok(SCOPED_ADMIN_HIDDEN_QUEUES.includes("motos_sin_visita"));

// Sin mapas hardcoded, nadie tiene scope por ID/usuario.
assert.equal(
  resolveAdminClientReferralScope({
    isLoggedIn: true,
    userId: 2,
    username: "Opinilla",
  }),
  null,
);
assert.equal(
  resolveAdminClientReferralScope({ isLoggedIn: false, userId: 2 }),
  null,
);

console.log("admin-client-scope.check OK");