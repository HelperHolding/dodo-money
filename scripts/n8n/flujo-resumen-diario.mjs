// Genera el flujo "Resumen diario dodo-money" de n8n (HD-26) y lo sube (crea inactivo o actualiza).
//   node scripts/n8n/flujo-resumen-diario.mjs --archivo docs/n8n/resumen-diario-dodo-money.json   # solo escribe el JSON
//   node --env-file=scripts/n8n/.env scripts/n8n/flujo-resumen-diario.mjs                         # además lo sube a N8N_URL
// A las 7:30 (México) pide a la app los resúmenes ya armados, los manda por SMTP (hola@dodopizza.mx) y reporta.
// Repite a las 7:40 y 7:50 solo para lo que el servidor de correo rechazó: la app no entrega dos veces el mismo.
// En n8n hay que elegir la credencial Header Auth del Help Desk (x-api-key = SOPORTE_API_KEY) en "Pedir resúmenes" y "Reportar".
import { writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

const NOMBRE = "Resumen diario dodo-money";
const APP = "https://dodo-money-j31t.vercel.app";
const SMTP = { id: "PIYhrRSVazBc0OGo", name: "SMTP account" };
const http = (name, ruta, cuerpo, pos) => ({ id: randomUUID(), name, type: "n8n-nodes-base.httpRequest", typeVersion: 4.2, position: pos,
  parameters: { method: "POST", url: APP + ruta, authentication: "genericCredentialType", genericAuthType: "httpHeaderAuth",
    sendBody: true, specifyBody: "json", jsonBody: cuerpo, options: { timeout: 60000 } } });
const clasificar = `const src = $('Uno por uno').item;
if (!src?.json?.envio_id) throw new Error('Falta envio_id del lote');
const ok = !$json.error && Array.isArray($json.accepted) && $json.accepted.map(String).map(x=>x.toLowerCase()).includes(String(src.json.para).toLowerCase());
const error = ok ? null : String($json.error?.message ?? $json.error ?? $json.response ?? 'Resultado incierto').slice(0, 1500);
return { json: { envio_id: src.json.envio_id, ok, error } };`;
const flujo = {
  name: NOMBRE,
  nodes: [
    { id: randomUUID(), name: "7:30 am", type: "n8n-nodes-base.scheduleTrigger", typeVersion: 1.2, position: [0, 0], parameters: { rule: { interval: [{ field: "cronExpression", expression: "30,40,50 7 * * *" }] } } },
    http("Pedir resúmenes", "/api/resumen-diario", "={}", [220, 0]),
    { id: randomUUID(), name: "Uno por uno", type: "n8n-nodes-base.splitInBatches", typeVersion: 3, position: [440, 0], parameters: { batchSize: 1, options: {} } },
    { id: randomUUID(), name: "Enviar correo", type: "n8n-nodes-base.emailSend", typeVersion: 2.1, position: [660, 0], onError: "continueErrorOutput", credentials: { smtp: SMTP },
      parameters: { fromEmail: "Dodo MX <hola@dodopizza.mx>", toEmail: "={{ $json.para }}", subject: "={{ $json.asunto }}", emailFormat: "both", text: "={{ $json.texto }}", html: "={{ $json.html }}",
        options: { appendAttribution: false, replyTo: "hola@dodopizza.mx" } } },
    { id: randomUUID(), name: "Clasificar", type: "n8n-nodes-base.code", typeVersion: 2, position: [880, 0], parameters: { mode: "runOnceForEachItem", jsCode: clasificar } },
    { ...http("Reportar", "/api/resumen-diario/resultado", "={{ JSON.stringify($json) }}", [1100, 0]), retryOnFail: true, maxTries: 3, waitBetweenTries: 2000, onError: "continueRegularOutput" },
  ],
  connections: {
    "7:30 am": { main: [[{ node: "Pedir resúmenes", type: "main", index: 0 }]] },
    "Pedir resúmenes": { main: [[{ node: "Uno por uno", type: "main", index: 0 }]] },
    "Uno por uno": { main: [[], [{ node: "Enviar correo", type: "main", index: 0 }]] },
    "Enviar correo": { main: [[{ node: "Clasificar", type: "main", index: 0 }], [{ node: "Clasificar", type: "main", index: 0 }]] },
    "Clasificar": { main: [[{ node: "Reportar", type: "main", index: 0 }]] },
    "Reportar": { main: [[{ node: "Uno por uno", type: "main", index: 0 }]] },
  },
  settings: { executionOrder: "v1", timezone: "America/Mexico_City", saveDataSuccessExecution: "none", saveDataErrorExecution: "all" },
};

const i = process.argv.indexOf("--archivo");
if (i > 0) { writeFileSync(process.argv[i + 1], JSON.stringify(flujo, null, 2) + "\n"); console.log(`Escrito ${process.argv[i + 1]}`); process.exit(0); }
const url = (process.env.N8N_URL ?? "").replace(/\/+$/, ""), key = process.env.N8N_API_KEY;
if (!url || !key) { console.error("Configura N8N_URL y N8N_API_KEY en scripts/n8n/.env"); process.exit(1); }
const n8n = async (metodo, ruta, cuerpo) => {
  const r = await fetch(url + "/api/v1" + ruta, { method: metodo, headers: { "X-N8N-API-KEY": key, "content-type": "application/json" }, body: cuerpo && JSON.stringify(cuerpo) });
  const t = await r.text(); if (!r.ok) throw Error(`${metodo} ${ruta}: ${r.status} ${t.slice(0, 400)}`); return t ? JSON.parse(t) : null;
};
const existente = (await n8n("GET", "/workflows?limit=250")).data.find((w) => w.name === NOMBRE);
if (existente) {
  const actual = await n8n("GET", `/workflows/${existente.id}`);
  for (const n of flujo.nodes) { const previo = actual.nodes.find((x) => x.name === n.name && x.type === n.type); if (previo?.credentials) n.credentials = previo.credentials; }
  const header = actual.nodes.find((x) => x.name === "Pedir resúmenes")?.credentials;
  for (const n of flujo.nodes) if (n.type === "n8n-nodes-base.httpRequest" && !n.credentials && header) n.credentials = header;
  await n8n("PUT", `/workflows/${existente.id}`, flujo); console.log(`Actualizado ${NOMBRE} (${existente.id}).`);
} else { const w = await n8n("POST", "/workflows", flujo); console.log(`Creado ${NOMBRE} (${w.id}), inactivo.`); }
