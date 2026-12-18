# Traspaso: Ventra Conecta

Prompt: [prompt-ventra-conecta.md](prompt-ventra-conecta.md). Plan: [plan-crm-omnicanal.md](plan-crm-omnicanal.md).

## 18/12/2026 — Paso 1 del prompt: verificación antes de la etapa 0 (sin código nuevo)

### (a) Lo que no coincide con el prompt

1. **Los comercios se identifican por `storeId`, no por el uid.** `ventra_stores/{storeId}` (id `store_<uuid>`) tiene `ownerUid`;
   la agenda, los pedidos de la tienda (`ventra_stores/{storeId}/orders`), Kapso (`external_customer_id = storeId`) y las reglas de
   Firestore (`storeOwner()`) usan `storeId`. El uid se usa para Neon (`tenant_id`), Mercado Pago (`ventra_mp_accounts/{uid}`) y los
   extras (`ventra_accounts/{uid}`). `ig-store.js` (hecho hoy) guarda por uid → **en la etapa 0 Conecta se guarda por `storeId`**
   y lleva `ownerUid` para llegar a Neon, Mercado Pago y el cobro.
2. **Todos los equipos del comercio entran a Firebase con el uid del dueño** (`createCustomToken(uid, { ventraStore: true })` en
   `index.js`). Quién es el empleado lo sabe la caja (su usuario y rol), no Firebase. Para "ver solo lo mío" y para el registro de
   actividad hace falta una **sesión de Conecta por empleado** con `vStore` + `vUser` + `vRole` en el token, como ya se hace con los
   profesionales de la agenda (`agendaProSession`, `vStore`/`vStaff`). Sin eso, los permisos por empleado serían solo de pantalla.
3. **`firebase/web/bandeja.html` no está en esta rama** (`rediseno-ui`): vive en `claude/demo-navegador-d2c107` (publicada el 12/12).
   No afecta a Conecta: es la bandeja del equipo de Ventra.
4. El resto coincide: `planStore.ts` (áreas y molde "solo Agenda"), `subscription-plans.js`, `extras.js`, `managerAccess.ts`,
   `kapso.js` / `agenda-bot.js` / `bot-billing.js`, `whatsapp.js` / `reminder-quota.js`, `social.js` (`publishFacebook`,
   `ventra_private/facebook`), `mercadopago.js` + links de pago de la agenda (`checkout/preferences` en `agenda.js`, reusable),
   `onlineStoreOrders.ts`, `notify.js`, `ai-agent.js` (herramientas `producto`, `cliente`, `deudores`, `mejores_clientes`…),
   `scripts/ig-examen.js`, `utils/report.ts` + `ExportButtons.tsx`, `novedades.ts`, `test/rules.test.mjs`.

### (b) Modelo de datos final (cambios sobre el prompt)

- Raíz **`ventra_conecta/{storeId}`** (no uid), con `ownerUid`. Subcolecciones como en el prompt 4.1. Privado:
  `ventra_conecta_private/{storeId}`. Cuentas: `ventra_conecta_accounts/{canal}_{idExterno}` → `storeId`.
- Reglas: lee el dueño (`ventra_stores/{storeId}.ownerUid == auth.uid`, que hoy son todos los equipos del comercio) y, desde la
  etapa 1, la sesión de empleado (`vStore == storeId`) con su permiso; **escrituras solo por funciones**.
- Migración: `ventra_ig_stores/{uid}` → el `storeId` del dueño (si tiene varios, el configurado), idempotente.

### (c) Riesgos

1. **Plata: WhatsApp por Kapso no entra en $24.900** (ver d). Es la decisión que falta.
2. **Meta**: sin la revisión de la app y la verificación del negocio, solo funciona con cuentas tester (pilotos). Es lo que más
   puede demorar el lanzamiento: empezar los trámites ya.
3. **Permisos por empleado** (a.2): hay que sumar la sesión de Conecta por empleado; si no, un empleado con la app podría leer todo.
4. **Rendimiento**: escuchar en vivo miles de charlas es caro en lecturas → de a 30 charlas, índices por estado, sin leer todo.
5. **Privacidad**: fiado y compras solo al mismo contacto y solo si el comercio lo prende; tokens nunca en la app.
6. **Dos bots en el mismo número**: el bot de turnos (`agenda-bot.js`) y Conecta no pueden contestar los dos → en la etapa 2 el de
   turnos pasa a ser una herramienta de Conecta, con una sola puerta de entrada.

### (d) Costo de un comercio típico por mes (dólar tarjeta $2.150)

Supuesto: ~1.500 mensajes contestados por la IA por mes entre los 3 canales; la IA de Conecta usa herramientas (2-3 llamadas por
respuesta), ~US$ 0,002 por mensaje.

| Costo | Con WhatsApp por Kapso | Solo Instagram + Facebook |
|---|---|---|
| IA (Haiku, con herramientas) | ~$6.500 | ~$4.500 |
| Número de WhatsApp en Kapso | $21.500 (plan Pro, del 4.º número) · $12.900 (Platform, desde ~30 comercios) | — |
| Firestore + funciones | ~$1.500 | ~$1.000 |
| Mercado Pago (~8 %) | ~$2.000 | ~$2.000 |
| Mensajes de Meta (masivos y fuera de las 24 h) | los paga el comercio a Meta con su tarjeta | — |
| **Total** | **~$31.500** (Pro) · **~$22.900** (Platform) | **~$7.500** |
| **Ganancia a $24.900** | **−$6.600** (Pro) · **+$2.000** (Platform) | **+$17.400** |

