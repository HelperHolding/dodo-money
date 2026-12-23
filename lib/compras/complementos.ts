// @ts-expect-error Node strip-types requiere extensión explícita.
import { fechaTexto, pesos } from "../formato.ts";

/** Lo que un complemento de pago ampara de una factura. */
export type Amparo = {
  id: number; monto_pagado: number; parcialidad: number | null; saldo_insoluto: number | null; fecha_pago: string | null; forma_pago: string | null;
  complemento: { id: string; uuid: string; fecha: string; xml_ruta: string; pdf_ruta: string | null };
};
/** Pago o saldo a favor vigente aplicado a la factura. */
export type PagoHecho = { fecha: string; monto: number };

const cent = (n: number) => Math.round(Number(n) * 100);
export const fechaAmparo = (a: Amparo) => a.fecha_pago ?? a.complemento.fecha;

const FORMAS: Record<string, string> = { "01": "Efectivo", "02": "Cheque", "03": "Transferencia", "04": "Tarjeta de crédito", "17": "Compensación", "28": "Tarjeta de débito", "30": "Aplicación de anticipos" };
export const nombreFormaSat = (clave: string) => (FORMAS[clave] ? `${FORMAS[clave]} (${clave})` : `Forma ${clave}`);

/** Solo las PPD llevan complemento. «Falta» es lo pagado que ningún complemento ampara. */
export function estadoComplemento(pagado: number, amparos: Amparo[]): { tipo: "sin_pagos" | "falta" | "recibido"; falta: number } {
  const falta = cent(pagado) - amparos.reduce((s, a) => s + cent(a.monto_pagado), 0);
  if (falta > 1) return { tipo: "falta", falta: falta / 100 };
  return { tipo: amparos.length ? "recibido" : "sin_pagos", falta: 0 };
}

/**
 * Diferencias entre los complementos y lo registrado. No bloquean: el complemento ya está timbrado; toca corregir el pago o pedir
 * que lo sustituyan. `porRegistrar` es el pago que el complemento ampara y aquí no está.
 */
export function revisarComplementos({ amparos, pagos, pagado, saldo }: { amparos: Amparo[]; pagos: PagoHecho[]; pagado: number; saldo: number }): { avisos: string[]; porRegistrar: PagoHecho | null } {
  const avisos: string[] = [];
  const libres = pagos.map((p) => ({ fecha: p.fecha, c: cent(p.monto) }));
  const tomar = (cumple: (p: { fecha: string; c: number }) => boolean) => { const i = libres.findIndex(cumple); return i < 0 ? null : libres.splice(i, 1)[0]; };
  // Primero los que coinciden en monto y fecha, para no comparar un complemento con el pago de otro.
  const sinFecha = amparos.filter((a) => !tomar((p) => p.c === cent(a.monto_pagado) && p.fecha === fechaAmparo(a)));
  const sinPago: Amparo[] = [];
  for (const a of sinFecha) {
    const p = tomar((x) => x.c === cent(a.monto_pagado));
    if (p) avisos.push(`El complemento por ${pesos(a.monto_pagado)} dice que se pagó el ${fechaTexto(fechaAmparo(a))} y el pago registrado es del ${fechaTexto(p.fecha)}.`);
    else sinPago.push(a);
  }
  const deMas = amparos.reduce((s, a) => s + cent(a.monto_pagado), 0) - cent(pagado);
  if (deMas > 1) avisos.push(`Los complementos amparan ${pesos(deMas / 100)} más de lo pagado en Dodo MX.`);
  const ultimo = [...amparos].sort((a, b) => (a.parcialidad ?? 0) - (b.parcialidad ?? 0) || fechaAmparo(a).localeCompare(fechaAmparo(b))).at(-1);
  // Con pagos y complementos a la par, el saldo que declara el proveedor debe ser el de aquí.
  if (ultimo && ultimo.saldo_insoluto !== null && Math.abs(deMas) <= 1 && Math.abs(cent(ultimo.saldo_insoluto) - cent(saldo)) > 1)
    avisos.push(`El complemento deja un saldo de ${pesos(ultimo.saldo_insoluto)} y en Dodo MX la factura debe ${pesos(saldo)}.`);
  const registrable = Math.min(deMas, cent(saldo));
  const origen = sinPago[0];
  return { avisos, porRegistrar: deMas > 1 && registrable > 0 && origen ? { fecha: fechaAmparo(origen), monto: Math.min(registrable, cent(origen.monto_pagado)) / 100 } : null };
}
