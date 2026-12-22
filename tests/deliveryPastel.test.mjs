import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// La mezcla entre agregadores de Ventas → Delivery va en dos pasteles (venta y pedidos), con el color de cada agregador.
const leer = (r) => readFileSync(new URL(`../${r}`, import.meta.url), 'utf8');

test('Delivery muestra la mezcla en dos pasteles, no en barras', () => {
  const p = leer('app/ventas/delivery/page.tsx');
  assert.match(p, /<Pastel titulo="Venta" partes=\{AGREGADORES\.map\(a=>\(\{clave:a\.clave,etiqueta:a\.nombre,valor:mezcla\.venta\[a\.clave\],detalle:pesos\(mezcla\.venta\[a\.clave\]\),serie:a\.serie\}\)\)\}/);
  assert.match(p, /<Pastel titulo="Pedidos" partes=/);
  assert.doesNotMatch(p, /BarraApilada/);
});

test('el pastel aguanta una sola parte (círculo) o ninguna (aviso) y usa los colores por serie', () => {
  const c = leer('components/Pastel.tsx');
  assert.match(c, /rebanadas\.length === 1\s*\? <circle/);
  assert.match(c, /!rebanadas\.length \? <p className="vacio">/);
  const css = leer('app/marca.css');
  assert.match(css, /\.pastel-svg \[data-serie="2"\] \{ fill: var\(--serie-2\); \}/);
  assert.match(css, /\.pastel-svg \[data-serie="3"\] \{ fill: var\(--serie-3\); \}/);
});
