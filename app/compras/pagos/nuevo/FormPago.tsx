"use client";

import { startTransition, useActionState, useState } from "react";
import { fechaTexto, pesos } from "@/lib/formato";
import { aplicacionesMarcadas, efectoAplicacion, formaInicial, type PorPagar } from "@/lib/compras/pagos";
import { diaDePagoSugerido, esDiaDePago, NOMBRE_DIA } from "@/lib/compras/diasPago";
import { seguirConfirmaciones, SIN_CONFIRMACIONES } from "@/lib/banca/panel";
import type { FormaPago } from "@/lib/compras/proveedores";
import { sobranteDelPago } from "@/lib/compras/saldos";
import { AvisoSaldo } from "../../saldos/AvisoSaldo";
import { registrarPago, type EstadoPago } from "../acciones";

export type FacturaParaPagar = PorPagar & { nombre: string; bloqueada: string | null; neto: number; pagado: number; metodo_pago: string | null };
export type ReservaPago = { id: string; factura_id: string; pendiente: number; sucursal_id: string; sucursales: { nombre: string } | null };
type Caja = { id: string; nombre: string; disponible: number };

const SIN_RESPUESTA = {};
const ORIGENES: Record<string, string> = { transferencia: "Transferencia", tarjeta: "Tarjeta", boveda_acumulado: "Bóveda · efectivo acumulado", ventas: "Caja de ventas", boveda: "Bóveda · reserva autorizada" };

/** Paso 1 revisa (facturas marcadas por su saldo, total calculado); paso 2 confirma con razón social y cuenta a la vista.
 *  Los dos pasos viven en el mismo <form>: el 1 se oculta, no se desmonta, para no perder el comprobante elegido. */
