import {NextResponse} from 'next/server';
import {crearClienteAdmin} from '@/lib/supabase/admin';
import {generarIcs,type DatosIcs} from '@/lib/aperturasIcs';
import {hoyCalendarioMX} from '@/lib/formato';

export const dynamic='force-dynamic';
const NO=()=>new NextResponse('No encontrado',{status:404,headers:{'cache-control':'no-store'}});
// Calendario de un responsable para Google Calendar (HD-20). El token es el único acceso: 404 sin detalles si no sirve.
export async function GET(_req:Request,{params}:{params:Promise<{token:string}>}) {
 const token=(await params).token.replace(/\.ics$/,'');
 if(!/^[0-9a-f]{64}$/.test(token))return NO();
 try{
  const {data,error}=await crearClienteAdmin().rpc('calendario_ics_datos',{p_token:token});
  if(error||!data)return NO();
  return new NextResponse(generarIcs(data as DatosIcs,new Date(),hoyCalendarioMX()),{headers:{'content-type':'text/calendar; charset=utf-8','cache-control':'private, max-age=900','content-disposition':'inline; filename="aperturas.ics"'}});
 }catch{return NO();}
}
