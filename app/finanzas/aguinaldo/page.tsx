import Link from "next/link";
import { Aviso } from "@/components/Aviso";
import { BotonEnviar } from "@/components/BotonEnviar";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { EstadoVacio } from "@/components/EstadoVacio";
import { obtenerPerfil } from "@/lib/contexto";
import { fechaTexto, hoyCalendarioMX, pesos } from "@/lib/formato";
import { resumenAguinaldo, type PagoAguinaldo } from "@/lib/finanzas/aguinaldo";
import { leerRazonesSociales } from "@/lib/compras/razonesSociales";
import { puedeEditarFinanzas } from "@/lib/roles";
import { leerTodo } from "@/lib/ventas/paginar";
import { leerPersonal } from "../personal/datos";
import { anularAguinaldo, registrarAguinaldo } from "./acciones";

/** Nómina → Aguinaldo: quién ya cobró su aguinaldo del año, con qué transferencia y comprobante. */
export default async function Aguinaldo({ searchParams }: { searchParams: Promise<{ anio?: string; ok?: string; error?: string }> }) {
  const q = await searchParams;
  const hoy = hoyCalendarioMX();
  const anio = /^\d{4}$/.test(q.anio ?? "") ? Number(q.anio) : Number(hoy.slice(0, 4));
  const { supabase, perfil } = await obtenerPerfil();
  const edita = puedeEditarFinanzas(perfil.rol);
  const [personas, pagos, { data: sucursales }, razones] = await Promise.all([
    leerPersonal(supabase),
    leerTodo<PagoAguinaldo>((d, h) => supabase.from("nomina_pagos").select("id, personal_id, empresa_rfc, monto, fecha, referencia, comprobante_ruta, anulado_en")
      .eq("concepto", "aguinaldo").eq("anio", anio).order("fecha").order("id").range(d, h).returns<PagoAguinaldo[]>()),
    supabase.from("sucursales").select("id, nombre").returns<{ id: string; nombre: string }[]>(),
    leerRazonesSociales(supabase),
  ]);
  const r = resumenAguinaldo(personas, pagos, anio);
  const lugar = new Map((sucursales ?? []).map((s) => [s.id, s.nombre]));
  const razon = new Map(razones.map((e) => [e.rfc, e.razon_social]));
  const activas = razones.filter((e) => e.activa);

  // Ligas de una hora para ver cada comprobante.
  const rutas = r.filas.flatMap((f) => f.pagos.map((p) => p.comprobante_ruta));
  const enlaces = new Map<string, string>();
  for (let i = 0; i < rutas.length; i += 100) {
    const { data } = await supabase.storage.from("nomina-comprobantes").createSignedUrls(rutas.slice(i, i + 100), 3600);
    for (const d of data ?? []) if (d.path && d.signedUrl) enlaces.set(d.path, d.signedUrl);
  }

  return (
    <>
      <EncabezadoPagina titulo="Aguinaldo" info="Pagos de aguinaldo a cada persona de Personal, con su comprobante. El P&L ya provisiona el aguinaldo cada mes: estos pagos se registran contra esa provisión y no suman gasto otra vez."
        acciones={<Link className="boton boton-secundario" href="/finanzas/personal">Perfiles de personal</Link>} />
      <Aviso ok={q.ok} error={q.error} />
      <form className="barra-filtros" method="get" aria-label="Año">
        <label htmlFor="anio" className="solo-lector">Año</label>
        <input id="anio" name="anio" type="number" min={2020} max={2100} defaultValue={anio} />
        <button className="boton boton-secundario boton-compacto" type="submit">Ver</button>
      </form>
      <div className="indicadores-marco"><section className="indicadores" aria-label={`Aguinaldo ${anio}`}>
        <div className="indicador"><span className="indicador-etiqueta">Pagado {anio}</span><strong className="indicador-valor">{pesos(r.total)}</strong><span className="indicador-detalle">{r.pagadas} {r.pagadas === 1 ? "persona" : "personas"}</span></div>
        <div className="indicador" data-alerta={r.sinPago ? "aviso" : undefined}><span className="indicador-etiqueta">Sin registrar</span><strong className="indicador-valor">{r.sinPago}</strong><span className="indicador-detalle">trabajaron en {anio} y no tienen pago</span></div>
      </section></div>

      {!r.filas.length && <EstadoVacio icono="bandeja" titulo="Nadie en Personal para este año" descripcion="Da de alta a las personas en Personal para registrar su aguinaldo." />}
      {r.filas.length > 0 && <section className="pagos-proveedor" aria-label={`Aguinaldo ${anio} por persona`}>
        <ul className="pagos-renglones">
          {r.filas.map((f) => (
            <li key={f.personal_id} className="pagos-renglon" data-alerta={f.activa && !f.pagado ? "si" : undefined}>
              <Link className="pagos-renglon-folio" href={`/finanzas/personal/${f.personal_id}`}>{f.nombre}</Link>
              <span className="pagos-renglon-fechas">
                {[f.puesto, f.sucursal_id ? lugar.get(f.sucursal_id) : "Oficina central"].filter(Boolean).join(" · ")}
                {f.pagos.map((p) => <span key={p.id}><br />{fechaTexto(p.fecha)} · {pesos(p.monto)} · {razon.get(p.empresa_rfc) ?? p.empresa_rfc} · ref. {p.referencia}</span>)}
              </span>
              <span className="pagos-renglon-estados">
                {!f.pagado && <span className="insignia" data-tono={f.activa ? "aviso" : undefined}>Sin registrar</span>}
                {!f.activa && <span className="insignia">Baja</span>}
                {f.pagos.map((p, i) => enlaces.get(p.comprobante_ruta)
                  ? <a key={p.id} className="insignia" href={enlaces.get(p.comprobante_ruta)} target="_blank" rel="noreferrer">{f.pagos.length > 1 ? `Comprobante ${i + 1}` : "Comprobante"}</a> : null)}
              </span>
              <strong className="pagos-renglon-monto">{f.pagado ? pesos(f.pagado) : "—"}</strong>
              {edita && f.pagos.length > 0 && <details className="pagos-renglon-accion"><summary>Anular</summary>
                {f.pagos.map((p) => <form key={p.id} action={anularAguinaldo} className="formulario">
                  <input type="hidden" name="id" value={p.id} /><input type="hidden" name="anio" value={anio} />
                  <label htmlFor={`motivo-${p.id}`}>Motivo para anular {pesos(p.monto)} del {fechaTexto(p.fecha)}</label>
                  <input id={`motivo-${p.id}`} name="motivo" required minLength={5} />
                  <BotonEnviar className="boton boton-secundario">Anular pago</BotonEnviar>
                </form>)}
              </details>}
            </li>
          ))}
        </ul>
      </section>}

      {edita && <details className="seccion" open={r.sinPago > 0}>
        <summary>Registrar pago de aguinaldo</summary>
        <form action={registrarAguinaldo} className="formulario">
          <input type="hidden" name="anio" value={anio} />
          <div className="rejilla">
            <div className="campo"><label htmlFor="ag-persona">Persona</label>
              <select id="ag-persona" name="personal_id" required defaultValue="">
                <option value="" disabled>Elige…</option>
                {r.filas.map((f) => <option key={f.personal_id} value={f.personal_id}>{f.nombre}{f.pagado ? ` · ya tiene ${pesos(f.pagado)}` : ""}</option>)}
              </select>
              <small>¿No aparece? Dala de alta en <Link href="/finanzas/personal">Personal</Link>.</small></div>
            <div className="campo"><label htmlFor="ag-empresa">Paga</label>
              <select id="ag-empresa" name="empresa" required defaultValue={(activas.find((e) => e.principal) ?? activas[0])?.rfc ?? ""}>
                {activas.map((e) => <option key={e.rfc} value={e.rfc}>{e.razon_social}</option>)}
              </select></div>
            <div className="campo"><label htmlFor="ag-monto">Monto</label><input id="ag-monto" name="monto" inputMode="decimal" required placeholder="0.00" /></div>
            <div className="campo"><label htmlFor="ag-fecha">Fecha del pago</label><input id="ag-fecha" name="fecha" type="date" max={hoy} min={`${anio}-01-01`} defaultValue={hoy} required /></div>
            <div className="campo"><label htmlFor="ag-ref">Clave de rastreo o referencia</label><input id="ag-ref" name="referencia" required maxLength={80} /></div>
            <div className="campo"><label htmlFor="ag-comprobante">Comprobante (PDF o foto)</label><input id="ag-comprobante" name="comprobante" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required /></div>
          </div>
          <BotonEnviar>Registrar pago</BotonEnviar>
        </form>
      </details>}
    </>
  );
}
