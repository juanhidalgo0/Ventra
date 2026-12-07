// Comercios inventados que aparecen en las capturas de las páginas por rubro.
const { comida } = require('./comida-svg');
const dia = (open, from, to) => ({ open, from, to, ranges: open ? [{ from, to }] : [] });
const semana = (from, to, cerrados = [0]) => [0, 1, 2, 3, 4, 5, 6].map((d) => dia(!cerrados.includes(d), from, to));
const base = { claimed: true, isPublished: true, isDemo: false, ownerUid: 'x', catalogParts: 0 };

const barberHoras = semana('10:00', '20:00');
const barberia = {
  slug: 'barberia-navaja',
  cfg: { ...base, subdomain: 'barberia-navaja', businessName: 'Barbería Navaja', storeName: 'Barbería Navaja', rubro: 'SERVICIOS', primaryColor: '#23272F', brandColor: '#23272F',
    description: 'Cortes, degradé y barba. Lunes a sábado de 10 a 20.', address: 'Av. Mitre 1240, Quilmes', whatsappNumber: '1100000000', hours: barberHoras,
    agenda: { enabled: true, kind: 'barberia', slotStepMin: 30, bufferMin: 0, minNoticeMin: 60, maxDaysAhead: 30, autoConfirm: true,
      services: [['corte', 'Corte', 18000, 30], ['cyb', 'Corte y barba', 22000, 45], ['barba', 'Arreglo de barba', 13000, 30], ['degrade', 'Degradé con diseño', 21000, 45], ['color', 'Color platinado', 70000, 180]].map(([id, name, price, durationMin]) => ({ id, name, price, durationMin, staffIds: [], active: true })),
      staff: [['tomi', 'Tomi', '#23272F'], ['nico', 'Nico', '#B3261E'], ['fede', 'Fede', '#2A5C9A']].map(([id, name, color]) => ({ id, name, color, hours: barberHoras, active: true })) } },
  ocupado: function (k) { var o = []; [600, 690, 780, 840, 960, 1050].forEach(function (t, i) { o.push({ staffId: 'tomi', s: t, e: t + 45 }); if (i % 2) o.push({ staffId: 'nico', s: t, e: t + 60 }); }); return o; },
};

