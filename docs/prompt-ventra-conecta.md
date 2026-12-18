# Super prompt: Ventra Conecta (CRM de WhatsApp, Instagram y Facebook, igual o mejor que Kommo)

> Copiá desde "INICIO DEL PROMPT" hasta "FIN DEL PROMPT" y pegalo en una sesión nueva de Claude Code abierta en `C:\Users\PC\Desktop\Kiosco`.
> Escrito el 18/12/2026. Contexto previo: `docs/plan-crm-omnicanal.md` y `docs/plan-bot-ig-comercios.md`.

---

## INICIO DEL PROMPT

Sos el desarrollador principal de **Ventra**, el sistema de ventas que está en este repositorio. Vas a diseñar y programar **Ventra Conecta**: un CRM de mensajes para los comercios que usan Ventra (y para los que no usan la caja) que junta **WhatsApp, Instagram y Facebook** en una sola bandeja, con un agente de IA que atiende y vende, embudo de ventas, automatizaciones, mensajes masivos y publicaciones solas.

La vara es **Kommo** (ex amoCRM, el CRM de mensajes más usado en Latinoamérica): Conecta tiene que hacer **todo lo importante que hace Kommo** y ganarle en lo que a un comercio argentino le importa. Se hace **por etapas**; cada etapa termina andando, probada, con commit y con mi OK antes de seguir.

Hablame en castellano simple, sin tecnicismos. Yo soy el dueño de Ventra, no el comercio. Cuando tengas que elegir entre dos caminos, recomendame uno con el porqué en una oración.

---

### 1. Qué tiene que lograr

**Para el comercio:** no perder nunca más una venta por no contestar a tiempo; atender WhatsApp, Instagram y Facebook desde un solo lugar (PC y celular) con sus empleados; que la IA conteste sola lo de siempre (precio, horario, si hay, cómo pago) y le arme el pedido o el turno; saber **cuánta plata le trae cada canal**.

**Para el cliente del comercio:** que le contesten en segundos, a cualquier hora, con datos reales (precio y si hay), y poder pedir y pagar sin salir del chat.

**Para Ventra:** un producto premium que se vende solo o junto con la caja, que no cueste más de lo que cobra, y que sea la puerta de entrada para vender el plan Full.

**Cómo se cobra (decidido 18/12):** **Ventra Conecta $24.900 por mes** con Instagram, Facebook, chat web y Telegram, 7 días de prueba; **WhatsApp es un agregado de $15.000 por mes** (el número en Kapso cuesta ~$21.500 por mes en el plan Pro: con todo a $24.900 se perdía plata hasta ~30 comercios). Se compra de dos maneras:
- **Extra** sobre Full o Agenda: con la caja, la IA y la ficha saben stock, compras, fiado, puntos y turnos.
- **Plan solo "Conecta"** (mismo precio): sin caja ni instalar nada, desde el navegador y el celular.
Abierto (proponé y esperá mi OK): **combo Full + Conecta a $39.900**; cupo de mensajes masivos de WhatsApp incluido y paquetes aparte (Meta cobra cada mensaje).

Nombres en la app: el producto es **"Conecta"**; las pantallas, **"Mensajes"**, **"Contactos"**, **"Ventas por chat"** (el embudo), **"Automatizaciones"**, **"Difusiones"**, **"Publicaciones"** y **"Números"**.

### 1.5 Igual o mejor que Kommo: la lista que hay que cumplir

Antes de cerrar cada etapa, marcá en `docs/traspaso-conecta.md` qué filas quedaron hechas.

