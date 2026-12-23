# Registro de cambios

## 2026-12-22 · Compras: pagos realizados y saldo a favor · migración `20261223120000_pagos_saldo_favor.sql`

Anticipos, pagos de más y saldos que reconoce el proveedor, con aplicación a facturas y sin repetir el gasto en el P&L. Nueva lista de todos los pagos en `/compras/pagos/realizados`, que sustituye la pestaña «pagado» de Pagos (su dirección redirige). Banca gana la categoría «Anticipo a proveedor» y «Pago de factura» puede dejar la diferencia a favor. Lo pagado de una factura, los candados de cancelación y de sucursal, CAPEX, Retenciones y el asistente cuentan el saldo a favor; el asistente agrega `totalPagado`, comparable con «Pagado este mes». Al capturar un pago, Compras y Banca avisan si el proveedor ya tiene saldo a favor, y Deshacer en Banca lista todas las facturas afectadas. No cambia pagos ni facturas anteriores: quedan con $0.00 a favor. Las retenciones del saldo aplicado van en el mes de la aplicación; lo confirmó el contador el 22-dic-2026.

**Pendiente de activar:** Sebastián ejecuta la migración y enseguida `supabase/pruebas/20261223120000_pagos_saldo_favor.sql` (siempre revierte y debe responder «PRUEBAS OK»); las pantallas no se publican antes. Guía en `docs/pagos-saldo-favor.md`. Pruebas: `tests/pagosSaldoFavor.test.mjs`, `tests/pagosAnticipo.cjs`, `tests/pagosRealizados.cjs`, `tests/saldosVista.cjs` y `tests/retencionesDatos.cjs`.

## 2026-12-22 · Ventas: reimportar un día que se desemparejó en Banca · migración `20261222180000_reimportar_dia_desemparejado.sql`

Un día de ventas que alguna vez se emparejó con un depósito no se podía volver a importar, aunque se hubiera usado Deshacer: el vínculo deshecho se conserva como historial y la importación borraba la fila del día al que apunta. Ahora `importar_datos_brutos` actualiza esa fila, como la sincronización con Dodo IS, y su `id` no cambia. Con un vínculo activo se sigue rechazando y el mensaje dice las fechas. No cambia tablas ni datos. Es independiente de `20261222120000_banca_categorizar.sql`. Pruebas: `tests/reimportarDiaDesemparejado.test.mjs` y `supabase/pruebas/20261222180000_reimportar_dia_desemparejado.sql`.

## 2026-12-22 · Banca por cuentas: emparejar y categorizar · migración `20261222120000_banca_categorizar.sql`

Banca abre con sus cuentas; cada movimiento se empareja con algo ya registrado o se categoriza, y categorizar crea el pago o el gasto. Sustituye las pantallas Banregio y Conciliación, cuyas direcciones redirigen a la cuenta. Compras pide confirmar «Es otro pago» si Banca ya registró uno igual, el detalle del pago enlaza a su movimiento y el P&L no avisa duplicado entre comisiones creadas desde Banca. Detalle y activación en `docs/banca-conciliacion.md`.

## 2026-12-22 · Ventas: lo cobrado en el kiosco cuenta como tarjeta · sin migración

Dodo IS reporta como pago en línea (`Online` en la API, `InternetAcquiring` en Datos brutos) lo que el kiosco cobra en la terminal NetPay. Del 1 al 21 dic 2026, en La Calma, los pedidos de kiosco en línea coincidieron por día y monto con los cobros de la terminal DODO PIZZA 2, salvo un cobro sin pedido. Eran $72,170.80 que inflaban «En línea», bajaban «Tarjeta» y calculaban la comisión de dLocal en lugar de la de NetPay. `pagoCobrado` (`lib/ventas/datosBrutos.ts`) los pasa a tarjeta en la sincronización y en la importación de Datos brutos. La app y el sitio siguen en línea; el efectivo no cambia.

Aplica a los días que se importen desde el despliegue; no reescribe los anteriores. Del 1 al 21 dic quedaron corregidos en Ventas → Conciliación: si uno de esos días se vuelve a sincronizar a mano, su conciliación se anula porque cambian las formas de pago importadas, y el kiosco entra ya como tarjeta. El 20 dic, además, habría que volver a pasar $199 de efectivo a tarjeta: es un cobro de la terminal DODO PIZZA 1 (20:10) cuyo pedido quedó en efectivo en Dodo IS. El pedido de la app de $199 de ese día se pagó por dLocal y se queda en línea.

## 2026-12-18 · Ventas Uber Eats desde el portal · migración `20261218120000_uber_eats.sql`

Desde el 17 dic 2026 La Calma vende por Uber Eats. Operación captura esos pedidos en Dodo IS como call center y la sincronización
los ignora, así que la venta sale del portal Uber Eats Manager. Extractor `uber-extractor` en el servidor de n8n
(`scripts/uber`), flujo `Uber_Ventas_Diarias` (cada 15 min y cierre 6:35 con repaso de 7 días), `POST /api/uber/importar`,
tablas `uber_*` con el RPC `importar_uber` y la página Ventas → Uber Eats. La venta es el subtotal del portal; promoción,
comisiones, retenciones y neto quedan aparte. Uber suma en el calendario y los totales de Ventas (tarjeta propia por canal) y en el
P&L (venta por canal, comisión en agregadores, promoción en marketing de agregadores, regalías y Shared Services). Pendiente:
costeo de sus productos, cierre semanal, reportes PDF/Excel y `ventas_bi`. Detalle en `docs/importar-uber.md`.

