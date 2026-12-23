# Banca: emparejar y categorizar movimientos

## Alcance

Cada movimiento importado de Banregio se **empareja** con algo ya registrado o se **categoriza**. Categorizar puede crear el pago o el gasto, sin capturarlo aparte en Compras. Todo queda con un concepto para el Flujo de efectivo. No crea ventas ni mueve caja o bóveda.

Administración empareja, categoriza y deshace. Administración y corporativo consultan; los demás roles no entran.

## Pantallas

- **`/banca`:** una tarjeta por cuenta, con su último saldo reportado y cuántos movimientos faltan por categorizar. Debajo, **Plataformas por liquidar**: Rappi, NetPay y dLocal (`?vista=rappi|netpay|dlocal`).
- **`/banca/cuentas/[id]`:** pestañas Sin categorizar, Categorizados y Todos; filtros de fechas y texto; páginas de 50. Pestaña, filtros y página viven en la dirección. El historial de importaciones, con la descarga del Excel original, está plegado al final.
- **Panel del movimiento:** se abre con `?mov=<id>`. Tiene Emparejar y Categorizar o, si ya está registrado, lo que se hizo y Deshacer.
- `/banca?vista=banregio` y `/banca?vista=conciliacion` llevan a la cuenta equivalente con sus fechas.

Estados de la lista: **Coincidencia** (hay un documento sugerido), **Reconocido** (una regla propone la categoría), **Sin categorizar**, **Emparejado** y **Categorizado**.

## Emparejar

- **Pago a proveedor:** cargos contra pagos por transferencia de Compras → Pagos que no estén anulados. Los pagos con Tarjeta no se ofrecen: si un cargo ya se capturó en Compras con Tarjeta, no se debe volver a categorizar en Banca como pago o anticipo, porque quedaría registrado dos veces.
- **Cobro con tarjeta:** el depósito de NetPay (venta bruta), con su comisión e IVA del mismo día, contra la venta con tarjeta de Dodo IS de días anteriores, en un lapso de hasta 7 días.
- **Cobro de Rappi:** depósitos contra paidlots de reportes financieros vigentes.

El concepto de flujo de un pago emparejado sale de su factura, con la misma regla que «Pago de factura». Un anticipo registrado en Compras también se empareja; como no tiene factura, usa la cuenta de su proveedor.

Los montos y la diferencia los calcula la base; una diferencia distinta de cero exige nota. «Confirmar N exactas» solo empareja las coincidencias con documento y diferencia cero; nunca crea registros y se oculta mientras hay una búsqueda por texto.

Un día de venta emparejado no se puede reemplazar desde Ventas → Importar: el aviso dice qué fechas son. Después de usar Deshacer sí se puede (migración `20261222180000_reimportar_dia_desemparejado.sql`). El historial conserva el día y el monto que tenía al emparejarse; al volver a emparejar se usa el importe nuevo.

## Categorizar

| Categoría | Lado | Campos | Qué crea | Concepto de flujo | P&L |
|---|---|---|---|---|---|
| Pago de factura | cargo | proveedor, facturas y monto por factura; si sobra, «Dejar $… a favor de este proveedor» | Pago aplicado a las facturas, con la diferencia a favor si se marca | Según la cuenta de la factura (ver abajo) | No cambia |
| Anticipo a proveedor | cargo | proveedor, motivo, orden de compra opcional | Pago sin factura, todo a favor | Según la cuenta del proveedor (ver abajo) | No cambia |
| Gasto sin factura | cargo | proveedor, cuenta del P&L, sucursal, concepto, IVA (0 por omisión) | Documento manual y pago | Según la cuenta del P&L | Importe sin IVA |
| Comisión bancaria | cargo | proveedor del banco, sucursal, nota opcional | Documento manual y pago, con comisión e IVA juntos | Comisiones bancarias | Comisión sin IVA, en «Otros gastos» |
| Comisión de cobro (NetPay) | cargo | nota | Nada | Comisiones de cobro | No cambia: se calcula por porcentaje |
| Nómina | cargo | nota opcional | Nada | Nómina | No cambia: sale de Finanzas → Nómina |
| IMSS e impuestos | cargo | nota | Nada | IMSS e impuestos | No cambia |
| Depósito de efectivo | abono | nota | Nada | Depósito de efectivo | No cambia |
| Devolución de proveedor | abono | nota | Nada | Proveedores | No cambia; la nota de crédito se registra en Compras. No baja el saldo a favor |
| Préstamo recibido | abono | nota | Nada | Préstamo recibido | No entra |
| Pago de capital | cargo | nota | Nada | Pago de capital | No entra |
| Intereses | ambos | nota | Nada | Intereses | No entra |
| Traspaso entre cuentas | ambos | nota | Nada | Traspaso interno, fuera del flujo | No entra |
| Otro movimiento | ambos | concepto de flujo, nota | Nada | El elegido | No entra |

