# Agenda Pro: 17 mejoras (inspiradas en Booksy, Fresha y Squire)

Aprobadas por el dueño el 2026-12-07 ("me gustan todas"). Se hacen por tandas, cada una probada sin nube
(vista previa `agenda-lossantos` :5243 para la página y `reel-tienda` :5181 `?plan=agenda&rubro=pelu` para la app)
antes de pasar a la siguiente. Nada se publica ni se commitea sin permiso del dueño.

## Lo que ya existe y se aprovecha

- **Recordatorio con botones** (whatsapp.js): plantilla `turno_recordatorio` con *Confirmo* / *Necesito cambiarlo*.
  Cancelar desde ahí ya libera el horario. La mejora 4 solo suma que ese lugar vaya a la lista de espera.
- **Turno fijo** (AgendaScreen → Nuevo turno → "Se repite"): serie de N semanas con `seriesId`. La mejora 6 suma
  la serie *sin fecha de fin* (se va renovando sola).
- **Seña** (`agenda.deposit` percent/fixed) y **cobro online** con el MP del comercio (agendaBook/agendaPayHook).
- **Clientes** (`agenda_clients`, armado por `ventraBookingWritten` → `agenda.refreshClient`): visitas, faltas, gastado.
- **Liquidación** por profesional (`payoutFor` en agendaCore.ts) y profesionales con usuario propio (`agenda_pros`).

## Regla para todo lo que manda WhatsApp

Fuera de las 24 h desde el último mensaje del cliente, Meta solo deja mandar **plantillas aprobadas**. Por eso
cada aviso nuevo tiene dos caminos:

1. **A mano, ya mismo**: la app arma la lista ("Para avisar hoy") con un botón que abre el WhatsApp del comercio
   con el mensaje escrito (wa.me). Funciona sin aprobar nada y no gasta cupo.
2. **Automático**, cuando la plantilla esté aprobada: lo manda la nube desde el número de Ventra y descuenta del
   cupo de recordatorios. Cada plantilla se prende en `ventra_desktop/whatsapp.templates.<nombre> = true`.

Plantillas a pedir en Meta (texto final en `docs/plantillas-whatsapp-agenda.md`, se arma en la tanda 1):
`turno_lugar_libre` (utilidad), `te_toca_turno` (marketing), `vuelve_te_extranamos` (marketing),
`promo_horario` (marketing), `regalo_turno` (utilidad).

## Tandas

### Tanda 1 — 5 "Te toca corte", 1 Lista de espera, 9 Ficha del cliente

**5. Te toca corte**
- `aggregateClient` (agenda.js y agendaCore.ts, iguales) suma: `rhythmDays` (mediana de días entre visitas
  atendidas, con 2 visitas o más), `dueDate` (última visita + ritmo), `lastStaffId/lastStaffName/lastServiceId`.
- App, Clientes: filtro **"Les toca volver"** (vence en ≤ 2 días o ya venció, sin turno próximo y no avisados en
  este ciclo) con botón WhatsApp: *"Hola Juan! Ya pasaron 3 semanas de tu último corte con Bruno. ¿Te reservo?
  👉 link"*. El link abre la página directo en su servicio y su barbero (`?con=bruno&s=corte`, la página ya
  entiende `?con=`; se suma `&s=`). Al tocarlo se marca `dueNotifiedFor = dueDate` (no vuelve a aparecer).
- Configurar: "Avisar cuando les toca volver" (prendido/apagado, automático cuando esté la plantilla).
- Nube: `agendaComebackRun` diario a las 11 (en el mismo archivo nuevo `agenda-pro.js`), solo con la plantilla
  aprobada y con cupo.

**1. Lista de espera**
- Página: cuando el día elegido no tiene lugar (o en "Sin lugar por ahora"), botón **"Avisame si se libera"**:
  nombre, WhatsApp, día y franja (mañana/tarde/cualquiera), servicio y profesional (o cualquiera).
- Nube: función pública `agendaWaitlist` (mismos topes por IP que agendaBook) guarda en
  `ventra_stores/{id}/agenda_waitlist/{id}` (solo la lee el dueño). Hasta 3 anotaciones por teléfono.