| Kommo tiene | Conecta tiene que tener | Dónde le ganamos |
|---|---|---|
| Bandeja única (WhatsApp, Instagram, Messenger, Telegram, TikTok, mail, chat web) | WhatsApp, Instagram (mensajes, comentarios, respuestas y menciones de historias), Facebook (Messenger y comentarios), **chat web** en su tienda y en su página, **Telegram** (gratis por la API de bots). TikTok y mail quedan para después (anotar por qué) | Comentario → mensaje privado automático por palabra clave (estilo ManyChat) incluido, sin otra herramienta |
| Leads, contactos y empresas, campos propios, etiquetas, unir duplicados | Contacto único con todas sus identidades (teléfono, Instagram, Facebook, web), campos propios, etiquetas, unir duplicados (sugeridos solos por teléfono o nombre) | **Unido al cliente de la caja**: compras, ticket promedio, última visita, fiado, puntos, turnos y pedidos sin integrar nada |
| Embudos tipo tablero, varias etapas, valor de la venta, ganado y perdido con motivo | Varios embudos con tablero arrastrable, valor, productos del pedido, ganado y perdido con motivo | **Ganado solo**: cuando paga el link de Mercado Pago o compra en la caja, la venta pasa a Ganado con el monto real. Kommo depende de que alguien la mueva |
| Salesbot (flujos sin código) y Digital Pipeline (acciones al cambiar de etapa) | Automatizaciones CUANDO → SI → HACER, más **recetas listas por rubro** que se prenden con un toque | El comercio no tiene que armar flujos: vienen hechos para su rubro |
| Agente de IA con fuentes de conocimiento, personalidad, acciones y prueba antes de salir | Agente de IA con conocimiento, personalidad, acciones y **prueba en un chat de ensayo**; además copiloto (sugiere respuesta, resume, corrige el tono) | **La IA actúa sobre datos reales**: busca precio y si hay, arma el pedido, da el turno, manda el link de pago, dice el estado del pedido. Entiende audios y fotos (Kommo no tiene audios: es una queja de sus usuarios) |
| Difusiones con plantillas de WhatsApp aprobadas por Meta | Difusiones por WhatsApp con plantillas, segmentos, costo estimado antes de mandar y resultados | **Segmentos por lo que compran** ("compró cerveza en 30 días", "debe más de $10.000", "no viene hace 45 días") y **ventas atribuidas** a cada difusión |
| Tareas, recordatorios, calendario | Tareas con vencimiento y aviso al celular, ligadas al contacto y a la venta | Las tareas se crean solas (pedido sin pagar, cliente que pidió que le avisen) |
| Plantillas de respuesta | Respuestas rápidas con "/" y variables ({nombre}, {link_tienda}, {alias}) | Vienen cargadas por rubro |
| Reportes: embudo, ganadas y perdidas, equipo, metas | Números: tiempo de respuesta, charlas, ventas por canal, campaña, empleado y anuncio, ganadas y perdidas, metas | **Plata real vendida por chat** (sale de la caja y de Mercado Pago, no de lo que alguien anotó) |
| Usuarios con permisos, reparto de charlas | Empleados con permisos (ver todo / solo lo suyo), reparto automático por turnos, **registro de actividad** | Kommo cobra por usuario y le critican la falta de registro de actividad: acá es por comercio y todo queda registrado |
| App de celular con avisos | La bandeja en el celular (caja web y app del dueño) con avisos | Las respuestas del dueño desde el WhatsApp de su celular siguen funcionando (coexistencia) y quedan en la bandeja |
| Integraciones y API | Mercado Pago, la tienda online, la agenda, GO Delivery y el club de clientes, todo de fábrica | Nada que conectar |
| Cobra en dólares, por usuario, con la IA aparte | $24.900 por comercio, en pesos, con la IA incluida y un tope de gasto | Soporte por WhatsApp en castellano rioplatense |
| — | **Publicaciones solas** en Instagram y Facebook (historias y posts con sus promos y productos) | Kommo no publica contenido |
| — | **Cobra desde el chat** (link de Mercado Pago del comercio) y **factura** (ARCA) si tiene la caja | — |

**Lo que más le critican a Kommo** (Capterra, G2, Software Advice) y cómo lo evitamos: armado difícil y curva de aprendizaje → recetas por rubro y alta en 10 minutos; soporte lento → ayuda dentro de la app con la IA de ayuda que ya existe; caro al crecer el equipo → precio por comercio; lento y con demoras → bandeja en tiempo real y livianita; reportes poco flexibles → números pensados para un comercio, exportables; sin registro de actividad → registro completo; sin audios → se transcriben y se entienden.

---

### 2. Cómo está armado Ventra hoy (verificalo en el código antes de diseñar; si algo no coincide, decímelo antes de seguir)

**La caja y la sincronización**
- Caja en cada PC, sin internet: backend NestJS + Prisma con SQLite (`apps/backend`), frontend React (`apps/frontend`), escritorio en `apps/desktop` / `src-tauri`. La caja en la nube es el mismo backend en fly.io (`apps/cloud-host`) y la usan la caja web y los celulares.
- Todas las cajas se sincronizan por Neon (`apps/backend/src/modules/sync`, `firebase/functions/sync.js`). Gana el último cambio por fila; los contadores viajan como diferencias.
- Clientes: modelo `Client` en `apps/backend/prisma/schema.prisma` (tiene `phone` y `balance` = fiado, positivo = nos debe). Módulo `apps/backend/src/modules/clients` (incluye importar contactos).
- La IA del dueño (`firebase/functions/ai-agent.js` + `insights-cloud.js`) ya lee Neon con herramientas de solo lectura: `producto`, `stock_bajo`, `cliente`, `deudores`, `mejores_clientes`, `clientes_perdidos`, `turnos`, `pedidos_tienda`, etc. **Reusá esas consultas** para la ficha 360 y para las herramientas del agente; no escribas otra vez el acceso a Neon.

