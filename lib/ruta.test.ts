import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Node strip-types requiere extensión explícita.
import { BASE, publica } from './ruta.ts';

test('ruta: prefija rutas internas de la app', () => {
  assert.equal(publica('/compras/adjuntos/1?ver=si'), `${BASE}/compras/adjuntos/1?ver=si`);
});
test('ruta: no prefija dos veces', () => {
  assert.equal(publica(`${BASE}/ventas`), `${BASE}/ventas`);
  assert.equal(publica(BASE), BASE);
});
test('ruta: deja igual URL completas, de protocolo relativo, blob:, data: y anclas', () => {
  for (const u of ['https://x.supabase.co/storage/v1/f.pdf', '//cdn.x/f.png', 'blob:abc', 'data:image/png;base64,AA', '#pie'])
    assert.equal(publica(u), u);
});
test('ruta: deja pasar vacíos', () => {
  assert.equal(publica(''), '');
  assert.equal(publica(undefined), undefined);
  assert.equal(publica(null), null);
});
