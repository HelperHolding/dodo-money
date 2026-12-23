import { BASE } from "@/lib/ruta";
import { crearClienteServidor } from "@/lib/supabase/server";
import { establecerContrasena, pedirOtraLiga } from "./acciones";
import { Aviso } from "@/components/Aviso";
import { BotonEnviar } from "@/components/BotonEnviar";
import Link from "next/link";
export const dynamic="force-dynamic";
const ERRORES:Record<string,string>={
  enlace:"Esta liga ya venció o ya se usó. Pide otra aquí abajo y te llega al correo.",
  correo:"Escribe un correo válido.",
  servicio:"No pudimos pedir la liga. Intenta otra vez en un minuto.",
};
export default async function Invitacion({searchParams}:{searchParams:Promise<{error?:string;ok?:string}>}) {
  const q=await searchParams,supabase=await crearClienteServidor(),{data:{user}}=await supabase.auth.getUser();
  const {data:pendiente}=user?await supabase.rpc("mi_invitacion_pendiente"): {data:null};
  // Quien ya abrió su liga sigue con sesión: aunque vuelva a picarla y salga «vencida», puede crear su contraseña.
  const error=pendiente&&q.error==="enlace"?undefined:q.error&&(ERRORES[q.error]??q.error);
  return <main className="login"><div className="seccion invitacion"><img src={`${BASE}/logo-dodo.png`} alt="Dodo MX" width={60} height={60}/><h1>Crea tu contraseña</h1>
  <Aviso error={error} ok={!pendiente&&q.ok==="liga"?"Si ese correo tiene una invitación pendiente, te llegará una liga nueva en unos minutos. Revisa también spam. Si no llega, avisa a administración.":undefined}/>
  {pendiente?<form action={establecerContrasena}><p>Bienvenido a Dodo MX. Tu contraseña es personal.</p><div className="campo"><label htmlFor="nueva">Nueva contraseña</label><input id="nueva" name="nueva" type="password" autoComplete="new-password" required minLength={8}/></div><div className="campo"><label htmlFor="confirmar">Confirmar contraseña</label><input id="confirmar" name="confirmar" type="password" autoComplete="new-password" required minLength={8}/></div><button className="boton">Guardar contraseña y entrar</button></form>
  :<><form action={pedirOtraLiga}><p>Abre la liga de tu invitación. Si ya no sirve, pide otra con el correo al que te invitaron.</p><div className="campo"><label htmlFor="correo">Tu correo</label><input id="correo" name="correo" type="email" autoComplete="email" required maxLength={254}/></div><BotonEnviar pendiente="Enviando…">Mandarme otra liga</BotonEnviar></form>
  <p>¿Ya creaste tu contraseña? <Link href="/login">Inicia sesión</Link>.</p></>}</div></main>;
}
