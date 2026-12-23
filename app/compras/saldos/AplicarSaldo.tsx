import { randomUUID } from "node:crypto";
import { BotonEnviar } from "@/components/BotonEnviar";
import { fechaTexto, pesos } from "@/lib/formato";
import { montoPropuesto, nombreSaldo, ordenarSaldos, type SaldoFavor } from "@/lib/compras/saldos";
import { puedeEditarCompras } from "@/lib/roles";
import type { Rol } from "@/lib/tipos";
import { aplicarSaldo } from "./acciones";

export type OpcionSaldo = { clave: string; titulo: string; detalle: string; origen: "pago" | "reconocido"; saldoId: string; facturaId: string; disponible: number; debe: number; desde: string };

/** Un formulario por opción: el monto propuesto depende de cada saldo y factura. */
export function AplicarSaldo({ opciones, hoy, volver }: { opciones: OpcionSaldo[]; hoy: string; volver: string }) {
  // La llave lleva los importes: al cambiar el saldo o la deuda, el monto propuesto se vuelve a calcular.
  return <ul className="pagos-renglones">{opciones.map((o) => <li key={`${o.clave}-${o.disponible}-${o.debe}`}><details><summary>{o.titulo} · disponible {pesos(o.disponible)} <small>{o.detalle}</small></summary>
    <form action={aplicarSaldo} className="formulario" aria-label={`Aplicar saldo: ${o.titulo}`}>
      <input type="hidden" name="solicitud" value={randomUUID()} /><input type="hidden" name="origen" value={o.origen} /><input type="hidden" name="saldo" value={o.saldoId} />
      <input type="hidden" name="factura" value={o.facturaId} /><input type="hidden" name="volver_a" value={volver} />
      <div className="rejilla">
        <label className="campo">Monto<input name="monto" inputMode="decimal" required defaultValue={montoPropuesto(o.disponible, o.debe).toFixed(2)} /></label>
        <label className="campo">Fecha de aplicación<input name="fecha" type="date" required min={o.desde} max={hoy} defaultValue={hoy} /></label>
      </div>
      <BotonEnviar pendiente="Aplicando…">Aplicar saldo</BotonEnviar>
    </form></details></li>)}</ul>;
}

/** En la factura que aún debe: cuánto tiene a favor con ese proveedor y, para el admin, de cuál saldo aplicar. */
export function SaldoEnFactura({ factura, proveedor, saldos, ordenes, rol, hoy }: {
  factura: { id: string; tipo: string; estado: string; saldo: number }; proveedor: string; saldos: SaldoFavor[] | null; ordenes: string[]; rol: Rol; hoy: string;
}) {
  const debe = Number(factura.saldo);
  if (factura.tipo !== "ingreso" || factura.estado === "cancelada" || !(debe > 0)) return null;
  if (!saldos) return <p className="aviso aviso-error" role="alert">No se pudo consultar el saldo a favor. Recarga la página.</p>;
  const usables = ordenarSaldos(saldos, ordenes);
  if (!usables.length) return null;
  const total = usables.reduce((s, x) => s + Math.round(x.disponible * 100), 0) / 100;
  return <>
    <p className="aviso aviso-info">{`${proveedor} tiene ${pesos(total)} a favor.`}</p>
    {puedeEditarCompras(rol) && <AplicarSaldo hoy={hoy} volver={`/compras/facturas/${factura.id}`} opciones={usables.map((s) => ({
      clave: `${s.origen}-${s.id}`, titulo: `${nombreSaldo(s)} del ${fechaTexto(s.fecha)}`, detalle: [s.referencia && `ref. ${s.referencia}`, s.motivo].filter(Boolean).join(" · "),
      origen: s.origen, saldoId: s.id, facturaId: factura.id, disponible: s.disponible, debe, desde: s.fecha,
    }))} />}
  </>;
}
