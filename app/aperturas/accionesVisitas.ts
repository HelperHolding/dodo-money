"use server";
import {revalidatePath} from 'next/cache';
import {obtenerPerfil} from '@/lib/contexto';
import {puedeEditarCompras} from '@/lib/roles';

type Respuesta={error:string}|{ok:true};
const texto=(fd:FormData,c:string)=>String(fd.get(c)??'').trim();
// Visitas recurrentes (HD-20): solo administración. La base valida horas, encimes y responsable activo.
export async function guardarVisita(fd:FormData):Promise<Respuesta> {
 const {supabase,perfil}=await obtenerPerfil();
 if(!puedeEditarCompras(perfil.rol))return {error:'Solo administración puede programar visitas.'};
 const {error}=await supabase.rpc('guardar_visita_apertura',{p_id:texto(fd,'id')||null,p_proyecto:texto(fd,'proyecto_id'),p_responsable:texto(fd,'responsable_id'),
  p_dia:Number(texto(fd,'dia_semana')),p_hora_inicio:texto(fd,'hora_inicio'),p_hora_fin:texto(fd,'hora_fin'),p_desde:texto(fd,'desde')||null,p_hasta:texto(fd,'hasta')||null,p_activo:fd.get('activo')!=='off'});
 if(error)return {error:error.message};
 revalidatePath('/aperturas','layout');return {ok:true};
}
export async function borrarVisita(id:string):Promise<Respuesta> {
 const {supabase,perfil}=await obtenerPerfil();
 if(!puedeEditarCompras(perfil.rol))return {error:'Solo administración puede programar visitas.'};
 const {error}=await supabase.rpc('borrar_visita_apertura',{p_id:id});
 if(error)return {error:error.message};
 revalidatePath('/aperturas','layout');return {ok:true};
}
