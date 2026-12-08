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
- **Valor de un conteo:** costo sin IVA por unidad base, promedio ponderado de las recepciones (`recepciones_dodo.importe_sin_iva`) de los 60 días previos al conteo; si no hubo, la última recepción del año anterior. Lo que nunca se compra (masa) queda sin costo.
- **Comparativas (`/inventario/comparativas`):**
  - **Mes contra mes:** corte contra corte de una sucursal; cada corte se valúa con su propio costo.
  - **Sucursal contra sucursal:** los cortes del mismo mes, lado a lado.
  - **Corte y cuadre:** el mismo `cuadreDelMes` de Finanzas → Inventarios Dodo IS.
  - Si falta un cierre, se trae de Dodo IS con `revisionesConCierres`, igual que en el cuadre.
