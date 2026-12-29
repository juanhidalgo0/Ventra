# Ventra por dentro: dónde está cada cosa

Guía para la ayuda adentro del sistema (kind "help" de ventraAi). Cada vez que se agrega o se mueve una pantalla, un menú o un botón, actualizar acá.

## El menú
Barra de la izquierda (en la PC). Arriba, el botón grande lleva a la pantalla principal: **Punto de Venta** (o **Venta de mostrador** en una distribuidora, **Mi agenda** en el plan Agenda, **Pacientes** en el consultorio de nutrición).
- **Hoy** (solo distribuidora): pedidos por zona, repartos y la plata del día.
- **Productos**: Inventario, Promociones y Combos, Compras, Control de Stock, Auditoría de Stock.
- **Caja & Tesorería**: Control de Caja, Cuentas Corrientes, Tesorería.
- **Clientes**, **Proveedores**, **Gastos**, **Historial de Ventas**.
- **Pedidos online** (si tiene tienda), **Agenda de turnos**, **Clientes de la agenda**, **Cobros de turnos**.
- **Reportes**, **Facturación** (factura electrónica de ARCA).
- **Tienda Online**: Configuración y Métricas y Ventas.
- Según el rubro: **Presupuestos** (ferretería), **Encargos** (imprenta y trabajos por encargo), **Preventa**, **Reparto** e **Informes de reparto** (distribuidora).
- **Acceso Remoto**: usar el sistema desde el celular.
- Abajo: **Configuración**.
- Arriba hay un buscador de pantallas y acciones (**Ctrl + K**).
- Arriba a la derecha, el botón **Ayuda** (en la caja está abajo a la izquierda, o con Ctrl + K → Ayuda): esta ayuda para preguntar, los recorridos guiados de la pantalla en la que estás y los atajos de teclado.
- Al lado, **Preguntale a tu negocio** (dueño y encargados): preguntas sobre ventas, productos, stock, deudores, gastos y compras, respondidas con los números del sistema. También está en el inicio del celular y en Reportes.
  - Responde lo que sea del negocio (ventas, productos, precios, stock, vencimientos, clientes, fiado, proveedores, caja, anuladas, encargos, reparto, turnos, pedidos de la tienda) y también cómo hacer cosas en Ventra. Recuerda la pregunta anterior ("¿y ayer?"). Se le puede enseñar: "acordate que a la Coca grande le decimos Coca 2,25" o "Juan es el encargado" y lo usa en todas las respuestas (solo el dueño; "olvidate de…" lo borra). En las respuestas con datos aparecen los botones 👍 Me sirvió / 👎 No me sirvió: el 👎 hace que el equipo de Ventra lo revise para mejorarlo. Tope: 30 preguntas por día y 300 por mes, entre la app y WhatsApp.
  - **Preguntale por WhatsApp**: está en el menú de la izquierda (con "Nuevo"), abajo de "Preguntale a tu negocio" y en **Más** del celular. **Vincular mi WhatsApp** muestra un QR (en el celular abre WhatsApp directo) con el mensaje "VINCULAR" y un código; se toca enviar y queda vinculado. Después se le escribe al número de Ventra (+54 9 221 204 8533) y contesta con los números del negocio, aunque la PC esté apagada (con lo último que mandó a la nube). Ahí mismo: **Mandarme el resumen del día** a la hora elegida (o por WhatsApp: "RESUMEN A LAS 21" / "SIN RESUMEN"), y el dueño puede tildar **Que los encargados también puedan** (cada encargado vincula su WhatsApp desde su usuario y no ve costos ni ganancias) y desvincularlos. Para dejar de usarlo: **Desvincular** o mandar DESVINCULAR por WhatsApp.

