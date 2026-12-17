# Menú Dodo — diseño (fase 1: precios y costeo)

Fecha: 2026-12-17 · Rama: `feat/menu-dodo` · Aprobado en conversación por Sebastián (enfoque A, secciones 1–3).

## Propósito

Una sola fuente de verdad del menú: qué se vende, a qué precio, con qué costo y margen, **por sucursal y por canal**, y qué descuentos están activos. Hoy los precios viven repartidos entre Dodo IS (grupos de precio, override «Rappi delever»), el portal de Rappi, Excel y la tabla `precios_rappi`, y cada publish de Dodo IS o Rappi los desacomoda sin que nadie lo note.

**Papel de la sección (decisión de Sebastián):** captura + comparación. La lista aprobada se captura en la app; la app compara contra lo que realmente cobran Dodo IS y Rappi y marca diferencias. Los ajustes en Dodo IS/Rappi se siguen haciendo a mano.

**Éxito:** abrir Menú Dodo, elegir sucursal y canal, y ver precio, costo y margen de cada artículo; ver en una pantalla qué se cobró distinto a la lista en los últimos 7 días.

## Canales

| Clave | Nombre | Fuente de lo cobrado |
|---|---|---|
| `tienda` | Tienda (mostrador, kiosco, app, sitio) | `pedidos` sin agregador, `tipo='en_tienda'` |
| `entrega` | Entrega propia | `pedidos` sin agregador, `tipo='entrega'` |
| `rappi` | Rappi Full Service | `rappi_ordenes`/`rappi_lineas` de la tienda Full Service |
| `rappi_turbo` | Rappi Turbo | `rappi_ordenes`/`rappi_lineas` de la tienda Turbo |
| `didi` | DiDi | sin ventas en la app todavía |
| `uber` | Uber Eats | sin ventas en la app todavía |

La tienda Rappi de cada canal se identifica con una columna nueva `rappi_tiendas.canal` (`rappi` | `rappi_turbo`), que se llena en la migración para las tiendas existentes.

## Fases

1. **Precios y costeo** (este documento): artículos, combos, precios por sucursal y canal con historial, margen, diferencias y carga inicial.
2. **Descuentos activos:** tipo (porcentaje, monto, 2x1, cupón), alcance (productos, categoría, todo el menú, mínimo de compra), quién paga (Dodo / plataforma / compartido), vigencia y margen con descuento. Spec propia.
3. **Uso real de descuentos:** pedidos que lo usaron y costo, desde `pedidos` (precio vs. sin descuento, `promocion`) y `rappi_ordenes` (`descuento_restaurante`, `descuento_rappi`). Spec propia.

## Fase 1

### Modelo de datos (migración nueva)

**`menu_articulos`** — lo que ve el cliente.
- `id uuid pk`, `nombre text` (1–200), `tipo text check in ('producto','combo')`, `seccion text check in ('pizzas','combos','snacks','postres','dips','bebidas','otros')` (agrupación del menú; no se toca el enum `categoria_producto`), `dodo_id integer null references productos_venta` (obligatorio si `tipo='producto'`, nulo si combo, CHECK), `nombre_dodo text null` (nombre del combo como llega en `pedido_productos.combo`, para comparar), `activo boolean default true`, `orden integer`, auditoría (`creado_en`, `registrado_por`).
- Único: un artículo `producto` por `dodo_id`.

**`menu_combo_piezas`** — piezas de un combo.
- `articulo_id` (combo), `grupo integer` (piezas del mismo grupo son opciones «a elegir»; un grupo de una sola pieza es fija), `dodo_id references productos_venta`, `cantidad integer > 0`.
- Costo del combo = Σ por grupo de (cantidad × costo vigente de la **opción más cara** del grupo). Si una opción no tiene costo, el grupo y el combo quedan pendientes (no se toma cero), igual que `resumirCombo` en `lib/costeo/combos.ts`.

