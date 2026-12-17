/**
 * Piezas de cada producto Rappi para costearlo. Cada nombre + opciones que manda Rappi es un producto distinto, y desde
 * que Delever arma el menú (9 dic 2026) casi todos llegan con nombres nuevos y sin vínculo. Si nadie ligó un producto,
 * se arma a partir del nombre: «Pepperoni · Tradicional Pepperoni 30 cm · Dip de Ranch» = Pepperoni Mediano + Dip Ranch.
 * Conservador: si algún pedazo del nombre no se reconoce o le falta el tamaño, el producto queda sin vínculo.
 * Puro, sin red.
 */
export type PiezaRappi = { dodo_id: number; cantidad: number; nombre: string };
export type ProductoVenta = { dodo_id: number; nombre: string };

type Tipo = "pizza" | "bebida" | "otro";
type Pedazo = { tipo: Tipo; base: string; clave: string | null };

const normalizar = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[^a-z0-9,.]+/g, " ").replace(/\.(?=\s|$)/g, "").replace(/\s+/g, " ").trim()
  .replace(/champinonas/g, "champinones");

/** «Tradicional» es la masa normal del catálogo; la Thin (T) nunca se elige sola. */
const TAMANO_PIZZA: Record<string, string> = { "30": "mediano", "35": "grande" };
/** Mismo producto con otro nombre en Rappi. */
const ALIAS_PIZZA: Record<string, string> = { "spicy ranch": "ranch picante" };
const MARCA_BEBIDA: Record<string, string> = {
  "coca cola": "coca cola", "coca cola light": "coca light", "coca light": "coca light",
  "coca cola zero": "coca zero", "coca zero": "coca zero", "coca cola sin azucar": "coca zero",
  fanta: "fanta", sprite: "sprite", "sidral mundet": "sidral mundet", "agua ciel": "agua ciel",
  "fuze tea": "fuze tea", "fuze tea limon ligero": "fuze tea",
};
const TAMANO_BEBIDA = (s: string) => /^(600 ?ml|0,6 ?l)$/.test(s) ? "0,6 l" : /^2 ?l$/.test(s) ? "2 l" : /^2[.,]5 ?l$/.test(s) ? "2.5 l" : null;
const RE_TAMANO_BEBIDA = /^(.*?) ?(600 ?ml|0,6 ?l|2[.,]5 ?l|2 ?l)$/;

/**
 * Combos de Rappi que se arman solos: cuántas pizzas y bebidas deben venir en las opciones. Si vienen menos (el formato
 * viejo junta refrescos iguales o no nombra la pizza), el combo queda para ligarse a mano.
 */
const COMBOS: Record<string, { pizzas: number; bebidas: number; otros: number }> = {
  "solo dodo coca cola": { pizzas: 1, bebidas: 1, otros: 0 },
  "plan duo coca cola": { pizzas: 1, bebidas: 2, otros: 0 },
  "go big": { pizzas: 1, bebidas: 1, otros: 0 },
  "dodo liguilla": { pizzas: 2, bebidas: 0, otros: 0 },
  "completo y dulce": { pizzas: 1, bebidas: 0, otros: 1 },
  "dodster go": { pizzas: 0, bebidas: 1, otros: 1 },
};

function indice(catalogo: readonly ProductoVenta[]) {
  const porClave = new Map<string, ProductoVenta | null>();
  for (const p of catalogo) { const k = normalizar(p.nombre); porClave.set(k, porClave.has(k) ? null : p); }
  const pizzas = new Set<string>();
  // Familias de pizza: las que tienen tamaño Pequeño o Mediano (las papas usan «Medium» y «Grande»).
  for (const k of porClave.keys()) { const m = /^(.+) (pequeno|mediano)$/.exec(k); if (m) pizzas.add(m[1]); }
  return { producto: (k: string) => porClave.get(k) ?? null, esPizza: (base: string) => pizzas.has(base) };
}
type Indice = ReturnType<typeof indice>;

/** Un pedazo del nombre; clave null = le falta el tamaño. undefined = no se reconoce. */
function leerPedazo(texto: string, ix: Indice): Pedazo | undefined {
  let m = /^(?:(tradicional|traditional|pizza) )?(.+?)(?: (30|35) ?cm)?$/.exec(texto);
  if (m) {
    const base = ALIAS_PIZZA[m[2]] ?? m[2];
    if (ix.esPizza(base)) return { tipo: "pizza", base, clave: m[3] ? `${base} ${TAMANO_PIZZA[m[3]]}` : null };
  }
  m = RE_TAMANO_BEBIDA.exec(texto);
  const marca = MARCA_BEBIDA[m ? m[1] : texto];
  if (marca) return { tipo: "bebida", base: marca, clave: m ? `${marca} ${TAMANO_BEBIDA(m[2])}` : null };
  if ((m = /^dip (?:de )?(.+?)(?: dip)?$/.exec(texto))) return { tipo: "otro", base: `dip ${m[1]}`, clave: `dip ${m[1]} dip` };
  if ((m = /^rolls (?:de|con) (manzana|pina)(?: (8|16))?$/.exec(texto))) return { tipo: "otro", base: `rolls ${m[1]}`, clave: `rolls con ${m[1]} ${m[2] ?? "8"}` };
  if ((m = /^dodster (.+?)(?: 1 pza)?$/.exec(texto)) && ix.producto(`dodster ${m[1]} 1 pza`)) return { tipo: "otro", base: `dodster ${m[1]}`, clave: `dodster ${m[1]} 1 pza` };
  if ((m = /^papas (gajo|francesas)(?: (240) ?g)?$/.exec(texto))) return { tipo: "otro", base: `papas ${m[1]}`, clave: m[2] ? `papas ${m[1]} grande` : null };
  return undefined;
}

