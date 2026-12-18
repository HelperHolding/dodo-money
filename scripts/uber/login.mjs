// Inicio de sesión en Uber Eats Manager desde una PC, para el extractor del servidor de n8n.
//   node scripts/uber/login.mjs --exportar uber-sesion.json      (o: npm run uber:login -- --exportar uber-sesion.json)
// Abre Edge con un perfil propio (%LOCALAPPDATA%\dodo-uber-perfil). Inicia sesión a mano (teléfono o correo y el código
// que manda Uber); al llegar al panel se guarda la sesión (cookies + localStorage) en el archivo y se cierra.
// El archivo equivale a una sesión iniciada: se copia al volumen del extractor (/datos/sesion.json) y no se comparte.
// UBER_NAVEGADOR: canal de Playwright (msedge por defecto; chrome también sirve).
import { join } from "node:path";
import { homedir } from "node:os";
import { chromium } from "playwright-core";
import { esLogin } from "./api.mjs";

const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? null : (process.argv[i + 1] ?? ""); };
const destino = arg("exportar");
if (!destino) { console.error("Uso: node scripts/uber/login.mjs --exportar uber-sesion.json"); process.exit(1); }
const perfil = process.env.UBER_PERFIL ?? join(process.env.LOCALAPPDATA ?? homedir(), "dodo-uber-perfil");

const contexto = await chromium.launchPersistentContext(perfil, { channel: process.env.UBER_NAVEGADOR ?? "msedge", headless: false, viewport: { width: 1366, height: 900 }, locale: "es-MX" });
try {
  const pagina = contexto.pages()[0] ?? await contexto.newPage();
  await pagina.goto("https://merchants.ubereats.com/manager/", { waitUntil: "domcontentloaded" });
  console.log("Inicia sesión en la ventana de Edge (tienes 10 minutos)…");
  await pagina.waitForURL((u) => !esLogin(u.href) && u.pathname.startsWith("/manager"), { timeout: 10 * 60_000 });
  await pagina.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {});
  await contexto.storageState({ path: destino });
  console.log(`Sesión exportada a ${destino}. Cópiala al volumen del extractor como sesion.json y no la compartas.`);
} finally {
  await contexto.close();
}
