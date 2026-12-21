import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// Guardia del share contra POS en Ventas → Delivery (antes Ventas → Rappi): lo filtrado entre lo filtrado + POS.
const leer = (r) => readFileSync(new URL(`../${r}`, import.meta.url), 'utf8');

test('Delivery carga la venta de Dodo IS del periodo y calcula el share con el agregador', () => {
  const p = leer('app/ventas/delivery/page.tsx');
  assert.match(p, /cargarVentaPos\(supabase,sucursal,desde,hasta\)/);
  assert.match(p, /shareRappiPos\(\{rappi:r\.venta,turbo:0,dodo:ventaPos,agregador\}\)/);
  assert.match(p, /Share \{nombre\} vs POS/);
  const d = leer('app/ventas/rappi/datos.ts');
  assert.match(d, /export async function cargarVentaPos\(/);
  assert.match(d, /from\("ventas_dia"\)\.select\("sucursal_id,fecha,total"\)/);
});

test('el tablero de agregadores deja un lugar para el share justo antes de las gráficas', () => {
  const p = leer('components/agregadores/PanelAgregador.tsx');
  assert.match(p, /share\?: ReactNode/);
  assert.match(p, /<\/section>\s*\{share\}\s*<div className="tablero-graficas">/);
});

test('Ventas → Rappi y Ventas → Uber Eats redirigen a Delivery con su filtro', () => {
  assert.match(leer('app/ventas/rappi/page.tsx'), /q\.set\("agregador","rappi"\);\s*redirect\(`\/ventas\/delivery\?\$\{q\}`\)/);
  assert.match(leer('app/ventas/uber/page.tsx'), /q\.set\("agregador","uber"\);\s*redirect\(`\/ventas\/delivery\?\$\{q\}`\)/);
});

test('la dona puede destacar al centro una parte que no es la mayor', () => {
  const d = leer('components/Dona.tsx');
  assert.match(d, /destacar\?: string/);
  assert.match(d, /rebanadas\.find\(\(r\) => r\.clave === destacar\)/);
});
