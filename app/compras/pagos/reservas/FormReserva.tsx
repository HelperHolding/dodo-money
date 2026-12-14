"use client";
import { useState } from "react";
import { BotonEnviar } from "@/components/BotonEnviar";
import { hoyCalendarioMX, pesos } from "@/lib/formato";
import { reservar } from "./acciones";

/** La sucursal se elige primero y filtra sus facturas; autorizar repite monto y factura. */
export function FormReserva({ sucursales, facturas }: { sucursales: { id: string; nombre: string }[]; facturas: { id: string; nombre: string; sucursal_id: string | null; saldo: number }[] }) {
  const [sucursal, setSucursal] = useState(""), [factura, setFactura] = useState(""), [monto, setMonto] = useState("");
  const deSucursal = facturas.filter((f) => f.saldo > 0 && (f.sucursal_id === sucursal || f.sucursal_id === null));
  const elegida = deSucursal.find((f) => f.id === factura);
  return (
    <form action={reservar} className="seccion formulario"><h2>Reservar efectivo</h2>
      <label htmlFor="sucursal">Bóveda de la sucursal</label>
      <select id="sucursal" name="sucursal" required value={sucursal} onChange={(e) => { setSucursal(e.target.value); setFactura(""); }}><option value="">Elige sucursal…</option>{sucursales.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
      <label htmlFor="factura">Factura por pagar</label>
      <select id="factura" name="factura" required value={factura} onChange={(e) => setFactura(e.target.value)} disabled={!sucursal}><option value="">{sucursal ? "Elige…" : "Primero elige la sucursal"}</option>{deSucursal.map((f) => <option key={f.id} value={f.id}>{f.nombre} · saldo {pesos(f.saldo)}</option>)}</select>
      <label htmlFor="monto">Monto a separar además del fondo</label><input id="monto" name="monto" type="number" min="0.01" step="0.01" required value={monto} onChange={(e) => setMonto(e.target.value)} />
      <label htmlFor="fecha">Fecha prevista de pago</label><input id="fecha" name="fecha" type="date" defaultValue={hoyCalendarioMX()} min={hoyCalendarioMX()} required />
      <label htmlFor="motivo">Motivo de autorización</label><input id="motivo" name="motivo" minLength={5} maxLength={1000} required />
      <BotonEnviar confirmar={`¿Autorizar la reserva de ${pesos(Number(monto) || 0)} para ${elegida?.nombre ?? "la factura elegida"}?`}>Autorizar reserva</BotonEnviar>
    </form>
  );
}
