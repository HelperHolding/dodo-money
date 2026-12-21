"use client";
import { useMemo, useState } from "react";
import { BotonEnviar } from "@/components/BotonEnviar";
import { ConInfo } from "@/components/ConInfo";
import { fechaTexto, pesos } from "@/lib/formato";
import { filtrarPedidos, opcionesDe, type EstadoAgregador, type PedidoAgregador } from "@/lib/ventas/agregador";

const TONO: Record<EstadoAgregador, string> = { Finalizado: "exito", Cancelado: "peligro", "Con reclamo": "aviso" };
/** Pedidos por tanda: cada uno lleva su detalle completo (como en el portal de The Coffee). */
const PAGINA = 50;

export type AccionFuente = {
  accion: (datos: FormData) => void | Promise<void>;
  marcar: string; volver: string; confirmarMarcar: string; confirmarVolver: string;
};

/**
 * Pedidos del portal de un agregador como en el portal: una fila por pedido con cuándo, número, tienda, estado, fuente y
 * pago; el detalle (cada producto con su importe y sus opciones) y sus importes. Arriba la búsqueda por número, producto u
 * opción y, si hay varias tiendas (Rappi normal y Turbo), el filtro de tienda; se muestran de 50 en 50, el más reciente
 * primero. En celular cada pedido queda como tarjeta.
 */
