import Link from "next/link";
import { fechaTexto, pesos } from "@/lib/formato";
import type { Renglon } from "@/lib/banca/lista";
import styles from "./cuenta.module.css";

const TONO: Record<Renglon["estado"], string | undefined> = { Coincidencia: "info", Reconocido: "aviso", "Sin categorizar": undefined, Emparejado: "exito", Categorizado: "exito" };

export function Lista({ filas, elegido, enlace }: { filas: Renglon[]; elegido: string | null; enlace: (id: string) => string }) {
  return <ul className={styles.lista}>{filas.map((f) => <li key={f.id}>
    <Link href={enlace(f.id)} scroll={false} aria-current={elegido && f.movimientos.includes(elegido) ? "true" : undefined}>
      <span className={styles.texto}>{f.descripcion}<small>{fechaTexto(f.fecha)}{f.referencia.length > 1 && ` · ref. ${f.referencia}`}{f.movimientos.length > 1 && ` · ${f.movimientos.length} movimientos`}</small></span>
      <span className={styles.importe}><strong>{pesos(f.importe)}</strong><span className="insignia" data-tono={TONO[f.estado]}>{f.estado}</span></span>
    </Link>
  </li>)}</ul>;
}
