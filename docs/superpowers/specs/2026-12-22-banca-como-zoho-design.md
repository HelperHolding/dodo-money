# Banca como Zoho Books · entrega 1

**Fecha:** 2026-12-22 · **Estado:** diseño aprobado en chat, pendiente de revisión escrita.

## 1. Objetivo

Que administración trabaje el banco como en Zoho Books: entrar por cuenta, tocar un movimiento y **emparejarlo** con
algo ya registrado o **categorizarlo**, y que categorizar **cree el registro** (pago o gasto) sin capturarlo aparte en Compras.

**Éxito:**
- Un cargo del banco se convierte en pago de factura, gasto o comisión desde un solo panel.
- Ningún gasto se cuenta dos veces en el P&L y ningún pago se registra dos veces.
- El Flujo de efectivo sigue cuadrando con el banco al centavo.
- Todo se puede deshacer, con motivo e historial.

### Entregas

1. **Banca (este documento).**
2. Pagos realizados y anticipos a proveedor.
3. Reglas editables y traspasos ligados en las dos cuentas.
4. Conciliación por periodo, con saldo final, cierre y saldo en libros.

### Lo que no cambia

- Administración edita; corporativo consulta; los demás roles no entran.
- La importación del Excel de Banregio y sus validaciones.
- La pantalla Compras → Pagos (Hoy / Vencido / Próximos) y sus candados.
- Lo ya conciliado: conserva su tipo, concepto y nota. No se crean registros hacia atrás.

## 2. Pantallas

### 2.1 `/banca`: cuentas

- Una tarjeta por cuenta: razón social, banco y terminación, último saldo reportado con su fecha y número de
  movimientos sin categorizar. Botón «Importar Excel» (admin).
- Debajo, **Plataformas por liquidar**: Rappi, NetPay y dLocal, con las vistas actuales `?vista=rappi|netpay|dlocal`.
- Sin cuentas: invitación a importar el primer reporte.

### 2.2 `/banca/cuentas/[id]`: movimientos

- Encabezado: cuenta, saldo del banco y su fecha. Pestañas **Sin categorizar · N**, **Categorizados** y **Todos**.
  Filtros: fechas, búsqueda en descripción y referencia. Páginas de 50. Pestaña, filtros y página viven en la URL.
- Cada renglón: fecha, descripción, referencia, importe con signo y estado:

| Estado | Cuándo |
|---|---|
| Coincidencia | Hay una sugerencia con documento |
| Reconocido | Una regla de texto propone la categoría |
| Sin categorizar | Sin sugerencia |
| Emparejado | Vinculado con algo que ya existía |
| Categorizado | Se creó un registro o quedó solo como movimiento |

- Los movimientos de una sugerencia de grupo (depósito NetPay con su comisión e IVA; comisión bancaria con su IVA) se
  muestran en un solo renglón que dice cuántos incluye.
- «Confirmar N exactas» se conserva: solo empareja sugerencias con documento y diferencia cero; nunca crea registros.
- Las sugerencias se calculan solo para los movimientos de la página, con las mismas ventanas de fechas de hoy. Las
  coincidencias de grupo incluyen a sus miembros aunque caigan en otra página.
- «Historial de importaciones» y la descarga del Excel original se conservan, plegados.
- Es una lista de renglones, sin desplazamiento horizontal en celular.

### 2.3 Panel del movimiento

Lateral en escritorio y a pantalla completa en celular. Se abre con `?mov=<id>`, así que se puede compartir y «Atrás» lo cierra.

- **Emparejar:** la sugerencia arriba y, debajo, los documentos posibles con buscador por monto, fecha y proveedor.
  Se pueden marcar varios; se muestra seleccionado, movimiento y diferencia. Una diferencia exige nota, como hoy.
- **Categorizar:** categoría y solo los campos que esa categoría necesita (sección 3). Antes de «Guardar», una frase dice
  qué se va a crear y cuánto entra al P&L.
- Si ya está categorizado: qué se registró, con enlaces al pago y a la factura o gasto, quién y cuándo, y «Deshacer».

### 2.4 Direcciones anteriores

`/banca?vista=banregio` y `/banca?vista=conciliacion` redirigen a la cuenta equivalente conservando `cuenta`, `desde`, `hasta`.
Con `importacion`, a la cuenta de ese reporte. Los enlaces de Flujo de efectivo se actualizan.

## 3. Categorías

