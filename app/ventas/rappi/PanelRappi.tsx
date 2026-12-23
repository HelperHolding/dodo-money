import { BarraApilada } from "@/components/BarraApilada";
import { ConInfo } from "@/components/ConInfo";
import { TarjetaDetalle } from "@/components/TarjetaDetalle";
import { pesos, pesosRedondos } from "@/lib/formato";
import { resumenPanelRappi, type RappiGuardada } from "@/lib/ventas/rappi";

/** Descuentos de Rappi (Ventas → Delivery con el filtro Rappi o Turbo): de la venta bruta al subtotal, descuento Rappi y a facturar. */
export function DescuentosRappi({ ordenes }: { ordenes: RappiGuardada[] }) {
  const r = resumenPanelRappi(ordenes);
  const facturar = Math.round((r.total - r.descuentoRappi) * 100) / 100;
  return (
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
