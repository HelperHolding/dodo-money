// Servicio del extractor Uber Eats para el servidor de n8n (contenedor Docker «uber-extractor», misma red que n8n).
// n8n lo llama con POST /sincronizar {fecha?, revisar?, cache?, repasar?} y recibe
// {fecha, tienda, estado, mensaje, ordenes, renglones, omitidas, avisos, cambios, cuerpo}; el envío a la app
// (/api/uber/importar) lo hace n8n con `cuerpo`.
//
// Lee solo lo que la propia página de Uber Eats Manager pide: el historial (getHistoricOrders) y el detalle de cada
// pedido (graphql OrderDetails). No llama APIs por su cuenta ni guarda datos de clientes o repartidores.
//
// Sesión: Uber entra con un código por SMS/WhatsApp, así que no hay login automático. La sesión (storageState de
// Playwright) se exporta desde una PC con `node scripts/uber/login.mjs --exportar uber-sesion.json`, se copia al volumen
// (/datos/sesion.json) y el servicio la reescribe tras cada corrida, como un navegador. Cuando vence, responde
// estado "sesion_expirada" y n8n avisa por correo.
//
// fecha: AAAA-MM-DD, "hoy" o vacío (= ayer, hora de México). cache: true (vueltas en vivo) reutiliza los pedidos ya
// terminados en una vuelta anterior del mismo día. repasar: N (cierre) revisa además los N días anteriores y reenvía solo
// los pedidos que cambiaron de estado.
//
// Variables: EXTRACTOR_KEY (header x-api-key), UBER_TIENDA (restaurantUUID), UBER_TIENDA_NOMBRE (opcional),
// ESTADO (default /datos/sesion.json), PUERTO (3101), CHROMIUM (ruta del navegador, opcional).
import { createServer } from "node:http";
import { existsSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { chromium } from "playwright-core";
import { UUID, pedidoDesdeDetalle, fechaListado, planearVuelta, planearRepaso, rangoHistorial, nombreCache, fechaDeCache, crearTurno, esperarHasta, esLogin } from "./api.mjs";

const PORTAL = "https://merchants.ubereats.com";
const { EXTRACTOR_KEY, UBER_TIENDA = "ce69fca5-d59f-5b87-a1f1-6cede19be2e3", UBER_TIENDA_NOMBRE, ESTADO = "/datos/sesion.json", PUERTO = "3101", CHROMIUM } = process.env;
if (!EXTRACTOR_KEY) { console.error("Falta EXTRACTOR_KEY"); process.exit(1); }
if (!UUID.test(UBER_TIENDA)) { console.error("UBER_TIENDA debe ser el restaurantUUID de Uber Eats Manager"); process.exit(1); }

const hoyMX = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
const restarDias = (fecha, n) => { const d = new Date(`${fecha}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const DIAS_CACHE = 10;

// Caché por día de pedidos terminados (es el mismo cuerpo que se manda a la app, sin datos personales).
const DATOS = dirname(ESTADO);
const archivoCache = (fecha) => join(DATOS, nombreCache(fecha));
const leerCache = (fecha) => { try { return JSON.parse(readFileSync(archivoCache(fecha), "utf8")); } catch { return {}; } };
function guardarCache(fecha, cache) {
  const tmp = archivoCache(fecha) + ".tmp";
  writeFileSync(tmp, JSON.stringify(cache)); renameSync(tmp, archivoCache(fecha));
  for (const f of readdirSync(DATOS)) { const dia = fechaDeCache(f); if (dia && dia < restarDias(hoyMX(), DIAS_CACHE)) unlinkSync(join(DATOS, f)); }
}

const turno = crearTurno();
const vencida = (base) => ({ ...base, estado: "sesion_expirada", mensaje: "Uber Eats cerró la sesión: corre `node scripts/uber/login.mjs --exportar uber-sesion.json` en la PC, inicia sesión y copia el archivo al volumen del extractor." });

async function sincronizar({ fecha, revisar, usarCache, repasar = 0 }) {
  const base = { fecha, tienda: UBER_TIENDA, revisar, ordenes: 0, renglones: 0, omitidas: [], avisos: [], cambios: [], cuerpo: null };
  const hoy = hoyMX();
  const diasRepaso = Array.from({ length: repasar }, (_, i) => restarDias(fecha, i + 1));
  const masAntigua = diasRepaso.at(-1) ?? fecha;
  const rango = rangoHistorial(masAntigua, fecha, hoy);
  if (!rango) return { ...base, estado: "error", mensaje: `El historial de Uber Eats no tiene un filtro que cubra de ${masAntigua} a ${fecha} (hoy va solo; los días pasados, hasta 12 semanas).` };
  if (!existsSync(ESTADO)) return { ...vencida(base), mensaje: "No hay sesión de Uber Eats en el servidor: exporta una desde la PC (scripts/uber/login.mjs --exportar) y cópiala al volumen." };

  const navegador = await chromium.launch({ headless: true, ...(CHROMIUM ? { executablePath: CHROMIUM } : {}) });
  try {
    const contexto = await navegador.newContext({ storageState: ESTADO, viewport: { width: 1366, height: 900 }, locale: "es-MX", timezoneId: "America/Mexico_City" });
    const pagina = await contexto.newPage();
    // Respuestas que la propia página pide.
    const listado = new Map(), detalles = new Map();
    let leyendo = 0, respuestas = 0, ultimoCursor = null, fallos = 0, tiendaNombre = UBER_TIENDA_NOMBRE ?? "";
    pagina.on("response", async (r) => {
      const url = r.url();
      const esHistorial = url.includes("/manager/api/getHistoricOrders"), esDetalle = url.includes("/manager/graphql") && url.includes("op=OrderDetails");
      if (!esHistorial && !esDetalle) return;
      if (!r.ok()) { if (esHistorial) fallos++; return; }
      leyendo++;
      try {
        const j = await r.json();
        if (esHistorial) {
          respuestas++;
          for (const it of j?.data?.orders ?? []) {
            if (it?.restaurant?.uuid && it.restaurant.uuid !== UBER_TIENDA) continue;
            if (!tiendaNombre && it?.restaurant?.name) tiendaNombre = String(it.restaurant.name);
            listado.set(String(it.workflowUuid).toLowerCase(), it);
          }
          ultimoCursor = j?.data?.paginationResult?.nextCursor || null;
        } else {
          const d = j?.data?.orderDetails;
          if (d?.orderId) detalles.set(String(d.orderId), d);
        }
      } catch { if (esHistorial) fallos++; } finally { leyendo--; }
    });

    await pagina.goto(`${PORTAL}/manager/orders?restaurantUUID=${UBER_TIENDA}&dateRange=${rango}`, { waitUntil: "domcontentloaded" });
    const cargo = await esperarHasta(() => esLogin(pagina.url()) || (respuestas > 0 && leyendo === 0), 90_000);
    if (esLogin(pagina.url())) return vencida(base);
    if (!cargo) return { ...base, estado: "error", mensaje: `El historial de Uber Eats no cargó en 90 s${fallos ? ` (${fallos} respuestas con error)` : ""}.` };

    // El portal pide las páginas del historial por su cuenta (de 4 en 4) y al bajar en la lista. Se espera a que se
    // calme; si todavía hay cursor y no se llegó a la fecha más antigua, se baja hasta el final para pedir más.
    const calma = async () => { let previas = -1; while (previas !== respuestas) { previas = respuestas; await esperarHasta(() => respuestas > previas, 4_000); await esperarHasta(() => leyendo === 0, 10_000); } };
    await calma();
    let cortado = false;
    for (let vuelta = 0; vuelta < 200; vuelta++) {
      const fechas = [...listado.values()].map(fechaListado).filter(Boolean);
      if (!ultimoCursor || fechas.some((f) => f < masAntigua)) break;
      const antes = respuestas;
      await pagina.evaluate(() => {
        window.scrollTo(0, document.body.scrollHeight);
        for (const el of document.querySelectorAll("*")) if (el.scrollHeight > el.clientHeight + 20 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) el.scrollTop = el.scrollHeight;
      });
      const mas = pagina.getByRole("button", { name: /cargar más|mostrar más|ver más|load more|siguiente|next/i }).last();
      if (await mas.isVisible().catch(() => false)) await mas.click({ timeout: 5_000 }).catch(() => {});
      if (!(await esperarHasta(() => respuestas > antes, 20_000))) { cortado = true; break; }
      await calma();
    }
    if (fallos && !cortado && ultimoCursor && ![...listado.values()].some((it) => fechaListado(it) < masAntigua)) cortado = true;

    const items = [...listado.values()];
    const ordenes = [], productos = [], omitidas = [], avisos = [], cambios = [];
    const abrirPedido = async (it, dia, cache) => {
      const id = String(it.workflowUuid).toLowerCase(), folio = String(it.orderId);
      try {
        detalles.delete(folio);
        await pagina.goto(`${PORTAL}/manager/orders/${id}?restaurantUUID=${UBER_TIENDA}`, { waitUntil: "domcontentloaded" });
        if (!(await esperarHasta(() => detalles.has(folio) || esLogin(pagina.url()), 60_000))) throw Error(`Pedido ${folio}: el detalle no cargó en 60 s.`);
        if (esLogin(pagina.url())) return false;
        const r = pedidoDesdeDetalle(it, detalles.get(folio));
        if (!r) return true; // sigue en curso
        if (r.orden.fecha !== dia) throw Error(`Pedido ${folio}: es del ${r.orden.fecha}.`);
        const previo = cache[id]?.orden?.estado;
        if (previo && previo !== r.orden.estado) cambios.push({ uber_id: id, pedido: folio, fecha: dia, de: previo, a: r.orden.estado });
        ordenes.push(r.orden); productos.push(...r.productos); avisos.push(...r.avisos);
        cache[id] = { orden: r.orden, productos: r.productos };
      } catch (e) { omitidas.push(String(e?.message ?? e).slice(0, 200)); }
      return true;
    };

    const cache = leerCache(fecha);
    const plan = planearVuelta(items, fecha, usarCache ? cache : {});
    for (const r of plan.reusar) { ordenes.push(r.orden); productos.push(...r.productos); }
    for (const it of plan.abrir) if (!(await abrirPedido(it, fecha, cache))) return vencida(base);

    const caches = new Map([[fecha, cache]]);
    for (const dia of diasRepaso) {
      const c = leerCache(dia); caches.set(dia, c);
      const p = planearRepaso(items, dia, c);
      Object.assign(c, p.base);
      for (const it of p.abrir) if (!(await abrirPedido(it, dia, c))) return vencida(base);
    }

    // Sesión renovada (escritura atómica) y cachés.
    writeFileSync(`${ESTADO}.tmp`, JSON.stringify(await contexto.storageState())); renameSync(`${ESTADO}.tmp`, ESTADO);
    if (!revisar) for (const [dia, c] of caches) guardarCache(dia, c);
    const estado = omitidas.length || cortado ? "error" : ordenes.length ? "ok" : "sin_ordenes";
    const textoCambios = cambios.length ? ` Cambios de estado: ${cambios.map((c) => `${c.pedido} (${c.fecha}) ${c.de} → ${c.a}`).join(", ")}.` : "";
    return {
      ...base, estado, cortado, enCurso: plan.enCurso, avisos, cambios, omitidas, ordenes: ordenes.length, renglones: productos.length,
      mensaje: `${cortado ? `El historial se cortó antes de llegar a ${masAntigua}: pueden faltar pedidos; la siguiente vuelta lo reintenta. ` : ""}Leídos ${ordenes.length} pedidos (${plan.abrir.length} abiertos, ${plan.reusar.length} de caché), ${productos.length} renglones; en curso ${plan.enCurso}; omitidos ${omitidas.length}.${diasRepaso.length ? ` Repaso de ${diasRepaso.length} días.` : ""}${textoCambios}${avisos.length ? ` Avisos: ${avisos.join(" ")}` : ""}`,
      cuerpo: ordenes.length ? { tienda: { id: UBER_TIENDA, nombre: tiendaNombre || "Uber Eats" }, ordenes, productos } : null,
    };
  } finally {
    await navegador.close();
  }
}

process.on("unhandledRejection", (e) => console.error("Rechazo sin atrapar (el servicio sigue):", String(e?.message ?? e).slice(0, 300)));

const responder = (res, status, cuerpo) => { res.writeHead(status, { "content-type": "application/json; charset=utf-8" }); res.end(JSON.stringify(cuerpo)); };
createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/salud") return responder(res, 200, { ok: true, sesion: existsSync(ESTADO) });
  if (req.method !== "POST" || req.url !== "/sincronizar") return responder(res, 404, { error: "No encontrado" });
  if ((req.headers["x-api-key"] ?? "").trim() !== EXTRACTOR_KEY.trim()) return responder(res, 401, { error: "No autorizado" });
  let texto = ""; for await (const c of req) { texto += c; if (texto.length > 10_000) return responder(res, 413, { error: "Cuerpo muy grande" }); }
  let datos = {}; try { datos = texto ? JSON.parse(texto) : {}; } catch { return responder(res, 400, { error: "JSON inválido" }); }
  const fecha = datos.fecha === "hoy" ? hoyMX() : /^\d{4}-\d{2}-\d{2}$/.test(String(datos.fecha ?? "")) ? datos.fecha : restarDias(hoyMX(), 1);
  const repasar = Number.isInteger(datos.repasar) ? Math.min(Math.max(datos.repasar, 0), 7) : 0;
  const vacio = { fecha, tienda: UBER_TIENDA, ordenes: 0, renglones: 0, omitidas: [], avisos: [], cambios: [], cuerpo: null };
  try {
    const r = await turno(() => sincronizar({ fecha, revisar: datos.revisar === true, usarCache: datos.cache === true, repasar }));
    if (r.ocupado) return responder(res, 200, { ...vacio, estado: "ocupado", mensaje: "Ya había una corrida en curso; esta vuelta se saltó." });
    responder(res, 200, r.resultado);
  } catch (e) { responder(res, 200, { ...vacio, estado: "error", mensaje: `Falla del extractor: ${String(e?.message ?? e).slice(0, 300)}` }); }
}).listen(Number(PUERTO), () => console.log(`Extractor Uber Eats escuchando en :${PUERTO}`));
