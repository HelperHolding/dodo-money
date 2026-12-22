"use client";
import Link from "next/link";
import { unstable_rethrow, useRouter } from "next/navigation";
import { Fragment, startTransition, useActionState, useEffect, useRef, useState, type FormEvent } from "react";
import { BotonEnviar } from "@/components/BotonEnviar";
import { fechaMX, fechaTexto, pesos } from "@/lib/formato";
import { categoria as definicion, categoriaDeConcepto, categoriasDe, frasePrevia, type Categoria } from "@/lib/banca/categorias";
import { CONCEPTOS } from "@/lib/banca/conciliacion";
import { aCentavos } from "@/lib/banca/formulario";
import { centavos, huellaDe, movimientosDe, pagosParecidos, proveedoresPara, seguirConfirmaciones, SIN_CONFIRMACIONES, sucursalesPara } from "@/lib/banca/panel";
import { CUENTAS_GASTO, CUENTAS_MEMO, NOMBRE_CUENTA } from "@/lib/finanzas/cuentas";
import { nombreFactura } from "@/lib/compras/facturas";
import { deshacerMovimiento, guardarMovimiento, type EstadoPanel } from "./acciones";
import type { DatosPanel } from "./datos";
import styles from "./cuenta.module.css";

type Props = { datos: DatosPanel; cuentaId: string; edita: boolean; cerrar: string; volver: string; solicitud: string };
type Mov = DatosPanel["movimientos"][number];
const VISIBLES = 40;
const SIN_RESPUESTA: EstadoPanel = {};
/** Todo se suma en centavos; `dinero` los muestra en pesos. */
const dinero = (c: number) => pesos(c / 100);
const neto = (ms: readonly Mov[]) => ms.reduce((t, m) => t + centavos(m.abono) - centavos(m.cargo), 0);
/** Para buscar sin acentos, comas ni signo de pesos. */
const plano = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f$,]/g, "").toLowerCase().trim();
const GRUPOS = [["operacion", "Operación"], ["inversion", "Inversión"], ["financiamiento", "Financiamiento"], ["excluido", "Fuera del flujo"]] as const;

/**
 * Envía sin el reinicio automático de React 19, que devuelve selects y casillas a su valor inicial aunque el estado diga
 * otra cosa: tras un error, la pantalla y lo enviado deben ser lo mismo. Si no hay respuesta, tampoco se pierde lo capturado.
 */
function useEnvio(accion: (previo: EstadoPanel, fd: FormData) => Promise<EstadoPanel>) {
  const [estado, enviar] = useActionState<EstadoPanel, FormData>(async (previo, fd) => {
    try { return await accion(previo, fd); } catch (e) {
      unstable_rethrow(e);
      return { error: "No hubo respuesta del servidor. Vuelve a intentarlo: no se registra dos veces.", para: String(fd.get("huella") ?? "") };
    }
  }, SIN_RESPUESTA);
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => enviar(fd));
  };
  return { estado, form: { action: enviar, onSubmit } };
}

export function PanelMovimiento(p: Props) {
  const router = useRouter(), titulo = useRef<HTMLHeadingElement>(null), origen = useRef<Element | null>(null);
  useEffect(() => {
    // Al cerrar, el teclado sigue en el renglón desde el que se abrió.
    const antes = (origen.current ??= document.activeElement);
    titulo.current?.focus();
    return () => { if (antes instanceof HTMLElement && (!document.activeElement || document.activeElement === document.body)) antes.focus({ preventScroll: true }); };
  }, []);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && !e.isComposing) router.push(p.cerrar, { scroll: false }); };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [router, p.cerrar]);
  return <aside className={styles.panel} aria-label="Movimiento">
    <header className={styles.panelCabecera}><h2 ref={titulo} tabIndex={-1}>{dinero(neto(p.datos.movimientos))}</h2><Link href={p.cerrar} scroll={false} className="boton boton-secundario boton-compacto">Cerrar</Link></header>
    <ul className={styles.movimientos}>{p.datos.movimientos.map((m) => <li key={m.id}><span>{fechaTexto(m.fecha)} · {m.descripcion}{m.referencia.length > 1 && <small> · ref. {m.referencia}</small>}</span><strong>{dinero(neto([m]))}</strong></li>)}</ul>
    {p.datos.tipo === "hecho" ? <Hecho {...p} datos={p.datos} /> : p.edita ? <Formulario {...p} datos={p.datos} /> : <p>Sin categorizar.</p>}
  </aside>;
}