| Categoría | Lado | Campos | Qué crea | Concepto de flujo | P&L |
|---|---|---|---|---|---|
| Pago de factura | cargo | proveedor, facturas y monto por factura | Pago aplicado a las facturas | Según la cuenta de la factura | No cambia |
| Gasto sin factura | cargo | proveedor, cuenta del P&L, sucursal u Oficina, concepto, IVA (0 por omisión) | Documento manual + pago | Según la cuenta del P&L | Importe sin IVA |
| Comisión bancaria | cargo | sucursal u Oficina, nota opcional | Documento manual + pago, con comisión e IVA juntos | `comisiones_bancarias` | Comisión sin IVA, en «Otros gastos» |
| Comisión de cobro (NetPay) | cargo | nota | Nada | `comisiones_cobro` | No cambia: se calcula por porcentaje |
| Nómina | cargo | nota opcional | Nada | `nomina` | No cambia: sale de Nómina |
| IMSS e impuestos | cargo | nota | Nada | `imss_impuestos` | No cambia |
| Depósito de efectivo | abono | nota | Nada | `deposito_efectivo` | No cambia |
| Devolución de proveedor | abono | nota | Nada | `proveedores` | No cambia; la nota de crédito se registra en Compras |
| Préstamo, capital, intereses | según | nota | Nada | el que corresponda | No entra |
| Traspaso entre cuentas | ambos | nota | Nada | `traspaso_interno` | No entra |
| Otro movimiento | ambos | concepto de flujo, nota | Nada | el elegido | No entra, y la pantalla lo dice |

Cobros con tarjeta y de Rappi no son categorías: se emparejan con días de venta y paidlots, como hoy.

Reglas:

- **Pago de factura:** se eligen facturas de **un proveedor** y de la **razón social de la cuenta**, con saldo. La suma debe
  ser exactamente el cargo; se permiten abonos. Cada pago corresponde a un solo movimiento. Si las facturas tienen cuentas distintas, el concepto de flujo es el de la que recibe más dinero, como hoy.
- **Gasto sin factura:** `inversiones`, `insumos` y `regalias` se permiten y la frase previa aclara que no afectan el EBITDA.
  Si después llega el CFDI, se usa «Convertir con XML», que ya existe para documentos manuales.
- **Comisión bancaria:** el cargo y su cargo «IVA de…» del mismo día se proponen juntos; se pueden separar. El
  importe de IVA es el del movimiento de IVA; si solo hay un cargo, IVA es 0. La primera vez en cada cuenta se elige el
  **proveedor del banco** en el catálogo y queda guardado.
- **Sucursal:** Oficina por omisión; las sucursales ofrecidas son las de la razón social de la cuenta.

## 4. Base de datos (una migración)

### 4.1 Columnas

- `banca_cuentas.proveedor_banco_id uuid references proveedores`: proveedor de sus comisiones.
- `banca_conciliaciones.tipo` acepta además `pago_factura`, `gasto` y `comision_bancaria`.
- `banca_conciliaciones.pago_creado_id` y `factura_creada_id`: lo que esa categorización creó. Nulos al emparejar.
  Un check exige pago en los tres tipos nuevos, y factura en `gasto` y `comision_bancaria`.

Los documentos creados son normales: `facturas.origen='manual'` y `pagos.origen_fondos='transferencia'`. Así saldos, P&L,
reportes y conversión a CFDI siguen funcionando sin casos nuevos.

### 4.2 `categorizar_banca(p_solicitud uuid, p_movimientos uuid[], p_datos jsonb) returns uuid`

Security definer, solo admin, idempotente por `p_solicitud` como `conciliar_banca`. Todo ocurre en una transacción:

1. Bloquea los movimientos y comprueba que sean cargos de una misma cuenta y no estén conciliados.
2. Crea el documento manual si la categoría lo necesita, con fecha del movimiento y vencimiento ese mismo día.
3. Crea el pago con las validaciones internas de `registrar_pago`: proveedor, saldo, cotejo con la orden, estado.
   Fecha, monto, referencia, cuenta y `rfc_pagador` salen **del movimiento y de su cuenta**, no del navegador.
4. Inserta la conciliación, sus movimientos y el pago como documento, con diferencia cero.

El movimiento bancario sustituye al comprobante. Si cae fuera de los días de pago, el motivo se escribe solo:
«Movimiento bancario del dd/mm/aaaa». Una factura con reserva de bóveda pendiente se rechaza hasta liberar la reserva.

Las categorías que no crean nada siguen usando `conciliar_banca`, sin cambios en su firma.

### 4.3 Candados contra duplicados

- **Pago parecido:** pago activo por transferencia, sin conciliar, de la misma razón social, mismo monto y fecha a
  ±7 días. Si es del **mismo proveedor**, la base rechaza y la pantalla ofrece emparejarlo. Si es de otro proveedor, solo avisa.
  Los pagos antiguos sin razón social identificada también cuentan.
- **Factura pendiente parecida** al crear un gasto sin factura: mismo proveedor y razón social con saldo igual al cargo.
  Pide confirmar «No es esta factura»; la confirmación queda en la conciliación.
