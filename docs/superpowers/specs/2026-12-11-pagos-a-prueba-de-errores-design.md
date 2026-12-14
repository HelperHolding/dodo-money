# Pagos a prueba de errores

Fecha: 2026-12-11 · Estado: diseño aprobado en chat, pendiente de revisión escrita.

## Qué queremos

Los financieros (rol `admin`) registran pagos a proveedores desde `/compras/pagos`. Sebastián reporta dos
tipos de error:

1. **Razón social o cuenta equivocada.** Hoy no existe un campo de razón social al pagar, `cuenta_origen` es texto
   libre y un mismo pago puede mezclar facturas de Master Sitru (CMS230321FI8) y de Helper (HCM260306B93).
2. **Se pierden en la pantalla.** La misma factura aparece en Hoy, Rango, calendario y Vencidas/Semana, y el botón de
   pago se repite en encabezados, grupos y renglones (`page.tsx:150,168,183`; `TablaFacturasPago.tsx:13,22`).

Meta: el camino normal (pagar lo de hoy) debe tomar pocos clics y no dejar lugar a equivocarse de razón social ni
de cuenta. Todo lo demás (abonos, efectivo, histórico, programar, compromisos, reservas, complementos, Excel) sigue
disponible, pero a uno o dos clics.

Dato confirmado por Sebastián: **cada razón social paga desde una sola cuenta bancaria.**

## Lo que no cambia

- Quién puede pagar: solo `admin`; `corporativo` consulta.
- Estados de la factura (por_pagar → parcial → pagada) y de los pagos (activo/anulado con motivo).
- Pagos en efectivo desde bóveda o caja de ventas e históricos: mismas reglas de hoy (`registrar_pago_simple`).
- Rutas `/programar`, `/compromisos`, `/reservas`, `/[id]`: siguen existiendo; solo cambian los arreglos de la sección D.

## A. Pantalla principal (`/compras/pagos`)

- **Selector de razón social arriba**, obligatorio, como segmentos: «Master Sitru» | «Helper». La elección vive en
  la URL (`?empresa=RFC`); si no hay, se usa la principal. Debajo, una franja fija:
  «Pagas desde HELPER COMERCIALIZADORA MASTER · BBVA ••1234». Si la razón social no tiene cuenta configurada, la
  franja lo dice en rojo, con un enlace a Compras → Razones sociales, y los botones «Pagar» en transferencia quedan deshabilitados.
- **KPIs**: se quedan los cuatro (Vencido, Esta semana, Próximos 30 días, Pagado este mes), filtrados por la razón
  social elegida.
- **Tres pestañas: Hoy · Vencido · Próximos.** Cada factura vive en exactamente una:
  - Hoy: programadas para hoy, sin las vencidas.
  - Vencido: fecha programada o de vencimiento anterior a hoy.
  - Próximos: el resto con saldo.
  La pestaña activa también va en la URL. «Pagado este mes» se ve desde su KPI (lista de pagos del mes).
- **Una tarjeta por proveedor** con sus facturas (folio, sucursal, saldo, íconos pequeños de PDF/XML/comprobante)
  y **un solo botón «Pagar»** que lleva al flujo B con todas sus facturas de esa razón social preseleccionadas.
  «Datos del proveedor» queda como enlace pequeño en la tarjeta.
- **Menú «Más»** en el encabezado con: Registrar pago (sin factura de la lista / histórico), Programar pagos,
  Compromisos fijos, Reservas de bóveda, Subir complementos XML, Calendario y Excel. Desaparecen de la vista
  principal la tabla «Por pagar hoy» duplicada, el calendario y los bloques plegables.
- Filtros de proveedor y sucursal: un solo renglón compacto encima de las pestañas.

## B. Pagar en dos pasos (`/compras/pagos/nuevo`)

Se entra con `?proveedor=…&empresa=RFC` (desde la tarjeta) o desde «Más → Registrar pago» (elige proveedor y
razón social primero).

**Paso 1 · Revisar**
- Lista de facturas del proveedor **solo de esa razón social**, marcadas por su saldo completo. Se pueden desmarcar.
- El total se calcula; no hay campo «Monto» que teclear. «Pagar otra cantidad» en una factura abre su monto
  (abono) con validación al vuelo (no más que el saldo).
- Forma de pago propuesta: la `forma_pago_habitual` del proveedor; si no tiene, transferencia.
- Fecha: hoy por defecto.
- Transferencia/tarjeta: referencia y comprobante **obligatorios**. La cuenta no se pide: se muestra la de la
  razón social.
