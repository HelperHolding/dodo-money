import { Marco } from "@/components/Marco";
import { obtenerPerfil } from "@/lib/contexto";
export const dynamic = "force-dynamic";
/** Todos los puestos entran: cada quien ve los proyectos donde participa (la base decide cuáles). */
export default async function Layout({ children }: { children: React.ReactNode }) {
  const { perfil } = await obtenerPerfil();
  return <Marco perfil={perfil} titulo="Proyectos internos" detalle="RH, Marketing y otras áreas">{children}</Marco>;
}
