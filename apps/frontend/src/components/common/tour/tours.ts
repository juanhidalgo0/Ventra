// Guided tours. Targets are `data-tour="..."` attributes in the screens; a step
// whose target isn't on screen (e.g. the cart while the caja is closed) is
// skipped, and a step with no target renders centered.
// Wrap words in **double asterisks** to highlight them in the brand green.
// A tour can also be a function of the business (plan, rubro and tipo de
// servicio, see tourContext.ts): it returns its steps; `false` entries are left out.
import type { TourCtx } from './tourContext';

export interface TourStep {
  target?: string;
  title: string;
  body: string;
  /** Click the target when the step opens (e.g. to switch to a settings tab). */
  click?: boolean;
  /** Acción de la pantalla que se ejecuta al entrar al paso (ver registerTourActions) */
  run?: string;
  /** Su objetivo aparece recién después de una acción (la ventana de cobro): no se descarta al empezar */
  lazy?: boolean;
  /** Pantalla del paso (recorridos de varias pantallas): el recorrido navega ahí al entrar.
   *  Si su objetivo no aparece en unos segundos (sin datos, otro plan), el paso se saltea. */
  path?: string;
  /** Paso "Probalo": la guía espera que el usuario haga la acción (aviso 'ventra-tour-action' con
   *  este nombre, ver tourAction en tourStore) y sigue sola. Mientras, la pantalla se puede usar. */
  waitFor?: string;
  /** Dibujo de ejemplo dentro de la tarjeta, con el rubro y los datos del comercio (ver TourDemo.tsx) */
  demo?: TourDemoId;
}

export type TourDemoId = 'reserva' | 'servicios' | 'equipo' | 'celular' | 'aviso' | 'planilla' | 'turno' | 'cobro' | 'link';

/** Recorridos de la caja que se hacen en modo práctica: caja abierta y productos de ejemplo (ver pos/posPractice.ts) */
export const PRACTICE_TOURS = new Set(['pos', 'posCaja', 'posHerramientas', 'posFerreteria']);

/** Recorridos que pasan por varias pantallas: no se cortan al cambiar de ruta */
export const ROAMING_TOURS = new Set<string>(['distrib', 'agendaGuia', 'agenda', 'agendaConfig']);

/** Al terminar un recorrido, también se dan por vistos los que ya contó (no se repiten solos) */
export const TOUR_COVERS: Record<string, string[]> = {
  distrib: ['distribPreventa', 'distribReparto'],
  agendaGuia: ['agenda', 'agendaConfig'],
};

type Tour = TourStep[] | ((c: TourCtx) => (TourStep | false | null | undefined)[]);

const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

/** Paso propio del rubro en el primer recorrido de la caja. */
const RUBRO_POS: Record<string, TourStep | null> = {
  KIOSKO: null,
  CARNICERIA: { title: 'Por kilo y con balanza', body: 'Los cortes van **por kilo**: al tocarlos pedís **el peso o la plata** ("$5.000 de picada"). Si pasás la **etiqueta de la balanza** por el lector, entra solo con su importe. La media res la cargás en **Productos → Desposte** y te dice cuánto ganás en cada corte.' },
  FIAMBRERIA: { title: 'Por kilo o por plata', body: 'Fiambres y quesos van **por kilo**: al tocarlos elegís **por peso** (250 g) o **por plata** ("$3.000 de jamón"). Si pasás la **etiqueta de la balanza** por el lector, entra solo con su importe.' },
  VERDULERIA: { title: 'Por kilo, por plata o por unidad', body: 'Frutas y verduras van **por kilo**: al tocarlas pedís **el peso o la plata** ("$2.000 de papa"). La lechuga, los atados y los maples van **por unidad**. Si pasás la **etiqueta de la balanza** por el lector, entra sola con su importe. Lo que se tira lo das de baja en **Control de stock → Egreso → Rotura / Merma** y lo ves en los informes.' },
  FERRETERIA: { title: 'Hecho para ferretería', body: 'Vendé **por metro, kilo o litro**, armá **presupuestos** y llevá **acopios**. En el botón de ayuda tenés el recorrido **Ferretería** con todo eso.' },
  INDUMENTARIA: { title: 'Talles y colores', body: 'Al tocar una prenda elegís **talle y color**. Si pasás el **código de la variante** con el lector, se suma directo la correcta y descuenta **su propio stock**.' },
  GASTRONOMIA: { title: 'Tamaños y promos', body: 'Los productos con **tamaños** (chica, grande, docena) te preguntan cuál al tocarlos, y las **promos por cantidad** se aplican solas en el ticket.' },
  MULTIRUBRO: { title: 'Todo en un mostrador', body: 'Las prendas te piden **talle y color**, lo que va por medida se vende **por metro o kilo** y el resto por unidad, **todo en el mismo ticket**.' },
};

const adminBody = (c: TourCtx) => {
  const parts = ['productos', 'reportes'];
  if (c.plan.tienda) parts.push('la **tienda online**');
  if (c.plan.agenda) parts.push('la **agenda de turnos**');
  return `Desde acá entrás al **panel principal**: ${parts.join(', ')} y la configuración.`;
};

