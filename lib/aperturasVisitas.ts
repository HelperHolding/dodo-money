// Visitas recurrentes de aperturas (HD-20): fechas de cada visita, pendientes que agrupa, qué se oculta del día a día
// y acomodo de eventos con hora en la cuadrícula de la semana. Sin dependencias: lo usan el calendario y el .ics.
export type Visita = {id:string;proyecto_id:string;responsable_id:string;dia_semana:number;hora_inicio:string;hora_fin:string;desde:string|null;hasta:string|null;activo:boolean};
export type ItemVisita = {id:string;proyecto_id?:string;responsable_id?:string|null;nombre:string;estado:string;inicio:string|null;fin:string|null;hora_inicio?:string|null;hora_fin?:string|null};

export const CERRADOS:readonly string[] = ['completado','verificado','no_aplica'];
export const esPendiente = (i:{estado:string}) => !CERRADOS.includes(i.estado);

const ms=(d:string)=>Date.parse(`${d}T00:00:00Z`);
const dia=(t:number)=>new Date(t).toISOString().slice(0,10);
export const diaSemanaISO = (d:string) => {const w=new Date(ms(d)).getUTCDay();return w===0?7:w;};

export function fechasVisita(v:Visita,desde:string,hasta:string):string[] {
 if(!v.activo)return [];
 const ini=v.desde&&v.desde>desde?v.desde:desde,fin=v.hasta&&v.hasta<hasta?v.hasta:hasta;
 if(ini>fin)return [];
 const salto=(v.dia_semana-diaSemanaISO(ini)+7)%7,fechas:string[]=[];
 for(let t=ms(ini)+salto*864e5;t<=ms(fin);t+=7*864e5)fechas.push(dia(t));
 return fechas;
}

export function pendientesDeVisita<T extends ItemVisita>(v:Visita,fecha:string,items:T[]):{item:T;vencido:boolean}[] {
 return items.filter(i=>(i.proyecto_id===undefined||i.proyecto_id===v.proyecto_id)&&i.responsable_id===v.responsable_id&&esPendiente(i)
   &&((i.inicio??i.fin)===null||(i.inicio??i.fin)!<=fecha))
  .map(item=>({item,vencido:item.fin!==null&&item.fin<fecha}))
  .sort((a,b)=>Number(b.vencido)-Number(a.vencido)||(a.item.fin??'9999').localeCompare(b.item.fin??'9999')||a.item.nombre.localeCompare(b.item.nombre,'es-MX'));
}

// Responsables con visita vigente hoy en el proyecto (activa y dentro de desde/hasta) → su último "hasta" (null: sin tope).
export const responsablesConVisita = (visitas:Visita[],proyecto:string,hoy:string):Map<string,string|null> => {
 const m=new Map<string,string|null>();
 for(const v of visitas){
  if(!v.activo||v.proyecto_id!==proyecto||(v.desde!==null&&v.desde>hoy)||(v.hasta!==null&&v.hasta<hoy))continue;
  const antes=m.get(v.responsable_id);
  m.set(v.responsable_id,antes===null||v.hasta===null?null:antes===undefined||v.hasta>antes?v.hasta:antes);
 }
 return m;
};
const conHora=(i:ItemVisita)=>!!i.hora_inicio&&!!i.hora_fin;
// Oculta lo que la visita ya agrupa; lo fechado después del último "hasta" de la visita sigue a la vista.
export const ocultarPorVisitas = <T extends ItemVisita>(items:T[],conVisita:ReadonlyMap<string,string|null>,verPorFechas:boolean):T[] =>
 verPorFechas?items:items.filter(i=>{
  if(conHora(i)||!i.responsable_id||!conVisita.has(i.responsable_id))return true;
  const hasta=conVisita.get(i.responsable_id)!,f=i.inicio??i.fin;
  return !(hasta===null||f===null||f<=hasta);
 });

export const hhmm = (h:string|null|undefined) => h?h.slice(0,5):null;
export const minutos = (h:string) => Number(h.slice(0,2))*60+Number(h.slice(3,5));

export function validarHoras(h1:string,h2:string,conFecha:boolean):string|null {
 if(!h1&&!h2)return null;
 if(!h1||!h2)return 'Pon las dos horas o ninguna.';
 if(minutos(h2)<=minutos(h1))return 'La hora de fin debe ser después de la de inicio.';
 if(!conFecha)return 'Para poner hora, el registro necesita fecha.';
 return null;
}

export type EventoHora = {clave:string;inicio:string;fin:string};
// Grupos de eventos que se enciman; dentro de cada grupo, el primer carril libre. carriles = ancho del grupo.
export function acomodarEventos<T extends EventoHora>(eventos:T[]):(T&{carril:number;carriles:number})[] {
 const orden=[...eventos].sort((a,b)=>minutos(a.inicio)-minutos(b.inicio)||minutos(b.fin)-minutos(a.fin));
 const salida:(T&{carril:number;carriles:number})[]=[];let grupo:(T&{carril:number;carriles:number})[]=[],finGrupo=-1;
 const cerrar=()=>{const n=Math.max(0,...grupo.map(e=>e.carril+1));for(const e of grupo)e.carriles=n;salida.push(...grupo);grupo=[];};
 for(const e of orden){
  if(grupo.length&&minutos(e.inicio)>=finGrupo)cerrar();
  const ocupados=new Set(grupo.filter(g=>minutos(g.fin)>minutos(e.inicio)).map(g=>g.carril));
  let carril=0;while(ocupados.has(carril))carril++;
  grupo.push({...e,carril,carriles:1});finGrupo=Math.max(finGrupo,minutos(e.fin));
 }
 if(grupo.length)cerrar();
 return salida;
}

export function posicionEnRejilla(inicio:string,fin:string,desde=7*60,hasta=21*60) {
 const total=hasta-desde,a=Math.max(minutos(inicio),desde),b=Math.min(minutos(fin),hasta);
 return {top:(Math.min(a,hasta)-desde)/total*100,alto:Math.max(b-a,0)/total*100,recortadoArriba:minutos(inicio)<desde,recortadoAbajo:minutos(fin)>hasta};
}
