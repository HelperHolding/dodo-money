// Genera el flujo "Uber_Ventas_Diarias" de n8n y lo sube (crea o actualiza).
//   node --env-file=scripts/n8n/.env scripts/n8n/flujo-uber.mjs            # sube a N8N_URL
//   node scripts/n8n/flujo-uber.mjs --archivo flujo.json                   # solo escribe el JSON
// Como Rappi_Ventas_Diarias: en vivo cada 15 min de 10:07 a 23:52 importa los pedidos de hoy (con caché en el
// extractor) y el cierre de las 6:45 relee todo ayer sin caché y repasa los 7 días anteriores (cancelaciones tardías).
// Pide los pedidos al contenedor uber-extractor (scripts/uber/servidor.mjs) y los manda a /api/uber/importar.
// Se crea inactivo: en n8n hay que elegir las credenciales Header Auth (x-api-key) de "Leer Uber" (UBER_EXTRACTOR_KEY),
// "Enviar a Dodo" (UBER_API_KEY de Vercel) y "Probar", y activarlo.
// Avisos por correo: uno al aparecer un error o la sesión vencida y otro cada 6 h si sigue.
import { writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

const NOMBRE = "Uber_Ventas_Diarias";
const APP = "https://dodo-money-j31t.vercel.app";
const EXTRACTOR = "http://uber-extractor:3101/sincronizar";
const SMTP = { id: "77HAkO1eZAVBGkN4", name: "SMTP Notifications" }; // la misma de los reportes y de Rappi
const AVISAR_A = "cvalencia@mx.thecoffee.jp, scervera@mx.thecoffee.jp";

// Lo que se le pide al extractor: en vivo y cierre traen sus valores; el webhook manda {fecha?, revisar?, repasar?}.
export const pedido = `const e = $input.first().json, b = e.body ?? {};
return [{ json: { fecha: b.fecha ?? e.fecha ?? '', revisar: b.revisar === true, cache: e.cache === true, repasar: e.repasar ?? b.repasar ?? 0 } }];`;

// Si viene de "Enviar a Dodo" trae statusCode; si no hubo pedidos trae lo que leyó el extractor.
export const resumen = `const leido = $('Leer Uber').item.json;
const envio = typeof $json.statusCode === 'number' ? $json : null;
let estado = leido.estado ?? 'error', mensaje = leido.mensaje ?? ('El extractor respondió: ' + JSON.stringify(leido).slice(0, 300));
if (envio) {
  const ok = envio.statusCode >= 200 && envio.statusCode < 300;
  if (!ok) { estado = 'error'; mensaje += ' La app respondió ' + envio.statusCode + ': ' + String(envio.body?.error ?? JSON.stringify(envio.body)).slice(0, 300); }
  else mensaje += leido.revisar ? ' Validados por la app sin guardar.' : ' Guardados en la app (' + (envio.body?.actualizadas ?? 0) + ' actualizados).';
}
const st = $getWorkflowStaticData('global');
st.omitidas = st.omitidas ?? 0;
let avisar = false;
// Un pedido omitido en una vuelta en vivo no va a la caché y la siguiente vuelta lo reintenta: una sola no avisa.
const vivo = $('Pedido').item.json.cache === true;
const soloOmitidas = estado === 'error' && leido.estado === 'error' && (leido.omitidas ?? []).length > 0 && !leido.cortado;
if (vivo && soloOmitidas) st.omitidas++;
else if (vivo) st.omitidas = 0;
const pendiente = vivo && soloOmitidas && st.omitidas < 2;
if (pendiente) mensaje += ' Se reintentan en la siguiente vuelta.';
if ((estado === 'error' || estado === 'sesion_expirada') && !pendiente) {
  const previo = st.aviso;
  if (!previo || previo.estado !== estado || Date.now() - previo.t > 6 * 3600 * 1000) { avisar = true; st.aviso = { estado, t: Date.now() }; }
} else if (estado === 'ok' || estado === 'sin_ordenes') delete st.aviso;
return { json: { avisar, pendiente, fecha: leido.fecha, estado, mensaje, cambios: leido.cambios ?? [], avisos: leido.avisos ?? [], ordenes: leido.ordenes ?? 0, renglones: leido.renglones ?? 0, omitidas: leido.omitidas ?? [], app: envio ? { status: envio.statusCode, ...envio.body } : null } };`;

const id = () => randomUUID();
const nodo = (name, type, typeVersion, position, parameters, extra = {}) => ({ id: id(), name, type, typeVersion, position, parameters, ...extra });
const headerAuth = { authentication: "genericCredentialType", genericAuthType: "httpHeaderAuth" };
const nodes = [
  // Minutos 7, 22, 37 y 52: los dos lectores de Rappi corren en 0, 15, 30 y 45 y el servidor (2 GB) no aguanta tres Chromium a la vez.
  nodo("Cada 15 min (hoy)", "n8n-nodes-base.scheduleTrigger", 1.2, [0, -100], { rule: { interval: [{ field: "cronExpression", expression: "7-59/15 10-23 * * *" }] } }),
  nodo("Hoy en vivo", "n8n-nodes-base.set", 3.4, [200, -100], { assignments: { assignments: [
    { id: id(), name: "fecha", value: "hoy", type: "string" }, { id: id(), name: "cache", value: true, type: "boolean" },
  ] }, options: {} }),
  // 6:45: el cierre de Rappi (6:30) repasa 7 días y tarda varios minutos; antes del Reporte_Diario de las 7:00.
  nodo("Cierre 6:45am (ayer)", "n8n-nodes-base.scheduleTrigger", 1.2, [0, 50], { rule: { interval: [{ field: "cronExpression", expression: "45 6 * * *" }] } }),
  nodo("Ayer completo", "n8n-nodes-base.set", 3.4, [200, 50], { assignments: { assignments: [
    { id: id(), name: "fecha", value: "", type: "string" }, { id: id(), name: "cache", value: false, type: "boolean" },
    { id: id(), name: "repasar", value: 7, type: "number" },
  ] }, options: {} }),
  nodo("Probar (webhook)", "n8n-nodes-base.webhook", 2, [0, 200], { httpMethod: "POST", path: "uber-ventas", authentication: "headerAuth", responseMode: "lastNode", options: {} }, { webhookId: id() }),
  nodo("Pedido", "n8n-nodes-base.code", 2, [200, 200], { jsCode: pedido }),
  nodo("Leer Uber", "n8n-nodes-base.httpRequest", 4.2, [420, 100], {
    method: "POST", url: EXTRACTOR, ...headerAuth,
    sendBody: true, specifyBody: "json", jsonBody: "={{ JSON.stringify({ fecha: $json.fecha, revisar: $json.revisar === true, cache: $json.cache === true, repasar: $json.repasar ?? 0 }) }}",
    options: { timeout: 600000 },
  }, { notes: "Credencial: Header Auth x-api-key = UBER_EXTRACTOR_KEY del servidor." }),
  nodo("¿Hay pedidos?", "n8n-nodes-base.if", 2.2, [640, 100], {
    conditions: { options: { caseSensitive: true, leftValue: "", typeValidation: "loose", version: 2 }, combinator: "and",
      conditions: [{ id: id(), leftValue: "={{ $json.ordenes }}", rightValue: 0, operator: { type: "number", operation: "gt" } }] },
    looseTypeValidation: true, options: {},
  }),
  nodo("Enviar a Dodo", "n8n-nodes-base.httpRequest", 4.2, [860, 0], {
    method: "POST", url: `=${APP}/api/uber/importar{{ $json.revisar ? '?revisar=1' : '' }}`, ...headerAuth,
    sendBody: true, specifyBody: "json", jsonBody: "={{ JSON.stringify($json.cuerpo) }}",
    options: { response: { response: { fullResponse: true, neverError: true } }, timeout: 60000 },
  }, { notes: "Credencial: Header Auth x-api-key = UBER_API_KEY de Vercel." }),
  nodo("Resumen", "n8n-nodes-base.code", 2, [1080, 100], { mode: "runOnceForEachItem", jsCode: resumen }),
  nodo("¿Avisar?", "n8n-nodes-base.if", 2.2, [1300, 100], {
    conditions: { options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 }, combinator: "and",
      conditions: [{ id: id(), leftValue: "={{ $json.avisar }}", rightValue: "", operator: { type: "boolean", operation: "true", singleValue: true } }] },
    options: {},
  }),
  nodo("Avisar por correo", "n8n-nodes-base.emailSend", 2.1, [1520, 0], {
    fromEmail: "Dodo MX <scervera@dodopizz.mx>", toEmail: AVISAR_A,
    subject: "=Uber Eats {{ $json.fecha }}: {{ $json.estado === 'sesion_expirada' ? 'renovar sesión' : 'revisar importación' }}",
    emailFormat: "text",
    text: "={{ $json.mensaje }}\n\nOmitidos: {{ ($json.omitidas || []).join('\\n') || 'ninguno' }}\n\nSi la sesión expiró: node scripts/uber/login.mjs --exportar uber-sesion.json en la PC y copiarla al volumen del extractor (docs/importar-uber.md).\nPara reponer el día: POST al webhook \"Probar\" con {\"fecha\":\"{{ $json.fecha }}\"}.",
    options: {},
  }, { credentials: { smtp: SMTP } }),
  nodo("Listo", "n8n-nodes-base.noOp", 1, [1520, 200], {}),
];
const conecta = (de, ...a) => ({ [de]: { main: a.map((rama) => (Array.isArray(rama) ? rama : [rama]).map((node) => ({ node, type: "main", index: 0 }))) } });
const connections = {
  ...conecta("Cada 15 min (hoy)", "Hoy en vivo"),
  ...conecta("Hoy en vivo", "Pedido"),
  ...conecta("Cierre 6:45am (ayer)", "Ayer completo"),
  ...conecta("Ayer completo", "Pedido"),
  ...conecta("Probar (webhook)", "Pedido"),
  ...conecta("Pedido", "Leer Uber"),
  ...conecta("Leer Uber", "¿Hay pedidos?"),
  ...conecta("¿Hay pedidos?", "Enviar a Dodo", "Resumen"),
  ...conecta("Enviar a Dodo", "Resumen"),
  ...conecta("Resumen", "¿Avisar?"),
  ...conecta("¿Avisar?", "Avisar por correo", "Listo"),
};
export const flujo = { name: NOMBRE, nodes, connections, settings: { executionOrder: "v1", timezone: "America/Mexico_City" } };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await principal();

