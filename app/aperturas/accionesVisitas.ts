"use server";
import { BASE } from "@/lib/ruta";
import {revalidatePath} from 'next/cache';
import {headers} from 'next/headers';
import {obtenerPerfil} from '@/lib/contexto';
import {puedeEditarCompras} from '@/lib/roles';

type Respuesta={error:string}|{ok:true};
type RespuestaEnlace={url:string}|{error:string};
const texto=(fd:FormData,c:string)=>String(fd.get(c)??'').trim();
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HORA=/^([01]\d|2[0-3]):[0-5]\d(:00)?$/;
const FECHA=/^\d{4}-\d{2}-\d{2}$/;
// Solo se muestran al usuario los mensajes que levantan nuestras funciones (P0001); lo demás es interno.
const mensaje=(e:{code?:string;message:string},generico:string)=>e.code==='P0001'?e.message:generico;

// Visitas recurrentes (HD-20): solo administración. La base valida horas, encimes y responsable activo.
export async function guardarVisita(fd:FormData):Promise<Respuesta> {
 const {supabase,perfil}=await obtenerPerfil();
 if(!puedeEditarCompras(perfil.rol))return {error:'Solo administración puede programar visitas.'};
 const id=texto(fd,'id'),proyecto=texto(fd,'proyecto_id'),responsable=texto(fd,'responsable_id'),dia=texto(fd,'dia_semana'),
  inicio=texto(fd,'hora_inicio'),fin=texto(fd,'hora_fin'),desde=texto(fd,'desde'),hasta=texto(fd,'hasta');
 if((id&&!UUID.test(id))||!UUID.test(proyecto)||!UUID.test(responsable)||!/^[1-7]$/.test(dia)||!HORA.test(inicio)||!HORA.test(fin)||(desde&&!FECHA.test(desde))||(hasta&&!FECHA.test(hasta)))
  return {error:'Revisa los datos de la visita.'};
 const {error}=await supabase.rpc('guardar_visita_apertura',{p_id:id||null,p_proyecto:proyecto,p_responsable:responsable,
  p_dia:Number(dia),p_hora_inicio:inicio,p_hora_fin:fin,p_desde:desde||null,p_hasta:hasta||null,p_activo:fd.get('activo')!=='off'});
 if(error)return {error:mensaje(error,'No se pudo guardar la visita.')};
 revalidatePath('/aperturas','layout');return {ok:true};
}
export async function borrarVisita(id:string):Promise<Respuesta> {
 const {supabase,perfil}=await obtenerPerfil();
 if(!puedeEditarCompras(perfil.rol))return {error:'Solo administración puede programar visitas.'};
 if(!UUID.test(String(id??'')))return {error:'Revisa los datos de la visita.'};
 const {error}=await supabase.rpc('borrar_visita_apertura',{p_id:id});
 if(error)return {error:mensaje(error,'No se pudo borrar la visita.')};
 revalidatePath('/aperturas','layout');return {ok:true};
}

// URL absoluta del .ics: el origen de APP_URL si está configurada; si no, el host de la petición.
async function urlIcs(token:string) {
 const h=await headers();
 const base=process.env.APP_URL?.trim()||`https://${h.get('x-forwarded-host')??h.get('host')}`;
 return `${new URL(base).origin}${BASE}/api/aperturas/calendario/${token}.ics`;
}
export async function miEnlaceCalendario():Promise<RespuestaEnlace> {
 const {supabase}=await obtenerPerfil();
 const {data,error}=await supabase.rpc('mi_enlace_calendario');
 if(error)return {error:mensaje(error,'No se pudo obtener el enlace.')};
 if(!data)return {error:'No estás en el catálogo de responsables. Pide a administración que te ligue.'};
 return {url:await urlIcs(data as string)};
}
export async function enlaceResponsable(id:string,regenerar:boolean):Promise<RespuestaEnlace> {
 const {supabase,perfil}=await obtenerPerfil();
 if(!puedeEditarCompras(perfil.rol))return {error:'Solo administración puede ver o regenerar enlaces de calendario.'};
 if(!UUID.test(String(id??'')))return {error:'No se pudo obtener el enlace.'};
 const {data,error}=await supabase.rpc('enlace_calendario_responsable',{p_responsable:id,p_regenerar:regenerar});
 if(error)return {error:mensaje(error,'No se pudo obtener el enlace.')};
 if(!data)return {error:'No se pudo obtener el enlace.'};
 return {url:await urlIcs(data as string)};
}
