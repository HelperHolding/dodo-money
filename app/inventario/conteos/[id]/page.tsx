import Link from "next/link";
import { notFound } from "next/navigation";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { obtenerPerfil } from "@/lib/contexto";
import { puedeEditarCompras } from "@/lib/roles";
import { totalValuado } from "@/lib/inventarioReportes";
import { conteoValuado } from "../../datos";
import { Descargas, TarjetasReporte } from "../../TarjetasReporte";

/** Un conteo con cada insumo valuado y sus descargas. */
export default async function Conteo({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, perfil } = await obtenerPerfil();
  const c = await conteoValuado(supabase, id);
  if (!c) notFound();
  const t = totalValuado(c.filas);
  return (
    <>
      <EncabezadoPagina titulo={`Conteo · ${c.sucursal}`} descripcion={c.reporte.detalle.slice(0, 2).join(" · ")} info={c.reporte.detalle[2]}
        acciones={<><Descargas params={{ tipo: "conteo", id }} /><Link className="boton boton-secundario" href={`/inventario/conteos?mes=${c.conteo.terminado_en.slice(0, 7)}&sucursal=${c.conteo.sucursal_id}`}>Volver</Link></>} />
      {t.revisar.length > 0 && <p className="aviso aviso-error">Revisar {t.revisar.join(", ")}: concentra más de la mitad del valor del conteo. Casi siempre es un insumo contado en otra unidad que la de compra (rebanadas contra bolsas). Corrige su costo por unidad en Inventario → Costos.</p>}
      {t.sinCosto > 0 && <p className="aviso">{t.sinCosto} insumos con existencia no tienen costo.{puedeEditarCompras(perfil.rol) ? <> <Link href={`/inventario/costos?conteo=${id}`}>Capturar sus costos</Link>.</> : " Administración puede capturarlos en Inventario → Costos."}</p>}
      <TarjetasReporte reporte={c.reporte} />
    </>
  );
}
