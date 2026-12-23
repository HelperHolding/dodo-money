# Datos y permisos

`lib/contexto.ts` valida sesión, perfil activo y cambio pendiente de contraseña. `lib/roles.ts` organiza el menú; ocultar un enlace no sustituye la validación del servidor ni RLS.

| Puesto | Conocimiento | Asistente | Operación / oficina |
|---|---|---|---|
| Operación | Manuales autorizados, leer Q&A y preguntar | Sin acceso | Checklists según función |
| Encargado | Manuales autorizados, leer Q&A y preguntar | Sin acceso | Turnos y operación según permisos actuales |
| Gerente | Manuales autorizados, leer Q&A y preguntar | Ventas, costos y cortes de su sucursal | Gestión de su sucursal; sin P&L central |
| Administración | Publicar manuales y respuestas oficiales | Todas las sucursales y P&L | Administra oficina |
| Corporativo | Manuales autorizados, leer Q&A y preguntar | Todas las sucursales y P&L | Consulta; conserva las excepciones existentes de recepción de efectivo |

Preguntar en Q&A es una autorización específica para todos los usuarios activos, incluyendo corporativo; no amplía sus permisos de escritura en Finanzas, Compras o Activos. El foro es visible para todos los usuarios activos: no usarlo para cifras privadas de una sucursal o credenciales.

## Conocimiento

`kb_articulos` conserva audiencia (`roles`), borrador/publicación y revisión. Solo administración modifica; la audiencia se valida en RLS. `kb_preguntas` permite publicación por usuarios activos y respuesta oficial por administración. `kb_historial` conserva versiones previas; solo administración lo consulta.

Funciones de escritura con `SECURITY DEFINER`, `search_path=''`, permisos de ejecución limitados y comprobación explícita del perfil. Las tablas no permiten escritura directa de `authenticated` ni `anon`.

## Asistente

La ruta autentica de nuevo, valida el origen y verifica el perfil antes de consultar. El gerente queda fijado a su sucursal y no puede pedir otra modificando el cuerpo HTTP. Las herramientas reciben ese alcance desde el servidor, no desde el modelo. Costos para gerentes: solo productos que aparecen en ventas de su sucursal. P&L no se ofrece al gerente.

Las herramientas usan el mismo cliente Supabase autenticado, por lo que RLS se conserva. No hay herramienta de SQL libre, claves de portales, escritura, pagos, navegación externa ni ejecución de comandos.

`ia_consultas` conserva usuario, sucursal del gerente, fechas, estado, modelo, consumo y enlaces consultados. No guarda preguntas ni respuestas. El usuario ve sus registros y administración puede consultarlos para revisión de uso. Las funciones de reserva/fin impiden cerrar consultas ajenas o cerrarlas dos veces.

## Secretos

La clave Anthropic vive en `ANTHROPIC_API_KEY`, solo servidor. Nunca publicarla en variables `NEXT_PUBLIC_*`, manuales, foro, Git, logs o mensajes de error. Los portales de proveedores mantienen su mecanismo separado con Vault y revelado auditado; no se conectan al chat.

## Facturar orden

facturar_orden(uuid) valida administración mediante exigir_admin_compras y bloquea la orden al crear. No recibe montos ni proveedor del cliente: copia la orden confirmada en el servidor. Creación de factura y vínculo son atómicos. No registra pagos automáticamente. El pago mantiene las validaciones y permisos existentes de Compras.

Sin recepción suficiente, el cotejo bloquea el pago hasta que administración marque la factura como revisada con un motivo. Esto permite autorizar un anticipo; no registra recepción ni cierra la orden. La prueba 0041 verifica el bloqueo, la ausencia de pagos tras el rechazo y el pago parcial después de una revisión explícita.

## Saldo a favor con proveedores

Migración `20261223120000_pagos_saldo_favor.sql`. Guía de uso en `docs/pagos-saldo-favor.md`.

Consultan administración y corporativo (`ve_compras`); solo administración escribe, y solo por las funciones. Sobre las dos tablas y la vista nuevas, `authenticated` solo tiene `select` y `anon` no tiene nada.

| Objeto | Qué guarda o hace | Lee | Escribe |
|---|---|---|---|
| `pagos.a_favor`, `orden_id`, `motivo_anticipo` | Lo que quedó sin aplicar al registrar, y la orden y el motivo de un anticipo | Quien consulta Compras | Las funciones de registro |
| Tabla `proveedor_saldos` | Saldos que reconoce el proveedor, con documento. No se borran; se anulan con motivo | Administración y corporativo (RLS) | `registrar_saldo_reconocido`, `anular_saldo_reconocido` |
| Tabla `saldo_aplicaciones` | Cada aplicación a una factura, con un solo origen (pago o saldo reconocido). Quitar la marca, no la borra | Administración y corporativo (RLS) | `aplicar_saldo`, `quitar_saldo_aplicado`, `anular_pago`; `sustituir_factura_manual` la pasa al CFDI |
| Vista `saldos_favor` | Une los dos orígenes: original, aplicado y disponible. `security_invoker` | Administración y corporativo | Nadie |

| Función | Quién la ejecuta |
|---|---|
| `registrar_pago_con_saldo(jsonb)` | Administración. Anticipo o pago de más, por transferencia o tarjeta |
| `registrar_saldo_reconocido(jsonb)`, `anular_saldo_reconocido(uuid,text)` | Administración. No se anula un saldo con aplicaciones vigentes |
| `aplicar_saldo(uuid,text,uuid,uuid,numeric,date)`, `quitar_saldo_aplicado(uuid,text)` | Administración. Bloquean origen y factura |
| `categorizar_banca(uuid,uuid[],jsonb)`, `anular_pago(uuid,text)` | Administración, como antes. Ahora crean anticipos y quitan las aplicaciones al anular |
| `buscar_pagos(jsonb,integer)` | Administración y corporativo. `security invoker` |
| `registrar_pago_favor(...)`, `registrar_pago(...)`, `validar_orden_anticipo(...)` | Solo otras funciones; la app no puede llamarlas |

Las funciones nuevas que escriben son `SECURITY DEFINER` y revisan el perfil dentro. Cada registro y cada aplicación lleva una solicitud única: repetir el envío no duplica.

Los comprobantes (`pagos/`) y los documentos de saldo (`saldos/`) van al bucket privado `facturas`. Ahí nada se borra: si la base rechaza el registro, el archivo ya subido se queda sin ligar a nada.