- Sin sugerencia, la categoría empieza en «Elige…» y es obligatoria. La nota sugerida solo vale para su categoría: al cambiarla se borra, salvo que ya se haya escrito otra.
- **Pago de factura:** facturas de un proveedor y de la razón social de la cuenta. La suma debe ser exactamente el cargo y se permiten abonos. La excepción es un cargo mayor: si las facturas elegidas quedan liquidadas, se marca «Dejar $… a favor de este proveedor» y la diferencia queda como pago de más. Si el proveedor ya tiene saldo a favor con la razón social de la cuenta, un aviso pide aplicarlo antes de pagar, sin bloquear; si no se pudo consultar, también lo dice. «Ver factura» abre su detalle en otra pestaña, por ejemplo para marcarla como revisada si no cuadra con su orden.
- **Concepto de flujo de un pago:** la cuenta del renglón de mayor monto de la factura que recibe más dinero; si ese renglón no trae cuenta, la del encabezado, como en el P&L. Una factura con cuentas mezcladas va completa a un solo concepto. La regla está en `categorizar_banca` y en `cuentaDePago` (`lib/banca/conciliacion.ts`): deben cambiar juntas.
- **Anticipo a proveedor:** el proveedor debe estar activo y el motivo lleva de 5 a 500 caracteres. La orden es opcional; debe estar confirmada o cerrada y ser del proveedor y de la razón social de la cuenta. El pago queda emparejado con el movimiento. El saldo se aplica después a las facturas (`docs/pagos-saldo-favor.md`).
- **Concepto de flujo de un anticipo:** la cuenta del proveedor, con la misma equivalencia que la de una factura; sin cuenta, «Proveedores». Está en `categorizar_banca` y en `cuentaDelPago` (`lib/banca/conciliacion.ts`): deben cambiar juntas.
- **Gasto sin factura:** con insumos, inversiones o regalías queda como dato informativo y no afecta el EBITDA. Si después llega el CFDI, se usa «Convertir con XML».
- **Sucursal:** Oficina solo existe para la razón social principal, donde es la opción por omisión. Las demás eligen una de sus sucursales.
- **Comisión e IVA:** se proponen juntos si son del mismo día y concepto, y el IVA es el 16 % de la comisión (±2 centavos). Si no, cada cargo se propone por separado, con IVA 0; un IVA suelto lleva una nota para revisarlo.
- **Mes en el P&L:** la comisión bancaria cubre siempre el mes de su movimiento. El gasto sin factura sigue la regla de cobertura del proveedor.
- **Proveedor nuevo:** se da de alta en otra pestaña; «Actualizar lista» lo trae al panel sin perder lo escrito.
- **Proveedor del banco:** se elige del catálogo en la primera comisión de cada cuenta. Queda guardado y se puede cambiar en la siguiente.
- Fecha, monto, referencia y cuenta del pago salen del movimiento, que sustituye al comprobante. Fuera de los días de pago, el motivo se escribe solo.

Las reglas de sugerencia están en `lib/banca/conciliacion.ts` y las categorías en `lib/banca/categorias.ts`. El Excel de Banregio recorta la descripción a unos 60 caracteres; por eso las reglas leen descripción y referencia.

