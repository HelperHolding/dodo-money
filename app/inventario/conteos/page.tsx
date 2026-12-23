import Link from "next/link";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { obtenerPerfil } from "@/lib/contexto";
import { hoyCalendarioMX } from "@/lib/formato";
import { fechaHoraTexto, mesTexto } from "@/lib/inventarioReportes";
import { conteosDelMes, sucursalesLigadas } from "../datos";
import { Descargas } from "../TarjetasReporte";

/** Conteos físicos (inventarios terminados en Dodo IS) de un mes, con el corte de cada sucursal y sus descargas. */
export default async function Conteos({ searchParams }: { searchParams: Promise<{ sucursal?: string; mes?: string }> }) {
  const q = await searchParams;
  const { supabase } = await obtenerPerfil();
  const hoy = hoyCalendarioMX(), actual = hoy.slice(0, 7);
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.mes ?? "") && q.mes! <= actual ? q.mes! : actual;
  const sucursales = await sucursalesLigadas(supabase);
  const sucursal = sucursales.some((s) => s.id === q.sucursal) ? q.sucursal! : "";
  const conteos = await conteosDelMes(supabase, mes, sucursal || undefined);
  const nombres = new Map(sucursales.map((s) => [s.id, s.nombre]));
  const conCorte = new Set(conteos.filter((c) => c.corte).map((c) => c.sucursal_id));
  const sinCorte = mes < actual ? sucursales.filter((s) => (!sucursal || s.id === sucursal) && !conCorte.has(s.id)) : [];

  return (
    <>
      <EncabezadoPagina titulo="Conteos" info="Inventarios físicos que capturan las sucursales en Dodo IS, con sus correcciones. El corte del mes es el que termina entre el último día a mediodía y el día 2 del siguiente. El valor usa el costo sin IVA de las recepciones de los 60 días previos."
        acciones={<Link className="boton boton-secundario" href={`/inventario/comparativas${mes < actual ? `?mes=${mes}` : ""}`}>Comparativas</Link>} />
      <form method="get" className="rejilla">
        <label className="campo">Mes<input type="month" name="mes" defaultValue={mes} max={actual} min="2026-09" /></label>
        <label className="campo">Sucursal
          <select name="sucursal" defaultValue={sucursal}>
            <option value="">Todas</option>
            {sucursales.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </select>
        </label>
        <button className="boton" style={{ alignSelf: "end" }}>Filtrar</button>
      </form>

      <section className="seccion">
        <h2>{mesTexto(mes)} <small>· {conteos.length} {conteos.length === 1 ? "conteo" : "conteos"}</small></h2>
        {sinCorte.map((s) => <p key={s.id} className="aviso aviso-error">{s.nombre} no tiene inventario de cierre de {mesTexto(mes)} guardado.</p>)}
        {!conteos.length ? <p className="vacio">No hay conteos guardados en este mes. Llegan con la sincronización de la noche (últimos 45 días).</p> : (
          <ul className="lista-filas" style={{ "--columnas": 1 } as React.CSSProperties}>
            {conteos.map((c) => (
              <li key={c.id} className="fila">
                <div className="fila-nombre">
                  <Link href={`/inventario/conteos/${c.id}`}>{fechaHoraTexto(c.terminado_en)} · {nombres.get(c.sucursal_id) ?? "Sucursal"}</Link>
                  <small>
                    {c.corte ? "Corte del mes · " : ""}{c.plantilla ?? "Sin plantilla"} · {c.insumos} insumos, {c.con_existencia} con existencia
                    {c.modificado_en && c.modificado_en > c.terminado_en ? ` · corregido ${fechaHoraTexto(c.modificado_en)}` : ""}
                  </small>
                </div>
                <div className="fila-datos"><Descargas params={{ tipo: "conteo", id: c.id }} /></div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
