import Link from "next/link";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { obtenerPerfil } from "@/lib/contexto";
import { pesos } from "@/lib/formato";
import { CATEGORIAS, DIAS_ALERTA, agruparPorCategoria, cantidadTexto, porAcabarse } from "@/lib/inventario";
import { BASE } from "@/lib/ruta";
import { existenciasFiltradas, type FiltrosExistencias } from "./datos";

// Leer las existencias puede renovar el token de Dodo IS: que no se corte a la mitad.
export const maxDuration = 60;

/** Existencias actuales de insumos en Dodo IS por sucursal, en vivo (no se guardan). */
export default async function InsumosDodoIS({ searchParams }: { searchParams: Promise<FiltrosExistencias> }) {
  const f = await searchParams;
  const { supabase, perfil } = await obtenerPerfil();
  const acciones = <>
    <Link className="boton boton-secundario" href="/inventario/conteos">Conteos</Link>
    <Link className="boton boton-secundario" href="/inventario/uniformes">Uniformes</Link>
  </>;
  const encabezado = (extra?: React.ReactNode) => <EncabezadoPagina titulo="Insumos Dodo IS" info={`Existencias actuales que calcula Dodo IS para cada sucursal. "Estimado" significa que aún no lo confirma una revisión de inventario. Se marcan los insumos que alcanzan para ${DIAS_ALERTA} días o menos.`} acciones={<>{extra}{acciones}</>} />;

  let datos: Awaited<ReturnType<typeof existenciasFiltradas>>;
  try {
    datos = await existenciasFiltradas(supabase, perfil.sucursal_id, f);
  } catch (e) {
    return <>{encabezado()}<p className="aviso aviso-error" role="alert">No se pudieron leer las existencias de Dodo IS: {(e as Error).message} Si persiste, revisa la conexión en Ventas → Dodo IS.</p></>;
  }
  const { sucursales, elegida, existencias, lista } = datos;
  if (!sucursales.length) return <>{encabezado()}<p className="vacio">No hay sucursales ligadas a Dodo IS. Lígalas en Ventas → Dodo IS.</p></>;

  const nombreSucursal = new Map(sucursales.map((s) => [s.id, s.nombre]));
  const grupos = agruparPorCategoria(lista);
  const valor = lista.reduce((s, e) => s + e.valor, 0), alertas = lista.filter(porAcabarse).length;
  const estimados = lista.filter((e) => !e.confirmado).length;
  const calculado = existencias.map((e) => e.calculado).sort().at(-1);
  const csv = `${BASE}/inventario/descargar?${new URLSearchParams({ tipo: "existencias", formato: "csv", sucursal: elegida || "todas",
    ...(f.categoria ? { categoria: f.categoria } : {}), ...(f.q ? { q: f.q } : {}), ...(f.alerta ? { alerta: f.alerta } : {}) })}`;

  return (
    <>
      {encabezado(<a className="boton" href={csv} download>Descargar CSV</a>)}
      <form method="get" className="rejilla">
        <label className="campo">Sucursal
          <select name="sucursal" defaultValue={elegida || "todas"}>
            {sucursales.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
            {sucursales.length > 1 && <option value="todas">Todas</option>}
          </select>
        </label>
        <label className="campo">Categoría
          <select name="categoria" defaultValue={f.categoria ?? ""}>
            <option value="">Todas</option>
            {Object.entries(CATEGORIAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="campo">Buscar<input name="q" defaultValue={f.q ?? ""} placeholder="Nombre del insumo" /></label>
        <label className="campo">Mostrar
          <select name="alerta" defaultValue={f.alerta ?? ""}>
            <option value="">Todos</option>
            <option value="1">Solo por acabarse</option>
          </select>
        </label>
        <button className="boton" style={{ alignSelf: "end" }}>Filtrar</button>
      </form>

      <section className="seccion">
        <p><strong>{lista.length} insumos</strong> · Valor en almacén: {pesos(valor)} · {alertas} por acabarse · {estimados} estimados</p>
        {calculado && <small>Calculado por Dodo IS: {calculado.replace("T", " ")} (hora de la sucursal). El CSV sale con estos mismos filtros.</small>}
      </section>

      {!grupos.length && <p className="vacio">No hay insumos con estos filtros.</p>}
      {grupos.map((g) => (
        <section className="seccion" key={g.categoria}>
          <h2>{g.nombre} <small>· {g.items.length} · {pesos(g.valor)}</small></h2>
          <ul className="lista-filas" style={{ "--columnas": 3 } as React.CSSProperties}>
            {g.items.map((e) => (
              <li key={`${e.sucursalId}-${e.insumoId}`} className="fila" data-alerta={porAcabarse(e) ? "si" : undefined}>
                <div className="fila-nombre">
                  <strong>{e.nombre}</strong>
                  <small>{elegida ? "" : `${nombreSucursal.get(e.sucursalId)} · `}{e.confirmado ? "Confirmado por revisión" : "Estimado"}</small>
                </div>
                <div className="fila-datos">
                  <span>Existencia {cantidadTexto(e.cantidad, e.unidad)}</span>
                  <span>Valor {pesos(e.valor)}</span>
                  <span>{e.consumoDia > 0 ? `Alcanza ${e.dias} ${e.dias === 1 ? "día" : "días"} · usa ${cantidadTexto(e.consumoDia, e.unidad)}/día` : "Sin consumo reciente"}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
