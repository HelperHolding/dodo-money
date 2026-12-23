import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// Guardia del menú de cuenta: en el pie del menú lateral una sola fila (iniciales, nombre y puesto); al tocarla se abre,
// arriba de la fila, la lista de acciones con ícono y «Salir» al final, separado y en rojo.
const leer = (r) => readFileSync(new URL(`../${r}`, import.meta.url), 'utf8');
const css = leer('app/globals.css') + leer('app/marca.css');

test('el pie del menú lateral es el menú de cuenta, con Reportar dentro', () => {
  const m = leer('components/Marco.tsx');
  assert.match(m, /<MenuCuenta nombre=\{perfil\.nombre\} rol=\{NOMBRE_ROL\[perfil\.rol\]\}/);
  assert.match(m, /reportar=\{<BotonReportar className="cuenta-opcion"/);
  assert.doesNotMatch(m, /lateral-acciones|lateral-usuario/);
});

test('el menú de cuenta es una fila que abre la lista de acciones y se cierra sola', () => {
  const c = leer('components/MenuCuenta.tsx');
  assert.match(c, /^"use client";/);
  assert.match(c, /<details ref=\{ref\} className="cuenta">/);
  assert.match(c, /<summary className="cuenta-fila"/);
  assert.match(c, /className="cuenta-iniciales" aria-hidden="true">\{iniciales\(nombre\)\}/);
  assert.match(c, /<Link className="cuenta-opcion" href="\/cuenta"><Icono nombre="llave" \/>Mi contraseña<\/Link>/);
  assert.match(c, /<a className="cuenta-opcion" href=\{SELECTOR_MARCAS\}><Icono nombre="intercambiar" \/>Cambiar de marca<\/a>/);
  assert.match(c, /<form action=\{cerrarSesion\}><button type="submit" className="cuenta-opcion cuenta-salir"><Icono nombre="salir" \/>Salir<\/button><\/form>/);
  // Se cierra al cambiar de página, al tocar fuera y con Escape.
  assert.match(c, /usePathname\(\)/);
  assert.match(c, /addEventListener\("pointerdown"/);
  assert.match(c, /e\.key === "Escape"/);
});

test('las iniciales salen de las dos primeras palabras del nombre', async () => {
  const c = leer('components/MenuCuenta.tsx');
  const fn = c.match(/export function iniciales\(nombre: string\): string \{([\s\S]*?)\n\}/);
  assert.ok(fn, 'falta iniciales()');
  const iniciales = new Function('nombre', fn[1]);
  assert.equal(iniciales('Sebastián Cervera'), 'SC');
  assert.equal(iniciales('  julio  '), 'J');
  assert.equal(iniciales(''), '?');
});

test('los íconos nuevos existen y los estilos usan tokens del menú', () => {
  const i = leer('components/Icono.tsx');
  for (const n of ['ayuda', 'llave', 'intercambiar', 'salir', 'selector']) assert.match(i, new RegExp(`\\n  ${n}: \\[`), n);
  assert.match(css, /\.cuenta \{[^}]*flex-direction: column-reverse/);
  assert.match(css, /\.cuenta-menu \{[^}]*background: var\(--superficie\)[^}]*border: 1px solid var\(--menu-linea\)/);
  assert.match(css, /\.cuenta-iniciales \{[^}]*background: var\(--accion-suave\)[^}]*color: var\(--accion-oscuro\)/);
  assert.match(css, /\.cuenta-salir, \.cuenta-salir \.icono \{ color: var\(--alerta-texto\); \}/);
  assert.doesNotMatch(css, /\.lateral-acciones/);
});
