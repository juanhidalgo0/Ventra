import { addDays, atRisk, canDo, comebackDue, daysSince, freeStarts, localNow, nextOf, type AgendaClient, type AgendaConfig, type AgendaService, type AgendaStaff, type Booking } from '../../services/agenda';

/** Desde qué minuto de ese día se puede reservar online (la anticipación mínima puede caer en otro día) */
function minStartOf(agenda: AgendaConfig, dateKey: string) {
  const now = localNow();
  const days = Math.round((Date.parse(`${dateKey}T00:00:00Z`) - Date.parse(`${now.dateKey}T00:00:00Z`)) / 86400000);
  return Math.max(0, now.min + Math.max(0, Number(agenda.minNoticeMin) || 0) - days * 1440);
}

/** Los horarios que un cliente puede reservar ese día en la página, de cada persona, con el servicio más corto que hace. */
export function openSlots(agenda: AgendaConfig, dateKey: string, bookings: Booking[]) {
  const min = minStartOf(agenda, dateKey);
  const day = bookings.filter((b) => b.dateKey === dateKey);
  const inReach = dateKey <= addDays(localNow().dateKey, agenda.maxDaysAhead || 30);
  return agenda.staff.filter((s) => s.active !== false).map((staff) => {
    const service = agenda.services.filter((s) => s.active !== false && canDo(staff, s)).sort((a, b) => a.durationMin - b.durationMin)[0];
    return { staff, starts: service && inReach ? freeStarts(agenda, staff, service, dateKey, day, min) : [] };
  });
}

export interface GapOffer { client: AgendaClient; staff: AgendaStaff; service: AgendaService; start: number }

/**
 * A quién ofrecerle los lugares libres de un día: clientes con teléfono y sin turno a los que les toca volver (primero) o
 * que hace rato no vienen, cada uno con su servicio y, si se puede, con quien lo atiende siempre. Dos clientes no reciben
 * el mismo horario mientras haya otros.
 */
export function gapOffers(agenda: AgendaConfig, dateKey: string, bookings: Booking[], clients: AgendaClient[], today: string, max = 12): GapOffer[] {
  const open = openSlots(agenda, dateKey, bookings).filter((x) => x.starts.length);
  if (!open.length) return [];
  const day = bookings.filter((b) => b.dateKey === dateKey);
  const min = minStartOf(agenda, dateKey);
  const score = (c: AgendaClient) => (comebackDue(c, today) ? 2000 : atRisk(c, today) ? 1000 : 0) + Math.min(500, daysSince(c.lastVisit!, today)) + (c.visits || 0) * 5;
  const people = clients.filter((c) => c.phone && c.lastVisit && !nextOf(c, today) && (c.dueNotifiedFor == null || c.dueNotifiedFor !== (c.dueDate || ''))
    && (comebackDue(c, today) || daysSince(c.lastVisit, today) >= 21) && daysSince(c.lastVisit, today) <= 365)
    .sort((a, b) => score(b) - score(a));
  const given: { id: string; s: number; e: number }[] = [];
  const out: GapOffer[] = [];
  for (const client of people) {
    const order = [...open].sort((a, b) => Number(b.staff.id === client.lastStaffId) - Number(a.staff.id === client.lastStaffId));
    const pick = (repeat: boolean): GapOffer | null => {
      for (const { staff } of order) {
        const service = agenda.services.find((s) => s.id === client.lastServiceId && s.active !== false && canDo(staff, s));
        if (!service) continue;
        const start = freeStarts(agenda, staff, service, dateKey, day, min)
          .find((t) => repeat || !given.some((g) => g.id === staff.id && t < g.e && g.s < t + service.durationMin));
        if (start != null) return { client, staff, service, start };
      }
      return null;
    };
    const found = pick(false) || pick(true);
    if (!found) continue;
    given.push({ id: found.staff.id, s: found.start, e: found.start + found.service.durationMin });
    out.push(found);
    if (out.length >= max) break;
  }
  return out;
}
