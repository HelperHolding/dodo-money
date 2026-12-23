import Link from "next/link";
import { Aviso } from "@/components/Aviso";
import { BotonEnviar } from "@/components/BotonEnviar";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { obtenerPerfil } from "@/lib/contexto";
import { fechaMX, fechaTexto, pesos } from "@/lib/formato";
import { cantidadTexto } from "@/lib/inventario";
import { ORIGEN_COSTO, fechaHoraTexto, type FilaValuada } from "@/lib/inventarioReportes";
import { puedeEditarCompras } from "@/lib/roles";
import { conteoValuado, ultimoConteo } from "../datos";
import { fijarCosto, quitarCosto } from "./acciones";

type Capturado = { dodo_insumo_id: string; vigente_desde: string; nombre: string; unidad: string; costo: number; nota: string | null; registrado_en: string; perfiles: { nombre: string } | null };
const UNIDADES = new Set(["kg", "l", "pza", "m"]);
const costoTexto = (n: number) => `$${n.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;

/**
 * Costos de insumos para valuar los conteos. Toma un conteo (el más reciente o el de ?conteo=) y muestra cada insumo con
 * su costo y de dónde sale; administración captura los que faltan o corrige los que vienen en otra unidad.
 */
export default async function Costos({ searchParams }: { searchParams: Promise<{ conteo?: string; ok?: string; error?: string; todos?: string }> }) {
  const q = await searchParams;
  const { supabase, perfil } = await obtenerPerfil();
  const edita = puedeEditarCompras(perfil.rol);
  const id = q.conteo && /^[0-9a-f]{32}$/.test(q.conteo) ? q.conteo : await ultimoConteo(supabase);
  const [c, { data: capturados, error: e1 }] = await Promise.all([
    id ? conteoValuado(supabase, id) : Promise.resolve(null),
    supabase.from("inventario_costos").select("dodo_insumo_id, vigente_desde, nombre, unidad, costo, nota, registrado_en, perfiles(nombre)")
      .order("nombre").order("vigente_desde", { ascending: false }).returns<Capturado[]>(),
  ]);
  const encabezado = <EncabezadoPagina titulo="Costos de insumos"
    info="Costo sin IVA por unidad (kg, litro, pieza o metro) con el que se valúan los conteos. Orden: lo capturado aquí; si no, el promedio de las recepciones de Dodo IS de 60 días; si no, el costo de consumo que calcula Dodo IS (masas y otros semielaborados); si no, el catálogo de costeo UC."
    acciones={<Link className="boton boton-secundario" href="/inventario/conteos">Conteos</Link>} />;
  if (e1) return <>{encabezado}<p className="aviso aviso-error" role="alert">No se pudieron consultar los costos. Revisa que la migración 20261208120000 esté aplicada.</p></>;

  const desde = c ? `${c.conteo.terminado_en.slice(0, 7)}-01` : new Date().toISOString().slice(0, 10);
  const sinCosto = c?.filas.filter((f) => f.costo === null && f.cantidad > 0) ?? [];
  const resto = c?.filas.filter((f) => !(f.costo === null && f.cantidad > 0) && (q.todos === "1" || f.cantidad > 0 || f.origen === "captura")) ?? [];

  const Fila = ({ f }: { f: FilaValuada }) => (
    <li className="fila" data-alerta={f.revisar || f.costo === null ? "si" : undefined}>
      <div className="fila-nombre">
        <strong>{f.nombre}</strong>
        <small>{cantidadTexto(f.cantidad, f.unidad)} contados{f.costo !== null ? ` · ${costoTexto(f.costo)} por ${f.unidad} · ${ORIGEN_COSTO[f.origen!]} · valor ${pesos(f.valor ?? 0)}` : " · sin costo"}{f.revisar ? " · revisar: concentra más de la mitad del valor" : ""}</small>
      </div>
      {edita && UNIDADES.has(f.unidad) && (
        <div className="fila-datos">
          <form action={fijarCosto} className="acciones">
            <input type="hidden" name="conteo" value={id ?? ""} />
            <input type="hidden" name="id" value={f.id} />
            <input type="hidden" name="nombre" value={f.nombre} />
            <input type="hidden" name="unidad" value={f.unidad} />
            <label>$ por {f.unidad} <input name="costo" inputMode="decimal" placeholder="0.00" style={{ width: "7em" }} aria-label={`Costo por ${f.unidad} de ${f.nombre}`} /></label>
            <span>o</span>
            <input name="importe" inputMode="decimal" placeholder="Importe $" style={{ width: "7em" }} aria-label={`Importe sin IVA de una compra de ${f.nombre}`} />
            <input name="cantidad" inputMode="decimal" placeholder={`Cantidad (${f.unidad})`} style={{ width: "7em" }} aria-label={`Cantidad en ${f.unidad} de esa compra`} />
            <label>Desde <input name="desde" type="date" defaultValue={desde} required /></label>
            <input name="nota" maxLength={300} placeholder="Nota (factura, proveedor…)" aria-label={`Nota del costo de ${f.nombre}`} />
            <BotonEnviar className="boton boton-secundario">Guardar</BotonEnviar>
          </form>
        </div>
      )}
    </li>
  );

  return (
    <>
      {encabezado}
      <Aviso ok={q.ok} error={q.error} />
      {!c ? <p className="vacio">No hay conteos guardados todavía.</p> : (
        <>
          <section className="seccion">
            <p>Conteo de referencia: <Link href={`/inventario/conteos/${c.conteo.id}`}>{c.sucursal} · {fechaHoraTexto(c.conteo.terminado_en)}</Link>. Para otro conteo, ábrelo desde Conteos y usa «Capturar sus costos».</p>
            {!edita && <p className="saldo-nota">Solo administración captura costos.</p>}
          </section>
          <section className="seccion">
            <h2>Sin costo · {sinCosto.length}</h2>
            {!sinCosto.length ? <p className="vacio">Todos los insumos con existencia tienen costo.</p> : (
              <ul className="lista-filas" style={{ "--columnas": 1 } as React.CSSProperties}>{sinCosto.map((f) => <Fila key={f.id} f={f} />)}</ul>
            )}
          </section>
          <section className="seccion">
            <h2>Con costo · {resto.length}</h2>
            <p><Link href={`/inventario/costos?${new URLSearchParams({ conteo: c.conteo.id, ...(q.todos === "1" ? {} : { todos: "1" }) })}`}>{q.todos === "1" ? "Ocultar los que están en cero" : "Incluir los que están en cero"}</Link></p>
            <ul className="lista-filas" style={{ "--columnas": 1 } as React.CSSProperties}>{resto.map((f) => <Fila key={f.id} f={f} />)}</ul>
          </section>
        </>
      )}
      <section className="seccion">
        <h2>Capturados</h2>
        {!capturados?.length ? <p className="vacio">Sin costos capturados.</p> : (
          <ul className="lista-filas" style={{ "--columnas": 1 } as React.CSSProperties}>
            {capturados.map((k) => (
              <li key={`${k.dodo_insumo_id}-${k.vigente_desde}`} className="fila">
                <div className="fila-nombre">
                  <strong>{k.nombre}</strong>
                  <small>{costoTexto(Number(k.costo))} por {k.unidad} desde {fechaTexto(k.vigente_desde)} · {k.perfiles ? `${k.perfiles.nombre}, ` : ""}{fechaTexto(fechaMX(k.registrado_en))}{k.nota ? ` · ${k.nota}` : ""}</small>
                </div>
                {edita && (
                  <div className="fila-datos">
                    <form action={quitarCosto}>
                      <input type="hidden" name="conteo" value={id ?? ""} />
                      <input type="hidden" name="id" value={k.dodo_insumo_id} />
                      <input type="hidden" name="desde" value={k.vigente_desde} />
                      <input type="hidden" name="nombre" value={k.nombre} />
                      <BotonEnviar className="boton boton-secundario">Quitar</BotonEnviar>
                    </form>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
