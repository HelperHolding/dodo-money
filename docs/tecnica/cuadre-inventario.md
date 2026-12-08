# Corte y cuadre de inventario (write-offs y leakage)

Finanzas → Inventarios Dodo IS → **Corte y cuadre**. Por sucursal y mes cerrado.

## De dónde sale cada dato

- **Conteo físico.** Son las revisiones de inventario de Dodo IS (`/dodopizza/inventory/revisions`). Traen la cantidad contada por insumo y sus correcciones. El cron de la noche y «Actualizar ahora» guardan las de los últimos 45 días, porque las corrigen días después. Los cierres de meses anteriores los trae el cuadre de Dodo IS la primera vez que se consulta ese mes, y los guarda. Todo queda en `inventarios_dodo`.
- **Corte del mes.** Es el inventario que termina entre el último día del mes a las 12:00 y el día 2 del siguiente (`cierreDelMes`). El cuadre de un mes va del corte del mes anterior al corte del mes.
- **Entradas, consumo y bajas.** Se leen en vivo de Dodo IS para la ventana exacta entre los dos conteos, partida en tramos de 15 días porque la API admite hasta 31:
  - Recepciones (`incoming-stock-items`), con importe sin IVA.
  - Consumo por tipo (`stock-consumptions-by-period`): venta, producción, comida de personal, cancelados y defectos.
  - Bajas de insumos y de producto terminado (`write-offs`). Las de producto terminado se cuentan por los insumos de su receta.

## Cuentas (`lib/dodois/cuadreInventario.ts`)

```
consumo real = inicial + entradas − final
explicado    = venta + producción + personal + cancelados + defectos + bajas
leakage      = consumo real − explicado
```

- **Leakage positivo:** salió sin explicación. Pueden ser porciones de más, robo o bajas sin registrar.
- **Leakage negativo:** salió más de lo que había. Faltan entradas en Dodo IS (por ejemplo, el tocino de Corona del 16 y 25 nov) o el conteo está mal.
- **Unidades:** se pasan a kg, l y pza. Si el conteo, las entradas y el consumo de un insumo usan unidades distintas, se marca.
- **Costo:** sin IVA, el de las entradas del periodo; si no hubo entradas, el del consumo.
- **Semielaborados:** son los insumos sin compras, como las masas. No tienen consumo real calculable: se muestran aparte, sin leakage.
- **Sin conteo inicial o final:** no se calcula el consumo real; queda marcado.

## Pendiente

- Avisos por umbral de leakage y por inventario corregido después de cerrado.
- Producción de semielaborados: Dodo IS no da lo producido, solo los insumos que se usaron. La harina se cuadra contra su consumo de producción; la masa queda aparte.