export const TOURS = {
  // Tour inicial: lo mínimo para hacer la primera venta. Se abre solo la primera vez.
  pos: (c) => [
    { title: 'Una venta de práctica', body: 'Abrimos una **caja de práctica** con productos de ejemplo de tu rubro y hacemos una venta juntos. **Nada de esto se guarda**: al terminar, todo vuelve a como estaba.' },
    { target: 'pos-caja', title: 'La caja', body: 'Cada turno empieza **abriendo la caja**: acá ves el estado y la cerrás al final, contando el efectivo. El sistema calcula solo las diferencias.' },
    { target: 'pos-search', title: 'Escaneá o buscá', body: 'Pasá el **lector de código de barras** o escribí el nombre del producto y presioná **Enter**.' },
    { target: 'pos-rapida', title: 'Venta rápida', body: c.profile === 'GASTRONOMIA'
      ? 'Para algo que no está cargado (un agregado, un pedido especial): tocá acá, presioná **F1** o escribí **1** y Enter. Solo cargás **precio y cantidad**.'
      : 'Para lo que no tiene código (caramelos, bolsas): tocá acá, presioná **F1** o escribí **1** y Enter. Solo cargás **precio y cantidad**.' },
    { target: 'pos-products', title: 'O tocá un producto', body: c.profile === 'GASTRONOMIA'
      ? 'Estos son productos de ejemplo. Las pizzas te preguntan el **tamaño** al tocarlas; el resto se **suma al ticket** directo.'
      : c.biz.variants
        ? 'Estos son productos de ejemplo. Las prendas te preguntan **talle y color** al tocarlas; el resto se **suma al ticket** directo.'
        : 'Estos son productos de ejemplo: cada uno que tocás se **suma al ticket**. Filtrá por categoría para encontrarlo más rápido.' },
    { target: 'pos-area', waitFor: 'dragToCart', title: 'Probalo: arrastrá al ticket', body: 'También podés **agarrar un producto y soltarlo en el ticket**. Probalo ahora: arrastrá cualquiera hasta la derecha.' },
    RUBRO_POS[c.profile],
    c.biz.expiry && c.profile !== 'GASTRONOMIA' && { title: 'Vencimientos', body: 'Si cargás la **fecha de vencimiento** de cada lote, Ventra te avisa **antes de que se venza** para que lo vendas primero.' },
    { target: 'pos-cart', run: 'pos:addSample', title: 'Ticket en curso', body: c.profile === 'CARNICERIA' || c.profile === 'FIAMBRERIA' || c.profile === 'VERDULERIA'
      ? 'Sumamos productos al ticket: cada renglón muestra **los kilos y el precio del kilo**. Cambiá el peso o quitá ítems antes de cobrar.'
      : c.biz.fractional
      ? 'Sumamos productos al ticket. Lo que va **por metro o kilo** acepta decimales: cambiá la **cantidad** o quitá ítems antes de cobrar.'
      : 'Sumamos unos productos al ticket. Acá cambiás **cantidades** o quitás ítems antes de cobrar.' },
    { target: 'pos-cart', waitFor: 'qtyWheel', title: 'Probalo: la rueda del mouse', body: 'Poné el mouse sobre la **cantidad** de un producto y **girá la rueda**: para arriba suma, para abajo resta. Para sacar un producto, **arrastralo afuera del ticket**.' },
    c.profile === 'GASTRONOMIA' && { target: 'pos-pedido', run: 'pos:sampleOrder', title: 'Mesa, para llevar o delivery', body: 'Antes de cobrar elegí **cómo es el pedido**: la mesa (acá, la **4**), para llevar o delivery con la dirección. Sale **bien grande en el ticket**.' },
    { target: 'pos-confirm', run: 'pos:closePayment', title: 'Cobrar', body: 'Cobrás con este botón o con **Enter** con el buscador vacío. Abrimos la ventana de cobro…' },
    { target: 'pay-total', lazy: true, run: 'pos:openPayment', title: 'Total a cobrar', body: 'El **importe final** con descuentos y recargos aplicados. Si el medio de pago tiene recargo, se suma acá.' },
    { target: 'pay-metodos', lazy: true, title: 'Medio de pago', body: 'Efectivo, tarjeta, transferencia o **mixto**. Cada uno tiene su tecla (**1, 2, 3…**) para elegirlo sin mouse.' },
    { target: 'pay-detalle', lazy: true, title: 'Con cuánto paga', body: 'Elegimos **efectivo** y cargamos con cuánto paga el cliente: el **vuelto** se calcula solo.' },
    { target: 'pay-finalizar', lazy: true, title: 'Finalizar', body: 'Con este botón o con **Enter** se registra la venta, se descuenta el **stock** y sale el ticket. En la práctica no se registra nada.' },
    { target: 'pos-admin', run: 'pos:closePayment', title: 'Panel de administración', body: adminBody(c) },
    c.plan.tienda && { title: 'Pedidos de la tienda online', body: 'Los pedidos que entran por tu tienda te llegan con un **aviso en la caja**, para prepararlos y cobrarlos como una venta más.' },
    { title: '¡Listo para vender!', body: 'Cerramos la práctica: tu caja y tus productos **vuelven a como estaban**. Con el **botón de ayuda** (abajo a la izquierda) ves más recorridos y los **atajos de teclado**.' },
  ],
  posCaja: [
    { title: 'Caja y dinero', body: 'Todo lo que tiene que ver con **la plata del turno**: cobros, pagos y control.' },
    { target: 'pos-caja', title: 'Estado de la caja', body: 'Con la caja abierta, acá ves el **resumen del turno** y hacés el **cierre** con el conteo de billetes.' },
    { target: 'pos-ctacte', title: 'Cobro de cuenta corriente', body: 'Registrá los **pagos de clientes que te deben** (fiados). El saldo de su cuenta se actualiza al instante.' },
    { target: 'pos-gastos', title: 'Gastos', body: 'Anotá las **salidas de dinero de la caja**: limpieza, delivery, compras chicas. Se descuentan del arqueo.' },
    { target: 'pos-proveedores', title: 'Pago a proveedores', body: 'Pagale a un proveedor **con plata de la caja** y dejá registrado a quién y por qué.' },
    { target: 'pos-historial', title: 'Historial de ventas', body: 'Consultá los tickets del turno: **ver el detalle, reimprimir y anular** ventas.' },
  ],
  posHerramientas: [
    { title: 'Herramientas del mostrador', body: 'Funciones que te ahorran tiempo **en el día a día**.' },
    { target: 'pos-espera', title: 'Tickets en espera', body: '¿El cliente se olvidó algo? **Pausá el ticket** y atendé al siguiente. Acá recuperás los que dejaste en espera.' },
    { target: 'pos-reimprimir', title: 'Reimprimir', body: 'Volvé a imprimir el **último ticket** vendido.' },
    { target: 'pos-devolucion', title: 'Devoluciones', body: 'Registrá un **producto que el cliente devuelve**. El stock vuelve al inventario.' },
    { target: 'pos-calculadora', title: 'Calculadora', body: 'Una **calculadora rápida** para vueltos o cuentas, sin salir del POS.' },
    { target: 'pos-vista', title: 'Vista del catálogo', body: 'Alterná entre **cuadrícula y lista**. La lista muestra más productos a la vez.' },
    { target: 'pos-mas', title: 'Más opciones', body: 'Acá está lo de cada tanto: **buscar** cualquier acción, **conectar el celular** con un QR y el **modo oscuro**.' },
    { target: 'pos-usuario', title: 'Tu usuario', body: 'Muestra **quién está cobrando**. Desde acá cambiás tu contraseña.' },
    { target: 'pos-logout', title: 'Cerrar sesión', body: 'Salí al terminar tu turno para que **otro cajero** entre con su propio usuario.' },
  ],
  posFerreteria: [
    { title: 'Funciones de ferretería', body: 'Herramientas pensadas para **ventas a gremios y obras**.' },
    { target: 'pos-cliente', title: 'Cliente de la venta', body: 'Asigná un **cliente o gremio** para aplicar su lista de precios o descuento especial.' },
    { target: 'pos-presupuestos', title: 'Presupuestos', body: 'Armá **cotizaciones** sin descontar stock, compartilas por **WhatsApp** y cargalas al ticket cuando el cliente confirma.' },
    { target: 'pos-acopios', title: 'Acopios', body: 'Ventas que el cliente **paga ahora y retira después**. Llevá el control de lo entregado y lo pendiente.' },
  ],
  payment: [
    { title: 'Ventana de cobro', body: 'Acá terminás la venta. Te mostramos cómo cobrar **rápido y sin errores**.' },
    { target: 'pay-total', title: 'Total a cobrar', body: 'El **importe final** con descuentos y recargos ya aplicados. Si el medio de pago tiene recargo, se suma acá.' },
    { target: 'pay-metodos', title: 'Medio de pago', body: 'Elegí **efectivo, tarjeta, transferencia o mixto**. Cada uno tiene su tecla numérica (**1, 2, 3…**) para elegirlo sin mouse.' },
    { target: 'pay-acopio', title: 'Venta a acopio', body: 'Marcalo si el cliente **retira la mercadería más adelante**. Queda registrada como pendiente de entrega.' },
    { target: 'pay-detalle', title: 'Detalle del pago', body: 'En efectivo, cargá **con cuánto paga** y el sistema calcula el **vuelto**. En mixto, repartí el total entre varios medios.' },
    { target: 'pay-finalizar', title: 'Finalizar venta', body: 'Confirmá con este botón o con **Enter**. El stock se descuenta **automáticamente** y se imprime el ticket.' },
  ],
  settings: [
    { title: 'Centro de ajustes', body: 'Acá se adapta **Ventra** a tu negocio. Te mostramos qué se configura en cada sección.' },
    { target: 'settings-comercio', click: true, title: 'Comercio', body: 'El **nombre**, los datos fiscales y el **logo** que salen en los tickets.' },
    { target: 'settings-rubros', click: true, title: 'Rubros y funciones', body: 'Qué vendés y qué **partes de Ventra** usás: lo que apagás sale del menú.' },
    { target: 'settings-caja', click: true, title: 'Caja y cobro', body: 'El **vuelto**, el stock, el **cierre a ciegas** y el fondo inicial. Se guarda al tocarlo.' },
    { target: 'settings-pagos', click: true, title: 'Medios de pago', body: 'Tus **posnets**, los **recargos** por medio de pago y las cargas virtuales.' },
    { target: 'settings-personal', click: true, title: 'Personal', body: 'Creá usuarios para tu equipo y decidí **qué puede hacer** cada uno.' },
    { target: 'settings-backups', click: true, title: 'Copias de seguridad', body: 'Guardá **copias de seguridad** de tus datos y restauralas cuando lo necesites.' },
    { target: 'settings-integraciones', click: true, title: 'Conexiones', body: 'Conectá **Mercado Pago** y **GO Delivery**.' },
    { title: 'Configuración lista', body: 'Ya conocés el centro de ajustes. Volvé cuando quieras **cambiar cómo funciona** tu negocio.' },
  ],
  onlineStore: (c) => [
    { title: 'Tu tienda online', body: c.profile === 'GASTRONOMIA'
      ? 'Tu **carta online** con tu marca: los pedidos llegan directo a tu WhatsApp o a la app.'
      : 'Un **catálogo propio** con tu marca, donde los pedidos llegan directo a tu WhatsApp.' },
    { target: 'store-nav-negocio', click: true, title: 'Datos del negocio', body: 'El **nombre**, la **dirección web** y el **WhatsApp** donde te llega cada pedido.' },
    { target: 'store-nav-productos', click: true, title: 'Productos', body: c.profile === 'GASTRONOMIA'
      ? 'Decidí **qué platos** se ven online. Podés pausar lo que **hoy no hay** sin volver a publicar, y sumar **extras con precio** (borde relleno, agregados).'
      : c.biz.variants
        ? 'Decidí **qué productos** se venden online. Las prendas muestran sus **talles y colores** con el stock de cada uno.'
        : 'Decidí **qué productos** se venden online. Los cambios de precio y stock también se marcan acá.' },
    { target: 'store-nav-apariencia', click: true, title: 'Apariencia', body: 'Elegí **colores, logo y portada** para que la tienda se vea como tu negocio.' },
    { target: 'store-nav-entregas', click: true, title: 'Entregas y pagos', body: 'Retiro, envío, costos y **medios de pago** que aceptás.' },
    c.plan.agenda && { title: 'Turnos desde la tienda', body: 'Tu plan incluye la **agenda**: si das turnos, configuralos en **Agenda** y tus clientes reservan desde **esta misma tienda**.' },
    { target: 'store-preview', title: 'Mirala como tu cliente', body: 'Abrí la tienda **como la ven tus clientes** y probá armar un pedido. Es de prueba: **no se envía nada**.' },
    { target: 'store-visible', title: 'Hacerla visible', body: 'Cuando esté lista, **hacé visible la tienda** y compartí el enlace. Si cambiás algo después, aparece un aviso abajo para **publicar los cambios**.' },
  ],
  // Agenda de turnos: textos según el tipo de servicio (peluquería, salud, clases...) y el plan.
  // La guía completa: arma la agenda de cero y muestra un día de trabajo, con las palabras del rubro y ejemplos
  // dibujados con sus propios servicios y su equipo. Se abre sola la primera vez y con "Guía paso a paso".
  agendaGuia: (c) => {
    const place = c.agendaKind === 'deportes' || c.agendaKind === 'lavadero';
    const [uno] = c.ej.staff;
    const paso = (n: number, t: string) => `Paso ${n} · ${t}`;
    return [
      { title: `La agenda de ${c.w.title}`, demo: 'reserva', body: `Así reserva un ${c.w.cliente}, **solo y a cualquier hora**, desde tu link. Te muestro cómo dejarla lista en **5 pasos** y cómo se usa cada día. Son dos minutos.` },
      { path: '/agenda/servicios', target: 'agenda-cfg-services', title: paso(1, 'Qué ofrecés'), demo: 'servicios', body: c.w.servicios },
      { path: '/agenda/equipo', target: 'agenda-staff-add', title: paso(2, `Tus ${c.w.staff}`), demo: 'equipo', body: place
        ? `Con este botón agregás cada ${c.w.staffUno}. Tienen **sus propios horarios** y se reservan por separado.`
        : `Con este botón agregás a cada ${c.w.staffUno}. Cada uno tiene **su agenda y sus horarios**. Para sacar a alguien, tocá **Quitar** en su tarjeta.` },
      !place && { path: '/agenda/equipo', target: 'agenda-cfg-staff', title: 'Que cada uno maneje lo suyo', demo: 'celular', body: `Tocá **“Que ${uno} maneje su agenda desde su celular”**, ponele una clave y mostrale el QR. Ve **solo sus turnos**: los carga, los confirma y bloquea sus horarios. No ve la plata del local.` },
      { path: '/agenda/reservas', target: 'agenda-cfg-rules', title: paso(3, 'Tus reglas'), body: `Cada cuánto ofrecés horarios, **con cuánta anticipación** se reserva y si los ${c.w.turnos} se confirman solos. Más abajo podés pedir una **seña** para que no te dejen plantado.` },
      { path: '/agenda/avisos', target: 'agenda-cfg-avisos', title: paso(4, 'Que nadie se olvide'), demo: 'aviso', body: `Acá prendés los **recordatorios**: tus ${c.w.clientes} reciben un mensaje antes de venir y responden si confirman.` },
      { path: '/agenda/pagina', target: 'agenda-cfg-page', title: paso(5, 'Tu página y tu link'), demo: 'link', body: 'Acá cambiás el **nombre** y el **enlace**, y lo copiás. Pegalo en la **bio de Instagram** y en tu WhatsApp: es lo que trae las reservas.' },
      { path: '/agenda', target: 'agenda-days', title: 'Tu día a día: elegí el día', body: `Listo, ya está armada. Esta es la pantalla de todos los días. ${c.mobile ? `Tocá una fecha para ver sus ${c.w.turnos}: abajo dice **cuántos hay**.` : 'Con las flechas pasás de día, y si tocás la **fecha grande** elegís cualquier otra.'}` },
      { path: '/agenda', target: 'agenda-view', title: 'Miralo como te guste', demo: c.mobile || c.agendaKind === 'lavadero' ? undefined : 'planilla', body: place || !c.mobile
        ? `Todo el día **separado por ${c.w.staffUno}**, la **semana**, **3 días**, en **lista** o el **mes** entero. Si tocás un hueco libre, cargás un turno ahí mismo.`
        : 'En **lista**, por **equipo**, **3 días**, la **semana** o el **mes** entero, como prefieras.' },
      { path: '/agenda', target: 'agenda-new', run: 'agenda:cerrarTurno', waitFor: 'agenda-nuevo', title: `Cargá un ${c.w.turno === 'clase' ? 'turno de clase' : 'turno'}`, body: `Para el ${c.w.cliente} que **te llama o te escribe**. Probalo: tocá este botón.` },
      { path: '/agenda', target: 'agenda-new-form', run: 'agenda:abrirTurno', lazy: true, title: 'Elegís y listo', body: `Elegís ${c.w.ejemplo}, el día y una hora. Solo aparecen los **horarios libres**: no se puede superponer. Ahora no cargamos nada, es para que lo veas.` },
      { path: '/agenda', target: 'agenda-list', run: 'agenda:cerrarTurno', title: `Cuando llega el ${c.w.cliente}`, demo: 'cobro', body: `Al terminar, tocá su turno y **Atendido**: queda **cobrado solo**. También podés **avisarle por WhatsApp**, cambiarlo de hora o marcar que **no vino**.` },
      { path: '/agenda', target: 'agenda-block', title: 'Cuando no atendés', body: `En **Más**, bloqueá ${c.w.bloqueo} y **nadie puede reservar** en ese rato.` },
      { path: '/agenda/clientes', title: `Tus ${c.w.clientes}`, body: `Se guardan **solos** con cada turno: cuántas veces vino cada uno, qué se hizo y tus notas.` },
      { path: '/agenda/cobros', title: 'Cuánto entró', body: `Lo cobrado por día, semana o mes, con qué medio${place ? '' : ` y por ${c.w.staffUno}`}.` },
      { path: '/agenda', target: 'agenda-preview', title: 'Mirala como la ven ellos', body: `Abrí tu página **como la ve un ${c.w.cliente}** y probá pedir un turno: es de prueba, no se crea nada.` },
      c.w.consejo,
      { path: '/agenda', target: 'agenda-share', title: '¡Listo! Ahora compartila', body: 'Mandá tu link y empezá a recibir turnos. Si querés repasar algo, la **Guía paso a paso** queda siempre acá arriba.' },
    ];
  },
  agenda: (c) => [
    { title: `La agenda de ${c.w.title}`, body: `Acá ves los ${c.w.turnos} de cada día: los que reservan tus **${c.w.clientes}** solos desde tu link y los que cargás vos.` },
    { target: 'agenda-days', title: 'Elegí el día', body: `${c.mobile ? `Tocá un día para ver sus ${c.w.turnos}. Debajo de cada fecha ves **cuántos ${c.w.turnos} tiene**.` : 'Con las flechas pasás de día y tocando la **fecha** elegís otra. En **Mes** ves de un vistazo los días más libres.'}` },
    { target: 'agenda-new', title: `${cap(c.w.turno)} a mano`, body: `Para el ${c.w.cliente} que **te llama o te escribe**: elegís ${c.w.ejemplo}, el día y uno de los **horarios libres**, que ya respetan la duración.` },
    { target: 'agenda-block', title: 'Bloquear horarios', body: `¿No atendés en algún momento? Desde **Más**, bloqueá ${c.w.bloqueo} y **nadie puede reservar** en ese horario.` },
    { target: 'agenda-staff', title: 'Una agenda por separado', body: `Filtrá por ${c.w.staff}: cada agenda tiene **su color, sus horarios y sus servicios**.` },
    { target: 'agenda-list', title: `Tus ${c.w.turnos}`, body: `Tocá uno para **confirmarlo**, avisarle por **WhatsApp**, marcarlo **atendido** (se cobra solo) o marcar si **no vino**. El que está en curso se marca en vivo.` },
    { target: 'agenda-preview', title: 'Mirala como tu cliente', body: `Abrí tu página **como la ven tus ${c.w.clientes}** y probá pedir un ${c.w.turno}: es de prueba, no se crea nada de verdad.` },
    { target: 'agenda-share', title: 'Compartí tu link', body: `Pegalo en tu **Instagram y tu WhatsApp**: tus ${c.w.clientes} reservan solos, a cualquier hora, y el ${c.w.turno} aparece acá al instante.` },
    c.w.consejo,
    c.agendaOnly && { title: `${cap(c.w.clientes)} y cobros`, body: `En **Clientes** ves a quién atendiste y cuántas veces vino, y en **Cobros** cuánto entró cada día y con qué medio.` },
    { target: 'agenda-tab-config', title: 'Configurar', body: `Servicios, ${c.w.staff}, horarios y **reglas de reserva** se cambian desde acá cuando quieras.` },
  ],
  agendaConfig: (c) => [
    { title: `Armemos la agenda de ${c.w.title}`, body: `Con tres cosas tus ${c.w.clientes} ya pueden reservar solos: **servicios**, **quién atiende** y **cuándo**.` },
    { path: '/agenda/pagina', target: 'agenda-cfg-page', title: 'Tu página de turnos', body: `El **nombre**, la **dirección** que les pasás a tus ${c.w.clientes} y tu **WhatsApp**.` },
    { path: '/agenda/servicios', target: 'agenda-cfg-services', title: 'Servicios', body: `${c.w.servicios} Si arrancás de cero, tocá tu rubro y te cargamos los **servicios típicos**.` },
    { path: '/agenda/pagina', target: 'agenda-cfg-kind', title: 'Tu rubro', body: 'Elegí a qué te dedicás y adaptamos los textos y los consejos. ¿No está el tuyo? Dejá **Otro**: la agenda funciona igual para cualquier negocio con turnos.' },
    { path: '/agenda/equipo', target: 'agenda-cfg-staff', title: cap(c.w.staff), body: c.agendaKind === 'deportes'
      ? 'Cada cancha con **sus horarios**: se reservan por separado. Se puede usar **horario cortado** (9 a 13 y 17 a 24).'
      : 'Quiénes atienden y **en qué horarios**. Si trabajás solo o sola, agregate a vos. Se puede usar **horario cortado** (9 a 13 y 17 a 21).' },
    { path: '/agenda/reservas', target: 'agenda-cfg-rules', title: 'Reglas de reserva', body: `Cada cuánto se ofrecen horarios, **cuánta anticipación** pedís y si los ${c.w.turnos} online se **confirman solos**.` },
    { path: '/agenda/pagina', target: 'agenda-cfg-online', title: 'Tomar turnos online', body: `Cuando esté todo, **prendé esto y guardá**: tu página empieza a recibir ${c.w.turnos}.` },
  ],
  // ─── Distribuidora (preventa y reparto) ───
  // El completo recorre todas las pantallas en el orden en que se trabaja: cliente y producto,
  // pedido, reparto, entrega, rendición y mostrador. En el celular del dueño se queda en "Hoy".
  distrib: (c) => {
    const roam = !c.mobile;
    const at = (path: string) => (roam ? path : undefined);
    // En el celular del dueño no se pasa por todas las pantallas: sin numerar los pasos
    const paso = (n: number, t: string) => (roam ? `Paso ${n} · ${t}` : t);
    return [
      { title: 'Tu distribuidora, de punta a punta', body: 'Te muestro cómo es un día de trabajo en Ventra: **el pedido**, **el reparto** y **la plata**. Son unos minutos. Si lo cerrás, lo volvés a ver cuando quieras desde **Ayuda**.' },
      { path: at('/hoy'), target: 'hoy-actions', title: 'Todo arranca en "Hoy"', body: 'Es tu pantalla de inicio. Desde estos botones **tomás un pedido**, **armás un reparto**, vendés en el **mostrador** o cargás una compra.' },
      { path: at('/hoy'), target: 'hoy-pedidos', title: 'Pedidos para repartir', body: 'Lo que tomaron los vendedores y todavía no salió, **agrupado por localidad**. Con **Armar** juntás en un reparto todos los pedidos de esa zona.' },
      { path: at('/hoy'), target: 'hoy-repartos', title: 'Los repartos', body: 'Cada camión con su estado: **Armando**, **En reparto** (cuántas entregas lleva y cuánto cobró) y **Rendido** (si la plata cerró justa).' },
      { path: at('/hoy'), target: 'hoy-plata', title: 'La plata de hoy', body: 'Lo **cobrado** en efectivo y transferencia, lo que está **por cobrar en reparto** y quién **te debe**. Se actualiza solo.' },
      roam && { path: '/clients', target: 'clients-new', title: paso(1, 'Tus clientes'), body: 'Cargá cada comercio con su **localidad**: es la zona del reparto. Para facturar sumá **CUIT** y **condición de IVA**, y Ventra elige solo si va factura **A o B**.' },
      roam && { path: '/products', target: 'products-new', title: paso(2, 'Productos por bulto'), body: 'En cada producto completá **unidades por bulto** y **precio del bulto**. El vendedor carga "2 bultos" y el stock se descuenta **en unidades**.' },
      { path: at('/preventa'), target: 'preventa-new', title: paso(3, 'Tomar el pedido'), body: 'El vendedor elige el cliente y suma **bultos o unidades** desde el celular. **Funciona sin señal**: el pedido queda guardado en el teléfono y se manda solo cuando vuelve la conexión.' },
      { path: at('/preventa'), target: 'preventa-filters', title: 'Seguir los pedidos', body: '**Pendientes** esperan salir en un reparto; **Vendidos** ya salieron o se cobraron en el mostrador. Filtrá por día y por localidad.' },
      { path: at('/reparto'), target: 'reparto-new', title: paso(4, 'Armar el reparto'), body: 'Elegís **el día y el chofer** y tocás una localidad para sumar todos sus pedidos. Después ordenás las paradas como convenga el camino.' },
      { path: at('/reparto'), title: 'Las hojas del camión', body: 'Cada reparto tiene su **hoja de carga** (qué subir, en bultos), su **hoja de ruta** (las paradas en orden y cuánto cobrar en cada una) y los **remitos** para que firme cada cliente. Las ves antes de imprimir y las podés mandar por **WhatsApp**.' },
      { path: at('/reparto'), title: paso(5, 'Salió a reparto'), body: 'Cuando el camión sale, tocás **Salió a reparto**: cada pedido pasa a ser una **venta con el mismo número** del pedido y del remito, y la mercadería **sale del stock**. Si tenés la facturación prendida, la **factura** sale en ese momento.' },
      { path: at('/reparto'), title: paso(6, 'En cada parada'), body: 'El chofer registra desde su celular: **Entregado todo**, **Con cambios** (lo que no quiso vuelve al stock solo) o **No se entregó**, y **cómo pagó**: efectivo, transferencia o a cuenta. Con **Marcar varias** registra muchas de una vez.' },
      { path: at('/reparto'), title: paso(7, 'Volvió: rendir'), body: 'Ventra sabe **cuánto efectivo tiene que traer** el chofer. Anotás lo que entregó y te dice si **falta o sobra**. Lo cobrado entra a la caja del día y lo que no pagaron, a su **cuenta corriente**.' },
      roam && { path: '/pos', target: 'pos-search', title: 'Venta de mostrador', body: 'Para el que viene a comprar al depósito: elegís el **cliente**, sumás bultos o unidades y cobrás. En el cobro, **Nota y remito** te da el comprobante para imprimir o mandar.' },
      { path: at('/hoy'), title: 'Cuando sumes empleados', body: 'Mientras lo hagan ustedes, no hace falta nada: vos entrás a **Hoy** y ves todo. Cuando sumes gente, en **Configuración → Personal** le decís a cada uno qué hace (**vendedor**, **chofer** o **mostrador**) y entra directo a lo suyo, en cualquier celular.' },
      { title: '¡Listo para arrancar!', body: 'La primera vez que uses cada pantalla te explico **paso a paso** lo que hay ahí. Y en **Ayuda** tenés cada recorrido para verlo de nuevo.' },
    ];
  },

  distribPreventa: [
    { target: 'preventa-new', title: 'Nuevo pedido', body: 'Tocá acá para tomarle un pedido a un cliente. Si dejaste uno **a medio armar**, seguís desde donde quedó.' },
        { target: 'preventa-today', title: 'El recorrido de hoy', body: 'Según el día, ves **qué localidades tocan** y qué clientes **todavía no pidieron**. Tocás uno y arrancás su pedido. Los días de cada zona los arma el dueño.' },
    { target: 'preventa-filters', title: 'Tus pedidos', body: '**Pendientes**: esperan salir en un reparto. **Vendidos**: ya salieron o se cobraron. Mirá los de hoy, los de la semana o todos, y filtrá por **localidad**.' },
    { target: 'preventa-list', title: 'Cada pedido', body: 'Tocalo para ver el detalle. Mientras esté pendiente lo podés **editar**, **cancelar** o **cobrar en el mostrador** si el cliente lo viene a buscar.' },
    { title: 'Sin señal también', body: 'Si te quedás sin conexión en la ruta, **seguí tomando pedidos**: quedan guardados en el celular y se mandan solos cuando vuelve la señal. Arriba te avisa cuántos esperan.' },
  ],

  distribPedidoCliente: [
    { target: 'pedido-steps', title: 'Dos pasos', body: 'Primero **el cliente** y después **los productos**. Tocá cualquiera de los dos para volver.' },
    { target: 'pedido-client-search', title: 'Buscá el cliente', body: 'Por **nombre** o por **dirección**.' },
    { target: 'pedido-zones', title: 'Por zona', body: 'Si estás recorriendo una localidad, tocala y ves **solo sus clientes**.' },
    { title: 'No se pierde nada', body: 'Si salís a mitad de camino, el pedido queda como **borrador** en este equipo y lo retomás después.' },
  ],

  distribPedidoProductos: [
    { target: 'pedido-client', title: 'El cliente', body: 'A quién le estás tomando el pedido. Tocá **Cambiar** si te equivocaste.' },
        { target: 'pedido-repeat', title: 'Repetir el último pedido', body: 'Si el cliente pide casi lo mismo cada semana, tocá **Repetir**: se carga su último pedido con los **precios de hoy** y solo ajustás lo que cambia.' },
    { target: 'pedido-search', title: 'Buscá los productos', body: 'Por nombre o código. Sin buscar, te mostramos **los más vendidos**.' },
    { target: 'pedido-product', title: 'Bulto o unidad', body: 'Cada toque suma **un bulto** o **una unidad**. Debajo ves cuánto **queda sin pedir** (el stock menos lo que ya está en otros pedidos) y, cuando ya está en el pedido, **cuánto llevás**.' },
    { target: 'pedido-items', title: 'Tu pedido', body: 'Lo que llevás cargado. Con **+ y −** cambiás cantidades; si bajás a cero, se saca.' },
    { target: 'pedido-limit', title: 'Límite de crédito', body: 'Te avisa si con este pedido el cliente **pasa su límite**. Se puede guardar igual, pero conviene cobrarle algo en la entrega.' },
    { target: 'pedido-notes', title: 'Aclaración para el reparto', body: 'Lo que tiene que saber el chofer: **horario**, cómo paga, dónde descargar.' },
    { target: 'pedido-save', title: 'Guardar pedido', body: 'Queda **pendiente** para el próximo reparto, con su número. Ese mismo número van a tener el **remito** y la **venta**.' },
  ],

  distribReparto: [
    { target: 'reparto-new', title: 'Armar reparto', body: 'Juntá los pedidos que salen en un mismo camión: el **día**, el **chofer** y los pedidos de cada **localidad**.' },
    { target: 'reparto-filters', title: 'Los estados', body: '**Armando**: todavía se puede cambiar. **En reparto**: el camión salió y se registran las entregas. **Cerrados**: ya volvieron y se rindió la plata.' },
    { target: 'reparto-list', title: 'Cada reparto', body: 'Tocalo para ver sus paradas, sacar las **hojas de carga y de ruta** y los **remitos**, y registrar las entregas.' },
  ],

  distribArmar: [
    { target: 'armar-when', title: 'Cuándo y quién', body: 'El **día** que sale y **quién lo lleva**. Si es uno de tus usuarios (o vos), tocalo: el reparto le aparece en su celular. El vehículo es opcional.' },
    { target: 'armar-orders', title: 'Qué pedidos salen', body: 'Tocá una **localidad** para sumar todos sus pedidos de una vez, o elegilos de a uno.' },
    { target: 'armar-create', title: 'Armar', body: 'Acá ves cuántas **paradas** y **bultos** lleva y cuánto hay **para cobrar**. Después ordenás las paradas e imprimís las hojas.' },
  ],

  distribRuta: [
    { target: 'ruta-driver', title: 'Chofer y vehículo', body: 'Tocá cualquiera de los dos para cambiarlo.' },
    { target: 'ruta-docs', title: 'Las hojas', body: '**Hoja de carga**: qué subir al camión, en bultos. **Hoja de ruta**: las paradas en orden con lo que hay que cobrar. **Remitos**: uno por cliente, para que firme. Los ves antes de imprimir y los podés mandar por **WhatsApp**.' },
    { target: 'ruta-tabs', title: 'Qué se carga', body: 'Todo el reparto **sumado por producto**, para preparar el camión de una.' },
    { target: 'ruta-stops', title: 'El orden de las paradas', body: 'Con las **flechas** ordenás el recorrido y con la **X** sacás un pedido (vuelve a pendientes). Abajo podés **agregar más pedidos**.' },
    { target: 'ruta-dispatch', title: 'Salió a reparto', body: 'Cuando el camión sale: cada pedido pasa a ser **venta con el mismo número** y la mercadería **sale del stock**. Desde ahí ya no se cambian las paradas.' },
  ],

  distribEntregas: [
    { title: 'El camión salió', body: 'Ahora se anota **qué pasó en cada parada**. Lo hace el chofer desde su celular, o vos cuando vuelve con los remitos.' },
    { target: 'ruta-deliver', title: 'Registrar entrega', body: 'Si se entregó todo, con cambios o nada, y **cómo pagó**. Si te equivocás, el botón pasa a decir **Corregir**.' },
    { target: 'ruta-contact', title: 'Mapa y llamar', body: 'Abre la dirección en el **mapa** del celular o **llama** al cliente.' },
    { target: 'ruta-many', title: 'Marcar varias', body: 'Si varias se entregaron sin problemas, elegilas y marcalas **todas juntas** con el mismo medio de pago.' },
    { target: 'ruta-settle', title: 'Volvió: rendir', body: 'Cuando el camión vuelve, se cuenta la plata: Ventra te dice **cuánto efectivo tiene que traer** y si falta o sobra.' },
  ],

  distribEntrega: [
    { target: 'entrega-status', title: '¿Qué pasó?', body: '**Entregado todo**; **Con cambios** si dejó menos (lo que vuelve se descuenta solo y, si había factura, sale la **nota de crédito**); o **No se entregó**.' },
    { target: 'entrega-pay', title: '¿Cómo pagó?', body: 'Efectivo, transferencia, **a cuenta** (queda en su cuenta corriente) o **una parte** de cada cosa.' },
    { target: 'entrega-prev', title: 'Lo que debía de antes', body: 'Si el cliente tenía deuda vieja, acá la ves y anotás si **pagó algo de eso**. Entra en la rendición y le baja la cuenta corriente.' },
    { target: 'entrega-save', title: 'Guardar', body: 'Queda anotado en la parada. Hasta que se rinde el reparto, **lo podés corregir**.' },
  ],

  distribRendir: [
    { target: 'rendir-summary', title: 'Lo que tiene que traer', body: 'Ventra suma lo anotado en cada parada: el **efectivo**, las transferencias y lo que quedó **a cuenta**.' },
        { target: 'rendir-expenses', title: 'Gastos del camino', body: 'Si el chofer pagó **nafta, peaje o comida** con lo cobrado, anotalo acá: se descuenta de lo que tiene que traer y queda como **gasto en la caja**.' },
    { target: 'rendir-cash', title: 'Contá la plata', body: 'Anotá el efectivo que **entregó el chofer** y ves al instante si **cierra justo**, falta o sobra.' },
    { target: 'rendir-undelivered', title: 'Lo que no se entregó', body: 'Elegí si esos pedidos **vuelven a pendientes** para otro reparto (con número nuevo) o **se cancelan**.' },
    { target: 'rendir-close', title: 'Cerrar el reparto', body: 'Lo cobrado entra a la **caja del día** (se abre sola si no había), lo que volvió va al **stock** y lo fiado a cada **cuenta corriente**.' },
  ],

  distribMostrador: [
    { target: 'pos-cliente', title: 'Siempre a nombre de un cliente', body: 'En la distribuidora cada venta va a un cliente: así sale en su **nota de venta**, su **remito** y su **cuenta corriente**.' },
    { target: 'pos-products', title: 'Bultos o unidades', body: 'Los productos con bulto se suman **de a bulto**. En el ticket lo podés **pasar a unidades** si lleva sueltas.' },
    { target: 'pos-confirm', title: 'Cobrar y dar el comprobante', body: 'En la ventana de cobro, **Nota y remito** (o **F8**) te muestra la nota de venta y el remito para **imprimir** o mandar por **WhatsApp**.' },
  ],
  // ─── Facturación electrónica ───
  fiscal: [
    { title: 'Facturar con ARCA desde Ventra', body: 'Se configura **una sola vez**, en 3 pasos. Después cada factura sale sola, con su **CAE**, sin entrar a la página de ARCA.' },
    { target: 'fiscal-estado', title: 'Qué te falta', body: 'Acá siempre te decimos **en qué paso estás** y qué hacer ahora.' },
    { target: 'fiscal-datos', title: 'Paso 1 · Tus datos', body: 'CUIT, razón social, si sos **monotributista** (factura C) o **responsable inscripto** (A y B) y los datos que van impresos. Están en tu **constancia de inscripción**.' },
    { target: 'fiscal-conexion', title: 'Paso 2 · Conectar con ARCA', body: 'Con **tu propio certificado** de ARCA: Ventra arma el pedido, vos lo subís a ARCA con tu clave fiscal y cargás el certificado. Te guiamos paso a paso. Al final, **Probar conexión** revisa todo sin emitir nada.' },
    { target: 'fiscal-activar', title: 'Paso 3 · Activar', body: 'Empezá en **modo prueba** (las facturas no valen) y, cuando veas que todo sale bien, pasá a **modo real**. Elegí si cada venta se factura **sola** o solo cuando el cliente la pide.' },
    { target: 'fiscal-comprobantes', title: 'Tus comprobantes', body: 'Todas las facturas y notas de crédito, las **ventas sin facturar** y lo que espera a ARCA. Con **Exportar** le pasás el libro del mes al contador.' },
    { title: 'Si ARCA no responde', body: 'La venta **sigue igual**: la factura queda en espera y sale sola cuando ARCA vuelve. Nunca se pierde ni sale dos veces.' },
  ],

} satisfies Record<string, Tour>;

