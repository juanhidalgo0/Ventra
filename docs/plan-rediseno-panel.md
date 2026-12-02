# Plan: rediseño del panel de Ventra

Armado el 2026-12-02. Objetivo: que todo el panel se vea "de una sola mano", al nivel de un SaaS de primera, **sin cambiar de lugar nada** y **sin tocar el estilo de la caja** (los cajeros la conocen de memoria). La app tiene que seguir siendo liviana en cualquier PC.

Rama de trabajo: `rediseno-ui`. Nunca se mezcla en `main` sin preguntarle al dueño.

---

## 0. Reglas que no se negocian

- **Calendario.** No se publica nada grande entre el **20 de diciembre y el 2 de enero**: el 24, 25, 31 y 1 el kiosco trabaja como nunca. Antes del 20 sale solo lo chico y probado; el rediseño grande sale en enero.
- **La caja no cambia de estilo.** Si algún día se moderniza, va detrás de un interruptor por PC, apagado, y se prueba una semana en Kiosco Paulos.
- **Liviana en cualquier PC:** solo animaciones de opacidad y movimiento (80–180 ms), nada que corra todo el tiempo, sin desenfoques, gráficos sin animación en la PC.
- **Nada cambia de lugar ni de atajo.** Se cambia cómo se ve, no dónde está.
- **Colores de la cabecera de la caja** (Caja, Ctas. Ctes., Historial, Gastos, Proveedores) se quedan como están.
- **Novedades por versión:** cada publicación lleva su entrada en `novedades.ts`, que se le muestra al dueño antes de publicar.

---

## 1. Lo que ya está hecho (commits del 2026-12-02 en `rediseno-ui`)

| Commit | Qué |
|---|---|
| `769e2e2` | Lateral verde oscuro y tarjeta del plan arriba de Configuración |
| `3152ca2` | Dashboard: días en hora del comercio, comparación con el período anterior, medios de pago, listas de 5, gráfico con 4 vistas (Por día, Acumulado, Por hora, Medios de pago) y $/Tickets |
| `cf0abd4` | Encabezado y tablas iguales en Productos e Historial de ventas (`tbl` y `Pill` en `ui/Page.tsx`) |
| `c5c731e` | Navidad sin gasto en la caja (luces y gorrito con CSS, todo se actualiza una vez a la medianoche) y "Tu año en Ventra" solo del 2 al 31 de enero |
| `002ded9` | Monedas al cobrar en todas las PCs, con interruptor "Animaciones de la caja" (prendido) |

Maquetas de referencia: `docs/propuesta-diseno/` (`caja-v2.png` y `admin-v2.png` son las aprobadas como dirección: el diseño actual pulido, con el lateral de color).

---

## 2. Decisión pendiente: el pulido de noviembre

En noviembre se hizo un pulido visual de toda la app en la rama **`claude/hungry-archimedes-54240b`** (16 commits, etapas 0 a 6, último `41ce848`) que **nunca se mezcló** con `rediseno-ui`. Trae justo lo que falta para este plan:

- Piezas comunes completas en `components/ui`: Button, Field/Input/Select, **Modal** (Esc cierra, Enter confirma), Table, StatusChip, EmptyState con dibujos, Skeleton y avisos con Deshacer.
- Pantalla de muestra (`muestra.html`) con todas las piezas en claro y oscuro.
- Pantallas del panel pasadas a esas piezas (Dashboard, Productos, Historial, Ctas. ctes., Gastos, Control de caja, Reportes, Proveedores, Compras, Configuración, Promos, Agenda…).
- App del celular alineada con la PC.
- El pulido chico de la caja (precio 22 px, línea recién agregada, vuelto grande), que el dueño ya aprobó sin interruptor.
- Letra grande (zoom de la app de escritorio).

**Mezclarla hoy da conflictos en 17 archivos**, entre ellos Dashboard, Productos, Historial, la caja, Configuración e `index.css`: las dos ramas tocaron las mismas pantallas por separado.

Opciones:

1. **Mezclarla y resolver a mano (recomendado).** Se toma la base de piezas de noviembre y, en Dashboard, Productos e Historial, se deja lo de diciembre (comparación, gráfico, pastillas) pasado a esas piezas. Es el camino más largo al principio, pero después cada pantalla se termina rápido.
2. **Quedarse solo con lo de diciembre** y rehacer las piezas comunes desde cero. Se pierde trabajo ya hecho y aprobado.
3. **Rescatar a mano solo algunas piezas** (por ejemplo el Modal y el Skeleton) sin mezclar la rama.

