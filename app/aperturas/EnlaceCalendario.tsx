"use client";
import {useState} from 'react';
import {enlaceResponsable,miEnlaceCalendario} from './accionesVisitas';

type Props={modo:'mio'}|{modo:'responsable';id:string};
// Copia el enlace .ics (HD-20). En la portada, el propio; en el catálogo (admin), el de cada responsable y regenerar.
export function EnlaceCalendario(props:Props) {
 const [estado,setEstado]=useState<{url?:string;error?:string;copiado?:boolean}>({}),[ocupado,setOcupado]=useState(false);
 const pedir=async(regenerar:boolean)=>{
  setOcupado(true);setEstado({});
  try{
   const r=props.modo==='mio'?await miEnlaceCalendario():await enlaceResponsable(props.id,regenerar);
   if('error' in r){setEstado({error:r.error});return;}
   let copiado=false;try{await navigator.clipboard.writeText(r.url);copiado=true;}catch{/* se muestra para copiar a mano */}
   setEstado({url:r.url,copiado});
  }catch{setEstado({error:'No se pudo obtener el enlace. Recarga la página e intenta de nuevo.'});}
  finally{setOcupado(false);}
 };
 return <div className="ap-enlace-cal">
  <button type="button" className="boton boton-secundario" disabled={ocupado} onClick={()=>void pedir(false)}>{props.modo==='mio'?'Agregar a Google Calendar':'Copiar enlace de calendario'}</button>
  {props.modo==='responsable'&&<button type="button" className="boton-texto" disabled={ocupado} onClick={()=>{if(confirm('Se crea un enlace nuevo y el enlace anterior deja de funcionar. ¿Continuar?'))void pedir(true);}}>Regenerar enlace</button>}
  {estado.url&&<p className="ap-nota">{estado.copiado?'Enlace copiado. ':'Copia este enlace: '}<code>{estado.url}</code><br/>En Google Calendar: Otros calendarios → + → Desde URL, pega el enlace y agrega. Google lo actualiza cada pocas horas.</p>}
  {estado.error&&<p className="aviso aviso-error">{estado.error}</p>}
 </div>;
}
