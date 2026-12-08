import type { NextConfig } from "next";
import { BASE } from "./lib/ruta";

// Dominio de producción fijo. VERCEL_PROJECT_PRODUCTION_URL no sirve aquí: en producción el rewrite daba 502
// (DNS_HOSTNAME_NOT_FOUND) y dejaba sin /api viejo a n8n, Rappi, Grok y los .ics.
const PROPIO = "https://dodo-money-j31t.vercel.app";

const nextConfig: NextConfig = {
  basePath: BASE,
  experimental: {
    serverActions: {
      bodySizeLimit: "5mb",
      // Detrás de la puerta el Origin es helperholding.com y el Host el de Vercel: sin esto Next rechaza los Server Actions.
      allowedOrigins: ["helperholding.com", "www.helperholding.com"],
    },
  },
  // Rutas viejas sin el prefijo. Las páginas (favoritos, QR de tickets, enlaces de invitación, baja y órdenes de compra
  // ya enviados) se redirigen; /api no, porque n8n, Rappi, el cron de Dodo IS, Grok (MCP), los calendarios .ics
  // suscritos y el píxel/clic de correos ya enviados la llaman con POST o sin seguir redirecciones: se reescribe.
  async redirects() {
    return [
      { source: "/", destination: BASE, basePath: false, permanent: false },
      { source: "/:ruta((?!dodopizza(?:/|$)|api(?:/|$)).+)", destination: `${BASE}/:ruta`, basePath: false, permanent: false },
    ];
  },
  async rewrites() {
    return {
      beforeFiles: [{ source: "/api/:ruta*", destination: `${PROPIO}${BASE}/api/:ruta*`, basePath: false }],
      afterFiles: [],
      fallback: [],
    };
  },
};

export default nextConfig;
