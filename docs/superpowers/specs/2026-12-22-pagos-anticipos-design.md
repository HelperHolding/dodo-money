# Pagos realizados y saldo a favor · entrega 2

**Fecha:** 2026-12-22 · **Estado:** diseño aprobado en chat, pendiente de revisión escrita.
**Antes:** [entrega 1, Banca](2026-12-22-banca-como-zoho-design.md).

## 1. Objetivo

Que administración maneje los pagos a proveedores como en Zoho Books: consultar todo lo pagado y dejar dinero a favor con
un proveedor para aplicarlo después a sus facturas.

**Éxito:**
- Cualquier pago, de cualquier mes, se encuentra desde una sola lista.
- Un anticipo, un pago de más y un saldo que reconoce el proveedor se registran sin inventar facturas ni transferencias.
- Cada peso a favor se usa una sola vez y se sabe de dónde salió y a qué factura fue.
- El P&L y el Flujo no cuentan dos veces el mismo dinero.

**Lo que no cambia:** Hoy, Vencido y Próximos; los candados actuales de pagos; el efectivo de bóveda y caja; los pagos ya
registrados, que quedan con $0.00 a favor.

## 2. Conceptos

| Nombre en pantalla | Qué es | ¿Sale dinero? |
|---|---|---|
| **Anticipo** | Pago sin factura; todo queda a favor | Sí |
| **Pago de más** | Pago con facturas y una parte a favor | Sí |
| **Saldo reconocido** | Lo que el proveedor acepta deber, con documento | No |
| **Aplicar saldo** | Usar saldo a favor para cubrir una factura | No |

El saldo a favor pertenece a un **proveedor y una razón social**. No se usa entre razones sociales distintas. Todo va en pesos.

## 3. Pantallas

### 3.1 Pagos realizados (`/compras/pagos/realizados`)

- Lista de todos los meses, lo más reciente primero, en páginas de 50.
- Búsqueda por proveedor, referencia, folio de factura o monto.
- Filtros: fechas, proveedor, razón social, forma de pago y estado (todos, con saldo a favor, sin emparejar, anulados).
- Cada renglón: fecha, proveedor, referencia, forma, facturas pagadas, saldo disponible y monto.
- «Emparejado» o «Sin emparejar» solo aparece en transferencias de una razón social con cuenta en Banca.
- El total de arriba suma los pagos del filtro completo, no solo los de la página, y excluye anulados.
- Se llega desde un botón visible en Pagos y desde «Pagado este mes», que la abre con ese mes. La dirección anterior
  (`?pestana=pagado`) lleva ahí.
- Los saldos reconocidos no aparecen: no son pagos. Se ven en el proveedor.

### 3.2 Registrar pago (`/compras/pagos/nuevo`)

- Se elige **Pago de facturas** o **Anticipo**. El anticipo pide monto, motivo, referencia y comprobante; la orden de compra
  es opcional y debe ser del mismo proveedor y razón social, confirmada o cerrada.
- En pago de facturas se puede escribir un «Total pagado» mayor. Avisa «Quedan $50.00 a favor de este proveedor» y exige
  marcar la confirmación. Solo se deja saldo si las facturas elegidas quedan liquidadas.
- Solo transferencia y tarjeta. Los días de pago, la cuenta configurada, la referencia repetida y los avisos de pago
  duplicado aplican igual que hoy.
- En pago de facturas, si el proveedor ya tiene saldo con esa razón social: «Este proveedor tiene $X a favor. Aplícalo a la
  factura antes de pagar.», con enlace, al revisar y al confirmar. No bloquea.

### 3.3 Proveedor

Sección **Saldo a favor**, por razón social: disponible, origen, fecha, monto original, aplicado y restante. Aquí se registra un
saldo reconocido con monto, fecha, motivo, referencia y documento (PDF o foto) obligatorios.

### 3.4 Factura

- Con saldo disponible muestra «Este proveedor tiene $X a favor» y **Aplicar saldo**. Nunca se aplica solo.
- Se elige el origen, y se propone el menor entre lo disponible y lo que debe la factura. Si hay varios, primero el más antiguo.
- Si la factura viene de la orden de un anticipo, ese anticipo aparece primero.
- El historial muestra cada aplicación con origen, fecha y quién la hizo. Se puede quitar con motivo.

### 3.5 Detalle del pago

Muestra lo pagado al registrarse, lo aplicado después y lo disponible, con botón para aplicarlo a una factura pendiente.
Antes de anular, lista las facturas que vuelven a quedar por pagar.

### 3.6 Banca

- Nueva categoría **Anticipo a proveedor**: proveedor, motivo y orden opcional. Crea el pago y lo deja emparejado.
- **Pago de factura** acepta un cargo mayor que lo aplicado, con la misma regla y confirmación de 3.2, y con el mismo
  aviso de saldo disponible para la razón social de la cuenta.
- **Deshacer** anula el pago y quita sus aplicaciones, avisando antes qué facturas afecta: las que
  recuperan el saldo que cubrió el pago y las que recibieron después su saldo a favor.
