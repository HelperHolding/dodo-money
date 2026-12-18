/**
 * Días en que los bancos en México no abren (calendario de la CNBV), para no proponer pagos en esas fechas.
 * Fechas YYYY-MM-DD. Si la CNBV publica un cambio, se ajusta aquí.
 */
const dia = (anio: number, mes: number, d: number) => `${anio}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const sumar = (f: string, n: number) => { const x = new Date(`${f}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const diaSemana = (f: string) => new Date(`${f}T00:00:00Z`).getUTCDay(); // 0 = domingo

/** El n-ésimo lunes del mes. */
function lunes(anio: number, mes: number, n: number) {
  const primero = dia(anio, mes, 1);
  return sumar(primero, ((8 - diaSemana(primero)) % 7) + 7 * (n - 1));
}

/** Domingo de Pascua (algoritmo gregoriano anónimo). */
function pascua(anio: number) {
  const a = anio % 19, b = Math.floor(anio / 100), c = anio % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), d2 = ((h + l - 7 * m + 114) % 31) + 1;
  return dia(anio, mes, d2);
}

const cache = new Map<number, Map<string, string>>();
function feriadosDe(anio: number) {
  let r = cache.get(anio);
  if (!r) {
    const p = pascua(anio);
    r = new Map<string, string>([
      [dia(anio, 1, 1), "Año Nuevo"],
      [lunes(anio, 2, 1), "Día de la Constitución"],
      [lunes(anio, 3, 3), "Natalicio de Benito Juárez"],
      [sumar(p, -3), "Jueves Santo"],
      [sumar(p, -2), "Viernes Santo"],
      [dia(anio, 5, 1), "Día del Trabajo"],
      [dia(anio, 9, 16), "Independencia"],
      [dia(anio, 11, 2), "Día de Muertos"],
      [lunes(anio, 11, 3), "Revolución Mexicana"],
      [dia(anio, 12, 12), "Día de la Virgen de Guadalupe"],
      [dia(anio, 12, 25), "Navidad"],
    ]);
    if ((anio - 2024) % 6 === 0) r.set(dia(anio, 10, 1), "Transmisión del Poder Ejecutivo");
    cache.set(anio, r);
  }
  return r;
}

/** El nombre del feriado bancario de esa fecha, o null. */
export const feriadoBancario = (f: string): string | null => feriadosDe(Number(f.slice(0, 4))).get(f) ?? null;

/** Abren los bancos: de lunes a viernes y sin feriado. */
export const esHabilBancario = (f: string) => { const d = diaSemana(f); return d !== 0 && d !== 6 && !feriadoBancario(f); };

/** El último día hábil bancario antes de `f`. */
export function diaHabilAnterior(f: string): string {
  let d = sumar(f, -1);
  for (let i = 0; i < 15 && !esHabilBancario(d); i++) d = sumar(d, -1);
  return d;
}
