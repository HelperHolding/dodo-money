// Convierte lo que pide el propio portal Uber Eats Manager al formato de /api/uber/importar. Sin navegador: lo usa
// servidor.mjs y se prueba en api.test.mjs. No conserva nombres, teléfonos ni direcciones de clientes o repartidores.
//
// Historial: POST /manager/api/getHistoricOrders → data.orders[] {orderId "A61F4", workflowUuid, requestedAt
//   "12/17/2026, 9:33 PM" (hora de la tienda), orderStatus "ORDER_LIFECYCLE_STATUS_COMPLETED", …} y
//   data.paginationResult.nextCursor; el portal pide las páginas de 4 en 4.
// Detalle: abrir /manager/orders/{workflowUuid}?restaurantUUID=… dispara POST /manager/graphql?op=OrderDetails →
//   data.orderDetails {requestedAt (epoch s), items[], checkoutInfo[] {key, amount "149,00 MXN"}, netPayout, …}.

const centavos = (n) => Math.round(n * 100) / 100;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Importe de un texto del portal: "149,00 MXN", "-24,19 MXN", "1.234,50 MXN", "MX$149.00", "$1,234.50". La coma o el
 * punto que va seguido de exactamente dos dígitos al final es el decimal; el otro separador es de miles.
 */
export function importe(texto) {
  if (typeof texto === "number") return Number.isFinite(texto) ? centavos(texto) : null;
  const s = String(texto ?? "").replace(/[^\d,.-]/g, "");
  if (!/\d/.test(s)) return null;
  const negativo = s.includes("-"), limpio = s.replace(/-/g, "");
  const m = /^(.*?)[.,](\d{1,2})$/.exec(limpio);
  const entero = (m ? m[1] : limpio).replace(/[.,]/g, ""), dec = m ? m[2].padEnd(2, "0") : "00";
  if (!/^\d+$/.test(entero || "0")) return null;
  const n = Number(`${entero || "0"}.${dec}`);
  return centavos(negativo ? -n : n);
}

/** Estado de un renglón del historial: Finalizado, Cancelado, o null si sigue en curso (no se importa todavía). */
export function estadoListado(item) {
  const s = String(item?.orderStatus ?? "").toUpperCase();
  if (/COMPLETED/.test(s)) return "Finalizado";
  if (/CANCEL|MISSED|UNFULFILLED|FAILED|REJECT|EXPIRED/.test(s)) return "Cancelado";
  return null;
}

/** "12/17/2026, 9:33 PM" → {fecha: "2026-12-17", hora: "21:33"} (hora de la tienda), o null si no se entiende. */
export function fechaHoraListado(item) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})\s*([AP])\.?\s*M\.?/i.exec(String(item?.requestedAt ?? "").trim());
  if (!m) return null;
  let h = Number(m[4]) % 12; if (m[6].toUpperCase() === "P") h += 12;
  return { fecha: `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`, hora: `${String(h).padStart(2, "0")}:${m[5]}` };
}
export const fechaListado = (item) => fechaHoraListado(item)?.fecha ?? "";

/** Fecha y hora de México de un instante en segundos o milisegundos. */
export function fechaHoraMX(epoch) {
  const n = Number(epoch); if (!Number.isFinite(n) || n <= 0) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(n < 1e12 ? n * 1000 : n)).map((x) => [x.type, x.value]));
  return { fecha: `${p.year}-${p.month}-${p.day}`, hora: `${p.hour}:${p.minute}` };
}

/** Opciones de un renglón ("Tradicional Pepperoni 35 cm · 2x Dip de ajo"), en el orden del portal, con subopciones. */
export function opcionesDe(item) {
  const salida = [];
  const recorrer = (customizaciones) => {
    for (const c of customizaciones ?? []) for (const o of c?.options ?? []) {
      const nombre = String(o?.name ?? "").trim();
      if (nombre) salida.push(`${Number(o.quantity) > 1 ? `${o.quantity}x ` : ""}${nombre}`);
      recorrer(o?.customizations);
    }
  };
  recorrer(item?.customizations);
  return salida.join(" · ");
}

// Conceptos de checkoutInfo que tienen columna propia; lo demás va a «otros» con su signo.
const COSTOS = { MerchantFundedFoodPromos: "promo_restaurante", MarketplaceFee: "comision", OfferMarketingFee: "cargo_oferta", TaxWithheld: "retencion_iva", IncomeTaxWithheldForFoodSales: "retencion_isr" };

/**
 * Montos de un detalle. Uber reporta los cargos en negativo: se guardan en positivo. Un cargo que llega en positivo
 * (p. ej. una devolución) y los conceptos desconocidos van a «otros». Si la suma no da el neto, la diferencia también va a
 * «otros» y sale como aviso.
 */
