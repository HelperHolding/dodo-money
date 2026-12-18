/**
 * Aguinaldo: los pagos a cada persona de Personal, con su comprobante. El P&L ya lo provisiona cada mes
 * (PROVISION_NOMINA), así que estos pagos se registran contra la provisión y no suman gasto otra vez.
 */
import type { DatosPersonal, Persona } from "./personal";
// @ts-expect-error Node strip-types requiere extensión explícita.
import { leerMonto } from "../compras/pagos.ts";

export type PagoAguinaldo = {
  id: string; personal_id: string; empresa_rfc: string; monto: number; fecha: string; referencia: string;
  comprobante_ruta: string; anulado_en: string | null;
};
export type FilaAguinaldo = {
  personal_id: string; nombre: string; puesto: string; codigo: string; sucursal_id: string | null; activa: boolean;
  pagado: number; pagos: PagoAguinaldo[];
};

/** Los datos de la versión más reciente del perfil (la que no se sustituyó). */
export function datosVigentes(p: Persona): DatosPersonal | null {
  const vivas = p.personal_versiones.filter((v) => !v.sustituida_en).sort((a, b) => b.desde.localeCompare(a.desde));
  return vivas[0]?.datos ?? null;
}

/** Trabajó en algún momento del año: ingresó antes de que terminara y no se dio de baja antes de que empezara. */
export function trabajoEnAnio(d: DatosPersonal | null, anio: number): boolean {
  if (!d) return false;
  return (!d.ingreso || d.ingreso <= `${anio}-12-31`) && (!d.baja || d.baja >= `${anio}-01-01`);
}

const centavos = (n: number) => Math.round(n * 100);

/** Una fila por persona: quienes trabajaron en el año (pagados o no) y quien tenga un pago registrado aunque ya no esté. */
export function resumenAguinaldo(personas: readonly Persona[], pagos: readonly PagoAguinaldo[], anio: number) {
  const vigentes = pagos.filter((p) => !p.anulado_en);
  const filas: FilaAguinaldo[] = [];
  for (const p of personas) {
    const d = datosVigentes(p);
    const suyos = vigentes.filter((x) => x.personal_id === p.id).sort((a, b) => a.fecha.localeCompare(b.fecha));
    const activa = trabajoEnAnio(d, anio);
    if (!activa && !suyos.length) continue;
    filas.push({ personal_id: p.id, nombre: d?.nombre ?? p.codigo, puesto: d?.puesto ?? "", codigo: p.codigo, sucursal_id: p.sucursal_id, activa,
      pagado: suyos.reduce((s, x) => s + centavos(Number(x.monto)), 0) / 100, pagos: suyos });
  }
  filas.sort((a, b) => Number(b.pagado > 0) - Number(a.pagado > 0) || a.nombre.localeCompare(b.nombre, "es"));
  return {
    filas,
    total: filas.reduce((s, f) => s + centavos(f.pagado), 0) / 100,
    pagadas: filas.filter((f) => f.pagado > 0).length,
    sinPago: filas.filter((f) => f.activa && f.pagado === 0).length,
  };
}

export type DatosPagoAguinaldo = { anio: number; personal: string; empresa: string; monto: number; fecha: string; referencia: string };

/** Lee el formulario de pago; la base vuelve a validar todo. */
export function leerPagoAguinaldo(campo: (k: string) => string, hoy: string): { datos: DatosPagoAguinaldo } | { error: string } {
  const anio = Number(campo("anio"));
  if (!Number.isInteger(anio) || anio < 2020 || anio > 2100) return { error: "Elige el año del aguinaldo." };
  const personal = campo("personal_id");
  if (!personal) return { error: "Elige a la persona." };
  const empresa = campo("empresa");
  if (!empresa) return { error: "Elige la razón social que paga." };
  const monto = leerMonto(campo("monto"));
  if (monto === null || monto <= 0) return { error: "Revisa el monto: mayor que cero y hasta dos decimales." };
  const fecha = campo("fecha");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha > hoy) return { error: "La fecha del pago no puede ser futura." };
  if (fecha < `${anio}-01-01`) return { error: "La fecha no puede ser anterior al año del aguinaldo." };
  const referencia = campo("referencia");
  if (!referencia || referencia.length > 80) return { error: "Escribe la clave de rastreo o referencia (hasta 80 caracteres)." };
  return { datos: { anio, personal, empresa, monto, fecha, referencia } };
}
