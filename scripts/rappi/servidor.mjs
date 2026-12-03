// Servicio del extractor Rappi para el servidor de n8n (contenedor Docker).
// n8n lo llama con POST /sincronizar {tienda?, fecha?, revisar?, cache?, repasar?} y recibe el mismo resultado que armaba el nodo "Leer Rappi":
// {fecha, tienda, estado, mensaje, ordenes, renglones, omitidas, revisar, cuerpo}. El envío a la app lo hace n8n.
//
// La sesión vive en ESTADO (storageState de Playwright: cookies + localStorage). Se sube una vez desde la PC
// (npm run rappi:login -- --exportar sesion.json) y el servicio la reescribe tras cada corrida, igual que un navegador.
//
// fecha: AAAA-MM-DD, "hoy" o vacío (= ayer, hora de México). Con cache: true (vueltas en vivo cada 15 min) las órdenes ya
// terminadas en una vuelta anterior del mismo día no se vuelven a abrir; el cierre del día siguiente va sin caché.
// repasar: N (cierre de las 6:30) revisa además los N días anteriores a fecha y reenvía solo las órdenes cuyo estado cambió
// (p. ej. Finalizado → Cancelado); las que no estaban registradas quedan como referencia sin reimportarse.
// La respuesta incluye cambios: [{rappi_id, fecha, de, a}].
//
// La sesión del login clásico dura 24 h: con RAPPI_USUARIO / RAPPI_PASSWORD el servicio vuelve a entrar solo (login.mjs).
//
// Varias tiendas: Rappi Turbo es otra tienda del portal (MX1930494033) con la misma sesión. n8n pide una tienda por
// vuelta (la app guarda una tienda por envío); sin "tienda" se lee RAPPI_TIENDA. RAPPI_TIENDAS lista las adicionales.
//
// Variables: EXTRACTOR_KEY (header x-api-key), RAPPI_TIENDA (principal), RAPPI_TIENDAS (adicionales, separadas por coma),
// ESTADO (default /datos/sesion.json), PUERTO (3100), RAPPI_USUARIO, RAPPI_PASSWORD, RAPPI_PAIS (default México).
import { createServer } from "node:http";
import { existsSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "playwright-core";
import { ordenDesdeApi, fechaListado, planearVuelta, planearRepaso, esperarHasta, avanzarConReintentos, sinRechazoSuelto, tiendasPermitidas, elegirTienda, nombreCache, fechaDeCache, crearTurnos } from "./api.mjs";
import { iniciarSesion } from "./login.mjs";

const PORTAL = "https://restaurantes.rappi.com";
const { EXTRACTOR_KEY, RAPPI_TIENDA = "MX1930486109", RAPPI_TIENDAS, ESTADO = "/datos/sesion.json", PUERTO = "3100", CHROMIUM, RAPPI_USUARIO, RAPPI_PASSWORD, RAPPI_PAIS } = process.env;
if (!EXTRACTOR_KEY) { console.error("Falta EXTRACTOR_KEY"); process.exit(1); }
const TIENDAS = tiendasPermitidas(RAPPI_TIENDAS, RAPPI_TIENDA);

const hoyMX = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
const restarDias = (fecha, n) => { const d = new Date(`${fecha}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const ayerMX = () => restarDias(hoyMX(), 1);
const DIAS_CACHE = 10; // cubre el repaso de 7 días con margen

// Caché por día de órdenes terminadas (sin datos personales: es el mismo cuerpo que se manda a la app).
const DATOS = dirname(ESTADO);
const archivoCache = (tienda, fecha) => join(DATOS, nombreCache(tienda, fecha, RAPPI_TIENDA));
const leerCache = (tienda, fecha) => { try { return JSON.parse(readFileSync(archivoCache(tienda, fecha), "utf8")); } catch { return {}; } };
function guardarCache(tienda, fecha, cache) {
  const tmp = archivoCache(tienda, fecha) + ".tmp";
  writeFileSync(tmp, JSON.stringify(cache)); renameSync(tmp, archivoCache(tienda, fecha));
  for (const f of readdirSync(DATOS)) { const dia = fechaDeCache(f); if (dia && dia < restarDias(hoyMX(), DIAS_CACHE)) unlinkSync(join(DATOS, f)); }
}

// Una corrida a la vez; otra tienda espera su turno y la misma tienda empalmada se salta (ver crearTurnos).
const turno = crearTurnos();

async function sincronizar({ tienda, fecha, revisar, usarCache, repasar = 0 }) {
  const NUM = tienda.slice(2);
  const base = { fecha, tienda, revisar, ordenes: 0, renglones: 0, omitidas: [], cuerpo: null };
  const navegador = await chromium.launch({ headless: true, ...(CHROMIUM ? { executablePath: CHROMIUM } : {}) });
  try {
    // Sin sesión guardada se arranca vacío y se entra con el login automático.
    const contexto = await navegador.newContext({ ...(existsSync(ESTADO) ? { storageState: ESTADO } : {}), viewport: { width: 1366, height: 900 }, locale: "es-MX", timezoneId: "America/Mexico_City" });
    const pagina = await contexto.newPage();
    // Se escuchan las respuestas que el propio portal pide: listado del historial y detalle de cada orden.
    const listado = new Map();
    let leyendo = 0; // respuestas del historial cuyo JSON todavía se está leyendo
    let fallosHistorial = 0; // respuestas del historial con error («Algo ocurrió» en el portal)
    pagina.on("response", async (r) => {
      if (!r.url().includes("/orders/partner/status/v2/stores/orders/history")) return;
      if (!r.ok()) { fallosHistorial++; return; }
      leyendo++;
      try {
        const j = await r.json();
        if (j?.error) fallosHistorial++;
        for (const it of j?.items ?? []) listado.set(String(it.id), it);
      } catch {} finally { leyendo--; }
    });
    const enLogin = () => new URL(pagina.url()).pathname.startsWith("/login");
    // El portal pasa por /login mientras valida la sesión; solo se da por vencida si se queda ahí. Con la sesión vencida
    // también puede quedarse en la página sin cargar el contenido (2 dic 2026: el historial nunca mostró «Mostrando»):
    // eso cuenta como no abierta, para que el historial pruebe el login automático en vez de fallar con el timeout.
    const abrir = async (url, texto) => {
      await pagina.goto(url, { waitUntil: "domcontentloaded" });
      const contenido = pagina.getByText(texto).first();
      await Promise.race([contenido.waitFor({ timeout: 60_000 }), pagina.waitForURL((u) => u.pathname.startsWith("/login"), { timeout: 60_000 })]).catch(() => {});
      if (enLogin()) await pagina.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30_000 }).catch(() => {});
      if (enLogin()) return false;
      return contenido.waitFor({ timeout: 30_000 }).then(() => true, () => false);
    };
    let vencida = { ...base, estado: "sesion_expirada", mensaje: "Rappi cerró la sesión: corre rappi:login --exportar en la PC y sube el archivo al servidor." };

    // Si la sesión venció (o no hay), se vuelve a entrar con el login automático antes de darla por perdida.
    const historial = `${PORTAL}/orders/history?storeIds=${tienda}&tab=orders`;
    let relogin = false;
    if (!(await abrir(historial, /Mostrando/))) {
      const l = await iniciarSesion(pagina, { portal: PORTAL, datos: DATOS, usuario: RAPPI_USUARIO, password: RAPPI_PASSWORD, pais: RAPPI_PAIS });
      if (!l.ok || !(await abrir(historial, /Mostrando/))) {
        vencida = { ...vencida, mensaje: `Rappi cerró la sesión y el login automático no entró (${l.ok ? "el historial no cargó después del login" : l.motivo}). Si sigue, corre rappi:login --exportar en la PC y sube el archivo al servidor.` };
        return vencida;
      }
      relogin = true;
    }
    // Avanza páginas del historial (más reciente primero) hasta pasar la fecha más antigua a revisar.
    const diasRepaso = Array.from({ length: repasar }, (_, i) => restarDias(fecha, i + 1));
    const masAntigua = diasRepaso.at(-1) ?? fecha;
    // Tras cada clic se espera a que el listado crezca y no quede JSON por leer (antes una espera fija de 500 ms cortaba
    // la paginación si el portal tardaba y se perdían órdenes en silencio). No se repite el clic: podría saltar una página.
    await esperarHasta(() => listado.size > 0 && leyendo === 0, 15_000);
    let alcanzada = false, finHistorial = false;
    for (let hoja = 1; hoja <= 80; hoja++) {
      const fechas = [...listado.values()].map(fechaListado);
      if (fechas.some((f) => f < masAntigua)) { alcanzada = true; break; }
      const siguiente = pagina.locator(":has(> :text('Mostrando'))").first().locator("button").last();
      if (!(await siguiente.count()) || await siguiente.isDisabled()) { finHistorial = true; break; }
      const antes = listado.size;
      const cargo = await avanzarConReintentos({
        siguiente: () => siguiente.click(),
        reintentar: async () => {
          const boton = pagina.getByRole("button", { name: "Reintentar" }).first();
          await boton.waitFor({ timeout: 5_000 }).catch(() => {});
          if (!(await boton.count())) return false;
          await boton.click();
          return true;
        },
        cargo: () => listado.size > antes && leyendo === 0,
        fallos: () => fallosHistorial,
      });
      if (!cargo) break;
    }
    // Si no llegó a una fecha anterior a la pedida ni al final del historial, la lectura quedó incompleta.
    const cortado = !alcanzada && !finHistorial;
    const items = [...listado.values()];
    const ordenes = [], productos = [], omitidas = [], cambios = [];
    // Abre el detalle de una orden, la agrega al envío, anota si cambió de estado y actualiza la caché del día.
    const abrirOrden = async (id, dia, cache) => {
      try {
        // Se arma antes de navegar para no perder la respuesta; si abrir() falla o devuelve false, nadie la espera.
        const json = sinRechazoSuelto(pagina.waitForResponse((r) => r.url().includes(`/orders/partner/status/v2/store/${NUM}/orders/${id}`) && r.ok(), { timeout: 60_000 }).then((r) => r.json()));
        if (!(await abrir(`${PORTAL}/orders/history/${NUM}/${id}?storeIds=${tienda}`, "Total sugerido a facturar"))) {
          // En /login la sesión venció y se corta la corrida; si solo tardó el detalle, se omite esa orden y se sigue.
          if (enLogin()) return false;
          throw Error(`Orden ${id}: el detalle no cargó en 90 s.`);
        }
        const r = ordenDesdeApi(await json, tienda);
        if (!r) return true; // sigue en curso
        if (r.orden.fecha !== dia) throw Error(`Orden ${id}: es del ${r.orden.fecha}.`);
        const previo = cache[id]?.orden?.estado;
        if (previo && previo !== r.orden.estado) cambios.push({ rappi_id: id, fecha: dia, de: previo, a: r.orden.estado });
        ordenes.push(r.orden); productos.push(...r.productos);
        cache[id] = r;
      } catch (e) { omitidas.push(String(e?.message ?? e).slice(0, 200)); }
      return true;
    };

    // Día principal. En curso: se saltan. Terminadas en caché (vueltas en vivo): se reutilizan. El resto se abre.
    // Sin caché (cierre) se abre todo, pero la caché se lee igual para detectar cambios de estado.
    const cache = leerCache(tienda, fecha);
    const plan = planearVuelta(items, fecha, usarCache ? cache : {});
    for (const r of plan.reusar) { ordenes.push(r.orden); productos.push(...r.productos); }
    for (const id of plan.abrir) if (!(await abrirOrden(id, fecha, cache))) return vencida;

    // Repaso de días anteriores: solo órdenes cuyo estado cambió.
    const caches = new Map([[fecha, cache]]);
    for (const dia of diasRepaso) {
      const c = leerCache(tienda, dia); caches.set(dia, c);
      const p = planearRepaso(items, dia, c);
      Object.assign(c, p.base);
      for (const id of p.abrir) if (!(await abrirOrden(id, dia, c))) return vencida;
    }

    // Guarda la sesión renovada (escritura atómica para no dejar un archivo a medias) y las cachés.
    writeFileSync(`${ESTADO}.tmp`, JSON.stringify(await contexto.storageState())); renameSync(`${ESTADO}.tmp`, ESTADO);
    if (!revisar) for (const [dia, c] of caches) guardarCache(tienda, dia, c);
    const estado = omitidas.length || cortado ? "error" : ordenes.length ? "ok" : "sin_ordenes";
    const textoCambios = cambios.length ? ` Cambios de estado: ${cambios.map((c) => `#${c.rappi_id} (${c.fecha}) ${c.de} → ${c.a}`).join(", ")}.` : "";
    return { ...base, estado, enCurso: plan.enCurso, cambios, relogin, cortado, mensaje: `${relogin ? "Sesión renovada con login automático. " : ""}${cortado ? `El historial se cortó antes de llegar a ${masAntigua}: pueden faltar órdenes; la siguiente vuelta lo reintenta. ` : ""}Leídas ${ordenes.length} órdenes (${plan.abrir.length} abiertas, ${plan.reusar.length} de caché), ${productos.length} renglones; en curso ${plan.enCurso}; omitidas ${omitidas.length}.${diasRepaso.length ? ` Repaso de ${diasRepaso.length} días.` : ""}${textoCambios}`, ordenes: ordenes.length, renglones: productos.length, omitidas, cuerpo: ordenes.length ? { ordenes, productos } : null };
  } finally {
    await navegador.close();
  }
}

// Red de seguridad: un rechazo que nadie atrapó se registra, pero no tumba el servicio (la corrida en curso responde por
// su propio try/catch; lo demás era una espera suelta).
process.on("unhandledRejection", (e) => console.error("Rechazo sin atrapar (el servicio sigue):", String(e?.message ?? e).slice(0, 300)));

const responder = (res, status, cuerpo) => { res.writeHead(status, { "content-type": "application/json; charset=utf-8" }); res.end(JSON.stringify(cuerpo)); };
createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/salud") return responder(res, 200, { ok: true, sesion: existsSync(ESTADO) });
  if (req.method !== "POST" || req.url !== "/sincronizar") return responder(res, 404, { error: "No encontrado" });
  if ((req.headers["x-api-key"] ?? "").trim() !== EXTRACTOR_KEY.trim()) return responder(res, 401, { error: "No autorizado" });
  let texto = ""; for await (const c of req) { texto += c; if (texto.length > 10_000) return responder(res, 413, { error: "Cuerpo muy grande" }); }
  let datos = {}; try { datos = texto ? JSON.parse(texto) : {}; } catch { return responder(res, 400, { error: "JSON inválido" }); }
  const fecha = datos.fecha === "hoy" ? hoyMX() : /^\d{4}-\d{2}-\d{2}$/.test(String(datos.fecha ?? "")) ? datos.fecha : ayerMX();
  let tienda;
  try { tienda = elegirTienda(datos.tienda, TIENDAS); } catch (e) { return responder(res, 400, { error: e.message }); }
  const repasar = Number.isInteger(datos.repasar) ? Math.min(Math.max(datos.repasar, 0), 7) : 0;
  try {
    const r = await turno(tienda, () => sincronizar({ tienda, fecha, revisar: datos.revisar === true, usarCache: datos.cache === true, repasar }));
    // La misma tienda ya estaba corriendo o en espera: esta vuelta se salta sin error y la siguiente la cubre.
    if (r.ocupado) return responder(res, 200, { fecha, tienda, estado: "ocupado", mensaje: "Ya había una corrida de esta tienda en curso; esta vuelta se saltó.", ordenes: 0, renglones: 0, omitidas: [], cuerpo: null });
    responder(res, 200, r.resultado);
  } catch (e) { responder(res, 200, { fecha, tienda, estado: "error", mensaje: `Falla del extractor: ${String(e?.message ?? e).slice(0, 300)}`, ordenes: 0, renglones: 0, omitidas: [], cuerpo: null }); }
}).listen(Number(PUERTO), () => console.log(`Extractor Rappi escuchando en :${PUERTO}`));