**`menu_precios`** — precio de lista por artículo, sucursal y canal, con historial.
- `id uuid pk`, `articulo_id`, `sucursal_id`, `canal text check in (…6 claves…)`, `precio numeric(10,2) null check (precio > 0 and precio < 100000)`, `se_vende boolean not null`, `vigente_desde date not null`, `nota text null`, `registrado_por`, `creado_en`.
- `unique (articulo_id, sucursal_id, canal, vigente_desde)`. CHECK: `se_vende` ⇒ `precio is not null`.
- Precio con IVA, antes de descuentos. Precio vigente en una fecha = renglón con mayor `vigente_desde ≤ fecha`. Un cambio agrega renglón; no se borra historia. Reguardar la misma fecha reemplaza solo ese renglón (en la función de guardado, con registro del cambio en `nota`).

**`rappi_productos.menu_articulo_id uuid null`** — liga productos de Rappi que son combos a su artículo combo (los productos simples ya se ligan por `dodo_id`).

**Comisiones:** se agregan `didi_pct` y `uber_pct` a las claves permitidas de `pl_parametros` (CHECK de `clave`), capturables en Finanzas → Parámetros. Sin valor vigente → margen con comisión «pendiente».

**Funciones (security definer, solo admin vía `edita_finanzas()`):**
- `guardar_menu_precios(p_vigente date, p_renglones jsonb)` — inserta/reemplaza en lote en una transacción, valida canal, sucursal, artículo, precio a centavos y `se_vende`.
- `guardar_menu_combo(p_articulo jsonb, p_piezas jsonb)` — alta/edición de combo y sus piezas.

**Lista Rappi existente:** la migración copia `precios_rappi` a `menu_precios` como canal `rappi`, sucursal de La Calma (la de la tienda Full Service), `se_vende = true`, misma `vigente_desde`, nota «Copiado de la lista Rappi». Se crean los `menu_articulos` de tipo producto que hagan falta para esos `dodo_id`. `precios_rappi` queda solo lectura (se revoca escritura y `cargar_precios_rappi` deja de usarse).

**Permisos y RLS:**
- Escritura: solo admin (funciones). Sin `insert/update/delete` directos para `authenticated`.
- Lectura de artículos, combos y precios: admin y corporativo todas las sucursales; gerente solo la suya (`ve_ventas(sucursal_id)` para precios; `ve_catalogo_ventas()` o equivalente para artículos).
- **Costos y márgenes:** solo admin y corporativo, como Costeo hoy. El gerente ve precios, «se vende» y diferencias, sin costo ni margen.

### Lecturas para costeo

- Costeo (`app/ventas/costos/precios.ts → ultimosPreciosCosteo`) y Rentabilidad Rappi pasan a leer el precio Rappi de `menu_precios` (canal `rappi`, sucursal La Calma); sin renglón vigente, conservan el respaldo actual del último precio observado.
- Margen: misma fórmula de `docs/tecnica/costeo-lista.md` — (precio sin IVA 16 % − costo − comisión sobre precio con IVA) ÷ precio sin IVA. Comisión por canal: `tienda` y `entrega` = `comisionPOSVigente`; `rappi`/`rappi_turbo` = `rappi_pct`; `didi` = `didi_pct`; `uber` = `uber_pct`.

### Pantallas (`/menu`, área nueva del menú lateral, sección Ventas)

Se agrega el área en `lib/roles.ts` para admin, corporativo y gerente. Tres pestañas:

