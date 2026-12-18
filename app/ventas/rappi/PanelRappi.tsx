import type { ReactNode } from "react";
import { BarraApilada } from "@/components/BarraApilada";
import { ConInfo } from "@/components/ConInfo";
import { TarjetaDetalle } from "@/components/TarjetaDetalle";
import { PanelAgregador } from "@/components/agregadores/PanelAgregador";
import { pesos, pesosRedondos, porcentaje } from "@/lib/formato";
import { desdeRappi } from "@/lib/ventas/agregador";
import type { Periodo } from "@/lib/ventas/calculos";
import { resumenPanelRappi, type DiaTienda, type RappiGuardada } from "@/lib/ventas/rappi";

/**
 * Tablero de Rappi en vivo sobre el tablero común de agregadores (components/agregadores/PanelAgregador): subtotal,
 * órdenes, ticket y venta bruta contra el periodo anterior, gráficas y, como tarjeta propia, los descuentos. Suma las
 * órdenes del portal y los pedidos de agregador de Dodo IS (días en que Dodo IS es la fuente).
 */
export function PanelRappi({ ordenes, dodo = [], turbo = [], periodo, hoy, diario, share, comparar, cuarto }: {
  ordenes: RappiGuardada[]; dodo?: RappiGuardada[]; turbo?: DiaTienda[]; periodo: Periodo; hoy: string;
  diario: { venta: Record<string, number>; ordenes: Record<string, number> }; share?: ReactNode; comparar?: boolean; cuarto?: ReactNode;
}) {
  const venta = [...ordenes, ...dodo];
  const r = resumenPanelRappi(venta), portal = resumenPanelRappi(ordenes);
  const facturar = Math.round((r.total - r.descuentoRappi) * 100) / 100;
  return (
    <PanelAgregador pedidos={venta.map(desdeRappi)} turbo={turbo} periodo={periodo} hoy={hoy} diario={diario} share={share} comparar={comparar}
      estados={["Finalizado", "Cancelado", "Con reclamo"]}
      textos={{
        nombre: "Rappi", pedido: ["orden", "órdenes"], base: "Subtotal",
        venta: dodo.length ? "Venta Rappi" : "Subtotal restaurante",
        notaVenta: dodo.length ? "Portal: después del descuento restaurante; días en Dodo IS: lo capturado (lo que paga el cliente) · con IVA." : "Después del descuento restaurante · con IVA.",
        notaPedidos: dodo.length ? `${dodo.length} pedidos de agregador de Dodo IS; ${portal.enDodo} órdenes del portal de esos días quedan solo para cotejo.` : `${portal.enDodo} finalizadas incluidas en Dodo IS, excluidas de estos importes.`,
        notaTicket: "Subtotal entre órdenes, después del descuento restaurante.",
        notaPorDia: "Órdenes finalizadas del portal y, en los días en que operación captura Rappi en Dodo IS, los pedidos de agregador de Dodo IS. La hora de Dodo IS es la de captura, que puede ir por tandas.",
        notaEstado: "Incluye las que ya están en Dodo IS. Canceladas y con reclamo no suman a los indicadores de ventas.",
      }}
      cuarto={cuarto ?? (
        <div className="indicador">
          <span className="indicador-etiqueta">Venta bruta sin descuentos</span>
          <strong className="indicador-valor">{pesosRedondos(r.bruto)}</strong>
          <span className="indicador-cambio">{porcentaje(r.bruto ? r.descuentoRestaurante / r.bruto : null)} de descuento restaurante</span>
          <span className="indicador-detalle">Importe de productos antes de cualquier descuento · con IVA</span>
        </div>
      )}
      extra={
        <TarjetaDetalle id="r-descuentos" titulo="Descuentos" resumen={pesosRedondos(r.descuentoRestaurante)}>
          <BarraApilada titulo="De la venta bruta al subtotal" partes={[
            { clave: "subtotal", etiqueta: "Subtotal restaurante", valor: r.total, detalle: pesos(r.total), serie: 1 },
            { clave: "descuento", etiqueta: "Descuento restaurante", valor: r.descuentoRestaurante, detalle: pesos(r.descuentoRestaurante), serie: "base" },
          ]} />
          <dl className="mini-cifras rappi-perdidas">
            <div>
              <dt>Descuento Rappi</dt>
              <dd>{pesos(r.descuentoRappi)}</dd>
              <dd className="mini-nota">Se conserva por separado; no resta al subtotal restaurante</dd>
            </div>
            <div>
              <dt>A facturar</dt>
              <dd>{pesos(facturar)}</dd>
              <dd className="mini-nota">Subtotal restaurante menos el descuento Rappi</dd>
            </div>
          </dl>
          <ConInfo titulo="Importes de Rappi" etiqueta="Cómo leer esto">Los importes corresponden a órdenes finalizadas marcadas para sumar desde Rappi, dentro del periodo y sucursal seleccionados. La venta bruta incluye IVA y no representa el depósito recibido.</ConInfo>
        </TarjetaDetalle>
      } />
  );
}

/** Top 5 por unidades de las órdenes sumadas, con opciones y variantes separadas; va junto al ranking de unidades. */
export function MasVendidosRappi({ productos }: { productos: ReturnType<typeof resumenPanelRappi>["productos"] }) {
  return (
    <section className="seccion" aria-labelledby="r-opciones">
      <div className="seccion-cabecera">
        <h2 id="r-opciones">Productos más vendidos</h2>
        <ConInfo titulo="Productos más vendidos" etiqueta="Cómo leer esto">Top 5 por unidades en las órdenes sumadas; opciones y variantes separadas.</ConInfo>
      </div>
      {productos.length ? (
        <ol className="ranking rappi-ranking" aria-label="Productos más vendidos">
          {productos.map((p, i) => (
            <li key={p.nombre}>
              <span className="ranking-lugar" data-podio={i < 3 ? "si" : undefined}>{i + 1}</span>
              <div className="ranking-cuerpo">
                <p className="ranking-linea"><strong>{p.nombre}</strong><span className="ranking-importe">{p.cantidad} uds.</span></p>
                <span className="ranking-barra" aria-hidden="true"><span style={{ width: `${(p.cantidad / productos[0].cantidad) * 100}%` }} /></span>
                <p className="ranking-linea ranking-detalle"><span>{pesos(p.importe)}</span></p>
              </div>
            </li>
          ))}
        </ol>
      ) : <p className="vacio">Sin productos en órdenes sumadas.</p>}
    </section>
  );
}
