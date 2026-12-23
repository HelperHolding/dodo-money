// Descargas de Compras en Excel, PDF o CSV: recepciones de insumos de Dodo IS por periodo y sucursal, y la lista de
// Compras y facturas con los mismos filtros de la pantalla. Mismos permisos que la sección: admin y corporativo.
import { obtenerPerfil } from "@/lib/contexto";
import { fechaMX, hora, hoyCalendarioMX } from "@/lib/formato";
import { ETAPAS_COMPRA, filtrarDocumentosCompra } from "@/lib/compras/documentosCompra";
import { periodoRecepciones, reporteDocumentos, reporteRecepciones, type RecepcionReporte } from "@/lib/compras/reportesCompras";
import { descargar, esFormato } from "@/lib/reporteArchivos";
import { puedeVerCompras } from "@/lib/roles";
import { leerTodo } from "@/lib/ventas/paginar";
import { cargarDocumentos } from "../documentos/datos";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const texto = (mensaje: string, status: number) => new Response(mensaje, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

type Fila = {
  fecha: string; material: string; cantidad: number; unidad: string; precio: number; importe_sin_iva: number | null; factura_texto: string | null;
  clasificacion: RecepcionReporte["clasificacion"]; sucursales: { nombre: string } | null;
  proveedores: { razon_social: string; nombre_comercial: string | null } | null; facturas: { serie: string | null; folio: string | null } | null;
};

export async function GET(request: Request) {
  const { supabase, perfil } = await obtenerPerfil();
  if (!puedeVerCompras(perfil.rol)) return texto("Sin acceso", 403);
  const q = new URL(request.url).searchParams;
  const formato = q.get("formato");
  if (!esFormato(formato)) return texto("Formato inválido: csv, xlsx o pdf.", 400);
  const ahora = new Date().toISOString(), generado = `${fechaMX(ahora)} ${hora(ahora)}`, pie = `Dodo MX · ${perfil.nombre} · ${generado}`, hoy = hoyCalendarioMX();
  try {
    switch (q.get("tipo")) {
      case "recepciones": {
        const { desde, hasta } = periodoRecepciones(q.get("desde"), q.get("hasta"), hoy);
        const sucursal = q.get("sucursal") ?? "";
        let nombreSucursal: string | null = null;
        if (sucursal) {
          const { data } = await supabase.from("sucursales").select("nombre").eq("id", sucursal).maybeSingle<{ nombre: string }>();
          if (!data) return texto("Sucursal no encontrada.", 404);
          nombreSucursal = data.nombre;
        }
        const filas = await leerTodo<Fila>((d, h) => {
          let c = supabase.from("recepciones_dodo")
            .select("fecha, material, cantidad, unidad, precio, importe_sin_iva, factura_texto, clasificacion, sucursales(nombre), proveedores(razon_social, nombre_comercial), facturas(serie, folio)")
            .gte("fecha", desde).lte("fecha", hasta).gt("cantidad", 0);
          if (sucursal) c = c.eq("sucursal_id", sucursal);
          return c.order("fecha").order("id").range(d, h).returns<Fila[]>();
        });
        const datos: RecepcionReporte[] = filas.map((r) => ({
          fecha: r.fecha, sucursal: r.sucursales?.nombre ?? "", material: r.material, cantidad: Number(r.cantidad), unidad: r.unidad, precio: Number(r.precio),
          importe_sin_iva: r.importe_sin_iva === null ? null : Number(r.importe_sin_iva), clasificacion: r.clasificacion,
          proveedor: r.proveedores?.nombre_comercial ?? r.proveedores?.razon_social ?? null,
          factura: r.facturas ? `${r.facturas.serie ?? ""}${r.facturas.folio ?? ""}` || null : r.factura_texto,
        }));
        return descargar(reporteRecepciones(datos, { desde, hasta, sucursal: nombreSucursal, generado }), formato, pie);
      }
      case "documentos": {
        const { filas, razones, proveedores, sucursales } = await cargarDocumentos(supabase);
        const f = Object.fromEntries(q) as Record<string, string | undefined>;
        const docs = filtrarDocumentosCompra(filas, { ...f, canceladas: f.canceladas === "si" || f.estado === "cancelada" });
        const filtros = [
          f.etapa && f.etapa in ETAPAS_COMPRA ? `Etapa: ${ETAPAS_COMPRA[f.etapa as keyof typeof ETAPAS_COMPRA]}` : "",
          f.estado ? `Estado: ${f.estado.replace("_", " ")}` : "",
          f.empresa ? `Razón social: ${razones.find((e) => e.rfc === f.empresa)?.razon_social ?? f.empresa}` : "",
          f.proveedor ? `Proveedor: ${(() => { const p = proveedores.find((x) => x.id === f.proveedor); return p?.nombre_comercial ?? p?.razon_social ?? "?"; })()}` : "",
          f.sucursal ? `Destino: ${f.sucursal === "oficina" ? "Oficina" : sucursales.find((s) => s.id === f.sucursal)?.nombre ?? "?"}` : "",
          f.desde ? `Desde ${f.desde}` : "", f.hasta ? `Hasta ${f.hasta}` : "", f.q?.trim() ? `Búsqueda: «${f.q.trim()}»` : "",
          f.canceladas === "si" ? "Incluye canceladas" : "",
        ].filter(Boolean);
        return descargar(reporteDocumentos(docs, { filtros, generado, hoy }), formato, pie);
      }
      default: return texto("Tipo de reporte inválido.", 400);
    }
  } catch (e) {
    return texto(`No se pudo generar el reporte: ${(e as Error).message}`, 502);
  }
}
