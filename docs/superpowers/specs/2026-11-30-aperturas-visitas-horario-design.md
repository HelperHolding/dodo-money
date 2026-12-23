# Aperturas: horario por registro, visitas recurrentes y enlace para Google Calendar (HD-20) — diseño

Fecha: 2026-11-30 · Ticket: HD-20 de Julio · Responsable: Sebastián

## Objetivo

Que el calendario de aperturas muestre cuándo trabaja de verdad cada responsable:

- un registro puede llevar hora de inicio y fin (12:30–14:00);
- un responsable puede tener visitas fijas a una obra («Diego Michel, López Mateos: lunes 12:30–14:00») donde aparecen sus pendientes, sin tocar la fecha límite real de cada uno;
- cada responsable puede ver sus visitas y registros con hora en su Google Calendar mediante un enlace de suscripción.

## Situación actual (30-nov)

- `apertura_items` tiene `inicio date` y `fin date`, sin hora. El calendario (`app/aperturas/Calendario.tsx`, vistas `VistaMes`, `VistaSemana`, `TarjetaDia`; lógica en `lib/aperturasCalendario.ts`) pinta cada registro todos los días de su rango, como evento de «todo el día».
- Diego Michel visita López Mateos los lunes de 12:30 a 14:00. Para simularlo se movieron sus 16 actividades y 103 partidas a un solo lunes (30-nov o 7-dic) y el horario quedó en las notas. **Decisión de Sebastián: esas fechas se quedan como están**; no hay script de restauración.
- Responsables: catálogo `apertura_responsables` (HD-27), `mi_responsable_id()`, `ve_proyecto_apertura()`, `ve_item_apertura()`. Las ediciones van por `actualizar_apertura_item(p_item,p_revision,p_datos)`, que a un responsable solo le deja enviar `estado, inicio, fin, notas, evidencia, recibido` y deja todo en `apertura_historial`.
- Ya existe un patrón de ruta pública con token y cliente de servicio: `app/api/correos/a/[token]/route.ts` con `crearClienteAdmin()` de `lib/supabase/admin.ts`.

## Decisiones (respuestas de Sebastián)

1. Visitas: **un bloque por visita** que, al abrirlo, lista los pendientes del responsable en esa obra.
2. Google Calendar: **enlace de suscripción .ics** (solo lectura). La sincronización con OAuth queda fuera.
3. Las fechas de los 119 registros de Diego Michel **no se restauran**.

## Diseño

### 1. Datos (migración `20261130120000_aperturas_visitas.sql`)

**Hora en el registro**

- `apertura_items.hora_inicio time null`, `apertura_items.hora_fin time null`.
- Check `apertura_items_horas`: las dos nulas o las dos con valor, `hora_fin > hora_inicio`, y si hay hora el registro debe tener al menos una fecha (`inicio` o `fin`).
- `actualizar_apertura_item` acepta las claves `hora_inicio` y `hora_fin` (cadena `HH:MM` o vacía = null), con la misma regla de «clave ausente conserva su valor». Se agregan a la lista de claves permitidas al responsable (igual que `inicio` y `fin`). El historial ya guarda la fila completa.
- `crear_apertura_item_completo` recibe `p_hora_inicio time default null, p_hora_fin time default null` (parámetros nuevos al final, con default, para no romper llamadas existentes; se hace `drop function` de la firma vieja y se crea la nueva).

**Visitas**

```
apertura_visitas(
 id uuid pk default gen_random_uuid(),
 proyecto_id uuid not null references apertura_proyectos on delete cascade,
 responsable_id uuid not null references apertura_responsables on delete cascade,
 dia_semana smallint not null check (dia_semana between 1 and 7),   -- ISO: 1 = lunes … 7 = domingo
 hora_inicio time not null, hora_fin time not null, check (hora_fin > hora_inicio),
 desde date null, hasta date null, check (hasta is null or desde is null or hasta >= desde),
 activo boolean not null default true,
 creado_en timestamptz not null default now(), creado_por uuid default auth.uid(),
 unique (proyecto_id, responsable_id, dia_semana, hora_inicio)
)
```

- RLS: lectura con `ve_compras() or responsable_id = mi_responsable_id()`. Sin insert/update/delete directo.
- RPC `guardar_visita_apertura(p_id uuid, p_proyecto uuid, p_responsable uuid, p_dia smallint, p_hora_inicio time, p_hora_fin time, p_desde date, p_hasta date, p_activo boolean) returns uuid`: solo `edita_compras()`; `p_id` null crea, con valor actualiza (`where id=p_id`). Valida que el responsable exista y esté activo. Mensajes: «Solo administración puede programar visitas.», «La hora de fin debe ser después de la de inicio.», «Ya existe una visita de esta persona ese día a esa hora.».
- RPC `borrar_visita_apertura(p_id uuid)`: solo `edita_compras()`, `delete ... where id=p_id`.

