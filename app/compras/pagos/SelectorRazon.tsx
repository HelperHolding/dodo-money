import Link from "next/link";
import { pesos } from "@/lib/formato";

const enlace = (query: Record<string, string | undefined>, rfc: string) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v && k !== "empresa") p.set(k, v);
  p.set("empresa", rfc);
  return `?${p.toString()}`;
};

/** Primero se elige desde qué razón social se paga; toda la página (y el pago) queda amarrada a ella y a su cuenta. */
export function SelectorRazon({ razones, actual, saldos, query }: {
  razones: { rfc: string; razon_social: string; cuenta: string | null }[]; actual: string; saldos: Map<string, number>; query: Record<string, string | undefined>;
}) {
  const elegida = razones.find((r) => r.rfc === actual);
  return (
    <section className="seccion pagos-razon-selector" aria-label="Razón social que paga">
      <nav className="segmentos" aria-label="Pagar desde">
        {razones.map((r) => (
          <Link key={r.rfc} href={enlace(query, r.rfc)} aria-current={r.rfc === actual ? "true" : undefined} scroll={false}>
            {r.razon_social}{saldos.has(r.rfc) && <small> · {pesos(saldos.get(r.rfc) ?? 0)}</small>}
          </Link>
        ))}
      </nav>
      {elegida && (elegida.cuenta
        ? <p className="pagos-cuenta">Pagas desde <strong>{elegida.razon_social}</strong> · {elegida.cuenta}</p>
        : <p className="pagos-cuenta aviso aviso-error">{elegida.razon_social} no tiene cuenta de pagos. Captúrala en <Link href="/compras/razones-sociales">Razones sociales</Link> para pagar por transferencia o tarjeta.</p>)}
    </section>
  );
}
