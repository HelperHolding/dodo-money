"use client";

import { startTransition, useActionState, useState } from "react";
import { pesos } from "@/lib/formato";
import { leerMonto } from "@/lib/compras/pagos";
import { esDiaDePago, NOMBRE_DIA } from "@/lib/compras/diasPago";
import { seguirConfirmaciones, SIN_CONFIRMACIONES } from "@/lib/banca/panel";
import { registrarAnticipo, type EstadoPago } from "../acciones";

const SIN_RESPUESTA = {};

/** Dinero entregado sin factura: queda a favor del proveedor hasta aplicarlo. */
export function FormAnticipo({ proveedorId, proveedorNombre, empresa, hoy, dias, ordenes, solicitud }: {
  proveedorId: string; proveedorNombre: string; empresa: { rfc: string; nombre: string; cuenta: string | null };
  hoy: string; dias: number[]; ordenes: { id: string; folio: string }[]; solicitud: string;
}) {
  const [monto, setMonto] = useState("");
  const [origen, setOrigen] = useState("transferencia");
  const [fecha, setFecha] = useState(hoy);
  const [estado, enviar, pendiente] = useActionState<EstadoPago, FormData>(registrarAnticipo, null);
  const [conf, setConf] = useState(SIN_CONFIRMACIONES);
  // La misma solicitud mientras el formulario siga abierto: reintentar no duplica aunque la página se repinte.
  const [solicitudFija] = useState(solicitud);
  // «Es otro pago» vale solo para los datos que la base advirtió: si cambia alguno, se borra y no regresa.
  const huella = JSON.stringify([monto, fecha, origen]);
  const vigentes = seguirConfirmaciones(conf, huella, estado ?? SIN_RESPUESTA);
  if (vigentes !== conf) setConf(vigentes);
  const otroPago = vigentes.marcadas.includes("otro_pago");
  const pideOtro = !!estado && vigentes.pedidas.includes("otro_pago") && origen === "transferencia";
  const leido = leerMonto(monto);
  const sinCuenta = !empresa.cuenta;

  return (
    <form action={enviar} className="seccion formulario" onSubmit={(e) => {
      // Se envía a mano para que React no vacíe el formulario: si algo falla, lo capturado y el archivo siguen ahí.
      e.preventDefault();
      if (sinCuenta || pendiente) return;
      const fd = new FormData(e.currentTarget);
      startTransition(() => enviar(fd));
    }}>
      <input type="hidden" name="proveedor_id" value={proveedorId} />
      <input type="hidden" name="empresa" value={empresa.rfc} />
      <input type="hidden" name="solicitud" value={solicitudFija} />
      <input type="hidden" name="huella" value={huella} />

      <p className="pagos-cuenta">Pagas desde <strong>{empresa.nombre}</strong>{empresa.cuenta ? ` · ${empresa.cuenta}` : ""}</p>
      {sinCuenta && <p className="aviso aviso-error">{empresa.nombre} no tiene cuenta de pagos. Captúrala en Finanzas → Catálogos → Razones sociales.</p>}
      <div className="rejilla">
        <div className="campo"><label htmlFor="monto">Monto del anticipo</label>
          <input id="monto" name="monto" inputMode="decimal" required value={monto} onChange={(e) => setMonto(e.target.value)} />
          {monto.trim() !== "" && leido === null && <small role="status">Escribe el monto con números, por ejemplo 1,250.50.</small>}</div>
        <div className="campo"><label htmlFor="motivo_anticipo">Motivo del anticipo</label>
          <textarea id="motivo_anticipo" name="motivo_anticipo" required minLength={5} maxLength={500} /></div>
        <div className="campo"><label htmlFor="orden">Orden de compra (opcional)</label>
          <select id="orden" name="orden" defaultValue=""><option value="">Sin orden</option>{ordenes.map((o) => <option key={o.id} value={o.id}>{o.folio}</option>)}</select></div>
        <div className="campo"><label htmlFor="origen">¿Cómo se paga?</label>
          <select id="origen" name="origen" value={origen} onChange={(e) => setOrigen(e.target.value)}>
            <option value="transferencia">Transferencia</option><option value="tarjeta">Tarjeta</option>
          </select></div>
        <div className="campo"><label htmlFor="fecha">Fecha del pago</label>
          <input id="fecha" name="fecha" type="date" required max={hoy} value={fecha} onChange={(e) => setFecha(e.target.value)} /></div>
        {!esDiaDePago(fecha, dias) && (
          <div className="campo"><label htmlFor="motivo_fuera_de_dia">Motivo del pago extraordinario</label>
            <input id="motivo_fuera_de_dia" name="motivo_fuera_de_dia" required placeholder="Ej. el proveedor corta el servicio" />
            <small>Los días de pago son: {dias.map((d) => NOMBRE_DIA[d].toLowerCase()).join(", ")}.</small></div>
        )}
        <div className="campo"><label htmlFor="referencia">Referencia o clave de rastreo</label>
          <input id="referencia" name="referencia" required minLength={3} maxLength={200} /></div>
        <div className="campo"><label htmlFor="comprobante">Comprobante (PDF o foto)</label>
          <input id="comprobante" name="comprobante" type="file" accept="application/pdf,image/*" required /></div>
      </div>

      {estado && !estado.pide && !pideOtro && <p className="aviso aviso-error" role="alert">{estado.error}</p>}
      {estado && pideOtro && <div>
        <p className="aviso aviso-error" role="alert">{estado.error}</p>
        <label className="casilla"><input type="checkbox" name="otro_pago" value="si" checked={otroPago} onChange={(e) => setConf({ ...vigentes, marcadas: e.target.checked ? ["otro_pago"] : [] })} /> Es otro pago, distinto del que ya registró Banca</label>
        <div className="campo"><label htmlFor="nota_otro_pago">¿Por qué es otro?</label>
          <input id="nota_otro_pago" name="nota_otro_pago" required={otroPago} minLength={otroPago ? 5 : undefined} maxLength={500} placeholder="Ej. segunda entrega del mismo importe" />
          {estado.nota && <p className="aviso aviso-error" role="alert">{estado.nota}</p>}</div>
      </div>}

      {!!leido && <p>Quedan {pesos(leido)} a favor de {proveedorNombre} con {empresa.nombre}. No cuenta como gasto hasta que lo apliques a una factura.</p>}
      <button className="boton" type="submit" disabled={sinCuenta || pendiente}>{pendiente ? "Registrando…" : "Registrar anticipo"}</button>
    </form>
  );
}
