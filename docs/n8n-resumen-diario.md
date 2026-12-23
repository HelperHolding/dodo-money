# Resumen diario por correo (HD-26)

A las 7:30 (hora de México) n8n pide a la app los resúmenes del día, los manda desde hola@dodopizza.mx y reporta cómo le fue a cada uno.
Repite a las 7:40 y 7:50 solo para lo que el servidor de correo rechazó (hasta 3 intentos).

## Configuración (una vez)
1. Correr la migración `20261223180000_resumen_diario.sql` y publicar la app. No hay variables nuevas: usa `SOPORTE_API_KEY` y `APP_URL`.
2. n8n → importar `docs/n8n/resumen-diario-dodo-money.json`.
3. En «Pedir resúmenes» y «Reportar», elegir la credencial *Header Auth* que ya usa el flujo «Help Desk dodo-money». En «Enviar correo», `SMTP account`.
4. En la app, Tareas → Tablero → «Resumen por correo»: prender solo a una persona y ver su correo de hoy.
5. En n8n, *Execute workflow* para probar y luego activarlo.

## Cómo se comporta
- Quien no tiene pendientes no recibe correo ese día.
- Un correo «Enviado» o «Sin confirmar» no se repite el mismo día. «Sin confirmar» = n8n lo tomó y no reportó; puede haber salido.
- Cada persona lo apaga en Mi cuenta; un admin no lo puede prender por ella.

## Si algo falla
`401` = la credencial no coincide con `SOPORTE_API_KEY`; `500` = falta la migración o `SUPABASE_SERVICE_ROLE_KEY`.
