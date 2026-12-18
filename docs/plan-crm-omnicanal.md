# Ventra Conecta — CRM de mensajes (WhatsApp + Instagram + Facebook) — propuesta

Pedido 18/12/2026: una función premium aparte que maneje WhatsApp, Instagram y Facebook, mirando cómo están armados los mejores CRM.
Reemplaza y amplía [plan-bot-ig-comercios.md](plan-bot-ig-comercios.md) (lo hecho ahí es la base del canal Instagram).

## Qué hacen los mejores

| | Para qué es fuerte | Cómo cobra |
|---|---|---|
| **Kommo** (ex amoCRM, muy usado en Latinoamérica) | Embudo de ventas tipo tablero + bandeja de todos los canales + "Salesbot" que califica y deriva | ~US$ 15-25 por usuario/mes |
| **respond.io** | Mensajería primero: etapas del cliente (Nuevo → Caliente → Pago pendiente → Cliente) que mueve la IA, difusiones, flujos | Por contactos activos por mes, desde ~US$ 79/mes |
| **Chatwoot** (código abierto) | Bandeja compartida simple, IA que sugiere respuestas, resume y transcribe audios | Por agente; se puede instalar propio |
| **Trengo / Wati / Callbell / Leadsales** | Bandeja compartida para pymes, plantillas de WhatsApp, respuestas rápidas | ~US$ 19+ por usuario/mes |

Lo que todos tienen: **una sola bandeja**, **ficha del contacto**, **etiquetas y notas internas**, **asignar charlas a empleados**,
**respuestas rápidas**, **bot/IA que contesta y pasa a una persona**, **embudo o etapas**, **difusiones** y **métricas** (tiempo de respuesta, conversiones).

Lo que **ninguno tiene** y Ventra sí: la caja. Ellos tienen que integrarse con otro sistema para saber qué compró el cliente, cuánto debe o si hay stock.

## La idea: el CRM que ya sabe todo del cliente

1. **Bandeja única en la app** (PC y celular): WhatsApp, Instagram (mensajes y comentarios) y Facebook (Messenger y comentarios).
   Asignar a un empleado, notas internas que el cliente no ve, respuestas rápidas, filtros "sin contestar / míos / pedidos".
2. **Ficha del cliente con datos de Ventra** al costado de la charla: qué compra, cuándo vino por última vez, **cuánto debe (fiado)**,
   puntos del club, turnos, pedidos de la tienda. Se une el contacto de WhatsApp/IG con el cliente de la caja (por teléfono o a mano).
3. **IA que vende de verdad**: contesta con precios y stock reales, **arma el pedido** (queda en Pedidos online / la caja), da **turnos** en
   la agenda y manda **link de pago de Mercado Pago** para la seña o el pedido. Lo que no sabe lo pasa a una persona con aviso al celular.
4. **Etapas automáticas, no un embudo complicado**: Consulta → Pidió → Pagó → Cliente → Dormido. Las mueve la IA y la caja
   (cuando el cliente compra, pasa solo a "Cliente"). Un kiosco no va a mover tarjetas a mano.
5. **Difusiones segmentadas con datos de compra** (solo WhatsApp: Instagram y Facebook no dejan mandar masivos):
   "los que compraron cerveza en 30 días", "los que deben más de $10.000", "los que no vienen hace 45 días". Cupón del club incluido.
6. **Automatizaciones listas** (prender/apagar, sin armar flujos): recordatorio de fiado, cliente que no vuelve, carrito abandonado de la
   tienda, "tu pedido está listo", recordatorio de turno, pedir reseña después de comprar.
7. **Publicaciones solas** (historias y posts con sus promos y productos), lo ya pensado para Instagram.
8. **Números**: tiempo de respuesta, charlas que terminaron en venta y **plata vendida por chat** (porque la venta queda en la caja).

## Límites que pone Meta (para no prometer de más)

