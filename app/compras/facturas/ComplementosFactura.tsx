import Link from "next/link";
import { fechaTexto, pesos } from "@/lib/formato";
import { fechaAmparo, nombreFormaSat, type Amparo, type estadoComplemento, type revisarComplementos } from "@/lib/compras/complementos";
import { FormComplemento, FormPdfComplemento } from "./FormComplemento";

export type AmparoConLigas = Amparo & { urlXml: string | null; urlPdf: string | null };

/** Complementos de pago de una factura PPD (HD-28). `amparos` es null si no se pudieron leer. */
export function ComplementosFactura({ factura, amparos, estado, revision, edita, puedeSubir }: {
  factura: { id: string; proveedor_id: string; rfc_receptor: string; moneda: string };
  amparos: AmparoConLigas[] | null; estado: ReturnType<typeof estadoComplemento>; revision: ReturnType<typeof revisarComplementos>; edita: boolean; puedeSubir: boolean;
}) {
  if (!amparos) return <section className="seccion"><h2>Complementos de pago</h2><p className="aviso aviso-error" role="alert">No se pudieron consultar los complementos de pago. Recarga la página.</p></section>;
  // El complemento trae los importes en la moneda de la factura.
  const dinero = (n: number) => `${pesos(n)}${factura.moneda === "MXN" ? "" : ` ${factura.moneda}`}`;
  const p = revision.porRegistrar;
  return (
    <section className="seccion" id="complementos" aria-labelledby="t-complementos"><h2 id="t-complementos">Complementos de pago</h2>
      <p>{estado.tipo === "recibido" ? <span className="insignia" data-tono="exito">Recibido</span>
        : estado.tipo === "falta" ? <><span className="insignia" data-tono="aviso">Falta</span> El proveedor debe el complemento de {pesos(estado.falta)} ya pagados.</>
        : <><span className="insignia" data-tono="info">Todavía sin pagos</span> El proveedor lo emite después de cada pago.</>}</p>
      {revision.avisos.map((a) => <p key={a} className="aviso aviso-info">{a}</p>)}
      {revision.avisos.length > 0 && <p className="saldo-nota">El complemento quedó guardado. Revisa el pago registrado o pide al proveedor que sustituya el complemento.</p>}
      {edita && p && <p><Link className="boton boton-secundario" href={`/compras/pagos/nuevo?${new URLSearchParams({ proveedor: factura.proveedor_id, empresa: factura.rfc_receptor, factura: factura.id, fecha: p.fecha, monto: String(p.monto) })}`}>Registrar pago de {pesos(p.monto)}</Link></p>}
      {amparos.map((a) => (
        <article key={a.id} className="tarjeta-complemento">
          <dl className="tarjeta-datos">
            <dt>Fecha de pago</dt><dd>{fechaTexto(fechaAmparo(a))}</dd>
            <dt>Monto</dt><dd><strong>{dinero(a.monto_pagado)}</strong></dd>
            {a.parcialidad !== null && <><dt>Parcialidad</dt><dd>{a.parcialidad}</dd></>}
            {a.saldo_insoluto !== null && <><dt>Saldo insoluto</dt><dd>{dinero(a.saldo_insoluto)}</dd></>}
            {a.forma_pago && <><dt>Forma de pago</dt><dd>{nombreFormaSat(a.forma_pago)}</dd></>}
            <dt>UUID</dt><dd>{a.complemento.uuid}</dd>
          </dl>
          <div className="acciones">
            {a.urlXml && <a className="boton boton-secundario" href={a.urlXml} target="_blank" rel="noreferrer">Ver XML</a>}
            {a.urlPdf && <a className="boton boton-secundario" href={a.urlPdf} target="_blank" rel="noreferrer">Ver PDF</a>}
          </div>
          {edita && <FormPdfComplemento complementoId={a.complemento.id} tiene={!!a.complemento.pdf_ruta} />}
        </article>
      ))}
      {puedeSubir && <FormComplemento facturaId={factura.id} />}
      <p className="saldo-nota"><Link href="/compras/pagos?pestana=complementos">Ver todas las facturas sin complemento</Link></p>
    </section>
  );
}
