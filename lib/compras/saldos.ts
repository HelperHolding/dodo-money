/** Saldo a favor con un proveedor (puro): de dónde sale, en qué orden se ofrece y cuánto se propone. La base vuelve a validar todo. */
// @ts-expect-error Node strip-types requiere extensión explícita.
import { leerMonto } from "./pagos.ts";

export type SaldoFavor = {
  origen: "pago" | "reconocido"; id: string; proveedor_id: string; rfc: string; fecha: string; original: number; aplicado: number; disponible: number;
  orden_id: string | null; motivo: string | null; referencia: string | null; anticipo: boolean;
};
const centavos = (n: number) => Math.round(Number(n) * 100);

export const nombreSaldo = (s: Pick<SaldoFavor, "origen" | "anticipo">) => (s.origen === "reconocido" ? "Saldo reconocido" : s.anticipo ? "Anticipo" : "Pago de más");

/** Lo disponible de cada proveedor, en pesos; sin nada disponible no aparece. */
export function disponiblePorProveedor(saldos: readonly Pick<SaldoFavor, "proveedor_id" | "disponible">[]): Record<string, number> {
  const suma: Record<string, number> = {};
  for (const s of saldos) if (centavos(s.disponible) > 0) suma[s.proveedor_id] = (suma[s.proveedor_id] ?? 0) + centavos(s.disponible);
  return Object.fromEntries(Object.entries(suma).map(([id, c]) => [id, c / 100]));
}

/** Primero el anticipo de la orden de la factura; después, el más antiguo. */
export function ordenarSaldos(saldos: readonly SaldoFavor[], ordenes: readonly string[]): SaldoFavor[] {
  const deOrden = (s: SaldoFavor) => (s.orden_id && ordenes.includes(s.orden_id) ? 0 : 1);
  return saldos.filter((s) => centavos(s.disponible) > 0).sort((a, b) => deOrden(a) - deOrden(b) || a.fecha.localeCompare(b.fecha) || a.id.localeCompare(b.id));
}

export const montoPropuesto = (disponible: number, debe: number) => Math.max(0, Math.min(centavos(disponible), centavos(debe))) / 100;

/** Total que salió del banco, escrito a mano. Vacío: lo mismo que se aplica. */
export function sobranteDelPago(texto: string, aplicado: number, liquidadas: boolean): { total: number; aFavor: number; error: string | null } {
  const nada = { total: aplicado, aFavor: 0 };
  if (!texto.trim()) return { ...nada, error: null };
  const total = leerMonto(texto);
  if (total === null) return { ...nada, error: "Escribe el total pagado con números, por ejemplo 1,250.50." };
  const dif = centavos(total) - centavos(aplicado);
  if (dif < 0) return { ...nada, error: "El total pagado es menor que lo aplicado. Baja la cantidad de alguna factura." };
  if (dif > 0 && !liquidadas) return { ...nada, error: "Para dejar dinero a favor, primero liquida las facturas elegidas." };
  return { total, aFavor: dif / 100, error: null };
}