**Menú** (tarjetas, sin desplazamiento horizontal; estilo pastel de la paleta Dodo)
- Filtros en la URL: sucursal, canal, búsqueda. Agrupado por sección (Pizzas, Combos, Snacks, Postres, Dips, Bebidas).
- Tarjeta: nombre, precio con IVA grande; admin/corporativo además costo, margen bruto y margen con comisión (verde/ámbar según umbral 60 %, editable como en Costeo); etiqueta «No se vende en este canal»; aviso de diferencia si la hay.
- Ficha del artículo: una fila por canal de la sucursal (precio, se vende, margen) e historial de precios. El admin edita: precio, se vende, vigente desde, nota.
- Cambio en lote (admin): elegir artículos (por sección o selección), canal, sucursal, «fijar en $X» o «sumar $X», fecha; vista previa antes de guardar.

**Diferencias** (últimos 7 días, por sucursal y canal; se calcula al abrir, no se guarda)
- *Cobró otro precio*: lista vs. cobrado (último pedido, fecha, número de pedidos).
- *Se vendió y está apagado*.
- *Sin precio en la lista* pero se vendió.
- Cobrado: Dodo IS `pedido_productos.precio_sin_descuento` (sin personal ni cancelados); combos de Dodo IS por `pedido_productos.combo` sumando sus renglones del mismo pedido. Rappi: `rappi_lineas.importe ÷ cantidad` de órdenes Finalizado, por tienda → canal, artículo por `rappi_productos.dodo_id` o `menu_articulo_id`. **Verificar en la implementación** que `importe` sea antes del descuento del restaurante; si no, usar el bruto equivalente.
- DiDi y Uber: «Sin ventas para comparar».

**Combos** (admin edita, corporativo consulta): alta y edición de combos, piezas fijas y grupos «a elegir» marcando cuál opción da el costo; liga a productos de Rappi y nombre en Dodo IS.

### Carga inicial — «Llenar desde lo cobrado» (admin)

- Propone, por artículo × sucursal × canal, el último precio cobrado en 60 días (mismas fuentes que Diferencias; Tienda y Entrega separadas por `tipo`). Para Rappi Full Service de La Calma manda la copia de `precios_rappi`.
- Crea en la propuesta los artículos de tipo producto que falten (por `dodo_id` vendido).
- Pantalla de revisión en tarjetas; el admin corrige y guarda en lote con una fecha `vigente_desde`. Nada se guarda sin revisión.
- Sin venta en 60 días → sin precio (nunca $0). Combos, DiDi y Uber se capturan a mano.

### Código (ubicación prevista)

- `lib/menu/` puro y probado: `vigente.ts` (precio vigente por fecha), `combos.ts` (costo por grupo, opción más cara), `margen.ts` (margen por canal reutilizando `lib/costeo/margenes.ts`), `diferencias.ts` (comparación), `propuesta.ts` (carga inicial).
- `app/menu/` páginas y acciones de servidor; lecturas paginadas con `leerTodo`, sin una consulta por artículo.

### Publicación

Rama `feat/menu-dodo` → PR a `main`. Se entrega a Sebastián la migración y `supabase/pruebas/<migración>.sql` (termina con el error intencional «PRUEBAS OK»). Se fusiona solo con su resultado. Deben pasar «Historial válido» y «Pruebas y tipos».

### Pruebas

- Unitarias de `lib/menu/*`: vigencia con historial y fechas límite; combo con opción más cara, cantidades y pieza sin costo → pendiente; margen por canal y comisión faltante → pendiente; diferencias (precio distinto, vendido apagado, sin precio, combos de Dodo IS); propuesta inicial (último cobro, separación tienda/entrega, prioridad de `precios_rappi`, sin venta → sin precio).
- PGlite: migración + prueba SQL (stubs con CHECK/enums reales): admin guarda; corporativo y gerente no escriben; gerente solo lee su sucursal; CHECKs de precio y `se_vende`; copia de `precios_rappi`.
- `tsc`, `next build`, renderizado de las pantallas.

### Fuera de alcance (fase 1)

- Descuentos (fase 2) y su uso real (fase 3).
- Publicar o leer precios desde el panel de Dodo IS, Rappi, DiDi o Uber.
- Editor de recetas: el costo sigue saliendo de Costeo.
