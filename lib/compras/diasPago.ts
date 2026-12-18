// @ts-expect-error Node strip-types requiere extensión explícita.
import { diaHabilAnterior, esHabilBancario, feriadoBancario } from "./feriados.ts";

/** Días de pago autorizados a proveedores (hoy: viernes). Días ISO: 1 = lunes … 7 = domingo. Fechas YYYY-MM-DD. */
export const NOMBRE_DIA: Record<number, string> = { 1: "Lunes", 2: "Martes", 3: "Miércoles", 4: "Jueves", 5: "Viernes", 6: "Sábado", 7: "Domingo" };

export const sumarDias = (f: string, n: number) => { const d = new Date(`${f}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const diaIso = (f: string) => ((new Date(`${f}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
export const esDiaDePago = (f: string, dias: readonly number[]) => dias.includes(diaIso(f));

/**
 * El primer día autorizado desde `desde` (incluido). Si cae en feriado bancario, el día hábil anterior; si ese ya
 * quedó antes de `desde`, el siguiente día autorizado (con la misma regla).
 */
export function proximoDiaDePago(desde: string, dias: readonly number[]): string {
  let d = desde;
  for (let semanas = 0; semanas < 6; semanas++) {
    for (let i = 0; i < 7 && !esDiaDePago(d, dias); i++) d = sumarDias(d, 1);
    if (!feriadoBancario(d)) return d;
    const antes = diaHabilAnterior(d);
    if (antes >= desde) return antes;
    d = sumarDias(d, 1);
  }
  return d;
}

/** Último día autorizado en o antes del vencimiento (nunca se paga tarde), sin feriados; si ya pasó, el próximo desde hoy. */
export function diaDePagoSugerido(vence: string, hoy: string, dias: readonly number[]): string {
  let d = vence;
  for (let i = 0; i < 7 && !esDiaDePago(d, dias); i++) d = sumarDias(d, -1);
  if (feriadoBancario(d)) d = diaHabilAnterior(d);
  return d < hoy ? proximoDiaDePago(hoy, dias) : d;
}

/** Si `dia` es feriado bancario, el mensaje para elegir otro con una alternativa hábil desde hoy; si no, null. */
export function avisoFeriado(dia: string, hoy: string): string | null {
  const feriado = feriadoBancario(dia);
  if (!feriado) return null;
  let otro = diaHabilAnterior(dia);
  if (otro < hoy) { otro = sumarDias(dia, 1); for (let i = 0; i < 15 && !esHabilBancario(otro); i++) otro = sumarDias(otro, 1); }
  return `El ${textoDia(dia)} es feriado bancario (${feriado}): elige otro día, por ejemplo el ${textoDia(otro)}.`;
}

const diaMes = (f: string) => `${Number(f.slice(8))}/${Number(f.slice(5, 7))}`;

/** Programación que hay que revisar: una fecha que ya pasó sin pagarse, o un feriado bancario. */
export function motivoReprogramar(f: { pago_programado_el: string | null }, hoy: string): { tipo: "atrasada" | "feriado"; texto: string } | null {
  const p = f.pago_programado_el;
  if (!p) return null;
  if (p < hoy) return { tipo: "atrasada", texto: `Programada el ${diaMes(p)}, ya pasó` };
  const feriado = feriadoBancario(p);
  return feriado ? { tipo: "feriado", texto: `El ${diaMes(p)} es feriado bancario (${feriado})` } : null;
}

export function proximosDiasDePago(desde: string, dias: readonly number[], n: number): string[] {
  const r: string[] = [];
  for (let d = proximoDiaDePago(desde, dias); r.length < n; d = proximoDiaDePago(sumarDias(d, 1), dias)) r.push(d);
  return r;
}

export const textoDia = (f: string) => `${NOMBRE_DIA[diaIso(f)]} ${Number(f.slice(8))}/${Number(f.slice(5, 7))}`;

export function leerDiasPago(valores: readonly string[]): { dias: number[] } | { error: string } {
  const dias = [...new Set(valores.map(Number))].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7).sort((a, b) => a - b);
  return dias.length ? { dias } : { error: "Elige al menos un día de pago." };
}
