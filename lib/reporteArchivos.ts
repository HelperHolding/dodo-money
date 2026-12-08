/**
 * Convierte un `Reporte` (lib/inventarioReportes.ts) en .xlsx o .pdf y arma la respuesta de descarga.
 * El PDF va en carta horizontal, con el encabezado de columnas repetido en cada página y numeración al pie.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { Reporte, Valor } from "./inventarioReportes";
import type { Celda, HojaXlsx } from "./xlsx-escribir";
// @ts-expect-error Node strip-types requiere extensión explícita.
import { aCsv, textoCelda } from "./inventarioReportes.ts";
// @ts-expect-error Node strip-types requiere extensión explícita.
import { escribirXlsx } from "./xlsx-escribir.ts";

export type Formato = "csv" | "xlsx" | "pdf";
export const esFormato = (f: string | null): f is Formato => f === "csv" || f === "xlsx" || f === "pdf";

export function hojaReporte(r: Reporte): HojaXlsx {
  const celda = (v: Valor, tipo: Reporte["columnas"][number]["tipo"]): Celda =>
    v === null ? null : typeof v === "number" ? (tipo === "pesos" ? { valor: v, formato: "pesos" } : v) : v;
  const inicio = 2 + r.detalle.length;
  const filas: Celda[][] = [
    [r.titulo], ...r.detalle.map((d) => [d] as Celda[]), [],
    r.columnas.map((c) => c.titulo),
    ...r.filas.map((f) => f.map((v, i) => celda(v, r.columnas[i].tipo))),
    ...(r.totales ? [r.totales.map((v, i) => celda(v, r.columnas[i].tipo))] : []),
  ];
  return {
    nombre: r.titulo.slice(0, 31).replace(/[\\/?*[\]:]/g, "-"), filas, anchos: r.columnas.map((c) => c.ancho), inmovilizar: inicio + 1,
    negritas: [0, inicio, ...(r.totales ? [filas.length - 1] : [])],
    estilos: { 0: { negrita: true, tamano: 14 }, [inicio]: { fondo: "F4E3C3", negrita: true } },
  };
}

export const archivoXlsx = (r: Reporte) => escribirXlsx([hojaReporte(r)]);

/** Helvetica estándar solo escribe Latin-1: lo demás se cambia por algo legible. */
const limpiar = (s: string) => s.replace(/[−–—]/g, "-").replace(/→/g, "->").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

function recortar(texto: string, fuente: PDFFont, tamano: number, ancho: number) {
  if (fuente.widthOfTextAtSize(texto, tamano) <= ancho) return texto;
  let t = texto;
  while (t.length > 1 && fuente.widthOfTextAtSize(`${t}…`, tamano) > ancho) t = t.slice(0, -1);
  return `${t}…`;
}

export async function archivoPdf(r: Reporte, pie: string): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const normal = await pdf.embedFont(StandardFonts.Helvetica), negrita = await pdf.embedFont(StandardFonts.HelveticaBold);
  const [ANCHO, ALTO, M] = [792, 612, 28];
  const util = ANCHO - 2 * M, suma = r.columnas.reduce((t, c) => t + c.ancho, 0);
  // Con muchas columnas (cuadre, sucursales) la letra baja para que quepan.
  const tamano = r.columnas.length > 12 ? 6 : r.columnas.length > 8 ? 7 : 8, alto = tamano + 5;
  const anchos = r.columnas.map((c) => (c.ancho / suma) * util);
  const xs = anchos.map((_, i) => M + anchos.slice(0, i).reduce((t, a) => t + a, 0));
  const gris = rgb(0.35, 0.35, 0.35), tinta = rgb(0.1, 0.1, 0.1);
  let pagina: PDFPage, y = 0;

  const renglon = (valores: Valor[], fuente: PDFFont, fondo?: [number, number, number]) => {
    if (fondo) pagina.drawRectangle({ x: M, y: y - 3, width: util, height: alto, color: rgb(...fondo) });
    valores.forEach((v, i) => {
      const col = r.columnas[i], t = recortar(limpiar(textoCelda(v, col.tipo)), fuente, tamano, anchos[i] - 4);
      const x = col.tipo === "texto" ? xs[i] + 2 : xs[i] + anchos[i] - 2 - fuente.widthOfTextAtSize(t, tamano);
      pagina.drawText(t, { x, y, size: tamano, font: fuente, color: tinta });
    });
    y -= alto;
  };
  const nueva = (primera: boolean) => {
    pagina = pdf.addPage([ANCHO, ALTO]);
    y = ALTO - M - 8;
    if (primera) {
      pagina.drawText(recortar(limpiar(r.titulo), negrita, 14, util), { x: M, y, size: 14, font: negrita, color: tinta });
      y -= 18;
      for (const d of r.detalle) { pagina.drawText(recortar(limpiar(d), normal, 8, util), { x: M, y, size: 8, font: normal, color: gris }); y -= 11; }
      y -= 6;
    }
    renglon(r.columnas.map((c) => c.titulo), negrita, [0.96, 0.89, 0.76]);
  };

  nueva(true);
  r.filas.forEach((f, i) => {
    if (y < M + 20) nueva(false);
    renglon(f, normal, i % 2 ? [0.97, 0.97, 0.97] : undefined);
  });
  if (r.totales) { if (y < M + 20) nueva(false); renglon(r.totales, negrita, [0.93, 0.93, 0.93]); }
  if (!r.filas.length) pagina!.drawText("Sin renglones.", { x: M, y, size: 9, font: normal, color: gris });

  const paginas = pdf.getPages();
  paginas.forEach((p, i) => p.drawText(limpiar(`${pie} · ${i + 1} / ${paginas.length}`), { x: M, y: 14, size: 7, font: normal, color: gris }));
  return pdf.save();
}

const TIPOS: Record<Formato, string> = {
  csv: "text/csv; charset=utf-8", pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

/** Respuesta de descarga con el nombre del archivo (con acentos en filename*, sin ellos para navegadores viejos). */
export async function descargar(r: Reporte, formato: Formato, pie: string): Promise<Response> {
  const cuerpo = formato === "csv" ? aCsv(r) : formato === "xlsx" ? archivoXlsx(r) : await archivoPdf(r, pie);
  const nombre = `${r.archivo}.${formato}`;
  return new Response(typeof cuerpo === "string" ? cuerpo : Buffer.from(cuerpo), {
    headers: {
      "Content-Type": TIPOS[formato],
      "Content-Disposition": `attachment; filename="${nombre.normalize("NFD").replace(/[^\x20-\x7e]/g, "")}"; filename*=UTF-8''${encodeURIComponent(nombre)}`,
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    },
  });
}