> **Resuelto el 2026-12-02:** se eligió la opción 1. Merge `1560ac0` en `rediseno-ui` (punto de vuelta: tag `antes-de-juntar-noviembre`). La "Letra grande" de noviembre se descartó porque ya existe "Tamaño de la letra" en Configuración.

---

## 3. Etapas

Cada etapa: un commit (o pocos) por tema, revisión en la vista previa con datos de prueba, capturas **antes / después** de cada pantalla para aprobar, y prueba con **modo rendimiento** prendido para que no se ponga más pesada.

### Etapa 1 — Base común
- Resolver la sección 2.
- Un solo juego de piezas en `components/ui` (lo de noviembre + `tbl`, `Pill`, `PageHeader` y `StatCard` de diciembre, sin duplicados).
- Pantalla de muestra al día.
- **Listo cuando:** la muestra tiene todas las piezas y Dashboard, Productos e Historial las usan sin estilos sueltos.
- **Hecho el 2026-12-02.** Una sola versión de cada pieza: `EmptyState` con dibujo (`ui/EmptyState`), chips de `ui/StatusChip` (sumó los tonos azul y violeta para medios de pago), tablas de `ui/Table` (con `tbl` para las armadas a mano) y `ui.*` de Page sale de Button y Field. Se borraron el `EmptyState` viejo, `Pill` y el `tbl` de Page. La muestra (`/muestra.html`) suma tarjetas, paneles y los chips de pago y stock.

### Etapa 2 — Pantallas del panel por grupos
Mismo encabezado, misma tabla, mismos estados vacíos y de carga en cada una:
1. Clientes y Cuentas corrientes.
2. Proveedores y Compras.
3. Gastos, Control de caja y Tesorería.
4. Reportes y División de ganancias.
5. Configuración (respetando las 11 secciones y los interruptores que se guardan solos).
6. Tienda online, Agenda, Encargos, Presupuestos y Promos.
7. Distribuidora (Preventa, Reparto, Informes) y Nutrición.
- **Listo cuando:** ninguna pantalla del panel arma su propio encabezado ni su propia tabla.

### Etapa 3 — Ventanas y formularios
- Todas las ventanas con la misma pieza Modal: título arriba, botones abajo a la derecha, Esc cierra.
- Formularios: etiqueta arriba, error justo debajo, botón principal siempre en el mismo lugar.
- Avisos de "Guardado" / error iguales en toda la app.
- **No incluye** las ventanas de la caja (cobro, abrir/cerrar turno), que quedan como están.

### Etapa 4 — Lateral y detalles
- El nombre del comercio arriba del lateral, en lugar de "Sistema de ventas"; con varios comercios, el selector ahí mismo.
- Cargas con esqueleto en lugar de ruedita en las pantallas que faltan.
- Arreglos chicos encontrados en el camino (por ejemplo, el botón "Bajo Stock" de Productos hoy no hace nada).

### Etapa 5 — Celular del dueño
- El mismo verde del lateral y las mismas pastillas, para que la app del celular y el panel se sientan el mismo producto.

### Etapa 6 — (Opcional) la caja
- Solo si el dueño lo pide: detrás de un interruptor por PC, apagado, y una semana de prueba en Paulos.

---

## 4. Cómo se publica

1. **Antes del 20 de diciembre:** una versión chica con lo ya probado que cuida las fiestas: navidad sin gasto, monedas en todas las PCs, "Tu año" en enero. El resto de lo de diciembre (lateral, dashboard, tablas) puede ir o esperar: lo decide el dueño.
2. **Del 20/12 al 2/1:** no se publica nada.
3. **Desde enero:** una versión por etapa, cada una con su entrada en `novedades.ts`, primero en Paulos y después para todos.

## 5. Pruebas por etapa

- Vista previa local con base de prueba (nunca con la nube real; ver la nota de "vista previa sin nube").
- Capturas antes / después de cada pantalla tocada, a 1366×768.
- Modo rendimiento prendido y una PC lenta si se puede.
- Que compile (`tsc`) y que el backend arranque si se tocó.
- Una venta completa en la caja de prueba al terminar cada etapa, aunque la etapa no toque la caja.
