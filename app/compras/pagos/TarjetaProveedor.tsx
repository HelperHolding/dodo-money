import Link from "next/link";
import { fechaTexto, pesos } from "@/lib/formato";
import type { GrupoProveedor } from "@/lib/compras/agruparProveedor";

export type FilaPago = {
  id: string; nombre: string; vence_el: string; pago_programado_el: string | null; formaPrevista?: string; saldo: number;
  vencida: boolean; abonada: boolean; faltaComplemento: boolean; monedaOriginal: string | null; sucursal: string;
  documentos: { href: string; texto: string }[];
  /** Programada en una fecha que ya pasó o en feriado bancario: hay que reprogramarla. */
  revisarProgramacion?: string;
};

/** Un proveedor, sus facturas de esta razón social y un solo botón: Pagar. */
export function TarjetaProveedor({ grupo, empresa, edita, conPagar = true }: { grupo: GrupoProveedor<FilaPago>; empresa: string; hoy: string; edita: boolean; conPagar?: boolean }) {
  return (
    <section className="pagos-proveedor" aria-label={`Facturas de ${grupo.proveedor}`}>
      <header className="pagos-proveedor-encabezado">
        <h3>{grupo.proveedor}</h3>
        <span>{grupo.facturas.length} {grupo.facturas.length === 1 ? "factura" : "facturas"}</span>
        <strong>{pesos(grupo.total)}</strong>
        {edita && conPagar && <Link className="boton boton-compacto" href={`/compras/pagos/nuevo?proveedor=${grupo.clave}&empresa=${encodeURIComponent(empresa)}`}>Pagar</Link>}
      </header>
      <ul className="pagos-renglones">
        {grupo.facturas.map((f) => (
          <li key={f.id} className="pagos-renglon" data-alerta={f.vencida ? "si" : undefined}>
            <Link className="pagos-renglon-folio" href={`/compras/facturas/${f.id}`}>{f.nombre}</Link>
            <span className="pagos-renglon-fechas">
              {f.sucursal} · vence {fechaTexto(f.vence_el)}
              {f.pago_programado_el && <> · programada {fechaTexto(f.pago_programado_el)}{f.formaPrevista ? ` · ${f.formaPrevista}` : ""}</>}
            </span>
            <span className="pagos-renglon-estados">
              {f.vencida && <span className="insignia" data-tono="peligro">Vencida</span>}
              {f.revisarProgramacion && <Link className="insignia" data-tono="aviso" href="/compras/pagos/programar#revisar">{f.revisarProgramacion} · reprogramar</Link>}
              {f.abonada && <span className="insignia" data-tono="info">Abonada</span>}
              {f.faltaComplemento && <span className="insignia" data-tono="aviso">Falta complemento</span>}
              {f.monedaOriginal && <span className="insignia" data-tono="info">{f.monedaOriginal}</span>}
              {f.documentos.map((d) => <a key={d.href} className="insignia" href={d.href} target="_blank" rel="noreferrer">{d.texto}</a>)}
            </span>
            <strong className="pagos-renglon-monto">{pesos(f.saldo)}</strong>
          </li>
        ))}
      </ul>
    </section>
  );
}
