/** Reglas del panel de un movimiento (puras): qué se registra, qué opciones hay y cuándo vale una confirmación. */
import type { Categoria } from "./categorias";

export const centavos = (n: number) => Math.round(Number(n) * 100);

/** Oficina va primero y por omisión solo si la razón social la admite; si no, hay que elegir sucursal. */
export const sucursalesPara = (sucursales: readonly { id: string }[], admiteOficina: boolean) => ({
  vacia: admiteOficina ? "Oficina" : "Elige…", obligatoria: !admiteOficina, inicial: !admiteOficina && sucursales.length === 1 ? sucursales[0].id : "",
});

/** Un gasto nuevo no se registra a un proveedor dado de baja; una deuda que ya existe sí se paga. */
export function proveedoresPara<P extends { id: string; activo: boolean }>(categoria: Categoria, proveedores: readonly P[], facturas: readonly { proveedor_id: string }[]) {
  const deben = new Set(categoria === "pago_factura" ? facturas.map((f) => f.proveedor_id) : []);
  return proveedores.filter((p) => p.activo || deben.has(p.id));
}

type Grupo<M> = { movimientos: readonly M[]; elegido: string; sugerencia: { documentos: readonly unknown[]; movimientoIva?: string } | null };
/** Movimientos que se registran y si la persona puede juntar el grupo sugerido o separarlo. */
export function movimientosDe<M extends { id: string }>({ movimientos, elegido, sugerencia, modo, categoria, juntos }: Grupo<M> & { modo: "emparejar" | "categorizar"; categoria: Categoria | ""; juntos: boolean }) {
  const uno = movimientos.filter((m) => m.id === elegido);
  if (movimientos.length < 2) return { movimientos: [...movimientos], puedeJuntar: false };
  // Un depósito con sus comisiones se empareja completo; al categorizar, cada movimiento va por su lado.
  if (sugerencia?.documentos.length) return { movimientos: modo === "emparejar" ? [...movimientos] : uno, puedeJuntar: false };
  // La base liga cada pago o gasto a un solo movimiento; la comisión admite además su IVA.
  if (modo === "categorizar" && (categoria === "pago_factura" || categoria === "anticipo" || categoria === "gasto" || (categoria === "comision_bancaria" && !sugerencia?.movimientoIva))) return { movimientos: uno, puedeJuntar: false };
  return { movimientos: juntos ? [...movimientos] : uno, puedeJuntar: true };
}

/** Pagos sin conciliar por el mismo importe a ±7 días, de cualquier proveedor. Solo avisa: quien decide es la base. */
export function pagosParecidos<C extends { clave: string; fecha: string | null; monto: number }>(candidatos: readonly C[], total: number, fecha: string) {
  const dias = (c: C) => Math.abs(Date.parse(c.fecha!) - Date.parse(fecha)) / 864e5;
  return candidatos.filter((c) => c.clave.startsWith("pago:") && c.fecha && centavos(c.monto) === total && dias(c) <= 7).sort((a, b) => dias(a) - dias(b));
}

export type Confirmacion = "otro_pago" | "no_es_factura";
export type Confirmaciones = { huella: string; respuesta: object | null; pedidas: Confirmacion[]; marcadas: Confirmacion[]; /** Los datos cambiaron después de la advertencia. */ vencida: boolean };
export const SIN_CONFIRMACIONES: Confirmaciones = { huella: "", respuesta: null, pedidas: [], marcadas: [], vencida: false };
/** Lo que la base compara antes de advertir. Si cambia, las confirmaciones ya no valen. */
export const huellaDe = (d: { categoria: Categoria | ""; proveedor: string; movimientos: readonly string[]; aplicaciones: readonly (readonly [string, number | null])[] }) =>
  JSON.stringify([d.categoria, d.proveedor, d.movimientos, d.aplicaciones]);

/** Suma la confirmación que pide la última respuesta y borra todas si cambian los datos. Devuelve el mismo objeto si nada cambió. */
export function seguirConfirmaciones(c: Confirmaciones, huella: string, respuesta: { pide?: Confirmacion; para?: string }): Confirmaciones {
  if (c.huella === huella && c.respuesta === respuesta) return c;
  const n: Confirmaciones = c.huella === huella ? { ...c } : { huella, respuesta: c.respuesta, pedidas: [], marcadas: [], vencida: true };
  if (respuesta !== c.respuesta) {
    n.respuesta = respuesta; n.vencida = false;
    if (respuesta.pide && respuesta.para === huella && !n.pedidas.includes(respuesta.pide)) n.pedidas = [...n.pedidas, respuesta.pide];
  }
  return n;
}
