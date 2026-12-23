// HD-26: flujo de n8n del resumen diario y las rutas que usa.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const leer=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const wf=JSON.parse(leer('docs/n8n/resumen-diario-dodo-money.json')),txt=JSON.stringify(wf),N=Object.fromEntries(wf.nodes.map(n=>[n.name,n]));
const conexion=(de,i)=>(wf.connections[de].main[i]||[]).map(c=>c.node);
test('n8n resumen diario: 7:30 hora de México, SMTP sin reintento propio y reporte con reintentos',()=>{
 assert.equal(wf.name,'Resumen diario dodo-money');assert.equal(wf.settings.timezone,'America/Mexico_City');
 assert.deepEqual(N['7:30 am'].parameters.rule.interval,[{field:'cronExpression',expression:'30,40,50 7 * * *'}]);
 assert.match(JSON.stringify(N['Pedir resúmenes'].parameters),/\/api\/resumen-diario"/);
 const s=N['Enviar correo'];assert.notEqual(s.retryOnFail,true);assert.equal(s.onError,'continueErrorOutput');assert.equal(s.parameters.toEmail,'={{ $json.para }}');
 assert.deepEqual(conexion('Enviar correo',0),['Clasificar']);assert.deepEqual(conexion('Enviar correo',1),['Clasificar']);
 assert.match(N.Reportar.parameters.url,/\/api\/resumen-diario\/resultado$/);assert.equal(N.Reportar.maxTries,3);assert.deepEqual(conexion('Reportar',0),['Uno por uno']);
 for(const [de,c] of Object.entries(wf.connections)){assert.ok(N[de],de);for(const g of c.main)for(const x of g)assert.ok(N[x.node],x.node);}
 assert.doesNotMatch(txt,/SOPORTE_API_KEY|headerParameters|soporte\/|"value"\s*:/i);
});
test('Clasificar: aceptado = enviado; rechazo o error = fallido con su motivo',()=>{
 const correr=json=>new Function('$','$json',N.Clasificar.parameters.jsCode)(()=>({item:{json:{envio_id:'e',para:'Ana@x.mx'}}}),json).json;
 assert.deepEqual(correr({accepted:['ana@x.mx']}),{envio_id:'e',ok:true,error:null});
 assert.deepEqual(correr({error:{message:'550 no'}}),{envio_id:'e',ok:false,error:'550 no'});assert.equal(correr({accepted:[]}).ok,false);
});
test('rutas: piden la llave y apartan los correos hasta tenerlos armados; la vista previa es solo de admin',()=>{
 const r=leer('app/api/resumen-diario/route.ts');
 for(const f of [r,leer('app/api/resumen-diario/resultado/route.ts')])assert.match(f,/if \(!llaveValida\(req\.headers\.get\("x-api-key"\), process\.env\.SOPORTE_API_KEY\)\)/);
 assert.ok(r.indexOf('armarResumenDiario(datos')<r.indexOf('rpc("resumen_diario_tomar"'));
 const v=leer('app/tareas/resumen/vista/page.tsx');assert.ok(v.indexOf('perfil.rol !== "admin"')<v.indexOf('crearClienteAdmin().rpc'));
});
