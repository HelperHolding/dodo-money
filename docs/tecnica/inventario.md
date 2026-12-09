# Inventario

Grupo **Inventario** del menú (admin y corporativo).

## Insumos Dodo IS (`/inventario`)

Se lee en vivo `GET /dodopizza/mx/accounting/inventory-stocks` ("Warehouse balances") con `includeUnconfirmed=true`; no se guarda en la base.
Por omisión consulta la sucursal del usuario. La opción "Todas" consulta hasta 30 sucursales ligadas.
Cada insumo muestra existencia, valor (`balanceInMoney`), consumo diario promedio (5 días entre semana + 2 de fin de semana) y días que alcanza.
Se marca cuando alcanza para 2 días o menos y tiene consumo. "Estimado" = `isConfirmed=false` (sin revisión de inventario que lo confirme).
Dodo IS excluye insumos sin saldo en 60 días o si el cálculo no corrió en los últimos 90 minutos.

Docs: https://docs.dodois.io/docs/english-documentation/u4g3vpceyccao-accounting-warehouse-balances

## Uniformes (`/inventario/uniformes`)

Tabla `inventario_articulos` (migración 20261105180000). La carga inicial viene del resumen de Zoho de Nueva Comercializadora The Coffee al 05/11/2026: 11 artículos y 89 piezas.
Solo admin ajusta, con `ajustar_inventario(sku, cantidad, nota)`. Cada cambio queda en `inventario_movimientos` con la cantidad anterior, la nueva, la nota y quién lo hizo.
Se marcan los artículos con 4 piezas o menos.

## Descargas, conteos y comparativas (`/inventario/descargar`)

Una sola ruta genera todos los archivos: `tipo` = `existencias | conteo | meses | sucursales | cuadre` y `formato` = `csv | xlsx | pdf`.
Usa los mismos filtros que la pantalla. Cada reporte es una tabla genérica (`Reporte`, en `lib/inventarioReportes.ts`); `lib/reporteArchivos.ts` la convierte en CSV con BOM, en Excel o en PDF carta horizontal.

- **Insumos Dodo IS → Descargar CSV:** existencias en vivo con costo unitario y valor.
- **Conteos (`/inventario/conteos`):** los inventarios de `inventarios_dodo` del mes, con el corte de cierre marcado (`cierreDelMes`). Cada uno se puede ver valuado o descargar.
- **Valor de un conteo** (`costosConteo` en `lib/inventarioReportes.ts`): costo sin IVA por unidad base (kg, l, pza, m), en este orden:
  1. **Captura** en Inventario → Costos (`inventario_costos`, migración `20261208120000`), la vigente a la fecha del conteo. Solo admin (`fijar_costo_inventario` / `quitar_costo_inventario`).
  2. **Compras:** promedio ponderado de las recepciones (`recepciones_dodo.importe_sin_iva`) de los 60 días previos; si no hubo, la última del año anterior. Solo recepciones en la misma unidad base que el conteo.
  3. **Dodo IS:** costo de consumo (`stock-consumptions-by-period`, 30 días previos). Da el costo de semielaborados como masas y chimichurri; se consulta en vivo y, si falla, se omite.
  4. **Catálogo de costeo UC** (`lib/costeo/uc-mexico.json`): por nombre (inglés o el de paréntesis) y unidad kg o pieza; un nombre con dos precios no se usa.
  - Cada renglón lleva su "Origen del costo". Un insumo con más de la mitad del valor del conteo se marca **Revisar**: casi siempre está contado en otra unidad que la de compra.
  - **Pepperoni de noviembre 2026:** "Peperoni (old)" se contaba por rebanada y se recibía por bolsa (1 pieza = 5.67 kg a $881.50), así que la rebanada salía a $881. La migración deja capturado $0.412611 por rebanada (2.654 g de la receta UC × $155.47/kg), y el conteo del 02/11 pasa de $6.86 M a ≈ $6,858 en ese insumo.
- **Comparativas (`/inventario/comparativas`):**
  - **Mes contra mes:** corte contra corte de una sucursal; cada corte se valúa con su propio costo.
  - **Sucursal contra sucursal:** los cortes del mismo mes, lado a lado.
  - **Corte y cuadre:** el mismo `cuadreDelMes` de Finanzas → Inventarios Dodo IS.
  - Si falta un cierre, se trae de Dodo IS con `revisionesConCierres`, igual que en el cuadre.


## Descargas de Compras (`/compras/descargar`)

- **Recepciones** (Compras → Recepciones → «Descargar recepciones»): periodo (máximo un año) y sucursal; fecha, insumo, cantidad, precio de Dodo IS, importe sin IVA, proveedor, factura y clasificación.
- **Compras y facturas** (botones Excel/PDF/CSV junto al conteo de documentos): la lista con los mismos filtros de la pantalla (`cargarDocumentos` en `app/compras/documentos/datos.ts` y `filtrarDocumentosCompra`). Las notas de crédito restan del total.
- Tablas en `lib/compras/reportesCompras.ts`; archivos con `lib/reporteArchivos.ts`. Permiso: admin y corporativo.

## Recepciones corregidas en Dodo IS después de 31 días

La sincronización de la noche repasa los últimos 31 días de recepciones. Si Dodo IS corrige una entrega más antigua, se vuelve a traer a mano (admin): `POST /dodopizza/api/dodois/sincronizar?recepciones=AAAA-MM-DD` repasa los 31 días que terminan esa fecha con `sincronizar_recepciones_dodo` (reemplaza cantidades e importes de la API y conserva clasificaciones).
Caso del 8/12/2026: el 07/10 alitas (1 kg → 12 kg por $2,330) y aderezo ranch (4 kg → 15.12 kg por $1,456) en Zapopan-1 La Calma; el conteo del 02/11 valuaba las alitas a $2,330/kg.
