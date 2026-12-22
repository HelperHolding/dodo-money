import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// Gráficas fijas del inicio: siempre visibles, con la venta del tablero y respetando quién ve qué sucursal.
const leer = (r) => readFileSync(new URL(`../${r}`, import.meta.url), 'utf8');

test('el inicio de sucursal las muestra a quien ve ventas; el gerente solo su sucursal', () => {
  const p = leer('app/(app)/page.tsx');
  assert.match(p, /puedeVerVentas\(perfil\.rol\) && <Suspense fallback=\{<VentasFijasCargando \/>\}>/);
  assert.match(p, /sucursal=\{veVentasDeTodas\(perfil\.rol\) \? null : sucursal\.id\}/);
});

test('la vista general (admin y corporativo) las muestra para toda la red', () => {
  const p = leer('app/corporativo/page.tsx');
  assert.match(p, /<VentasFijasInicio supabase=\{supabase\} sucursal=\{null\} nombre="Toda la red" \/>/);
});

test('usan la misma venta diaria del historial, una sola vez por petición, y no dependen de los filtros', () => {
  const c = leer('components/VentasFijasInicio.tsx');
  assert.match(c, /ventaDiariaCacheada\(supabase, sucursal, DESDE_HISTORIAL\)/);
  assert.doesNotMatch(c, /ventas_mes|searchParams/);
  assert.match(leer('app/ventas/datos.ts'), /export const ventaDiariaCacheada = cache\(ventaDiariaDesde\);/);
  assert.match(leer('components/DashboardVentasInicio.tsx'), /ventaDiariaCacheada\(supabase,red\?null:seleccion,DESDE_HISTORIAL\)/);
});

test('también van al final del tablero de Ventas (sucursal elegida) y de BI (toda la red)', () => {
  const v = leer('app/ventas/page.tsx');
  assert.match(v, /<VentasFijasInicio supabase=\{supabase\} sucursal=\{sucursal\} nombre=\{titulo \?\? "Toda la red"\} \/>\s*<\/Suspense>\s*<\/>/);
  const bi = leer('app/ventas/bi/page.tsx');
  assert.match(bi, /<VentasFijasInicio supabase=\{supabase\} sucursal=\{null\} nombre="Toda la red" \/>\s*<\/Suspense>\s*<\/FiltrosBI>/);
});