function Hecho({ datos, edita, cuentaId, volver }: Props & { datos: Extract<DatosPanel, { tipo: "hecho" }> }) {
  const c = datos.conciliacion, { estado, form } = useEnvio(deshacerMovimiento), [motivo, setMotivo] = useState("");
  // El pago creado ya tiene su propio renglón.
  const emparejados = c.banca_conciliacion_documentos.filter((d) => !d.pago_id || d.pago_id !== c.pago_creado_id);
  return <>
    <dl className="tarjeta-datos">
      <dt>Concepto</dt><dd>{CONCEPTOS.find((x) => x.clave === c.concepto)?.nombre ?? c.concepto}</dd>
      {c.pago_creado_id && <><dt>Pago</dt><dd><Link href={`/compras/pagos/${c.pago_creado_id}`}>Ver el pago creado</Link></dd></>}
      {c.factura_creada_id && <><dt>Gasto</dt><dd><Link href={`/compras/facturas/${c.factura_creada_id}`}>Ver el gasto creado</Link></dd></>}
      {!c.pago_creado_id && emparejados.map((d, i) => <Fragment key={i}><dt>Emparejado con</dt><dd>{d.pago_id ? <Link href={`/compras/pagos/${d.pago_id}`}>Pago de {pesos(Math.abs(Number(d.monto)))}</Link>
        : <>{d.lote ? `Paidlot ${d.lote}` : d.ventas_dia ? `Venta del ${fechaTexto(d.ventas_dia.fecha)}` : "Nómina"}{d.monto != null && ` · ${pesos(d.monto)}`}</>}</dd></Fragment>)}
      {centavos(c.diferencia ?? 0) !== 0 && <><dt>Diferencia</dt><dd>{pesos(c.diferencia)}</dd></>}
      {c.nota && <><dt>Nota</dt><dd>{c.nota}</dd></>}
      <dt>Registró</dt><dd>{c.perfiles?.nombre ?? "Administración"} · {fechaTexto(fechaMX(c.creado_en))}</dd>
    </dl>
    {edita && <details><summary>Deshacer</summary><form {...form} className="formulario">
      <input type="hidden" name="id" value={c.id} /><input type="hidden" name="cuenta" value={cuentaId} /><input type="hidden" name="volver" value={volver} />
      <p>{c.factura_creada_id ? "Se anula el pago y se cancela el gasto. Si ya se convirtió a CFDI, la factura se conserva por pagar." : c.pago_creado_id ? "Se anula el pago y la factura recupera su saldo." : "Solo se separa; no se borra ningún documento."}</p>
      <label className="campo">Motivo<input name="motivo" required minLength={5} maxLength={1000} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></label>
      {estado.error && <p role="alert" className="aviso aviso-error">{estado.error}</p>}
      <BotonEnviar className="boton boton-alerta" pendiente="Deshaciendo…">Deshacer</BotonEnviar>
    </form></details>}
  </>;
}

