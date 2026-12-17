import Link from "next/link";
import {pesos} from "@/lib/formato";
import {estadoMargen} from "@/lib/menu/margen";
import type {PrecioMenu} from "@/lib/menu/vigente";
import type {ArticuloMenu} from "./datos";
import s from "./menu.module.css";
const pct=(n:number|null)=>n===null?"pendiente":`${n.toFixed(1)} %`;
export function Tarjeta({articulo,precio,costo,margen,diferencia,href}:{articulo:ArticuloMenu;precio:PrecioMenu|null;costo:number|null;
 margen:{bruto:number|null;conComision:number|null}|null;diferencia:boolean;href:string}){
 const apagado=precio!==null&&!precio.se_vende,estado=estadoMargen(margen?.conComision??margen?.bruto??null);
 return <Link className={s.tarjeta} href={href}>
  <p className={s.nombre}>{articulo.nombre}</p>
  <p className={s.precio}>{precio?.precio!=null?pesos(precio.precio):"Sin precio"}</p>
  <div className={s.datos}>
   {apagado&&<span className={`${s.chip} ${s.apagado}`}>No se vende en este canal</span>}
   {diferencia&&<span className={`${s.chip} ${s.aviso}`}>Cobrado distinto</span>}
   {margen&&<>
    <span className={s.chip}>Costo {costo===null?"pendiente":pesos(costo)}</span>
    <span className={`${s.chip} ${estado==="bien"?s.bien:estado==="bajo"?s.bajo:""}`}>Margen {pct(margen.bruto)}</span>
    <span className={s.chip}>Con comisión {pct(margen.conComision)}</span>
   </>}
  </div>
 </Link>;
}
