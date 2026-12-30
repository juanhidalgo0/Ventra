import { collection, doc, query, where, orderBy, limit, onSnapshot, updateDoc, setDoc, getDoc, writeBatch, deleteField, serverTimestamp } from 'firebase/firestore';
import { ref as storageRef, uploadBytes, getBlob } from 'firebase/storage';
import { getVentraDb, getVentraStorage, ensureVentraSession } from './ventraFirebase';
import { fetchClientBookings } from './agenda';
import { localNow, nameKeyOf, phoneKeyOf, type AgendaMove, type AgendaClient, type Booking, type ClientFicha, type WaitlistEntry } from './agendaCore';

/**
 * Agenda Pro (docs/plan-agenda-pro.md): lista de espera, "te toca" y ficha del cliente.
 * La lógica pura está en agendaCore.ts; la de la nube en firebase/functions/agenda-pro.js.
 */

const storeDoc = (storeId: string) => doc(getVentraDb(), 'ventra_stores', storeId);

/** Lista de espera de hoy en adelante (los que esperan o tienen un lugar ofrecido), en vivo */
export function subscribeWaitlist(storeId: string, onChange: (list: WaitlistEntry[]) => void) {
  let unsub: (() => void) | null = null, cancelled = false;
  ensureVentraSession().then(() => {
    if (cancelled) return;
    const q = query(collection(storeDoc(storeId), 'agenda_waitlist'), where('dateKey', '>=', localNow().dateKey));
    unsub = onSnapshot(q, (snap) => {
      onChange(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }) as WaitlistEntry).filter((e) => e.status === 'waiting' || e.status === 'offered'));
    }, (err) => { console.warn('[Agenda] Error escuchando la lista de espera:', err.message); onChange([]); });
  }).catch(() => onChange([]));
  return () => { cancelled = true; unsub?.(); };
}

/** Lo saca de la lista de espera (queda guardado como "gone", no se borra) */
export async function removeFromWaitlist(storeId: string, id: string) {
  await updateDoc(doc(storeDoc(storeId), 'agenda_waitlist', id), { status: 'gone', updatedAt: serverTimestamp() });
}
/** El dueño le avisó a mano del lugar libre */
export async function markWaitlistNotified(storeId: string, id: string) {
  await updateDoc(doc(storeDoc(storeId), 'agenda_waitlist', id), { 'offer.via': 'owner', 'offer.notifiedAt': serverTimestamp() }).catch(() => {});
}

/** Ya se le avisó que le tocaba volver: no vuelve a aparecer hasta su próxima visita */
export async function markComebackSent(storeId: string, c: AgendaClient) {
  await setDoc(doc(storeDoc(storeId), 'agenda_clients', c.key), { dueNotifiedFor: c.dueDate || '', dueNotifiedAt: serverTimestamp(), dueNotifiedBy: 'owner' }, { merge: true });
}

/** Ya se lo saludó por el cumpleaños de ese año */
export async function markBirthGreeted(storeId: string, c: AgendaClient, year: string) {
  await setDoc(doc(storeDoc(storeId), 'agenda_clients', c.key), { birthGreeted: year }, { merge: true });
}
export async function saveClientBirth(storeId: string, c: AgendaClient, birth: string) {
  await ensureVentraSession();
  await setDoc(doc(storeDoc(storeId), 'agenda_clients', c.key), { birth: birth || deleteField(), key: c.key }, { merge: true });
}

/**
 * Une dos fichas del mismo cliente: los turnos de `other` pasan a `keep` (queda anotado en cada turno de quién venían) y se
 * juntan las notas, el cumpleaños y las faltas perdonadas. El resumen lo recalcula la nube con cada turno que cambia.
 * Los turnos van primero: si se corta a la mitad no se pierde nada, y se puede volver a unir.
 */