const P = (productId, name, price, category, img, rank, description = '') => ({ productId, name, price, category, inStock: true, unit: 'UNIT', description, imageUrl: img ? `/img/${img}.svg` : '', ...(rank ? { rank } : {}) });
const abierto = [0, 1, 2, 3, 4, 5, 6].map(() => ({ open: true, from: '19:00', to: '23:30', ranges: [{ from: '19:00', to: '23:30' }] }));
const comidas = {
  slug: 'lo-de-beto', imagenes: comida,
  cfg: { ...base, subdomain: 'lo-de-beto', businessName: 'Lo de Beto', storeName: 'Lo de Beto', rubro: 'GASTRONOMIA', primaryColor: '#C8321F', brandColor: '#C8321F',
    description: 'Hamburguesas y pizzas. Delivery y retiro.', address: 'San Martín 455, Lanús', whatsappNumber: '1100000000', hours: abierto, catalogParts: 1, pickupEnabled: true, deliveryEnabled: true, deliveryCost: 1800, freeDeliveryFrom: 40000, paymentMethods: ['Efectivo', 'Transferencia'],
    extraGroups: [{ id: 'ex', name: 'Sumale', min: 0, max: 3, options: [{ id: 'pan', name: 'Panceta', price: 1800 }, { id: 'hue', name: 'Huevo', price: 1200 }, { id: 'che', name: 'Doble cheddar', price: 1500 }], categories: ['HAMBURGUESAS'], productIds: [], active: true }] },
  items: [
    P('h1', 'Doble cheddar y panceta', 14900, 'HAMBURGUESAS', 'doble', 1, 'Dos medallones, cheddar y panceta crocante. Con papas.'),
    P('h2', 'Clásica', 11900, 'HAMBURGUESAS', 'clasica', 3, 'Lechuga, tomate y cheddar. Con papas.'),
    P('h3', 'Veggie de lentejas', 11500, 'HAMBURGUESAS', 'veggie', 0, 'Medallón de lentejas, tomate y verdes.'),
    P('p1', 'Muzzarella', 15500, 'PIZZAS', 'muzza', 2, 'Ocho porciones, aceitunas verdes.'),
    P('p2', 'Napolitana', 17500, 'PIZZAS', 'napo', 5, 'Tomate, ajo y albahaca.'),
    P('e1', 'Docena de empanadas', 19800, 'EMPANADAS', 'empanadas', 4, 'Carne, pollo o jamón y queso.'),
    P('f1', 'Papas con cheddar', 8900, 'PARA PICAR', 'papas', 6, ''),
    P('b1', 'Gaseosa 1,5 L', 4200, 'BEBIDAS', 'cola', 0, ''),
    P('b2', 'Cerveza tirada', 4900, 'BEBIDAS', 'birra', 0, ''),
    P('d1', 'Flan con dulce', 4500, 'POSTRES', 'flan', 0, ''),
  ],
};
// ── Comercios que dan turnos ── servicios: [id, nombre, precio, minutos] · equipo: [id, nombre, color, horario]
const turnos = (slug, nombre, kind, color, { descripcion, direccion, horas, servicios, equipo, paso = 30, sena, ocupado }) => ({ slug, ocupado,
  cfg: { ...base, subdomain: slug, businessName: nombre, storeName: nombre, rubro: 'SERVICIOS', primaryColor: color, brandColor: color, description: descripcion, address: direccion, whatsappNumber: '1100000000', hours: horas,
    agenda: { enabled: true, kind, slotStepMin: paso, bufferMin: 0, minNoticeMin: 60, maxDaysAhead: 30, autoConfirm: true, ...(sena ? { deposit: { enabled: true, ...sena } } : {}),
      services: servicios.map(([id, name, price, durationMin, staffIds = []]) => ({ id, name, price, durationMin, staffIds, active: true })),
      staff: equipo.map(([id, name, c]) => ({ id, name, color: c, hours: horas, active: true })) } } });

const unas = turnos('mimi-nails', 'Mimi Nails', 'unas', '#B4235A', { descripcion: 'Semi, kapping y esculpidas. Con turno.', direccion: 'Belgrano 318, Ramos Mejía', horas: semana('09:00', '19:00', [0, 1]), sena: { mode: 'fixed', value: 5000 },
  servicios: [['semi', 'Semipermanente', 19000, 60], ['kap', 'Kapping', 24000, 75], ['soft', 'Soft gel', 29000, 90], ['esc', 'Esculpidas', 34000, 120], ['ret', 'Retiro', 9000, 30], ['pedi', 'Belleza de pies', 22000, 60]], equipo: [['mimi', 'Mimi', '#B4235A']],
  ocupado: function () { return [{ staffId: 'mimi', s: 540, e: 600 }, { staffId: 'mimi', s: 690, e: 810 }, { staffId: 'mimi', s: 930, e: 1020 }]; } });

const tatuajes = turnos('tinta-brava', 'Tinta Brava', 'tatuajes', '#171412', { descripcion: 'Tradicional, línea fina y blackwork.', direccion: 'Güemes 2210, Rosario', horas: semana('11:00', '20:00', [0, 1]), sena: { mode: 'percent', value: 30 },
  servicios: [['cons', 'Consulta', 0, 30], ['chico', 'Chico, hasta 5 cm', 60000, 60], ['med', 'Mediano, hasta 12 cm', 140000, 150], ['gra', 'Grande, hasta 20 cm', 240000, 240], ['ses', 'Sesión completa', 380000, 420]], equipo: [['vera', 'Vera', '#171412'], ['rulo', 'Rulo', '#9A6A00']],
  ocupado: function () { return [{ staffId: 'vera', s: 660, e: 810 }, { staffId: 'rulo', s: 840, e: 1020 }]; } });

