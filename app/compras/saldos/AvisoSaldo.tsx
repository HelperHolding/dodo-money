import Link from "next/link";
import { pesos } from "@/lib/formato";

/** Donde se captura un pago: recuerda el saldo a favor sin bloquear. `disponible` null: no se pudo leer. `factura`: la única a la que se aplicaría. */
export function AvisoSaldo({ disponible, proveedor, factura }: { disponible: number | null; proveedor: string; factura?: string }) {
  if (disponible === null) return <p className="aviso aviso-error" role="alert">No se pudo consultar el saldo a favor. Recarga la página.</p>;
  if (!(disponible > 0)) return null;
  return <p className="aviso aviso-info">{`Este proveedor tiene ${pesos(disponible)} a favor. Aplícalo a la factura antes de pagar. `}
    <Link href={factura ? `/compras/facturas/${factura}?pestana=pagos` : `/compras/proveedores/${proveedor}`} target="_blank">{factura ? "Ver la factura en otra pestaña" : "Ver el proveedor en otra pestaña"}</Link></p>;
}