- **WhatsApp**: el número propio del comercio va por Kapso (ya elegido para el bot de turnos), con coexistencia: el dueño sigue usando la app.
  Desde el 01/10/2026 Meta cobra por mensaje también los de atención; marketing en Argentina ~US$ 0,06-0,07 por mensaje
  (confirmar en la tarifa de Meta, en ARS desde abril 2026). Las difusiones se cobran aparte o con un cupo incluido.
- **Instagram y Facebook**: solo se puede escribir hasta 24 h después del último mensaje del cliente (7 días con el permiso Human Agent).
  Para usarlo con todos los comercios hace falta la revisión de la app de Meta (acceso avanzado).

## Cómo cobrarlo (decidido 18/12)

Un solo extra: **Ventra Conecta $24.900/mes** con WhatsApp + Instagram + Facebook. Las difusiones de WhatsApp, en paquetes aparte
(Meta cobra cada mensaje). Kommo cobra ~US$ 15-25 **por usuario**; acá es por comercio.

## Para los que quieren el CRM sin el sistema de ventas

El mismo producto se compra de dos maneras:
- **Extra** sobre Full o Agenda (con la caja la IA sabe stock, fiado y compras).
- **Plan solo "Ventra Conecta"** ($24.900, igual precio): sin caja, sin instalar nada, desde el navegador y el celular.

Qué trae el plan solo:
- Mensajes (la bandeja), Contactos (la ficha del cliente con sus charlas, etiquetas, notas y pedidos), Pedidos y cobros
  (los que arma la IA o el empleado desde el chat, con link de Mercado Pago), Difusiones, Automatizaciones y Publicaciones.
- **Productos y precios livianos** para que la IA conteste: se cargan con Excel, PDF o foto de la lista de precios (la IA que ya existe
  en `ventraAi pricelist`), sin stock ni caja.
- Alta propia: página `ventra.store/crm` (SEO "CRM para WhatsApp e Instagram") y `/empezar` con el plan Conecta; el primer paso
  después de Google es conectar WhatsApp/Instagram, y la pantalla de inicio es Mensajes.

Cómo se arma: ya existe el molde con "solo Agenda" (`planStore.ts`: áreas caja/tienda/agenda/catalogo, `planHome`, menú por plan).
Se suma el área **`conecta`**, el plan `conecta` en `subscription-plans.js` y la pantalla de inicio `/mensajes`. Todo el CRM vive en la
nube (Firestore, como `ig-store.js`), no en la PC: anda igual con o sin caja.

Puerta para vender la caja después: en la ficha, "¿Querés ver lo que compra y cuánto te debe? Sumá la caja". **Combo recomendado**
Full + Conecta a $39.900 (en vez de $49.800) para el que tiene uno y suma el otro. Al pasar a la caja, los contactos se unen con los clientes.

## Etapas

1. **Bandeja en la app con Instagram + Facebook** sobre lo ya hecho (`ig-store.js`): pantalla "Mensajes" del dueño, IA, pasar a persona.
2. **Ficha del cliente con datos de la caja** y unir contactos.
3. **WhatsApp por Kapso en la misma bandeja** (junta el bot de turnos).
4. **IA que arma pedidos, turnos y links de pago**.
5. **Etapas, etiquetas, notas, asignar a empleados**.
6. **Difusiones y automatizaciones**.
7. **Publicaciones solas**.
8. **Cobro del extra** (`extras.js`) y Paulos de piloto desde la etapa 1.

## Estado

- 18/12: **super prompt** para construirlo en `docs/prompt-ventra-conecta.md` (vara: igual o mejor que Kommo, 9 etapas 0-8).

- 18/12: hecho y sin publicar el canal Instagram por comercio (`firebase/functions/ig-store.js`, 46 pruebas), con conexión por
  inicio de sesión de Instagram armada en la nube (falta la pantalla). La pestaña CRM del admin queda como vista de Ventra sobre todos los comercios.