export function montosDetalle(detalle) {
  const conceptos = {}, avisos = [];
  for (const c of detalle?.checkoutInfo ?? []) {
    const k = String(c?.key ?? "").trim(), v = importe(c?.amount);
    if (!k || v === null) continue;
    conceptos[k] = centavos((conceptos[k] ?? 0) + v);
  }
  const m = { subtotal: conceptos.Subtotal ?? null, promo_restaurante: 0, comision: 0, cargo_oferta: 0, ajuste_marketing: conceptos.MarketingServiceFeeAdjustment ?? 0, retencion_iva: 0, retencion_isr: 0, otros: 0 };
  for (const [k, v] of Object.entries(conceptos)) {
    if (k === "Subtotal" || k === "MarketingServiceFeeAdjustment") continue;
    if (COSTOS[k] && v <= 0) m[COSTOS[k]] = centavos(-v);
    else m.otros = centavos(m.otros + v);
  }
  const neto = importe(detalle?.netPayout);
  const calculado = m.subtotal === null ? null : centavos(m.subtotal - m.promo_restaurante - m.comision - m.cargo_oferta + m.ajuste_marketing - m.retencion_iva - m.retencion_isr + m.otros);
  if (neto !== null && calculado !== null && neto !== calculado) {
    avisos.push(`el neto del portal (${neto}) difiere de la suma de conceptos (${calculado}) por ${centavos(neto - calculado)}; la diferencia va a «otros».`);
    m.otros = centavos(m.otros + neto - calculado);
  }
  return { ...m, neto: neto ?? calculado, conceptos, avisos };
}

/**
 * Productos de un detalle. El precio del renglón ya incluye sus opciones; si todos los precios suman el subtotal se toman
 * como importe del renglón, y si no, se prueba precio × cantidad.
 */
export function productosDetalle(detalle, uberId, subtotal) {
  const items = (detalle?.items ?? []).map((it, i) => ({ uber_id: uberId, linea: i + 1, nombre: String(it?.name ?? "").trim(), opciones: opcionesDe(it), cantidad: Number(it?.quantity), precio: importe(it?.price) }));
  if (items.some((p) => !p.nombre || !Number.isInteger(p.cantidad) || p.cantidad < 1 || p.precio === null || p.precio < 0)) return null;
  const suma = (f) => centavos(items.reduce((s, p) => s + f(p), 0));
  const porRenglon = suma((p) => p.precio), porUnidad = suma((p) => p.precio * p.cantidad);
  const unitario = subtotal !== porRenglon && subtotal === porUnidad;
  return items.map(({ precio, ...p }) => ({ ...p, importe: centavos(unitario ? precio * p.cantidad : precio) }));
}

/**
 * Pedido listo para /api/uber/importar a partir del renglón del historial y su detalle, o null si sigue en curso.
 * @returns {{orden: object, productos: object[], avisos: string[]} | null}
 */
export function pedidoDesdeDetalle(item, detalle) {
  const uberId = String(item?.workflowUuid ?? "").toLowerCase(), pedido = String(detalle?.orderId ?? item?.orderId ?? "").trim();
  if (!UUID.test(uberId)) throw Error("Renglón del historial sin workflowUuid.");
  if (!/^[0-9A-Za-z]{3,20}$/.test(pedido)) throw Error(`Pedido ${uberId}: folio ilegible.`);
  const estado = estadoListado(item);
  if (!estado) return null;
  // El historial muestra la hora en que terminó el pedido (A61F4: creado 21:03, entregado 21:33). El día sale del
  // historial, para que coincida con el filtro de cada vuelta; la hora, de la creación cuando cae ese mismo día.
  const listado = fechaHoraListado(item), creado = fechaHoraMX(detalle?.requestedAt);
  if (!listado) throw Error(`Pedido ${pedido}: fecha ilegible.`);
  const cuando = creado?.fecha === listado.fecha ? creado : listado;
  const { conceptos, avisos, ...m } = montosDetalle(detalle);
  let productos = productosDetalle(detalle, uberId, m.subtotal);
  if (m.subtotal === null) {
    if (estado === "Finalizado") throw Error(`Pedido ${pedido}: el detalle no trae subtotal.`);
    m.subtotal = 0;
  }
  if (m.neto === null) m.neto = centavos(m.subtotal - m.promo_restaurante - m.comision - m.cargo_oferta + m.ajuste_marketing - m.retencion_iva - m.retencion_isr + m.otros);
  const sumaProductos = productos ? centavos(productos.reduce((s, p) => s + p.importe, 0)) : null;
  if (estado === "Finalizado" && (!productos?.length || sumaProductos !== m.subtotal)) throw Error(`Pedido ${pedido}: los productos suman ${sumaProductos ?? "?"} y el subtotal es ${m.subtotal}.`);
  // Un cancelado solo lleva productos si cuadran con su subtotal; si no, va sin productos.
  if (estado === "Cancelado" && (!productos?.length || sumaProductos !== m.subtotal)) productos = [];
  for (const k of ["promo_restaurante", "comision", "cargo_oferta", "retencion_iva", "retencion_isr"]) if (m[k] < 0) throw Error(`Pedido ${pedido}: ${k} negativo.`);
  return { orden: { uber_id: uberId, pedido, fecha: cuando.fecha, hora: cuando.hora, estado, ...m, conceptos }, productos, avisos: avisos.map((a) => `Pedido ${pedido}: ${a}`) };
}