export function FormPago({ proveedorId, proveedorNombre, empresa, facturas, forma, hoy, preseleccion, propuesta = null, dias, reservas, reservaInicial, disponible, solicitud, bovedas, ventas }: {
  proveedorId: string; proveedorNombre: string; empresa: { rfc: string; nombre: string; cuenta: string | null };
  facturas: FacturaParaPagar[]; forma: FormaPago; hoy: string; preseleccion: string | null; dias: number[];
  /** Fecha y monto que propone un complemento de pago para la factura preseleccionada. */
  propuesta?: { fecha: string; monto: number } | null;
  reservas: ReservaPago[]; reservaInicial: string | null; solicitud: string; bovedas: Caja[]; ventas: Caja[];
  /** Saldo a favor con esta razón social; null si no se pudo leer. */
  disponible: number | null;
}) {
  const reserva = reservas.find((r) => r.id === reservaInicial) ?? null;
  const [origen, setOrigen] = useState<string>(reserva ? "boveda" : formaInicial(forma));
  const [historico, setHistorico] = useState(false);
  const [fecha, setFecha] = useState(propuesta?.fecha ?? hoy);
  const [paso, setPaso] = useState<"revisar" | "confirmar">("revisar");
  const [sucursalCash, setSucursalCash] = useState("");
  const [estado, enviar, pendiente] = useActionState<EstadoPago, FormData>(registrarPago, null);
  // La misma solicitud mientras el formulario siga abierto: reintentar no duplica aunque la página se repinte.
  const [solicitudFija] = useState(solicitud);
  const [conf, setConf] = useState(SIN_CONFIRMACIONES);
  const pagables = facturas.filter((f) => !f.bloqueada);
  const unDocumento = origen === "boveda_acumulado" || origen === "ventas" || origen === "boveda" || historico;
  const inicial = reserva ? reserva.factura_id : preseleccion;
  // Si la factura de la preselección no está entre las pagables de esta razón social, se marcan todas en vez de ninguna.
  const [marcadas, setMarcadas] = useState<Set<string>>(() => new Set(inicial && pagables.some((f) => f.id === inicial) ? [inicial] : pagables.map((f) => f.id)));
  const [otra, setOtra] = useState<Record<string, string>>(() => reserva
    ? { [reserva.factura_id]: String(Math.min(Number(reserva.pendiente), Number(pagables.find((f) => f.id === reserva.factura_id)?.saldo ?? 0))) }
    : propuesta && preseleccion && propuesta.monto < Number(pagables.find((f) => f.id === preseleccion)?.saldo ?? 0) ? { [preseleccion]: String(propuesta.monto) } : {});
  // Efectivo, reserva e histórico pagan un solo documento: marcar uno desmarca los demás.
  const elegidas = unDocumento && marcadas.size > 1 ? new Set([[...marcadas][0]]) : marcadas;
  const candidatas = elegidas.size ? [...elegidas] : pagables.map((f) => f.id);
  const r = aplicacionesMarcadas(pagables, elegidas, otra);
  const banco = origen === "transferencia" || origen === "tarjeta";
  const conAbono = r.aplicaciones.filter((a) => efectoAplicacion(pagables.find((f) => f.id === a.factura_id)?.saldo ?? 0, a.monto)?.tipo === "abono");
  // Lo que salió de más del banco queda a favor del proveedor.
  const [totalEscrito, setTotalEscrito] = useState("");
  const sobra = banco && !historico && !r.error ? sobranteDelPago(totalEscrito, r.total, !conAbono.length) : { total: r.total, aFavor: 0, error: null };
  // «Es otro pago» vale solo para los datos que la base advirtió: si cambia alguno, se borra y no regresa.
  const huella = JSON.stringify([origen, fecha, r.total, r.aplicaciones.map((a) => [a.factura_id, a.monto]), sobra.total]);
  // La confirmación de lo que queda a favor depende de montos, facturas, forma y tipo; la fecha no cambia cuánto queda.
  const claveFavor = JSON.stringify([origen, historico, sobra.total, r.aplicaciones.map((a) => [a.factura_id, a.monto])]);
  const [favorDe, setFavorDe] = useState<string | null>(null);
  if (favorDe !== null && favorDe !== claveFavor) setFavorDe(null);
  const confirmaFavor = sobra.aFavor > 0 && favorDe === claveFavor;
  const bloqueo = r.error ?? sobra.error ?? (sobra.aFavor > 0 && !confirmaFavor ? "Confirma lo que queda a favor." : null);
  const vigentes = seguirConfirmaciones(conf, huella, estado ?? SIN_RESPUESTA);
  if (vigentes !== conf) setConf(vigentes);
  const otroPago = vigentes.marcadas.includes("otro_pago");
  const primeraConAbono = pagables.find((f) => f.id === conAbono[0]?.factura_id);
  const sinCuenta = banco && !historico && !empresa.cuenta;
  const diaDePago = esDiaDePago(fecha, dias);
  const marcar = (id: string, si: boolean) => setMarcadas((m) => {
    if (unDocumento) return new Set(si ? [id] : []);
    const n = new Set(m); if (si) n.add(id); else n.delete(id); return n;
  });
  const desde = historico ? `${ORIGENES[origen]} (histórico)` : banco ? `${empresa.nombre} · ${empresa.cuenta ?? "sin cuenta"}`
    : origen === "ventas" ? `Caja de ventas · ${ventas.find((v) => v.id === sucursalCash)?.nombre ?? ""}`
    : origen === "boveda" ? `Bóveda · reserva de ${reserva?.sucursales?.nombre ?? ""}` : `Bóveda de ${bovedas.find((b) => b.id === sucursalCash)?.nombre ?? ""}`;
  const continuar = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (e.currentTarget.form?.reportValidity() && !bloqueo) { setPaso("confirmar"); window.scrollTo({ top: 0 }); }
  };

  return (
    <form action={enviar} className="seccion formulario" onSubmit={(e) => {
      e.preventDefault();
      if (pendiente) return;
      // Enter en el paso 1 no registra: hace lo mismo que «Revisar y confirmar». Solo se envía desde el paso 2.
      if (paso !== "confirmar") { if (!sinCuenta && !bloqueo && e.currentTarget.reportValidity()) { setPaso("confirmar"); window.scrollTo({ top: 0 }); } return; }
      // Si los datos cambiaron estando en el paso 2, se regresa a revisarlos.
      if (bloqueo) { setPaso("revisar"); return; }
      // Se envía a mano para que React no vacíe el formulario: si hay que confirmar «Es otro pago», lo capturado sigue ahí.
      const fd = new FormData(e.currentTarget);
      startTransition(() => enviar(fd));
    }}>
      <input type="hidden" name="proveedor_id" value={proveedorId} />
      <input type="hidden" name="empresa" value={empresa.rfc} />
      <input type="hidden" name="solicitud" value={solicitudFija} />
      <input type="hidden" name="huella" value={huella} />
      <input type="hidden" name="historico" value={historico ? "on" : "off"} />
      <input type="hidden" name="monto" value={String(sobra.total)} />
      <input type="hidden" name="a_favor" value={String(sobra.aFavor)} />
      <input type="hidden" name="confirma_favor" value={confirmaFavor ? "si" : ""} />
      {r.aplicaciones.map((a) => <input key={a.factura_id} type="hidden" name={`aplicar_${a.factura_id}`} value={String(a.monto)} />)}
      {reserva && origen === "boveda" && <input type="hidden" name="reserva" value={reserva.id} />}
      {/* Contexto para recargar el formulario igual si el registro falla. */}
      {preseleccion && <input type="hidden" name="ctx_factura" value={preseleccion} />}
      {reservaInicial && <input type="hidden" name="ctx_reserva" value={reservaInicial} />}

      {/* Fuera de los dos pasos: un campo inválido dentro del paso oculto bloquearía el envío sin decir por qué. */}
      {estado && vigentes.pedidas.includes("otro_pago") && origen === "transferencia" && <div>
        {estado.pide && <p className="aviso aviso-error" role="alert">{estado.error}</p>}
        <label className="casilla"><input type="checkbox" name="otro_pago" value="si" checked={otroPago} onChange={(e) => setConf({ ...vigentes, marcadas: e.target.checked ? ["otro_pago"] : [] })} /> Es otro pago, distinto del que ya registró Banca</label>
        <div className="campo"><label htmlFor="nota_otro_pago">¿Por qué es otro?</label>
          <input id="nota_otro_pago" name="nota_otro_pago" required={otroPago} minLength={otroPago ? 5 : undefined} maxLength={500} placeholder="Ej. segunda entrega del mismo importe" />
          {estado.nota && <p className="aviso aviso-error" role="alert">{estado.nota}</p>}</div>
      </div>}

      {/* También fuera: se ve al revisar y al confirmar. */}
      <AvisoSaldo disponible={disponible} proveedor={proveedorId} factura={candidatas.length === 1 ? candidatas[0] : undefined} />

      <div hidden={paso !== "revisar"} data-paso="revisar">
        <p className="pagos-cuenta">Pagas desde <strong>{empresa.nombre}</strong>{empresa.cuenta ? ` · ${empresa.cuenta}` : ""}</p>
        {sinCuenta && <p className="aviso aviso-error">{empresa.nombre} no tiene cuenta de pagos. Captúrala en Finanzas → Catálogos → Razones sociales, o paga en efectivo.</p>}
        <fieldset className="campo">
          <legend>Facturas de {proveedorNombre}</legend>
          <ul className="pagos-renglones">
            {facturas.map((f) => {
              const marcada = elegidas.has(f.id), escrita = otra[f.id];
              const aplicado = r.aplicaciones.find((a) => a.factura_id === f.id)?.monto ?? 0;
              const efecto = marcada ? efectoAplicacion(f.saldo, aplicado) : null;
              return (
                <li key={f.id} className="pagos-renglon pagos-renglon-capturar" data-alerta={f.bloqueada ? "si" : undefined}>
                  <label className="pagos-renglon-folio"><input type={unDocumento ? "radio" : "checkbox"} name="marcada" checked={marcada} disabled={!!f.bloqueada} onChange={(e) => marcar(f.id, e.target.checked)} /> {f.nombre}</label>
                  <span className="pagos-renglon-fechas">Saldo {pesos(f.saldo)} · vence {fechaTexto(f.vence_el)}{f.pagado > 0 ? ` · abonado ${pesos(f.pagado)} de ${pesos(f.neto)}` : ""}</span>
                  <span className="pagos-renglon-estados">
                    {f.bloqueada && <small>{f.bloqueada}</small>}
                    {efecto && <small>{efecto.tipo === "liquida" ? "Liquida la factura." : `Abono · quedan ${pesos(efecto.queda)} por pagar.`}</small>}
                    {efecto && f.metodo_pago === "PPD" && <small>Factura PPD: pide al proveedor el complemento de este pago.</small>}
                  </span>
                  {marcada && (escrita === undefined
                    ? <button type="button" className="boton boton-secundario boton-compacto" onClick={() => setOtra({ ...otra, [f.id]: String(f.saldo) })}>Pagar otra cantidad</button>
                    : <span className="campo"><label htmlFor={`otra-${f.id}`}>Cantidad</label><input id={`otra-${f.id}`} inputMode="decimal" value={escrita} onChange={(e) => setOtra({ ...otra, [f.id]: e.target.value })} />
                        <button type="button" className="boton-enlace" onClick={() => { const { [f.id]: _, ...resto } = otra; setOtra(resto); }}>Pagar el saldo completo</button></span>)}
                </li>
              );
            })}
          </ul>
        </fieldset>
        <p className="pagos-total">Total a pagar: <strong>{pesos(r.total)}</strong></p>
        {banco && !historico && <div className="campo"><label htmlFor="total-pagado">Total pagado (solo si salió más dinero)</label>
          <input id="total-pagado" inputMode="decimal" value={totalEscrito} onChange={(e) => setTotalEscrito(e.target.value)} placeholder={r.total.toFixed(2)} /></div>}
        {sobra.aFavor > 0 && <label className="casilla"><input id="confirma-favor" type="checkbox" checked={confirmaFavor} onChange={(e) => setFavorDe(e.target.checked ? claveFavor : null)} /> Quedan {pesos(sobra.aFavor)} a favor de este proveedor</label>}

        <div className="rejilla">
          <div className="campo">
            <label htmlFor="tipo-registro-pago">Tipo de registro</label>
            <select id="tipo-registro-pago" value={historico ? "informativo" : "actual"} onChange={(e) => { const si = e.target.value === "informativo"; setHistorico(si); if (si && origen === "boveda") setOrigen("boveda_acumulado"); }}>
              <option value="actual">Registrar pago</option>
              <option value="informativo">Cuadrado en corte correspondiente, informativo</option>
            </select>
          </div>
          <div className="campo">
            <label htmlFor="origen">¿Cómo se paga?</label>
            <select id="origen" name="origen" value={origen} onChange={(e) => { setOrigen(e.target.value); setSucursalCash(""); }}>
              {reserva && !historico && <option value="boveda">{ORIGENES.boveda}</option>}
              <option value="transferencia">Transferencia</option><option value="tarjeta">Tarjeta</option>
              <option value="boveda_acumulado">{ORIGENES.boveda_acumulado}</option><option value="ventas">Caja de ventas</option>
            </select>
          </div>
          <div className="campo"><label htmlFor="fecha">Fecha del pago</label>
            <input id="fecha" name="fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} required
              max={historico ? new Date(new Date(`${hoy}T12:00:00Z`).getTime() - 86400000).toISOString().slice(0, 10) : hoy}
              min={!historico && (origen === "boveda_acumulado" || origen === "ventas") ? hoy : undefined} /></div>
          {(historico || origen === "boveda_acumulado" || origen === "ventas") && (historico
            ? <>
                <div className="campo"><label htmlFor="sucursal_historica">Sucursal del pago original</label><select id="sucursal_historica" name="sucursal_historica" required defaultValue=""><option value="" disabled>Elige…</option>{bovedas.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}</select></div>
                <div className="campo"><label htmlFor="nota_boveda">Motivo y respaldo del descuento anterior</label><textarea id="nota_boveda" name="nota_boveda" required minLength={10} maxLength={1000} /></div>
                <label><input type="checkbox" name="confirmado" value="si" required /> Confirmo que este pago ya ocurrió y su dinero ya está descontado; este registro no debe moverlo otra vez.</label>
              </>
            : <>
                <div className="campo"><label htmlFor="sucursal_boveda">{origen === "ventas" ? "Caja de ventas / turno" : "Bóveda de la sucursal"}</label>
                  <select id="sucursal_boveda" name={origen === "ventas" ? "turno_ventas" : "sucursal_boveda"} required value={sucursalCash} onChange={(e) => setSucursalCash(e.target.value)}>
                    <option value="">Elige…</option>{(origen === "ventas" ? ventas : bovedas).map((b) => <option key={b.id} value={b.id}>{b.nombre} · disponible {pesos(b.disponible)}</option>)}
                  </select></div>
                <div className="campo"><label htmlFor="nota_boveda">Motivo del pago</label><textarea id="nota_boveda" name="nota_boveda" required minLength={5} maxLength={1000} /></div>
              </>)}
          <div className="campo"><label htmlFor="referencia">Referencia o clave de rastreo</label>
            <input id="referencia" name="referencia" required={banco || historico} minLength={banco || historico ? 3 : undefined} maxLength={200} /></div>
          {!diaDePago && !historico && (banco || origen === "boveda") && (
            <div className="campo"><label htmlFor="motivo_fuera_de_dia">Motivo del pago extraordinario</label>
              <input id="motivo_fuera_de_dia" name="motivo_fuera_de_dia" required placeholder="Ej. el proveedor corta el servicio" />
              <small>Los días de pago son: {dias.map((d) => NOMBRE_DIA[d].toLowerCase()).join(", ")}.</small></div>
          )}
          <div className="campo"><label htmlFor="comprobante">Comprobante (PDF o foto)</label>
            <input id="comprobante" name="comprobante" type="file" accept="application/pdf,image/*" required={origen !== "boveda"} /></div>
          {primeraConAbono && (
            <div className="campo"><label htmlFor="liquidar_resto">¿Cuándo se paga el resto?</label>
              <input id="liquidar_resto" name="liquidar_resto" type="date" min={hoy} required defaultValue={diaDePagoSugerido(primeraConAbono.vence_el, hoy, dias)} /></div>
          )}
        </div>
        {bloqueo && <p className="aviso aviso-error" role="status">{bloqueo}</p>}
        <button type="button" className="boton" disabled={sinCuenta || !!bloqueo} onClick={continuar}>Revisar y confirmar</button>
      </div>

      <div hidden={paso !== "confirmar"} data-paso="confirmar">
        <article className="tarjeta pagos-confirmar">
          <p>Vas a pagar <strong>{pesos(sobra.total)}</strong> a <strong>{proveedorNombre}</strong></p>
          <p>desde <strong>{desde}</strong></p>
          <p>el <strong>{fechaTexto(fecha)}</strong> · {r.aplicaciones.length} {r.aplicaciones.length === 1 ? "factura" : "facturas"}</p>
          <ul>{r.aplicaciones.map((a) => <li key={a.factura_id}>{facturas.find((f) => f.id === a.factura_id)?.nombre} · {pesos(a.monto)}</li>)}{sobra.aFavor > 0 && <li>A favor · {pesos(sobra.aFavor)}</li>}</ul>
        </article>
        <div className="acciones">
          <button type="button" className="boton boton-secundario" onClick={() => setPaso("revisar")}>Volver</button>
          <button type="submit" className="boton" disabled={pendiente} aria-busy={pendiente || undefined}>{pendiente ? "Registrando…" : "Confirmar pago"}</button>
        </div>
      </div>
      {estado && !estado.pide && <p className="aviso aviso-error" role="alert">{estado.error}</p>}
    </form>
  );
}
