"use client";

import { ErrorPagina } from "@/components/ErrorPagina";

/** Si algo no cargó, se dice claramente en lugar de mostrar datos a medias. */
export default function ErrorBanca({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorPagina titulo="No pudimos cargar Banca" descripcion="Algunos datos no llegaron, así que no mostramos saldos ni movimientos a medias." error={error} reset={reset} />;
}