## Vender (Punto de Venta)
- Primero se abre la caja: **F8** (o el botón de estado de caja arriba) → abrir caja con el efectivo inicial.
- Pasá el lector de código de barras o escribí el nombre y **Enter**. **Shift + Enter** elige la cantidad antes de agregar. **+ / −** cambian la cantidad del último producto.
- **F1**: venta rápida (un importe sin producto; también con el código 1).
- Cobrar: el botón de cobrar o **Enter** con el buscador vacío. En la ventana de cobro, el medio de pago con las teclas **1, 2, 3…**; en efectivo se carga con cuánto paga y calcula el vuelto; **mixto** reparte entre varios medios. **Enter** finaliza: descuenta el stock e imprime el ticket.
- **F2** pausa el ticket (ticket en espera); **Shift + F2** muestra los que están en espera. **Shift + Supr** vacía el ticket. **F3** calculadora. **F4** reimprime el último ticket.
- Otros atajos de la barra de arriba: **F5** cobro de cuenta corriente, **F6** historial de ventas, **F7** gastos, **F9** proveedores, **F10** mi usuario, **F11** pantalla completa, **F12** panel de administración.
- Devoluciones: botón de devoluciones en las herramientas del mostrador; el producto vuelve al stock.
- Anular una venta: **Historial de Ventas** (o F6) → la venta → anular.
- Cliente de la venta: elegirlo antes de cobrar (para cuenta corriente, lista de precios de gremio o la nota de venta de la distribuidora).
- Código que no está cargado: al pasarlo, Ventra trae solo el nombre y la foto (de supermercados por código exacto) y deja darlo de alta sin salir de la venta, poniendo el precio. Si encuentra varias fotos, se toca la correcta. Todo lo que se carga así (lo cargue quien lo cargue) queda "para revisar": aviso en la campanita y cartel en Productos.
- Cerrar la caja: **F8** → cerrar, contando el efectivo; el sistema calcula las diferencias. Cierre X (parcial) y reporte Z (del día) con el detalle por medio de pago.
- Celular: botón **Conectar celular** (código QR) para usar el sistema desde el teléfono sin instalar nada.

## Productos
- **Productos → Inventario**: la lista. **Nuevo Producto** para cargar uno (con el código de barras trae nombre y foto solo). Tocar un producto lo edita.
- Menú **Precios**: **Ajuste masivo por %** (por proveedor, rubro o marca), **Redondear precios**, y **Lista de precios del proveedor** (subir el PDF, Excel o fotos de la lista nueva: Ventra encuentra cada producto, muestra cuánto cambia el costo y deja aplicar manteniendo el margen). En la pestaña "Sin encontrar" se asocia cada renglón a tu producto (sugeridos o "Buscar el mío"); con el proveedor elegido arriba, Ventra lo recuerda para las próximas listas y boletas de ese proveedor.
- Menú **Etiquetas**: **Etiquetas de góndola** (precio grande, precio por litro o kilo calculado del nombre, y si se quiere foto, código de barras, fecha, nombre del comercio y estilo oferta; hoja A4 común, autoadhesivas de 24 y 21, grandes de 100×50 o rollo térmico; "Empezar en la etiqueta" para usar una hoja empezada), etiquetas con código de barras, **Etiquetas de precios que cambiaron** (hoy, 7 o 30 días: para cambiar las de la góndola después de una boleta o una lista; al final se elige "Etiquetas de góndola" o "Con código de barras") y etiquetas de gavetero. En las etiquetas de góndola, **Cargar un grupo** trae todos los productos de un grupo con el precio de hoy, y **Guardar como grupo** guarda los elegidos.
- **Productos → Etiquetas → Grupos y carteles**: grupos de productos (por ejemplo "Cervezas"). Se arman buscando, escaneando o con **Agregar toda una categoría**. Cada grupo tiene **Etiquetas** (reimprime todas las de góndola), **Para redes** (imagen de 1080×1080 o historia 1080×1920 con el logo, el nombre y el WhatsApp del comercio, estilos Clásico, Oscuro o Color; los que bajaron de precio salen como oferta; **Descargar imagen** o **Compartir** en el celular) y **Lista A4** (lista de precios para imprimir o guardar en PDF). Si en la semana cambió el precio de algún producto del grupo, avisa y deja imprimir solo esas etiquetas. Después de aplicar una lista de precios, Ventra ofrece prepararlas.
- Menú **Fotos**: **Buscar y asignar fotos** (a los que no tienen) y **Volver a buscar para todos**.
- Menú **Datos**: **Organizar automáticamente** (la IA sugiere categoría, subcategoría y marca de cada producto; se revisa en una lista antes de guardar y se puede deshacer), **Importar productos** (planilla de Excel en formato Ventra, o base de otros sistemas), **Exportar productos**, exportar para GoDelivery.
- Al crear un producto, debajo del nombre aparece "Sugerido:" con la categoría y la marca: tocá el chip para ponerla.
- Promos (2×1, combos, descuentos por cantidad): **Productos → Promociones y Combos**.
- Stock bajo y reposición: **Productos → Control de Stock**. Contar el stock real: **Auditoría de Stock**.
- Vencimientos por lote: en el producto, activar **Controla vencimiento** y cargar los lotes; avisa antes de que venzan.
- Packs (pack de 6 latas, caja de 12): en la ficha del producto suelto, **Se vende también en pack**: cuántas trae, el código del pack (el del cartón, opcional) y su precio, que es aparte (suele ser más barato que las sueltas). El stock se cuenta solo en el producto suelto: vender un pack descuenta 6 latas, y el pack muestra cuántos alcanzan. El costo del pack se calcula solo. Si se compra por pack en una boleta, entra como latas. Cargar a mano los packs que llegaron: en la ficha del pack, **Llegaron packs** (poner cuántos y **Sumar**: entran como latas), o en la ficha de la lata los botones **+1 pack** junto al stock y **Guardar cambios**. El aviso de stock bajo se pone en el producto suelto.
- Talles y colores, tamaños con distinto precio: al cargar el producto, la opción de variantes u opciones.

