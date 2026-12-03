import { BASE } from "@/lib/ruta";
import { sucursalFacturacion } from "@/lib/facturacion/servidor";
import { REGIMENES } from "@/lib/compras/proveedores";
import { leerLiga } from "@/lib/facturacion/liga";
import { Flujo } from "./Flujo";
import s from "./facturar.module.css";
export const dynamic = "force-dynamic";
// Las acciones de esta página pueden encadenar una búsqueda y una llamada a Facturapi de hasta 25 s.
export const maxDuration = 60;
export const metadata = { title: "Factura tu ticket · Dodo Pizza" };

// La liga del QR del ticket trae ?fecha=AAAA-MM-DD&hora=HH:MM&total=99.00 para prellenar y buscar sola.
export default async function Facturar({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sucursal, liga] = await Promise.all([sucursalFacturacion(), searchParams.then(leerLiga)]);
  return (
    <main className={s.pagina}>
      <header className={s.encabezado}><img src={`${BASE}/logo-dodo.png`} alt="Dodo Pizza" width={56} height={56} /><h1>Factura tu ticket</h1></header>
      <p className={s.nota}>Sucursal {sucursal.nombre}. Solo tickets del mes en curso.</p>
      <Flujo regimenes={REGIMENES} liga={liga} />
    </main>
  );
}