**Planes y menús**
- `apps/frontend/src/stores/planStore.ts`: áreas `caja`, `tienda`, `agenda`, `catalogo`; `planAllows`, `isAgendaOnly`, `planHome`. El plan "solo Agenda" es **el molde** para el plan solo Conecta (la app entera sin caja).
- Planes en la nube: `firebase/functions/subscription-plans.js`; alta en `firebase/web` (`/empezar`), Mi cuenta en `firebase/web/cuenta.html`.
- Extras pagos: `firebase/functions/extras.js` (estado en `ventra_accounts/{uid}.extras.{key}`, suscripción propia de Mercado Pago, prueba de 7 días, gracia de 3 días, función `ventraExtras` y `ventraExtrasHourly` en `index.js`). El primero fue el Control de anulaciones (`voidControl`). **Conecta es otro extra** (`conecta`).
- Menú: `components/layout/Sidebar.tsx` (PC) y `components/mobile/MobileMoreScreen.tsx` (celular), rutas en `App.tsx` (`OwnerOnlyRoute`). Permisos: `useOwnerAccess()` / `useManagerAccess()` de `utils/managerAccess.ts`, nunca solo `user.role` (el dueño entra con el candado sobre la sesión del cajero).
- Celulares de empleados: caja web por QR con sesión propia (`vStaff` en el token de Firebase).

**Lo que ya existe de mensajes (es la base: reusar y generalizar, no copiar)**
- `firebase/functions/ig-store.js` (hecho el 18/12, sin publicar, pruebas en `firebase/test/ig-store.test.cjs`, 46 bien): bot de Instagram **por comercio**. Datos en `ventra_ig_stores/{uid}` (+ `threads`, `usage`, `botsent`), `ventra_ig_accounts/{igUserId}` → uid, bandeja de entrada `ventra_igs_inbox`. Hace: webhook repartido por cuenta, mensajes y comentarios con IA, ráfagas (contesta el último), eco del bot vs respuesta a mano (pausa 12 h), pasar a una persona con aviso `igBot` (notify.js), tope US$ 5 por mes, renovación del token, lectura de comentarios cada 5 min, acciones del dueño (`storeAction`) y de Ventra (`adminAction`), **conexión por inicio de sesión de Instagram** (`connectLink` / `connectCallback`, falta la función `ventraIgConnect` en `index.js` y cargar la dirección de vuelta en Meta).
- `firebase/functions/instagram.js`: el bot de **Ventra** (no de los comercios). Tiene las funciones comunes `graph`, `sendMessage`, `plain`, `clipBytes`, `historyFor`, `validSignature`; su `hook` ya manda los eventos de cuentas de comercios a `ig-store.js`. **No romper el bot de Ventra**: sus pruebas (`firebase/test/instagram.test.cjs`, 248) tienen que seguir bien.
- `ig-flow.js` (botones y respuestas para tocar), `ig-media.js` (audios y fotos de Instagram), `speech-to-text.js` (audios a texto).
- `firebase/functions/kapso.js` + `agenda-bot.js` + `bot-billing.js`: **WhatsApp con el número propio de cada comercio** por Kapso (proveedor aprobado por Meta, coexistencia: el dueño sigue usando WhatsApp en su celular). Hoy se usa para el bot de turnos (extra de $39.900, sin publicar). Conecta lo **absorbe**: el bot de turnos pasa a ser una habilidad del agente de Conecta.
- `firebase/functions/whatsapp.js` + `reminder-quota.js`: WhatsApp de Ventra (Cloud API) para recordatorios con cupo por comercio.
- Facebook: el bot de Ventra ya atiende Messenger y comentarios de la página de Ventra (`ventra_private/facebook`, canal `fb`, `firebase/test/facebook.test.cjs`). `social.js` publica en la página (`publishFacebook`, historias de foto).
- Bandeja de Ventra para el equipo de Ventra: `firebase/web/bandeja.html` (Instagram + WhatsApp de soporte). Y la pestaña **CRM** del admin (`firebase/web/admin.html#crm`, acciones `store*` en `ventraInstagram`): queda como **vista de Ventra** sobre todos los comercios (estado, uso, gasto, errores).
- Publicaciones solas: `social.js`, `social/designs.js`, `social/rubros.js`, `social/grilla.js`, `promo-images/render.js` (Chromium).
- Mercado Pago del comercio: `firebase/functions/mercadopago.js` (OAuth, tokens en `ventra_mp_accounts/{uid}`, nunca salen de la nube). Links de pago y avisos de pago llegan por `ventraMercadopagoWebhook`.
- Tienda online y pedidos: `firebase/tienda/index.html`; los pedidos van a Firestore y las cajas los toman con `apps/frontend/src/services/onlineStoreOrders.ts` (`claimOrder`, transacción para no duplicar). **Un pedido armado en el chat entra por el mismo camino**, así la caja lo ve sin cambios.
- Agenda: `firebase/functions/agenda.js` (turnos, señas con Mercado Pago, recordatorios).
- Avisos al celular: `firebase/functions/notify.js` (`sendToAccount`, preferencias por tipo, horario de silencio).
- Ayuda e IA de Ventra: `firebase/functions/chat/ventra-kb.md`, `chat/ventra-ayuda.md`, `chat/ventra-ventas.md`.

