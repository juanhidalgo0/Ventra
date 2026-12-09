# Traspaso: modo restaurante y tickets (2026-12-06)

Para seguir en otra cuenta de Claude, en esta misma PC. Rama `rediseno-ui`. **Todo está sin commit, sin push y sin publicar.**
El historial técnico está en la memoria `ventra-pos-gastronomia.md`.

## Lo que pidió el dueño
- "Quiero armarlo y dejarlo 100% funcional para ofrecerlo a restaurantes y casas de comida".
- "Asegurate por sobre todo, que los tickets siempre se impriman bien, y las comandas, ya tuvimos problemas con la impresión".
- "Fijate si además hace falta mejorar el diseño de las impresiones".
- "Dame una muestra de cómo sale cada ticket en 58 y 80" (hecho: `docs/muestras-tickets/*.png`).

## Hecho y probado en pantalla
- Mesas abiertas, mozo desde el celular, pantalla Cocina, cuenta, cobro entero y por partes, extras en la caja, comanda de mostrador.
- Puestos MOZO y COCINA (no pueden cobrar). Función `tables`, prendida por defecto en el rubro GASTRONOMIA.
- Receta que descuenta insumos: probada por `npm run test:gastro`, no en pantalla.
- Pedidos de la tienda a la cocina (`OnlineOrdersScreen.tsx`): probado el envío al servidor, no con un pedido real.
- El recorrido de práctica de la caja ya no se abre mientras se cobra una mesa (vaciaba el ticket).
- Pruebas: `test:gastro` 45 bien, `test:http` 18 bien (en `apps/backend`); `tsc`, build de Vite y `cargo check` limpios.

## Dónde está
- Backend: `apps/backend/src/modules/gastro/`, tablas nuevas en `prisma/schema.prisma` y `src/database/prisma.service.ts`, cierre de mesa en `sales.service.ts`.
- Frontend: `apps/frontend/src/components/gastro/`; caja en `pos/gastro.tsx`, `POSScreen.tsx`, `PaymentModal.tsx`, `MobileSellScreen.tsx`, `posStore.ts`.
- Impresión: `utils/ticketPrinter.ts` (cola), `utils/thermalPaper.ts` (dibujo), `utils/escposTicket.ts`, `gastro/PrintAgent.tsx` (reintenta y avisa), `src-tauri/src/lib.rs` (control de la impresora).
- Ticket de venta: `pos/TicketReceipt.tsx`, letra en `utils/ticketLook.ts`.

## Error de impresión arreglado
Tailwind pone las imágenes en bloque y html2canvas medía mal la letra: el texto salía corrido hacia abajo, pisaba recuadros y cortaba el pie. Se corrige en `ticketToEscPos`. En 58 mm, además, se cortaba el CAE.