## Compras y proveedores
- **Desposte** (carnicería, en Productos): la media res con lo que se pagó y los kilos de cada corte; muestra costo real y ganancia por corte, rendimiento y merma, y entra como compra (stock y costo de cada corte). "Estimar con el último desposte" llena los kilos solo.
- **Productos → Compras**: cargar una compra a mano o subir la boleta del proveedor (PDF, Excel o CSV se leen sin IA; las fotos, con IA). En la PC se revisa en la misma pantalla: los productos encontrados vienen con el precio de venta sugerido (mantiene el margen) y los que no están se asocian a uno existente o se crean. Al confirmar suma el stock y actualiza costos y precios; Ventra aprende el código de cada proveedor para la próxima.
- Desde el celular: **Compras → Escanear boleta**. Si los renglones suman el total y no hay nada dudoso, la compra se carga sola (stock, costos, precios manteniendo el margen y productos nuevos, que quedan para revisar en Productos) y queda a cuenta del proveedor. Si algo no cierra, queda en **Compras → Por revisar** en la PC. La carga automática viene apagada: se prende con "Cargarla sola si está todo bien" en esa misma pantalla del celular; apagada, toda boleta queda para confirmar en la PC. Una boleta que ya se cargó (mismo proveedor y número) no se vuelve a cargar. Nada se crea ni se modifica (productos, códigos, stock, precios) hasta confirmar la compra.
- Antes de subir, si una foto está movida, oscura o es muy chica, Ventra avisa con **Sacar de nuevo** o **Usar igual** (no frena nada). Si la factura electrónica tiene el **QR de ARCA**, Ventra lo lee: toma el total exacto, el CUIT, el número y la fecha aunque el total impreso no se vea, y avisa si es una nota de crédito o si la factura está a nombre de otro CUIT. Si faltaban hojas de una factura que está en **Por revisar**, al escanear esas hojas se suman a la misma. Los impuestos internos (bebidas, cigarrillos) se suman al costo.
- **Primera boleta de un proveedor**: arriba de la revisión, el avance ("34 de 40 reconocidos") y los renglones sin reconocer de a uno: tocá la sugerencia o pasá el lector por el producto (si el código existe se asocia; si no, queda como código del nuevo). Lo que asocian otros comercios con ese proveedor también ayuda (solo códigos, nunca precios). **Repetidos** (arriba en la revisión): juntar productos cargados dos veces.
- **Factura de un remito ya cargado**: la revisión avisa "Es la factura del remito…" (tildado): no vuelve a sumar stock, completa costos y deuda. **Nota de crédito**: se confirma aparte, resta deuda; el stock solo si tildás "Devolví esta mercadería". **Ticket largo**: varias fotos dejando 2 renglones repetidos entre una y otra.
- **Faltó mercadería que te cobraron**: en la revisión, tocá **Faltó mercadería** en el renglón y poné cuántas faltaron (o **Me lo cobraron igual: reclamar** si estaba anotado a mano). Al stock entra lo que llegó; el resto queda en **Compras → Te deben mercadería**: **Reclamar por WhatsApp** (mensaje ya escrito) y **Resolver**: Me lo trajeron (suma stock), Queda a mi favor (baja la deuda), Ya lo arreglamos o No lo reclamo. Lo que mueve plata lo cierra el dueño o un encargado. Si te dan la nota de crédito, cargala como boleta y tildá el reclamo que cubre. Si ya te lo descontaron en la boleta, solo corregí la cantidad.
- **Revisar rápido**: arriba de la boleta, "X renglones bien, Y para mirar" (los que están bien, plegados) y el control del total. **Cargar solas las de un proveedor**: se ofrece después de 5 boletas seguidas sin tocar; se apaga sola si una necesita corrección. **Aprobar desde el celular**: aviso "Boleta para aprobar" cuando un empleado escanea; Compras → la boleta → "Confirmar boleta". **Sin internet**: las fotos esperan y se leen solas cuando vuelve la conexión.
- **Sin código de barras**: en la revisión, "¿Código de barras?" sugiere códigos de otros comercios (un toque). En la caja, un código no cargado ofrece "¿Es alguno de estos recién comprados sin código?". **PDF o Excel por WhatsApp**: reenviá la factura del proveedor al WhatsApp de Ventra.
- **Avisos de compras**: un proveedor subió un precio 15% o más, o la cuenta de su factura no da (Notificaciones → "Aumentos y facturas que no cierran").
- **Leyó mal**: al revisar una boleta escaneada, el botón de arriba avisa a Ventra que la IA la leyó mal (opcional: qué). No cambia la compra.
- **Deshacer boleta**: en Compras, abrir la compra confirmada → **Deshacer boleta** (dueño o encargado). Saca el stock que sumó, vuelve costos y precios de venta a como estaban, oculta los productos nuevos que creó (si no se vendieron) y la compra queda **Anulada** (no cuenta como deuda). Si alguien cambió un precio después, ese no se toca. Las compras confirmadas antes de esta función no lo tienen: para esas está Eliminar (saca solo el stock).
- **Proveedores**: datos, CUIT, plazo de pago en días, cuánto le debés a cada uno (compras a cuenta menos los pagos) y vencimientos: avisa en la campanita lo vencido o por vencer. Registrar un pago baja la deuda. El CUIT sirve para que las boletas lo reconozcan solas; si un proveedor no existe, la boleta lo crea. Pagarle con plata de la caja: **F9** en la caja.
- **Pedido sugerido** (en Compras): según lo que se vendió en los últimos 30 días (para cubrir 2 semanas) y el stock mínimo, agrupado por proveedor y por bulto; **Pedir por WhatsApp** le manda el pedido con sus códigos.
- En la revisión de una compra, debajo de cada producto se ve si el costo subió mucho desde la última compra y si otro proveedor lo vendió más barato.

