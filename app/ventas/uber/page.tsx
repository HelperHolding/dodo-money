import {redirect} from "next/navigation";

/** Ventas → Uber Eats ahora es Ventas → Delivery con el filtro Uber Eats; las ligas viejas (P&L, inicio) conservan su periodo y sucursal. */
export default async function UberEats({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  const q=new URLSearchParams();
  for(const [k,v] of Object.entries(await searchParams))if(typeof v==="string")q.set(k,v);
  q.set("agregador","uber");
  redirect(`/ventas/delivery?${q}`);
}