## Pedido desde la mesa con QR (hecho después, mismo día, sin commit ni publicar)
- Cada mesa tiene un QR: `ventra.store/<tienda>?mesa=<nombre>` (sin tildes). Configurar el salón → "QR de las mesas" arma una hoja A4 con 4 por hoja (`gastro/qrOrders.tsx`). Hace falta la tienda online publicada.
- Tienda (`firebase/tienda/index.html`): con `?mesa=` pide solo el nombre, sin teléfono ni forma de pago, y siempre guarda el pedido en la app (nunca por WhatsApp, aunque el comercio tenga "Solo WhatsApp"). Los extras viajan con su id `grupo:opción`.
- No entra solo: en el Salón aparece un aviso "Pidieron desde una mesa" con "A la mesa y cocina" o "Rechazar". También desde Pedidos online ("Pasar a la Mesa X y a la cocina"). Va a `POST /gastro/qr-order`: suma a la cuenta de la mesa (la abre si está libre), con precios del salón, y saca la comanda. Aceptarlo dos veces no duplica.
- Probado: `test:gastro` 53 bien (8 nuevas del QR); la tienda y las pantallas, con la nube simulada (página de prueba en el scratchpad, ya cerrada). Falta un pedido real con la tienda publicada.
- Tarjetas de QR en 3 estilos (Clásico, Color, Pizarra) con logo y color de la tienda; muestras en `docs/muestras-tickets/5..7-qr-mesas-*.png`.
- Desde el celular en la mesa también: "Pedir la cuenta" (elige cómo paga), "Llamar al mozo" y "Pedir algo más". Los avisos van a `ventra_stores/{id}/table_calls` (regla nueva en `firestore.rules`, probada: 37 bien en el emulador, en otro puerto porque el 8095 lo tenía otro proceso). En el Salón: "Imprimir la cuenta" (marca la mesa y sale por la impresora de la caja), "Listo" o "Voy". Solo escuchan los comercios con la función Mesas.
- Opción "Pedidos desde el QR de la mesa" en Configurar el salón (`qrAuto`): a mano (por defecto), directo si la mesa ya está abierta, o siempre directo. Lo hace el primer equipo del local con Ventra abierto (no la cocina), con el mismo bloqueo de Firestore; más de 20 cosas o pedidos de hace más de 15 min van a mano. Probado en el servidor (`test:gastro` 61 bien); la parte del navegador, solo por tipos. Si aceptar falla, el pedido vuelve al aviso (`releaseOrderLock`); antes desaparecía.
- **Alto nivel (mismo día, sin commit ni publicar):** tandas (`course`/`held` en dining_items; "Tanda" arriba de la carta; lo de una tanda posterior espera y sale con "Marchar", `POST /gastro/orders/:id/fire`; el aviso "DESPUÉS" va solo al sector que lo prepara), aviso al mozo cuando la cocina marca Listo (`useReadyAlerts`), agotados (`/gastro/sold-out`, StoreSetting `gastro-soldout`, también pausa en la tienda con `pausedIds`; lo puede marcar la cocina), reservas (tabla `table_reservations`, `/gastro/reservations`, mesa violeta 90 min antes, "Llegaron" abre la mesa, WhatsApp con wa.me) e informe `/salon/informe` (`restaurant.ts`: costo por receta, ingeniería de menú por sección, mozos, tiempos de cocina). `test:gastro` 88 bien; probado en pantalla con base de prueba (scratchpad/rest/seed.cjs). Sin probar: la pausa en la tienda online real.
- **Segunda tanda de alto nivel (2026-12-06/07, sin commit ni publicar):** plano del salón (`FloorPlan.tsx`, x/y/round/seats en las mesas de la config; alertas por cuenta pedida hace 8 min o 40 min sin pedir), pase (`PassScreen.tsx`, `/salon/pase`, usa `/gastro/kitchen` sin sector), propinas y cierre de mozos (tabla `dining_tips`, `/gastro/tips`, `/gastro/shift`, `ShiftScreen.tsx` en `/salon/cierre`), opciones obligatorias controladas también en el servidor (`send`), alérgenos (`allergens` en la config, `diet.tsx`; alergias del cliente como "ALERGIA: …" al principio de la aclaración, en rojo en la cocina), agotado por ingredientes (`autoSoldOut`, `ingredientShortage` en restaurant.ts, cache 30 s; `short`/`restock` en `/gastro/state`), carta del QR en inglés/portugués (función `ai-translate.js`, kind `translate` en ventraAi con tope 3000/mes; `/gastro/translate`; se guarda en la tienda como `menuI18n`, `menuLangs`; marcas en `dietTags`) y opinión al pedir la cuenta (`table_feedback` en Firestore con regla nueva; `reviewUrl` en la tienda; se ve en Informe). `test:gastro` 102 bien. Para publicar hace falta también: `firebase deploy --only firestore:rules`, hosting de la tienda y la función ventraAi (kind translate).
- Presupuesto: en la PC ahora sale directo por la térmica (antes abría el cuadro de Windows).

## Falta
1. Probar en una impresora térmica real. Es lo más importante.
2. Versión nueva de escritorio (la impresión automática la necesita). Se le preguntó al dueño si prepararla y no contestó todavía.
3. Al publicar: subir también la tienda (hosting) y las reglas de Firestore (table_calls) para el QR de mesa; entrada en `novedades.ts` y actualizar `firebase/functions/chat/ventra-kb.md` (líneas ~114 y ~157 dicen que no hay mesas ni comanda).
4. Muestras que no se hicieron: presupuesto y ticket con logo.