## Candados

- Un movimiento, un pago, un día de venta y un paidlot pertenecen a lo más a un registro activo de Banca.
- **Pago parecido:** si ya hay un pago por transferencia sin emparejar al mismo proveedor, por el mismo monto y a ±7 días, la base pide emparejarlo o confirmar «Es otro pago» con nota. Si es de otro proveedor, el panel solo avisa.
- **Factura parecida:** un gasto sin factura pide confirmar «No es esta factura» si el proveedor tiene una factura pendiente con ese mismo saldo.
- **Desde Compras:** registrar por transferencia un pago igual a uno creado en Banca pide la misma confirmación (`docs/tecnica/corrida-pagos.md`).
- **Reserva de bóveda:** una factura con reserva pendiente no se paga por banco hasta liberarla.
- **P&L, «Posible duplicado»:** varias comisiones creadas desde Banca no avisan entre sí. Sí avisan junto a otro documento del banco en la misma cuenta, por ejemplo su CFDI mensual. Si no se pueden leer las comisiones, el P&L carga igual y ese aviso puede aparecer de más.

## Deshacer

Está en el panel del movimiento y exige un motivo de 5 a 1,000 caracteres.

| Qué se hizo | Al deshacer |
|---|---|
| Emparejado o solo movimiento | Se separa; los documentos no cambian |
| Pago de factura | Se anula el pago y todas sus facturas recuperan el saldo que cubrió. Si dejó saldo a favor, también se quita de las facturas donde se aplicó |
| Anticipo a proveedor | Se anula el pago y se quita su saldo a favor; las facturas donde se aplicó recuperan su saldo |
| Gasto o comisión | Se anula el pago y se cancela el documento manual |
| Gasto ya convertido a CFDI, o sustituido por uno | Se anula el pago; el CFDI se conserva por pagar y se avisa |

Antes de deshacer, el panel lista con folio todas las facturas afectadas: las que recuperan el saldo que cubrió el pago y, aparte, a las que se les quita el saldo a favor que se aplicó después. Si no pudo consultarlas, lo advierte y pide recargar.

Un pago ligado a Banca no se anula desde Compras: su detalle enlaza al movimiento, y ahí se usa Deshacer. Si el pago solo estaba emparejado, después de deshacer se anula en Compras.

## Activación

1. En Supabase → SQL Editor, pegar completo `supabase/migrations/20261222120000_banca_categorizar.sql` y ejecutarlo una vez. Requiere las migraciones anteriores de Banca y no modifica lo ya conciliado. Qué puede aparecer:
   - **Pide confirmar porque el script puede ser destructivo:** es lo esperado, porque reemplaza una restricción. No borra datos; confirmar.
   - **Un error que menciona `lock timeout`:** alguien estaba usando esas tablas. No se guardó nada; ejecutarlo otra vez.
   - **`column "proveedor_banco_id" of relation "banca_cuentas" already exists`:** la migración ya estaba instalada y no se cambió nada. Continuar con el paso 2.
   - **Cualquier otro error:** tampoco se guardó nada. Copiar el mensaje completo y no continuar.
2. Ejecutar `supabase/pruebas/20261222120000_banca_categorizar.sql`. El error final `PRUEBAS OK` es intencional y revierte los datos de ensayo; puede listar conciliaciones anteriores con un pago anulado, para revisarlas. `FALLÓ` o `FALTAN DATOS` tampoco guardan nada: copiar el mensaje completo y no publicar. Si menciona `lock timeout`, ejecutarla otra vez.
3. Con ese resultado, integrar el PR que publica las pantallas.
4. Categorizar una comisión pequeña y elegir el proveedor del banco. Revisar el pago, el P&L y el Flujo de efectivo, y deshacerla.

El anticipo y el pago de más requieren además `20261223120000_pagos_saldo_favor.sql` y su prueba, con los pasos de `docs/pagos-saldo-favor.md`.
