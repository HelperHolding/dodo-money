import Link from "next/link";
import { moverMesTexto, nombreMes, semanasCalendario } from "@/lib/aperturasCalendario";
import { fechaTexto } from "@/lib/formato";
import type { AperturaLigada } from "@/lib/proyectos";
import { ESTADOS, clave, vencida, type Tarea } from "@/lib/tareas";

const DIAS = ["LUN", "MAR", "MIÉ", "JUE", "VIE", "SÁB", "DOM"];

/** Mes con las tareas en su vencimiento y el día en que abre cada apertura ligada. En celular solo salen los días con algo. */
export function CalendarioProyecto({ tareas, aperturas, mes, hoy, base }: { tareas: Tarea[]; aperturas: AperturaLigada[]; mes: string; hoy: string; base: string }) {
  const liga = (m: string) => `${base}?vista=calendario&mes=${m}`;
  const vivas = tareas.filter((t) => t.estado !== "cancelada"), sinFecha = vivas.filter((t) => !t.vence && t.estado !== "hecho");
  const dias = semanasCalendario(mes).flat();
  const hay = dias.some((d) => d.delMes && (vivas.some((t) => t.vence === d.dia) || aperturas.some((a) => a.desde === d.dia)));
  return <section className="seccion">
    <nav className="proyecto-mes" aria-label="Mes">
      <Link className="boton boton-secundario" href={liga(moverMesTexto(mes, -1))} aria-label="Mes anterior">‹</Link>
      <h2>{nombreMes(mes)}</h2>
      <Link className="boton boton-secundario" href={liga(moverMesTexto(mes, 1))} aria-label="Mes siguiente">›</Link>
      {mes !== hoy.slice(0, 7) && <Link href={liga(hoy.slice(0, 7))}>Hoy</Link>}
    </nav>
    {!hay && <p>Nada con fecha en este mes.</p>}
    <div className="proyecto-calendario">
      {DIAS.map((d) => <span key={d} className="proyecto-dia-nombre" aria-hidden="true">{d}</span>)}
      {dias.map(({ dia, delMes }) => {
        const ts = vivas.filter((t) => t.vence === dia), abren = aperturas.filter((a) => a.desde === dia);
        return <div key={dia} className="proyecto-dia" data-fuera={!delMes || undefined} data-hoy={dia === hoy || undefined} data-vacio={(!ts.length && !abren.length) || undefined}>
          <time dateTime={dia}><span className="proyecto-dia-corto">{Number(dia.slice(8))}</span><span className="proyecto-dia-largo">{fechaTexto(dia)}</span></time>
          {abren.map((a) => <span key={a.id} className="proyecto-evento" data-tipo="apertura">Abre {a.nombre}</span>)}
          {ts.map((t) => <Link key={t.id} href={`/tareas/${t.numero}`} className="proyecto-evento" data-estado={t.estado} data-vencida={vencida(t, hoy) || undefined}
            title={`${clave(t.numero)} · ${ESTADOS[t.estado]} · ${t.asignado}`}>{t.titulo}</Link>)}
        </div>;
      })}
    </div>
    {sinFecha.length > 0 && <><h3>Sin fecha</h3><ul>{sinFecha.map((t) => <li key={t.id}><Link href={`/tareas/${t.numero}`}>{t.titulo}</Link> · {t.asignado}</li>)}</ul></>}
  </section>;
}