- Al cancelarse un turno (cualquier vía: link, WhatsApp, dueño) `ventraBookingWritten` llama a
  `agendaPro.onFreed`: busca el primero en la lista que encaje (día, franja, servicio que entre en el hueco,
  profesional) y lo marca `offered` con el horario. Le avisa: automático con `turno_lugar_libre` si está aprobada;
  si no, push al dueño "Se liberó 17:15 con Bruno: avisale a Juan" y en la app queda con el botón WhatsApp
  *"Se liberó 17:15 con Bruno, ¿lo tomás? 👉 link"* (link directo al horario: `?con=bruno&s=corte&d=2026-12-09&t=17:15`).
- No se aparta el horario: el primero que reserva se lo queda (si en 30 min no lo tomó, se ofrece al siguiente).
- App: pestaña/hoja **Lista de espera** en Agenda (PC y celular) con estado de cada uno y "Quitar".
- Pruebas: `firebase/test/agenda-pro.test.cjs` (encaje de la lista con el hueco, orden, franja, servicio largo que
  no entra, expiración de la oferta).

**9. Ficha del cliente**
- En el detalle del turno (y en Clientes): **"Ficha"** con nota general y, por cada visita, nota del corte
  ("degradé en 1, arriba tijera") y hasta 3 fotos.
- Se guarda en el turno: `visitNote`, `visitPhotos[]` (cada profesional ya puede editar sus turnos). La nube copia
  las últimas 12 visitas con nota o foto a `ventra_stores/{id}/agenda_fichas/{clientKey}` (sin teléfono), que
  **leen el dueño, la recepción y todos los profesionales** del comercio (regla nueva) → cualquier barbero ve cómo
  se lo cortaron la última vez.
- Fotos: Storage privado `ventra_private/{storeId}/fichas/...` (regla nueva: solo dueño y profesionales del
  comercio), achicadas a 1080 px, nunca base64.

### Tanda 2 — 4 Confirmación, 2 Seña por servicio, 3 Faltazos, 6 Turno fijo sin fin

- **4**: ya existe el recordatorio con Confirmo/Cancelar. Se suma: cancelar desde ahí dispara la lista de espera
  (sale gratis por la tanda 1) y en el día se marca "Sin confirmar" a los que no tocaron nada (filtro en la agenda).
- **2**: `service.deposit = { mode: 'percent'|'fixed', value }` en cada servicio (Configurar → servicio →
  "Pedir seña para este servicio"). `depositFor` (las tres copias) mira primero el del servicio; con seña por
  servicio esa seña es obligatoria, los demás siguen como estén.
- **3**: `agenda.noShowRule = { after: 2, action: 'deposit'|'block' }`. En `agendaBook` se mira
  `agenda_clients/p<tel>`: con N faltas (menos las perdonadas) pide seña sí o sí (si el comercio no tiene MP:
  bloquea) o bloquea la reserva online con "Escribinos por WhatsApp". En la ficha: botón "Perdonar faltas".
  La página no sabe las faltas de nadie (privacidad): lo resuelve la función.
- **6**: serie "Sin fecha de fin" guarda `agenda_series/{id}`; la nube (diaria) mantiene siempre 8 semanas
  cargadas y frena si el horario está tomado (avisa al dueño). Cortar la serie desde el turno.

### Tanda 3 — 8 Gift cards, 7 Abono mensual, 12 Propinas

- **8**: `agenda.gifts = { enabled, amounts[] }`. Página: "Regalá un turno" → monto, de parte de, para (nombre y
  WhatsApp) → paga con MP del comercio → `agenda_gifts/{código}` con saldo. El comprador lo manda él mismo por
  WhatsApp con un botón (link con la tarjeta linda); automático con `regalo_turno` si está aprobada.
  Canje: al reservar, "Tengo una gift card" → la función descuenta del precio/seña.
- **7**: `agenda.memberships = [{ id, name, price, includes: [{ serviceId, qty }] }]`. Página: "Abonos" →
  suscripción de MP (preapproval) en la cuenta del comercio → `agenda_members/{tel}` con créditos del mes que se
  renuevan con cada cobro. Al reservar con créditos no se cobra nada. App: lista de abonados, estado del débito.