- **Emparejar** ofrece los anticipos registrados en Compras como cualquier pago.

## 4. Datos

- `pagos.a_favor` (0 por omisión, entre 0 y el monto): lo que quedó sin aplicar al registrar. Siempre se cumple
  `aplicado al registrar + a_favor = monto`. También `pagos.orden_id` y `pagos.motivo_anticipo`.
- `proveedor_saldos`: saldos reconocidos, con anulación y motivo. No se borran.
- `saldo_aplicaciones`: factura, monto, fecha, usuario y **un solo** origen (pago o saldo reconocido). Quitar una aplicación la
  marca con fecha, usuario y motivo; no la borra.
- `saldos_favor`: vista que une los dos orígenes y calcula `disponible = original − aplicaciones vigentes`.
- `pago_aplicaciones` conserva su significado: lo aplicado al registrar el pago.
- Consulta para administración y corporativo. Se escribe solo mediante funciones que exigen administración.

Una tabla aparte para las aplicaciones posteriores conserva la fecha y el autor de cada una, y permite el mismo trato para los
dos orígenes. Sumar sobre `pago_aplicaciones` perdería esa historia.

## 5. Reglas

1. Aplicar bloquea el origen y la factura en la base: dos personas a la vez no gastan el mismo saldo.
2. No se aplica más que lo disponible ni más que el saldo de la factura.
3. Origen y factura son del mismo proveedor y razón social. La factura debe ser de ingreso y no estar cancelada.
4. La factura pasa los mismos candados que un pago: si no cuadra con su orden, se marca revisada; si tiene una reserva de
   bóveda pendiente, se libera.
5. La fecha de aplicación va de la fecha del origen a hoy.
6. Repetir el mismo envío no duplica: cada registro y aplicación lleva una solicitud única.
7. Un saldo reconocido con aplicaciones no se anula hasta quitarlas.
8. Una factura con saldo aplicado no se cancela hasta quitarlo.
9. Un pago emparejado solo se anula desde Banca, como hoy.

## 6. Efecto en lo demás

| Parte | Regla |
|---|---|
| Saldo y estado de facturas | Lo pagado suma `pago_aplicaciones` y las aplicaciones vigentes de saldo |
| P&L | Sin cambio: el gasto cuenta con la factura |
| Flujo | El dinero cuenta una vez, con el movimiento del banco. El anticipo usa la cuenta del proveedor; si no tiene, «Proveedores» |
| Complementos de pago | Aplicar saldo a una factura PPD también pide complemento |
| Retenciones | Cuentan en el mes de la **aplicación**. **Pendiente de confirmar con el contador** |
| Pagado este mes | Suma el pago completo el día que salió, incluida la parte a favor. Aplicar saldo no vuelve a sumar. Con filtro de sucursal no incluye lo que quedó a favor, y se aclara que la lista muestra los pagos completos de todas las sucursales |
| Convertir un gasto a CFDI | Las aplicaciones de saldo pasan al CFDI junto con los pagos |
| Corregir sucursal de una orden | Se bloquea también si la factura tiene saldo aplicado |
| Inversiones de aperturas | Lo pagado incluye el saldo aplicado |
| Asistente (MCP) | Los pagos informan lo que quedó a favor y `totalPagado`, comparable con «Pagado este mes» |

## 7. Errores

Los mensajes dicen qué pasó y qué hacer, por ejemplo: «Este saldo ya solo tiene $20.00 disponibles. Recarga y elige otro monto».
Si falla un registro, no se guarda ningún pago ni saldo. El archivo ya subido queda guardado sin ligar, porque el almacén no
permite borrar. Si no se puede leer el saldo a favor, se avisa; no se muestra $0.00. Los formularios conservan lo capturado cuando piden una confirmación.

## 8. Pruebas

- **Base (PGlite y prueba SQL para Supabase):** los tres orígenes, aplicar parcial y total, exceder saldo o factura, otra razón
  social, otro proveedor, repetir solicitud, quitar, anular con aplicaciones, permisos y que lo anterior quede en $0.00 a favor.
- **Cálculos:** pagado del mes, retenciones por fecha de aplicación, cuenta de Flujo del anticipo e inversiones.
- **Pantallas:** filtros, paginado, confirmación de pago de más y teléfono a 375 px.
- Suite completa, tipos y build antes del PR.

## 9. Activación

1. Sebastián ejecuta la migración y su prueba en Supabase y confirma **PRUEBAS OK**.
2. Solo entonces se integra el PR. La migración funciona con las pantallas actuales mientras tanto.
3. **Sigma, $404.91 del 16 de diciembre:** Sebastián confirma que no salió dinero. Si es así, se anula ese pago, se registra como
   saldo reconocido y se aplica a la misma factura. No se corrige solo.

## 10. Fuera de alcance

- Devoluciones de dinero del proveedor.
- Anticipos y pagos de más en efectivo.
- Detectar solo el saldo que surge cuando una nota de crédito llega después de pagar la factura. Se puede capturar a mano como
  saldo reconocido, con la nota como documento.
- Reglas de Banca, traspasos y cierre por periodo (entregas 3 y 4).