## 2026-12-17 · Extractor Rappi: el cierre no se cae si algo tapa «siguiente» · sin migración

El cierre de las 6:30 del 16 dic 2026 falló con `locator.click: Timeout 30000ms exceeded` en el botón «siguiente» del historial, aunque el botón estaba habilitado. El portal tiene dos chats flotantes abajo a la derecha («Chat con mis Clientes» e «Issy», z-index 10000, 380 px de ancho) que, abiertos, quedan encima de ese botón con la ventana de 1366×900 del extractor. Ahora `clicSiguiente` (`scripts/rappi/api.mjs`) intenta el clic normal 10 s y, si no entra, manda el evento `click` directo al botón; se usa en `servidor.mjs` y `sincronizar.mjs`. Se probó en el portal que el evento sí cambia de página. Prueba en `scripts/rappi/api.test.mjs`. Después de integrar hay que copiar `api.mjs` y `servidor.mjs` al servidor y reconstruir `rappi-extractor`.

## 2026-12-16 · Facturas: toman la sucursal de su orden · migración `20261216120000_factura_toma_sucursal_orden.sql`

Una factura subida con destino Oficina y ligada después a una orden de La Calma se quedaba en Oficina, y la pantalla ya no dejaba cambiarla porque el destino solo se edita sin orden. Por eso 10 facturas de insumos de noviembre no cruzaban con sus recepciones (se corrigieron aparte, por SQL). Ahora un trigger en `factura_ordenes` le pone la sucursal de sus órdenes cuando la factura está en Oficina, todas sus órdenes son de la misma sucursal y la razón social la admite. No cambia una sucursal ya elegida y, si las órdenes son de sucursales distintas, la deja en Oficina. La migración corrige CEGONZZ G131816. Sigma 8562790815 se deja en Oficina: falta aclarar si es un cobro doble. Pruebas: `tests/facturaTomaSucursalOrden.test.mjs` y `supabase/pruebas/20261216120000_factura_toma_sucursal_orden.sql`.

## 2026-12-16 · Extractor Rappi: no confundir la línea de tiempo con el detalle · sin migración

Desde el 14 dic 2026 no entraba ninguna orden de Rappi: cada una se omitía con «Detalle sin ID de orden». El portal agregó una línea de tiempo al detalle y pide `…/orders/{id}/timeline`, que suele responder antes que `…/orders/{id}`. El extractor tomaba la primera respuesta cuya URL contenía la del detalle. Ahora `esDetalleOrden` (`scripts/rappi/api.mjs`) compara la ruta completa, en `servidor.mjs` y en `sincronizar.mjs`. Prueba en `scripts/rappi/api.test.mjs`. Después de integrar hay que copiar `api.mjs` y `servidor.mjs` al servidor, reconstruir `rappi-extractor` y reponer los días desde el 14.

## 2026-12-03 · Extractor Rappi: reintenta páginas del historial que fallan · sin migración

Al reponer días de hace un mes (30 oct a 1 nov, para marcar órdenes que después tuvieron reclamo), el extractor terminaba «cortado» con 0 órdenes: el portal responde «Algo ocurrió» al cambiar de página del historial, sobre todo en páginas viejas, y el extractor dejaba de leer a los 30 s. En el portal basta con pulsar «Reintentar», que vuelve a pedir la misma página. `avanzarConReintentos` (`scripts/rappi/api.mjs`) hace lo mismo: tras «siguiente» espera a que lleguen órdenes nuevas o a una respuesta con error del historial (que ahora cuenta `servidor.mjs`), y en ese caso pulsa «Reintentar» hasta 3 veces sin repetir «siguiente», para no saltar páginas. Prueba en `scripts/rappi/api.test.mjs`.

## 2026-12-03 · Extractor Rappi: centavo de redondeo de Rappi · sin migración

Dos órdenes de La Calma del 1 dic 2026 (2493277090 y 2493276489, $240) se omitían en cada vuelta con «los montos de Rappi no cuadran»: Rappi reporta 240 − 68.70 = 171.30 y 171.30 − 108.40 = 62.90, pero su «Total sugerido a facturar» dice 62.91. `ordenDesdeApi` (`scripts/rappi/api.mjs`) exigía cuadre exacto, igual que la base (`rappi_ordenes` y `importar_rappi`). Ahora acepta hasta 2 centavos de diferencia y la absorbe en el descuento: conserva bruto, subtotal restaurante y lo que se factura, y recalcula `descuento_restaurante` y `descuento_rappi` para que la base siga cuadrando exacto (en esa orden, descuento Rappi 108.39). Con más de 2 centavos se sigue rechazando. Pruebas en `scripts/rappi/api.test.mjs` con la orden real.

## 2026-12-02 · Extractor Rappi: login automático si el historial no carga · sin migración

El 2 dic 2026 el extractor falló con `locator.waitFor: Timeout 30000ms exceeded … getByText(/Mostrando/)`: el portal no lo mandó a /login, pero el historial nunca cargó (la sesión de 24 h había vencido; el portal y la consulta del historial no cambiaron). `abrir` en `scripts/rappi/servidor.mjs` lanzaba el timeout y la corrida fallaba sin intentar el login automático. Ahora, si el contenido no aparece, `abrir` devuelve `false`: en el historial eso dispara el login automático (máximo uno por hora, se detiene tras 3 fallos), y si después tampoco carga avisa «el historial no cargó después del login». En el detalle de una orden, un detalle lento sigue omitiendo solo esa orden; únicamente /login corta la corrida.