function Formulario({ datos, cuentaId, volver, solicitud }: Props & { datos: Extract<DatosPanel, { tipo: "libre" }> }) {
  const s = datos.sugerencia, { estado, form } = useEnvio(guardarMovimiento);
  // La misma solicitud mientras el panel siga abierto: un doble clic o un reintento no registra dos veces.
  const [idSolicitud] = useState(solicitud);
  const [sugeridos] = useState(() => (s?.documentos ?? []).map((d) => (d.tipo === "rappi_lote" ? `rappi_lote:${d.importacionId}:${d.lote}` : `${d.tipo}:${d.id}`)).filter((k) => datos.candidatos.some((c) => c.clave === k)));
  const [modo, setModo] = useState<"emparejar" | "categorizar">(sugeridos.length ? "emparejar" : "categorizar"), [marcados, setMarcados] = useState(sugeridos), [buscar, setBuscar] = useState("");
  const [juntos, setJuntos] = useState(true);
  const [elegida, setElegida] = useState<Categoria>(s && !sugeridos.length ? (s.tipo === "comision_bancaria" ? "comision_bancaria" : categoriaDeConcepto(s.concepto)) : "pago_factura");
  const suc = sucursalesPara(datos.sucursales, datos.admiteOficina);
  const [v, setV] = useState({ proveedor: datos.proveedorSugerido ?? "", banco: datos.proveedorBanco ?? "", sucursal: suc.inicial, cuenta_pl: "", concepto: "", iva: "", nota: s?.tipo === "comision_bancaria" ? "" : s?.nota ?? "", concepto_flujo: s?.concepto ?? "otros_operacion" });
  const [montos, setMontos] = useState<Record<string, string>>({}), [conf, setConf] = useState(SIN_CONFIRMACIONES);
  const pon = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });

  // Al separar un grupo puede cambiar de cargo a abono: la categoría siempre es una de su lado.
  const ladoDe = (ms: readonly Mov[]) => (neto(ms) < 0 ? "cargo" as const : "abono" as const);
  const defs = categoriasDe(ladoDe(datos.movimientos.filter((m) => m.id === datos.elegido)));
  const cat = defs.some((c) => c.clave === elegida) ? elegida : defs[0].clave, def = definicion(cat)!;
  const { movimientos: movs, puedeJuntar } = movimientosDe({ ...datos, modo, categoria: cat, juntos });
  const total = Math.abs(neto(movs)), esComision = cat === "comision_bancaria", movIva = esComision ? movs.find((m) => m.id === s?.movimientoIva) : undefined;
  const iva = esComision ? centavos(movIva?.cargo ?? 0) : cat === "gasto" && v.iva.trim() ? aCentavos(v.iva) : 0;

  const proveedores = proveedoresPara(cat, datos.proveedores, datos.facturas), campoProveedor = esComision ? "banco" as const : "proveedor" as const;
  const proveedor = def.crea && proveedores.some((x) => x.id === v[campoProveedor]) ? v[campoProveedor] : "";
  const facturas = cat === "pago_factura" ? datos.facturas.filter((f) => f.proveedor_id === proveedor) : [], elegidas = facturas.filter((f) => f.id in montos);
  const aplicado = elegidas.reduce((t, f) => t + (aCentavos(montos[f.id]) ?? 0), 0);
  const marcarFactura = (f: { id: string; saldo: number }, si: boolean) => {
    const resto = Math.min(centavos(f.saldo), total - aplicado), { [f.id]: _, ...otros } = montos;
    setMontos(si ? { ...otros, [f.id]: resto > 0 ? (resto / 100).toFixed(2) : "" } : otros);
  };

  const huella = huellaDe({ categoria: cat, proveedor, movimientos: movs.map((m) => m.id), aplicaciones: elegidas.map((f) => [f.id, aCentavos(montos[f.id])] as const) });
  const vigentes = seguirConfirmaciones(conf, huella, estado);
  if (vigentes !== conf) setConf(vigentes);
  const pideOtroPago = vigentes.pedidas.includes("otro_pago");
  const parecidos = def.crea ? pagosParecidos(datos.candidatos, total, movs[0].fecha) : [];

  // Emparejar: lo marcado siempre está a la vista, porque es lo que se envía.
  const busca = plano(buscar), cerca = (c: { monto: number }) => Math.abs(centavos(c.monto) - total);
  const libres = datos.candidatos.filter((c) => !marcados.includes(c.clave) && plano(`${c.texto} ${c.fecha ?? ""} ${c.fecha ? fechaTexto(c.fecha) : ""} ${c.monto.toFixed(2)}`).includes(busca)).sort((a, b) => cerca(a) - cerca(b));
  const elegidos = datos.candidatos.filter((c) => marcados.includes(c.clave)), visibles = [...elegidos, ...libres.slice(0, VISIBLES)];
  const sumaElegida = elegidos.reduce((t, c) => t + centavos(c.monto), 0);
  // Con tarjeta, el depósito es la venta bruta; las comisiones del grupo no cuentan en la diferencia.
  const contra = elegidos[0]?.clave.startsWith("venta_dia") ? movs.reduce((t, m) => t + centavos(m.abono), 0) : total, diferencia = contra - sumaElegida;

  const campoNota = (obligatoria: boolean, minimo?: number) => <label className="campo">{obligatoria ? "Nota" : "Nota (opcional)"}<input name="nota" maxLength={800} minLength={minimo} required={obligatoria} value={v.nota} onChange={pon("nota")} /></label>;
  return <form {...form} className="formulario">
    <input type="hidden" name="solicitud" value={idSolicitud} /><input type="hidden" name="cuenta" value={cuentaId} /><input type="hidden" name="volver" value={volver} />
    <input type="hidden" name="modo" value={modo} /><input type="hidden" name="movimientos" value={movs.map((m) => m.id).join(",")} /><input type="hidden" name="huella" value={huella} />
    <div className="segmentos" role="group" aria-label="Qué hacer">{(["emparejar", "categorizar"] as const).map((m) => <button key={m} type="button" aria-pressed={modo === m} onClick={() => setModo(m)}>{m === "emparejar" ? "Emparejar" : "Categorizar"}</button>)}</div>
    {s?.nota && <p className="aviso aviso-info">Sugerencia: {s.nota}</p>}
    {puedeJuntar && <label className="casilla"><input type="checkbox" checked={juntos} onChange={(e) => setJuntos(e.target.checked)} />Registrar juntos los {datos.movimientos.length} movimientos</label>}
    {movs.length < datos.movimientos.length && <p>Se registra solo {movs[0].descripcion} por {dinero(total)}; lo demás sigue sin categorizar.</p>}
    {modo === "emparejar" ? <>
      <label className="campo">Buscar por nombre, fecha o monto<input type="search" value={buscar} onChange={(e) => setBuscar(e.target.value)} /></label>
      {!visibles.length && <p>{busca ? "Nada coincide con la búsqueda." : "No hay documentos disponibles."} Prueba con Categorizar.</p>}
      <ul className={styles.opciones}>{visibles.map((c) => <li key={c.clave}><label><input type="checkbox" name="documento" value={c.clave} checked={marcados.includes(c.clave)} onChange={(e) => setMarcados(e.target.checked ? [...marcados, c.clave] : marcados.filter((x) => x !== c.clave))} /><span>{c.texto}{c.fecha && <small> · {fechaTexto(c.fecha)}</small>}</span><strong>{pesos(c.monto)}</strong></label></li>)}</ul>
      {libres.length > VISIBLES && <p>Hay {libres.length - VISIBLES} más. Usa el buscador para encontrarlos.</p>}
      <p className={styles.previa}>{`Elegido ${dinero(sumaElegida)} de ${dinero(contra)} · diferencia ${dinero(diferencia)}`}</p>
      {campoNota(marcados.length > 0 && diferencia !== 0)}
    </> : <>
      <label className="campo">Categoría<select name="categoria" value={cat} onChange={(e) => setElegida(e.target.value as Categoria)}>{defs.map((c) => <option key={c.clave} value={c.clave}>{c.nombre}</option>)}</select></label>
      {def.crea && <><label className="campo">{esComision ? "Proveedor del banco" : "Proveedor"}<select name="proveedor" required value={proveedor} onChange={pon(campoProveedor)}><option value="">Elige…</option>{proveedores.map((x) => <option key={x.id} value={x.id}>{x.nombre}{!x.activo && " (inactivo)"}</option>)}</select></label>
        <small><Link href="/compras/proveedores/nuevo" target="_blank">Agregar un proveedor en otra pestaña</Link></small></>}
      {cat === "pago_factura" && <>
        {proveedor && !facturas.length && <p>No tiene facturas pendientes de esta razón social.</p>}
        <ul className={styles.opciones}>{facturas.map((f) => <li key={f.id}><label><input type="checkbox" checked={f.id in montos} onChange={(e) => marcarFactura(f, e.target.checked)} /><span>{nombreFactura(f)}<small> · vence {fechaTexto(f.vence_el)} · saldo {pesos(f.saldo)}</small></span></label>
          {f.id in montos && <input aria-label={`Monto para ${nombreFactura(f)}`} name={`aplicar_${f.id}`} inputMode="decimal" required value={montos[f.id]} onChange={(e) => setMontos({ ...montos, [f.id]: e.target.value })} />}</li>)}</ul>
        <p className={styles.previa}>{`Aplicado ${dinero(aplicado)} de ${dinero(total)}`}{aplicado !== total && ` · ${aplicado < total ? "faltan" : "sobran"} ${dinero(Math.abs(total - aplicado))}`}</p></>}
      {cat === "gasto" && <>
        <label className="campo">Cuenta del P&amp;L<select name="cuenta_pl" required value={v.cuenta_pl} onChange={pon("cuenta_pl")}><option value="">Elige…</option>{[...CUENTAS_GASTO, ...CUENTAS_MEMO].map((c) => <option key={c} value={c}>{NOMBRE_CUENTA[c]}</option>)}</select></label>
        <label className="campo">Concepto<input name="concepto" required minLength={3} maxLength={300} value={v.concepto} onChange={pon("concepto")} /></label>
        <label className="campo">IVA incluido (opcional)<input name="iva" inputMode="decimal" value={v.iva} onChange={pon("iva")} /></label></>}
      {movIva && <input type="hidden" name="movimiento_iva" value={movIva.id} />}
      {(cat === "gasto" || esComision) && <label className="campo">Sucursal<select name="sucursal" required={suc.obligatoria} value={v.sucursal} onChange={pon("sucursal")}><option value="">{suc.vacia}</option>{datos.sucursales.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>}
      {cat === "otro" && <label className="campo">Concepto de flujo<select name="concepto_flujo" value={v.concepto_flujo} onChange={pon("concepto_flujo")}>{GRUPOS.map(([g, n]) => <optgroup key={g} label={n}>{CONCEPTOS.filter((c) => c.grupo === g).map((c) => <option key={c.clave} value={c.clave}>{c.nombre}</option>)}</optgroup>)}</select></label>}
      {parecidos.map((c) => <p key={c.clave} className="aviso aviso-info">{`Ya hay un pago de ${pesos(c.monto)} a ${c.texto} del ${fechaTexto(c.fecha!)}. `}<button type="button" className="boton boton-secundario boton-compacto" onClick={() => { setMarcados([c.clave]); setBuscar(""); setJuntos(movs.length === datos.movimientos.length); setModo("emparejar"); }}>Emparejar con ese pago</button></p>)}
      {campoNota(def.notaObligatoria || pideOtroPago, pideOtroPago ? 5 : undefined)}
      <p className={styles.previa}>{iva === null || (iva > 0 && iva >= total) ? "Revisa el IVA: escribe un importe menor que el cargo, por ejemplo 16.00."
        : frasePrevia({ categoria: cat, total: total / 100, iva: iva / 100, cuenta: v.cuenta_pl || null, concepto: cat === "otro" ? v.concepto_flujo : null })}</p>
    </>}
    {estado.error && !(estado.pide && vigentes.vencida) && <p role="alert" className="aviso aviso-error">{estado.error}</p>}
    {modo === "categorizar" && vigentes.pedidas.map((k) => <label key={k} className="casilla"><input type="checkbox" name={k} value="si" checked={vigentes.marcadas.includes(k)}
      onChange={(e) => setConf({ ...vigentes, marcadas: e.target.checked ? [...vigentes.marcadas, k] : vigentes.marcadas.filter((x) => x !== k) })} />{k === "otro_pago" ? "Es otro pago" : "No es esta factura"}</label>)}
    <BotonEnviar>Guardar</BotonEnviar>
  </form>;
}
