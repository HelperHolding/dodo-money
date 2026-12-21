import Link from "next/link";

export type VistaAgregador = "periodo" | "hoy" | "semanas";
export const vistaAgregador = (v: string | undefined): VistaAgregador => (v === "hoy" || v === "semanas" ? v : "periodo");

/**
 * Pastillas de vista de un agregador, como en la pestaña Rappi de The Coffee: «Periodo» (calendario y todo el tablero),
 * «Hoy en vivo» (se refresca sola) y «Semanas» (tendencia por semana completa). Conservan la sucursal elegida.
 */
export function VistasAgregador({ ruta, vista, sucursal, extra }: { ruta: string; vista: VistaAgregador; sucursal: string | null; extra?: Record<string, string> }) {
  const href = (v: VistaAgregador) => {
    const q = new URLSearchParams(extra);
    if (v !== "periodo") q.set("vista", v);
    if (sucursal) q.set("sucursal", sucursal);
    return q.size ? `${ruta}?${q}` : ruta;
  };
  const vistas: [VistaAgregador, string][] = [["periodo", "Periodo"], ["hoy", "Hoy en vivo"], ["semanas", "Semanas"]];
  return (
    <nav className="segmentos vistas-agregador" aria-label="Vista">
      {vistas.map(([v, nombre]) => <Link key={v} href={href(v)} aria-current={vista === v ? "page" : undefined}>{nombre}</Link>)}
    </nav>
  );
}
