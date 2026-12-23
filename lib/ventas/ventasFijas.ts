/**
 * Gráficas fijas del inicio: venta por semana (comparando años) y venta por mes en una línea de tiempo por año.
 * Reciben la venta diaria ya combinada (Dodo IS + Rappi sin repetir días + Uber Eats) y solo agrupan: un periodo sin
 * datos queda en null (barra vacía), nunca en cero inventado. La semana y el mes de hoy van marcados como en curso.
 */

export type BarraAnio = { anio: number; valor: number | null; enCurso: boolean; detalle: string };
export type GrupoAnios = { clave: string; rotulo: string; barras: BarraAnio[] };
export type SerieAnios = { anios: number[]; grupos: GrupoAnios[] };

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MESES_LARGOS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const redondear = (n: number) => Math.round(n * 100) / 100;
const dia = (fecha: string) => new Date(`${fecha}T12:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const textoDia = (d: Date) => `${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`;

/** Semana ISO (lunes a domingo; la semana 1 es la que trae el primer jueves del año). */
export function semanaIso(fecha: string): { anio: number; semana: number } {
  const d = dia(fecha);
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7)); // jueves de esa semana
  const anio = d.getUTCFullYear();
  const enero4 = new Date(Date.UTC(anio, 0, 4, 12));
  const semana = 1 + Math.round((d.getTime() - enero4.getTime()) / 86_400_000 / 7 - 3 / 7 + ((enero4.getUTCDay() + 6) % 7) / 7);
  return { anio, semana };
}

/** Lunes de la semana ISO `semana` de `anio`. */
export function lunesDeSemana(anio: number, semana: number): string {
  const enero4 = new Date(Date.UTC(anio, 0, 4, 12));
  enero4.setUTCDate(enero4.getUTCDate() - ((enero4.getUTCDay() + 6) % 7) + (semana - 1) * 7);
  return iso(enero4);
}

/** Semanas ISO que tiene un año (52 o 53). */
export const semanasDelAnio = (anio: number) => semanaIso(`${anio}-12-28`).semana;

/** Monto corto para escribir encima de la barra: $412k, $1.2M. El exacto va en el detalle. */
export function montoCorto(n: number): string {
  const a = Math.abs(n);
  if (a >= 999_500) return `$${(n / 1_000_000).toFixed(a >= 9_950_000 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (a >= 1_000) return `$${Math.round(n / 1_000)}k`;
  return `$${Math.round(n)}`;
}

const conVenta = (venta: Record<string, number>, hoy: string) =>
  Object.entries(venta).filter(([f, v]) => f <= hoy && Number.isFinite(v) && v !== 0);

/** Venta por semana ISO de cada año con datos; el eje es la semana 1 a 52 (o 53). */
export function ventasPorSemana(venta: Record<string, number>, hoy: string, formato: (n: number) => string): SerieAnios {
  const suma = new Map<string, number>();
  for (const [fecha, total] of conVenta(venta, hoy)) {
    const s = semanaIso(fecha), k = `${s.anio}-${s.semana}`;
    suma.set(k, redondear((suma.get(k) ?? 0) + total));
  }
  const anios = [...new Set([...suma.keys()].map((k) => Number(k.split("-")[0])))].sort((a, b) => a - b);
  const actual = semanaIso(hoy);
  const total = Math.max(52, ...anios.map(semanasDelAnio));
  const grupos: GrupoAnios[] = [];
  for (let semana = 1; semana <= total; semana++) {
    grupos.push({ clave: `s${semana}`, rotulo: String(semana), barras: anios.map((anio) => {
      const valor = suma.get(`${anio}-${semana}`) ?? null;
      const enCurso = anio === actual.anio && semana === actual.semana;
      const lunes = semana <= semanasDelAnio(anio) ? lunesDeSemana(anio, semana) : null;
      const rango = lunes ? (() => { const fin = dia(lunes); fin.setUTCDate(fin.getUTCDate() + 6); return ` · ${textoDia(dia(lunes))} al ${textoDia(fin)}`; })() : "";
      return { anio, valor, enCurso, detalle: `Semana ${semana} de ${anio}${rango} · ${valor === null ? "sin datos" : formato(valor)}${enCurso && valor !== null ? " (en curso, hasta hoy)" : ""}` };
    }) });
  }
  return { anios, grupos };
}

/** Venta por mes: los 12 meses de cada año con datos, en una sola línea de tiempo; los meses sin datos quedan vacíos. */
export function ventasPorMes(venta: Record<string, number>, hoy: string, formato: (n: number) => string): SerieAnios {
  const suma = new Map<string, number>();
  for (const [fecha, total] of conVenta(venta, hoy)) suma.set(fecha.slice(0, 7), redondear((suma.get(fecha.slice(0, 7)) ?? 0) + total));
  const anios = [...new Set([...suma.keys()].map((k) => Number(k.slice(0, 4))))].sort((a, b) => a - b);
  const grupos = anios.flatMap((anio) => MESES.map((m, i) => {
    const clave = `${anio}-${String(i + 1).padStart(2, "0")}`;
    const valor = suma.get(clave) ?? null, enCurso = clave === hoy.slice(0, 7);
    return { clave, rotulo: `${m} ${String(anio).slice(2)}`, barras: [{ anio, valor, enCurso,
      detalle: `${MESES_LARGOS[i]} de ${anio} · ${valor === null ? "sin datos" : formato(valor)}${enCurso && valor !== null ? " (en curso, hasta hoy)" : ""}` }] };
  }));
  return { anios, grupos };
}
