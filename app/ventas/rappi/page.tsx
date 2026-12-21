import {redirect} from "next/navigation";

/** Ventas → Rappi ahora es Ventas → Delivery con el filtro Rappi; las ligas viejas (y las acciones que vuelven aquí) conservan su periodo y su aviso. */
export default async function Rappi({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  const q=new URLSearchParams();
  for(const [k,v] of Object.entries(await searchParams))if(typeof v==="string")q.set(k,v);
  q.set("agregador","rappi");
  redirect(`/ventas/delivery?${q}`);
}
