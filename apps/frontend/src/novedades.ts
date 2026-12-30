import type { BusinessProfile } from './stores/businessStore';

/**
 * Novedades de cada versión, para el comerciante (no para programadores).
 *
 * Al publicar una versión: agregá arriba de todo una entrada con el MISMO número del package.json raíz.
 * Se muestra sola una vez al dueño después de actualizar (ver WhatsNew.tsx) y queda en Ayuda → Novedades.
 *
 * Cómo escribirlas:
 * - De 3 a 5 puntos. Lo que el usuario nota: nada de sync, auditorías ni cambios internos.
 * - Hablale al comerciante: "Ahora podés…", "Ya no pasa que…". Sin nombres de archivos ni de funciones.
 * - `plan`: solo lo ve quien tiene esa parte (caja, tienda o agenda). `rubros`: solo esos rubros.
 * - Una versión que no tenga nada que contar no lleva entrada.
 * - `pedido: true` si la idea vino de un cliente (Sugerí una idea): sale "Lo pidió un cliente".
 */
export type TipoNovedad = 'nuevo' | 'mejora' | 'arreglo';

export interface Novedad {
  tipo: TipoNovedad;
  titulo: string;
  detalle?: string;
  plan?: 'caja' | 'tienda' | 'agenda';
  /** Salió de "Sugerí una idea": muestra "Lo pidió un cliente" */
  pedido?: boolean;
  rubros?: BusinessProfile[];
}

export interface VersionNovedades {
  version: string;
  /** AAAA-MM-DD */
  fecha: string;
  items: Novedad[];
}

