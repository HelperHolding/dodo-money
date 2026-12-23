"use server";
import { revalidatePath } from "next/cache";
import { leerMonto } from "@/lib/compras/pagos";
import { clienteAdmin, volver } from "../servidor";
import { BUCKET, rechazoSeguro, subirArchivo } from "../comprobante";

const txt = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const destino = (fd: FormData) => (/^\/compras\/(facturas|pagos|proveedores)\/[a-f\d-]{36}$/i.test(txt(fd, "volver_a")) ? txt(fd, "volver_a") : "/compras/pagos");
const MONTO_ILEGIBLE = "Escribe el monto con números, por ejemplo 1,250.50.";

/** Sin respuesta clara también se refresca, para que se vea lo que de verdad quedó antes de repetir. */
function terminar(ruta: string, error: { code?: string; message: string } | null, ok: string): never {
  if (error && error.code !== "P0001") console.error("Saldo a favor", error);
  if (error && rechazoSeguro(error)) volver(ruta, "error", error.code === "P0001" ? error.message : "No se pudo guardar. Inténtalo de nuevo.");
  revalidatePath("/compras", "layout");
  revalidatePath("/finanzas", "layout");
  return error ? volver(ruta, "error", "No se pudo confirmar si quedó guardado. Revisa el saldo antes de repetirlo.") : volver(ruta, "ok", ok);
}

export async function aplicarSaldo(fd: FormData) {
  const ruta = destino(fd), db = await clienteAdmin(ruta), monto = leerMonto(txt(fd, "monto"));
  if (!monto) volver(ruta, "error", MONTO_ILEGIBLE);
  const { error } = await db.rpc("aplicar_saldo", { p_solicitud: txt(fd, "solicitud"), p_origen: txt(fd, "origen"), p_id: txt(fd, "saldo"), p_factura: txt(fd, "factura"), p_monto: monto, p_fecha: txt(fd, "fecha") });
  terminar(ruta, error, "Saldo aplicado.");
}

export async function quitarSaldo(fd: FormData) {
  const ruta = destino(fd), db = await clienteAdmin(ruta);
  const { error } = await db.rpc("quitar_saldo_aplicado", { p_id: txt(fd, "id"), p_motivo: txt(fd, "motivo") });
  terminar(ruta, error, "Se quitó el saldo; la factura vuelve a deber ese monto.");
}

export async function anularReconocido(fd: FormData) {
  const ruta = destino(fd), db = await clienteAdmin(ruta);
  const { error } = await db.rpc("anular_saldo_reconocido", { p_id: txt(fd, "id"), p_motivo: txt(fd, "motivo") });
  terminar(ruta, error, "Saldo anulado.");
}

export async function registrarReconocido(fd: FormData) {
  const ruta = destino(fd), db = await clienteAdmin(ruta), monto = leerMonto(txt(fd, "monto")), archivo = fd.get("documento");
  if (!monto) volver(ruta, "error", MONTO_ILEGIBLE);
  if (!(archivo instanceof File) || !archivo.size) return volver(ruta, "error", "Adjunta el documento del proveedor.");
  const subida = await subirArchivo(db, archivo, "saldos", "documento");
  if ("error" in subida) return volver(ruta, "error", subida.error);
  const { error } = await db.rpc("registrar_saldo_reconocido", { p_datos: {
    solicitud: txt(fd, "solicitud"), proveedor: txt(fd, "proveedor"), empresa: txt(fd, "empresa"), fecha: txt(fd, "fecha"), monto,
    motivo: txt(fd, "motivo"), referencia: txt(fd, "referencia"), documento: subida.ruta,
  } });
  if (error && rechazoSeguro(error)) await db.storage.from(BUCKET).remove([subida.ruta]);
  terminar(ruta, error, "Saldo a favor registrado.");
}
