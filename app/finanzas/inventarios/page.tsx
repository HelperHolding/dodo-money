import { ConInfo } from "@/components/ConInfo";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { EstadoVacio } from "@/components/EstadoVacio";
import { obtenerPerfil } from "@/lib/contexto";
import { hoyCalendarioMX } from "@/lib/formato";
import Link from "next/link";
import { cierresFaltantes } from "@/lib/dodois/inventarios";
import { cuadreDelMes } from "./cuadre";
import { CuadreInventario } from "./CuadreInventario";

type Inventario = {
  id: string; sucursal_id: string; plantilla: string | null; terminado_en: string; modificado_en: string | null;
  insumos: number; con_existencia: number; recibido_en: string;
  renglones: { id: string; nombre: string; unidad: string | null; cantidad: number; correcciones: number }[];
};

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const cuando = (t: string) => {
  const d = new Date(`${t.slice(0, 10)}T12:00:00Z`);
  return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]} · ${t.slice(11, 16)}`;
};
const UNIDAD: Record<string, string> = { Gram: "g", Kilogram: "kg", Piece: "pza", Liter: "L", Milliliter: "ml", Meter: "m" };
const numero = new Intl.NumberFormat("es-MX", { maximumFractionDigits: 3 });

/** Inventarios terminados en Dodo IS que guarda el cron de la noche (Finanzas → Inventarios Dodo IS). Solo consulta. */
export default async function InventariosDodo({ searchParams }: { searchParams: Promise<{ sucursal?: string; vista?: string; mes?: string }> }) {
  const q = await searchParams;
  const { supabase } = await obtenerPerfil();
  const hoy = hoyCalendarioMX();
  const desde = new Date(Date.parse(`${hoy}T00:00:00Z`) - 120 * 86_400_000).toISOString().slice(0, 10);
  const [{ data: sucursales }, { data, error }] = await Promise.all([
    supabase.from("sucursales").select("id, nombre, dodois_unit_id").not("dodois_unit_id", "is", null).order("nombre").returns<{ id: string; nombre: string; dodois_unit_id: string }[]>(),
    supabase.from("inventarios_dodo").select("id, sucursal_id, plantilla, terminado_en, modificado_en, insumos, con_existencia, recibido_en, renglones")
      .gte("terminado_en", `${desde}T00:00:00`).order("terminado_en", { ascending: false }).returns<Inventario[]>(),
  ]);
  if (error) throw new Error(error.message);
  const lista = sucursales ?? [];
  const sucursal = lista.some((s) => s.id === q.sucursal) ? q.sucursal! : "";
  const inventarios = (data ?? []).filter((i) => !sucursal || i.sucursal_id === sucursal);
  const nombres = new Map(lista.map((s) => [s.id, s.nombre]));
  const faltan = cierresFaltantes(data ?? [], lista.filter((s) => !sucursal || s.id === sucursal), hoy);
  // Corte y cuadre: una sucursal (la elegida o la primera con inventarios) y un mes cerrado (por omisión, el anterior).
  const cuadre = q.vista === "cuadre";
  const mesAnterior = new Date(Date.UTC(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.mes ?? "") && q.mes! <= mesAnterior ? q.mes! : mesAnterior;
  const sucCuadre = lista.find((s) => s.id === sucursal) ?? lista.find((s) => (data ?? []).some((i) => i.sucursal_id === s.id)) ?? lista[0];
  const resultado = cuadre && sucCuadre ? await cuadreDelMes(supabase, sucCuadre, mes) : null;
  const liga = (v: string) => `/finanzas/inventarios?${new URLSearchParams({ ...(sucursal ? { sucursal } : {}), ...(v === "cuadre" ? { vista: v, mes } : {}) })}`;

  return (
    <>
      <EncabezadoPagina titulo="Inventarios Dodo IS" descripcion="Conteos físicos de Dodo IS (cada noche, con sus correcciones), el corte de cada mes y el cuadre de write-offs y leakage por insumo." />
      <ConInfo titulo="Inventarios Dodo IS" etiqueta="Cómo leer esto">
        Dodo IS solo muestra un inventario cuando ya terminó, así que el aviso llega la mañana siguiente. El de cierre de mes es el que
        termina entre el último día del mes a mediodía y el día 2 del siguiente; si falta, se avisa a partir del día 2. Las cantidades son
        las que capturó la sucursal, con sus correcciones; aquí no se modifican.
      </ConInfo>
      <nav className="segmentos" aria-label="Vista">
        <Link aria-current={!cuadre ? "page" : undefined} href={liga("lista")}>Inventarios</Link>
        <Link aria-current={cuadre ? "page" : undefined} href={liga("cuadre")}>Corte y cuadre</Link>
      </nav>
      <form className="barra-filtros" role="search">
        {cuadre && <><input type="hidden" name="vista" value="cuadre" /><div className="campo"><label htmlFor="mes" className="solo-lector">Mes</label><input id="mes" name="mes" type="month" defaultValue={mes} max={mesAnterior} min="2026-10" /></div></>}
        <div className="campo"><label htmlFor="sucursal" className="solo-lector">Sucursal</label>
          <select id="sucursal" name="sucursal" defaultValue={sucursal}><option value="">Todas las sucursales</option>{lista.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></div>
        <button className="boton boton-secundario boton-compacto" type="submit">Filtrar</button>
      </form>
      {cuadre ? (resultado ? <CuadreInventario r={resultado} mes={mes} /> : <p className="aviso">No hay sucursales ligadas a Dodo IS.</p>) : <>
      {faltan.map((f) => <p key={f.sucursal_id} className="aviso aviso-error">Falta el inventario de cierre de {f.mes} en {f.sucursal}.</p>)}
      {!inventarios.length ? <EstadoVacio icono="calendario" titulo="Sin inventarios todavía" descripcion="Aparecen después de la sincronización de la noche (o de «Actualizar ahora» en Ventas → Dodo IS)." /> : (
        <section className="seccion">
          <ul className="pagos-renglones">
            {inventarios.map((i) => (
              <li key={i.id}>
                <details>
                  <summary className="pagos-renglon">
                    <strong className="pagos-renglon-folio">{cuando(i.terminado_en)}</strong>
                    <span className="pagos-renglon-fechas">{nombres.get(i.sucursal_id) ?? "Sucursal"}{i.plantilla ? ` · ${i.plantilla}` : ""}</span>
                    <span className="pagos-renglon-estados">{i.modificado_en && i.modificado_en !== i.terminado_en && <span className="insignia" data-tono="info">Corregido {cuando(i.modificado_en)}</span>}</span>
                    <span className="pagos-renglon-monto">{i.insumos} insumos</span>
                    <span className="pagos-renglon-accion">{i.con_existencia} con existencia</span>
                  </summary>
                  <div className="tabla-contenedor">
                    <table className="tabla">
                      <thead><tr><th>Insumo</th><th className="monto">Cantidad</th><th className="monto">Correcciones</th></tr></thead>
                      <tbody>
                        {[...i.renglones].sort((a, b) => a.nombre.localeCompare(b.nombre, "es")).map((r, n) => (
                          <tr key={`${r.id}-${n}`}><td>{r.nombre}</td><td className="monto">{numero.format(r.cantidad)} {UNIDAD[r.unidad ?? ""] ?? r.unidad ?? ""}</td><td className="monto">{r.correcciones || "—"}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}
      </>}
    </>
  );
}