- Para insistir en un pago del mismo proveedor y monto, por ejemplo dos entregas idénticas, se confirma «Es otro pago» con nota.
- **Al revés:** `registrar_pago_simple` rechaza por transferencia un pago del mismo proveedor, monto y razón social si ya
  existe uno creado desde Banca a ±7 días, salvo confirmación «Es otro pago» en el formulario de Pagos.
- **Aviso del P&L «Posible duplicado»:** varias comisiones bancarias del mes son normales y no deben dispararlo entre sí.
  Sí debe avisar cuando conviven comisiones creadas desde Banca y un CFDI del mismo banco en la misma cuenta.

### 4.4 Deshacer

`anular_conciliacion(p_id, p_motivo)` conserva su firma y permisos. Motivo de 5 a 1,000 caracteres.

| Qué se hizo | Al deshacer |
|---|---|
| Emparejado o solo movimiento | Libera los vínculos, como hoy |
| Pago de factura | También anula el pago; la factura recupera su saldo |
| Gasto o comisión | También anula el pago y cancela el documento manual |
| Gasto que ya se convirtió a CFDI | Anula el pago; el CFDI se conserva por pagar y se avisa |

`anular_pago` rechaza un pago con conciliación bancaria activa y dirige a Banca → Deshacer. Hoy se puede anular y deja
una conciliación apuntando a un pago anulado; la prueba SQL lista los casos existentes, sin modificarlos.

## 5. Código

- `lib/banca/conciliacion.ts`: se conservan las sugerencias; las comisiones bancarias pasan a proponer la nueva
  categoría y agrupan su IVA.
- `lib/banca/categorias.ts` (nuevo, puro): categorías, campos, concepto de flujo, efecto en P&L y la frase previa.
- `app/banca/cuentas/[id]/`: página, `datos.ts`, `acciones.ts`, lista y panel. El panel es componente de cliente;
  la lista y las lecturas se quedan en el servidor.
- `app/banca/conciliacion/` y `Banregio.tsx` se retiran cuando su contenido viva en la pantalla nueva.
- `lib/finanzas/duplicados.ts`: ajuste de comisiones de la sección 4.3.
- `lib/finanzas/flujo.ts`: sin cambios; lee el concepto de la conciliación.
- Detalle del pago: «Registrado desde Banca», con enlace al movimiento en vez de comprobante.
- Estilo: pastel de Dodo y componentes existentes, sin copiar la marca de Zoho.

## 6. Errores y casos límite

- Dos personas categorizan el mismo movimiento: la segunda recibe «Ya está conciliado» y se recarga la lista.
- Doble clic o reintento: la misma solicitud devuelve el mismo resultado.
- La factura cambió de saldo mientras el panel estaba abierto: la base rechaza y no se crea nada.
- Un error conserva abierto el panel y lo capturado.
- Proveedor inexistente: enlace al alta de proveedores; no se crea desde Banca.
- Cuenta en moneda distinta de MXN: fuera de alcance, el importador no la acepta.

## 7. Pruebas

- **Unitarias:** categorías por lado, frase previa, agrupación comisión + IVA, estados, aviso de duplicados.
- **SQL (`supabase/pruebas/`, termina en «PRUEBAS OK») y PGlite:**
  - Cada categoría crea exactamente lo de la sección 3.
  - Comisión de $10.00 + IVA de $1.60: gasto de $10.00 en P&L y pago de $11.60.
  - Abono parcial y varias facturas; suma distinta al cargo, rechazada.
  - Factura de otra razón social u otro proveedor, rechazada.
  - Pago parecido, factura parecida y confirmaciones.
  - Repetir la solicitud no duplica; un fallo a la mitad no deja nada creado.
  - Deshacer en los cuatro casos; `anular_pago` bloqueado.
  - Corporativo y anónimo no escriben; las conciliaciones previas no cambian.
- **Pantalla:** pestañas, redirecciones, celular sin desplazamiento horizontal, panel con teclado.
- `npm test`, `npm run typecheck` y `npm run build`.
- La revisión en navegador con datos reales queda para después de la migración: no hay entorno local con datos.

## 8. Publicación

1. Migración y prueba SQL → Sebastián las corre en producción y confirma «PRUEBAS OK».
2. Solo entonces se integra el PR con la pantalla nueva.
3. Se elige el proveedor del banco de cada cuenta y se categoriza una comisión pequeña; se revisa en el pago, el P&L y el
   Flujo, y se deshace para comprobar que todo regresa.

La migración es compatible con la pantalla actual mientras se publica la nueva.

## 9. Fuera de alcance

Conexión automática con el banco, reglas editables, traspasos ligados en ambas cuentas, anticipos, saldo en libros, cierre
por periodo, pólizas contables, caja y bóveda como cuentas de Banca, y liquidaciones de NetPay o dLocal.
