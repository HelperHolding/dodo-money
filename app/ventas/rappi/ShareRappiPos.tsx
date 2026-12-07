import { Dona } from "@/components/Dona";
import { pesosRedondos, porcentaje } from "@/lib/formato";
import type { ShareRappiPos as Share } from "@/lib/ventas/shareRappi";

/** Share de Rappi contra POS del periodo: el % total y dos donas (Rappi vs POS; POS, full service y Turbo). */
export function ShareRappiPos({ share }: { share: Share }) {
  const total = share.rappi + share.pos;
  const parte = (n: number) => `${pesosRedondos(n)} · ${porcentaje(total ? n / total : null)}`;
  return (
    <section className="seccion rappi-share" aria-label="Share de Rappi contra POS">
      <div className="indicador rappi-share-kpi">
        <span className="indicador-etiqueta">Share Rappi vs POS</span>
        <strong className="indicador-valor">{porcentaje(share.share)}</strong>
        <span className="indicador-detalle">Rappi {pesosRedondos(share.rappi)} · POS {pesosRedondos(share.pos)}</span>
        <span className="indicador-detalle">Rappi entre Rappi + POS, con IVA. POS es la venta de Dodo IS sin el agregador.</span>
      </div>
      <Dona titulo="Rappi contra POS" destacar="rappi" partes={[
        { clave: "rappi", etiqueta: "Rappi", valor: share.rappi, detalle: parte(share.rappi) },
        { clave: "pos", etiqueta: "POS", valor: share.pos, detalle: parte(share.pos) },
      ]} />
      <Dona titulo="POS, Rappi full service y Turbo" destacar="rappi-full" partes={[
        { clave: "rappi-full", etiqueta: "Full service", valor: share.full, detalle: parte(share.full) },
        { clave: "rappi-turbo", etiqueta: "Turbo", valor: share.turbo, detalle: parte(share.turbo) },
        { clave: "pos", etiqueta: "POS", valor: share.pos, detalle: parte(share.pos) },
      ]} />
    </section>
  );
}
