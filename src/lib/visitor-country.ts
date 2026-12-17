/**
 * Where the visitor is, as the host's edge works it out from their IP
 * address: Vercel's `x-vercel-ip-country` or Cloudflare's `cf-ipcountry`.
 * `null` when neither is set (`next dev` on your machine, or a host without
 * geolocation) or the value isn't a country (Cloudflare's `XX` for unknown,
 * `T1` for Tor). Under `next dev`, `DEV_VISITOR_COUNTRY` stands in for it so
 * the restricted view can be tried locally.
 */
export function visitorCountry(headers: Headers): string | null {
  const devCountry = process.env.NODE_ENV === "development" ? process.env.DEV_VISITOR_COUNTRY : undefined;
  const code = (devCountry || headers.get("x-vercel-ip-country") || headers.get("cf-ipcountry"))?.trim().toUpperCase();
  return code && /^[A-Z]{2}$/.test(code) && code !== "XX" ? code : null;
}
