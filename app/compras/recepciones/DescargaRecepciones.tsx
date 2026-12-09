import type { SupabaseClient } from "@supabase/supabase-js";
import { BASE } from "@/lib/ruta";

/** Descarga de recepciones por periodo y sucursal (Excel, PDF o CSV). Formulario GET: el botón elige el formato. */
export async function DescargaRecepciones({ supabase, hoy }: { supabase: SupabaseClient; hoy: string }) {
  const { data: sucursales } = await supabase.from("sucursales").select("id, nombre").not("dodois_unit_id", "is", null).order("nombre")
    .returns<{ id: string; nombre: string }[]>();
  return (
    <details className="seccion">
      <summary><strong>Descargar recepciones</strong> · Excel, PDF o CSV con fecha, insumo, cantidad, proveedor, factura e importe sin IVA</summary>
      <form method="get" action={`${BASE}/compras/descargar`} className="formulario">
        <input type="hidden" name="tipo" value="recepciones" />
        <div className="rejilla">
          <div className="campo"><label htmlFor="rec-desde">Desde</label><input id="rec-desde" type="date" name="desde" defaultValue={`${hoy.slice(0, 7)}-01`} max={hoy} required /></div>
          <div className="campo"><label htmlFor="rec-hasta">Hasta</label><input id="rec-hasta" type="date" name="hasta" defaultValue={hoy} max={hoy} required /></div>
          <div className="campo"><label htmlFor="rec-sucursal">Sucursal</label>
            <select id="rec-sucursal" name="sucursal" defaultValue=""><option value="">Todas</option>{(sucursales ?? []).map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select></div>
        </div>
        <div className="acciones">
          <button className="boton" type="submit" name="formato" value="xlsx">Excel</button>
          <button className="boton boton-secundario" type="submit" name="formato" value="pdf">PDF</button>
          <button className="boton boton-secundario" type="submit" name="formato" value="csv">CSV</button>
          <small>Máximo un año por descarga.</small>
        </div>
      </form>
    </details>
  );
}
