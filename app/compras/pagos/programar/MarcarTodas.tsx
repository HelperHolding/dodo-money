"use client";
/** Marca o desmarca todas las facturas de un día; nada viene marcado por defecto. */
export function MarcarTodas({ grupo }: { grupo: string }) {
  const poner = (si: boolean) => document.querySelectorAll<HTMLInputElement>(`input[data-grupo="${grupo}"]`).forEach((c) => { c.checked = si; });
  return <span className="acciones"><button type="button" className="boton-enlace" onClick={() => poner(true)}>Marcar todas</button><button type="button" className="boton-enlace" onClick={() => poner(false)}>Desmarcar</button></span>;
}
