import Link from "next/link";
import { Aviso } from "@/components/Aviso";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { EstadoVacio } from "@/components/EstadoVacio";
import { obtenerPerfil } from "@/lib/contexto";
import { fechaTexto, pesos } from "@/lib/formato";
import { nombreFactura } from "@/lib/compras/facturas";
import { ESTADOS, FORMAS, leerFiltrosPagos, queryPagos, type FiltrosPagos, type PaginaPagos } from "@/lib/compras/pagosRealizados";
import { NOMBRE_FORMA_PAGO } from "@/lib/compras/proveedores";
import { leerRazonesSociales } from "@/lib/compras/razonesSociales";
import { puedeEditarCompras } from "@/lib/roles";

const POR_PAGINA = 50, RUTA = "/compras/pagos/realizados";

export default async function PagosRealizados({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const consulta = await searchParams, f = leerFiltrosPagos(consulta), { pagina, ...filtros } = f;
  const { supabase, perfil } = await obtenerPerfil();
  const alReves = !!f.desde && !!f.hasta && f.desde > f.hasta;
  const [r, proveedores, razones] = await Promise.all([
    alReves ? Promise.resolve({ data: null, error: null }) : supabase.rpc("buscar_pagos", { p_filtros: filtros, p_pagina: pagina }),
    supabase.from("proveedores").select("id, razon_social, nombre_comercial").order("razon_social").returns<{ id: string; razon_social: string; nombre_comercial: string | null }[]>(),
    leerRazonesSociales(supabase),
  ]);
  if (r.error) console.error("Pagos realizados", r.error);
  if (proveedores.error) console.error("Pagos realizados: proveedores", proveedores.error);
  const d = r.data as PaginaPagos | null, paginas = d ? Math.max(1, Math.ceil(d.total / POR_PAGINA)) : 1, filtrada = Object.values(filtros).some(Boolean);
  const url = (c: Partial<FiltrosPagos>) => { const s = queryPagos(f, c); return s ? `${RUTA}?${s}` : RUTA; };
  return <>
    <EncabezadoPagina titulo="Pagos realizados" descripcion="Todo lo pagado a proveedores, de cualquier mes."
      acciones={puedeEditarCompras(perfil.rol) && <Link className="boton" href="/compras/pagos/nuevo">Registrar pago</Link>} />
    <Aviso error={alReves ? "La fecha inicial debe ser anterior a la final." : r.error ? "No se pudieron consultar los pagos. Recarga la página." : undefined} />
    <Aviso error={proveedores.error ? "No se pudo cargar la lista de proveedores: el filtro de proveedor está incompleto. Recarga la página." : undefined} />
    {/* key: al navegar a otros filtros los campos toman los valores nuevos. */}
    <form key={queryPagos(f)} className="barra-filtros pagos-filtros" role="search">
      <label className="campo">Buscar<input type="search" name="q" defaultValue={f.q} maxLength={100} placeholder="Proveedor, referencia, folio o monto" /></label>
      <label className="campo">Desde<input type="date" name="desde" defaultValue={f.desde} /></label>
      <label className="campo">Hasta<input type="date" name="hasta" defaultValue={f.hasta} /></label>
      <label className="campo">Proveedor<select name="proveedor" defaultValue={f.proveedor}><option value="">Todos</option>
        {proveedores.error && f.proveedor && <option value={f.proveedor}>Proveedor elegido</option>}
        {(proveedores.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.nombre_comercial ?? p.razon_social}</option>)}</select></label>
      <label className="campo">Razón social<select name="empresa" defaultValue={f.empresa}><option value="">Todas</option>{razones.map((e) => <option key={e.rfc} value={e.rfc}>{e.razon_social}</option>)}</select></label>
      <label className="campo">Forma<select name="forma" defaultValue={f.forma}><option value="">Todas</option>{FORMAS.map((x) => <option key={x} value={x}>{NOMBRE_FORMA_PAGO[x]}</option>)}</select></label>
      <label className="campo">Estado<select name="estado" defaultValue={f.estado}>{Object.entries(ESTADOS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
      <button className="boton boton-secundario boton-compacto" type="submit">Filtrar</button>
      {filtrada && <Link href={RUTA}>Quitar filtros</Link>}
    </form>
    {d && <section className="seccion">
      <p className="saldo-nota"><strong>{pesos(d.suma)}</strong> · {`${d.total} ${d.total === 1 ? "pago" : "pagos"}`} · los anulados no suman</p>
      {!d.filas.length ? <EstadoVacio icono="bandeja" titulo={filtrada ? "No hay pagos con estos filtros" : "No hay pagos registrados"} descripcion={filtrada ? "Cambia las fechas o el texto de búsqueda." : "Aparecen al registrar un pago."} />
        : <ul className="pagos-renglones">{d.filas.map((p) => <li key={p.id} className="pagos-renglon pagos-renglon-pago" data-alerta={p.anulado ? "si" : undefined}>
          <span className="pagos-renglon-folio" title={p.proveedor}>{p.proveedor}</span>
          <span className="pagos-renglon-fechas">{fechaTexto(p.fecha)}{p.referencia && <> · ref. {p.referencia}</>}
            {p.facturas.map((x) => <span key={x.id}> · <Link href={`/compras/facturas/${x.id}`}>{nombreFactura(x)}</Link></span>)}</span>
          <span className="pagos-renglon-estados"><span className="insignia">{NOMBRE_FORMA_PAGO[p.forma]}</span>
            {p.disponible > 0 && <span className="insignia">{`A favor ${pesos(p.disponible)}`}</span>}
            {p.emparejado !== null && <span className="insignia">{p.emparejado ? "Emparejado" : "Sin emparejar"}</span>}
            {p.anulado && <span className="insignia" data-tono="peligro">Anulado</span>}</span>
          <strong className="pagos-renglon-monto"><Link href={`/compras/pagos/${p.id}`}>{pesos(p.monto)}</Link></strong>
          <span className="pagos-renglon-accion" />
        </li>)}</ul>}
      {paginas > 1 && <nav className="acciones" aria-label="Páginas">
        {d.pagina > 1 && <Link href={url({ pagina: d.pagina - 1 })}>← Anterior</Link>}<span>{`Página ${d.pagina} de ${paginas}`}</span>
        {d.pagina < paginas && <Link href={url({ pagina: d.pagina + 1 })}>Siguiente →</Link>}</nav>}
    </section>}
  </>;
}
