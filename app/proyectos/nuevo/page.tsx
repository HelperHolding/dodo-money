import Link from "next/link";
import { redirect } from "next/navigation";
import { Aviso } from "@/components/Aviso";
import { EncabezadoPagina } from "@/components/EncabezadoPagina";
import { leerPersonas } from "@/app/tareas/datos";
import { obtenerPerfil } from "@/lib/contexto";
import { leerAperturas } from "../datos";
import { FormularioProyecto } from "../FormularioProyecto";

export default async function NuevoProyecto({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const { supabase, perfil } = await obtenerPerfil();
  if (perfil.rol !== "admin") redirect("/proyectos");
  const encabezado = <EncabezadoPagina titulo="Nuevo proyecto interno" info="Agrupa las tareas de un área o de un tema: RH, Marketing, reloj checador." />;
  let personas, aperturas;
  try { [personas, aperturas] = await Promise.all([leerPersonas(supabase, null), leerAperturas(supabase)]); }
  catch { return <>{encabezado}<p className="aviso aviso-error">No se pudo consultar a las personas o las aperturas. Vuelve a intentar en un momento.</p><Link href="/proyectos">Volver</Link></>; }
  return <>{encabezado}<Aviso error={error} /><FormularioProyecto personas={personas} aperturas={aperturas} /><Link href="/proyectos">Cancelar</Link></>;
}
