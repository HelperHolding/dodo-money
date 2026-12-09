import { cargarDocumentos } from "./datos";
import ListaDocumentos,{type FiltrosCompra} from "./ListaDocumentos";
import Link from "next/link";
import { Aviso } from "@/components/Aviso";
import { obtenerPerfil } from "@/lib/contexto";
import { puedeEditarCompras } from "@/lib/roles";

type Params=FiltrosCompra & {etapa?:string;estado?:string;q?:string;proveedor?:string;sucursal?:string;canceladas?:string;vista?:string;ok?:string;error?:string};
export default async function Documentos({searchParams}:{searchParams:Promise<Params>}){
 const params=await searchParams;
 const {supabase,perfil}=await obtenerPerfil();
 const {filas,razones,proveedores,sucursales}=await cargarDocumentos(supabase);
 return <>
  <div className="encabezado compra-cabecera compras-listado"><div><p className="compra-sobretitulo">DOCUMENTOS DE COMPRA</p><h1>Compras y facturas</h1><p>Cotizaciones, órdenes y facturas en un mismo lugar. También puedes registrar facturas directamente.</p></div>{puedeEditarCompras(perfil.rol)&&<div className="acciones"><Link className="boton" href="/compras/ordenes/nueva">+ Nueva cotización</Link><Link className="boton boton-secundario" href="/compras/facturas/subir">Subir XML</Link><Link className="boton boton-secundario" href="/compras/facturas/nueva">Sin XML</Link></div>}</div>
  <p><Link href="/compras/razones-sociales">Razones sociales del grupo</Link></p><Aviso ok={params.ok} error={params.error}/>
  <ListaDocumentos empresas={razones.map(e=>({rfc:e.rfc,nombre:e.razon_social}))} filas={filas} inicial={params} proveedores={proveedores??[]} sucursales={sucursales??[]}/>
 </>;
}
