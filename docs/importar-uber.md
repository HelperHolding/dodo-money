# Ventas Uber Eats desde el portal

Desde el 17 dic 2026 Zapopan-1 La Calma vende por Uber Eats (tienda «Dodo Pizza (La Calma)», restaurantUUID
`ce69fca5-d59f-5b87-a1f1-6cede19be2e3`). Operación captura esos pedidos en Dodo IS como call center, pero la sincronización de
Dodo IS ignora el call center (`lib/dodois/ventas.ts`, `esCallCenter`). Por eso la venta de Uber Eats sale **del portal
Uber Eats Manager** y no se cuenta dos veces.

## Qué se guarda

Tablas `uber_tiendas`, `uber_ordenes`, `uber_lineas` y `uber_productos` (migración `20261218120000_uber_eats.sql`). Por pedido:

| Campo | Del portal (`checkoutInfo` del detalle) |
| --- | --- |
| `subtotal` | `Subtotal`: precio del menú de Uber con IVA. **Es la venta.** |
| `promo_restaurante` | `MerchantFundedFoodPromos`: promoción que paga el restaurante |
| `comision` | `MarketplaceFee`: comisión de Uber (15 %) |
| `cargo_oferta` | `OfferMarketingFee`: cargo por oferta |
| `ajuste_marketing` | `MarketingServiceFeeAdjustment`: bonificación (positiva) |
| `retencion_iva`, `retencion_isr` | `TaxWithheld`, `IncomeTaxWithheldForFoodSales` |
| `otros` | Conceptos nuevos o cargos con signo inesperado |
| `neto` | `netPayout`: lo que deposita Uber |

Se cumple `subtotal − promo − comisión − cargo + ajuste − retenciones + otros = neto` (la base lo exige). Ejemplo A61F4 del 17 dic:
149 − 20 − 24.19 − 9.99 + 10 − 8.42 − 3.05 = 93.35. Los conceptos originales quedan en `conceptos` (JSON).
No se guardan nombre, teléfono ni dirección del cliente ni datos del repartidor.

Solo suman los pedidos **Finalizado** con `sumar = true`. Si un pedido también se capturó en Dodo IS con otro tipo de venta
(no call center), el admin lo marca en Ventas → Uber Eats como «incluido en Dodo IS»; una reimportación conserva esa elección.

## Dónde aparece

- **Ventas → Uber Eats** (`/ventas/uber`): calendario, indicadores (venta, pedidos, ticket, neto), del subtotal al depósito,
  más vendidos y cada pedido con sus productos e importes.
- **Ventas**: el calendario, los totales del tablero y la tarjeta «Uber Eats» por canal (suma a «Delivery» con Rappi y Rappi Turbo).
- **P&L**: venta bruta y neta por canal «Uber Eats» (subtotal ÷ 1.16), regalías y Shared Services sobre esa venta; comisión
  neta (15 % + cargo por oferta − ajuste) en «Comisión de agregadores» y la promoción ÷ 1.16 en «Marketing de agregadores».
  Las retenciones de IVA e ISR son acreditables: no son gasto. Sin comisión dLocal/NetPay ni comisión Rappi.
- **Pendiente (2.º PR)**: costeo de sus productos (el alimento de Uber Eats queda en $0 con aviso en el P&L), regalías y cierre
  semanal, reportes PDF/Excel de Uber y el RPC `ventas_bi`.

## Importación automática

`POST /api/uber/importar` con `x-api-key: UBER_API_KEY` (Vercel, Sensitive). Cuerpo:
`{ tienda: {id, nombre}, ordenes: [...], productos: [...] }` (lo arma el extractor). `?revisar=1` valida sin guardar. La tienda
debe estar ligada a una sucursal en `uber_tiendas`: la migración liga la de La Calma a la sucursal de la tienda Rappi
MX1930486109 (misma cocina); una tienda nueva se liga mandando `sucursal` en su primer envío. La cuenta de automatización es
la de Rappi/reportes (`RAPPI_CUENTA_*` o `REPORTE_CUENTA_*`, rol admin). Reimportar actualiza sin duplicar.

## Extractor en el servidor de n8n

- `scripts/uber/servidor.mjs` + `scripts/uber/docker/`: servicio `uber-extractor` (Playwright/Chromium) en la red de n8n, sin
  puertos publicados. `POST /sincronizar {fecha?, revisar?, cache?, repasar?}` con `x-api-key: UBER_EXTRACTOR_KEY`.
  Abre `/manager/orders?restaurantUUID=…&dateRange=…` y lee lo que la página pide (`getHistoricOrders`); luego abre cada pedido
  (`/manager/orders/{workflowUuid}`) y lee su `OrderDetails`. No llama APIs por su cuenta.
- Rangos: hoy usa «Hoy»; días pasados, «Últimos 7 días», «Últimos 30 días» o «Últimas 12 semanas» (el que cubra), y filtra por fecha.
- Estados: `COMPLETED` → Finalizado; cancelado, no atendido, rechazado o fallido → Cancelado; el resto sigue en curso y no se importa.
- **Sesión**: Uber entra con un código por SMS/WhatsApp, así que no hay login automático. Se exporta desde una PC con
  `npm run uber:login -- --exportar uber-sesion.json` (Edge con perfil propio en `%LOCALAPPDATA%\dodo-uber-perfil`) y se copia
  al volumen como `sesion.json`. El servicio la reescribe tras cada corrida. Cuando vence responde `sesion_expirada` y n8n avisa
  por correo. El archivo equivale a una sesión iniciada: no se comparte.
- `scripts/n8n/flujo-uber.mjs` sube el flujo `Uber_Ventas_Diarias`: en vivo cada 15 min de 10:07 a 23:52 (`fecha: "hoy"`,
  `cache: true`; desfasado de los lectores de Rappi para no tener tres Chromium a la vez en el servidor de 2 GB) y cierre a las **6:45** (ayer sin caché + repaso de 7 días para cancelaciones tardías). Webhook `uber-ventas`
  para reponer un día: `{"fecha":"AAAA-MM-DD"}`. Avisos a cvalencia@ y scervera@ al primer error y cada 6 h si sigue.

### Instalar en el servidor (68.183.118.248, `/opt/n8n`)

1. Copiar `scripts/uber/api.mjs`, `scripts/uber/servidor.mjs` y `scripts/uber/docker/Dockerfile` a `/opt/n8n/uber-extractor/`
   (con `docker/Dockerfile` dentro), tomados de `origin/main` y verificados con `git hash-object`.
2. Agregar el servicio de `scripts/uber/docker/compose.uber.yml` al compose de n8n y `UBER_EXTRACTOR_KEY` al `.env`.
3. `docker compose up -d --build uber-extractor`.
4. Sesión: en la PC `npm run uber:login -- --exportar uber-sesion.json`; copiar y
   `docker compose cp uber-sesion.json uber-extractor:/datos/sesion.json` (y borrar la copia local).
5. Vercel: `UBER_API_KEY`. n8n: credenciales Header Auth `x-api-key` para el extractor y para la app.
6. `node --env-file=scripts/n8n/.env scripts/n8n/flujo-uber.mjs`, elegir credenciales, probar el webhook con `revisar: true`
   y activar.
