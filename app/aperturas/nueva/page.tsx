import Link from 'next/link';
import {redirect} from 'next/navigation';
import {Aviso} from '@/components/Aviso';
import {BotonEnviar} from '@/components/BotonEnviar';
import {EncabezadoPagina} from '@/components/EncabezadoPagina';
import {EstadoVacio} from '@/components/EstadoVacio';
import {obtenerPerfil} from '@/lib/contexto';
import {puedeEditarCompras} from '@/lib/roles';
import {crearProyecto} from '../acciones';

/** Alta de un proyecto de apertura (HD-29 y HD-32), solo admin: una por sucursal, vacía o con la lista base. */
export default async function NuevaApertura({searchParams}:{searchParams:Promise<{error?:string}>}) {
 const {error:aviso}=await searchParams;const {supabase,perfil}=await obtenerPerfil();
 if(!puedeEditarCompras(perfil.rol))redirect('/aperturas');
 const [sucursales,proyectos,responsables]=await Promise.all([
  supabase.from('sucursales').select('id,nombre').order('nombre').returns<{id:string;nombre:string}[]>(),
  supabase.from('apertura_proyectos').select('sucursal_id').returns<{sucursal_id:string}[]>(),
  supabase.from('apertura_responsables').select('nombre').eq('activo',true).order('nombre').returns<{nombre:string}[]>()]);
 const encabezado=<EncabezadoPagina titulo="Nueva apertura" info="Crea el proyecto de una sucursal que todavía no tiene uno."/>;
 const volver=<Link href="/aperturas">Volver a Aperturas</Link>;
 if(sucursales.error||proyectos.error)return <>{encabezado}<p className="aviso aviso-error">No se pudieron consultar las sucursales. Vuelve a intentar en un momento.</p>{volver}</>;
 const conProyecto=new Set((proyectos.data??[]).map(p=>p.sucursal_id)),libres=(sucursales.data??[]).filter(s=>!conProyecto.has(s.id));
 if(!libres.length)return <>{encabezado}<EstadoVacio titulo="Todas las sucursales ya tienen proyecto" descripcion="Para otra apertura, primero hay que dar de alta la sucursal."/>{volver}</>;
 return <>{encabezado}<Aviso error={aviso}/>
  <form action={crearProyecto} className="formulario">
   <div className="rejilla">
    <div className="campo"><label htmlFor="sucursal_id">Sucursal</label>
     <select id="sucursal_id" name="sucursal_id" required defaultValue=""><option value="" disabled>Elige una sucursal</option>{libres.map(s=><option key={s.id} value={s.id}>{s.nombre}</option>)}</select></div>
    <div className="campo"><label htmlFor="responsable">Responsable de apertura</label>
     <input id="responsable" name="responsable" list="responsables" required maxLength={200}/>
     <datalist id="responsables">{(responsables.data??[]).map(r=><option key={r.nombre} value={r.nombre}/>)}</datalist></div>
    <div className="campo"><label htmlFor="desde">Objetivo desde</label><input id="desde" name="desde" type="date" required/></div>
    <div className="campo"><label htmlFor="hasta">Objetivo hasta</label><input id="hasta" name="hasta" type="date" required/></div>
    <div className="campo"><label htmlFor="presupuesto">Presupuesto estimado total MXN (con IVA, opcional)</label><input id="presupuesto" name="presupuesto" type="number" min="0" max="999999999999" step="0.01"/></div>
    <div className="campo"><label htmlFor="lista">Lista de arranque</label>
     <select id="lista" name="lista" defaultValue="base" aria-describedby="lista-ayuda"><option value="base">Lista base de actividades y validaciones</option><option value="vacia">Vacía</option></select>
     <small id="lista-ayuda">La lista base llega pendiente, sin fechas ni responsables. El equipo se agrega después, según el plano.</small></div>
   </div>
   <BotonEnviar>Crear apertura</BotonEnviar>
  </form>{volver}</>;
}