export function PedidosAgregador({ id, titulo, pedidos, nombres, fuente, info, edita = false, cambiar, archivo = false, porAgregador }: {
  id: string; titulo: string; pedidos: readonly (PedidoAgregador & { agregador?: string })[]; nombres: Record<string, string>;
  /** Varios agregadores en una lista (Ventas → Delivery): nombre, insignia de fuente y acción de cada uno, por la clave del pedido. El filtro de agregador va en la página, así que no se muestra el de tienda. */
  porAgregador?: Record<string, { nombre: string; fuente: string; cambiar?: AccionFuente }>;
  /** Insignia de un pedido que suma: «Fuente Rappi». */
  fuente: string; info?: string; edita?: boolean; cambiar?: AccionFuente; archivo?: boolean;
}) {
  const [q, setQ] = useState(""), [tienda, setTienda] = useState(""), [visibles, setVisibles] = useState(PAGINA);
  const tiendas = useMemo(() => porAgregador ? [] : [...new Set(pedidos.map((p) => p.tienda).filter((t): t is string => !!t))].sort(), [pedidos, porAgregador]);
  const de = (p: { agregador?: string }) => (p.agregador && porAgregador?.[p.agregador]) || null;
  const ordenados = useMemo(() => [...pedidos].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.hora.localeCompare(a.hora)), [pedidos]);
  const lista = useMemo(() => filtrarPedidos(ordenados, { q, tienda }), [ordenados, q, tienda]);
  const sumados = lista.filter((p) => p.suma), venta = Math.round(sumados.reduce((n, p) => n + p.venta, 0) * 100) / 100;
  const filtrar = (f: () => void) => { f(); setVisibles(PAGINA); };

  return (
    <section className="seccion rappi-pedidos" aria-labelledby={id}>
      <div className="seccion-cabecera detalle-cabecera">
        <span className="plegable-titulo"><h2 id={id}>{titulo} ({pedidos.length})</h2></span>
        <span className="plegable-resumen" role="status">{q || tienda ? `${lista.length} con el filtro · ` : ""}{sumados.length} suman · {pesos(venta)}</span>
      </div>
      {info && <ConInfo titulo={titulo} etiqueta="Cómo leer esto">{info}</ConInfo>}
      {pedidos.length > 0 && (
        <div className="rappi-filtros">
          <label className="campo">Buscar producto o número<input type="search" value={q} onChange={(e) => filtrar(() => setQ(e.target.value))} placeholder="Escribe para buscar…" /></label>
          {tiendas.length > 1 && (
            <div className="segmentos" role="group" aria-label="Tienda">
              <button type="button" aria-pressed={!tienda} onClick={() => filtrar(() => setTienda(""))}>Todas</button>
              {tiendas.map((t) => <button key={t} type="button" aria-pressed={tienda === t} onClick={() => filtrar(() => setTienda(t))}>{t}</button>)}
            </div>
          )}
          {(q || tienda) && <button type="button" className="boton boton-secundario" onClick={() => filtrar(() => { setQ(""); setTienda(""); })}>Limpiar filtros</button>}
        </div>
      )}
      {!pedidos.length ? <p className="vacio">No llegaron pedidos del portal en este periodo.</p> : !lista.length ? <p className="vacio">Ningún pedido coincide con la búsqueda.</p> : (
        <>
          <div className="tabla-contenedor">
            <table className="tabla">
              <caption className="solo-lector">{titulo}, del más reciente al más antiguo</caption>
              <thead><tr><th scope="col">Pedido</th><th scope="col">Detalle</th><th scope="col">Importes</th></tr></thead>
              <tbody>
                {lista.slice(0, visibles).map((p) => { const ag = de(p), accion = ag ? ag.cambiar : cambiar; return (
                  <tr key={`${p.agregador ?? ""}:${p.id}`}>
                    <td>
                      <div className="pedido-orden">
                        <strong>{fechaTexto(p.fecha)} · {p.hora}</strong>
                        <small>#{p.folio} · {nombres[p.sucursal_id] ?? p.sucursal_id}</small>
                        <span className="pedido-insignias">
                          <span className="insignia insignia-punto" data-tono={TONO[p.estado]}>{p.estado}</span>
                          {ag && <span className="insignia">{ag.nombre}</span>}
                          {tiendas.length > 1 && p.tienda && <span className="insignia">{p.tienda}</span>}
                          {p.estado === "Finalizado" && <span className="insignia" data-tono={p.suma ? "marca" : undefined}>{p.suma ? ag?.fuente ?? fuente : "Incluido en Dodo IS"}</span>}
                        </span>
                        {p.pago && <small>{p.pago}</small>}
                        {edita && accion && p.estado === "Finalizado" && (
                          <form action={accion.accion}>
                            <input type="hidden" name="id" value={p.id} /><input type="hidden" name="sumar" value={p.suma ? "no" : "si"} />
                            {/* El texto es la acción, no el estado: el estado ya lo dice la insignia de arriba. */}
                            <BotonEnviar className="boton boton-secundario boton-compacto" confirmar={p.suma ? accion.confirmarMarcar : accion.confirmarVolver}>{p.suma ? accion.marcar : accion.volver}</BotonEnviar>
                          </form>
                        )}
                      </div>
                    </td>
                    <td>
                      {!p.lineas.length ? <span className="vacio">Sin detalle de productos</span> : (
                        <ul className="pedido-lineas">
                          {p.lineas.map((l) => (
                            <li key={l.linea}>
                              <span><span className="pedido-cantidad">{l.cantidad}×</span> {l.nombre}</span>
                              <span className="monto">{pesos(l.importe)}</span>
                              {l.opciones && <span className="pedido-opciones">{opcionesDe(l.opciones).map((x, i) => <span key={i} data-serie={(i % 4) + 1}>{x}</span>)}</span>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td>
                      <dl className="pedido-totales">
                        {p.importes.map((i) => (
                          <div key={i.etiqueta} className={i.total ? "pedido-total" : undefined}><dt>{i.etiqueta}</dt><dd>{i.signo === "-" ? "−" : i.signo === "+" ? "+" : ""}{pesos(i.valor)}</dd></div>
                        ))}
                      </dl>
                      {archivo && p.archivo && <small className="pedido-archivo" title={p.archivo}>{p.archivo}</small>}
                    </td>
                  </tr>
                ); })}
              </tbody>
            </table>
          </div>
          {lista.length > visibles && (
            <div className="pedidos-mas">
              <span>{visibles.toLocaleString("es-MX")} de {lista.length.toLocaleString("es-MX")} pedidos</span>
              <button type="button" className="boton boton-secundario" onClick={() => setVisibles((v) => v + PAGINA)}>Mostrar {Math.min(PAGINA, lista.length - visibles)} más</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