Además Kapso Pro tiene un fijo de US$ 25 (incluye 3 números). Conclusión: **a $24.900, Instagram + Facebook deja buena ganancia,
pero cada comercio con WhatsApp por Kapso hace perder plata hasta tener ~30**. Opciones (a decidir por el dueño):
- **A. $39.900 con todo** (el mismo precio que ya tenía el bot de turnos por WhatsApp): gana ~$8.400 por comercio desde el 4.º.
- **B. $24.900 y WhatsApp a $15.000 más** (sigue siendo "un extra", con un agregado opcional).
- **C. $24.900 con todo, y Ventra se hace proveedor de Meta** (Tech Provider): el número sale casi gratis, pero necesita la
  verificación del negocio (monotributo) y la revisión de Meta; hasta entonces, WhatsApp solo para pilotos.

## Decisión de precio (18/12)

**B**: Conecta $24.900 (Instagram, Facebook, chat web, Telegram) + **WhatsApp $15.000 más** (extra `conectaWhatsapp`).

## Estado

### Etapa 0 — Base: HECHA el 18/12 (commit en rediseno-ui, sin publicar)

Qué quedó (todo en `firebase/functions/conecta/`):
- `db.js`: dónde se guarda todo (`ventra_conecta/{storeId}` + conversations/messages, contacts, activity, usage, botsent;
  `ventra_conecta_private` con los tokens; `ventra_conecta_accounts`; `ventra_conecta_inbox`). `storeIdForUid` elige la tienda
  con el mismo criterio que la sesión de la tienda en `index.js`.
- `channels/instagram.js`: el canal Instagram con la forma común de todos los canales (`parseEntry`, `send`, `privateReply`,
  `replyComment`, `identify`, `refuse`, `subscribe`, `refresh`, `newComments`, `connectLink`, `exchangeCode`). `channels/index.js`
  es el registro (después: fb, wa, web, tg).
- `engine.js`: el motor (ráfagas, eco del bot vs respuesta desde el celular, respuestas automáticas, pasar a una persona con aviso,
  menciones, adjuntos, comentarios con respuesta pública y privada, tope de gasto, tokens, vuelta cada 5 min). No sabe de canales.
- `ai.js`: instrucciones de la IA por canal (con nombre de asistente opcional e idioma del cliente).
- `actions.js`: conectar cuentas y acciones del panel (las mismas `store*` que usa la pestaña CRM del admin, que sigue andando sin
  cambios) + `storeActivity` (registro de actividad). Todo lo que hace una persona, la IA o el celular queda registrado.
- `instagram.js` (webhook) reparte a Conecta las cuentas conectadas; `index.js`: `ventraConectaInbox` (reemplaza a
  `ventraIgStoreInbox`, que nunca se publicó), la vuelta en `ventraIgTick` y las acciones `store*` en `ventraInstagram`.
- Aviso al celular: tipo `conecta` en `notify.js`.
- Cobro: extras `conecta` ($24.900, prueba de 7 días desde que el dueño la activa: `startTrial`) y `conectaWhatsapp` ($15.000, sin
  prueba, solo con Conecta), **ocultos** (`hidden`) hasta el lanzamiento: no salen en Mi cuenta ni se pueden contratar.
- Reglas: `ventra_conecta/{storeId}/**` lo lee el comercio (cuenta del dueño), nadie escribe desde la app; private, accounts e inbox
  no se leen.
- **Migración: no hace falta.** El bot por comercio (`ig-store.js`) nunca se publicó, así que no hay datos viejos: se borró.

Pruebas (desde `firebase/`, con el emulador en 8095 y projectId propio):
- `node test/conecta.test.cjs` → 58 bien (con `FIRESTORE_EMULATOR_HOST=localhost:8095`).
- `node test/extras.test.cjs` → 15 bien.
- `cd test && node --test rules.test.mjs` → 42 bien (con el emulador).
- Bot de Ventra (`test/instagram.test.cjs`, copiado con projectId `demo-igreg`) → 248 bien.

Para publicar (cuando el dueño lo pida, desde un worktree limpio): reglas de Firestore + funciones `ventraConectaInbox`,
`ventraIgHook`, `ventraIgTick`, `ventraInstagram`, `ventraExtras`. No cambia nada para los clientes hasta que Ventra habilite un comercio.

### Etapa 1 — próxima (espera OK)

Pantallas Mensajes y Contactos en la app (PC y celular), conectar Instagram con un toque (falta la función `ventraIgConnect` y cargar
la dirección de vuelta en Meta), Facebook, respuestas rápidas, notas internas, asignar, cerrar, chat de ensayo, sugerir respuesta,
comentario → privado por palabra clave, **sesión por empleado** (`vStore` + usuario en el token) para "ver solo lo mío".

## Tabla 1.5 (Kommo vs Conecta)

- Registro de actividad (base): hecho en la etapa 0 (falta la pantalla).
- Lo demás: desde la etapa 1.

## Ideas para después

- TikTok y mail como canales.
- Que Ventra use Conecta para su propio Instagram y WhatsApp (hoy: `instagram.js` + `bandeja.html`).
