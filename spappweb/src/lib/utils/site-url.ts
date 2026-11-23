const LOCAL_SITE_URL = "http://localhost:3002";

function withProtocol(url: string) {
  const trimmed = url.trim().replace(/\/$/, "");
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function getSiteUrl() {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, "");

  if (typeof window !== "undefined" && window.location?.origin) {
    return window.location.origin;
  }

  const production =
    process.env.NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL ||
    process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (production?.trim()) return withProtocol(production);

  const deployment =
    process.env.NEXT_PUBLIC_VERCEL_URL || process.env.VERCEL_URL;
  if (deployment?.trim()) return withProtocol(deployment);

  return LOCAL_SITE_URL;
}

export function visitadorPortalUrl(username?: string | null) {
  const base = `${getSiteUrl()}/visitador/login`;
  const user = username?.trim();
  if (!user) return base;
  return `${base}?u=${encodeURIComponent(user)}`;
}

/** Link público de hoja de vida; `ref` solo si hay que atribuir comisión. */
export function hojaVidaUrl(ref?: string | null) {
  const base = `${getSiteUrl()}/hojadevida`;
  const slug = ref?.trim();
  if (!slug) return base;
  return `${base}?ref=${encodeURIComponent(slug)}`;
}
