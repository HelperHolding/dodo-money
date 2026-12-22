import type { SupabaseClient } from "@supabase/supabase-js";
import { GraficaAnios } from "@/components/GraficaAnios";
import { ventaDiariaCacheada } from "@/app/ventas/datos";
import { DESDE_HISTORIAL } from "@/lib/ventas/inicio";
import { ventasPorMes, ventasPorSemana } from "@/lib/ventas/ventasFijas";
import { hoyCalendarioMX, pesos } from "@/lib/formato";

/**
 * Las dos gráficas fijas del inicio: venta por semana y venta por mes. No dependen de los filtros de la página.
 * `sucursal` limita la venta a una sucursal (quien solo ve la suya); null es toda la red. La venta es la misma del
 * historial y del tablero de Ventas: Dodo IS con IVA, Rappi (subtotal del restaurante, sin repetir los días que Dodo IS
 * ya trae) y Uber Eats. Va dentro de un Suspense para no detener el resto del inicio.
 */
export async function VentasFijasInicio({ supabase, sucursal, nombre }: { supabase: SupabaseClient; sucursal: string | null; nombre: string }) {
  const hoy = hoyCalendarioMX();
  try {
    const venta = await ventaDiariaCacheada(supabase, sucursal, DESDE_HISTORIAL);
    const semanas = ventasPorSemana(venta, hoy, pesos), meses = ventasPorMes(venta, hoy, pesos);
    const anio = Number(hoy.slice(0, 4));
    return (
      <section className="seccion ventas-fijas" aria-labelledby="ventas-fijas-titulo">
        <div className="seccion-cabecera">
          <h2 id="ventas-fijas-titulo">Ventas por semana y por año</h2>
          <span className="insignia">{nombre}</span>
        </div>
        <p className="saldo-nota">
          Venta con IVA: Dodo IS, Rappi (subtotal del restaurante, antes de comisiones, sin repetir los días que Dodo IS ya trae) y Uber Eats,
          como el tablero de Ventas. Siempre muestran todo lo registrado; no siguen las fechas ni los demás filtros de esta página.
        </p>
        <section className="ventas-fijas-grafica" aria-labelledby="ventas-fijas-semana">
          <h3 id="ventas-fijas-semana">Ventas por semana</h3>
          <GraficaAnios titulo="Ventas por semana" eje="Semana del año (lunes a domingo)" serie={semanas} inicial={[anio]} />
        </section>
        <section className="ventas-fijas-grafica" aria-labelledby="ventas-fijas-anio">
          <h3 id="ventas-fijas-anio">Ventas por año</h3>
          <GraficaAnios titulo="Ventas por año" eje="Mes" serie={meses} />
        </section>
        <p className="saldo-nota">
          La barra rayada es la semana o el mes en curso: suma solo hasta hoy. Los periodos sin datos importados quedan vacíos.
          Pasa el mouse o toca una barra para ver el monto exacto; toca un año para mostrarlo u ocultarlo.
        </p>
      </section>
    );
  } catch {
    return <section className="seccion ventas-fijas"><h2>Ventas por semana y por año</h2><p className="aviso aviso-error">No se pudieron consultar las ventas. Intenta de nuevo más tarde.</p></section>;
  }
}

export function VentasFijasCargando() {
  return <section className="seccion ventas-fijas" aria-busy="true"><h2>Ventas por semana y por año</h2><p className="vacio">Cargando ventas…</p></section>;
}
