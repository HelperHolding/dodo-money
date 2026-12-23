import { NextRequest, NextResponse } from "next/server";
import { llaveValida } from "@/lib/correos/llave";
import { hoyCalendarioMX } from "@/lib/formato";
import { armarResumenDiario, type CorreoResumen, type DatosResumen } from "@/lib/resumenDiario";
import { BASE } from "@/lib/ruta";
import { crearClienteAdmin, urlInvitacion } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * n8n (7:30, 7:40 y 7:50 México) pide los resúmenes que faltan por mandar hoy, ya armados. Header x-api-key = SOPORTE_API_KEY.
 * Primero se arman y al final se apartan en la base: repetir la llamada no repite correos.
 */
export async function POST(req: NextRequest) {
  if (!llaveValida(req.headers.get("x-api-key"), process.env.SOPORTE_API_KEY)) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const admin = crearClienteAdmin(), hoy = hoyCalendarioMX(), base = new URL(urlInvitacion()).origin + BASE;
  const { data, error } = await admin.rpc("resumen_diario_datos", { p_fecha: hoy });
  if (error) { console.error("resumen_diario_datos", error.code); return NextResponse.json({ error: "No se pudo leer el resumen diario." }, { status: 500 }); }
  const datos = data as DatosResumen, correos = new Map<string, CorreoResumen & { para: string }>(), filas: { id: string; para: string; vacio: boolean }[] = [];
  for (const p of datos.personas) {
    if (!p.id || !p.para) continue;
    try {
      const c = armarResumenDiario(datos, p, hoy, base);
      filas.push({ id: p.id, para: p.para, vacio: !c });
      if (c) correos.set(p.id, { ...c, para: p.para });
    } catch (e) { console.error("resumen diario", p.id, e instanceof Error ? e.message : "error"); }
  }
  if (!filas.length) return NextResponse.json([]);
  const { data: tomados, error: et } = await admin.rpc("resumen_diario_tomar", { p_fecha: hoy, p_filas: filas });
  if (et) { console.error("resumen_diario_tomar", et.code); return NextResponse.json({ error: "No se pudieron apartar los correos." }, { status: 500 }); }
  return NextResponse.json(((tomados ?? []) as { envio_id: string | null; destinatario_id: string }[]).flatMap((t) => {
    const c = correos.get(t.destinatario_id);
    return t.envio_id && c ? [{ envio_id: t.envio_id, ...c }] : [];
  }));
}