## 2026-11-23 · Ventas Rappi: reporte PDF y Excel · sin migración

Ventas → Rappi tiene los botones «Reporte PDF» y «Descargar Excel», con el periodo y la sucursal de la página (como en Ventas). `lib/ventas/reporteRappi.ts` convierte las órdenes en vivo del portal y los pedidos de agregador de Dodo IS en renglones con tienda (Rappi, Rappi Turbo o Dodo IS), fuente y si cuentan en la venta (finalizadas con fuente Rappi; las «Incluidas en Dodo IS» no se repiten). `resumenReporteRappi` saca totales, días, día de la semana, horas, productos y formas de pago. `/reporte/rappi` es la página para imprimir con indicadores, hallazgos y gráficas (por día con Turbo, de la venta bruta a lo facturado, estados, día de la semana, hora y más vendidos). `/reporte/rappi/excel` descarga las hojas Resumen, Por día, Órdenes, Productos y Más vendidos; los totales son fórmulas sobre «Órdenes». Con las órdenes reales de octubre da 376 órdenes y $82,793.15, igual que la página. Pruebas en `lib/ventas/reporteRappi.test.ts`.

## 2026-11-23 · Mermas de masa: peso mayoritario del BOM · sin migración

En UC Mexico, 44 recetas usan «Dough 30» de 345 g y Hawaii lo trae con 460 g (el peso de la 35), así que la Masa 30 quedaba sin costo por ambigüedad. `precioMasaBOM` ahora toma el peso de al menos el 90 % de las recetas; si no hay esa mayoría, sigue pendiente. Pruebas en `lib/dodois/mermas.test.ts`.

## 2026-11-23 · Mermas de la API: masas por pieza con el peso y precio del BOM · sin migración

Las masas (Masa 25/30/35) se dan de baja por pieza y no tienen recepción en Dodo IS porque no se compran, así que quedaban pendientes. Ahora, sin precio de recepción, una masa dada de baja por pieza toma el peso de la bola en las recetas del BOM (en gramos, el mismo en todas) por el precio por kg del insumo, con la versión del BOM vigente a la fecha (`precioMasaBOM` en `lib/dodois/mermas.ts`). Solo masas: en otros insumos la cantidad de la receta es una porción, no el peso de una pieza. Si el peso es ambiguo o falta el BOM, sigue pendiente. Pruebas en `lib/dodois/mermas.test.ts`.

## 2026-11-23 · Mermas de la API: productos con costo del catálogo cuando falta un precio de recepción · sin migración

Muchos insumos de receta no tienen recepción en Dodo IS (la masa no se compra), así que casi todas las bajas de productos quedaban pendientes. Ahora, si a la receta de un producto le falta algún precio, la baja toma el costo teórico del catálogo (`costos_producto`, receta + periférico sin IVA, vigente a la fecha) por las piezas, ligado con `productos_codigos` (id de producto de Dodo IS → `dodo_id`). Con todos los precios de recepción se costea como antes; sin precio ni catálogo sigue pendiente. Aplica también a las bajas de Marketing. `costoDesdeCatalogo` en `lib/dodois/mermas.ts`; pruebas en `lib/dodois/mermas.test.ts`.

## 2026-11-17 · Mermas desde la API de Dodo IS · migración 20261117200000_mermas_api_dodois.sql

Las bajas ya no dependen del Excel. `lib/dodois/mermas.ts` lee `/accounting/write-offs/products` (productos con su receta, cantidades totales) y `/accounting/write-offs/stock-items` (insumos sueltos; no repiten los de los productos) y los convierte a los mismos renglones del Excel. Costo sin IVA: insumos al último precio de recepción de Dodo IS en la sucursal hasta esa fecha (si no hay, de cualquier sucursal); productos, la suma de su receta con esos precios. Sin precio, el renglón queda pendiente, no en cero. Las bajas con razón Marketing (producto regalado) llevan clave `marketing:` y el P&L las suma a Marketing, no a merma. La sincronización nocturna (y «Actualizar ahora») reemplaza los últimos 3 días con `importar_mermas_dodo_api` (solo service_role, registra «API Dodo IS» sin usuario); en Finanzas → Mermas, «Traer de Dodo IS» reemplaza un rango de hasta 31 días a nombre del admin. El Excel sigue como respaldo. La migración separa la importación en `importar_mermas_dodo_interno`, permite `registrado_por` nulo solo para la API y agrega el tipo `mermas` a la bitácora. Pruebas: `lib/dodois/mermas.test.ts`, `lib/finanzas/mermasPL.test.ts`, `tests/mermasApiDodois.test.mjs` (PGlite) y `supabase/pruebas/20261117200000_mermas_api_dodois.sql`.

## 2026-11-17 · Dodo IS: se ignoran los pedidos de call center · sin migración

