import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// Regreso al selector de marca de helperholding.com (no cierra sesión). URL completa: desde mx-portal.dodopizza.org
// no existe /entrar.
const leer = (r) => readFileSync(new URL(`../${r}`, import.meta.url), 'utf8');

test('el selector de marca es la URL completa de helperholding.com', () => {
  assert.match(leer('lib/ruta.ts'), /export const SELECTOR_MARCAS = "https:\/\/www\.helperholding\.com\/entrar";/);
});

test('el menú lateral ofrece «Cambiar de marca» junto a Mi contraseña y Salir', () => {
  const m = leer('components/Marco.tsx');
  assert.match(m, /<div className="lateral-acciones">[\s\S]*<a href=\{SELECTOR_MARCAS\}>Cambiar de marca<\/a>[\s\S]*cerrarSesion/);
});

test('el inicio de sesión ofrece «Elegir otra marca»', () => {
  assert.match(leer('app/login/page.tsx'), /<a className="login-otra-marca" href=\{SELECTOR_MARCAS\}>← Elegir otra marca<\/a>/);
  assert.match(leer('app/marca.css') + leer('app/globals.css'), /\.login-otra-marca \{/);
});
