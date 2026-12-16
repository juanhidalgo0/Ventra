# Traspaso: estilo "Horno a leña" para Dany's Pizzas

Estado al 16/12/2026. Rama `rediseno-ui`. **Publicado el 16/12/2026** (commit `4eecc34`, hosting:tienda subido y `skin: "horno"` guardado en la tienda).
Tienda: `ventra.store/danys-pizza` (doc `ventra_stores/store_b0eba996f02e41d3b961dc97f97c3f97`).

## Qué es
Estilo propio como "La ensaladera" de Puro Verde (ver `docs/traspaso-puro-verde.md`), con `cfg.skin = 'horno'`.
- **Portada:** fondo oscuro con brasas, "Pizza a la piedra" y una pizza dibujada que gira, con una porción separada. Estado del horno: "Prendemos el horno a las 19:00" o "Horno prendido · hasta 23:30" (sale de sus horarios). Botones "Pedí tu pizza" (va a PIZZAS) y "Armá tu docena · $40.000".
- **Armá tu docena:** en la ficha de cualquier promo de empanadas de un solo grupo (hasta 24) aparece una caja que se llena con cada gusto ("Te faltan 4", "¡Caja completa!"). La caja queda fija arriba de la ficha mientras se eligen los gustos y se achica al bajar. Usa sus promos cargadas en Ventra (docena $40.000, media docena $21.000): no inventa precios. Probado: 12 gustos, el pedido queda en $40.000 (12 x $3.500 = $42.000 − $2.000).
- **Botón que avanza:** en la caja de empanadas y en la mitad y mitad, el botón de abajo dice cuánto falta ("Elegí 5 más · 7/12") con una barra que se llena; al completar se pinta entero, rebota y vibra.
- **Caja incompleta:** no hace falta completar la docena. Con 7 elegidas el botón dice "Agregar 7 sueltas · $24.500" y se agregan a precio suelto; abajo de la caja: "Completá 12 para el precio de promo, o agregalas sueltas". Si después suman más empanadas en el carrito, el descuento de la promo se aplica solo (lo calcula el carrito).
- **Tocar para sacar:** tocar una empanada de la caja la saca; la otra mitad de la pizza se saca tocándola o con la ×.
- **La caja no se pierde:** la caja a medio armar se guarda en el celular (un día). Si cierran la ficha o la página y vuelven, está como la dejaron ("Te guardamos la caja como la dejaste"). Se borra al agregarla al pedido.
- **Categorías:** pizzas primero, después empanadas y fainá.
- **¿Con fainá?:** al sumar una pizza, si el pedido no tiene fainá, aparece una barra arriba de "Ver pedido" con "Sumar" (porción $1.000). Se va sola a los 8 segundos.
- **De la casa:** tarjetas grandes con foto para la Piedrita (especial) y la Fugazzeta rellena, arriba de las categorías. Se pueden elegir otras con `cfg.horno.destacados = [ids]`.
- **¿Lo de siempre?:** al mandar un pedido se guarda en ese celular; en la próxima visita aparece arriba "¿Lo de siempre? 1 Muzzarela/Napolitana chica + 1 fainá + media docena" y "Pedir" lo arma entero, a los precios de hoy.
- **Mitad y mitad dibujada:** la mitad y mitad ya estaba prendida en sus 26 pizzas (se cobra el promedio redondeado a $1.000 para arriba). Ahora la ficha muestra la pizza partida con la foto de cada gusto. Queda fija arriba mientras se elige la otra mitad y se achica al bajar, como la caja de empanadas.
- **Pantalla de carga:** fondo oscuro, una pizza que gira y se corta, "Calentando el horno…" (desde la segunda visita).
- Mantiene su logo, su color fucsia y el resto de la tienda.

## Archivos
- `firebase/tienda/horno.js`: el estilo completo (portada, caja, orden de categorías).
- `firebase/tienda/index.html`: `loadSkin` acepta `horno`; enganches opcionales del estilo `promoTop` (ficha de promo), `pdTop` (ficha de producto), `listTop` (arriba de la lista), `afterAdd` (al sumar desde la ficha) y `onOrder` (al mandar el pedido); pantalla de carga `#splash.horno`.
- `tools/preview/tiendas-vivas.js`: `danys-pizza` con `skin: 'horno'` → `http://localhost:5247/danys-pizza`.

## Publicar, prender y sacar
- Subir la página: desde `firebase/`, `firebase deploy --only hosting:tienda --project ventra-9cba5`.
- Prender o sacar el estilo (desde `firebase/functions`): `node scripts/estilo-danys.js --aplicar` / `--sacar`. Sin opciones muestra cómo está. Sacarlo vuelve al diseño común al instante, sin tocar productos ni precios.
- Tarda 10 a 20 minutos en verse en ventra.store (caché de la función `storePage`).

## Ideas que quedaron
- Fotos: faltan las de bebidas, postres, fainá y varias pizzas y empanadas.
