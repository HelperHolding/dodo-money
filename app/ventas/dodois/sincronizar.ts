import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ErrorDodo, recepcionesDe, revisionesDe, tiemposDelDia, tokenDeAcceso, ventasDelDia } from "@/lib/dodois/cliente";
import { traducirRevision, ventanasInventarios } from "@/lib/dodois/inventarios";
import { ventanaMermas } from "@/lib/dodois/mermas";
import { DIAS_RECEPCIONES, traducirRecepciones, ventanaRecepciones } from "@/lib/dodois/recepciones";
import { sincronizarMermas } from "@/app/finanzas/mermas/sincronizar";
import { fechaASincronizar, tiemposDePedidos, traducirVentas, ventanaDelDia, type OrigenSincronizacion } from "@/lib/dodois/ventas";
import { tamanoPorNombre } from "@/lib/ventas/calculos";
import { ivaDe, resumirDias } from "@/lib/ventas/pedidos";

export type ResultadoDia = { tipo: "ventas" | "recepciones" | "mermas" | "inventarios"; sucursal: string; fecha: string; estado: "ok" | "omitido" | "error"; pedidos: number; total: number; mensaje: string };
const centavos = (n: number) => Math.round(n * 100) / 100;

async function registrar(admin: SupabaseClient, origen: OrigenSincronizacion, sucursalId: string | null, r: ResultadoDia, desconocidos: string[], inicio: string) {
  await admin.from("dodois_sincronizaciones").insert({
    inicio, fin: new Date().toISOString(), origen, tipo: r.tipo, sucursal_id: sucursalId, fecha: r.fecha, pedidos: r.pedidos, total: r.total,
    estado: r.estado, mensaje: r.mensaje || null, desconocidos,
  });
}

