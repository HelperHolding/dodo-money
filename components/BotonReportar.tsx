"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

/** Abre el alta de ticket con la página actual, para que la sección venga llena. */
export function BotonReportar({ className, children = "Reportar un problema" }: { className?: string; children?: React.ReactNode }) {
  const ruta = usePathname();
  const desde = ruta.startsWith("/soporte") ? "" : `?desde=${encodeURIComponent(ruta)}`;
  return <Link className={className} href={`/soporte/nuevo${desde}`}>{children}</Link>;
}
