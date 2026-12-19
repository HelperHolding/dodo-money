# Menú Dodo

Fuente única de precios oficiales por artículo, sucursal y canal, con costeo, margen y descuentos activos. Tablas `menu_articulos`, `menu_precios` (vigencia por `vigente_desde`, `se_vende`, `nota`) y lo que agrega `supabase/migrations/20261217120000_menu_dodo.sql`. Páginas en `app/menu/*`, lógica en `lib/menu/*`.

## Canales y vigencia

Canales: Tienda, Entrega propia, Didi, Uber Eats, Rappi Full Service y Rappi Turbo. Cobros de comparación: Dodo IS (`pedido_productos`) para tienda y propia; Rappi desde `rappi_lineas`; Uber Eats desde `uber_lineas` (importe ÷ cantidad, con IVA y antes de la promoción del restaurante), una vez que sus productos se ligan a un artículo en Menú Dodo → «Ligar Uber» (`/menu/uber`, columna `uber_productos.menu_articulo_id`; propone la liga por nombre y guarda con `ligar_productos_uber`, solo admin); un producto sin ligar no se compara. DiDi tiene precio de lista y comisión, pero aún no cobros para comparar (Diferencias muestra «Sin ventas para comparar»). Un cobro con precio faltante, no finito o ≤ 0 se ignora. Vigencia: el renglón más reciente con `vigente_desde` hasta hoy; si está apagado, no se vende. Costeo (`app/ventas/costos`) lee de aquí el canal `rappi`.

`rappi_lineas.importe` es ANTES del descuento del restaurante (`scripts/rappi/parsear.mjs:76,87`; `lib/ventas/rappi.ts:131,141,168,173`); Diferencias usa importe ÷ cantidad como precio de lista. Ventana de 7 días; tolerancia de un centavo (centavos enteros).

## Combos, margen y cargas

Combos: costo = opción más cara por grupo × cantidad; pendiente si alguna opción no tiene costo. Las líneas de combo de Dodo IS se agrupan por instancia según las piezas totales del combo (Σ cantidad de sus grupos) si se conocen; si no, una instancia nueva empieza cuando una pieza se repite. Se leen ordenadas por pedido y renglón.

Margen y comisiones: Rappi `rappi_pct`; DiDi y Uber `didi_pct` y `uber_pct`, capturados en Finanzas → Parámetros. Sin comisión capturada, el margen queda pendiente.

Carga inicial: por sucursal, últimos 60 días de lo cobrado, nunca propone $0 ni sobrescribe un precio existente. Cambio en lote: máximo 150 artículos, vista previa congelada; se rechaza todo el lote si algún precio queda ≤ 0 o ≥ 100000.

## Permisos y Turbo

Permisos: el gerente ve precios, «se vende» y Diferencias de su sucursal, nunca costos ni márgenes. Combos y Carga son de admin/corporativo; Carga solo admin.

Rappi Turbo: `rappi_tiendas.canal` vale `rappi` por omisión; mientras la tienda Turbo no se marque `rappi_turbo` con una corrección, sus órdenes se comparan como Full Service.

## Aplicación

Orden para Sebastián: 1) migración; 2) `supabase/pruebas/20261217120000_menu_dodo.sql`, que termina con el error intencional «PRUEBAS OK»; 3) `supabase/migrations/20261218150000_menu_uber.sql` (requiere la migración de Uber Eats `20261218120000_uber_eats.sql`) y `supabase/pruebas/20261218150000_menu_uber.sql`, que también termina en «PRUEBAS OK»; después ligar los productos en «Ligar Uber»; 4) corrección Turbo cuando esté disponible; 5) capturar `didi_pct` y `uber_pct` en Finanzas → Parámetros.