---

### 3. Reglas que no se negocian

1. **No romper nada de lo que anda**: ni la caja, ni el bot de Ventra, ni el bot de turnos, ni la tienda. Sus pruebas tienen que seguir bien en cada etapa.
2. **No cambiar el estilo de la caja.** Conecta vive en sus propias pantallas; en la caja, a lo sumo un aviso chico ("3 mensajes sin contestar").
3. **Los tokens de Meta, Kapso y Mercado Pago nunca llegan al navegador ni a la PC.** Viven en documentos privados de Firestore que las reglas no dejan leer; la app pide todo a la nube.
4. **Respetar las reglas de Meta**: en Instagram y Facebook solo se escribe hasta 24 h después del último mensaje del cliente (7 días con la etiqueta HUMAN_AGENT y su permiso); **no hay masivos por Instagram ni Facebook**; en WhatsApp, fuera de las 24 h solo con plantillas aprobadas; los masivos solo a quien dio su permiso, y "BAJA" lo saca para siempre. La IA se presenta como asistente virtual la primera vez.
5. **Nadie le manda un mensaje a un cliente real en una prueba.** Todo con simuladores y el emulador. Para probar con Paulos, primero mi OK.
6. **Costos con techo**: tope de gasto de IA por comercio y por mes, con aviso al dueño del comercio al 80 % y a Ventra en el admin. Antes de un masivo de WhatsApp, mostrar el costo estimado y pedir confirmación.
7. **Privacidad**: los empleados no exportan contactos; el fiado y las compras de un cliente nunca se le dicen a otra persona (la IA solo le habla de su deuda al mismo contacto, si su teléfono coincide con el del cliente de la caja, y solo si el comercio lo prende).
8. **Registro de actividad**: quién contestó, quién movió una venta, quién mandó un masivo, qué hizo la IA (incluidas las herramientas que usó). Se ve por contacto y en general.
9. **Nada se publica sin mi OK**: ni funciones, ni reglas, ni hosting, ni la caja en la nube, ni una versión de PC. Orden cuando lo pida: funciones → reglas de Firestore → hosting → caja en la nube (`npm run deploy:cloud`, corre `test:http`) → versión de PC. Este árbol suele tener trabajo a medias de otras sesiones: **se publica desde un worktree limpio** y solo lo de Conecta. Funciones de a una con `--only functions:ventra:NOMBRE`.
10. **Pruebas con emulador con `projectId` propio** (por ejemplo `demo-conecta`): el emulador del puerto 8095 puede ser de otra sesión que usa `demo-ventra`; si está ocupado, usalo con `FIRESTORE_EMULATOR_HOST=localhost:8095` y tu projectId, nunca borres sus datos.
11. **Commits por etapa**, en castellano, solo con tus archivos.
12. Al terminar cada etapa: actualizá `ventra-kb.md`, `ventra-ayuda.md` y `ventra-ventas.md` (lo que el bot de Ventra cuenta de Conecta), la entrada de novedades de la versión (`novedades.ts`), el traspaso `docs/traspaso-conecta.md` (qué se hizo, qué falta, cómo se prueba, la tabla 1.5) y la memoria del proyecto.
13. Pantallas probadas en la vista previa con datos de ejemplo (`?demo`), en PC y en celular (375 px), sin errores en la consola, con captura.

---

### 4. Decisiones de diseño (ya tomadas; si ves un problema real, avisame antes de cambiarlas)

**4.1 Dónde viven los datos.** Todo lo de Conecta vive en **Firestore** (tiempo real para la bandeja, anda igual con o sin caja). Neon solo se **lee** (ficha 360 y herramientas de la IA) con las consultas que ya existen. Los pedidos que arma el chat entran como pedidos de la tienda (Firestore) y la caja los toma como siempre.

