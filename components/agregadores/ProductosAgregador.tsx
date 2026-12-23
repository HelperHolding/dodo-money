"use client";
import { Fragment, useState } from "react";
import { ConInfo } from "@/components/ConInfo";
import { pesos, porcentaje } from "@/lib/formato";
import type { ProductoAgregador } from "@/lib/ventas/agregador";

const normal = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Productos de los pedidos que suman, como «Productos» del portal Rappi de The Coffee: unidades, tienda y venta con su
 * barra; al abrir un producto se ven las opciones que eligieron los clientes (tamaño, orilla, dip…) y cuántas veces.
 */
export function ProductosAgregador({ id, titulo, productos, info, limite }: {
  id: string; titulo: string; productos: readonly ProductoAgregador[]; info: string; limite?: number;
}) {
  const [q, setQ] = useState(""), [abierto, setAbierto] = useState<string | null>(null), [todos, setTodos] = useState(!limite);
  const filtrados = productos.filter((p) => !q.trim() || normal(q).trim().split(/\s+/).every((w) => normal([p.nombre, ...p.opciones.map((o) => o.nombre)].join(" ")).includes(w)));
  const lista = todos ? filtrados : filtrados.slice(0, limite);
  const mayor = Math.max(1, ...productos.map((p) => p.venta)), total = productos.reduce((n, p) => n + p.venta, 0);
  const tiendas = [...new Set(productos.flatMap((p) => Object.keys(p.porTienda)))].sort();
  return (
    <section className="seccion productos-agregador" aria-labelledby={id}>
      <div className="seccion-cabecera detalle-cabecera">
        <span className="plegable-titulo"><h2 id={id}>{titulo}</h2></span>
        <span className="plegable-resumen" role="status">{filtrados.length} productos · {filtrados.reduce((n, p) => n + p.unidades, 0).toLocaleString("es-MX")} unidades</span>
      </div>
      <ConInfo titulo={titulo} etiqueta="Cómo leer esto">{info}</ConInfo>
      {productos.length > 0 && (
        <div className="rappi-filtros">
          <label className="campo">Buscar producto u opción<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Escribe para buscar…" /></label>
        </div>
      )}
      {!productos.length ? <p className="vacio">Sin pedidos sumados en este periodo.</p> : !filtrados.length ? <p className="vacio">Ningún producto coincide.</p> : (
        <div className="tabla-contenedor">
          <table className="tabla tabla-productos-agregador">
            <caption className="solo-lector">{titulo}, de mayor a menor venta</caption>
            <thead><tr><th scope="col">Producto</th><th scope="col" className="monto">Unidades</th>{tiendas.length > 1 && <th scope="col">Tienda</th>}<th scope="col" className="monto">Venta</th></tr></thead>
            <tbody>
              {lista.map((p) => {
                const abre = abierto === p.clave;
                return (
                  <Fragment key={p.clave}>
                    <tr>
                      <td>
                        {p.opciones.length ? (
                          <button type="button" className="producto-abrir" aria-expanded={abre} onClick={() => setAbierto(abre ? null : p.clave)}>
                            <span aria-hidden="true">{abre ? "▾" : "▸"}</span> {p.nombre}
                          </button>
                        ) : <span className="producto-sin-opciones">{p.nombre}</span>}
                        <small className="producto-pedidos">{p.pedidos} {p.pedidos === 1 ? "pedido" : "pedidos"}</small>
                      </td>
                      <td className="monto">{p.unidades.toLocaleString("es-MX")}</td>
                      {tiendas.length > 1 && <td><span className="pedido-insignias">{tiendas.filter((t) => p.porTienda[t]).map((t) => <span key={t} className="insignia">{t} {p.porTienda[t]}</span>)}</span></td>}
                      <td className="monto">
                        <span className="producto-venta">
                          <span className="producto-barra" aria-hidden="true"><span style={{ width: `${(p.venta / mayor) * 100}%` }} /></span>
                          <span>{pesos(p.venta)}<small> · {porcentaje(total ? p.venta / total : null)}</small></span>
                        </span>
                      </td>
                    </tr>
                    {abre && (
                      <tr className="producto-opciones">
                        <td colSpan={tiendas.length > 1 ? 4 : 3}>
                          <p className="saldo-nota">Opciones que eligieron los clientes, en {p.unidades.toLocaleString("es-MX")} unidades:</p>
                          <p className="pedido-opciones">{p.opciones.map((o, i) => <span key={o.nombre} data-serie={(i % 4) + 1}>{o.nombre} · {o.veces.toLocaleString("es-MX")}</span>)}</p>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {limite && filtrados.length > limite && (
        <div className="pedidos-mas">
          <span>{lista.length} de {filtrados.length} productos</span>
          <button type="button" className="boton boton-secundario" onClick={() => setTodos(!todos)}>{todos ? `Ver solo los ${limite} primeros` : "Ver todos"}</button>
        </div>
      )}
    </section>
  );
}
