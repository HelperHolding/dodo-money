import Link from "next/link";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { obtenerPerfil } from "@/lib/contexto";
import { hoyCalendarioMX } from "@/lib/formato";
import { comparativaMeses, comparativaSucursales, cuadre, sucursalesLigadas } from "../datos";
import { Descargas, TarjetasReporte } from "../TarjetasReporte";
import { VISTAS, leerComparativa, paramsComparativa, type Vista } from "./parametros";

// El cuadre y los cortes faltantes se leen de Dodo IS: que no se corte a la mitad.
export const maxDuration = 60;

const INFO: Record<Vista, string> = {
  meses: "Corte de cierre de un mes contra el de otro, en la misma sucursal: cantidad y valor por insumo y su diferencia. Lo que más cambió en pesos va primero.",
  sucursales: "Cortes de cierre del mismo mes de todas las sucursales, lado a lado, en cantidad y en pesos.",
  cuadre: "Del corte del mes anterior al corte del mes: entradas, consumo por tipo, bajas y leakage por insumo (lo mismo que Finanzas → Inventarios Dodo IS).",
};

/** Comparativas de cortes (mes contra mes, entre sucursales) y el cuadre del mes, con descargas en Excel, PDF y CSV. */
export default async function Comparativas({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const { supabase, perfil } = await obtenerPerfil();
  const sucursales = await sucursalesLigadas(supabase);
  const p = leerComparativa(q, sucursales, perfil.sucursal_id, hoyCalendarioMX());
  const liga = (v: Vista) => `/inventario/comparativas?${new URLSearchParams({ vista: v, ...paramsComparativa({ ...p, vista: v }) })}`;
  const encabezado = <EncabezadoPagina titulo="Comparativas" info={INFO[p.vista]} acciones={<Link className="boton boton-secundario" href="/inventario/conteos">Conteos</Link>} />;
  if (!p.sucursal) return <>{encabezado}<p className="vacio">No hay sucursales ligadas a Dodo IS.</p></>;

  const r = p.vista === "meses" ? await comparativaMeses(supabase, p.sucursal, p.mesAntes, p.mes)
    : p.vista === "sucursales" ? await comparativaSucursales(supabase, p.sucursales, p.mes)
    : await cuadre(supabase, p.sucursal, p.mes);

  return (
    <>
      {encabezado}
      <nav className="segmentos" aria-label="Comparativa">
        {(Object.keys(VISTAS) as Vista[]).map((v) => <Link key={v} aria-current={v === p.vista ? "page" : undefined} href={liga(v)}>{VISTAS[v]}</Link>)}
      </nav>
      <form method="get" className="rejilla">
        <input type="hidden" name="vista" value={p.vista} />
        {p.vista === "meses" && <label className="campo">Corte de<input type="month" name="antes" defaultValue={p.mesAntes} max={p.ultimo} min="2026-09" /></label>}
        <label className="campo">{p.vista === "meses" ? "Contra corte de" : "Mes"}<input type="month" name="mes" defaultValue={p.mes} max={p.ultimo} min="2026-10" /></label>
        {p.vista !== "sucursales" && (
          <label className="campo">Sucursal
            <select name="sucursal" defaultValue={p.sucursal.id}>{sucursales.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
          </label>
        )}
        <button className="boton" style={{ alignSelf: "end" }}>Ver</button>
      </form>
      {"error" in r ? <p className="aviso aviso-error" role="alert">{r.error}</p> : <>
        <section className="seccion">
          <h2>{r.reporte.titulo}</h2>
          {r.reporte.detalle.map((d) => <p key={d}><small>{d}</small></p>)}
          {r.resumen.map((d) => <p key={d} className="aviso">{d}</p>)}
          <Descargas params={{ tipo: p.vista, ...paramsComparativa(p) }} />
        </section>
        <TarjetasReporte reporte={r.reporte} limite={40} />
      </>}
    </>
  );
}