/** Piezas por unidad de un producto Rappi a partir de su nombre; null si no se puede armar con certeza. */
export function piezasAutomaticas(nombre: string, catalogo: readonly ProductoVenta[]): PiezaRappi[] | null {
  const ix = indice(catalogo);
  const textos = nombre.split(" · ").map(normalizar).filter(Boolean);
  if (!textos.length) return null;
  // El primer pedazo es el título: el producto mismo («Pepperoni», «Pizza Quatro Quesos») o el nombre de un combo.
  const titulo = leerPedazo(textos[0], ix);
  const combo = titulo ? null : COMBOS[textos[0]];
  if (!titulo && !combo) return null;
  const pedazos: Pedazo[] = titulo ? [titulo] : [];
  for (const t of textos.slice(1)) {
    const previo = pedazos[pedazos.length - 1];
    // «30 cm», «600 ml» o «2 L» sueltos completan el pedazo anterior.
    const cm = /^(30|35) ?cm$/.exec(t);
    if (cm && previo?.tipo === "pizza" && !previo.clave) { previo.clave = `${previo.base} ${TAMANO_PIZZA[cm[1]]}`; continue; }
    const litros = TAMANO_BEBIDA(t);
    if (litros && previo?.tipo === "bebida" && !previo.clave) { previo.clave = `${previo.base} ${litros}`; continue; }
    const p = leerPedazo(t, ix);
    if (!p) return null;
    // «Pepperoni · Tradicional Pepperoni 30 cm», «Rolls de manzana · Rolls de manzana 8»: el título solo nombra el
    // producto que detallan las opciones.
    if (titulo && pedazos[0] === titulo && p.tipo === titulo.tipo && p.base === titulo.base) pedazos.shift();
    pedazos.push(p);
  }
  if (combo) {
    const cuenta = (tipo: Tipo) => pedazos.filter(p => p.tipo === tipo).length;
    if (cuenta("pizza") !== combo.pizzas || cuenta("bebida") !== combo.bebidas || cuenta("otro") < combo.otros) return null;
  }
  const piezas: PiezaRappi[] = [];
  for (const p of pedazos) {
    const producto = p.clave ? ix.producto(p.clave) : null;
    if (!producto) return null;
    const igual = piezas.find(x => x.dodo_id === producto.dodo_id);
    if (igual) igual.cantidad++; else piezas.push({ dodo_id: producto.dodo_id, cantidad: 1, nombre: producto.nombre });
  }
  return piezas.length ? piezas : null;
}

/**
 * Piezas de cada producto Rappi del catálogo: las capturadas a mano mandan, luego el vínculo simple y al final las
 * automáticas (marcadas con automatico). Sin ninguna, el producto queda sin piezas.
 */
export function resolverPiezasRappi<T extends { id: number; nombre: string; dodo_id: number | null }>(
  catalogo: readonly T[],
  manuales: readonly { rappi_producto_id: number; dodo_id: number; cantidad: number }[],
  productos: readonly ProductoVenta[],
): (T & { piezas?: PiezaRappi[]; automatico?: boolean })[] {
  const nombre = new Map(productos.map(p => [p.dodo_id, p.nombre]));
  const aMano = new Map<number, PiezaRappi[]>();
  for (const m of manuales) {
    const id = Number(m.rappi_producto_id);
    aMano.set(id, [...(aMano.get(id) ?? []), { dodo_id: m.dodo_id, cantidad: Number(m.cantidad), nombre: nombre.get(m.dodo_id) ?? `Producto ${m.dodo_id}` }]);
  }
  return catalogo.map(c => {
    const manual = aMano.get(Number(c.id));
    if (manual?.length) return { ...c, piezas: manual };
    if (c.dodo_id != null) return { ...c, piezas: [{ dodo_id: c.dodo_id, cantidad: 1, nombre: nombre.get(c.dodo_id) ?? `Producto ${c.dodo_id}` }] };
    const auto = piezasAutomaticas(c.nombre, productos);
    return auto ? { ...c, piezas: auto, automatico: true } : c;
  });
}