export type TourId = keyof typeof TOURS;

export interface HelpEntry {
  tour: TourId;
  label: string;
  description: string;
  /** Solo se ofrece si aplica a este comercio */
  when?: (c: TourCtx) => boolean;
}

/** Pasos del recorrido para este comercio. */
export function tourSteps(id: TourId, c: TourCtx): TourStep[] {
  const t = TOURS[id] as Tour;
  return (typeof t === 'function' ? t(c) : t).filter(Boolean) as TourStep[];
}

const distribOn = (c: TourCtx) => !!c.biz.preorders;

/** Recorridos que ofrece el botón de ayuda en cada pantalla. */
export const ROUTE_HELP: Record<string, HelpEntry[]> = {
  '/pos': [
    { tour: 'pos', label: 'Primeros pasos', description: 'Cómo hacer tu primera venta' },
    { tour: 'posCaja', label: 'Caja y dinero', description: 'Cuentas corrientes, gastos, proveedores e historial' },
    { tour: 'posHerramientas', label: 'Herramientas del mostrador', description: 'Tickets en espera, devoluciones, celular y más' },
    { tour: 'posFerreteria', label: 'Ferretería', description: 'Clientes y gremios, presupuestos y acopios', when: (c) => !!(c.biz.quotes || c.biz.acopio || c.biz.tradePricing) },
    { tour: 'distribMostrador', label: 'Venta de mostrador', description: 'Cliente, bultos y nota con remito', when: distribOn },
    { tour: 'distrib', label: 'La distribuidora completa', description: 'Del pedido al reparto y la rendición', when: distribOn },
  ],
  '/hoy': [
    { tour: 'distrib', label: 'La distribuidora completa', description: 'Del pedido al reparto y la rendición, pantalla por pantalla' },
  ],
  '/preventa': [
    { tour: 'distribPreventa', label: 'Preventa', description: 'Los pedidos y cómo seguirlos' },
    { tour: 'distribPedidoCliente', label: 'Tomar un pedido: el cliente', description: 'Buscar el cliente y elegir la zona' },
    { tour: 'distribPedidoProductos', label: 'Tomar un pedido: los productos', description: 'Bultos, unidades y guardar' },
    { tour: 'distrib', label: 'La distribuidora completa', description: 'Del pedido al reparto y la rendición' },
  ],
  '/reparto': [
    { tour: 'distribReparto', label: 'Repartos', description: 'Armar y seguir cada camión' },
    { tour: 'distribArmar', label: 'Armar un reparto', description: 'Día, chofer y pedidos por localidad' },
    { tour: 'distribRuta', label: 'Antes de salir', description: 'Hojas de carga y de ruta, remitos y paradas' },
    { tour: 'distribEntregas', label: 'En la ruta', description: 'Registrar entregas, cobros y rendir' },
    { tour: 'distrib', label: 'La distribuidora completa', description: 'Del pedido al reparto y la rendición' },
  ],
  '/settings': [{ tour: 'settings', label: 'Centro de ajustes', description: 'Qué se configura en cada sección' }],
  '/fiscal': [{ tour: 'fiscal', label: 'Facturación electrónica', description: 'Cómo dejarla lista en 3 pasos' }],
  '/online-store': [{ tour: 'onlineStore', label: 'Tienda online', description: 'Cómo dejar lista tu tienda' }],
  '/agenda': [
    { tour: 'agendaGuia', label: 'Guía completa paso a paso', description: 'De cero a recibir turnos, con ejemplos de tu rubro' },
    { tour: 'agenda', label: 'Tu agenda', description: 'Ver, cargar, bloquear y avisar turnos' },
    { tour: 'agendaConfig', label: 'Configurar la agenda', description: 'Servicios, horarios y reglas de reserva' },
  ],
};

