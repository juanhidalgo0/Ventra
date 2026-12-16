# Traspaso: tienda de Puro Verde ("La ensaladera") y diseño común de tiendas

Estado al 16/12/2026. Rama `rediseno-ui`. **Nada de esto tiene commit.** El árbol tiene muchos cambios de otras tareas: commitear solo los archivos de abajo.

## Qué pidió el dueño
1. Todas las tiendas con el mismo diseño que Dany's, salvo lo propio de cada una.
2. Puro Verde con un estilo propio y original. Eligió **"La ensaladera"** entre 3 ideas (`docs/puroverde-fotos/ideas-estilo.png`).

## Qué está EN VIVO
- Diseño común ("modo carta") en todas las tiendas, publicado el 16/12 (`hosting:tienda`).
- Puro Verde (`ventra.store/puroverde`) con la versión intermedia: hojas, verde #2F5D34 y portada nueva.

## Qué está HECHO y SIN PUBLICAR: La ensaladera
- Portada con bowl gigante, "Armala como vos quieras" y botón para armar la ensalada.
- Tarjetas de colores con los bowls recortados; ensaladas primero.
- "Armá tu ensalada": un bowl dibujado que se llena con cada ingrediente; precio al día.
- Aviso "Te quedan X min para pedir" en las últimas 3 horas antes del cierre.
- Probado en vista previa, celular y PC: armar, agregar al pedido y ver el carrito. No se envió ningún pedido. Dany's sigue igual.

## Cambio del 16/12 a la tarde (también sin publicar)
- El dueño no quiso la portada del bowl gigante (fea y pixelada) ni el verde oscuro con amarillo.
- Portada nueva clara: crema y verde salvia, 3 bowls recortados (23, 04 y 10) sobre manchas de color durazno, manteca y salvia. Cada bowl abre su producto. El botón es verde con letras blancas.
- Barra de arriba y armador de ensalada también en claro. `portada-bowl.webp` ya no se usa (campo `ensaladera.hero` en vez de `heroUrl`).
- La vista previa acepta otro puerto: `PORT=5247 node tools/preview/tiendas-vivas.js`.

## Armá tu sándwich (16/12, sin publicar)
- Ella había creado el producto "Arma tú sandwich" ($10.000, id 48e249bb…) pero sin ingredientes.
- Ingredientes propuestos en `docs/puroverde-fotos/sandwich-grupos.json` (Pan, Proteína, Queso, Vegetales; el aderezo es su grupo "Agregale aderezo"). El script los suma una sola vez (si ya existe `s-pan` no los toca), así ella los corrige desde el panel: Tienda online → "Extras y agregados".
- En la ficha se dibuja un sándwich que se apila. En la portada: botón de ensalada y "o armá tu sándwich".
- Prender/apagar: mostrar u ocultar el producto en la tienda online desde el panel. Si se oculta, la portada se acomoda sola (si no hay ninguno de los dos, dice "Ensaladas, bowls y más").
- Arreglado: los pasos de arriba del armador (Base, Proteína…) se cortaban y no se podía llegar a todos; ahora entran todos y se marca en qué parte estás.

## Ajustes del 16/12 (sin publicar)
- Portada: dos botones parejos, "Armá tu Ensalada" (verde) y "Armá tu Sándwich" (naranja). Si hay uno solo, un botón ancho.
- La tarjeta del sándwich en la lista lleva borde naranja y la etiqueta "Armalo a tu gusto".
- La sección "Armá tu ensalada" (un solo producto con el mismo nombre) ya no se muestra: está en la portada.
- Horario: un solo aviso "Cierra 13:30 · te quedan X" en las últimas 3 horas (esconde el "Abierto"), y la fila baja de renglón.

## Publicado el 16/12 (tarde)
- `hosting:tienda` publicado con La ensaladera, el sándwich y los ajustes. `estilo-puro-verde.js --aplicar` corrido: skin = ensaladera, 15 recortes, grupos del sándwich cargados (s-pan, s-prote, s-queso, s-vege).
- Para volver atrás: `node scripts/estilo-puro-verde.js --sacar` (los ingredientes del sándwich quedan; se pueden apagar desde el panel).
- ventra.store sirve la página desde la función `storePage`, que guarda su propia copia de index.html (5 min) más 5 min de caché: tarda en verse.

## Pantalla de carga nueva (publicada el 16/12)
- Todas las tiendas: en vez del logo que late, la forma de la tienda (barra con logo y nombre, portada, categorías y tarjetas en gris con brillo). Aparece solo si la carga tarda más de 350 ms; si aparece, queda al menos 700 ms.
- Tiendas con `skin = 'ensaladera'` (la última visita lo deja guardado): fondo crema y un bowl que se llena, con el nombre y "Preparando la carta…".
- Solo cambia `firebase/tienda/index.html`. Copia de antes en el scratchpad de la sesión (no en el repo).

## Prender y apagar los armadores (16/12)
- Un armador (ensalada o sándwich) está prendido si su producto está en la tienda y tiene al menos un grupo de ingredientes propio (asignado a ese producto) con "Se ofrece en la tienda" tildado. Apagado, el producto no se muestra y la portada queda con un solo botón.
- El dueño pidió dejar el sándwich APAGADO: que ellas lo prendan desde el panel → Extras y agregados → tildar "Se ofrece en la tienda" en Pan, Proteína, Queso y Vegetales.
- Por script: `node scripts/estilo-puro-verde.js --sandwich-off` / `--sandwich-on`.
- `loadSkin` pasó a `?v=2`.

## Falta
1. **OK del dueño para publicar** (se le preguntó y todavía no contestó).
2. Publicar, en este orden:
   - desde `firebase/`: `firebase deploy --only hosting:tienda --project ventra-9cba5`
   - desde `firebase/functions/`: `node scripts/estilo-puro-verde.js --aplicar` (para volver a las hojas: `--sacar`)
   - Tarda unos 10 minutos en verse. Después, mirar `ventra.store/puroverde` y otra tienda.
3. Commit, si el dueño lo pide.
4. Pedirle a Antonella fotos de pastas, bowls sin culpa, pizzetas y planes (hoy repiten la misma) y una del bowl de portada en buena calidad.
5. Ideas mencionadas y no hechas: filtros (pollo, veggie, sin TACC), planes semanales con los días marcados, sticker redondo como sello.

## Archivos
- `firebase/tienda/index.html`: modo carta para todas, `loadSkin`, `cutOf` y enganches de `S.skin`.
- `firebase/tienda/ensaladera.js`: el estilo completo. Se carga solo con `cfg.skin = 'ensaladera'`; si no baja, queda el diseño común. Si se cambia una vez publicado, subir el `?v=1` en `loadSkin`.
- `firebase/functions/scripts/estilo-puro-verde.js`: sube los recortes y prende el estilo.
- `docs/puroverde-fotos/`: portada, ideas y `recortes/`.
- `tools/preview/tiendas-vivas.js` y `.claude/launch.json` (`tiendas-vivas`): vista previa con datos reales en `http://localhost:5246/puroverde` (`?hoy=1` la muestra sin los campos de prueba). Sirve para cualquier tienda; los pedidos están bloqueados.

## Frase para arrancar en la otra cuenta
> Leé docs/traspaso-puro-verde.md y seguí desde ahí.
