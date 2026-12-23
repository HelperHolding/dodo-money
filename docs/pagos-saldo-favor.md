# Saldo a favor con proveedores

Es dinero que un proveedor nos debe y que después se usa para pagar sus facturas. Administración lo registra, lo aplica y lo quita. Corporativo solo consulta.

Estas pantallas funcionan cuando se termina la [activación](#activación).

## Lo básico

| Tipo | Cuándo se usa | ¿Sale dinero? |
|---|---|---|
| **Anticipo** | Pagas sin tener factura | Sí |
| **Pago de más** | Pagas facturas y el banco sacó más de lo que debían | Sí |
| **Saldo reconocido** | El proveedor acepta por escrito que nos debe | No |

- El saldo es de **un proveedor y una razón social**. No se usa en otra razón social.
- Todo es en pesos.
- Nunca se aplica solo. Alguien tiene que aplicarlo.

## Registrar un anticipo

1. Entra a **Compras → Pagos**.
2. Toca **Más → Registrar otro pago**.
3. Elige **Anticipo**.
4. Elige **Proveedor** y **Paga** (la razón social). Toca **Continuar**.
5. Llena:
   - **Monto del anticipo**
   - **Motivo del anticipo** (de 5 a 500 letras)
   - **Orden de compra (opcional)**: solo aparecen las confirmadas o cerradas de ese proveedor y razón social
   - **¿Cómo se paga?**: Transferencia o Tarjeta
   - **Fecha del pago**
   - **Referencia o clave de rastreo**
   - **Comprobante (PDF o foto)**, de hasta 5 MB
6. Si no es día de pago, escribe el **Motivo del pago extraordinario**.
7. Toca **Registrar anticipo**.

El proveedor tiene que estar activo. La razón social necesita su cuenta de pagos (**Finanzas → Catálogos → Razones sociales**).

## Registrar un pago de más

1. En **Compras → Pagos**, toca **Pagar** en el proveedor. Si ya tiene saldo a favor con esa razón social, un aviso lo dice con un enlace para aplicarlo antes de pagar. No impide registrar el pago.
2. Marca las facturas. Cada factura marcada se tiene que pagar **completa**.
3. En **Total pagado (solo si salió más dinero)** escribe lo que de verdad salió.
4. Marca **Quedan $… a favor de este proveedor**.
5. Llena la referencia, el comprobante y lo demás.
6. Toca **Revisar y confirmar** y después **Confirmar pago**.

Solo funciona con Transferencia o Tarjeta, y con el tipo de registro **Registrar pago**.

## Desde Banca

Si el cargo ya está en el estado de cuenta, regístralo desde ahí. Entra a **Banca**, abre la cuenta, abre el movimiento y elige **Categorizar**.

- **Anticipo:** en **Categoría** elige **Anticipo a proveedor**. Llena **Proveedor**, **Motivo del anticipo** y, si quieres, la orden de compra. Toca **Guardar**.
- **Pago de más:** elige **Pago de factura**, marca las facturas por su saldo completo y marca **Dejar $… a favor de este proveedor**. Toca **Guardar**. Al elegir el proveedor, el panel avisa si ya hay saldo a favor con la razón social de esa cuenta.

No lo captures dos veces:

- **Transferencia ya capturada en Compras:** en Banca usa **Emparejar**.
- **Tarjeta ya capturada en Compras:** Banca no la ofrece para emparejar; solo se emparejan los pagos por Transferencia. No vuelvas a categorizar ese cargo en Banca como anticipo o pago de factura, porque el pago quedaría registrado dos veces.

## Registrar un saldo que reconoce el proveedor

Ejemplo: una nota de crédito que llegó después de haber pagado la factura.

1. Entra a **Compras → Proveedores** y abre el proveedor.
2. En **Saldo a favor**, abre **Registrar saldo que reconoce el proveedor**.
3. Llena **Razón social**, **Monto**, **Fecha**, **Motivo** y **Referencia del documento**.
4. Adjunta el **Documento del proveedor (PDF o foto, hasta 5 MB)**. Es obligatorio.
5. Toca **Registrar saldo**.

No se registra ninguna salida de dinero. La misma referencia no se puede usar dos veces con el mismo proveedor.

## Aplicar saldo a una factura

**Desde la factura** (sirve para los tres tipos):

1. Abre la factura en **Compras → Compras y facturas**. Si hay saldo, verás **Hay $… a favor con este proveedor · ver en Pagos**.
2. En la pestaña **Pagos**, abre el saldo que quieres usar.
3. Revisa el **Monto** y la **Fecha de aplicación**.
4. Toca **Aplicar saldo**.

Se propone lo más que se puede: lo disponible o lo que debe la factura, lo que sea menor. Aparece primero el anticipo de la orden de esa factura y después el más antiguo.

**Desde el pago** (anticipo o pago de más): abre el pago, ve a **Saldo a favor**, elige la factura y toca **Aplicar saldo**.

No se puede aplicar si:

- la factura es de otro proveedor o de otra razón social, o está cancelada;
- el monto pasa lo disponible o lo que debe la factura;
- la fecha es anterior a la del saldo o posterior a hoy;
- la factura no cuadra con su orden y no está marcada como revisada;
- la factura tiene una reserva de bóveda pendiente.

## Quitar y anular

**Quitar un saldo aplicado:** en la factura (pestaña **Pagos**), en el pago o en el proveedor (saldos reconocidos), abre **Quitar**, escribe el **Motivo para quitar** y toca **Quitar saldo**. La factura vuelve a deber ese monto y el saldo vuelve a estar disponible. Queda anotado quién lo quitó.

Para cancelar una factura que tiene saldo aplicado, primero quítalo. Lo mismo para cambiar la sucursal de su orden.

**Anular un saldo reconocido:** primero quítalo de todas las facturas. Luego, en el proveedor, abre **Anular** y toca **Anular saldo**.

**Anular un anticipo o un pago de más:** abre el pago, abre **Anular el pago**, escribe el motivo (mínimo 10 letras) y toca **Anular pago**. También se quita el saldo que ya se había aplicado. La pantalla dice qué facturas vuelven a quedar por pagar.

**Si el pago está ligado a Banca:** abre su movimiento y usa **Deshacer**. Si se registró desde Banca, ahí queda anulado. Si solo estaba emparejado, después anúlalo en Compras. Antes de deshacer, el panel dice qué facturas recuperan el saldo que cubrió el pago y a cuáles se les quita el saldo a favor que se aplicó después.

## Corregir un pago que en realidad fue un saldo reconocido

Pasa cuando se capturó un pago, pero **no salió dinero**: se usó algo que el proveedor ya nos debía. Confirma primero que de verdad no salió.

1. Abre el pago y anúlalo. La factura vuelve a quedar por pagar.
2. En el proveedor, registra el **saldo reconocido** con su documento. Usa la misma razón social de la factura.
3. Aplica ese saldo a la misma factura.

## Consultar

- **Compras → Pagos → Pagos realizados:** todos los pagos, de cualquier mes. Puedes buscar por proveedor, referencia, folio o monto. En **Estado** hay **Con saldo a favor**, **Sin emparejar** y **Anulados**. Los saldos reconocidos no salen aquí porque no son pagos. El botón **Pagos realizados** abre todas las razones sociales, salvo que hayas elegido una.
- **Compras → Proveedores → el proveedor → Saldo a favor:** cuánto queda, por razón social.

## Qué pasa en lo demás

| Dónde | Qué pasa |
|---|---|
| **Factura** | Lo aplicado cuenta como pagado. Cambia su saldo y su estado |
| **P&L** | No cambia. El gasto cuenta cuando llega la factura |
| **Flujo de efectivo** | El dinero cuenta una sola vez, con su movimiento del banco. Aplicar saldo no mueve nada. Un anticipo va al concepto de la cuenta del proveedor; si no tiene, a Proveedores |
| **Pagado este mes** | Suma el pago completo el día que salió, también lo que quedó a favor. Aplicarlo no vuelve a sumar. Con una sucursal elegida, no incluye lo que quedó a favor; la lista que abre sí muestra los pagos completos de todas las sucursales, y la pantalla lo aclara |
| **Asistente** | En los pagos, **totalPagado** suma lo aplicado a facturas y lo que quedó a favor: es lo que se compara con «Pagado este mes». Con una sucursal, no incluye lo que quedó a favor |
| **Retenciones** (Nómina → Retenciones) | Lo aplicado con saldo cuenta en el **mes en que se aplica**, no en el mes en que salió el dinero. **Falta que el contador lo confirme** |
| **Complementos de pago** | Si aplicas saldo a una factura PPD, pide el complemento al proveedor |

## Avisos que puedes ver

- **Banca ya registró un pago a este proveedor por el mismo monto:** revisa que no sea el mismo. Si es otro, marca **Es otro pago** y explica por qué.
- **Esa referencia ya está en el pago del…:** ese pago ya se capturó.
- **Ya registraste este pago hace … min:** revisa **Pagos realizados** antes de repetirlo.
- **No se pudo confirmar si … quedó registrado** (o **guardado**): revisa primero Pagos realizados o el saldo. No lo captures otra vez sin revisar.
- **No se pudo consultar el saldo a favor:** recarga la página. No significa que sea cero. Al capturar un pago no lo impide, pero revisa el saldo antes de pagar.
- **No se pudieron leer las facturas de este pago:** recarga la página. No significa que el pago no tenga facturas.

## Qué no hace

- No registra devoluciones de dinero del proveedor. La categoría **Devolución de proveedor** de Banca solo clasifica el depósito: no baja el saldo a favor.
- No deja saldo a favor con pagos en efectivo, de bóveda o de caja.
- No detecta solo las notas de crédito que llegan después de pagar. Regístralas como saldo reconocido, con la nota como documento.
- No pasa saldo de una razón social a otra ni de un proveedor a otro.

## Activación

La hace Sebastián en Supabase. Las pantallas no se publican antes. Primero debe estar instalada `supabase/migrations/20261222120000_banca_categorizar.sql` ([pasos](banca-conciliacion.md#activación)).

1. En Supabase → SQL Editor, del proyecto de dodo-money, pega completo `supabase/migrations/20261223120000_pagos_saldo_favor.sql` y ejecútalo una vez. Puede aparecer:
   - **Pide confirmar porque el script puede ser destructivo:** es normal. No borra datos. Confirma.
   - **`lock timeout`:** no se guardó nada. Ejecútalo otra vez.
   - **`column "a_favor" of relation "pagos" already exists`:** ya estaba instalado. Sigue con el paso 2.
   - **Otro error:** no se guardó nada. Copia el mensaje completo y detente.
2. **Enseguida**, antes de que exista cualquier saldo a favor, ejecuta completo `supabase/pruebas/20261223120000_pagos_saldo_favor.sql`. Termina en un error a propósito y siempre borra sus datos de ensayo. Debe decir **PRUEBAS OK**.
   - Si dice **FALLÓ** y menciona `lock timeout`, alguien estaba usando esas tablas. Ejecútala otra vez.
   - Si dice **FALLÓ** por otra causa o **FALTAN DATOS**, copia el mensaje completo y no publiques.
   - Necesita un administrador activo, sin contraseña temporal pendiente de cambiar, y la razón social principal con su cuenta bancaria.
3. Antes de integrar falta la respuesta del contador sobre el mes de las retenciones. Si toca el mes del pago, primero se corrige.
4. Con **PRUEBAS OK** y esa respuesta, se integra el pull request a `main`. Antes deben estar en verde `Historial válido` y `Pruebas y tipos`.