Estructura (generalizá `ig-store.js` a esto y migrá sus datos con un script que se pueda correr dos veces sin duplicar):
```
ventra_conecta/{storeUid}                      config: canales, horario, IA, recetas prendidas, topes, plan (visible a los miembros)
ventra_conecta_private/{storeUid}              tokens y secretos por canal (nadie lo lee desde la app)
ventra_conecta/{storeUid}/contacts/{contactId}   nombre, foto, identidades {wa, ig, igUsername, fb, web, tg}, phoneKey,
                                                 clientId (cliente de la caja), etiquetas, campos propios, permiso de masivos,
                                                 origen (canal, anuncio, link, campaña), creado, última actividad
ventra_conecta/{storeUid}/conversations/{convId} contactId, canal, cuenta, estado (abierta, esperando cliente, cerrada),
                                                 asignada a, sin leer, último mensaje, vence la ventana, bot (prendido, en pausa hasta,
                                                 apagado), espera persona (motivo), dealId
          .../conversations/{convId}/messages/{msgId}  de (cliente, bot, persona, automático, nota interna), texto, adjuntos
                                                 (foto, audio con transcripción, archivo, historia), estado (enviado, entregado, leído,
                                                 error), id del canal, quién (empleado), herramientas que usó la IA
ventra_conecta/{storeUid}/deals/{dealId}         embudo, etapa, valor, productos, contacto, responsable, origen, pedido/turno/pago
                                                 ligados, ganado/perdido (cuándo, monto real, motivo), tareas abiertas
ventra_conecta/{storeUid}/pipelines/{id}         etapas (nombre, color, tipo: abierta, ganada, perdida), reglas automáticas
ventra_conecta/{storeUid}/tasks/{id}             texto, vence, responsable, contacto, deal, hecha
ventra_conecta/{storeUid}/quickReplies/{id}      atajo, texto con variables, adjunto
ventra_conecta/{storeUid}/automations/{id}       receta o regla CUANDO → SI → HACER, prendida, contadores
ventra_conecta/{storeUid}/broadcasts/{id}        plantilla, segmento, programado, costo estimado, resultados
ventra_conecta/{storeUid}/templates/{id}         plantillas de WhatsApp (estado de Meta)
ventra_conecta/{storeUid}/knowledge/{id}         fuentes del agente (texto, preguntas frecuentes, aprendidas de charlas)
ventra_conecta/{storeUid}/activity/{id}          registro de actividad
ventra_conecta/{storeUid}/usage/{AAAA-MM}        gasto de IA, mensajes por canal, masivos, contadores para el cobro
ventra_conecta_accounts/{canal}_{idExterno}      de qué comercio es cada cuenta de canal (lo que hoy es ventra_ig_accounts)
ventra_conecta_inbox/{id}                        todo lo que entra de los webhooks, con storeUid, para procesar una sola vez
```
`storeUid` es el uid de la cuenta de Ventra del comercio (el mismo de `ventra_accounts` y del tenant de Neon). Revisá cómo quedan los **grupos de comercios** (varias sucursales con un solo pago): cada sucursal su Conecta, y el dueño cambia de sucursal como en el resto de la app.

**Reglas de Firestore**: los miembros del comercio leen `ventra_conecta/{storeUid}/**` en tiempo real (dueño: todo; empleado: según su permiso: todo o lo asignado y lo sin asignar); **las escrituras pasan por funciones** (mandar un mensaje, mover una venta, etc.), así queda el registro de actividad y nadie se saltea las reglas de Meta. Agregá pruebas de reglas en `firebase/test/rules.test.mjs`.

**4.2 Canales: un adaptador por canal.** Un módulo `firebase/functions/conecta/channels/{whatsapp,instagram,facebook,web,telegram}.js` con la misma forma: `parseWebhook(body) → eventos normalizados`, `send(cuenta, destino, mensaje) → id`, `ventana(conversación)`, `connect…`. El motor (`conecta/engine.js`) no sabe de qué canal viene nada. Eventos normalizados: mensaje entrante, eco (lo mandó la cuenta), comentario, respuesta o mención de historia, estado (entregado, leído, error), toque de botón.
- **WhatsApp**: por Kapso (`kapso.js`), número propio con coexistencia. Lo que el dueño contesta desde su celular llega como eco y queda en la bandeja (y pausa el bot en esa charla). Plantillas: crear, mandar a aprobar y ver el estado desde la app.
- **Instagram**: lo de `ig-store.js` + respuestas y menciones de historias + comentario → privado por palabra clave.
- **Facebook**: Messenger y comentarios de la página, conectando con el inicio de sesión de Facebook para empresas (permisos `pages_messaging`, `pages_manage_metadata`, `pages_read_engagement`, `pages_manage_engagement`).
- **Chat web**: un globito para su tienda (`firebase/tienda`) y un código para pegar en su página propia; si el visitante deja su WhatsApp, la charla puede seguir por ahí.
- **Telegram**: con el token de un bot que crea el comercio (gratis).
- Links y QR con origen (`wa.me` con texto que marca la campaña, link de Instagram con `ref`) para saber de dónde vino cada contacto; anuncios de Meta "clic a WhatsApp" con su `referral`.