/** Atajos de teclado que lista la ayuda en cada pantalla. */
export const ROUTE_SHORTCUTS: Record<string, { group: string; keys: [string, string][] }[]> = {
  '/pos': [
    {
      group: 'Barra superior',
      keys: [
        ['F8', 'Abrir caja / estado de caja'],
        ['F5', 'Cobro de cuenta corriente'],
        ['F6', 'Historial de ventas'],
        ['F7', 'Gastos'],
        ['F9', 'Proveedores'],
        ['F10', 'Mi usuario'],
        ['F11', 'Pantalla completa'],
        ['F12', 'Panel de administración'],
      ],
    },
    {
      group: 'Venta',
      keys: [
        ['F1', 'Venta rápida (también con el código 1)'],
        ['Enter', 'Agregar lo buscado · con el buscador vacío, cobrar'],
        ['Shift + Enter', 'Elegir la cantidad antes de agregar (también Shift + clic)'],
        ['+ / −', 'Cantidad del último producto'],
        ['F2', 'Pausar ticket'],
        ['Shift + F2', 'Ver ventas en espera (↑ ↓ y Enter para reanudar)'],
        ['Shift + Supr', 'Vaciar el ticket actual'],
        ['F3', 'Calculadora'],
        ['F4', 'Reimprimir último ticket'],
        ['Esc', 'Cerrar ventanas'],
      ],
    },
    {
      group: 'Ventana de cobro',
      keys: [
        ['1, 2, 3…', 'Elegir medio de pago'],
        ['Enter', 'Finalizar venta'],
      ],
    },
  ],
};