export async function mergeClients(storeId: string, keep: AgendaClient, other: AgendaClient) {
  await ensureVentraSession();
  const store = storeDoc(storeId), fichas = collection(store, 'agenda_fichas'), clients = collection(store, 'agenda_clients');
  const list = await fetchClientBookings(storeId, other.key, other.name);
  for (let i = 0; i < list.length; i += 400) {
    const batch = writeBatch(getVentraDb());
    for (const b of list.slice(i, i + 400)) {
      batch.update(doc(store, 'bookings', b.id), {
        customerName: keep.name, customerNameKey: nameKeyOf(keep.name), customerPhone: keep.phone || '', customerPhoneKey: phoneKeyOf(keep.phone),
        mergedFrom: { name: b.customerName || '', phone: b.customerPhone || '' },
      });
    }
    await batch.commit();
  }
  const [fk, fo] = await Promise.all([getDoc(doc(fichas, keep.key)), getDoc(doc(fichas, other.key))]);
  const join = (a?: string, b?: string) => [a, b].map((x) => (x || '').trim()).filter((x, i, l) => x && l.indexOf(x) === i).join('\n').slice(0, 1000);
  const note = join(keep.note, other.note), team = join(fk.data()?.note, fo.data()?.note);
  const forgiven = (Number((keep as any).noShowForgiven) || 0) + (Number((other as any).noShowForgiven) || 0);
  const batch = writeBatch(getVentraDb());
  batch.set(doc(clients, keep.key), { key: keep.key, ...(note ? { note } : {}), ...(keep.birth || other.birth ? { birth: keep.birth || other.birth } : {}), ...(forgiven ? { noShowForgiven: forgiven } : {}) }, { merge: true });
  if (team && team !== (fk.data()?.note || '')) batch.set(doc(fichas, keep.key), { key: keep.key, name: keep.name, note: team, noteBy: fk.data()?.noteBy || fo.data()?.noteBy || '' }, { merge: true });
  batch.delete(doc(clients, other.key));
  if (fo.exists()) batch.delete(doc(fichas, other.key));
  await batch.commit();
  return list.length;
}

/** Los últimos `max` movimientos de los turnos, en vivo (solo el dueño) */
export function subscribeMoves(storeId: string, max: number, onChange: (list: AgendaMove[]) => void, onError?: () => void) {
  let unsub: (() => void) | null = null, cancelled = false;
  ensureVentraSession().then(() => {
    if (cancelled) return;
    unsub = onSnapshot(query(collection(storeDoc(storeId), 'agenda_log'), orderBy('at', 'desc'), limit(max)),
      (snap) => onChange(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }) as AgendaMove)),
      (err) => { console.warn('[Agenda] Error leyendo los movimientos:', err.message); onError?.(); });
  }).catch(() => onError?.());
  return () => { cancelled = true; unsub?.(); };
}

// ─── Ficha del cliente ───

/** Ficha del cliente para todo el equipo (agenda_fichas/{clave}), en vivo */
export function subscribeFicha(storeId: string, key: string, onChange: (f: ClientFicha | null) => void) {
  let unsub: (() => void) | null = null, cancelled = false;
  ensureVentraSession().then(() => {
    if (cancelled) return;
    unsub = onSnapshot(doc(storeDoc(storeId), 'agenda_fichas', key), (d) => onChange(d.exists() ? ({ key, ...(d.data() as any) }) : null),
      (err) => { console.warn('[Agenda] Error leyendo la ficha:', err.message); onChange(null); });
  }).catch(() => onChange(null));
  return () => { cancelled = true; unsub?.(); };
}

/** Nota general de la ficha (la ve todo el equipo) */
export async function saveFichaNote(storeId: string, key: string, note: string, by: string) {
  await ensureVentraSession();
  await setDoc(doc(storeDoc(storeId), 'agenda_fichas', key), { note: note.trim().slice(0, 1000), noteBy: by.slice(0, 60), noteAt: serverTimestamp() }, { merge: true });
}

/** Nota y fotos de esta visita: van en el turno y la nube las pasa a la ficha (ventraBookingWritten) */
export async function saveVisit(storeId: string, b: Booking, v: { visitNote: string; visitPhotos: string[] }) {
  await ensureVentraSession();
  await updateDoc(doc(storeDoc(storeId), 'bookings', b.id), { visitNote: v.visitNote.trim().slice(0, 600), visitPhotos: v.visitPhotos.slice(0, 3) });
}

/** Sube una foto de la ficha (privada: solo el dueño y el equipo). Devuelve la ruta de Storage, no un link público. */
export async function uploadFichaPhoto(storeId: string, clientKey: string, dataUrl: string): Promise<string> {
  await ensureVentraSession();
  const blob = await (await fetch(dataUrl)).blob();
  const path = `ventra_private/${storeId}/fichas/${clientKey}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}.jpg`;
  await uploadBytes(storageRef(getVentraStorage(), path), blob, { contentType: 'image/jpeg' });
  return path;
}

const photoCache = new Map<string, Promise<string>>();
/** Muestra una foto privada: se baja con la sesión (pasa por las reglas) y se ve con un link local */
export function fichaPhotoUrl(path: string): Promise<string> {
  if (/^(https?:|data:|blob:)/.test(path)) return Promise.resolve(path);
  if (!photoCache.has(path)) {
    photoCache.set(path, ensureVentraSession().then(() => getBlob(storageRef(getVentraStorage(), path))).then((b) => URL.createObjectURL(b))
      .catch((err) => { photoCache.delete(path); throw err; }));
  }
  return photoCache.get(path)!;
}

export { shrinkFichaPhoto } from './agendaProShrink';