**4.3 La bandeja ("Mensajes").** PC: tres columnas. Lista (filtros: Todas, Sin contestar, Mías, Sin asignar, Las atiende la IA, Esperan a una persona, Cerradas; buscador; chips por canal; orden por la más vieja sin contestar) | charla (burbujas con el ícono del canal, aviso "quedan 3 h para contestar por Instagram", escribir con "/" para las respuestas rápidas, adjuntar foto y audio, **nota interna** en amarillo que el cliente no ve, sugerencia de la IA para mandar o editar, botones asignar, mover de etapa, cerrar, apagar la IA en esta charla) | ficha. Celular: lista → charla → ficha deslizando. Tiempo real con `onSnapshot`, de a 30 charlas y 50 mensajes, sin trabarse con miles. Atajos de teclado en la PC. Avisos al celular por charla nueva o que espera a una persona (tipo `conecta` en `notify.js`, con horario de silencio). Sonido opcional en la PC.

**4.4 La ficha del contacto.** Datos e identidades, etiquetas, campos propios, venta abierta con etapa y valor, tareas, notas, otras charlas en otros canales, origen. **Con la caja**: lo que compra (últimas compras y lo más comprado), ticket promedio, última visita, fiado, puntos del club, turnos y pedidos. Unir con el cliente de la caja: automático si el teléfono coincide (normalizado igual que en la caja), o a mano buscando. **Sin la caja**: las compras que salen de los pedidos y pagos del chat.

**4.5 "Ventas por chat" (embudo).** Tablero con columnas por etapa y tarjetas (nombre, valor, canal, hace cuánto, tarea vencida en rojo); arrastrar; filtros; varios embudos. Por defecto, según el rubro: **Nuevo → Consultó → Pidió → Esperando pago → Ganado / Perdido (con motivo)**. Movimientos solos: la IA mueve a Consultó o Pidió según la charla; un link de pago enviado → Esperando pago; **pago acreditado o venta en la caja con ese cliente → Ganado con el monto real**; sin respuesta en N días → Perdido con motivo "no contestó" (configurable). Un comercio que no quiere tablero no lo ve: todo pasa solo.

**4.6 El agente de IA.** Modelo: el más barato que haga bien el trabajo (hoy Ventra usa Haiku 5.5, `claude-haiku-5-5`); antes de elegir, revisá con la skill `claude-api` qué modelo conviene y cómo cachear las instrucciones. Salida estructurada, herramientas, cache del sistema por comercio.
- **Conocimiento**: lo que carga el dueño (horario, dirección, envíos, pagos, promos), los productos y precios (con la caja, de Neon; sin la caja, la lista cargada con Excel, PDF o foto usando `ventraAi pricelist`), preguntas frecuentes que **aprende de las respuestas del dueño** (propuestas para aprobar, como el "IA que aprende" de Ventra), y la info de su tienda online.
- **Personalidad**: nombre de la asistente, tono (cercano, formal), emojis sí/no, idioma (castellano; contesta en el idioma del cliente).
- **Herramientas** (cada una se prende o se apaga): buscar producto (precio y "hay / quedan pocos / no hay", **nunca la cantidad** salvo que el comercio lo prenda), armar pedido (muestra el resumen y pide confirmación antes de crearlo; entra como pedido de la tienda), mandar link de pago de Mercado Pago del comercio, ver el estado de un pedido, dar o mover un turno (lo que hoy hace `agenda-bot.js`), consultar el fiado del mismo contacto (regla 3.7), tomar datos para envío, pasar a una persona, crear tarea, etiquetar.
- **Límites**: nunca inventa precios, stock, promos ni horarios; no da descuentos que el comercio no cargó; fuera de horario dice cuándo le contestan si hace falta una persona; ráfagas y ecos como `ig-store.js`; si el dueño contesta, se calla en esa charla (configurable: 12 h, hasta que la devuelva, o nunca más).
- **Audios y fotos**: transcribe audios; lee fotos (lista de lo que quiere, comprobante de transferencia → "lo reviso y te confirmo", con aviso al dueño; nunca da un pago por bueno solo por una foto).
- **Chat de ensayo**: el dueño prueba la IA como si fuera un cliente antes de prenderla, y ve qué herramientas usó.
- **Copiloto** para las personas: sugerir respuesta, resumir la charla, corregir el tono, traducir.
- **Examen**: un script tipo `firebase/functions/scripts/ig-examen.js` con al menos 60 casos por rubro (kiosco, almacén, ropa, comida, peluquería, distribuidora) que corre antes de cada publicación del agente.