const canchas = turnos('la-redonda', 'La Redonda', 'deportes', '#14532D', { descripcion: 'Fútbol 5 y pádel. Vestuarios, buffet y estacionamiento.', direccion: 'Ruta 8 km 34, San Miguel', horas: semana('14:00', '00:00', []), paso: 60, sena: { mode: 'percent', value: 25 },
  servicios: [['f5', 'Fútbol 5', 48000, 60, ['c1', 'c2']], ['pad', 'Pádel 90 minutos', 30000, 90, ['p1']], ['f5l', 'Fútbol 5, hora y media', 69000, 90, ['c1', 'c2']]], equipo: [['c1', 'Cancha 1', '#14532D'], ['c2', 'Cancha 2, techada', '#B45309'], ['p1', 'Pádel', '#1D4E89']],
  ocupado: function () { return [{ staffId: 'c1', s: 1140, e: 1260 }, { staffId: 'c2', s: 1200, e: 1320 }, { staffId: 'c1', s: 1080, e: 1140 }, { staffId: 'c2', s: 1080, e: 1140 }]; } });

const lavadero = turnos('brillo-lavadero', 'Brillo Lavadero', 'lavadero', '#0B5E9A', { descripcion: 'Lavado a mano. Autos, camionetas y motos.', direccion: 'Colón 1560, Bahía Blanca', horas: semana('08:00', '18:00'), sena: { mode: 'fixed', value: 4000 },
  servicios: [['auto', 'Lavado de auto', 16000, 45], ['cam', 'Lavado de camioneta', 22000, 60], ['comp', 'Lavado completo', 32000, 90], ['tap', 'Limpieza de tapizado', 95000, 180], ['moto', 'Lavado de moto', 10000, 30]], equipo: [['b1', 'Box 1', '#0B5E9A'], ['b2', 'Box 2', '#D97706']],
  ocupado: function () { return [{ staffId: 'b1', s: 480, e: 660 }, { staffId: 'b2', s: 540, e: 720 }, { staffId: 'b1', s: 840, e: 900 }, { staffId: 'b2', s: 840, e: 930 }]; } });

// Canchas y lavadero: precio de noche, jugadores, vehículos y extras
Object.assign(canchas.cfg.agenda, { rates: [{ id: 'n', name: 'De noche', days: [0, 1, 2, 3, 4, 5, 6], from: '20:00', to: '00:00', mode: 'percent', value: 15, serviceIds: ['f5', 'f5l'] }], extras: [{ id: 'pech', name: 'Pecheras', price: 2000, durationMin: 0, serviceIds: ['f5', 'f5l'] }, { id: 'pal', name: 'Paletas y pelotas', price: 4000, durationMin: 0, serviceIds: ['pad'] }] });
[10, 4, 10].forEach((n, i) => { canchas.cfg.agenda.services[i].players = n; });
Object.assign(canchas.cfg.agenda.staff[1], { name: 'Cancha 2', roof: true, role: 'Techada' });
Object.assign(lavadero.cfg.agenda, { sizes: [{ id: 'auto', name: 'Auto' }, { id: 'cam', name: 'Camioneta o SUV' }, { id: 'moto', name: 'Moto' }], extras: [{ id: 'cera', name: 'Cera', price: 8000, durationMin: 20 }, { id: 'motor', name: 'Lavado de motor', price: 10000, durationMin: 20 }, { id: 'perf', name: 'Perfumado', price: 3000, durationMin: 0 }],
  rates: [{ id: 'm', name: 'Martes de promo', days: [2], from: '08:00', to: '18:00', mode: 'percent', value: -15 }],
  services: [['lav', 'Lavado', 'Por fuera y aspirado', [16000, 45], [22000, 60], [10000, 30]], ['comp', 'Lavado completo', 'Por dentro y por fuera', [32000, 90], [42000, 120]], ['tap', 'Limpieza de tapizado', 'Butacas y alfombras', [95000, 180], [120000, 240]]].map(([id, name, description, ...z]) => ({ id, name, description, price: z[0][0], durationMin: z[0][1], staffIds: [], active: true, sizes: Object.fromEntries(['auto', 'cam', 'moto'].map((k, i) => [k, z[i] ? { price: z[i][0], durationMin: z[i][1] } : { price: 0, durationMin: 30, off: true }])) })) });

module.exports = { barberia, comida: comidas, unas, tatuajes, canchas, lavadero };
