# Plantillas de WhatsApp para la agenda Pro

Para pedir en Meta (WhatsApp Manager → Plantillas de mensajes), idioma **Español (ARG)** `es_AR`, en la misma
cuenta que `turno_recordatorio`. Cuando Meta apruebe una, se prende en Firestore:
`ventra_desktop/whatsapp` → `templates.<nombre> = true`. Hasta entonces el dueño las manda a mano desde la app.

Las variables van en orden ({{1}}, {{2}}…) como las arma `firebase/functions/agenda-pro.js`.

## turno_lugar_libre — Utilidad (lista de espera)
> Hola {{1}}! Se liberó un turno en {{2}}: {{3}}. Si lo querés, reservalo acá antes que otro: {{4}}
- {{1}} nombre · {{2}} comercio · {{3}} "mañana a las 17:15 con Bruno" · {{4}} link de reserva con el horario

## te_toca_turno — Marketing ("te toca corte")
> Hola {{1}}! Ya te toca volver a {{2}}. Te dejamos el link para reservar con {{3}} en un minuto: {{4}}
- {{1}} nombre · {{2}} comercio · {{3}} su profesional de siempre (o "nosotros") · {{4}} link

## vuelve_te_extranamos — Marketing (clientes en riesgo, tanda 4)
> Hola {{1}}! Hace un tiempo que no te vemos por {{2}}. Cuando quieras, reservá tu turno acá: {{3}}

## promo_horario — Marketing (horarios flojos, tanda 4)
> Hola {{1}}! En {{2}} tenemos lugar {{3}} con {{4}} de descuento. Reservá acá: {{5}}

## regalo_turno — Utilidad (gift cards, tanda 3)
> Hola {{1}}! {{2}} te regaló {{3}} en {{4}}. Usalo al reservar con el código {{5}} acá: {{6}}

Las de marketing cuestan más que las de utilidad y Meta las puede frenar si la gente las bloquea: salen solo a
clientes que reservaron en ese comercio, una por ciclo, y descuentan del mismo cupo que los recordatorios.
