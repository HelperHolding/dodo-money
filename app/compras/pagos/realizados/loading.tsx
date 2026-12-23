import { CargandoPagina } from "@/components/CargandoPagina";

/** Mientras cargan los pagos: la forma de la página en gris, nunca una pantalla en blanco. */
export default function Cargando() {
  return <CargandoPagina variante="lista" />;
}
