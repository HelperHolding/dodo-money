import Link from "next/link";
import { notFound } from "next/navigation";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { obtenerPerfil } from "@/lib/contexto";
import { conteoValuado } from "../../datos";
import { Descargas, TarjetasReporte } from "../../TarjetasReporte";

/** Un conteo con cada insumo valuado y sus descargas. */
export default async function Conteo({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await obtenerPerfil();
  const c = await conteoValuado(supabase, id);
  if (!c) notFound();
  return (
    <>
      <EncabezadoPagina titulo={`Conteo · ${c.sucursal}`} descripcion={c.reporte.detalle.slice(0, 2).join(" · ")} info={c.reporte.detalle[2]}
        acciones={<><Descargas params={{ tipo: "conteo", id }} /><Link className="boton boton-secundario" href={`/inventario/conteos?mes=${c.conteo.terminado_en.slice(0, 7)}&sucursal=${c.conteo.sucursal_id}`}>Volver</Link></>} />
      <TarjetasReporte reporte={c.reporte} />
    </>
  );
}
