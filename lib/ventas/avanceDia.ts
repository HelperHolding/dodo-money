/**
 * Comparación del día en curso a la misma hora. «Hoy» a media jornada contra un día completo marca caídas que no existen:
 * el día de comparación (el mismo día de la semana pasada) se recorta a la hora del último pedido de hoy con el avance
 * por hora de sus propios pedidos, y con esa fracción se escala su venta del día.
 */
export type PedidoHora = { hora: string; total: number; agregador?: string | null };
export type Avance = { venta: number; pedidos: number };
export type ResumenComparable = { total: number; neta?: number; iva?: number; pedidos: number; ticket: number | null };

/** Minutos del día de operación: corta a las 4:00, así que de 00:00 a 03:59 va al final del día. */
export function minutosOperacion(hora: string): number {
  const [h, m] = hora.split(":").map(Number);
  const t = h * 60 + (m || 0);
  return h < 4 ? t + 24 * 60 : t;
}

/** La hora del último pedido ("HH:MM"), en orden del día de operación. null sin pedidos. */
export function ultimaHora(pedidos: readonly Pick<PedidoHora, "hora">[]): string | null {
  let mejor: string | null = null;
  for (const p of pedidos) if (mejor === null || minutosOperacion(p.hora) > minutosOperacion(mejor)) mejor = p.hora.slice(0, 5);
  return mejor;
}

/** Qué fracción de la venta y de los pedidos del día ya había ocurrido a la hora `corte` (incluida). null sin pedidos o sin venta. */
export function avanceDelDia(pedidos: readonly PedidoHora[], corte: string): Avance | null {
  const limite = minutosOperacion(corte);
  let venta = 0, ventaHasta = 0, hasta = 0;
  for (const p of pedidos) {
    venta += p.total;
    if (minutosOperacion(p.hora) <= limite) { ventaHasta += p.total; hasta++; }
  }
  if (!pedidos.length || venta <= 0) return null;
  return { venta: ventaHasta / venta, pedidos: hasta / pedidos.length };
}

/** Avance por canal: POS son los pedidos sin agregador y Rappi los de agregador; sin pedidos de un canal, el avance general. */
export function avancePorCanal(pedidos: readonly PedidoHora[], corte: string): { general: Avance | null; pos: Avance | null; rappi: Avance | null } {
  const general = avanceDelDia(pedidos, corte);
  return {
    general,
    pos: avanceDelDia(pedidos.filter((p) => !p.agregador), corte) ?? general,
    rappi: avanceDelDia(pedidos.filter((p) => !!p.agregador), corte) ?? general,
  };
}

/** El resumen del día de comparación recortado: venta, neta e IVA por la fracción de venta, pedidos por la de pedidos. */
export function recortar<T extends ResumenComparable>(r: T, a: Avance): T {
  const c = (n: number) => Math.round(n * 100) / 100;
  const total = c(r.total * a.venta), pedidos = r.pedidos * a.pedidos;
  return {
    ...r, total, pedidos,
    ...(r.neta === undefined ? {} : { neta: c(r.neta * a.venta) }),
    ...(r.iva === undefined ? {} : { iva: c(r.iva * a.venta) }),
    ticket: pedidos > 0 ? c(total / pedidos) : null,
  };
}

/** El mismo día de la semana pasada ("AAAA-MM-DD"). */
export const semanaPasada = (dia: string) => new Date(Date.parse(`${dia}T12:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);