async function principal() {
  const archivo = process.argv.includes("--archivo") ? process.argv[process.argv.indexOf("--archivo") + 1] : null;
  if (archivo) { writeFileSync(archivo, JSON.stringify(flujo, null, 2)); console.log(`Escrito ${archivo}`); process.exit(0); }

  const url = (process.env.N8N_URL ?? "").replace(/\/+$/, ""), key = process.env.N8N_API_KEY;
  if (!url || !key) { console.error("Configura N8N_URL y N8N_API_KEY en scripts/n8n/.env"); process.exit(1); }
  const n8n = async (metodo, ruta, cuerpo) => {
    const r = await fetch(url + "/api/v1" + ruta, { method: metodo, headers: { "X-N8N-API-KEY": key, "content-type": "application/json" }, body: cuerpo && JSON.stringify(cuerpo) });
    const t = await r.text(); if (!r.ok) throw Error(`${metodo} ${ruta}: ${r.status} ${t.slice(0, 400)}`); return t ? JSON.parse(t) : null;
  };
  const existente = (await n8n("GET", "/workflows?limit=250")).data.find((w) => w.name === NOMBRE);
  if (existente) {
    const actual = await n8n("GET", `/workflows/${existente.id}`);
    for (const n of flujo.nodes) {
      const previo = actual.nodes.find((x) => x.name === n.name && x.type === n.type);
      if (previo?.credentials && !n.credentials) n.credentials = previo.credentials;
      if (previo?.webhookId) n.webhookId = previo.webhookId;
    }
    await n8n("PUT", `/workflows/${existente.id}`, flujo);
    console.log(`Actualizado ${NOMBRE} (${existente.id}).`);
  } else {
    const w = await n8n("POST", "/workflows", flujo);
    console.log(`Creado ${NOMBRE} (${w.id}), inactivo.`);
  }
}
