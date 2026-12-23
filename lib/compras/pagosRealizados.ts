/** Lista de pagos realizados (puro): filtros en la URL y forma de la respuesta de `buscar_pagos`. */
import type { FormaPago } from "./proveedores";

export const FORMAS = ["transferencia", "efectivo", "tarjeta", "cheque"] as const;
export const ESTADOS = { "": "Todos", saldo: "Con saldo a favor", sin_emparejar: "Sin emparejar", anulados: "Anulados" } as const;
export type FiltrosPagos = { q: string; desde: string; hasta: string; proveedor: string; empresa: string; forma: string; estado: keyof typeof ESTADOS; pagina: number };
export type PagoRealizado = {
  id: string; fecha: string; proveedor: string; referencia: string | null; forma: FormaPago; monto: number; a_favor: number; disponible: number; anulado: boolean;
  emparejado: boolean | null; facturas: { id: string; serie: string | null; folio: string | null; uuid: string | null }[];
};
export type PaginaPagos = { total: number; suma: number; pagina: number; filas: PagoRealizado[] };

const UUID = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i, RFC = /^[A-ZÑ&]{3,4}\d{6}[A-Z\d]{3}$/;
const fecha = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v ? v : "");

export function leerFiltrosPagos(p: Record<string, string | string[] | undefined>): FiltrosPagos {
  const uno = (k: string) => { const v = p[k]; return (Array.isArray(v) ? v[0] : v) ?? ""; };
  const empresa = uno("empresa").trim().toUpperCase(), estado = uno("estado");
  return {
    q: uno("q").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 100), desde: fecha(uno("desde")), hasta: fecha(uno("hasta")),
    proveedor: UUID.test(uno("proveedor")) ? uno("proveedor") : "", empresa: RFC.test(empresa) ? empresa : "",
    forma: (FORMAS as readonly string[]).includes(uno("forma")) ? uno("forma") : "", estado: Object.hasOwn(ESTADOS, estado) ? (estado as FiltrosPagos["estado"]) : "",
    pagina: Math.max(1, Math.min(10000, Number.parseInt(uno("pagina"), 10) || 1)),
  };
}
/** Cambiar cualquier filtro regresa a la primera página. */
export function queryPagos(f: FiltrosPagos, cambios: Partial<FiltrosPagos> = {}): string {
  const x = { ...f, pagina: 1, ...cambios }, p = new URLSearchParams();
  for (const k of ["q", "desde", "hasta", "proveedor", "empresa", "forma", "estado"] as const) if (x[k]) p.set(k, x[k]);
  if (x.pagina > 1) p.set("pagina", String(x.pagina));
  return p.toString();
}