## Cuidado
- En el árbol hay cambios de otras sesiones sin commit (distribuidora, Altos Tacos, videos, demos): no mezclarlos al commitear.
- Para volver a generar las muestras, desde la raíz: `node docs/muestras-tickets/generar/muestras.mjs C:/Users/PC/Desktop/Kiosco/docs/muestras-tickets/generar` (usa Chrome; borrar después la carpeta `generar/chr`).

## Salón como inicio, igual que el mostrador (2026-12-07, sin commit)
En restaurantes (feature `tables`) el Salón reemplaza al mostrador como pantalla principal:
- Al abrir (una vez por sesión) `/pos` o `/` van a `/salon`, salvo que el usuario tenga puesto Mostrador (MainLayout, `gastro_started`).
- `/salon`, `/salon/pase`, `/salon/cierre` y `/cocina` se ven en pantalla completa, sin el menú del panel, como la caja.
- Engranaje en Salón y Cocina (`components/gastro/AdminAccess.tsx`): el dueño entra directo al panel; un empleado pone la clave del administrador (mismo `/auth/admin-unlock` que la caja) y ve todo.
- Menú del panel: el botón principal es "Salón"; en Gestión quedan "Mostrador" (/pos) y "Cocina". Con la clave puesta, el mozo/cocina ve el menú completo (antes quedaba recortado).

## Modo simple y Salón nuevo (2026-12-07, sin commit)
- El dueño: la PC la maneja siempre la misma persona. NO preguntar "¿quién atiende?" al abrir la mesa. El mozo se anota opcional en la mesa → ⋯ → "Anotar el mozo", solo si hay mozos cargados (Configurar → Equipo).
- Config nueva: `waiters`, `kitchenScreen`, `passScreen` (apagadas por defecto: Cocina y Pase no aparecen hasta prenderlas). El mozo no marca "Listo" (servidor 403) ni ve Cocina.
- SalonScreen rediseñado: barra con Nuevo pedido / Reservas / Mostrador / Más, contadores por estado que filtran, panel "Para atender" y llevar/delivery al costado. Colores en `STATE_LOOK` (FloorPlan.tsx). En el celular siempre lista.
- `test:gastro`: 112 bien.

## Modo oscuro del panel (2026-12-07, sin commit)
- `utils/panelTheme.ts`, `ThemeToggle.tsx`, capa en `index.css`. Revisadas ~38 pantallas con un control automático de contraste. Al imprimir pasa a claro solo.
- Estética aprobada por el dueño ("me encanta", 2026-12-07): barra verde #0A4434, botón lima, piso de madera y mesas con sillas (clases `.salon-*`, `.mesa-*`, `.silla` al final de index.css). La versión blanca le pareció pálida y aburrida.

## Mostrador con el estilo del Salón (2026-12-07, sin commit)
Solo con la función "mesas" activa y en PC: `POSScreen.tsx` pone `pos-resto` en `<html>` y todo el estilo está al final de `index.css`. Ticket y cobro sin cambios. Visto en claro y oscuro.

## Mesas en ventana (2026-12-07, sin commit)
En PC (1024px o más) la mesa se abre en una ventana sobre el Salón (`SalonScreen.tsx` + `asWindow` de `OrderPanel`); en el celular sigue a pantalla completa. Al dueño no le gustaron los estantes en el mostrador del kiosco: se sacaron, los demás rubros quedan lisos.

## Cobrar la mesa en el Salón (2026-12-07, sin commit)
`gastro/TableCheckout.tsx`: abre el cobro de siempre (PaymentModal en PC, CheckoutSheet en celular) encima del Salón. Sin caja abierta, lleva al mostrador a abrirla. La cuenta impresa (`prints.ts`) suma "Total con propina".

## Simplificación del Salón (2026-12-07, sin commit)
Hecho: tandas apagadas por defecto (`config.courses`, Configurar el salón → Equipo), "Mandar y cobrar", al mandar vuelve al Salón, "¿Cuántos son?" si hay cubierto, ventana del plato con la aclaración primero, sin "Consumo propio" en las mesas.
También: botón Dividir (`pos/SplitPays.tsx`, partes iguales en una sola venta con varios pagos), fin del cobro "Volver al salón" sin Hoja A5, y configuración corta con "Más opciones".