/**
 * Qué abrir en una vuelta del día: los pedidos en curso se saltan, los terminados en caché con el mismo estado se
 * reutilizan y el resto se abre. Igual que el extractor de Rappi.
 */
export function planearVuelta(items, fecha, cache = {}) {
  const abrir = [], reusar = [], cambios = [];
  let enCurso = 0;
  for (const it of items) {
    if (fechaListado(it) !== fecha) continue;
    const estado = estadoListado(it), id = String(it.workflowUuid).toLowerCase(), previo = cache[id]?.orden?.estado;
    if (!estado) { enCurso++; continue; }
    if (previo === estado && !cache[id].base) reusar.push(cache[id]);
    else { abrir.push(it); if (previo && previo !== estado) cambios.push({ uber_id: id, pedido: it.orderId, fecha, de: previo, a: estado }); }
  }
  return { abrir, reusar, enCurso, cambios };
}

/** Repaso de un día cerrado: solo se abren pedidos cuyo estado cambió; los no registrados quedan como referencia (base). */
export function planearRepaso(items, fecha, cache = {}) {
  const abrir = [], cambios = [], base = {};
  for (const it of items) {
    if (fechaListado(it) !== fecha) continue;
    const estado = estadoListado(it), id = String(it.workflowUuid).toLowerCase(), previo = cache[id]?.orden?.estado;
    if (!estado) continue;
    if (!previo) base[id] = { base: true, orden: { estado } };
    else if (previo !== estado) { abrir.push(it); cambios.push({ uber_id: id, pedido: it.orderId, fecha, de: previo, a: estado }); }
  }
  return { abrir, cambios, base };
}

/**
 * Filtro de fechas del historial (parámetro dateRange de la página) que cubre de `desde` a `hasta`. «Hoy» es solo hoy; los
 * rangos de días pasados terminan ayer (el portal mostró «Últimos 7 días» = 11 al 17 de diciembre consultado el 18).
 * null si ninguno lo cubre.
 */
export function rangoHistorial(desde, hasta, hoy) {
  const dias = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
  if (desde === hoy && hasta === hoy) return "today";
  if (hasta >= hoy) return null;
  const atras = dias(desde, hoy);
  if (atras <= 7) return "last_7_days";
  if (atras <= 30) return "last_30_days";
  if (atras <= 84) return "last_12_weeks";
  return null;
}

/** Caché por día; nombre y fecha del archivo. */
export const nombreCache = (fecha) => `cache-${fecha}.json`;
export const fechaDeCache = (archivo) => /^cache-(\d{4}-\d{2}-\d{2})\.json$/.exec(archivo)?.[1] ?? null;

/** Una corrida a la vez; si llega otra mientras corre, se salta con ocupado (la siguiente vuelta la cubre). */
export function crearTurno() {
  let corriendo = false;
  return async (correr) => {
    if (corriendo) return { ocupado: true };
    corriendo = true;
    try { return { ocupado: false, resultado: await correr() }; }
    finally { corriendo = false; }
  };
}

/** La misma promesa, pero si nadie la espera su rechazo no tumba el proceso (esperas armadas antes de navegar). */
export const sinRechazoSuelto = (promesa) => { promesa.catch(() => {}); return promesa; };

/** Espera a que condicion() sea verdadera, revisando cada `paso` ms, hasta `ms`. Devuelve si se cumplió. */
export async function esperarHasta(condicion, ms, paso = 200) {
  const fin = Date.now() + ms;
  for (;;) {
    if (condicion()) return true;
    if (Date.now() >= fin) return false;
    await new Promise((r) => setTimeout(r, paso));
  }
}

/** ¿La URL es el inicio de sesión de Uber? (la sesión venció). */
export const esLogin = (url) => { try { const u = new URL(url); return u.hostname === "auth.uber.com" || u.pathname.startsWith("/login"); } catch { return false; } };
