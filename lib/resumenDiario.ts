// Resumen diario por correo (HD-26): qué entra en cada sección y cómo se ve. Sin base de datos: recibe lo que
// devuelve resumen_diario_datos.
// @ts-expect-error Node strip-types requiere extensión explícita.
import { cuentaRegresiva, ESTADOS as ESTADOS_ITEM, marcaItem, type ItemApertura } from "./aperturas.ts";
// @ts-expect-error Node strip-types requiere extensión explícita.
import { fechasVisita, type Visita } from "./aperturasVisitas.ts";
// @ts-expect-error Node strip-types requiere extensión explícita.
import { fechaTexto } from "./formato.ts";
// @ts-expect-error Node strip-types requiere extensión explícita.
import { escapar } from "./soporte/correo.ts";
// @ts-expect-error Node strip-types requiere extensión explícita.
import { clave as claveTarea, ESTADOS as ESTADOS_TAREA, SIN_SUCURSAL, type EstadoTarea } from "./tareas.ts";

export type ProyectoResumen = { id: string; sucursal: string; desde: string; hasta: string; total: number; terminados: number };
export type ItemResumen = {
  id: string; proyecto_id: string; clave: string; nombre: string; tipo: ItemApertura["tipo"]; estado: string; inicio: string | null; fin: string | null;
  hora_inicio: string | null; hora_fin: string | null; limite: string | null; responsable?: string | null;
};
export type TareaResumen = { numero: number; titulo: string; estado: EstadoTarea; vence: string; sucursal: string | null; proyecto?: string | null };
export type PersonaResumen = {
  id: string | null; nombre: string; para: string | null; externo: boolean; gerente: boolean;
  proyectos: string[]; items: ItemResumen[]; visitas: Visita[]; tareas: TareaResumen[];
};
export type DatosResumen = { proyectos: ProyectoResumen[]; gerencia: ItemResumen[]; personas: PersonaResumen[] };
export type CorreoResumen = { asunto: string; html: string; texto: string };

/** Vencidas que se listan en el correo personal; bloqueadas por apertura en el de gerente. El resto va como conteo. */
export const TOPE_VENCIDAS = 10;
const TOPE_BLOQUEADAS = 15;

const masDias = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const cuantas = (n: number, una: string, varias: string) => `${n} ${n === 1 ? una : varias}`;