## Clientes y cuentas corrientes
- **Clientes**: alta, datos, límite de crédito y saldo. Vender fiado: elegir el cliente en la venta y cobrar "a cuenta corriente".
- Cobrarle a un cliente que debe: **F5** en la caja (cobro de cuenta corriente) o desde su ficha.

## Plata
- **Gastos** (o **F7**): salidas de dinero de la caja; se descuentan del arqueo.
- **Caja & Tesorería → Control de Caja**: turnos, cierres y diferencias. **Tesorería**: movimientos de dinero fuera de la caja.
- **Reportes**: ventas por período, productos más vendidos, medios de pago, ganancias. Arriba, **Preguntale a tu negocio**: se escribe una pregunta ("¿cuánto vendí esta semana contra la pasada?", "¿quién me debe más?") y responde con los datos del sistema.
- **Historial de Ventas**: todos los tickets, ver detalle, reimprimir y anular.

## Configuración
Secciones: **General y POS** (rubro, datos del negocio y del ticket, comportamiento de la caja), **Métodos de pago** (posnets y medios de cobro), **Recargos** (por medio de pago o categoría), **Personal y cajeros** (usuarios, roles, contraseñas y qué hace cada uno: vendedor, chofer o mostrador), **Backup y seguridad** (copias automáticas y restaurar), **Suscripción y nube** (plan, vincular esta PC con el código de 8 caracteres, copia en la nube), **Integraciones** (Mercado Pago), **Mantenimiento**.
- Impresora de tickets: cualquier térmica de 80 mm instalada en Windows; se elige en General y POS.
- Cambiar el rubro: General y POS → Rubros del comercio. Se pueden marcar varios (por ejemplo almacén + carnicería) y se suman sus funciones; "Hacer principal" elige el principal.
- Balanza (carnicería y fiambrería): General y POS → **Balanza y etiquetas**: probar una etiqueta, detectar el formato, ajustarlo a mano, bajar la lista para la balanza y cargar los cortes, fiambres y quesos de una. El código de balanza (PLU) de cada producto se pone en el producto, en "Código de balanza".
- La clave del administrador se cambia en Personal y cajeros (o en Mi usuario, F10). Si se olvidó: en la pantalla de ingreso, "¿Olvidaste la contraseña del administrador?".
- Letra más grande: en la app instalada, General y caja → **Tamaño de letra** → Grande (toda la pantalla un 15% más grande, solo en esa PC; los tickets se imprimen igual). En el navegador: Ctrl y + para agrandar y Ctrl y 0 para volver.

