import { BotonEnviar } from "@/components/BotonEnviar";
import { fechaTexto } from "@/lib/formato";
import type { AperturaLigada, ProyectoInterno } from "@/lib/proyectos";
import type { Persona } from "@/app/tareas/datos";
import { guardarProyectoInterno } from "./acciones";

/** Alta y edición de un proyecto interno (solo admin). */
export function FormularioProyecto({ p, personas, aperturas }: { p?: ProyectoInterno; personas: Persona[]; aperturas: AperturaLigada[] }) {
  // Si el responsable actual ya no es elegible (baja), igual se muestra para poder guardar lo demás.
  const opciones = !p || personas.some((x) => x.id === p.responsable_id) ? personas : [{ id: p.responsable_id, nombre: `${p.responsable} (actual)`, rol: "" }, ...personas];
  const ligadas = new Set(p?.aperturas.map((a) => a.id));
  return (
    <form action={guardarProyectoInterno} className="formulario">
      {p && <><input type="hidden" name="id" value={p.id} /><input type="hidden" name="revision" value={p.revision} /></>}
      <div className="rejilla">
        <div className="campo"><label htmlFor="nombre">Nombre</label><input id="nombre" name="nombre" required minLength={2} maxLength={80} placeholder="RH" defaultValue={p?.nombre} /></div>
        <div className="campo"><label htmlFor="responsable_id">Responsable</label>
          <select id="responsable_id" name="responsable_id" required defaultValue={p?.responsable_id ?? ""}><option value="" disabled>Elige una persona</option>{opciones.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></div>
      </div>
      <div className="campo"><label htmlFor="descripcion">De qué trata</label><textarea id="descripcion" name="descripcion" rows={3} maxLength={2000} defaultValue={p?.descripcion ?? ""} /></div>
      {aperturas.length > 0 && <fieldset className="zona"><legend>Depende de estas aperturas (opcional)</legend>
        {aperturas.map((a) => <label key={a.id} className="casilla"><input type="checkbox" name="aperturas" value={a.id} defaultChecked={ligadas.has(a.id)} /> {a.nombre} · {fechaTexto(a.desde)}</label>)}
      </fieldset>}
      <BotonEnviar>{p ? "Guardar cambios" : "Crear proyecto"}</BotonEnviar>
    </form>
  );
}
