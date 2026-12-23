// Descargas de Inventario: existencias (CSV), un conteo y las comparativas (mes contra mes, sucursales, cuadre) en
// Excel, PDF o CSV. Mismos permisos que la sección: admin y corporativo.
import { obtenerPerfil } from "@/lib/contexto";
import { fechaMX, hora, hoyCalendarioMX } from "@/lib/formato";
import { reporteExistencias } from "@/lib/inventarioReportes";
import { descargar, esFormato } from "@/lib/reporteArchivos";
import { puedeVerCompras } from "@/lib/roles";
import { comparativaMeses, comparativaSucursales, conteoValuado, cuadre, existenciasFiltradas, sucursalesLigadas } from "../datos";
import { leerComparativa } from "../comparativas/parametros";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const texto = (mensaje: string, status: number) => new Response(mensaje, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

export async function GET(request: Request) {
  const { supabase, perfil } = await obtenerPerfil();
  if (!puedeVerCompras(perfil.rol)) return texto("Sin acceso", 403);
  const q = new URL(request.url).searchParams;
  const formato = q.get("formato");
  if (!esFormato(formato)) return texto("Formato inválido: csv, xlsx o pdf.", 400);
  const ahora = new Date().toISOString(), generado = `${fechaMX(ahora)} ${hora(ahora)}`, pie = `Dodo MX · ${perfil.nombre} · ${generado}`;
  try {
    switch (q.get("tipo")) {
      case "existencias": {
        const d = await existenciasFiltradas(supabase, perfil.sucursal_id, Object.fromEntries(q));
        const nombres = new Map(d.sucursales.map((s) => [s.id, s.nombre]));
        return descargar(reporteExistencias(d.lista, (id) => nombres.get(id) ?? "", generado), formato, pie);
      }
      case "conteo": {
        const c = await conteoValuado(supabase, q.get("id") ?? "");
        return c ? descargar(c.reporte, formato, pie) : texto("Conteo no encontrado.", 404);
      }
      case "meses": case "sucursales": case "cuadre": {
        const p = leerComparativa(Object.fromEntries(q), await sucursalesLigadas(supabase), perfil.sucursal_id, hoyCalendarioMX());
        if (!p.sucursal) return texto("No hay sucursales ligadas a Dodo IS.", 404);
        const r = p.vista === "meses" ? await comparativaMeses(supabase, p.sucursal, p.mesAntes, p.mes)
          : p.vista === "sucursales" ? await comparativaSucursales(supabase, p.sucursales, p.mes)
          : await cuadre(supabase, p.sucursal, p.mes);
        return "error" in r ? texto(r.error, 404) : descargar(r.reporte, formato, pie);
      }
      default: return texto("Tipo de reporte inválido.", 400);
    }
  } catch (e) {
    return texto(`No se pudo generar el reporte: ${(e as Error).message}`, 502);
  }
}
