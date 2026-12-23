import { Fragment } from "react";
import Link from "next/link";
import { BotonEnviar } from "@/components/BotonEnviar";
import { fechaTexto, pesos } from "@/lib/formato";
import { nombreFactura } from "@/lib/compras/facturas";
import { quitarSaldo } from "./acciones";
import type { AplicacionHecha } from "./datos";

/** `mira="origen"`: desde el saldo, se enlaza cada factura. `mira="factura"`: desde la factura, el pago de donde salió. */
export function AplicacionesSaldo({ filas, edita, volver, mira }: { filas: AplicacionHecha[] | null; edita: boolean; volver: string; mira: "factura" | "origen" }) {
  if (!filas) return <p className="aviso aviso-error" role="alert">No se pudo consultar el saldo a favor aplicado. Recarga la página.</p>;
  if (!filas.length) return null;
  return <dl className="tarjeta-datos">{filas.map((a) => {
    const folio = nombreFactura(a.factura);
    return <Fragment key={a.id}>
      <dt>{fechaTexto(a.fecha)}</dt>
      <dd>
        <span>{pesos(a.monto)} de saldo a favor</span>
        {a.creador && <span>por {a.creador}</span>}
        {mira === "origen" ? <Link href={`/compras/facturas/${a.factura.id}`}>{folio}</Link> : a.pago_id ? <Link href={`/compras/pagos/${a.pago_id}`}>Ver pago</Link> : <span>Saldo reconocido</span>}
        {a.quitada_en ? <span>{`quitada: ${a.motivo_quitar ?? ""}${a.quitador ? ` · ${a.quitador}` : ""}`}</span>
          : edita && <details>
            <summary aria-label={`Quitar ${pesos(a.monto)} aplicados a ${folio}`}>Quitar</summary>
            <form action={quitarSaldo} className="formulario">
              <input type="hidden" name="id" value={a.id} /><input type="hidden" name="volver_a" value={volver} />
              <label className="campo">Motivo para quitar<input name="motivo" required minLength={5} maxLength={1000} /></label>
              <BotonEnviar className="boton boton-alerta" confirmar={`¿Quitar ${pesos(a.monto)} de ${folio}? La factura vuelve a deber ese monto.`}>Quitar saldo</BotonEnviar>
            </form>
          </details>}
      </dd>
    </Fragment>;
  })}</dl>;
}

/** Lo que vuelve a quedar por pagar al anular un pago. `null` en cualquiera de las listas: no se pudo leer y no se enumera a medias. */
export function AvisoAnulacion({ directas, saldo }: { directas: AplicacionHecha["factura"][] | null; saldo: AplicacionHecha[] | null }) {
  if (!directas || !saldo) return <p className="aviso aviso-error" role="alert">No se pudo consultar qué facturas vuelven a quedar por pagar. Recarga la página antes de anular.</p>;
  const facturas = [...directas, ...saldo.filter((a) => !a.quitada_en).map((a) => a.factura)];
  const folios = [...new Map(facturas.map((f) => [f.id, nombreFactura(f)])).values()];
  return folios.length ? <p className="aviso">{`Estas facturas vuelven a quedar por pagar: ${folios.join(", ")}.`}</p> : null;
}
