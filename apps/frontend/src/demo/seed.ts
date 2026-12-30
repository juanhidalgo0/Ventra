// SOLO DEMO PÚBLICA: datos de ejemplo de la tienda y la agenda, guardados en el navegador del
// visitante por la Firestore local (firebase/firestore.ts). Nada de esto existe en el Firebase real.
import { localNow, addDays, startAtMs } from '../services/agendaCore';
import { AGENDA_TEMPLATES } from '../services/agendaTemplates';
import { readDemoLink } from './link';
import { summarize, type Consulta } from '../services/nutriCore';

export const DEMO_UID = 'demo_owner';
export const DEMO_STORE_ID = 'store_demo';

const week = (from: string, to: string, closedSunday = true) =>
  [0, 1, 2, 3, 4, 5, 6].map((d) => ({ open: !(closedSunday && d === 0), from, to }));

export function seedDemoData(put: (path: string, data: Record<string, any>) => void) {
  const now = Date.now();
  const staff = [
    { id: 'st_lu', name: 'Lucía', color: '#DB2777', hours: week('09:00', '18:00'), active: true },
    { id: 'st_ma', name: 'Martín', color: '#2563EB', hours: week('12:00', '20:00'), active: true },
  ];
  const services = [
    { id: 'sv_consulta', name: 'Consulta', durationMin: 30, price: 9000, active: true },
    { id: 'sv_sesion', name: 'Sesión completa', durationMin: 90, price: 28000, staffIds: ['st_lu'], active: true },
    { id: 'sv_seguimiento', name: 'Seguimiento', durationMin: 30, price: 6000, staffIds: ['st_ma'], active: true },
  ];

  // Link del bot: el nombre del negocio y los servicios de su rubro en lugar de los genéricos
  const link = readDemoLink();
  const template = link?.agenda ? AGENDA_TEMPLATES.find((t) => t.id === link.agenda) : undefined;
  template?.services.slice(0, 3).forEach((s, i) => { Object.assign(services[i], { name: s.name, durationMin: Math.min(s.durationMin, 90), price: 5000 + Math.round((Math.min(s.durationMin, 90) * 350) / 500) * 500 }); });

  put(`ventra_stores/${DEMO_STORE_ID}`, {
    businessName: link?.name || 'Ventra Demo',
    rubro: 'OTRO',
    subdomain: 'demo',
    whatsappNumber: '',
    primaryColor: '#0E6E52',
    secondaryColor: '#1e293b',
    isPublished: false,
    description: 'Tienda y turnos de ejemplo',
    hours: week('09:00', '20:00'),
    pickupEnabled: true,
    paymentMethods: ['Efectivo', 'Transferencia'],
    showOutOfStock: true,
    agenda: { enabled: true, loyalty: { enabled: true, every: 5, percent: 50 }, cancelNoticeMin: 120, ...(template ? { kind: template.id } : {}), services, staff, slotStepMin: 30, bufferMin: 0, minNoticeMin: 60, maxDaysAhead: 30, autoConfirm: true },
    ownerUid: DEMO_UID,
    claimed: true,
    createdAt: { __ts: now },
    updatedAt: { __ts: now },
  });

  const { dateKey: today, min: nowMin } = localNow();
  const clients = [
    ['Sofía Gómez', '11 5555-0101', 'sofia@ejemplo.com'], ['Diego Pérez', '11 5555-0102', 'diego@ejemplo.com'], ['Valentina Ruiz', '11 5555-0103', 'valentina@ejemplo.com'],
    ['Tomás Díaz', '11 5555-0104', 'tomas@ejemplo.com'], ['Camila López', '11 5555-0105', 'camila@ejemplo.com'], ['Martina Gil', '11 5555-0106', 'martina@ejemplo.com'],
  ];
  const bookings: [number, number, number, number, string][] = [
    // [día relativo, hora (min), cliente, servicio, estado]
    // Historia de dos meses: la tarjeta de turnos (Sofía ya ganó el premio) y a quién le toca volver (Martina)
    [-58, 600, 0, 0, 'DONE'], [-44, 660, 0, 0, 'DONE'], [-30, 600, 0, 0, 'DONE'], [-16, 720, 0, 0, 'DONE'], [-40, 780, 1, 0, 'DONE'],
    [-21, 840, 1, 2, 'DONE'], [-56, 900, 3, 0, 'DONE'], [-28, 900, 3, 0, 'DONE'], [-10, 600, 2, 1, 'DONE'], [-7, 780, 4, 0, 'DONE'],
    [-86, 960, 5, 0, 'DONE'], [-58, 960, 5, 0, 'DONE'], [-30, 960, 5, 0, 'DONE'],
    [-2, 600, 0, 0, 'DONE'], [-1, 660, 1, 2, 'DONE'], [-1, 720, 3, 0, 'NO_SHOW'],
    [0, 600, 2, 1, 'CONFIRMED'], [0, 780, 4, 0, 'CONFIRMED'], [0, 840, 1, 2, 'PENDING'],
    [1, 630, 0, 1, 'CONFIRMED'], [1, 900, 3, 0, 'CONFIRMED'], [2, 720, 4, 2, 'CONFIRMED'],
  ];
  const firstOf = clients.map((_, ci) => bookings.reduce((a, b, i) => (b[2] === ci && (a < 0 || b[0] < bookings[a][0]) ? i : a), -1));
  bookings.forEach(([day, start, ci, si, planned], i) => {
    const sv = services[si];
    // Lo de hoy que ya pasó figura atendido y cobrado: así Cobros y el cierre del día tienen algo para mostrar
    const status = day === 0 && planned === 'CONFIRMED' && start + sv.durationMin <= nowMin ? 'DONE' : planned;
    const st = sv.staffIds ? staff.find((s) => s.id === sv.staffIds![0])! : start < 720 ? staff[0] : staff[i % 2];
    const dateKey = addDays(today, day);
    const [name, phone, email] = clients[ci];
    put(`ventra_stores/${DEMO_STORE_ID}/bookings/demo_b${i}`, {
      kind: 'booking', dateKey, startMin: start, endMin: start + sv.durationMin,
      startAt: { __ts: startAtMs(dateKey, start) },
      staffId: st.id, staffName: st.name, serviceId: sv.id, serviceName: sv.name, durationMin: sv.durationMin, price: sv.price,
      customerName: name, customerPhone: phone, customerEmail: email, customerPhoneKey: phone.replace(/\D/g, '').slice(-10), customerNote: '',
      code: `D${i}X${ci}`, status, source: i % 3 === 0 ? 'online' : 'manual', channel: ['instagram', 'whatsapp', 'instagram', 'google'][ci % 4], ...(firstOf[ci] === i ? { firstTime: true } : {}),
      ...(status === 'DONE' ? { payment: { method: ['Efectivo', 'Transferencia', 'Mercado Pago'][i % 3], amount: sv.price, at: { __ts: startAtMs(dateKey, start + sv.durationMin) } } } : {}),
      createdAt: { __ts: now },
    });
  });

  // Consultorio de nutrición: tres pacientes con sus controles, para ver la evolución sin cargar nada
  const patients: [string, string, string, string, number, [number, number, number][]][] = [
    // [nombre, teléfono, objetivo, obra social, altura en cm, [días atrás, peso, cintura]]
    ['Lucía Fernández', '11 5555-0301', 'Bajar de peso', 'OSDE', 164, [[84, 78.5, 92], [56, 76.8, 90], [28, 75.1, 88], [1, 73.9, 86]]],
    ['Martín Sosa', '11 5555-0302', 'Ganar masa muscular', 'Particular', 178, [[42, 70.2, 80], [14, 71.4, 80]]],
    ['Carla Benítez', '11 5555-0303', 'Comer más ordenado (celiaquía)', 'Swiss Medical', 158, [[7, 61.0, 74]]],
  ];
  patients.forEach(([name, phone, goal, obra, height, controls], pi) => {
    const pid = `demo_p${pi}`;
    const consultas = controls.map(([ago, weight, waist], ci) => ({
      id: `demo_c${pi}_${ci}`, dateKey: addDays(today, -ago), first: ci === 0, weight, waist, height,
      progress: ci === 0 ? '' : 'Viene cumpliendo el plan casi todos los días.',
      assessment: ci === 0 ? `Primera consulta. Objetivo: ${goal.toLowerCase()}.` : 'Buena evolución, se ajustan porciones.',
      plan: 'Cuatro comidas, dos frutas por día y 2 litros de agua.',
      // Carla vuelve hoy: así se ve el aviso para recordarle el control
      nextControl: ci === controls.length - 1 ? addDays(today, pi === 2 ? 0 : 21 - ago) : addDays(today, -controls[ci + 1][0]),
      coverage: obra === 'Particular' ? { type: 'particular' } : { type: 'obra_social', name: obra },
    })) as Consulta[];
    put(`ventra_stores/${DEMO_STORE_ID}/nutri_patients/${pid}`, {
      name, phone, goal, obraSocial: obra === 'Particular' ? '' : obra, sex: pi === 1 ? 'M' : 'F', activity: pi === 1 ? 'intensa' : 'moderada',
      ...summarize(consultas, today), createdAt: { __ts: now - controls[0][0] * 864e5 }, updatedAt: { __ts: now },
    });
    for (const c of consultas) {
      const { id, ...rest } = c;
      put(`ventra_stores/${DEMO_STORE_ID}/nutri_patients/${pid}/consultas/${id}`, { ...rest, createdAt: { __ts: now } });
    }
  });
}