export const NOVEDADES: VersionNovedades[] = [
  {
    version: '1.0.156',
    fecha: '2026-12-30',
    items: [
      { tipo: 'mejora', titulo: 'Pagos repetidos y devoluciones, a la vista', detalle: 'Si un cliente paga dos veces, Ventra te avisa para que se lo devuelvas. Y cuando devolvés un pago o el banco lo desconoce, deja de contar como cobrado.', plan: 'agenda' },
      { tipo: 'mejora', titulo: 'Los cambios de precio quedan anotados', detalle: 'En Movimientos ves quién cambió el precio o la propina de un turno, cuánto era antes y cuánto es ahora.', plan: 'agenda' },
      { tipo: 'nuevo', titulo: 'Precio de horas flojas', detalle: 'Ventra te muestra qué mañanas o tardes quedan vacías y bajás el precio solo ahí, con un toque. Se prende en Agenda → Configurar → Servicios.', plan: 'agenda' },
      { tipo: 'nuevo', titulo: 'Propinas para cada profesional', detalle: 'Se anotan al cobrar o las suma el cliente al pagar online, y la liquidación te dice cuánto darle a cada uno. Se prende en Reservas y señas.', plan: 'agenda' },
      { tipo: 'nuevo', titulo: 'Quién falta más y quién dejó de venir', detalle: 'En Clientes, ordená por faltas, visitas o gasto, o mirá quiénes no vienen hace 30, 60, 90 días o 6 meses y escribiles con un toque.', plan: 'agenda', pedido: true },
      { tipo: 'mejora', titulo: 'Turnos sin marcar, al cerrar la caja', detalle: 'Cuando cada profesional cierra su caja, ve los turnos que le quedaron sin marcar y los resuelve ahí: vino, y cómo pagó, o no vino.', plan: 'agenda', pedido: true },
      { tipo: 'nuevo', titulo: 'Resumen de los lunes en tu email', detalle: 'Cada lunes a las 9: turnos, lo cobrado y las faltas de la semana, y a cuántos clientes conviene escribirles. Se apaga en Agenda → Configurar.', plan: 'agenda' },
      { tipo: 'nuevo', titulo: 'Lista de control de tu agenda', detalle: 'En Agenda → Configurar, Ventra revisa precios, horarios, gift cards, avisos y turnos, te dice qué está mal cargado y te lleva a corregirlo.', plan: 'agenda' },
      { tipo: 'nuevo', titulo: 'Recordatorios por WhatsApp: pagás solo los que usás', detalle: 'Los prendés en Agenda → Configurar → Avisos a clientes, elegís un tope por mes y ves cuánto llevás. $100 cada uno; los que no llegan no se cobran. Mandarlos con un toque sigue siendo gratis.', plan: 'agenda' },
      { tipo: 'nuevo', titulo: 'Tarjeta de turnos con premio', detalle: 'Cada tantos turnos, el siguiente va gratis o con descuento. El cliente suma con su teléfono, sin registrarse, y vos podés regalarle un punto. Se prende en Reservas y señas.', plan: 'agenda', pedido: true },
      { tipo: 'nuevo', titulo: 'Cada profesional cierra su caja', detalle: 'Cuenta su efectivo al final del día y vos ves la caja general de todos.', plan: 'agenda', pedido: true },
      { tipo: 'nuevo', titulo: 'Movimientos: quién hizo cada cosa', detalle: 'Quién reservó, cambió, canceló o cobró cada turno, y cuándo.', plan: 'agenda', pedido: true },
      { tipo: 'nuevo', titulo: 'Tus condiciones, antes de reservar', detalle: 'Escribí tu política, poné hasta cuándo se puede cancelar y elegí si pedís apellido y fecha de nacimiento.', plan: 'agenda', pedido: true },
      { tipo: 'mejora', titulo: 'El email es obligatorio al reservar', detalle: 'Cada cliente que reserva online queda en tu ficha con WhatsApp y email, y le llegan todos los avisos.', plan: 'agenda' },
      { tipo: 'nuevo', titulo: 'Reseñas en Google más fáciles', detalle: 'Pedísela por WhatsApp desde el turno atendido o imprimí el cartel con QR para el espejo.', plan: 'agenda', pedido: true },
      { tipo: 'mejora', titulo: 'Clientes nuevos, cumpleaños y repetidos', detalle: 'En Clientes ves quién vino por primera vez y quién cumple años, y juntás en uno al que quedó anotado dos veces.', plan: 'agenda', pedido: true },
      { tipo: 'nuevo', titulo: 'Las fotos de ropa, sin fondo y solas', detalle: 'Elegís la foto de la prenda y Ventra le saca el fondo, desde el celular o la computadora. Sale mejor si la ponés entera sobre un fondo liso de otro color.', plan: 'tienda', rubros: ['INDUMENTARIA'] },
      { tipo: 'nuevo', titulo: 'Cargá los talles desde el celular', detalle: 'Un modelo con todos sus talles y el stock de cada uno, en una sola pantalla. Si cambiás el precio o la foto, cambia en todos.', rubros: ['INDUMENTARIA'] },
      { tipo: 'nuevo', titulo: 'Vendé también por encargue', detalle: 'Lo que no tenés en stock se puede pedir igual en tu tienda, con la demora que vos pongas. Se prende en Tienda online, con "Tomar encargues".', plan: 'tienda' },
      { tipo: 'nuevo', titulo: 'Marcá qué tenés en stock', detalle: 'En Tienda online, tocás los talles que tenés de cada modelo y listo. Los demás quedan por encargue o agotados.', plan: 'tienda', rubros: ['INDUMENTARIA'] },
      { tipo: 'nuevo', titulo: 'Lo que más te piden', detalle: 'En Tienda online ves qué productos y talles piden más, y qué buscan que todavía no tenés.', plan: 'tienda', rubros: ['INDUMENTARIA'] },
      { tipo: 'nuevo', titulo: 'El valor de la hora, por empleado', detalle: 'Al pagar un sueldo en Gastos, cambiás el valor de la hora ahí mismo y Ventra se acuerda del de cada uno. También se cargan en Configuración → Personal.', plan: 'caja', pedido: true },
      { tipo: 'nuevo', titulo: 'Todas tus sucursales en una pantalla', detalle: 'Si tenés varios comercios en un grupo, ves las ventas de todos juntos, cambiás precios y pasás mercadería de uno a otro. Está en el menú, en Sucursales.', plan: 'caja' },
      { tipo: 'mejora', titulo: 'El inicio abre más rápido', detalle: 'Los números de ventas y ganancias cargan antes, sobre todo si tenés mucha historia.', plan: 'caja' },
    ],
  },
  {
    version: '1.0.155',
    fecha: '2026-12-28',
    items: [
      { tipo: 'nuevo', titulo: 'Tus propias categorías de gastos', detalle: 'En Gastos, con "Editar categorías", agregás las tuyas (combustible, alquiler…), les cambiás el nombre y decís si son un gasto fijo o variable.', plan: 'caja', pedido: true },
      { tipo: 'nuevo', titulo: 'Cambiá el precio en el ticket', detalle: 'Si algo vale $1.600 y se lo dejás a $1.500, tocá "Precio" en el ticket y escribilo. Vale solo para esa venta y la ganancia sale con lo que cobraste. Se prende en Configuración → Caja y cobro, y ahí elegís qué empleados pueden.', plan: 'caja', pedido: true },
      { tipo: 'nuevo', titulo: 'Ventas por proveedor', detalle: 'En Reportes elegís un proveedor y las fechas, y ves cuánto vendiste de cada producto, cuánto stock te queda y para cuántos días alcanza. Ideal para armar el pedido, y se baja en Excel o PDF.', plan: 'caja', pedido: true },
      { tipo: 'mejora', titulo: 'Aceptá solo los cobros de la calle', detalle: 'Si aceptás los cobros de tus empleados, en Configuración → Caja y cobro podés elegir que esperen tu OK solo los que se hacen en la calle. Los del mostrador bajan la deuda en el momento.', plan: 'caja', pedido: true, rubros: ['DISTRIBUIDORA'] },
      { tipo: 'arreglo', titulo: '"Ver como cliente" vuelve a mostrar tu tienda', detalle: 'Aparecía en blanco con "No se pudo armar la vista previa". Ya anda.', plan: 'tienda' },
      { tipo: 'arreglo', titulo: 'La ganancia, más exacta', detalle: 'En el Dashboard y en el celular, cobrar un fiado ya no se cuenta como otra venta, y comprar mercadería o pagarle a un proveedor ya no se resta como gasto, porque la mercadería se descuenta cuando la vendés. Puede que veas un número distinto al de antes.', plan: 'caja' },
      { tipo: 'mejora', titulo: 'Vos elegís de dónde sale la plata', detalle: 'Al pagarle a un proveedor en efectivo ya no viene marcado el cajón: elegís si sale del cajón, de la caja del mes o de ninguna caja. Así el cierre te da justo.', plan: 'caja' },
      { tipo: 'arreglo', titulo: 'La caja ya no se traba por un ticket en espera que no existe', detalle: 'Si dejabas un ticket en espera y se cerraba el programa, después podía no dejarte cerrar el turno ni el día aunque ya lo hubieras cobrado. Ya no pasa.', plan: 'caja' },
    ],
  },
  {
    version: '1.0.140',
    fecha: '2026-12-09',
    items: [
      { tipo: 'nuevo', titulo: 'Modo oscuro', detalle: 'Arriba a la derecha elegís claro u oscuro. Descansa la vista de noche y al imprimir sale siempre en blanco.' },
      { tipo: 'nuevo', titulo: 'Talles y colores en tu tienda online', detalle: 'El cliente elige el color viendo su foto y el talle en orden (S, M, L…). Lo que no tiene stock aparece tachado. Volvé a publicar la tienda para que se vea.', plan: 'tienda' },
      { tipo: 'mejora', titulo: 'Preventa con el precio y la foto de cada cliente', detalle: 'Al tomar el pedido ves el precio de su lista (mayorista y sus descuentos) y la foto del producto en grande. Ahora también podés anotar el nombre del comercio de cada cliente y buscarlo por ese nombre.', plan: 'caja', rubros: ['DISTRIBUIDORA'] },
      { tipo: 'mejora', titulo: 'Stock en negativo a la vista', detalle: 'En Productos, lo que vendiste sin tener cargado se marca en rojo con el número, para que lo corrijas. En la caja sigue sin mostrarse.', plan: 'caja' },
      { tipo: 'arreglo', titulo: 'Aumentar precios y elegir fotos', detalle: 'El botón "Guardar" del aumento de precios a veces no hacía nada, y al elegir una foto (buscada o con IA) se cerraba la ficha del producto sin ponerla. Ya andan bien.', plan: 'caja' },
      { tipo: 'nuevo', plan: 'agenda', titulo: 'Gift cards y abonos', detalle: 'Armá vales por servicio ("Vale por 1 corte") y abonos por mes. Tus clientes compran la gift card en tu página con Mercado Pago, les llega al momento y reservan con su código sin volver a pagar.' },
      { tipo: 'nuevo', plan: 'agenda', titulo: 'La agenda de tu equipo, como app', detalle: 'La primera vez que cada uno entra desde su celular, le mostramos cómo instalarla (Android o iPhone) y activar los avisos de sus turnos.' },
      { tipo: 'mejora', plan: 'agenda', titulo: 'Atendido = cobrado', detalle: 'Al marcar un turno como atendido queda cobrado solo, sin pasar por la caja, y al cliente le llega un email de gracias.' },
      { tipo: 'mejora', plan: 'agenda', titulo: 'La agenda entera en la pantalla', detalle: 'El día y la semana se acomodan para verse completos. Arrastrá los turnos para moverlos: también en la semana y en el celular (dejalo apretado).' },
      { tipo: 'mejora', plan: 'agenda', titulo: 'Horarios según lo que dura el servicio', detalle: 'Si dura 45 minutos, se ofrecen 9:00, 9:45, 10:30… Sin ratos muertos en el medio. Si preferís otro paso, cambialo en Reservas.' },
      { tipo: 'nuevo', plan: 'agenda', titulo: 'Sabé a quién ya le avisamos', detalle: 'Cada turno muestra si al cliente ya le llegó el WhatsApp o el email, y si alguno falló.' },
      { tipo: 'nuevo', plan: 'agenda', titulo: 'Llenar huecos, vacaciones, cierre del día y más', detalle: 'Ofrecé los lugares libres por WhatsApp o en una historia de Instagram, cargá vacaciones, cerrá el día, aumentá precios de una vez y pedí seña solo a los que faltan.' },
      { tipo: 'nuevo', plan: 'agenda', titulo: 'Agenda más fácil, con guía paso a paso', detalle: 'La guía te lleva de la mano con ejemplos de tu rubro. Ves el día separado por cada persona que atiende y la sumás o la sacás con un botón.' },
      { tipo: 'nuevo', plan: 'agenda', titulo: 'Mové turnos arrastrándolos', detalle: 'En la compu, llevá el turno a otra hora o a otra persona y avisale al cliente por WhatsApp con un toque. Arriba ves quién viene ahora, dónde hay lugar y cuánto falta cobrar.' },
      { tipo: 'nuevo', plan: 'agenda', titulo: 'Foto de cada persona que atiende', detalle: 'Cargala con la camarita: tus clientes ven la cara de quién los atiende al reservar.' },
      { tipo: 'mejora', titulo: 'Todo más grande en monitores grandes', detalle: 'En pantallas de 27 pulgadas o más, letras y botones se ven un poco más grandes.' },
      {
        tipo: 'nuevo',
        titulo: 'Salón y cocina para restaurantes',
        detalle: 'Mesas abiertas, mozos que cargan desde el celular y comandas que salen solas en cada sector. Entrada, principal y postre salen a su tiempo: el principal espera hasta que tocás "Marchar". Cuando la cocina termina, le suena el celular al mozo. Lo que se agota se marca con un toque y ya no se puede pedir.',
        plan: 'caja',
        rubros: ['GASTRONOMIA'],
      },
      {
        tipo: 'nuevo',
        titulo: 'Tus clientes piden desde la mesa con un QR',
        detalle: 'En Configurar el salón → "QR de las mesas" imprimís una tarjeta para cada mesa. El cliente escanea, pide, llama al mozo o pide la cuenta desde su celular. Vos elegís si el pedido lo acepta alguien del local o va directo a la mesa y a la cocina.',
        plan: 'caja',
        rubros: ['GASTRONOMIA'],
      },
      {
        tipo: 'nuevo',
        titulo: 'Reservas de mesa',
        detalle: 'Anotá día, hora, personas y mesa. La mesa se ve reservada en el Salón, les mandás un WhatsApp con un toque y al llegar se abre su mesa con el nombre.',
        plan: 'caja',
        rubros: ['GASTRONOMIA'],
      },
      {
        tipo: 'nuevo',
        titulo: 'Plano del salón, pase y cierre de cada mozo',
        detalle: 'Acomodá las mesas como están en tu local y mirá de un vistazo cuál pidió la cuenta o lleva mucho sin pedir. En el Pase sacás cada mesa completa, con lo de la cocina y la barra juntos. Anotá las propinas y al cerrar ves lo de cada mozo: lo que vendió, sus propinas y lo que tiene que rendir.',
        plan: 'caja',
        rubros: ['GASTRONOMIA'],
      },
      {
        tipo: 'nuevo',
        titulo: 'Carta con alergias, idiomas y opiniones',
        detalle: 'Marcá los platos sin TACC, veganos o picantes, y las alergias del cliente salen resaltadas en la comanda. La carta del QR se traduce sola al inglés y al portugués. Al pedir la cuenta, el cliente puntúa la visita: los contentos te dejan una reseña en Google y las quejas te llegan solo a vos.',
        plan: 'caja',
        rubros: ['GASTRONOMIA'],
      },
      {
        tipo: 'nuevo',
        titulo: 'Cuánto deja cada plato',
        detalle: 'Cargá la receta y al vender se descuentan los ingredientes; si falta alguno, el plato se marca solo y te avisa qué reponer. En Salón → Informe ves la ganancia de cada plato, tus estrellas, los que conviene revisar, lo que vende cada mozo y cuánto tarda la cocina.',
        plan: 'caja',
        rubros: ['GASTRONOMIA'],
      },
      {
        tipo: 'mejora',
        titulo: 'Tickets más claros y que avisan si no salieron',
        detalle: 'El ticket se imprime más prolijo en 58 y 80 mm. Si la impresora está apagada o sin papel, la caja te avisa en vez de decir "Ticket impreso". El presupuesto sale directo por la impresora, sin la ventana de Windows.',
        plan: 'caja',
      },
    ],
  },
  {
    version: '1.0.139',
    fecha: '2026-12-07',
    items: [
      {
        tipo: 'arreglo',
        titulo: 'Boletas sin factura: ahora el precio sale bien',
        detalle: 'Al cargar una boleta en negro, B o C desde la PC, a veces el costo quedaba más bajo que el de la boleta y el precio de venta también. Ya toma el precio tal cual figura. Si cargaste alguna en estos días, revisá esos precios.',
        plan: 'caja',
      },
    ],
  },
  {
    version: '1.0.138',
    fecha: '2026-12-07',
    items: [
      {
        tipo: 'nuevo',
        titulo: 'Agenda para canchas',
        detalle: 'Mirá todas tus canchas en una planilla y tocá un rato libre para cargar el turno. Podés cobrar distinto de noche o el fin de semana, y anotar a los que vienen siempre. Se elige en Agenda → Configurar → "¿A qué te dedicás?".',
        plan: 'agenda',
      },
      {
        tipo: 'nuevo',
        titulo: 'Agenda para lavaderos de autos',
        detalle: 'El cliente elige qué vehículo trae y ya ve el precio. En el Playón seguís cada auto, del que llega al que está listo, y le avisás por WhatsApp con un toque.',
        plan: 'agenda',
      },
      {
        tipo: 'nuevo',
        titulo: '¿Llueve? Suspendé con un botón',
        detalle: 'En canchas y lavaderos, el botón Lluvia cierra el resto del día. A cada cliente le mandás su mensaje ya escrito, con el link para elegir otro horario.',
        plan: 'agenda',
      },
      {
        tipo: 'nuevo',
        titulo: 'Emails automáticos a tus clientes',
        detalle: 'Si el cliente deja su email al reservar, le llegan solos la confirmación, el recordatorio y los cambios del turno. Los prendés o apagás en Configurar.',
        plan: 'agenda',
      },
      {
        tipo: 'nuevo',
        titulo: 'Lista de espera',
        detalle: 'Si un día está lleno, tu cliente se anota. Cuando se libera un lugar, la agenda te muestra a quién ofrecérselo.',
        plan: 'agenda',
      },
    ],
  },
  {
    version: '1.0.137',
    fecha: '2026-12-06',
    items: [
      {
        tipo: 'mejora',
        titulo: 'Tus promos más vendidas, primero en GO',
        detalle: 'Si vendés por GO Delivery, las promos que más salen en tu caja aparecen adelante en tu tienda de GO. Tus clientes también pueden verlas todas juntas, con lo que ahorran en cada una.',
        plan: 'caja',
      },
    ],
  },
  {
    version: '1.0.136',
    fecha: '2026-12-06',
    items: [
      {
        tipo: 'nuevo',
        titulo: 'Tus promos y combos aparecen solos en GO',
        detalle: 'Si vendés por GO Delivery, lo que cargás en Promociones y Combos se publica solo en tu tienda de GO. Cuando cobrás el pedido, el combo entra al ticket a su precio.',
        plan: 'caja',
        pedido: true,
      },
      {
        tipo: 'mejora',
        titulo: 'Probá un pedido en tu tienda cuando quieras',
        detalle: 'Desde "Ver como cliente" ya podés hacer un pedido de prueba aunque el local esté cerrado. No se le manda a nadie.',
        plan: 'tienda',
      },
      {
        tipo: 'arreglo',
        titulo: 'Tu tienda sabe que cerrás después de medianoche',
        detalle: 'Si abrís, por ejemplo, de 20:30 a 00:30, ahora figura abierta todo ese rato. Y el botón de WhatsApp anda aunque hayas cargado tu número sin el 549.',
        plan: 'tienda',
      },
      {
        tipo: 'mejora',
        titulo: 'Las compras cargadas, más cuidadas',
        detalle: 'Borrar una compra ya cargada, que te saca stock, ahora solo lo pueden hacer el administrador o el encargado. Las boletas por revisar las sigue descartando cualquiera.',
        plan: 'caja',
      },
      {
        tipo: 'arreglo',
        titulo: 'Ya podés mandarle a cada paciente su link',
        detalle: 'El link del portal del paciente no se podía crear. Ya funciona.',
        rubros: ['NUTRICION'],
      },
    ],
  },
  {
    version: '1.0.135',
    fecha: '2026-12-06',
    items: [
      {
        tipo: 'arreglo',
        titulo: 'Un ticket ya no se puede cobrar dos veces',
        detalle: 'Si después de cobrar se cerraba "¡Venta registrada!" con Esc, el ticket quedaba armado en la caja y se podía volver a cobrar con otro medio de pago. El cierre de caja esperaba plata que nunca entró. Ahora Esc termina la venta igual que "Nueva venta", y el cobro no se cierra mientras se está guardando.',
        plan: 'caja',
      },
    ],
  },
  {
    version: '1.0.134',
    fecha: '2026-12-04',
    items: [
      {
        tipo: 'arreglo',
        titulo: 'La caja ya no se corta al cerrar una ventana',
        detalle: 'En algunos casos, al cerrar una ventana después de que la caja se destrababa sola, la pantalla se cortaba. Ya no pasa: se destraba y seguís vendiendo.',
        plan: 'caja',
      },
    ],
  },
  {
    version: '1.0.133',
    fecha: '2026-12-04',
    items: [
      {
        tipo: 'arreglo',
        titulo: 'El ticket sale en cualquier impresora térmica',
        detalle: 'Ahora la caja le manda el ticket directo a la térmica, en su propio idioma, sin depender de la hoja de Windows. Funciona con Xprinter, Epson, 3nStar, las genéricas de 58 y 80 mm y más.',
        plan: 'caja',
        pedido: true,
      },
      {
        tipo: 'mejora',
        titulo: 'Si no sale de una forma, prueba la otra',
        detalle: 'Si la impresora no acepta el ticket, la caja prueba sola el otro camino antes de avisarte. En Configuración → Impresoras podés elegir "Directo a la térmica" o "Por Windows".',
        plan: 'caja',
      },
      {
        tipo: 'mejora',
        titulo: 'El ancho del ticket se pone solo',
        detalle: 'Al elegir la impresora, si es de 58 o de 80 mm, el ticket se arma a ese ancho sin que tengas que tocar nada.',
        plan: 'caja',
      },
    ],
  },
  {
    version: '1.0.132',
    fecha: '2026-12-03',
    items: [
      {
        tipo: 'mejora',
        titulo: 'Productos más claros en la caja',
        detalle: 'Las tarjetas de los productos ya no se ven apagadas cuando no hay stock. Cada una muestra cuánto te queda y, abajo del nombre, el código de barras. Si no llevás el stock y te queda en negativo, no se muestra nada.',
        plan: 'caja',
      },
    ],
  },
  {
    version: '1.0.131',
    fecha: '2026-12-02',
    items: [
      {
        tipo: 'nuevo',
        titulo: 'Hoja A5 con los precios grandes',
        detalle: 'Al terminar una venta, F7 imprime una hoja A5 con los precios bien grandes, ideal para los que compran para revender. También está en el historial de la caja y en Historial de Ventas. Si un cliente la quiere siempre, activalo en su ficha (Más datos) y sale sola al cobrarle.',
        plan: 'caja',
        pedido: true,
      },
      {
        tipo: 'nuevo',
        titulo: 'Descuento a un solo producto',
        detalle: 'En el ticket, tocá "Descuento" abajo del producto que quieras y poné un % o un monto en $. Baja solo ese producto, y el ticket y la hoja A5 muestran cuánto se descontó. Si no querés que se hagan descuentos a mano, apagalo en Configuración → Caja y cobro.',
        plan: 'caja',
        pedido: true,
      },
      {
        tipo: 'mejora',
        titulo: 'Venta rápida con descuento',
        detalle: 'En la Venta rápida (F1) tocá "Agregar descuento" para bajarle un % o un monto antes de sumarla al ticket.',
        plan: 'caja',
        pedido: true,
      },
    ],
  },
  {
    version: '1.0.130',
    fecha: '2026-12-02',
    items: [
      {
        tipo: 'mejora',
        titulo: 'Tus posnets, iguales en todas las cajas',
        detalle: 'Los posnets que agregás en Configuración → Medios de pago ahora son del comercio: aparecen en todas tus PCs, en la caja web y en el celular. Si cada PC tenía los suyos, se juntan en una sola lista.',
        plan: 'caja',
        pedido: true,
      },
      {
        tipo: 'arreglo',
        titulo: 'Cada cobro con el nombre de su posnet',
        detalle: 'Las ventas cobradas con un posnet propio (por ejemplo "Tarjeta de crédito") se ven con su nombre en los historiales y se suman en "Cómo te pagaron". Antes aparecían con un código raro o como si fueran de Mercado Pago.',
        plan: 'caja',
        pedido: true,
      },
    ],
  },
  {
    version: '1.0.129',
    fecha: '2026-12-02',
    items: [
      {
        tipo: 'mejora',
        titulo: 'El pago mixto, más cómodo',
        detalle: 'Al dividir el cobro en dos partes, los medios de pago (efectivo, posnets y a cuenta) ahora van de a dos por fila y con letra más grande. Se leen bien y se tocan fácil, aunque tengas varios posnets o nombres largos.',
        plan: 'caja',
      },
    ],
  },
  {
    version: '1.0.128',
    fecha: '2026-12-02',
    items: [
      {
        tipo: 'mejora',
        titulo: 'Unidad o bulto, a la vista en cada producto',
        detalle: 'Tocar el producto o escanear su código suma una unidad, al precio que ves en la tarjeta. Para el bulto entero tocá "+ Bulto", que muestra cuántas unidades trae y su precio. Y el stock se ve siempre, con los bultos que alcanzan, para saber si hay antes de tomar el pedido.',
        plan: 'caja',
        pedido: true,
        rubros: ['DISTRIBUIDORA'],
      },
      {
        tipo: 'nuevo',
        titulo: 'Compraste en oferta: el precio de venta no baja solo',
        detalle: 'Si la boleta trae un costo más bajo, el costo se actualiza (así la ganancia sale bien) pero el precio de venta queda igual. Si lo querés bajar, tocá "Bajarlo a $…" en el renglón. Y cuando el costo vuelve a lo normal, el precio no salta: se calcula con tu margen de siempre.',
        plan: 'caja',
        pedido: true,
      },
      {
        tipo: 'nuevo',
        titulo: 'Reimprimí el ticket de cualquier venta',
        detalle: '¿El cliente perdió el ticket? En el Historial de la caja (F6) buscá la venta por número, producto o nombre del cliente y tocá "Imprimir ticket". Lo pueden hacer los cajeros. Si la venta se facturó, sale la factura.',
        plan: 'caja',
        pedido: true,
      },
      {
        tipo: 'arreglo',
        titulo: 'Anular un pago a un proveedor devuelve la deuda',
        detalle: 'Si borrás en Tesorería la plata que salió para pagarle a un proveedor, el pago también se anula y lo que le debés vuelve a subir. En Proveedores ahora ves los pagos de cada uno y podés anular el que esté mal.',
        plan: 'caja',
        pedido: true,
      },
    ],
  },
  {
    version: '1.0.127',
    fecha: '2026-12-02',
    items: [
      {
        tipo: 'nuevo',
        titulo: 'El panel, renovado y más prolijo',
        detalle: 'Mismo menú y mismo orden, pero todas las pantallas se ven iguales: el mismo encabezado, las mismas tablas y los mismos botones. Las ventanas también: se cierran con Esc, se confirman con Enter y los botones están siempre abajo a la derecha. El Dashboard compara con el mes anterior.',
      },
      {
        tipo: 'nuevo',
        titulo: 'No se cierra la caja con un ticket en espera',
        detalle: 'Si quedó una venta en espera, el cambio de turno y el cierre del día te avisan cuál es ("Mesa 4") para que la cobres o la borres antes. Vale aunque el cierre se haga desde otra PC o desde el celular.',
        plan: 'caja',
      },
      {
        tipo: 'nuevo',
        titulo: 'Pedidos, remitos y hojas también en A5',
        detalle: 'Al imprimir una nota de venta, los remitos de los pedidos, la hoja de carga o la de ruta, elegí "Hoja A4 | A5" abajo. Esta PC lo recuerda, y en A5 sale la misma hoja achicada, sin cortes.',
        pedido: true,
      },
      {
        tipo: 'nuevo',
        titulo: 'Cada cliente con su vendedor',
        detalle: 'En la ficha del cliente elegís su vendedor: lo que compre, por pedido o en el mostrador, le suma la comisión a él. Lo del mostrador sin vendedor va para quien lo cobró. El link de pedidos de cada cliente muestra sus precios con descuento y ya no le vuelve a pedir los datos.',
        pedido: true,
        rubros: ['DISTRIBUIDORA'],
      },
      {
        tipo: 'mejora',
        titulo: 'La rueda del mouse en tickets largos',
        detalle: 'Con muchos productos en el ticket, la rueda cambia la cantidad solo con el mouse sobre el contador (− 2 +). En el resto del renglón mueve la lista, así no se cambian cantidades sin querer.',
        plan: 'caja',
      },
    ],
  },
  {
    version: '1.0.126',
    fecha: '2026-12-02',
    items: [
      {
        tipo: 'arreglo',
        titulo: 'El gorrito de Navidad ya no desaparece',
        detalle: 'A veces se escondía solo al cambiar de pantalla o cuando algo pasaba cerca del logo. Ahora queda siempre puesto y solo se esconde si abrís una ventana encima.',
      },
      {
        tipo: 'mejora',
        titulo: '¿Tu rubro no está en la lista? Elegí "Multirubro u otro"',
        detalle: 'En Configuración → Rubros y funciones, la opción Multirubro ahora también sirve para cualquier rubro que no aparezca: prende la caja completa para vender de todo.',
      },
    ],
  },
  {
    version: '1.0.125',
    fecha: '2026-12-01',
    items: [
      {
        tipo: 'nuevo',
        titulo: 'Paga una parte y el resto queda a cuenta corriente',
        detalle: 'En el cobro elegí Mixto, poné lo que te da (por ejemplo $2.000 en efectivo) y en el segundo pago tocá "A cuenta". Elegís el cliente y listo: la plata entra a la caja y solo el resto se suma a su deuda. El ticket dice cuánto pagó y cuánto queda a cuenta.',
        plan: 'caja',
        pedido: true,
      },
      {
        tipo: 'nuevo',
        titulo: 'Redondeá el total con un toque',
        detalle: 'Al cobrar, debajo del total aparecen las opciones para redondear para abajo o para arriba (de $8.250 a $8.200 o a $8.300). La diferencia se reparte en los productos, así tu ganancia sale bien, y el ticket lo muestra.',
        plan: 'caja',
        pedido: true,
      },
      {
        tipo: 'mejora',
        titulo: 'El recargo a mano queda justo',
        detalle: 'Un recargo de $380 repartido en varias unidades a veces quedaba en $380,01. Ahora da exacto, también con productos vendidos por bulto.',
        plan: 'caja',
      },
      {
        tipo: 'mejora',
        titulo: 'En la caja web ves de qué comercio es la caja',
        detalle: 'Al entrar desde el navegador dice de quién es la caja y podés salir con un toque si no es la tuya. Los empleados ven que su celular está habilitado.',
        plan: 'caja',
      },
    ],
  },
  {
    version: '1.0.124',
    fecha: '2026-12-01',
    items: [
      {
        tipo: 'nuevo',
        titulo: 'Descuentos fijos para cada cliente',
        detalle: 'En la ficha del cliente cargale, por ejemplo, "10% en Lavandinas": por categoría, por marca o en un producto puntual. Se aplica solo cada vez que le cargás una venta o un pedido, en la caja, en Preventa y en la tienda con su link, sobre el precio de su lista.',
        plan: 'caja',
        pedido: true,
      },
      {
        tipo: 'nuevo',
        titulo: 'Tus empleados entran desde el celular con su usuario y clave',
        detalle: 'En Configuración → Personal y cajeros → Celulares de empleados tenés el código de tu comercio. Activá a quién querés y mandale el link: entra con su usuario y su clave, sin tu cuenta de Google. Si se le borra el navegador o cambia de teléfono, vuelve a entrar solo. Si alguien prueba claves mal, el usuario se traba y te avisamos.',
        plan: 'caja',
        pedido: true,
      },
      {
        tipo: 'mejora',
        titulo: 'Clientes mayoristas desde el celular',
        detalle: 'Cuando tus vendedores cargan un cliente nuevo desde el celular, en Clientes o en medio de un pedido, ya pueden elegir si compra a precio minorista o mayorista. El pedido sale de una con el precio que corresponde, sin tener que corregirlo después en la PC.',
        plan: 'caja',
        pedido: true,
        rubros: ['DISTRIBUIDORA', 'FERRETERIA'],
      },
      {
        tipo: 'nuevo',
        titulo: 'Un cliente con varias direcciones',
        detalle: 'Si un mismo cliente recibe en distintos lugares (por ejemplo, un ministerio con varias escuelas o un comercio con sucursales), cargale las direcciones en su ficha. Al cobrar elegís a cuál va, y la factura y el ticket la imprimen. En la factura del mes podés hacer una factura por dirección.',
        plan: 'caja',
        pedido: true,
      },
      {
        tipo: 'nuevo',
        titulo: 'Facturar solo transferencias y tarjetas',
        detalle: 'En la facturación automática ahora podés elegir que se facturen solas únicamente las ventas cobradas por transferencia, tarjeta o QR. El efectivo queda como siempre.',
        plan: 'caja',
      },
    ],
  },
  {
    version: '1.0.123',
    fecha: '2026-11-30',
    items: [
      {
        tipo: 'arreglo',
        titulo: 'Los tickets de 80 mm salen bien',
        detalle: 'En algunas impresoras térmicas el ticket salía en blanco, achicado o cortado. Ahora sale del ancho justo del rollo y del largo del ticket, sin papel de más. Si te pasaba, ya está: no tenés que tocar nada.',
      },
      {
        tipo: 'nuevo',
        titulo: 'Arrancá con los productos de tu rubro',
        detalle: 'Si recién empezás, Ventra te ofrece cargar de una los productos que más se venden en tu rubro. No tienen precio: la primera vez que vendés uno, la caja te lo pide y lo guarda.',
        plan: 'caja',
      },
      {
        tipo: 'mejora',
        titulo: 'Una caja más cómoda',
        detalle: 'Arrastrá un producto al ticket para sumarlo, o sacá un renglón arrastrándolo afuera. Con la rueda del mouse sobre un renglón cambiás la cantidad. Además entran más productos en pantalla y el stock aparece solo cuando queda poco.',
        plan: 'caja',
      },
      {
        tipo: 'arreglo',
        titulo: 'Escanear con un producto elegido',
        detalle: 'Si elegías un producto con las flechas y después escaneabas otro, se sumaba el elegido. Ya no pasa, y Esc deja de elegirlo.',
        plan: 'caja',
      },
    ],
  },
  {
    version: '1.0.120',
    fecha: '2026-11-27',
    items: [
      {
        tipo: 'nuevo',
        titulo: 'Tu año en Ventra',
        detalle: 'Tu año contado en historias: lo que vendiste, tu día récord, el producto estrella, la hora pico y mes a mes. Está en Reportes, y en diciembre te lo avisamos.',
        plan: 'caja',
      },
      {
        tipo: 'nuevo',
        titulo: 'Llega la Navidad a tu caja',
        detalle: 'Del 1 de diciembre al 6 de enero la caja se pone de fiesta sola: luces, gorrito y cuántos días faltan para Navidad. No hace falta cerrar ni reiniciar nada.',
      },
      {
        tipo: 'mejora',
        titulo: 'Productos por kilo que vienen en bolsa',
        detalle: 'Al cargar algo que se vende por kilo, elegí "Kilo" arriba de los precios y poné lo que pesa la bolsa o la pieza (por ejemplo, gomitas de 900 g) y lo que te costó: el precio por kilo se calcula solo y queda guardado para la próxima.',
      },
      {
        tipo: 'nuevo',
        titulo: 'Deshacer',
        detalle: 'Si borrás algo sin querer (un producto, un gasto, un cliente, una promo), tocá Deshacer o Ctrl+Z en los 8 segundos siguientes y vuelve como estaba.',
      },
      {
        tipo: 'nuevo',
        titulo: 'Invitá un comercio y ganá un mes gratis',
        detalle: 'Mandale tu link a otro comercio: prueba Ventra 30 días gratis y, cuando paga su primer mes, tu próximo mes sale gratis. Lo encontrás con Ctrl+K o en el celular, en Más.',
      },
      {
        tipo: 'nuevo',
        titulo: 'Boletas con bonificaciones y redondeo',
        detalle: 'Los regalos del proveedor (24 + 2 sin cargo) y los descuentos por renglón se cargan solos, y podés redondear los precios a $10, $50, $100 o $1.000.',
        plan: 'caja',
      },
      {
        tipo: 'mejora',
        titulo: 'Más cómodo de usar',
        detalle: 'Letra más grande en Configuración → Esta PC. Arriba, un punto verde te dice si está todo funcionando (internet, nube, impresora). Y en Ayuda → Sugerí una idea nos contás qué le falta a Ventra.',
      },
      {
        tipo: 'arreglo',
        titulo: 'Costos con decimales y hora trabajada',
        detalle: 'Un costo como 1802.67 ya no se lee como 18 millones, y el valor de la hora trabajada se puede borrar.',
      },
    ],
  },
];