- **12**: al pagar el turno completo con MP la página ofrece propina (sin, 10 %, 15 %, otro); también al cobrar en
  la app. `booking.tip` va 100 % al profesional en `payoutFor` (agendaCore) y se ve aparte en la liquidación.

### Tanda 4 — 10 Reseñas por barbero, 11 Portfolio, 14 Referidos, 16 Ocupación, 17 Clientes en riesgo

- **10**: en el link del turno, después de atendido: estrellas y comentario para el barbero (a todos por igual y
  junto al de Google, sin filtrar). `agenda_reviews`; la nube publica `agendaRatings[staffId] = { avg, n }` en el
  comercio. La tarjeta muestra estrellas solo con 3 reseñas o más (nada inventado).
- **11**: `staff.works[]`: cada profesional sube trabajos desde su celular (ProTools → "Mis trabajos"), por una
  función (la página pública solo la escribe el dueño o la nube). Página: al tocar el barbero, sus fotos.
- **14**: link por cliente `?ref=<código>`; el nuevo reserva con 20 % off (lo aplica agendaBook), y cuando lo
  atienden el que lo trajo gana su 20 % para el próximo. `agenda.referrals = { enabled, pct }`.
- **16**: pantalla **Ocupación**: por profesional y franja (día × hora) de las últimas 8 semanas, y los huecos
  flojos. Botón "Promo horario flojo": arma la lista de clientes que no vienen hace rato con el mensaje y el
  descuento (a mano, o con `promo_horario` aprobada).
- **17**: filtro **"En riesgo"** en Clientes: venían seguido (3+ visitas con ritmo) y pasaron 60 días (o 2 ritmos)
  sin venir, sin turno. Botón mensaje.

### Tanda 5 — 13 Botón Reservar en Instagram y Google, 15 Bot de WhatsApp

- **13**: en Agenda → Compartir: link listo para el botón y pasos con capturas para Instagram (botón de acción /
  link en la bio) y Google (Perfil de Empresa → Reservas → link). Reserve with Google: solo investigar requisitos
  (es para socios integrados) y dejarlo escrito.
- **15**: bot de turnos por WhatsApp (servicio adicional pago): el cliente escribe al número, elige servicio, día y
  horario con listas y reserva con la misma lógica que agendaBook. Va último porque necesita definir número
  (el de Ventra con código del comercio o uno propio) y precio con el dueño.

## Emails al cliente (pedido del dueño el 2026-12-07, va después de la tanda 1)

**Estado 2026-12-07: publicado en la nube (funciones, reglas, índices, storage y la página de turnos), sin commit. La parte de la app (email a mano, interruptores, pantallas de la tanda 1) sale con la próxima versión.** `firebase/functions/agenda-emails.js` (pruebas:
`node firebase/test/agenda-emails.test.cjs`, con `--html <carpeta>` escribe los emails para mirarlos).
Salen solos: confirmado (con .ics), por confirmar, cambio de horario (.ics), cancelado (dueño o cliente, con seña/devolución),
pago no completado, te esperábamos, reseña de Google (2 h después, 1 cada 90 días, a todos igual), lugar libre de la lista
de espera y "te toca volver" (si no sale por WhatsApp; con baja `agendaEmailBaja` y List-Unsubscribe).
Página: vuelve a pedir el email (EMAIL_REMINDERS_SOON=false) y la lista de espera también. App: email opcional al cargar
un turno a mano (en un turno fijo solo el primero manda confirmación), Configurar → "Emails a tus clientes" con 3 interruptores
(agenda.emails.booking/review/marketing) y COMING_SOON.emailReminders=false.
Falta: email al cargar un turno ya existente; regalo/abono/referidos van con sus tandas. Al publicar: functions
ventraBookingWritten, agendaEmailReminders, agendaExpireHolds, agendaComebackRun, agendaWaitlist, agendaEmailBaja (nueva).

