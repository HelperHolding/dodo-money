"use client";
import {useState} from 'react';
import {useRouter} from 'next/navigation';
import type {Visita} from '@/lib/aperturasVisitas';
import {borrarVisita,guardarVisita} from './accionesVisitas';

const DIAS=['','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
type Opcion={id:string;nombre:string;activo:boolean};
// Visitas recurrentes del proyecto (HD-20): todos las ven; administración agrega, edita y borra.
export function PanelVisitas({proyecto,visitas,catalogo,edita,hoy}:{proyecto:string;visitas:Visita[];catalogo:Opcion[];edita:boolean;hoy:string}) {
 const router=useRouter(),[editando,setEditando]=useState<Visita|'nueva'|null>(null),[error,setError]=useState(''),[ocupado,setOcupado]=useState(false);
 const nombre=(id:string)=>catalogo.find(r=>r.id===id)?.nombre??'Responsable';
 const correr=async(accion:()=>Promise<{error:string}|{ok:true}>)=>{setOcupado(true);setError('');
  try{const r=await accion();if('error' in r){setError(r.error);return;}setEditando(null);router.refresh();}catch{setError('No se pudo guardar. Recarga la página e intenta de nuevo.');}finally{setOcupado(false);}};
 const v=editando==='nueva'?null:editando;
 return <section className="ap-gcal-visitas" aria-label="Visitas">
  <h3 className="ap-gcal-panel-titulo">Visitas</h3>
  {visitas.length===0&&<p className="ap-nota">Sin visitas programadas.</p>}
  <ul>{visitas.map(x=><li key={x.id} data-inactiva={!x.activo||undefined}>
   <strong>{nombre(x.responsable_id)}</strong><small>{DIAS[x.dia_semana]} · {x.hora_inicio}–{x.hora_fin}{x.hasta&&x.hasta<hoy?' · Terminó':''}{!x.activo?' · Inactiva':''}</small>
   {edita&&<span className="ap-gcal-visita-acciones"><button type="button" className="boton-texto" onClick={()=>{setEditando(x);setError('');}}>Editar</button>
    <button type="button" className="boton-texto" disabled={ocupado} onClick={()=>{if(confirm('¿Borrar esta visita?'))void correr(()=>borrarVisita(x.id));}}>Borrar</button></span>}
  </li>)}</ul>
  {edita&&editando===null&&<button type="button" className="boton-texto" onClick={()=>setEditando('nueva')}>＋ Agregar visita</button>}
  {/* key: al cambiar de visita el formulario vuelve a tomar sus valores. */}
  {edita&&editando!==null&&<form key={v?.id??'nueva'} className="formulario" onSubmit={e=>{e.preventDefault();const fd=new FormData(e.currentTarget);if(!fd.get('activo'))fd.set('activo','off');void correr(()=>guardarVisita(fd));}}>
   <input type="hidden" name="proyecto_id" value={proyecto}/>{v&&<input type="hidden" name="id" value={v.id}/>}
   <div className="campo"><label htmlFor="vis-resp">Responsable</label><select id="vis-resp" name="responsable_id" required defaultValue={v?.responsable_id??''}><option value="" disabled>Elige</option>{catalogo.filter(r=>r.activo||r.id===v?.responsable_id).map(r=><option key={r.id} value={r.id}>{r.nombre}</option>)}</select></div>
   <div className="campo"><label htmlFor="vis-dia">Día</label><select id="vis-dia" name="dia_semana" defaultValue={v?.dia_semana??1}>{DIAS.slice(1).map((d,k)=><option key={d} value={k+1}>{d}</option>)}</select></div>
   <div className="rejilla"><div className="campo"><label htmlFor="vis-h1">Desde las</label><input id="vis-h1" name="hora_inicio" type="time" step={900} required defaultValue={v?.hora_inicio??''}/></div>
    <div className="campo"><label htmlFor="vis-h2">Hasta las</label><input id="vis-h2" name="hora_fin" type="time" step={900} required defaultValue={v?.hora_fin??''}/></div></div>
   <div className="rejilla"><div className="campo"><label htmlFor="vis-desde">Vigente desde (opcional)</label><input id="vis-desde" name="desde" type="date" defaultValue={v?.desde??''}/></div>
    <div className="campo"><label htmlFor="vis-hasta">Hasta (opcional)</label><input id="vis-hasta" name="hasta" type="date" defaultValue={v?.hasta??''}/></div></div>
   <label className="ap-casilla"><input type="checkbox" name="activo" defaultChecked={v?.activo??true}/> Activa</label>
   {error&&<p className="aviso aviso-error">{error}</p>}
   <div className="acciones"><button type="submit" className="boton" disabled={ocupado}>{ocupado?'Guardando…':'Guardar visita'}</button><button type="button" className="boton-texto" onClick={()=>{setEditando(null);setError('');}}>Cancelar</button></div>
  </form>}
  {editando===null&&error&&<p className="aviso aviso-error">{error}</p>}
 </section>;
}
