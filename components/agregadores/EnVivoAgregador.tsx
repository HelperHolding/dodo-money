"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { hace } from "@/lib/ventas/agregador";

/** Cada cuánto se vuelve a leer la página en «Hoy en vivo» (el portal se lee cada 15 minutos). */
const REFRESCO_MS = 120_000;

/**
 * Barra de «Hoy en vivo» y «Semanas»: elige sucursal sin salir de la vista. En «Hoy en vivo» además dice cuándo se leyó el portal por última vez y vuelve a cargar la página cada
 * 2 minutos (como la pestaña de The Coffee). Si la última lectura tiene más de 45 minutos en horario de servicio, avisa.
 */
export function EnVivoAgregador({ ruta, vista = "hoy", sucursal, sucursales, ultima, nombre, extra }: {
  extra?: Record<string, string>; ruta: string; vista?: "hoy" | "semanas"; sucursal: string | null; sucursales: { id: string; nombre: string }[] | null; ultima: string | null; nombre: string;
}) {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    if (vista !== "hoy") return;
    const refresco = setInterval(() => iniciar(() => router.refresh()), REFRESCO_MS);
    const reloj = setInterval(() => setAhora(Date.now()), 30_000);
    return () => { clearInterval(refresco); clearInterval(reloj); };
  }, [router, vista]);
  const segundos = ultima ? Math.max(0, (ahora - Date.parse(ultima)) / 1000) : null;
  const horaMX = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Mexico_City" }).format(ahora));
  const atrasada = segundos !== null && segundos > 45 * 60 && horaMX >= 11 && horaMX <= 23;
  const elegir = (s: string) => {
    const q = new URLSearchParams({ ...extra, vista });
    if (s) q.set("sucursal", s);
    iniciar(() => router.push(`${ruta}?${q}`));
  };
  return (
    <div className="en-vivo-barra" aria-busy={pendiente}>
      {sucursales && (
        <label className="campo">Sucursal
          <select value={sucursal ?? ""} disabled={pendiente} onChange={(e) => elegir(e.target.value)}>
            <option value="">Todas las sucursales</option>
            {sucursales.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </select>
        </label>
      )}
      {vista === "hoy" && <p className="en-vivo-estado" role="status">
        <span className="en-vivo-punto" data-atrasada={atrasada ? "si" : undefined} aria-hidden="true" />
        {segundos === null ? `Sin lecturas del portal de ${nombre} hoy.` : `Última lectura del portal de ${nombre}: ${hace(segundos)}.`}
        {" "}Se actualiza sola cada 2 minutos.
        {atrasada && <strong> La lectura va atrasada: revisa el flujo de n8n o la sesión del portal.</strong>}
      </p>}
    </div>
  );
}
