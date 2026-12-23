/**
 * Liga del QR del ticket: /facturar?fecha=AAAA-MM-DD&hora=HH:MM&total=99.00.
 * Normaliza lo que trae la URL para prellenar el formulario; lo inválido se ignora y solo se busca solo si vienen los tres.
 */
export type Liga = { fecha: string; hora: string; total: string; completa: boolean };
type Params = Record<string, string | string[] | undefined>;

const primero = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";

function fecha(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return "";
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? v : "";
}

/** Acepta 15:49, 15:49:30 (soldAtLocal de Dodo IS), 1549 y 9:05; regresa HH:MM. */
function hora(v: string): string {
  const m = /^(\d{1,2}):?(\d{2})(?::\d{2})?$/.exec(v);
  if (!m || +m[1] > 23 || +m[2] > 59) return "";
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

function total(v: string): string {
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(v) || Number(v) <= 0) return "";
  return Number(v).toFixed(2);
}

export function leerLiga(p: Params): Liga {
  const r = { fecha: fecha(primero(p.fecha)), hora: hora(primero(p.hora)), total: total(primero(p.total)) };
  return { ...r, completa: Boolean(r.fecha && r.hora && r.total) };
}
