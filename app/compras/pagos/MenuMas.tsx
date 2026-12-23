import Link from "next/link";

/** Lo que no es el día a día: a un clic, fuera de la vista principal. `query` conserva la razón social y filtros. */
export function MenuMas({ edita, query }: { edita: boolean; query: string }) {
  const vista = (p: string) => `?${query ? `${query}&` : ""}pestana=${p}`;
  return (
    <details className="menu-mas">
      <summary className="boton boton-secundario">Más</summary>
      <ul>
        {edita && <li><Link href="/compras/pagos/nuevo">Registrar otro pago</Link></li>}
        <li><Link href="/compras/pagos/programar">Programar pagos</Link></li>
        <li><Link href="/compras/pagos/compromisos">Compromisos fijos</Link></li>
        <li><Link href="/compras/pagos/reservas">Reservas de bóveda</Link></li>
        <li><Link href={vista("calendario")}>Calendario y Excel</Link></li>
        <li><Link href={vista("complementos")}>Complementos de pago</Link></li>
      </ul>
    </details>
  );
}