Hoy: solo existe el **recordatorio por email** (`email-reminders.js`, Resend desde turnos@ventra.store, con .ics), pero la
página **no pide el email** (`EMAIL_REMINDERS_SOON = true` en la tienda), así que en la práctica no sale ninguno.
Confirmación, cambios, cancelación, reseña: no existen por email.

Ventaja grande: el email es gratis y no necesita aprobación de Meta. Todo lo que hoy depende de una plantilla de
WhatsApp sin aprobar (lista de espera, te toca, en riesgo) sale por email desde el primer día si el cliente lo dejó.

Emails a armar (archivo nuevo `firebase/functions/agenda-emails.js`, mismo diseño que el recordatorio, color del comercio):

| # | Email | Cuándo sale | Tipo |
|---|-------|-------------|------|
| 1 | Turno confirmado | Al reservar (o cuando el comercio confirma uno "por confirmar"), con .ics y link ver/cambiar/cancelar | Del turno |
| 2 | Turno pedido | Reserva que queda "por confirmar" | Del turno |
| 3 | Recordatorio | Ya existe | Del turno |
| 4 | Cambio de horario | Lo cambia el comercio o el cliente (nuevo .ics) | Del turno |
| 5 | Turno cancelado | Lo cancela el comercio (con link para sacar otro) o el cliente (comprobante; seña que queda / pago a devolver) | Del turno |
| 6 | Pago recibido | Seña o turno pagado por Mercado Pago | Del turno |
| 7 | Pago no completado | Venció el plazo para pagar y el horario se liberó | Del turno |
| 8 | ¿Cómo te fue? (reseña) | 2 h después de atendido, a todos por igual, link a Google (sin filtrar por estrellas); máx. 1 cada 90 días por cliente | Del turno |
| 9 | Te esperábamos | Marcado "no vino": link para reprogramar, sin reproches | Del turno |
| 10 | Estás en la lista de espera / Se liberó un lugar | Lista de espera (tanda 1) | Del turno |
| 11 | Te toca volver | Ritmo del cliente (tanda 1) | Marketing |
| 12 | Te extrañamos / promo horario flojo | Clientes en riesgo y ocupación (tanda 4) | Marketing |
| 13 | Gift card, abono, referido | Con sus tandas (3 y 4) | Del turno |

Reglas: el email se vuelve a pedir en la página (opcional) y se puede cargar a mano en el turno; los de marketing
llevan link de baja por comercio (`agenda_unsubs/{email}`) y cabecera List-Unsubscribe; nada de noche; cada email se
marca en el turno (`emails.<tipo>`) para no repetir; el comercio prende o apaga cada grupo en Configurar.
Antes de usarlo en serio hay que confirmar que ventra.store está verificado en Resend (docs/pendientes-publicar.md #7).

## Archivos

- Nube: `firebase/functions/agenda-pro.js` (nuevo: lista de espera, te toca, fichas, gift, abonos, reseñas,
  referidos), `agenda.js` (aggregateClient, depositFor, faltas en book), `whatsapp.js` (plantillas nuevas),
  `index.js` (exports y engancharse a ventraBookingWritten), `firestore.rules`, `storage.rules`.
- Página: `firebase/tienda/index.html` (solo los bloques de la agenda; hay cambios de otras sesiones sin commit).
- App: `services/agendaCore.ts` (lógica pura), `services/agendaPro.ts` (nuevo, Firebase), componentes nuevos en
  `components/agenda/` (`Waitlist.tsx`, `ClientFicha.tsx`, `Comeback.tsx`, …) y puntos chicos en
  `AgendaScreen.tsx` / `AgendaClientsScreen.tsx`. El worktree `nifty-dijkstra-daa3e0` también toca
  `AgendaScreen.tsx` y `agendaCore.ts` (fotos del equipo, galería, reseñas de Google): lo nuevo va en archivos
  propios y los cambios en esos dos son agregados chicos y aparte, para que se junten sin pisarse.
- Simulacros: `src/dev/reelAgendaMock.ts` y `tools/preview/agenda-lossantos.js`.
- Pruebas: `firebase/test/agenda-pro.test.cjs` y `apps/frontend/scripts/test-agenda-pro.ts`.
