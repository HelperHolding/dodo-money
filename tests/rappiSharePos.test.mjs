import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// Guardia de «Share contra POS» en Ventas → Rappi: % total y dos donas (Rappi vs POS; POS, full service y Turbo).
const leer = (r) => readFileSync(new URL(`../${r}`, import.meta.url), 'utf8');

test('la página carga la venta de Dodo IS del periodo y calcula el share con el agregador', () => {
  const p = leer('app/ventas/rappi/page.tsx');
  assert.match(p, /cargarVentaPos\(supabase,sucursal,desde,hasta\)/);
  assert.match(p, /shareRappiPos\(\{rappi:total\+totalDodo,turbo:turboTotal,dodo:ventaPos,agregador\}\)/);
  assert.match(p, /diario=\{diario\} share=\{<ShareRappiPos share=\{share\}\/>\}\/>/);
  const d = leer('app/ventas/rappi/datos.ts');
  assert.match(d, /export async function cargarVentaPos\(/);
  assert.match(d, /from\("ventas_dia"\)\.select\("sucursal_id,fecha,total"\)/);
});

test('el share va justo debajo del resumen del periodo, antes de las gráficas', () => {
  assert.match(leer('app/ventas/rappi/PanelRappi.tsx'), /share\?: ReactNode/);
  // Rappi usa el tablero común de agregadores (también lo usa Uber Eats).
  const p = leer('components/agregadores/PanelAgregador.tsx');
  assert.match(p, /share\?: ReactNode/);
  assert.match(p, /<\/section>\s*\{share\}\s*<div className="tablero-graficas">/);
});

test('la sección muestra el % total y dos donas con su color por canal', () => {
  const c = leer('app/ventas/rappi/ShareRappiPos.tsx');
  assert.match(c, /Share Rappi vs POS/);
  assert.match(c, /porcentaje\(share\.share\)/);
  assert.match(c, /<Dona titulo="Rappi contra POS" destacar="rappi"/);
  assert.match(c, /<Dona titulo="POS, Rappi full service y Turbo" destacar="rappi-full"/);
  assert.match(c, /clave: "rappi-turbo"/);
  const css = leer('app/globals.css') + leer('app/marca.css');
  assert.match(css, /\.cat-rappi-full \{ --cat: var\(--dato-rappi, var\(--dato-2\)\); \}/);
  assert.match(css, /\.cat-rappi-turbo \{ --cat: var\(--dato-3\); \}/);
});

test('la dona puede destacar al centro una parte que no es la mayor', () => {
  const d = leer('components/Dona.tsx');
  assert.match(d, /destacar\?: string/);
  assert.match(d, /rebanadas\.find\(\(r\) => r\.clave === destacar\)/);
});