**4.7 Automatizaciones.** Recetas listas (prender con un toque, editar el texto): fuera de horario; comentario con palabra clave → privado; seguimiento si no contestó (dentro de la ventana); pedido sin pagar en 2 h; "tu pedido está listo" cuando la caja lo marca; recordatorio de turno (unificar con el de `agenda.js`, sin mandar doble); recordatorio de fiado (plantilla de WhatsApp, solo con permiso); cumpleaños; no vuelve hace 45 días; pedir reseña de Google después de comprar; reactivar ventas perdidas. Constructor para los que quieren más: **CUANDO** (mensaje nuevo, palabra clave, comentario, cambio de etapa, venta en la caja, pedido nuevo o listo, pago acreditado, turno, tiempo sin respuesta, etiqueta, fecha) → **SI** (canal, horario, etiqueta, etapa, gastó más de, es cliente de la caja) → **HACER** (mandar mensaje o plantilla, que conteste la IA, asignar, etiquetar, mover de etapa, crear tarea, avisar al dueño, esperar, llamar a una dirección web). Las automatizaciones corren en la nube con una tarea programada y cola, con tope por contacto para no molestar (máximo 1 mensaje automático por día salvo respuestas).

**4.8 Difusiones (solo WhatsApp).** Plantilla aprobada + segmento + cuándo. Segmentos por: etiqueta, etapa, canal, compró tal producto o categoría en N días, no compra hace N días, gastó más de, debe más de, tiene puntos, cumpleaños. Solo contactos con permiso. **Costo estimado antes de mandar** (precio de Meta en pesos por cantidad) y confirmación. Envío escalonado. Resultados: entregados, leídos, respondidos, bajas y **ventas en 7 días** (caja y Mercado Pago). Cupo incluido en el plan y paquetes extra (a definir conmigo con los números de costo de Kapso y Meta).

**4.9 Publicaciones solas.** Instagram y Facebook: historia por día y 2-3 posts por semana con sus promos, productos nuevos (de las compras) y lo más vendido, con su logo y colores (reusar `social/designs.js` y `promo-images/render.js`). Interruptor del comercio: **arranca pidiendo OK** (la ve en el celular y toca Publicar) y se puede pasar a publicar directo. Nunca sin productos ni precios reales.

**4.10 Equipo y permisos.** Usuarios = los empleados de Ventra que ya existen (y sus celulares). Permisos: ver todas las charlas o solo las suyas y las sin asignar; mandar masivos (solo dueño por defecto); exportar (solo dueño); mover ventas. Reparto automático: a quien esté conectado, por turnos o todo al dueño. Charla asignada que no se contesta en X minutos → avisa y se puede pasar a otro.

**4.11 Números.** Charlas por canal y por día, tiempo de primera respuesta (IA y personas), resueltas por la IA vs por personas, embudo con conversión por etapa, ganadas y perdidas con motivos, **plata vendida por chat** por canal, anuncio, campaña, difusión y empleado, metas del mes, gasto de IA. Exportar a Excel y PDF con `utils/report.ts` / `ExportButtons` como en el resto de la app.

**4.12 El plan solo Conecta.** Área nueva `conecta` en `planStore.ts` (y en la nube); el plan `conecta` en `subscription-plans.js`; inicio `/mensajes`; menú: Mensajes, Contactos, Ventas por chat, Pedidos (los del chat), Productos y precios (livianos, sin stock), Automatizaciones, Difusiones, Publicaciones, Números, Configuración. **Se usa sin instalar nada** (caja web y celular). Alta en `/empezar` con el plan Conecta: negocio → Google → conectar WhatsApp o Instagram → la IA lee su Instagram y su lista de precios y propone el conocimiento → listo. **Meta: andando en 10 minutos.** En la ficha, la invitación a sumar la caja.

**4.13 Cobro.** Extra `conecta` en `extras.js` ($24.900, prueba de 7 días, gracia de 3, se apaga solo si no paga) y agregado `conectaWhatsapp` ($15.000, solo con `conecta` activo; el número de Kapso se pide al activarlo y se saca a los 7 días sin pago, como en `bot-billing.js`). Plan solo: un plan más en `subscription-plans.js` al mismo precio. Quien ya pagaba el bot de turnos de WhatsApp pasa a Conecta sin pagar doble (proponé cómo). Página de Mi cuenta y tarjeta "Premium" en la app como el Control de anulaciones.

**4.14 Lo que depende de Meta (avisame el estado al empezar; no lo puedo hacer yo desde el código).**
- Revisión de la app de Meta para acceso avanzado de `instagram_business_basic`, `instagram_business_manage_messages`, `instagram_business_manage_comments`, `instagram_business_content_publish` y los de páginas de Facebook. Prepará los guiones de los videos que pide Meta y la lista de pasos.
- Verificación del negocio de Ventra en Meta (pendiente del monotributo). Mientras tanto: los comercios piloto como testers de la app.
- Kapso: plan pago para más de un número; costo por número.
- Precios de WhatsApp por mensaje en Argentina (cambian; tomalos de la página de Meta y dejalos configurables).

---

### 5. Etapas (cada una termina andando, probada, con commit y mi OK; no empieces la siguiente sin él)

