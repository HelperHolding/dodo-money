"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { Icono } from "@/components/Icono";
import { cerrarSesion } from "@/app/login/actions";
import { SELECTOR_MARCAS } from "@/lib/ruta";

/** Iniciales para el círculo de la cuenta: primera letra de las dos primeras palabras del nombre. */
export function iniciales(nombre: string): string {
  const palabras = nombre.trim().split(/\s+/).filter(Boolean);
  return palabras.slice(0, 2).map((p) => p[0].toUpperCase()).join("") || "?";
}

/**
 * Pie del menú lateral: una sola fila con iniciales, nombre y puesto. Al tocarla se abre, arriba de la fila (el menú
 * lateral tiene scroll, por eso no flota), la lista de acciones con «Salir» al final. Se cierra al cambiar de página,
 * al tocar fuera o con Escape.
 */
export function MenuCuenta({ nombre, rol, reportar }: { nombre: string; rol: string; reportar: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const ruta = usePathname();

  useEffect(() => { if (ref.current) ref.current.open = false; }, [ruta]);
  useEffect(() => {
    const fuera = (e: PointerEvent) => {
      const d = ref.current;
      if (d?.open && !d.contains(e.target as Node)) d.open = false;
    };
    const escape = (e: KeyboardEvent) => {
      const d = ref.current;
      if (e.key === "Escape" && d?.open) { d.open = false; d.querySelector("summary")?.focus(); }
    };
    document.addEventListener("pointerdown", fuera);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", fuera); document.removeEventListener("keydown", escape); };
  }, []);

  return (
    <details ref={ref} className="cuenta">
      <summary className="cuenta-fila" aria-label={`Cuenta de ${nombre}: opciones`}>
        <span className="cuenta-iniciales" aria-hidden="true">{iniciales(nombre)}</span>
        <span className="cuenta-nombre">{nombre}<small>{rol}</small></span>
        <Icono nombre="selector" />
      </summary>
      <div className="cuenta-menu">
        {reportar}
        <Link className="cuenta-opcion" href="/cuenta"><Icono nombre="llave" />Mi contraseña</Link>
        <a className="cuenta-opcion" href={SELECTOR_MARCAS}><Icono nombre="intercambiar" />Cambiar de marca</a>
        <form action={cerrarSesion}><button type="submit" className="cuenta-opcion cuenta-salir"><Icono nombre="salir" />Salir</button></form>
      </div>
    </details>
  );
}