/** Las actividades creadas a mano llevan un UUID completo; en el correo basta el primer tramo (MAN-8da91d90). */
const claveCorta = (c: string) => c.replace(/^(MAN-[0-9a-f]{8})(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i, "$1");

type Linea = { titulo: string; detalle: string; ruta: string | null; sucursal: string; fecha: string; hora: string };
type Bloque = { titulo: string; nota?: string; lineas: Linea[]; ligas?: { texto: string; ruta: string }[] };

const lineaItem = (i: ItemResumen, sucursal: string, fecha: string, conFecha: boolean): Linea => ({
  titulo: i.nombre, ruta: `/aperturas/${i.proyecto_id}/items/${i.id}`, sucursal, fecha, hora: i.hora_inicio ?? "",
  detalle: [claveCorta(i.clave), i.hora_inicio && i.hora_fin ? `${i.hora_inicio}–${i.hora_fin}` : null, ESTADOS_ITEM[i.estado] ?? i.estado, conFecha ? fechaTexto(fecha) : null].filter(Boolean).join(" · "),
});
const lineaTarea = (t: TareaResumen, conFecha: boolean): Linea => ({
  titulo: t.titulo, ruta: `/tareas/${t.numero}`, sucursal: t.sucursal ?? SIN_SUCURSAL, fecha: t.vence, hora: "",
  detalle: [claveTarea(Number(t.numero)), ESTADOS_TAREA[t.estado as EstadoTarea] ?? t.estado, t.proyecto ? `Proyecto ${t.proyecto}` : null, conFecha ? fechaTexto(t.vence) : null].filter(Boolean).join(" · "),
});

/** Reparte lo de una persona en hoy, próximos 2 días y vencidas. La fecha que cuenta es la límite; empezar o tener hora ese día también cuenta. */
export function repartir(p: PersonaResumen, proyectos: ProyectoResumen[], hoy: string): { hoy: Linea[]; proximos: Linea[]; vencidas: Linea[] } {
  const nombre = new Map(proyectos.map((x) => [x.id, x.sucursal])), hasta = masDias(hoy, 2);
  const r = { hoy: [] as Linea[], proximos: [] as Linea[], vencidas: [] as Linea[] };
  for (const v of p.visitas) for (const f of fechasVisita(v, hoy, hasta))
    (f === hoy ? r.hoy : r.proximos).push({ titulo: "Visita de obra", ruta: `/aperturas/${v.proyecto_id}`, sucursal: nombre.get(v.proyecto_id) ?? "Apertura", fecha: f, hora: v.hora_inicio,
      detalle: [`${v.hora_inicio}–${v.hora_fin}`, f === hoy ? null : fechaTexto(f)].filter(Boolean).join(" · ") });
  for (const i of p.items) {
    const limite = i.fin ?? i.inicio;
    if (!limite || marcaItem(i) === "listo") continue;
    const suc = nombre.get(i.proyecto_id) ?? "Apertura", inicio = i.inicio ?? limite;
    if (limite < hoy) r.vencidas.push(lineaItem(i, suc, limite, true));
    else if (limite === hoy || inicio === hoy || (i.hora_inicio && inicio <= hoy)) r.hoy.push(lineaItem(i, suc, hoy, false));
    else { const f = inicio > hoy ? inicio : limite; if (f <= hasta) r.proximos.push(lineaItem(i, suc, f, true)); }
  }
  for (const t of p.tareas) {
    if (t.vence < hoy) r.vencidas.push(lineaTarea(t, true));
    else if (t.vence === hoy) r.hoy.push(lineaTarea(t, false));
    else if (t.vence <= hasta) r.proximos.push(lineaTarea(t, true));
  }
  const orden = (a: Linea, b: Linea) => a.fecha.localeCompare(b.fecha) || (a.hora || "99").localeCompare(b.hora || "99");
  r.hoy.sort(orden); r.proximos.sort(orden);
  r.vencidas.sort((a, b) => b.fecha.localeCompare(a.fecha));
  return r;
}

type Gerencia = { proyecto: ProyectoResumen; cuando: string; vencidas: number; porPersona: string; bloqueadas: ItemResumen[] };
/** Por apertura sin terminar: cuántas vencidas tiene cada responsable y qué está bloqueado. */
export function resumenGerencia(d: DatosResumen, hoy: string): Gerencia[] {
  return d.proyectos.flatMap((proyecto) => {
    const cuando = cuentaRegresiva(proyecto.desde, proyecto.hasta, hoy, proyecto).texto;
    if (cuando === "Abierta") return [];
    const suyas = d.gerencia.filter((i) => i.proyecto_id === proyecto.id && marcaItem(i) !== "listo"), conteo = new Map<string, number>();
    const vencidas = suyas.filter((i) => (i.fin ?? i.inicio ?? hoy) < hoy);
    for (const i of vencidas) { const r = i.responsable?.trim() || "Sin responsable"; conteo.set(r, (conteo.get(r) ?? 0) + 1); }
    return [{ proyecto, cuando, vencidas: vencidas.length, bloqueadas: suyas.filter((i) => i.estado === "bloqueado"),
      porPersona: [...conteo].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es-MX")).map(([n, c]) => `${n} ${c}`).join(", ") }];
  });
}

/** El correo de una persona, o null si hoy no tiene nada que saber. `base` = dirección https de la app con su prefijo. */
export function armarResumenDiario(d: DatosResumen, p: PersonaResumen, hoy: string, base: string): CorreoResumen | null {
  const r = repartir(p, d.proyectos, hoy), gerencia = p.gerente && !p.externo ? resumenGerencia(d, hoy) : [];
  const hayGerencia = gerencia.some((g) => g.vencidas || g.bloqueadas.length);
  if (!r.hoy.length && !r.proximos.length && !r.vencidas.length && !hayGerencia) return null;

  const bloques: Bloque[] = [];
  bloques.push({ titulo: "Hoy", lineas: r.hoy, nota: r.hoy.length ? undefined : "Nada con fecha de hoy." });
  if (r.proximos.length) bloques.push({ titulo: "Próximos 2 días", lineas: r.proximos });
  if (r.vencidas.length) {
    const resto = r.vencidas.length - TOPE_VENCIDAS;
    bloques.push({ titulo: `Vencidas: ${r.vencidas.length}`, lineas: r.vencidas.slice(0, TOPE_VENCIDAS),
      nota: resto > 0 ? `Las ${TOPE_VENCIDAS} más recientes; hay ${resto} más.` : undefined,
      ligas: resto > 0 ? [...(p.tareas.length ? [{ texto: "Ver mis tareas", ruta: "/tareas" }] : []),
        ...d.proyectos.filter((x) => p.items.some((i) => i.proyecto_id === x.id)).map((x) => ({ texto: `Ver ${x.sucursal}`, ruta: `/aperturas/${x.id}` }))] : [] });
  }
  const suyos = p.gerente ? [] : d.proyectos.filter((x) => p.proyectos.includes(x.id)).map((x) => ({ x, t: cuentaRegresiva(x.desde, x.hasta, hoy, x).texto })).filter(({ t }) => t !== "Abierta");

  const liga = (ruta: string | null) => (ruta && !p.externo ? base + ruta : null);
  const a = (texto: string, ruta: string | null) => { const u = liga(ruta); return u ? `<a href="${escapar(u)}" style="color:#b83800">${escapar(texto)}</a>` : escapar(texto); };
  const h2 = (t: string) => `<h2 style="font-size:17px;color:#ff6900;margin:20px 0 6px">${escapar(t)}</h2>`;
  const gris = (t: string) => `<p style="margin:0 0 6px;color:#666;font-size:14px">${escapar(t)}</p>`;
  const html: string[] = [], txt: string[] = [];
  const porSucursal = (ls: Linea[]) => { const m = new Map<string, Linea[]>(); for (const l of ls) m.set(l.sucursal, [...(m.get(l.sucursal) ?? []), l]); return [...m].sort(([x], [y]) => Number(x === SIN_SUCURSAL) - Number(y === SIN_SUCURSAL) || x.localeCompare(y, "es-MX")); };

  for (const b of bloques) {
    html.push(h2(b.titulo)); txt.push(`\n${b.titulo.toUpperCase()}`);
    if (b.nota) { html.push(gris(b.nota)); txt.push(b.nota); }
    for (const [suc, ls] of porSucursal(b.lineas)) {
      html.push(`<p style="margin:10px 0 2px;font-weight:bold">${escapar(suc)}</p><ul style="margin:0;padding-left:20px">${ls.map((l) =>
        `<li style="margin:0 0 6px">${a(l.titulo, l.ruta)}<br><span style="color:#666;font-size:14px">${escapar(l.detalle)}</span></li>`).join("")}</ul>`);
      txt.push(`${suc}`, ...ls.map((l) => `- ${l.titulo} (${l.detalle})${liga(l.ruta) ? ` ${liga(l.ruta)}` : ""}`));
    }
    const ligas = p.externo ? [] : b.ligas ?? [];
    if (ligas.length) { html.push(`<p style="margin:6px 0 0">${ligas.map((l) => a(l.texto, l.ruta)).join(" · ")}</p>`); txt.push(...ligas.map((l) => `${l.texto}: ${base}${l.ruta}`)); }
  }
  if (suyos.length) {
    html.push(h2("Aperturas"), ...suyos.map(({ x, t }) => `<p style="margin:0 0 4px">${a(x.sucursal, `/aperturas/${x.id}`)}: ${escapar(t)}</p>`));
    txt.push("\nAPERTURAS", ...suyos.map(({ x, t }) => `${x.sucursal}: ${t}`));
  }
  if (gerencia.length) {
    html.push(h2("Resumen de gerente")); txt.push("\nRESUMEN DE GERENTE");
    for (const g of gerencia) {
      const linea = g.vencidas ? `${cuantas(g.vencidas, "vencida", "vencidas")}: ${g.porPersona}` : "Sin vencidas";
      const mas = g.bloqueadas.length - TOPE_BLOQUEADAS;
      html.push(`<p style="margin:10px 0 2px"><strong>${a(g.proyecto.sucursal, `/aperturas/${g.proyecto.id}`)}</strong> · ${escapar(g.cuando)}</p>`, gris(linea));
      txt.push(`${g.proyecto.sucursal} · ${g.cuando}`, linea);
      if (g.bloqueadas.length) {
        const ls = g.bloqueadas.slice(0, TOPE_BLOQUEADAS).map((i) => ({ i, quien: i.responsable?.trim() || "Sin responsable" }));
        html.push(`<p style="margin:0 0 2px">${escapar(cuantas(g.bloqueadas.length, "bloqueada", "bloqueadas"))}:</p><ul style="margin:0;padding-left:20px">${ls.map(({ i, quien }) =>
          `<li style="margin:0 0 4px">${a(i.nombre, `/aperturas/${i.proyecto_id}/items/${i.id}`)} · ${escapar(quien)}</li>`).join("")}${mas > 0 ? `<li>y ${mas} más</li>` : ""}</ul>`);
        txt.push(`${cuantas(g.bloqueadas.length, "bloqueada", "bloqueadas")}:`, ...ls.map(({ i, quien }) => `- ${i.nombre} · ${quien}`), ...(mas > 0 ? [`- y ${mas} más`] : []));
      }
    }
  }
  const pie = p.externo ? "Te llega porque tienes actividades en una apertura de Dodo Pizza. Si no quieres recibirlo, responde a este correo." : "Se manda cada mañana a las 7:30.";
  const asunto = `Tu día en Dodo MX · ${fechaTexto(hoy)} · ${[r.hoy.length ? `${r.hoy.length} para hoy` : null, r.vencidas.length ? cuantas(r.vencidas.length, "vencida", "vencidas") : null].filter(Boolean).join(", ") || (r.proximos.length ? "lo que viene" : "resumen de aperturas")}`;
  return { asunto,
    html: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.4;color:#2b2b2b;max-width:600px"><p style="margin:0">Buenos días, ${escapar(p.nombre)}. Esto es lo que tienes al ${escapar(fechaTexto(hoy))}.</p>
${html.join("\n")}
<p style="color:#777;font-size:13px;margin:24px 0 0">${escapar(pie)}${p.externo ? "" : ` Lo puedes apagar en ${a("Mi cuenta", "/cuenta")}.`}</p></div>`,
    texto: `Buenos días, ${p.nombre}. Esto es lo que tienes al ${fechaTexto(hoy)}.\n${txt.join("\n")}\n\n${pie}${p.externo ? "" : ` Lo puedes apagar en ${base}/cuenta`}` };
}
