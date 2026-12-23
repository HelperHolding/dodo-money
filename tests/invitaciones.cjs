const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
function cargar(archivo,mocks) {
 const js=ts.transpileModule(fs.readFileSync(archivo,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const mod={exports:{}};
 new Function('require','module','exports',js)(id=>id in mocks?mocks[id]:require(id),mod,mod.exports);
 return mod.exports;
}
const compartida=cargar('lib/invitaciones.ts',{});
function escenario({rol='admin',confirmado=false,existente=false,fallo=null,reservaError=null}={}) {
 const llamadas=[];
 const admin={auth:{admin:{getUserById:async()=>({data:{user:{email_confirmed_at:confirmado?'2026-10-13':null}}}),inviteUserByEmail:async(email,options)=>{llamadas.push(['invite',email,options]);return {error:fallo?{message:fallo}:null};}},resetPasswordForEmail:async(email,options)=>{llamadas.push(['recovery',email,options]);return {error:null};}},rpc:async(n,p)=>{llamadas.push([n,p]);return {error:null};}};
 const supabase={rpc:async(n,p)=>{llamadas.push([n,p]);return {data:{id:'invitacion',correo:'persona@example.invalid',usuario_id:existente?'usuario':null},error:reservaError?{message:reservaError}:null};}};
 const acciones=cargar('app/administracion/usuarios/invitaciones.ts',{
  'next/navigation':{redirect:url=>{throw {redirect:url};}},'next/cache':{revalidatePath:()=>{}},
  '@/lib/contexto':{obtenerPerfil:async()=>({supabase,perfil:{rol}})},
  '@/lib/invitaciones':compartida,
  '@/lib/supabase/admin':{crearClienteAdmin:()=>{llamadas.push(['admin']);return admin;},urlInvitacion:()=> 'https://dodo.invalid/invitacion'}
 });
 return {acciones,llamadas};
}
const destino=(tipo)=>e=>typeof e.redirect==='string'&&e.redirect.includes(`?${tipo}=`);
test('gerente no accede a cliente privilegiado ni envía correos',async()=>{
 const {acciones,llamadas}=escenario({rol:'gerente'});
 await assert.rejects(acciones.invitarUsuario(new FormData()),e=>e.redirect==='/');assert.equal(llamadas.length,0);
});
test('primer envío usa únicamente asignación reservada y registra cierre',async()=>{
 const {acciones,llamadas}=escenario();const f=new FormData();f.set('correo','otro@example.invalid');
 await assert.rejects(acciones.invitarUsuario(f),destino('ok'));
 const invite=llamadas.find(l=>l[0]==='invite');assert.equal(invite[1],'persona@example.invalid');
 assert.deepEqual(invite[2].data,{dodo_invitacion_id:'invitacion'});
 assert.equal(llamadas.at(-1)[0],'finalizar_envio_invitacion');assert.equal(llamadas.at(-1)[1].p_error,null);
});
test('reserva rechazada no llama Auth',async()=>{
 const {acciones,llamadas}=escenario({reservaError:'Cuenta existente'});
 await assert.rejects(acciones.invitarUsuario(new FormData()),destino('error'));
 assert.equal(llamadas.some(l=>l[0]==='invite'||l[0]==='recovery'),false);
});
test('SMTP rechazado conserva el error para reintentar y no muestra éxito',async()=>{
 const {acciones,llamadas}=escenario({fallo:'SMTP rechazó envío'});
 await assert.rejects(acciones.invitarUsuario(new FormData()),destino('error'));
 assert.equal(llamadas.at(-1)[1].p_error,'SMTP rechazó envío');
});
test('correo ya confirmado con contraseña pendiente recibe recuperación',async()=>{
 const {acciones,llamadas}=escenario({existente:true,confirmado:true});
 await assert.rejects(acciones.invitarUsuario(new FormData()),destino('ok'));
 assert.equal(llamadas.some(l=>l[0]==='invite'),false);assert.equal(llamadas.some(l=>l[0]==='recovery'),true);
});
test('pendiente no confirmado reenvía invitación a la misma cuenta',async()=>{
 const {acciones,llamadas}=escenario({existente:true});
 await assert.rejects(acciones.invitarUsuario(new FormData()),destino('ok'));
 assert.equal(llamadas.some(l=>l[0]==='invite'),true);
});
test('contraseña solo se establece con invitación validada en servidor',async()=>{
 let actualizaciones=0;
 const acciones=cargar('app/invitacion/acciones.ts',{
  'next/navigation':{redirect:url=>{throw {redirect:url};}},
  '@/lib/invitaciones':compartida,'@/lib/supabase/admin':{},
  '@/lib/supabase/server':{crearClienteServidor:async()=>({auth:{getUser:async()=>({data:{user:{id:'u'}}}),updateUser:async()=>{actualizaciones++;return {error:null};}},rpc:async()=>({data:false,error:null})})}
 });
 const f=new FormData();f.set('nueva','Password123');f.set('confirmar','Password123');
 await assert.rejects(acciones.establecerContrasena(f),e=>e.redirect.startsWith('/invitacion?error='));assert.equal(actualizaciones,0);
});
const formulario=o=>{const f=new FormData();for(const [k,v] of Object.entries(o))f.set(k,v);return f;};
const redirige=async(p,url)=>assert.rejects(p,e=>{assert.equal(e.redirect,url);return true;});
function confirmar(error=null) {
 const verificados=[];
 const {confirmarLiga}=cargar('app/auth/confirm/acciones.ts',{
  'next/navigation':{redirect:url=>{throw {redirect:url};}},'@/lib/invitaciones':compartida,
  '@/lib/supabase/server':{crearClienteServidor:async()=>({auth:{verifyOtp:async p=>{verificados.push(p);return {error};}}})}
 });
 return {confirmarLiga,verificados};
}
test('abrir la liga no la gasta: solo hay página, sin GET que verifique',()=>{
 assert.equal(fs.existsSync('app/auth/confirm/route.ts'),false);
 assert.doesNotMatch(fs.readFileSync('app/auth/confirm/page.tsx','utf8'),/verifyOtp|crearClienteServidor/);
});
test('el botón gasta la liga y lleva a ruta fija sin reexponer el token',async()=>{
 const {confirmarLiga,verificados}=confirmar();
 await redirige(confirmarLiga(formulario({token_hash:'secreto',type:'invite',next:'https://evil.invalid'})),'/invitacion');
 assert.deepEqual(verificados,[{token_hash:'secreto',type:'invite'}]);
});
test('otros tipos de token o token vacío no llegan a Auth',async()=>{
 const {confirmarLiga,verificados}=confirmar();
 await redirige(confirmarLiga(formulario({token_hash:'secreto',type:'signup'})),'/invitacion?error=enlace');
 await redirige(confirmarLiga(formulario({token_hash:'',type:'invite'})),'/invitacion?error=enlace');
 assert.equal(verificados.length,0);
});
test('liga vencida manda a pedir otra; falla de conexión conserva la liga',async()=>{
 await redirige(confirmar({status:403}).confirmarLiga(formulario({token_hash:'a b',type:'invite'})),'/invitacion?error=enlace');
 for(const status of [undefined,0,429,503])
  await redirige(confirmar({status}).confirmarLiga(formulario({token_hash:'a b',type:'recovery'})),'/auth/confirm?token_hash=a+b&type=recovery&aviso=reintenta');
});
function otraLiga({reserva=null,error=null,confirmado=false,sinConfig=false}={}) {
 const llamadas=[];
 const admin={rpc:async(n,p)=>{llamadas.push([n,p]);return n==='reservar_reenvio_invitacion'?{data:reserva,error}:{error:null};},
  auth:{admin:{getUserById:async()=>({data:{user:{email_confirmed_at:confirmado?'2026-12-23':null}}}),inviteUserByEmail:async c=>{llamadas.push(['invite',c]);return {error:null};}},resetPasswordForEmail:async c=>{llamadas.push(['recovery',c]);return {error:null};}}};
 const {pedirOtraLiga}=cargar('app/invitacion/acciones.ts',{
  'next/navigation':{redirect:url=>{throw {redirect:url};}},'@/lib/invitaciones':compartida,'@/lib/supabase/server':{},
  '@/lib/supabase/admin':{crearClienteAdmin:()=>{if(sinConfig)throw Error('sin llave');return admin;},urlInvitacion:()=>'https://dodo.invalid/invitacion'}
 });
 return {pedirOtraLiga,llamadas};
}
const RESERVA={id:'i',correo:'persona@example.invalid',usuario_id:'u'};
test('otra liga: envía invitación o recuperación y cierra con el mismo envío',async()=>{
 for(const [confirmado,tipo] of [[false,'invite'],[true,'recovery']]) {
  const {pedirOtraLiga,llamadas}=otraLiga({reserva:RESERVA,confirmado});
  await redirige(pedirOtraLiga(formulario({correo:' Persona@Example.invalid '})),'/invitacion?ok=liga');
  assert.deepEqual(llamadas.map(l=>l[0]),['reservar_reenvio_invitacion',tipo,'finalizar_envio_invitacion']);
  assert.equal(llamadas[0][1].p_correo,'persona@example.invalid');assert.equal(llamadas[2][1].p_envio,llamadas[0][1].p_envio);
 }
});
test('otra liga: correo sin invitación recibe la misma respuesta y no manda nada',async()=>{
 const {pedirOtraLiga,llamadas}=otraLiga();
 await redirige(pedirOtraLiga(formulario({correo:'nadie@example.invalid'})),'/invitacion?ok=liga');assert.equal(llamadas.length,1);
});
test('otra liga: correo inválido, base caída o sin configuración no dicen que se envió',async(t)=>{
 t.mock.method(console,'error',()=>{});
 const malo=otraLiga();await redirige(malo.pedirOtraLiga(formulario({correo:'nada'})),'/invitacion?error=correo');assert.equal(malo.llamadas.length,0);
 await redirige(otraLiga({error:{message:'x'}}).pedirOtraLiga(formulario({correo:'a@b.mx'})),'/invitacion?error=servicio');
 await redirige(otraLiga({sinConfig:true}).pedirOtraLiga(formulario({correo:'a@b.mx'})),'/invitacion?error=servicio');
});
