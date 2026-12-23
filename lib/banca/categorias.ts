/** Categorías de un movimiento bancario (puro): qué pide cada una, qué crea y qué le pasa al P&L. */
import type { Concepto } from "./conciliacion";

export type Categoria = "pago_factura" | "anticipo" | "gasto" | "comision_bancaria" | "comision_cobro" | "nomina" | "imss" | "deposito_efectivo"
  | "devolucion_proveedor" | "prestamo" | "capital" | "intereses" | "traspaso" | "otro";
type Lado = "cargo" | "abono";
/** `concepto` null: lo decide la base (pago, gasto) o lo elige la persona (otro). */
export const CATEGORIAS: readonly { clave: Categoria; nombre: string; lado: Lado | "ambos"; crea: boolean; concepto: Concepto | null; notaObligatoria: boolean }[] = [
  { clave: "pago_factura", nombre: "Pago de factura", lado: "cargo", crea: true, concepto: null, notaObligatoria: false },
  { clave: "anticipo", nombre: "Anticipo a proveedor", lado: "cargo", crea: true, concepto: null, notaObligatoria: false },
  { clave: "gasto", nombre: "Gasto sin factura", lado: "cargo", crea: true, concepto: null, notaObligatoria: false },
  { clave: "comision_bancaria", nombre: "Comisión bancaria", lado: "cargo", crea: true, concepto: "comisiones_bancarias", notaObligatoria: false },
  { clave: "comision_cobro", nombre: "Comisión de cobro (NetPay)", lado: "cargo", crea: false, concepto: "comisiones_cobro", notaObligatoria: true },
  { clave: "nomina", nombre: "Nómina", lado: "cargo", crea: false, concepto: "nomina", notaObligatoria: false },
  { clave: "imss", nombre: "IMSS e impuestos", lado: "cargo", crea: false, concepto: "imss_impuestos", notaObligatoria: true },
  { clave: "deposito_efectivo", nombre: "Depósito de efectivo", lado: "abono", crea: false, concepto: "deposito_efectivo", notaObligatoria: true },
  { clave: "devolucion_proveedor", nombre: "Devolución de proveedor", lado: "abono", crea: false, concepto: "proveedores", notaObligatoria: true },
  { clave: "prestamo", nombre: "Préstamo recibido", lado: "abono", crea: false, concepto: "prestamo_recibido", notaObligatoria: true },
  { clave: "capital", nombre: "Pago de capital", lado: "cargo", crea: false, concepto: "pago_capital", notaObligatoria: true },
  { clave: "intereses", nombre: "Intereses", lado: "ambos", crea: false, concepto: "intereses", notaObligatoria: true },
  { clave: "traspaso", nombre: "Traspaso entre cuentas", lado: "ambos", crea: false, concepto: "traspaso_interno", notaObligatoria: true },
  { clave: "otro", nombre: "Otro movimiento", lado: "ambos", crea: false, concepto: null, notaObligatoria: true },
];
export const categoria = (clave: string) => CATEGORIAS.find((c) => c.clave === clave);
export const categoriasDe = (lado: Lado) => CATEGORIAS.filter((c) => c.lado === "ambos" || c.lado === lado);
export const categoriaDeConcepto = (concepto: string): Categoria =>
  CATEGORIAS.find((c) => c.concepto === concepto)?.clave ?? "otro";

const pesos = (n: number) => n.toLocaleString("es-MX", { style: "currency", currency: "MXN" });
const MEMO = new Set(["insumos", "inversiones", "regalias"]);
export function frasePrevia({ categoria: c, total, iva, cuenta, concepto, aFavor = 0, facturas = 1 }: { categoria: Categoria; total: number; iva: number; cuenta: string | null; concepto?: string | null; aFavor?: number; /** Cuántas facturas se pagan. */ facturas?: number }) {
  const varias = facturas > 1, yaCuenta = varias ? "las facturas ya cuentan" : "la factura ya cuenta";
  const base = Math.round((total - iva) * 100) / 100;
  if (c === "anticipo") return `Se registrará un pago de ${pesos(total)} a favor de este proveedor. El P&L no cambia: el gasto cuenta cuando llegue la factura.`;
  if (c === "pago_factura" && aFavor > 0) return `Se registrará un pago de ${pesos(total)}: ${pesos(Math.round((total - aFavor) * 100) / 100)} ${varias ? "a las facturas" : "a la factura"} y ${pesos(aFavor)} a favor del proveedor. El P&L no cambia: ${yaCuenta}.`;
  if (c === "pago_factura") return `Se registrará un pago de ${pesos(total)} y bajará el saldo de ${varias ? "las facturas" : "la factura"}. El P&L no cambia: ${yaCuenta}.`;
  if (c === "gasto" && MEMO.has(cuenta ?? "")) return `Se registrará un documento pagado de ${pesos(total)}. Queda como dato informativo y no afecta el EBITDA.`;
  if (c === "gasto" || c === "comision_bancaria")
    return `Se registrará un gasto pagado de ${pesos(total)}. En el P&L entran ${pesos(base)}${c === "comision_bancaria" ? " en «Otros gastos»" : ""}${iva > 0 ? "; el IVA no cuenta como gasto" : ""}.`;
  if (c === "traspaso" || (c === "otro" && concepto === "traspaso_interno"))
    return "No crea pagos ni gastos, el P&L no cambia y queda fuera del Flujo de efectivo: es dinero entre cuentas propias.";
  const motivo = c === "nomina" ? " La nómina del P&L sale de Finanzas → Nómina." : c === "comision_cobro" ? " El P&L ya calcula esta comisión por porcentaje." : "";
  return `No crea pagos ni gastos y el P&L no cambia; solo entra al Flujo de efectivo.${motivo}`;
}
