import { test } from "node:test";
import assert from "node:assert/strict";
import { rutaSinSesion } from "./rutasPublicas.ts";

test("rutas sin sesión: login, invitación, reportes automáticos, la sincronización de Dodo IS y las tareas automáticas (cron con clave)", () => {
  for (const r of ["/login", "/login/olvide", "/auth/confirm", "/invitacion", "/api/reporte-diario", "/api/reporte-semanal", "/api/reporte-mensual", "/api/dodois/sincronizar", "/api/rappi/importar", "/api/uber/importar", "/api/cumplimiento/avisos", "/api/cumplimiento/avisos/entregados", "/api/tareas/generar", "/facturar", "/facturar/descargar"]) {
    assert.equal(rutaSinSesion(r), true, r);
  }
  for (const r of ["/", "/ventas", "/ventas/dodois", "/api/dodois/conectar", "/api/dodois/callback", "/api/dodois/sincronizar-otra", "/invitacion/x", "/api/asistente", "/api/rappi/importar/x", "/api/rappi", "/api/uber/importar/x", "/api/uber", "/api/cumplimiento", "/cumplimiento", "/api/tareas", "/api/tareas/generar/x", "/facturacion", "/api/soporte", "/api/soporte/avisos/x", "/api/soporte/resumen/x"]) {
    assert.equal(rutaSinSesion(r), false, r);
  }
});

test("correos: seguimiento, n8n y baja sin sesión; la sección no", () => {
  for (const r of ["/api/correos/siguiente", "/api/correos/resultado", "/api/correos/a/tok", "/api/correos/c/tok", "/baja/tok", "/api/soporte/avisos", "/api/soporte/avisos/resultado", "/api/soporte/resumen", "/api/resumen-diario", "/api/resumen-diario/resultado"]) assert.equal(rutaSinSesion(r), true, r);
  for (const r of ["/correos", "/correos/contactos", "/bajas", "/api/resumen-diario/x", "/tareas/resumen"]) assert.equal(rutaSinSesion(r), false, r);
});

test("el calendario .ics de aperturas pasa sin sesión (se autentica por token)", () => {
  assert.equal(rutaSinSesion("/api/aperturas/calendario/" + "a".repeat(64) + ".ics"), true);
  assert.equal(rutaSinSesion("/api/aperturas"), false);
});

test("conector de Grok: /api/mcp se autentica con su llave; subrutas no", () => {
  assert.equal(rutaSinSesion("/api/mcp"), true);
  for (const r of ["/api/mcp/x", "/api/mcpx", "/api"]) assert.equal(rutaSinSesion(r), false, r);
});
