export type ParsedMapsLocation = { lat: number; lng: number };

const PAIR =
  /(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)/;

function isValidCoord(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

function pair(latRaw: string, lngRaw: string): ParsedMapsLocation | null {
  const lat = Number(latRaw);
  const lng = Number(lngRaw);
  return isValidCoord(lat, lng) ? { lat, lng } : null;
}

function pairFromText(value: string): ParsedMapsLocation | null {
  const m = value.match(PAIR);
  return m ? pair(m[1], m[2]) : null;
}

/** Extrae lat/lng de un link de Google/Apple Maps, geo: o "lat, lng". */
export function parseMapsLocation(text: string): ParsedMapsLocation | null {
  const raw = text.trim();
  if (!raw) return null;

  const at = raw.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
  if (at) {
    const found = pair(at[1], at[2]);
    if (found) return found;
  }

  const bang = raw.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (bang) {
    const found = pair(bang[1], bang[2]);
    if (found) return found;
  }

  const geo = raw.match(/geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/i);
  if (geo) {
    const found = pair(geo[1], geo[2]);
    if (found) return found;
  }

  try {
    const url = new URL(raw.includes("://") ? raw : `https://maps.google.com/?${raw}`);
    for (const key of ["q", "query", "ll", "destination", "center", "sll"]) {
      const value = url.searchParams.get(key);
      if (!value) continue;
      const found = pairFromText(value);
      if (found) return found;
    }
  } catch {
    // texto plano
  }

  return pairFromText(raw);
}

const MAPS_HOST =
  /^(?:maps\.app\.goo\.gl|goo\.gl|(?:www\.)?google(?:\.com)?(?:\.[a-z]{2})?|maps\.google(?:\.com)?(?:\.[a-z]{2})?|maps\.apple\.com)$/i;

export function isMapsLinkHost(hostname: string): boolean {
  return MAPS_HOST.test(hostname);
}
