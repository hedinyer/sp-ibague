import assert from "node:assert/strict";
import { getSiteUrl, hojaVidaUrl, visitadorPortalUrl } from "./site-url";

const prev = { ...process.env };

function resetEnv() {
  for (const key of Object.keys(process.env)) {
    if (
      key.startsWith("NEXT_PUBLIC_") ||
      key === "VERCEL_URL" ||
      key === "VERCEL_PROJECT_PRODUCTION_URL"
    ) {
      delete process.env[key];
    }
  }
}

try {
  resetEnv();
  assert.equal(getSiteUrl(), "http://localhost:3002");

  process.env.NEXT_PUBLIC_SITE_URL = "https://custom.example/";
  assert.equal(getSiteUrl(), "https://custom.example");

  delete process.env.NEXT_PUBLIC_SITE_URL;
  process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL = "sp-ibague.vercel.app";
  assert.equal(getSiteUrl(), "https://sp-ibague.vercel.app");

  delete process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL;
  process.env.VERCEL_URL = "sp-ibague-git-main.vercel.app";
  assert.equal(getSiteUrl(), "https://sp-ibague-git-main.vercel.app");

  process.env.NEXT_PUBLIC_SITE_URL = "https://sp-ibague.vercel.app";
  assert.equal(visitadorPortalUrl("ana"), "https://sp-ibague.vercel.app/visitador/login?u=ana");
  assert.equal(hojaVidaUrl("punto-de-venta"), "https://sp-ibague.vercel.app/hojadevida?ref=punto-de-venta");
  assert.equal(hojaVidaUrl(), "https://sp-ibague.vercel.app/hojadevida");

  console.log("site-url.check.ts: ok");
} finally {
  for (const [k, v] of Object.entries(prev)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}