/** Trae de Dodo IS el día completo de cada sucursal ligada y lo guarda (o solo lo calcula con `simular`). */
export async function sincronizarVentas(admin: SupabaseClient, origen: OrigenSincronizacion, opciones: { fecha?: string; simular?: boolean; recepcionesHasta?: string } = {}): Promise<ResultadoDia[]> {
  const inicio = new Date().toISOString();
  const fecha = opciones.fecha ?? fechaASincronizar(origen, inicio);
  const resultados: ResultadoDia[] = [];
  let token: string;
  try {
    token = await tokenDeAcceso(admin);
  } catch (e) {
    const r: ResultadoDia = { tipo: "ventas", sucursal: "—", fecha, estado: "error", pedidos: 0, total: 0, mensaje: (e as Error).message };
    if (!opciones.simular) await registrar(admin, origen, null, r, [], inicio);
    return [r];
  }
  const { data: sucursales } = await admin.from("sucursales").select("id, nombre, m2_comedor, dodois_unit_id").not("dodois_unit_id", "is", null).order("nombre")
    .returns<{ id: string; nombre: string; m2_comedor: number | null; dodois_unit_id: string }[]>();
  if (!(sucursales ?? []).length) return [{ tipo: "ventas", sucursal: "—", fecha, estado: "omitido", pedidos: 0, total: 0, mensaje: "No hay sucursales ligadas a Dodo IS." }];

  for (const s of sucursales ?? []) {
    let desconocidos: string[] = [];
    let r: ResultadoDia;
    try {
      const ventas = await ventasDelDia(token, s.dodois_unit_id, ventanaDelDia(fecha));
      // Los tiempos de cocina van aparte: si fallan, las ventas se guardan igual y la base conserva los tiempos que ya tenía.
      let tiempos: ReturnType<typeof tiemposDePedidos> | undefined, sinTiempos = "";
      try {
        tiempos = tiemposDePedidos(await tiemposDelDia(token, s.dodois_unit_id, ventanaDelDia(fecha)));
      } catch (e) {
        sinTiempos = ` Sin tiempos de cocina: ${(e as Error).message}`;
      }
      const t = traducirVentas(ventas, { sucursalDeUnidad: new Map([[s.dodois_unit_id, s.id]]), tamanoDe: tamanoPorNombre, ivaDe, tiempos });
      desconocidos = t.desconocidos;
      const omitidos = (t.callCenter.pedidos ? ` ${t.callCenter.pedidos} pedidos de call center ignorados (${t.callCenter.total.toFixed(2)}); Rappi sale del portal.` : "") + sinTiempos;
      const pedidos = t.pedidos.filter((p) => p.fecha === fecha);
      const ids = new Set(pedidos.map((p) => p.dodo_id));
      const productos = t.productos.filter((x) => ids.has(x.pedido_id));
      const dia = resumirDias(
        pedidos.map((p) => ({ ...p, sucursal: s.id })),
        productos.map((x) => ({ pedido_id: x.pedido_id, nombre: x.nombre, precio: x.precio, combo: x.combo })))[0];
      const resumen = dia && {
        ...dia.resumen,
        venta_m2: s.m2_comedor ? centavos(dia.resumen.total / Number(s.m2_comedor)) : null,
        suma_productos: dia.productos.suma, productos: dia.productos.piezas,
      };
      if (opciones.simular) {
        r = { tipo: "ventas", sucursal: s.nombre, fecha, estado: "ok", pedidos: resumen?.pedidos ?? 0, total: resumen?.total ?? 0, mensaje: `Simulación: no se guardó.${omitidos}` };
      } else {
        const { data, error } = await admin.rpc("sincronizar_ventas_dodo", {
          p_sucursal: s.id, p_fecha: fecha, p_resumen: resumen ?? { pedidos: 0, total: 0, efectivo: 0, tarjeta: 0, en_linea: 0, iva: 0, venta_m2: null, suma_productos: 0, productos: 0 },
          p_desglose: dia?.desglose ?? [], p_pedidos: pedidos, p_productos: productos,
        });
        if (error) throw new Error(error.message);
        const estado = data === "ok" ? "ok" : "omitido";
        const mensaje = (data === "excel" ? "Día importado de Excel: se respeta." : data === "vacio" ? "Sin ventas todavía." : "") + omitidos;
        r = { tipo: "ventas", sucursal: s.nombre, fecha, estado, pedidos: resumen?.pedidos ?? 0, total: resumen?.total ?? 0, mensaje };
      }
    } catch (e) {
      r = { tipo: "ventas", sucursal: s.nombre, fecha, estado: "error", pedidos: 0, total: 0, mensaje: (e as Error).message };
      if (e instanceof ErrorDodo && e.reconectar) await admin.rpc("dodois_marcar_error", { p_mensaje: r.mensaje, p_reconectar: true });
    }
    resultados.push(r);
    if (!opciones.simular) await registrar(admin, origen, s.id, r, desconocidos, inicio);
  }
  // Recepciones de insumos: la ventana termina hoy (7 días con el cron; 31 en la noche o a mano), o en la fecha
  // pedida a mano para repasar un mes pasado que Dodo IS corrigió después.
  if (!opciones.simular) {
    const hoy = opciones.recepcionesHasta ?? fechaASincronizar("manual", inicio);
    const v = ventanaRecepciones(DIAS_RECEPCIONES[origen], hoy);
    for (const s of sucursales ?? []) {
      let r: ResultadoDia;
      try {
        const filas = traducirRecepciones(await recepcionesDe(token, s.dodois_unit_id, v), s.dodois_unit_id);
        const { data, error } = await admin.rpc("sincronizar_recepciones_dodo", { p_sucursal: s.id, p_desde: v.desde, p_hasta: v.hasta, p_renglones: filas });
        if (error) throw new Error(error.message);
        const x = data as { renglones: number; ligadas: number; pendientes: number; sin_proveedor: number; con_factura: number; varias: number };
        r = {
          tipo: "recepciones", sucursal: s.nombre, fecha: v.hasta, estado: "ok", pedidos: x.renglones,
          total: centavos(filas.reduce((t, f) => t + f.importe_sin_iva, 0)),
          mensaje: `${v.desde} a ${v.hasta}: ${x.ligadas} ligadas, ${x.pendientes} por revisar, ${x.sin_proveedor} sin proveedor, ${x.con_factura} con factura${x.varias ? `, ${x.varias} revisiones del Excel por repetir` : ""}`,
        };
      } catch (e) {
        r = { tipo: "recepciones", sucursal: s.nombre, fecha: v.hasta, estado: "error", pedidos: 0, total: 0, mensaje: (e as Error).message };
      }
      resultados.push(r);
      await registrar(admin, origen, s.id, r, [], inicio);
    }
  }
  // Mermas: una vez en la noche (o a mano) se reemplazan los últimos 3 días con lo que trae la API.
  if (!opciones.simular && (origen === "noche" || origen === "manual")) {
    const v = ventanaMermas(fechaASincronizar("manual", inicio))!;
    const mermas = await sincronizarMermas(admin, token, sucursales ?? [], v,
      async (dias, filas) => await admin.rpc("importar_mermas_dodo_api", { p_dias: dias, p_filas: filas }));
    for (const m of mermas) {
      const r: ResultadoDia = { tipo: "mermas", sucursal: m.sucursal, fecha: m.hasta, estado: m.estado, pedidos: m.filas, total: m.costo, mensaje: m.mensaje };
      resultados.push(r);
      await registrar(admin, origen, m.sucursal_id, r, [], inicio);
    }
  }
  // Inventarios terminados: una vez en la noche (o a mano) se guardan los de los últimos días; uno ya guardado se actualiza.
  if (!opciones.simular && (origen === "noche" || origen === "manual")) {
    const hoy = fechaASincronizar("manual", inicio);
    for (const s of sucursales ?? []) {
      let r: ResultadoDia;
      try {
        // Las últimas semanas, por las correcciones; los cierres de meses anteriores los trae el cuadre cuando los necesita.
        const revisiones: Awaited<ReturnType<typeof revisionesDe>> = [];
        for (const v of ventanasInventarios(hoy)) revisiones.push(...await revisionesDe(token, s.dodois_unit_id, v));
        const filas = [...new Map(revisiones.map((x) => [x.id, traducirRevision(x, s.id)])).values()];
        if (filas.length) {
          const { error } = await admin.from("inventarios_dodo").upsert(filas, { onConflict: "id" });
          if (error) throw new Error(error.message);
        }
        r = { tipo: "inventarios", sucursal: s.nombre, fecha: hoy, estado: "ok", pedidos: filas.length, total: 0,
          mensaje: filas.length ? `${filas.length} inventario(s): ${filas.map((f) => f.terminado_en.replace("T", " ").slice(0, 16)).join(", ")}` : "Sin inventarios nuevos en los últimos días." };
      } catch (e) {
        r = { tipo: "inventarios", sucursal: s.nombre, fecha: hoy, estado: "error", pedidos: 0, total: 0, mensaje: (e as Error).message };
      }
      resultados.push(r);
      await registrar(admin, origen, s.id, r, [], inicio);
    }
  }
  if (!opciones.simular) await admin.from("dodois_sincronizaciones").delete().lt("inicio", new Date(Date.now() - 60 * 86_400_000).toISOString());
  return resultados;
}
