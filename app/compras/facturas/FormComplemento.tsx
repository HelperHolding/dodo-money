"use client";

import { useActionState } from "react";
import type { ResultadoComplemento } from "../pagos/complementos";
import { subirComplementoFactura, subirPdfDeComplemento } from "../pagos/acciones";

const Resultado = ({ r }: { r: ResultadoComplemento | null }) =>
  r && <p role={r.ok ? "status" : "alert"} className={`aviso ${r.ok ? "aviso-ok" : "aviso-error"}`}>{r.texto}</p>;

export function FormComplemento({ facturaId }: { facturaId: string }) {
  const [estado, enviar, pendiente] = useActionState<ResultadoComplemento | null, FormData>(subirComplementoFactura, null);
  return (
    <form action={enviar} className="formulario">
      <h3>Subir complemento de pago</h3>
      <input type="hidden" name="factura_id" value={facturaId} />
      <div className="campo"><label htmlFor="complemento_xml">XML del complemento</label><input id="complemento_xml" name="xml" type="file" accept=".xml" required /></div>
      <div className="campo"><label htmlFor="complemento_pdf">PDF (opcional)</label><input id="complemento_pdf" name="pdf" type="file" accept=".pdf" /><small>Hasta 4 MB. También puedes agregarlo después.</small></div>
      <Resultado r={estado} />
      <button className="boton boton-secundario" type="submit" disabled={pendiente}>{pendiente ? "Subiendo…" : "Subir complemento"}</button>
    </form>
  );
}

export function FormPdfComplemento({ complementoId, tiene }: { complementoId: string; tiene: boolean }) {
  const [estado, enviar, pendiente] = useActionState<ResultadoComplemento | null, FormData>(subirPdfDeComplemento, null);
  return (
    <details><summary>{tiene ? "Cambiar PDF" : "Agregar PDF"}</summary>
      <form action={enviar} className="formulario">
        <input type="hidden" name="complemento_id" value={complementoId} />
        <input name="pdf" type="file" accept=".pdf" required aria-label="PDF del complemento" />
        <Resultado r={estado} />
        <button className="boton boton-secundario" type="submit" disabled={pendiente}>{pendiente ? "Subiendo…" : "Guardar PDF"}</button>
      </form>
    </details>
  );
}
