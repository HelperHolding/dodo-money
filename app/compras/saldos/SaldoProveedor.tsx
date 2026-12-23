import { randomUUID } from "node:crypto";
import Link from "next/link";
import { BotonEnviar } from "@/components/BotonEnviar";
import { crearClienteServidor } from "@/lib/supabase/server";
import { fechaTexto, hoyCalendarioMX, pesos } from "@/lib/formato";
import { nombreSaldo } from "@/lib/compras/saldos";
import { leerRazonesSociales } from "@/lib/compras/razonesSociales";
import { BUCKET } from "../comprobante";
import { anularReconocido, registrarReconocido } from "./acciones";
import { AplicacionesSaldo } from "./AplicacionesSaldo";
import { leerAplicaciones, leerSaldos } from "./datos";

/** Saldo a favor en la ficha del proveedor, por razón social. */
export async function SaldoProveedor({ id, edita }: { id: string; edita: boolean }) {
  const supabase = await crearClienteServidor(), ruta = `/compras/proveedores/${id}`, hoy = hoyCalendarioMX();
  const [saldos, razones, documentos] = await Promise.all([
    leerSaldos(supabase, { proveedor: id }),
    leerRazonesSociales(supabase).catch((e) => { console.error("Saldo a favor: razones sociales", e); return null; }),
    supabase.from("proveedor_saldos").select("id,documento_ruta").eq("proveedor_id", id).is("anulado_en", null).returns<{ id: string; documento_ruta: string }[]>(),
  ]);
  if (!saldos) return <section className="seccion"><h2>Saldo a favor</h2><p className="aviso aviso-error" role="alert">No se pudo consultar el saldo a favor. Recarga la página.</p></section>;
  if (documentos.error) console.error("Saldo a favor: documentos", documentos.error);
  const reconocidos = saldos.filter((s) => s.origen === "reconocido");
  const aplicaciones = await leerAplicaciones(supabase, { reconocidos: reconocidos.map((s) => s.id) });
  const rutas = (documentos.data ?? []).map((d) => d.documento_ruta);
  // Enlaces temporales (1 hora): el bucket es privado.
  const { data: firmadas } = rutas.length ? await supabase.storage.from(BUCKET).createSignedUrls(rutas, 3600) : { data: [] };
  const urlDe = new Map((firmadas ?? []).flatMap((f) => (f.path && f.signedUrl ? [[f.path, f.signedUrl] as const] : [])));
  const documentoDe = new Map((documentos.data ?? []).map((d) => [d.id, urlDe.get(d.documento_ruta)]));
  const nombreRazon = (rfc: string) => razones?.find((r) => r.rfc === rfc)?.razon_social ?? rfc;

  return (
    <section className="seccion" aria-labelledby="t-saldo">
      <h2 id="t-saldo">Saldo a favor</h2>
      {!saldos.length && <p className="vacio">Sin saldo a favor.</p>}
      {[...new Set(saldos.map((s) => s.rfc))].map((rfc) => {
        const suyos = saldos.filter((s) => s.rfc === rfc);
        return <div key={rfc}>
          <h3>{`${nombreRazon(rfc)} · disponible ${pesos(suyos.reduce((t, s) => t + Math.round(s.disponible * 100), 0) / 100)}`}</h3>
          <ul className="pagos-renglones">{suyos.map((s) => {
            const nombre = `${nombreSaldo(s)}${s.referencia ? ` ${s.referencia}` : ""}`, documento = documentoDe.get(s.id);
            return <li key={`${s.origen}-${s.id}`}>
              <div className="pagos-renglon pagos-renglon-pago">
                <span className="pagos-renglon-folio">{s.origen === "pago" ? <Link href={`/compras/pagos/${s.id}`}>{nombreSaldo(s)}</Link> : nombreSaldo(s)}</span>
                <span className="pagos-renglon-fechas">{[fechaTexto(s.fecha), s.referencia && `ref. ${s.referencia}`, s.motivo].filter(Boolean).join(" · ")}</span>
                <span className="pagos-renglon-estados"><span className="insignia">{`Original ${pesos(s.original)}`}</span><span className="insignia">{`Aplicado ${pesos(s.aplicado)}`}</span></span>
                <strong className="pagos-renglon-monto">{`Quedan ${pesos(s.disponible)}`}</strong>
                <span className="pagos-renglon-accion">{s.origen === "reconocido" && (documento
                  ? <a href={documento} target="_blank" rel="noreferrer" aria-label={`Ver documento de ${nombre}`}>Ver documento</a>
                  : <small>Documento no disponible</small>)}</span>
              </div>
              {s.origen === "reconocido" && <AplicacionesSaldo mira="origen" edita={edita} volver={ruta} filas={aplicaciones && aplicaciones.filter((a) => a.saldo_id === s.id)} />}
              {edita && s.origen === "reconocido" && s.aplicado === 0 && <details>
                <summary aria-label={`Anular ${nombre}`}>Anular</summary>
                <form action={anularReconocido} className="formulario">
                  <input type="hidden" name="id" value={s.id} /><input type="hidden" name="volver_a" value={ruta} />
                  <label className="campo">Motivo de la anulación<input name="motivo" required minLength={5} maxLength={1000} /></label>
                  <BotonEnviar className="boton boton-alerta" confirmar={`¿Anular el saldo de ${pesos(s.original)}? No se puede deshacer.`}>Anular saldo</BotonEnviar>
                </form>
              </details>}
            </li>;
          })}</ul>
        </div>;
      })}
      {edita && (!razones ? <p className="aviso aviso-error" role="alert">No se pudieron consultar las razones sociales. Recarga la página para registrar un saldo.</p> : <details>
        <summary>Registrar saldo que reconoce el proveedor</summary>
        <form action={registrarReconocido} className="formulario">
          <input type="hidden" name="solicitud" value={randomUUID()} /><input type="hidden" name="proveedor" value={id} /><input type="hidden" name="volver_a" value={ruta} />
          <p className="saldo-nota">No registra una salida de dinero.</p>
          <div className="rejilla">
            <label className="campo">Razón social<select name="empresa" required defaultValue="">
              <option value="" disabled>Elige…</option>
              {razones.filter((r) => r.activa).map((r) => <option key={r.rfc} value={r.rfc}>{r.razon_social}</option>)}
            </select></label>
            <label className="campo">Monto<input name="monto" inputMode="decimal" required /></label>
            <label className="campo">Fecha<input name="fecha" type="date" required max={hoy} defaultValue={hoy} /></label>
            <label className="campo">Motivo<input name="motivo" required minLength={5} maxLength={500} /></label>
            <label className="campo">Referencia del documento<input name="referencia" required minLength={3} maxLength={200} /></label>
            <label className="campo">Documento del proveedor (PDF o foto, hasta 5 MB)<input name="documento" type="file" required accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif" /></label>
          </div>
          <BotonEnviar>Registrar saldo</BotonEnviar>
        </form>
      </details>)}
    </section>
  );
}
