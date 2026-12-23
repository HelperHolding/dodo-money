import Link from "next/link";
import {AGREGADORES,type FiltroAgregador as Filtro} from "@/lib/ventas/delivery";

/**
 * Filtro de agregador de Ventas → Delivery: Todos, Rappi, Rappi Turbo o Uber Eats. Conserva la vista, el periodo y la
 * sucursal elegidos.
 */
export function FiltroAgregador({filtro,params}:{filtro:Filtro;params:Record<string,string>}){
  const href=(f:Filtro)=>{const q=new URLSearchParams(params);if(f!=="todos")q.set("agregador",f);else q.delete("agregador");return q.size?`/ventas/delivery?${q}`:"/ventas/delivery";};
  const opciones:[Filtro,string][]=[["todos","Todos"],...AGREGADORES.map(a=>[a.clave,a.nombre] as [Filtro,string])];
  return (
    <nav className="segmentos filtro-agregador" aria-label="Agregador">
      {opciones.map(([f,nombre])=><Link key={f} href={href(f)} aria-current={filtro===f?"page":undefined}>{nombre}</Link>)}
    </nav>
  );
}
