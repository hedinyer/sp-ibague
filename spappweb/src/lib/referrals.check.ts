import assert from "node:assert";
import {
  assertVisitadorAllowedForReferral,
  buildReferralLeaderboard,
  commissionPeriodFromKey,
  currentCommissionPeriod,
  filterVisitadoresForReferral,
  isHiddenEquipoReferral,
  isHiddenReferral,
  isSegregatedInboxReferral,
  parseReferralSource,
  purchaseLeaderboardReferral,
  rankLeaderboard,
  referralLabel,
  resolveReferralSource,
  shiftCommissionPeriod,
  visitadorMatchesReferral,
} from "./referrals.ts";

assert.equal(parseReferralSource("guillen"), null);
assert.equal(isHiddenReferral("guillen"), false);
assert.equal(isHiddenReferral(null), false);
assert.equal(isHiddenEquipoReferral("yhosmer"), false);
assert.equal(isSegregatedInboxReferral("guillen", "2026-08-01T12:00:00.000Z"), false);
assert.equal(isSegregatedInboxReferral("guillen", null), false);
assert.equal(parseReferralSource("call-center"), "call-center");
assert.equal(parseReferralSource("punto-de-venta"), "punto-de-venta");
assert.equal(parseReferralSource("SebastianB"), "sebastianb");
assert.equal(referralLabel("sebastianb"), "SebastianB");
assert.equal(parseReferralSource("hacker"), null);
assert.equal(referralLabel("call-center"), "Call center");
assert.equal(referralLabel("punto-de-venta"), "Punto de venta");
assert.equal(resolveReferralSource(null), "punto-de-venta");
assert.equal(resolveReferralSource(""), "punto-de-venta");
assert.equal(resolveReferralSource("guillen"), "punto-de-venta");
assert.equal(resolveReferralSource("call-center"), "call-center");
assert.equal(purchaseLeaderboardReferral("guillen"), "punto-de-venta");
assert.equal(purchaseLeaderboardReferral(null), "punto-de-venta");

const board = buildReferralLeaderboard({
  "call-center": 5,
  "punto-de-venta": 2,
  guillen: 99,
});
assert.equal(board[0].rank, 1);
assert.equal(board[0].slug, "call-center");
assert.equal(board[1].rank, 2);
assert.equal(board[1].slug, "punto-de-venta");
assert.equal(board.length, 3);
assert.equal(board[2].slug, "sebastianb");
assert.equal(board[2].count, 0);
assert.equal(board[2].rank, 3);
assert.equal(
  board.find((r) => r.slug === "guillen"),
  undefined,
);

const visitadores = [
  { id: 1, nombre: "Ana" },
  { id: 2, nombre: "Luis" },
  { id: 3, nombre: "Otro" },
];
// Sin referrals con lock de visitador: cualquiera puede asignarse a cualquiera.
assert.deepEqual(
  filterVisitadoresForReferral(visitadores, "punto-de-venta").map((v) => v.id),
  [1, 2, 3],
);
assert.deepEqual(
  filterVisitadoresForReferral(visitadores, null).map((v) => v.id),
  [1, 2, 3],
);
assert.equal(visitadorMatchesReferral("Ana", "punto-de-venta"), false);
assertVisitadorAllowedForReferral("Otro", "punto-de-venta");
assertVisitadorAllowedForReferral("Otro", "call-center");

const visitadoresBoard = rankLeaderboard([
  { slug: "1", label: "Ana", count: 3 },
  { slug: "2", label: "Luis", count: 3 },
  { slug: "3", label: "Otro", count: 1 },
]);
assert.equal(visitadoresBoard[0].rank, 1);
assert.equal(visitadoresBoard[1].rank, 1);
assert.equal(visitadoresBoard[2].rank, 3);

const jul = commissionPeriodFromKey("2026-07-20");
assert.ok(jul);
assert.equal(jul!.key, "2026-07-20");
assert.equal(jul!.startIso, new Date("2026-07-20T00:00:00.000-05:00").toISOString());
assert.equal(jul!.endExclusiveIso, new Date("2026-08-06T00:00:00.000-05:00").toISOString());
assert.match(jul!.label, /20.*– 5/);

const legacy = commissionPeriodFromKey("2026-07");
assert.equal(legacy?.key, "2026-07-20");

const mid5 = commissionPeriodFromKey("2026-08-05");
assert.ok(mid5);
assert.equal(mid5!.startIso, new Date("2026-08-05T00:00:00.000-05:00").toISOString());
assert.equal(mid5!.endExclusiveIso, new Date("2026-08-21T00:00:00.000-05:00").toISOString());
assert.match(mid5!.label, /5.*– 20/);

// 1–4 ago → aún en 20 jul–5 ago; 5–19 → 5–20 ago; ≥20 → 20 ago–5 sep
assert.equal(
  currentCommissionPeriod(new Date("2026-08-03T12:00:00-05:00")).key,
  "2026-07-20",
);
assert.equal(
  currentCommissionPeriod(new Date("2026-07-15T15:00:00-05:00")).key,
  "2026-07-05",
);
assert.equal(
  currentCommissionPeriod(new Date("2026-07-25T12:00:00-05:00")).key,
  "2026-07-20",
);
assert.equal(
  currentCommissionPeriod(new Date("2026-08-10T12:00:00-05:00")).key,
  "2026-08-05",
);

assert.equal(shiftCommissionPeriod("2026-07-20", 1)?.key, "2026-08-05");
assert.equal(shiftCommissionPeriod("2026-08-05", 1)?.key, "2026-08-20");
assert.equal(shiftCommissionPeriod("2026-07-20", -1)?.key, "2026-07-05");
assert.equal(shiftCommissionPeriod("2026-07-05", -1)?.key, "2026-06-20");
assert.equal(shiftCommissionPeriod("2026-07", 1)?.key, "2026-08-05");

console.log("referrals.check: ok");
