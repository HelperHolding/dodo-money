/**
 * Dodo MX vive bajo helperholding.com/dodopizza (detrás de la puerta de HelperHolding), así que todo cuelga de este
 * prefijo (`basePath`). `next/link`, `redirect()`, `router.push()` y los Server Actions lo agregan solos. A mano hay que
 * ponerlo en: `<a href>`, `<img src>`, `<form action>` con texto, `fetch()`, redirects de route handlers y URLs
 * absolutas que salen de la app (correos, PDF, Excel, .ics, MCP).
 */
export const BASE = "/dodopizza";

/**
 * Dirección pública de producción para lo que se imprime o se guarda fuera de la app (PDF, Excel).
 * Cuando helperholding.com apunte a la puerta, cambia a "https://helperholding.com".
 */
export const ORIGEN_PUBLICO = "https://dodo-money-j31t.vercel.app";

/** Selector de marca de helperholding.com (no cierra sesión). URL completa: desde mx-portal.dodopizza.org no existe /entrar. */
export const SELECTOR_MARCAS = "https://www.helperholding.com/entrar";

/** Ruta interna con el prefijo. Las URL completas (Storage, blob:, data:, #ancla) y las que ya lo traen pasan igual. */
export function publica<T extends string | null | undefined>(ruta: T): T {
  if (!ruta || !ruta.startsWith("/") || ruta.startsWith("//") || ruta === BASE || ruta.startsWith(`${BASE}/`) || ruta.startsWith(`${BASE}?`)) return ruta;
  return `${BASE}${ruta}` as T;
}