- Efectivo/histórico: los campos de hoy (sucursal/turno, nota, documento).
- Cambiar la forma de pago ya no borra montos ni facturas marcadas.
- Si queda saldo en una factura con abono, se propone la siguiente fecha de pago (programar el resto) en lugar de
  dejarla sin programar en silencio.

**Paso 2 · Confirmar**
- Tarjeta grande, no editable: «Vas a pagar **$X** a **PROVEEDOR** desde **HELPER COMERCIALIZADORA MASTER**,
  cuenta **BBVA ••1234**, el **vie 11 de dic** — N facturas». Botones «Confirmar pago» y «Volver».
- El `solicitud` (UUID) se genera una vez al entrar al paso 1 y se conserva en el formulario, no en cada render.

## C. Candados en la base de datos (migración nueva)

1. `razones_sociales` gana `cuenta_banco text` y `cuenta_terminacion text check (~ '^[0-9]{4}$')`. Se edita en
   Compras → Razones sociales (solo admin) y se registra en `razones_sociales_historial`. La migración los deja vacíos; Sebastián
   los captura en Compras → Razones sociales después de correrla (no van datos bancarios en el repositorio).
2. `pagos` gana `rfc_pagador text references razones_sociales(rfc)`.
3. `registrar_pago_simple` (envoltura nueva, mismas firmas):
   - Todas las facturas aplicadas deben tener el mismo `rfc_receptor`; si no: «Un pago solo puede llevar facturas
     de una misma razón social.»
   - Guarda `rfc_pagador` = ese RFC.
   - Transferencia/tarjeta: `cuenta_origen` se arma en el servidor con la cuenta de esa razón social (se ignora la
     que mande el navegador). Si la razón social no tiene cuenta: error «Configura la cuenta de … en Compras → Razones sociales».
   - Transferencia/tarjeta: comprobante y referencia obligatorios; se rechaza una referencia ya usada por un pago
     activo del mismo proveedor («Esa referencia ya está en el pago del …»).
   - Doble registro: se rechaza un pago activo del mismo proveedor, misma fecha, mismo monto y mismas facturas
     creado en los últimos 10 minutos («Ya registraste este pago hace N min»), aunque tenga otro `solicitud`.
4. Pagos existentes: `rfc_pagador` se llena con el `rfc_receptor` de sus facturas cuando todas coinciden; los
   mezclados se dejan en null y se listan en la prueba para revisión.
5. Pruebas en `supabase/pruebas/` (terminan en «PRUEBAS OK») y en PGlite (`tests/*.test.mjs`).

## D. Arreglos menores

- Montos: aceptan `1,000.50`, `$1,000.50` y `1000.5`; un formato ambiguo (`1.000,50`) muestra error en lugar de NaN.
- `/programar`: ninguna factura viene marcada; botón «Marcar todas» explícito.
- `/reservas`: el select de sucursal empieza en «Elige sucursal…» y la lista de facturas se filtra por la sucursal;
  «Autorizar reserva» pide confirmación con monto y factura.
- Compromisos: el select de factura empieza en «Elige…»; «Quitar factura» es un botón aparte con confirmación; el
  estado del servicio no viene preseleccionado.
- Anular pago: el motivo pide al menos 10 caracteres y la confirmación repite monto y proveedor.

## Errores y casos límite

- Razón social sin cuenta: se puede pagar en efectivo/histórico; transferencia/tarjeta bloqueadas con mensaje.
- Proveedor con facturas en ambas razones sociales: dos tarjetas (una en cada razón social); nunca un pago mixto.
- Subida de comprobante y fallo del RPC: se borra el archivo subido si el pago no se guardó.
- Si reprogramar el resto falla, el pago queda guardado y el aviso dice qué factura quedó sin fecha (como hoy, pero
  con el folio).

## Pruebas

- Unitarias (`lib/compras/pagos.test.ts`): parser de montos, armado de aplicaciones sin campo «Monto», reparto por
  pestaña (cada factura en una sola).
- SQL/PGlite: pago mixto rechazado, cuenta tomada de la razón social, referencia repetida, doble registro en 10 min,
  relleno de `rfc_pagador`.
- `tests/pagosVista.cjs`: la vista principal ya no repite facturas ni botones.
- Verificación en producción tras la migración: no hay datos de prueba, así que se revisa la pantalla y se recorre
  el flujo hasta el paso 2 sin confirmar ningún pago.

## Entrega

1. Migración + prueba SQL → Sebastián la corre y pasa «PRUEBAS OK».
2. PR con pantalla principal, flujo de dos pasos y arreglos menores; se integra después del «PRUEBAS OK».
3. Tras el despliegue, Sebastián captura banco y terminación de cada razón social en Compras → Razones sociales; hasta entonces
   transferencia/tarjeta muestran el aviso de cuenta faltante.