Los pedidos de Rappi que operación captura a mano en Dodo IS (caja «Delivery» #122, origen `Aggregator`, agregador «Rappi») no cuadraban con el portal: se capturan con el precio que paga el cliente, los combos van por piezas y hay cupones de por medio. Mientras se define cómo conciliarlos, la sincronización de ventas los ignora (`esCallCenter` en `lib/dodois/ventas.ts`: caja Delivery, origen de agregador o con nombre de agregador). `traducirVentas` los cuenta aparte en `callCenter`, y el mensaje de la sincronización dice cuántos se ignoraron y por cuánto. Al volver a sincronizar un día, el RPC borra los pedidos que ya no llegan y rehace el desglose; sin agregador en Dodo IS, la regla automática vuelve a tomar Rappi del portal en Ventas, Rappi y P&L. Pruebas en `lib/dodois/ventas.test.ts`.

## 2026-11-17 · Ventas: Rappi Turbo separado y agregador fuera del POS en el tablero · sin migración

Dodo IS registra igual la tienda normal y Rappi Turbo (todo llega como «Rappi», misma caja); solo el portal sabe la tienda de cada orden. `rappiPorTienda` separa la venta Rappi por día: las órdenes del portal que suman van por su tienda (`TIENDA_TURBO`) y la venta de agregador de Dodo IS se reparte con la proporción del portal de ese día (`fraccionTurbo`), marcada como estimada. En Ventas → Rappi, la tarjeta de venta muestra normal y Turbo, y las barras por día y por día de la semana pintan Turbo con el segundo color (`parte` en `BarrasVerticales` y `Grafica`). En el tablero de Ventas y en su reporte PDF/Excel, los canales son POS / Dodo IS sin la venta de agregador (`quitarAgregador`; antes Rappi capturado en Dodo IS quedaba en el POS), Rappi y Rappi Turbo (`DatosVentas.tablero`). Inicio, P&L y reporte diario no cambian. Pruebas en `lib/ventas/rappi.test.ts`.

## 2026-11-17 · Ventas Rappi: pedidos de agregador de Dodo IS · sin migración

Desde que Dodo IS es la fuente de los días con agregador, Ventas → Rappi solo mostraba las órdenes del portal que suman, y esos días quedaban vacíos. Ahora `cargarPedidosAgregadorDodo` lee los pedidos entregados con agregador (y sus productos) y `ordenesDesdeDodo` los convierte en órdenes con archivo `dodo-is` e importe igual a lo capturado: lo que paga el cliente. Suman a los indicadores («Venta Rappi»), al subtotal acumulado, por día, por día de la semana y por hora, junto con las órdenes del portal de los días sin Dodo IS, sin duplicar. El calendario de la página toma la venta de agregador de Dodo IS en los días cubiertos. Una sección «Pedidos de agregador en Dodo IS» lista cada pedido con sus productos. Estados, canceladas, reclamos, ranking de productos, cotejo y lista de órdenes siguen saliendo del portal. Prueba en `lib/ventas/rappi.test.ts` con un pedido real del 15 nov.

## 2026-11-17 · Rappi: el cotejo con Dodo IS usa «A facturar» · sin migración

Al revisar el 15 nov 2026 orden por orden (26 pedidos de agregador en Dodo IS contra 26 finalizadas del portal), operación captura en Dodo IS lo que paga el cliente: el menú de agregador ya trae el descuento del restaurante y el de Rappi (Pepperoni mediana $82, Hawaiana mediana $99, igual que «A facturar»). Comparar contra el subtotal restaurante daba una diferencia de ~22 % todos los días. `cotejoRappiDodo` ahora suma `facturar`, y ese día queda en $394.75: dos cupones que Rappi cubrió completos, un Plan Dúo capturado por piezas y dos descuentos de Rappi distintos a la promoción. Mismo criterio que la base de retención del reporte financiero en el P&L (venta después de ambos descuentos).

## 2026-11-16 · Rappi: Dodo IS es la fuente de ventas de agregador · sin migración

Operación ya captura las órdenes de Rappi en Dodo IS, y como las del portal (n8n) también se sumaban, la venta Rappi salía duplicada en Ventas, calendario, gráficas, reportes y P&L. Ahora la regla es automática por sucursal y día: si Dodo IS trae venta de agregador ese día (desglose `agregador` > 0), las órdenes del portal llegan con `sumar=false` y `enDodo=true` (`cargarRappi` con `aplicarFuenteDodo`) y no se suman; los días anteriores, sin agregador en Dodo IS, siguen sumando Rappi. Lo mismo aplica en `ventaDiariaRappi`, `ventaDiariaDesde` y la gráfica por hora. En el P&L, el reporte financiero ya no se bloquea por haber venta de agregador en Dodo IS: en los días cubiertos la venta sale de Dodo IS y del reporte solo entran comisión, excedente DAR, ingresos fuera de base y ajustes. En los demás días su base sustituye al portal como antes. Solo espera una exclusión manual en días que Dodo IS no cubre. Ventas → Rappi muestra un «Cotejo con Dodo IS» por día (agregador de Dodo IS contra órdenes finalizadas del portal, con IVA) y la exclusión manual queda para excepciones. Rentabilidad Rappi no cambia: analiza todas las órdenes del portal. Pruebas en `lib/ventas/rappi.test.ts`.

## 2026-11-11 · Rappi financiero: varias tiendas por sucursal · 20261111120000 · pendiente de Supabase

Dodo La Calma tiene dos tiendas Rappi: la normal (`1930486109`) y Rappi Turbo (`1930494033`). El importador financiero ataba cada sucursal a una sola tienda («La tienda y la sucursal ya tienen otra asociación financiera»), así que Turbo no podía entrar. Ahora cada reporte sigue siendo de una tienda, pero una sucursal admite varias: la revisión y `importar_rappi_financiero` solo sustituyen las versiones activas de la misma tienda, y una tienda sigue perteneciendo a una sola sucursal. El panel, el P&L y la conciliación ya suman todos los reportes activos de la sucursal; Turbo comparte paidlots con La Calma, y la conciliación suma el neto por lote entre reportes. El historial y la cobertura muestran la tienda de cada reporte. Un archivo con dos tiendas se sigue rechazando y el mensaje pide generar un reporte por tienda en el portal. Prueba SQL en PGlite (`tests/rappiFinVariasTiendas.test.mjs`).

## 2026-11-10 · Rappi financiero: ajustes retroactivos · 20261110120000 · pendiente de Supabase

El reporte financiero de octubre 2026 trae la columna «Retroactivo»: 103 renglones donde Rappi, en un paidlot nuevo, revierte lo que cobró en el lote original de la misma orden (columna «ID Paidlot retroactivo»). Devuelve la comisión y su IVA ($3,711.87 + $593.90 en La Calma), deshace el DAR y sus créditos y retiene IVA e ISR sobre el DAR. Antes la importación los rechazaba («Signos o créditos DAR no cuadran»). Ahora `leerFinancieroRappi` los marca `retroactivo` (con `loteOriginal`), exige que no traigan venta, descuento del aliado, compensación ni cancelación y que los signos vayan al revés del cargo, y los deja convivir con el renglón original (clave `ORDEN|orden|R`). No cuentan como pedido (`esPedidoRappi`): el resumen, el P&L, la revisión y el aviso de órdenes sin detalle los muestran como ajustes. La comisión devuelta queda dentro de la comisión del lote donde Rappi la paga y en la comisión real por orden de Rentabilidad Rappi. La migración repite `importar_rappi_financiero` con las mismas reglas del lado de la base. Pruebas: `lib/banca/rappi.test.ts` con los renglones reales de la orden 2477532152 y `supabase/pruebas/20261110120000_rappi_fin_retroactivos.sql` en PGlite. Sigue pendiente: el reporte de varias tiendas (La Calma + Turbo) se rechaza porque una sucursal tiene una sola tienda financiera.

## 2026-11-10 · P&L: venta bruta sin IVA en Contra meta y Rappi en Formato asesores · sin migración

Contra meta, Comparativo, PDF y Excel vuelven a mostrar la venta bruta (retirada el 2026-10-07 cuando llevaba IVA), ahora sin IVA para compararla con la neta: «Venta bruta (sin IVA)», su detalle Dodo IS / POS y Rappi, y «Descuentos (sin IVA)» = bruta − venta neta de los canales. Son informativos: el % sigue sobre la venta neta y márgenes, metas y EBITDA no cambian. Sustituyen a «Descuentos (informativo)», que llevaba IVA. Con reporte financiero de Rappi la bruta sin IVA ya no queda Pendiente: es su Venta Bruta (más el importe de productos de los días sin reporte) ÷ 1.16, y llena Formato asesores. La de Dodo IS sigue exigiendo que el detalle por producto cuadre (o esté conciliado) cada día; un día sin revisar deja la bruta en Sin dato.

## 2026-11-09 · Rappi: Turbo ya no sale «ocupado» · sin migración

En la primera vuelta del flujo con dos tiendas, Turbo siempre respondía «ocupado»: el batching del nodo HTTP de n8n solo espacia el inicio de las peticiones y no espera la respuesta, así que La Calma y Turbo llegaban juntas al extractor. Ahora el extractor pone las tiendas en turno (`crearTurnos` en `scripts/rappi/api.mjs`): otra tienda espera a que termine la que corre, y solo se salta con «ocupado» la misma tienda empalmada (vueltas de 15 min que se cruzan). Prueba en `scripts/rappi/api.test.mjs`.

## 2026-11-09 · Rappi: pedidos de Rappi Turbo · sin migración

Rappi Turbo es otra tienda del Portal Aliados («Dodo Pizza - Turbo», `MX1930494033`, misma dirección y cocina que La Calma) y sus pedidos no entraban: el extractor solo leía `MX1930486109`. Ahora el extractor acepta `tienda` en `/sincronizar` (lista permitida: `RAPPI_TIENDA` más `RAPPI_TIENDAS`) y guarda su caché por tienda; la principal conserva el nombre de archivo de antes. El flujo `Rappi_Ventas_Diarias` arma una vuelta por tienda en «Por tienda», llama al extractor de una en una (lote de 1, para que la segunda no salga «ocupado») y resume y avisa por tienda; el webhook «Probar» acepta `{"tienda": "MX…"}`. La app ya admitía varias tiendas por sucursal (`rappi_tiendas`): la primera importación de Turbo la liga a Dodo La Calma (Dodo-1). La cuenta del extractor (`RAPPI_USUARIO`) debe tener acceso a la tienda Turbo en el portal. Pruebas en `scripts/rappi/api.test.mjs` y `tests/n8nRappi.test.mjs`.

## 2026-11-06 · Compras: sustituir el CFDI de una factura · 20261106120000 · pendiente de Supabase

Administración puede reemplazar el CFDI de una factura vigente con el XML que el proveedor volvió a timbrar, y opcionalmente con su PDF. Se conserva el mismo registro con pagos, órdenes y recepciones; cambian UUID, folio, fecha, datos fiscales y archivos. Si el total cambia, se acepta explícitamente como en 0067. El CFDI anterior queda completo en `cfdi_sustituciones` y en la sección «CFDI anteriores». Las notas de crédito ligadas bloquean la sustitución. Los REP del UUID anterior se conservan y la app avisa que hace falta uno del UUID nuevo. Un trigger impide volver a registrar un UUID sustituido. Detalle en [sustitucion-cfdi.md](sustitucion-cfdi.md). Prueba SQL en PGlite, con las funciones reales de registro de factura, estado y UUID manual.

## 2026-11-03 · Aperturas: actividades dentro de una categoría · 20261103120000 · pendiente de Supabase

Actividades y validaciones técnicas pueden llevar categoría del plano (por ejemplo, "Instalar luminarias" en Iluminación), al darlas de alta o desde su detalle. La migración quita la restricción `apertura_items_categoria_compra` y el candado de `actualizar_apertura_item` y `agregar_apertura_item`; el resto de las funciones queda igual. En el Checklist, lo que tiene categoría aparece y cuenta dentro del grupo de su categoría, no suelto en su etapa; las tarjetas de Equipo y compras y su lista filtrada por categoría también lo incluyen (listo = actividad completada o equipo instalado o verificado). Prueba SQL en PGlite.

## 2026-11-02 · Aperturas: Checklist en vivo · 20261102180000 · pendiente de Supabase

El Checklist se actualiza sin recargar. Al guardar, `cambiarEstadoApertura` devuelve el registro y la casilla y los porcentajes cambian al momento. Los cambios de otras personas o pestañas llegan por Supabase Realtime (websocket) filtrados por proyecto y por la política de lectura `ver_apertura_items`; ganan siempre la revisión más nueva (`fusionarItems`). Los indicadores de arriba se refrescan una vez que dejan de llegar cambios. Un aviso muestra si la conexión en vivo está activa. La migración agrega `apertura_items` a la publicación `supabase_realtime` y se puede repetir; prueba SQL en PGlite.

## 2026-11-02 · Aperturas: Checklist editable y vista predeterminada

El proyecto de apertura abre en el Checklist. Administración cambia el estado desde la casilla de cada concepto en una ventana emergente, sin salir de la página. Si el estado pide evidencia (completado, verificado, no aplica) o cantidades (recibido parcial, recibido, instalado, verificado), la ventana las solicita; al recibir completo propone la cantidad completa. Las categorías y las validaciones técnicas se abren para marcar cada concepto. `cambiarEstadoApertura` conserva responsable, fechas, precio, orden y factura del registro y llama a `actualizar_apertura_item` con su revisión, así que el historial y las reglas de la base no cambian. Sin migración.

## 2026-11-02 · Aperturas: vista Checklist

Nueva vista `?vista=checklist` en el proyecto de apertura, con el formato del checklist de The Coffee (602): avance general y una tarjeta por módulo con su porcentaje y casillas. Módulos: Proyecto y permisos (P1–P3), Equipo y compras (P4 y categorías de equipo), Obra (P5 y categorías de obra) y Preparación y apertura (P6–P7). Las categorías y las validaciones técnicas se resumen en una línea ("30 de 94") que abre su lista; las actividades van una por línea. Listo es actividad completada o equipo instalado o verificado; no aplica y equipo por validar quedan fuera. El general promedia los módulos. Sin migración; prueba en `lib/aperturas.test.ts` y revisión visual local con los datos de las cargas de dodo-2 en escritorio y celular.

## 2026-11-02 · Aperturas: equipo por categoría del plano · 20261102120000 · pendiente de Supabase

El equipo de apertura lleva `categoria`, una por pestaña de especificaciones del plano (`equipo.xlsx`, 01 a 17). La migración categoriza lo ya cargado de dodo-2 desde `original.grupo` (equipo de cocina 88, mobiliario 11, cámara fría 1) y deja `actualizar_apertura_item` y `agregar_apertura_item` aceptar categoría solo en equipo y compras, con historial. `supabase/cargas/equipo_categorias_dodo_2.sql` agrega 67 conceptos de las pestañas 04 a 17 (`ESP-*`, por cotizar) y categoriza el equipo del presupuesto del 13/10 por su pestaña de origen. Los contactos salen del resumen de la pestaña 11 (37 piezas), no del detalle de la 09; de la 12 solo entra la bocina del salón, porque amplificadores, bocina de notificaciones y router ya vienen del presupuesto (PRE26-HQ-086 a 090). Busca la apertura por "dodo-2" dentro del nombre de la sucursal (hoy "Dodo Lopez Mateos (Dodo-2)"). Repetible: no toca lo ya cargado.

En Equipo y compras hay tarjetas de avance por categoría (instalado o verificado entre aplicables) y filtro por categoría. Las categorías de obra (04 a 15) no cuentan en «Equipo recibido». Orden: migración → carga → prueba `supabase/pruebas/20261102120000_aperturas_categorias.sql` (PRUEBAS OK) → publicar. Pruebas SQL en PGlite, incluida la de 0037.

## 2026-10-30 · Productos Rappi con varias piezas · 20261030150000 · pendiente de Supabase

Ventas → Rappi permite ligar un producto de Rappi a varias piezas del catálogo con su cantidad (pizza + dip, refresco o rolls, o combos como Plan Dúo, Solo Dodo y Completo y Dulce) mediante `guardar_piezas_rappi` (solo admin); las piezas mandan sobre el vínculo simple, que se limpia. Rentabilidad Rappi suma el costo y el precio POS de las piezas. El P&L sigue costeando Rappi con el vínculo simple: las piezas aún no entran a su costo de venta. Prueba SQL en PGlite.

## 2026-10-30 · Corrección: cierre Rappi del 2 al 21/10 con HELPER · corrida en Supabase

`supabase/correcciones/2026-10-30_rappi_fin_razon_helper.sql`: el cierre `Rappi_DODO_Cierre_Octubre_2026.xlsx` de Dodo La Calma quedó con COMERCIALIZADORA MASTER SITRU; sus dos CFDI de comisión (GDL-20-1160226 y GDL-20-1162552) y el aliado del reporte son HELPER COMERCIALIZADORA MASTER (HCM260306B93). Se cambió solo la razón social de esa importación, anotada en su motivo, para que el reporte del 2 al 29/10 la sustituya con HELPER. Ensayo LISTO PARA GUARDAR y COMMIT confirmados por Sebastián.

## 2026-10-30 · Reporte financiero de Rappi con la razón principal · 20261030120000 · corrida en Supabase

La importación del reporte financiero de Rappi acepta la razón social principal ("Todas / Oficina") para cualquier sucursal, igual que Compras (`razon_admite_sucursal`). Antes exigía una liga explícita en `razon_social_sucursales`, que la principal no tiene, y rechazaba HELPER COMERCIALIZADORA MASTER con Dodo La Calma. Otras razones siguen requiriendo su sucursal ligada. La función solo cambia esa validación; la app aplica la misma regla. Prueba SQL en PGlite.

## 2026-10-30 · Reporte financiero de Rappi sin recalcular

Banca → Rappi acepta el Excel tal como lo exporta Rappi: si toda la columna Valor Neto (BL) viene en 0 porque sus fórmulas no se han calculado, usa el neto calculado por concepto; si alguna fila trae su valor, todas deben cuadrar. Varias compensaciones de una misma orden (un renglón por producto compensado) se suman en un movimiento; deben compartir fecha y paidlot. Las órdenes repetidas se siguen rechazando. Sin migración.

## 2026-10-30 · Rentabilidad Rappi

Reporte mensual del canal Rappi por producto: descuento que paga la tienda, comisión real del reporte financiero (o `rappi_pct`), regalías, costo, utilidad y margen contra un mínimo de 45 % editable; precio mínimo de lista con el descuento real, comparación con mostrador y descuentos por orden. El canal resta compensaciones y cancelaciones. Detalle en rentabilidad-rappi.md. Sin migración.

## 2026-10-29 · Precio POS sin comida de personal

El precio POS de costeo solo toma cobros de mostrador, kiosco, app y sitio. Protege contra precios internos de la comida de personal (origen Pizzeria), como Alitas Buffalo a $139 en lugar de $185. Corrección: la API de ventas no trae comida de personal (verificado del 20 al 29/10), así que la venta y el P&L de los días sincronizados no la incluyen; esos días tampoco la reportan aparte. Sin migración.

## 2026-10-29 · Calculadora de promociones y combos como The Coffee

Calculadoras → Promociones y combos reúne en una pestaña los modos Precio Rappi, Un producto y Combo de varios productos, igual que la calculadora de The Coffee (HelperHolding/theCoffeeCosteo). Cada escenario compara POS y Rappi al mismo precio y descuento: margen bruto y margen con comisión con su importe por venta. El canal de referencia usa la comisión y base capturadas; el otro, su comisión vigente sobre el cobro con IVA. El combo suma costos y precios del canal de referencia y muestra el ahorro del cliente. La pestaña Combo anterior se retira; `?calculadora=combo` abre el modo combo. Sin migración.

## 2026-10-29 · Precio POS desde Dodo IS

El precio POS de costeo, ficha y calculadoras sale del último cobro en tienda registrado por Dodo IS (precio de lista sin descuento, últimos 60 días); el Excel del BOM queda solo como respaldo para productos sin ventas y para el periférico. Productos sin receta, como bebidas y dips, ya tienen precio POS. Sin migración.

## 2026-10-29 · Costeo con comisiones por canal

Costeo con el formato de The Coffee: margen bruto, comisión, margen con comisión y utilidad por canal en la ficha; la lista y las calculadoras muestran POS después de la comisión de terminal. POS = tasa NetPay (Amex/internacional en su parte) × parte de la venta fuera de Rappi cobrada con tarjeta en los últimos 30 días. Rappi sigue con `rappi_pct` sobre el precio con IVA; la gracia de tres meses se quita registrando 18 % desde la fecha real en Finanzas → Parámetros, lo que también aplica al P&L. La ficha usa la lista oficial Rappi vigente. Sin migración.

## 2026-10-29 · Lista oficial de precios Rappi · 20261029130000 · corrida en Supabase

Tabla `precios_rappi` con vigencia por producto y función `cargar_precios_rappi` (solo admin), que liga cada renglón del menú a productos del catálogo por nombre exacto normalizado y devuelve los que no encontró. Costeo y calculadoras usan la lista vigente y, sin ella, el último precio observado; el título del precio dice cuál es. Carga inicial `supabase/cargas/precios_rappi_menu_final_3.sql` desde "MENU DODO FINAL (3).xlsx" (hoja Sheet3): pizzas 30/35 cm a Mediano/Grande en masa tradicional y delgada, snacks, postres, bebidas y dips. No carga los siete combos propios de Rappi. Los costos siguen saliendo del BOM.

## 2026-10-23 · Fotos en manuales · 20261023120000 · pendiente de Supabase

Administración agrega y retira fotos numeradas en cada manual de Conocimiento. Bucket privado con la misma audiencia que el manual; borradores y puestos excluidos no ven las fotos. Reducción a JPG en el navegador para fotos del celular. Retiro lógico con historial. Detalle en fotos-manuales.md.

## 2026-10-07 · Reporte de ventas por canal

Tablero y PDF con ventas, pedidos, ticket y costo teórico separados POS/Dodo IS y Rappi. PDF añade detalle diario por fuente; Excel conserva hojas combinadas y agrega Resumen/Por día de POS y Rappi. Se separan las fuentes antes de combinarlas, conservando conciliaciones manuales de POS y las reglas existentes de inclusión de Rappi (Finalizado y sumar). La separación identifica la fuente importada, no el método de cobro ni el depósito bancario. No cambia P&L ni importaciones. Sin migración.

## 2026-10-07 · Pagos extraordinarios y reserva de bóveda · 0042 · pendiente de Supabase

Origen explícito transferencia o bóveda, motivo fuera de calendario y reserva de efectivo adicional al fondo para una factura. Salidas a corporativo conservan reserva y fondo; el pago parcial consume la reserva y afecta bóveda y corte sin doble gasto. Anulación con devolución actual e historial, y reintento del formulario sin duplicados. Administración gestiona y corporativo consulta. 422 pruebas locales y TypeScript; ensayo Supabase preparado. Flujo y límites documentados en pagos-boveda.md.

## 2026-10-07 · P&L sin venta bruta

Se retiran venta bruta total y sus desgloses POS/Rappi del P&L, comparativo, PDF y Excel. Venta neta y costos por fuente permanecen; margen y EBITDA no cambian. Las consultas y fuentes originales de Ventas se conservan. Sin migración. Validación: 421 pruebas y TypeScript. Banco (Excel Banregio) y Balance general (balance existente) pendientes de recibir los archivos; alcance preparado en banco-balance.md.

## 2026-10-07 · Activos · 0038

Inventario por unidad para sucursales existentes y aperturas. Costo de adquisición separado de valuaciones; historial de traslados, revisiones y servicios. Recepción de Aperturas limita unidades registrables. Administración captura; corporativo consulta. Validación reportada: 410 pruebas locales, TypeScript, build y PRUEBAS OK de Supabase. Main `4318228`; despliegue en producción no verificado en este registro.

## 2026-10-07 · Conocimiento y Asistente · 0039 · validado

Manuales con audiencia, borradores, versiones y edición de administración. Q&A visible a usuarios activos; todos preguntan y administración responde oficialmente. Ocho manuales iniciales sin reemplazar ediciones existentes. Documentación técnica en `docs/tecnica`.

Chat con Anthropic preparado para ventas, costos, cortes, manuales y P&L de oficina. Gerentes quedan fijados a su sucursal. Clave solo servidor, herramientas de lectura, fuentes verificables, cuotas y registro de consumo. Validación: 418 pruebas locales, TypeScript, build y PRUEBAS OK de Supabase reportado por el usuario. Pendiente: configuración Anthropic, validación real con proveedor y prueba de producción.

## 2026-10-07 · Diseño del chat

Vista de conversación con burbujas, sugerencias, fuentes por respuesta, indicador de consulta y compositor integrado. Enter envía; Shift + Enter agrega una línea. Las consultas fallidas conservan el borrador. Selector de sucursal y aviso de conexión compactos; privacidad desplegable. Sin cambio de permisos ni migración. Validación: escritorio y celular con datos ficticios, 418 pruebas, TypeScript y build. La conexión real con Anthropic sigue pendiente.

## 2026-10-07 · Márgenes de productos

Ficha de producto con margen bruto porcentual y en pesos por POS y Rappi, calculado sobre precio sin IVA (16 %) y costo vigente. Precio POS proviene de la versión BOM seleccionada; Rappi usa la última orden observada y conserva fecha, tienda y opciones. Referencias comparadas con costo de hoy, no utilidad histórica ni neta. Simulador de precio para un margen sobre venta, sin guardar objetivos ni modificar precios. Costos ausentes permanecen pendientes; pérdidas admitidas. Sin migración. Validación: 420 pruebas, TypeScript, build y vista con datos ficticios.

## 2026-10-07 · Orden a factura y pago · 0041 · pendiente de Supabase

Corrección de la prueba SQL: el pago de un anticipo sin recepción exige revisión documentada de la factura. La prueba original omitía ese paso y fue rechazada por registrar_pago. Ahora comprueba primero el rechazo y luego la revisión y el pago parcial. La ficha aclara cómo autorizar un anticipo sin registrar recepción ni cerrar la orden. Las validaciones financieras y la migración permanecen iguales. TypeScript y las 420 pruebas locales pasan; prueba SQL corregida pendiente de Supabase.

La orden confirmada ofrece Crear factura para pagar. Crea un documento Sin CFDI con referencia Prefactura OC, fecha de hoy, proveedor/sucursal de la orden, cantidades, unidades, precios e IVA sumado por renglón. Retenciones en cero: la orden solo contiene IVA. Conserva Oficina y usa cuentas por concepto heredadas del proveedor. Factura y vínculo se crean en una transacción. Si existe una factura vigente la devuelve; varias facturas requieren elegir. Abre la ficha con Registrar pago existente. El vínculo mantiene las reglas de cierre por recepción y facturación y su historial. Validación local: 420 pruebas, TypeScript, build y render de orden de ejemplo. Prueba SQL de copia, IVA mixto, Oficina, repetición, historial, pago parcial y corporativo preparada; ejecución en Supabase pendiente. Independiente de 0040.