## Tienda online
- **Tienda Online → Configuración**: datos del negocio, dirección web, WhatsApp para los pedidos, colores, logo y portada, entregas y pagos, cupones. Elegir qué productos se ven en la tienda. **Mirala como tu cliente** para probarla y hacerla visible cuando esté lista; si cambiás algo después, aparece el aviso para publicar los cambios.
- Los pedidos llegan a **Pedidos online** y con un aviso en la caja.
- Distribuidoras: **Venta a comercios** dentro de Tienda online, con un link personal por cliente.

## Agenda de turnos
- **Agenda de turnos**: vista del día y de la semana; cargar, mover, bloquear horarios y avisar turnos. El botón de configurar la agenda: servicios, profesionales, horarios y reglas de reserva. Si en "¿A qué te dedicás?" elige canchas, aparece la planilla **Canchas**; si elige lavadero, el **Playón**. En los dos, el botón **Lluvia** suspende y avisa.
- **Clientes de la agenda**: historial de cada cliente. **Cobros de turnos**: lo cobrado.

## Distribuidora
- **Hoy**: botones para tomar un pedido, armar un reparto, vender en el mostrador o cargar una compra.
- **Preventa**: los pedidos (Pendientes y Vendidos) y "Nuevo pedido": primero el cliente, después los productos (por bulto o unidad); "Repetir" carga su último pedido. **Pedido de WhatsApp**: pegar el mensaje o subir la foto de la lista del cliente y la IA arma el pedido para revisar.
- **Reparto**: armar el reparto (día, chofer, pedidos por localidad), hojas de carga y de ruta, remitos, registrar entregas y rendir la plata cuando vuelve el camión.
- **Informes de reparto**: lo que entregó y cobró cada reparto.

## Encargos (imprenta y trabajos por encargo)
- **Encargos**: cargar el trabajo con seña, fecha de entrega y recordatorio; avisar al cliente por WhatsApp y dar el comprobante.

## Consultorio de nutrición
- **Pacientes**: ficha con datos, objetivo e historia clínica; cada consulta con mediciones (el IMC, el % de grasa y el metabolismo se calculan solos) y gráficos de evolución. Los turnos y cobros, en la Agenda.

## Problemas comunes
- No imprime el ticket: revisar en Configuración → General y POS qué impresora está elegida y que esté instalada y prendida en Windows.
- Se ve todo muy chico o la letra cuesta leerla: Configuración → General y caja → Tamaño de letra → Grande (en la app instalada). En el navegador, Ctrl y +.
- El lector de códigos no anda: los lectores USB funcionan sin configurar; probar en un bloc de notas que escriba el código y que el cursor esté en el buscador de la caja.
- "Equipo no vinculado" o funciones de la nube que no andan: Configuración → Plan y nube → Vincular esta PC con el código de 8 caracteres de "Mi cuenta" (ventra.store/cuenta.html).
- El sistema quedó en modo solo lectura: la suscripción venció (pasaron los 7 días de gracia); se renueva desde Mi cuenta.