**Enlace de calendario**

- `apertura_responsables.token_calendario text null unique`, check `token_calendario ~ '^[0-9a-f]{64}$'`. Se genera como en los correos de marketing (`20261109120000_correos_marketing.sql`): `replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','')`, sin depender de pgcrypto.
- RPC `mi_enlace_calendario() returns text`: para el responsable de `mi_responsable_id()`; si no tiene token lo crea; devuelve el token. Null si el usuario no está en el catálogo.
- RPC `enlace_calendario_responsable(p_responsable uuid, p_regenerar boolean default false) returns text`: solo `edita_compras()`. Crea el token si falta o lo reemplaza si `p_regenerar`. Sirve también para externos sin usuario (César, Equipo marketing).
- RPC `calendario_ics_datos(p_token text) returns jsonb`, `security definer`, **solo `grant execute ... to service_role`** (ni `authenticated` ni `anon`). Si el token no existe o el responsable está inactivo devuelve null. Si existe devuelve:
  - `responsable`: nombre;
  - `visitas`: las activas del responsable, con nombre de la sucursal del proyecto;
  - `items`: registros del responsable con `estado not in ('completado','verificado','no_aplica')` y al menos una fecha, con `id, proyecto_id, clave, nombre, inicio, fin, hora_inicio, hora_fin, estado` y nombre de sucursal. Sin precio, cantidad, orden ni factura.
- Todos los update y delete llevan where (safeupdate).

### 2. Regla de visitas (`lib/aperturasVisitas.ts`, funciones puras)

- `fechasVisita(visita, desde, hasta): string[]`: fechas `YYYY-MM-DD` dentro del periodo que caen en `dia_semana` y dentro de la vigencia (`desde`/`hasta` de la visita).
- **Pendiente** = estado distinto de `completado`, `verificado` y `no_aplica`.
- `pendientesDeVisita(visita, fecha, items)`: registros del mismo proyecto y responsable, pendientes, cuyo comienzo (`inicio ?? fin`) es menor o igual a la fecha, más los pendientes sin ninguna fecha. Orden: vencidos primero (`fin < fecha`, se marcan con «!»), luego por `fin` y por nombre. Cada uno muestra su fecha límite real.
- Las visitas pasadas usan el estado actual (no hay foto del estado de ese día); la ventana lo indica con «Estado de hoy».
- **Ocultar del día a día**: si un responsable tiene al menos una visita activa en el proyecto, sus registros **sin hora** no se pintan en los días de su rango; aparecen solo dentro de las visitas. En el panel, la casilla «Ver también por fechas» (guardada en localStorage como los otros ajustes del panel) los vuelve a mostrar. Los registros con hora siempre se pintan en su día y hora.

### 3. Calendario

- **Semana** (`VistaSemana`): arriba se mantiene la franja de «todo el día» con los registros sin hora. Debajo, una cuadrícula de 7:00 a 21:00 (filas de 30 min). En ella van las visitas («Visita · Diego Michel · 12:30–14:00 (8)», color del responsable) y los registros con hora, en cada día de su rango. Si se enciman, se ponen lado a lado. Un evento fuera de 7–21 se recorta al borde y su texto muestra la hora real. En pantalla de teléfono la cuadrícula se desplaza en horizontal dentro de su contenedor, sin scroll horizontal de la página.
- **Mes** (`VistaMes`): en cada día con visitas, una línea por visita («12:30 Visita Diego Michel (8)») antes de los registros; los registros con hora muestran la hora al inicio.
- **Ventana de visita**: al abrir una visita se ve responsable, obra, horario y la lista de pendientes (nombre, estado, fecha límite, «!» si vencido); cada registro abre su ficha.
- **Día** (`TarjetaDia`): las visitas del día van primero.
- **Panel**: sección «Visitas» con las visitas del proyecto (responsable, día, horario, vigencia). Admin puede agregar, editar, desactivar y borrar. Un responsable ve solo las suyas, sin botones.
- **Ficha del registro y alta en un paso**: dos campos `type="time"` opcionales, «Hora de inicio» y «Hora de fin», con la regla de las dos o ninguna. El responsable también puede editarlas en sus registros.

### 4. Enlace para Google Calendar