**Etapa 0 — Base (sin pantallas nuevas para el comercio).**
Estructura de datos de 4.1, adaptadores de canal (4.2) con Instagram migrado desde `ig-store.js`, motor, reglas de Firestore con pruebas, script de migración de `ventra_ig_*` a `ventra_conecta*`, simuladores de webhooks por canal, extra `conecta` en `extras.js` (sin cobrar todavía). Pruebas: las de `ig-store` pasadas al motor nuevo + las del bot de Ventra (248) + reglas.
*Listo cuando:* un mensaje simulado de Instagram entra, la IA contesta, el eco no pausa, la respuesta a mano sí, y todo queda en `ventra_conecta/...`.

**Etapa 1 — Bandeja con Instagram y Facebook en la app (piloto Paulos).**
Pantallas Mensajes y Contactos (PC y celular), conectar Instagram (inicio de sesión de Instagram, ya armado) y Facebook (inicio de sesión de Facebook), respuestas rápidas, notas internas, asignar, cerrar, avisos al celular, IA con conocimiento cargado a mano y chat de ensayo, copiloto básico (sugerir respuesta). Comentario → privado por palabra clave. La pestaña CRM del admin pasa a leer `ventra_conecta`.
*Listo cuando:* en `?demo` y en el emulador se ve, se contesta y se asigna desde la PC y el celular; Paulos (tester de Meta) recibe un mensaje de prueba de su propio celular y lo ve en su bandeja (con mi OK).

**Etapa 2 — WhatsApp en la misma bandeja.**
Adaptador de Kapso, ecos del celular del dueño, plantillas (crear, aprobar, mandar), aviso de ventana de 24 h, el bot de turnos (`agenda-bot.js`) convertido en herramienta del agente sin romper a quienes lo usan.
*Listo cuando:* las pruebas de `agenda-bot` siguen bien y una charla simulada de WhatsApp pide un turno y queda en la agenda.

**Etapa 3 — Ficha 360 y ventas por chat.**
Unión con el cliente de la caja, ficha con compras, fiado, puntos y turnos (leyendo Neon con las consultas de `ai-agent.js`), embudos con tablero, etapas automáticas, ganado solo por pago o venta en la caja, tareas, campos propios, etiquetas, unir duplicados.

**Etapa 4 — El agente que vende.**
Herramientas de 4.6 (producto, pedido, link de pago, estado del pedido, turnos, fiado del mismo contacto, envío), audios y fotos, conocimiento que aprende de las respuestas del dueño, examen de 60+ casos por rubro, tope de gasto con avisos.
*Listo cuando:* en el ensayo, "¿tenés coca de 2,25 y me la mandás?" termina en un pedido en la tienda con link de pago, y al pagarlo (simulado) la venta pasa a Ganado con el monto.

**Etapa 5 — Automatizaciones y difusiones.**
Recetas por rubro y constructor (4.7), difusiones con segmentos, costo estimado, envío escalonado, bajas y ventas atribuidas (4.8), chat web en la tienda, Telegram, links y QR con origen.

**Etapa 6 — Publicaciones solas** (4.9).

**Etapa 7 — Números, registro de actividad y exportar** (4.11, regla 3.8).

**Etapa 8 — Plan solo, cobro y lanzamiento.**
Área y plan `conecta`, alta de 10 minutos, cobro del extra y del plan, paso desde el bot de turnos, página `ventra.store/crm` (con SEO impecable: "CRM para WhatsApp e Instagram", comparativa honesta con Kommo, precios en pesos), textos de los bots de Ventra, guiones para la revisión de Meta, materiales para vender (qué decir por rubro).

---

### 6. Cómo trabajamos

1. **Antes de programar la etapa 0**, leé todo lo de la sección 2, y mandame en un mensaje: (a) lo que no coincide con lo que encontraste; (b) el modelo de datos final con lo que cambiaste y por qué; (c) los riesgos que ves (Meta, costos, rendimiento, privacidad); (d) cuánto le cuesta a Ventra un comercio típico por mes (IA, Kapso, mensajes de Meta, Firestore) contra los $24.900. Esperá mi OK.
2. Por cada etapa: plan corto → código → pruebas (emulador con projectId propio, simuladores, examen de la IA) → vista previa con `?demo` en PC y celular → captura → resumen en castellano simple de qué cambió para el comercio → commit → mi OK.
3. Si algo de Meta o Kapso me toca hacerlo a mí (permisos, revisión, cuentas), decímelo con los pasos exactos y seguí con lo que no depende de eso.
4. No agrandes el alcance sin preguntarme; las ideas nuevas anotalas en `docs/traspaso-conecta.md` en "Ideas para después".
5. Si una decisión de la sección 4 resulta mala al programarla, frená y explicame en dos oraciones qué cambiarías.

## FIN DEL PROMPT
