# Bot de Instagram para comercios (extra pago) — plan

Pedido 18/12/2026: que Kiosco Paulos (y después cualquier comercio) tenga un bot en su Instagram,
vinculado con Ventra, que **conteste todo** y **publique historias y publicaciones solo**. Se cobra aparte.

## Qué ya tenemos (y se reusa)

| Pieza | Dónde | Hoy |
|---|---|---|
| Bot que contesta DMs y comentarios (Haiku, botones, audios, pasar a persona) | `instagram.js`, `ig-flow.js`, `ig-media.js` | Solo la cuenta de Ventra |
| Publicar posts, reels e historias por la API + piloto automático | `instagram.js` (tick), `social.js`, `social/designs.js` | Solo Ventra |
| Bandeja para contestar a mano | `web/bandeja.html` | Solo Ventra |
| Cobro de extras con su propia suscripción de MP, prueba 7 días, gracia | `extras.js` (`voidControl`) | Listo para sumar otro extra |
| Datos del comercio: productos, precios, stock, horarios, tienda, GO | Neon + Firestore (los usa `ai-agent.js`) | Listo |

**El trabajo es pasar el bot de "una cuenta" a "una cuenta por comercio"**, y que lea la info del comercio en vez de la de Ventra.

## Cómo funcionaría para el comercio

1. **Conectar**: en la app, Configuración → Instagram → "Conectar mi Instagram" (inicio de sesión de Instagram,
   misma app de Meta de Ventra). Se guarda su token en `ventra_ig_stores/{storeId}` (privado).
2. **Contesta solo** (DM y comentarios), con datos reales de Ventra:
   - ¿Tenés X? ¿Cuánto sale? → busca en sus productos (precio y si hay stock; nunca dice cantidades).
   - Horarios, dirección, medios de pago, delivery → de su ficha.
   - "Quiero pedir" → link a su tienda online o a GO.
   - Lo que no sabe o un reclamo → "te contesta una persona" + aviso al celular del dueño; queda en su bandeja.
3. **Publica solo** (con un interruptor "pedirme permiso antes" o "publicar directo"):
   - **Historia por día**: ofertas/promos activas, producto destacado, "llegó X" (productos nuevos de las compras), horarios de feriado.
   - **2-3 publicaciones por semana**: afiche de promo, carrusel de "lo más vendido", producto con su foto.
   - Diseños con su logo y colores (mismas plantillas de `social/designs.js`, con la marca del comercio).
4. **Panel del dueño del comercio**: charlas, lo que publicó y lo que viene, pausar el bot.

## Decisiones del dueño (18/12)

- Precio: **$14.900/mes**, con 7 días de prueba.
- Publicar: **interruptor del dueño del comercio**; arranca pidiendo OK y se puede pasar a directo.
- Arranque: **Kiosco Paulos de piloto** como tester de la app de Meta; la revisión de Meta para todos, en paralelo.

## Estado

- **18/12 — Etapa 1 hecha** (sin publicar): bot por comercio en `firebase/functions/ig-store.js`, webhook que reparte por cuenta,
  pruebas `firebase/test/ig-store.test.cjs` (46 bien). El bot de Ventra sigue igual (248 bien).
- **CRM en el admin** (pedido del dueño): pestaña CRM en `firebase/web/admin.html` para conectar comercios, prender el bot,
  cargar lo que sabe y atender las charlas que pasa a una persona. Se va a ir ampliando.

## Etapas

1. **Multi-cuenta**: config y token por comercio; webhook que reparte por cuenta de IG; colecciones con `storeId`.
   El bot de Ventra sigue igual (sus pruebas tienen que dar bien).
2. **Cerebro del comercio**: prompt de "atención de kiosco" + herramientas de lectura (buscar producto, horarios,
   tienda/GO). Examen con preguntas típicas de kiosco.
3. **Publicaciones automáticas**: plan semanal por comercio con sus promos/productos, plantillas con su marca.
4. **Panel + conexión** en la app (PC y celular) y bandeja filtrada por comercio.
5. **Cobro**: extra `igBot` en `extras.js` (prueba 7 días, MP, se apaga solo si no paga).
6. **Paulos de piloto**, medir 2 semanas, después abrir a todos.

## Lo que hay que resolver con Meta

- Para cuentas que no son de Ventra, la app de Meta necesita **acceso avanzado** de los permisos
  `instagram_business_basic`, `_manage_messages`, `_manage_comments`, `_content_publish` → **revisión de la app**
  (videos mostrando el uso). Tarda días/semanas.
- **Para empezar con Paulos no hace falta**: se agrega su cuenta como tester de la app (como se hizo con ventra.ok).
- La cuenta de Instagram del comercio tiene que ser **profesional** (empresa o creador).

## Costos (estimado por comercio, por mes)

- Respuestas: Haiku ~US$ 0,0003 c/u → 1.000 mensajes ≈ US$ 0,30.
- Publicaciones: imágenes armadas por código (sin IA de imágenes) ≈ US$ 0; textos ≈ US$ 0,50.
- Total < US$ 2/mes por comercio. Con cualquier precio arriba de ~$5.000 ya hay ganancia.