- Ruta `app/api/aperturas/calendario/[token]/route.ts` (GET; el segmento acepta `<token>` o `<token>.ics`). Token inválido o desconocido: 404 sin detalles. Usa `crearClienteAdmin().rpc('calendario_ics_datos', …)`. Responde `text/calendar; charset=utf-8`, `cache-control: private, max-age=900`.
- Generador puro `lib/aperturasIcs.ts`:
  - `VCALENDAR` con `PRODID:-//Dodo MX//Aperturas//ES`, `X-WR-CALNAME:Aperturas · <nombre>`, `X-WR-TIMEZONE:America/Mexico_City` y `VTIMEZONE` de America/Mexico_City (UTC-6 fijo, sin horario de verano desde 2022).
  - **Visita**: un `VEVENT` con `DTSTART;TZID=America/Mexico_City` en la primera fecha válida, `RRULE:FREQ=WEEKLY;BYDAY=<MO..SU>` y `UNTIL` si hay `hasta`. Resumen «Visita <sucursal>». Descripción con los pendientes de esa obra al momento de generar (máximo 50, con fecha límite).
  - **Registro con hora**: evento con su hora; si el rango dura varios días, `RRULE:FREQ=DAILY;UNTIL=<fin>`.
  - **Registro sin hora**: evento de todo el día en su `fin` (o `inicio` si no hay fin): «Fecha límite: <nombre>».
  - `UID` estable `<id>@dodo-money` (visitas `visita-<id>`), `DTSTAMP` en UTC, escapes de `\ ; ,` y saltos de línea, líneas plegadas a 75 octetos y fin de línea CRLF.
- Dónde se copia:
  - en `/aperturas`, botón «Agregar a Google Calendar» para quien esté en el catálogo (`mi_enlace_calendario()`), con instrucciones cortas (Google Calendar → Otros calendarios → + → Desde URL);
  - en `/aperturas/responsables` (admin), por responsable: «Copiar enlace de calendario» y «Regenerar enlace» (con confirmación: el enlace viejo deja de funcionar).
- El enlace es secreto: quien lo tenga ve los nombres y fechas de los registros de esa persona. No expone dinero.

### 5. Errores y casos límite

- Hora sin fecha, solo una hora o fin ≤ inicio: lo rechazan la base y el formulario, con el mismo mensaje.
- Visita con responsable inactivo: no se puede guardar. Si el responsable se desactiva después, sus visitas dejan de pintarse y el .ics responde 404.
- Proyecto sin visitas: el calendario se ve igual que hoy.
- Visita con `hasta` en el pasado: no genera fechas futuras; queda en el panel como «Terminó».
- Fallo al leer visitas: el calendario se pinta sin visitas, con un aviso «No se pudieron consultar las visitas», y no oculta registros.

### 6. Pruebas

- **SQL (PGlite + `supabase/pruebas/20261130120000_aperturas_visitas.sql`, termina en «PRUEBAS OK»):**
  - checks de horas;
  - `actualizar_apertura_item` con horas, para admin y para responsable;
  - permisos de las RPC de visitas (admin sí; corporativo, operación y responsable no);
  - lectura de visitas por RLS (el responsable solo ve las suyas);
  - tokens: formato, regenerar y null para quien no está en el catálogo;
  - `calendario_ics_datos` sin grant a `authenticated` ni `anon`, que no devuelva precio y que excluya cerrados;
  - ningún update o delete sin where.
- **Unitarias:**
  - `fechasVisita` (vigencia, día ISO, domingos);
  - `pendientesDeVisita` (vencidos primero, sin fecha, cerrados fuera);
  - ocultar del día a día y casilla «Ver también por fechas»;
  - acomodo lado a lado en la cuadrícula;
  - `aperturasIcs` (escapes, plegado, CRLF, RRULE semanal y diaria, UNTIL, VTIMEZONE, todo el día).
- **Vista (pruebas de texto como las existentes):** cuadrícula de horas en `VistaSemana`, línea de visita en `VistaMes`, campos de hora en ficha y alta, botón de Google en `/aperturas`, acciones de enlace en el catálogo.
- `npm test`, `npm run typecheck` y `npm run build` en verde.

## Fuera de alcance

- Escribir en el Google Calendar de cada persona (OAuth).
- Vista de día.
- Restaurar las fechas de los registros de Diego Michel.
- Arrastrar eventos con hora en la cuadrícula; las horas se cambian en la ficha.

## Puesta en marcha

1. Sebastián corre `20261130120000_aperturas_visitas.sql` y luego la prueba SQL («PRUEBAS OK») en producción, antes de fusionar.
2. Después de desplegar, en el calendario de López Mateos: Visitas → agregar «Diego Michel · lunes · 12:30–14:00».
3. Diego Michel entra a Aperturas → «Agregar a Google Calendar» y pega el enlace en su Google Calendar.
