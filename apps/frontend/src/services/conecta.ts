/**
 * Ventra Conecta en la app del comercio (docs/prompt-ventra-conecta.md).
 *
 * Se LEE en vivo de Firestore (ventra_conecta/{storeId}/…: las reglas dejan leer al comercio) y todo lo que
 * CAMBIA pasa por la función ventraConecta (así queda el registro de actividad y se respetan las reglas de Meta).
 *
 * Dos formas de datos con la misma interfaz:
 *  - 'nube': la real (Firestore + ventraConecta);
 *  - 'ejemplo': en memoria con charlas de muestra (la demo pública y la vista previa de desarrollo). No sale nada.
 */
import { IS_DEMO_BUILD } from '../demo/flag';
import { useEffect, useState } from 'react';
import { useAuthStore } from '../stores/authStore';

export type ChannelId = 'ig' | 'fb' | 'wa' | 'web' | 'tg';
export type MsgBy = 'user' | 'bot' | 'human' | 'auto' | 'note';
export interface ConectaMsg { id: string; by: MsgBy; text: string; at: number; who?: string | null; via?: string | null; attachments?: string[]; images?: string[] }
/** "Enseñáselo a la IA": lo que contestó el comercio a una pregunta, para que la IA lo conteste sola */
export interface Lesson { q: string; a: string; at: number | null; by: string | null }
/** Resumen de la semana (acción "stats") */
export interface WeekStats {
  days: { day: string; in: number; ai: number; toYou: number; byYou: number }[];
  total: { in: number; ai: number; toYou: number; byYou: number; orders: number };
  savedMin: number; topics: { t: string; n: number }[];
}
export interface Assignee { id: string; name: string }
export interface ConectaConv {
  id: string; channel: ChannelId; peer?: string; name?: string | null; username?: string | null; pic?: string | null;
  status: 'open' | 'closed'; needsHuman: boolean; needsHumanWhy?: string | null; unread: number;
  last: { by: MsgBy; text: string; at: number } | null; assignee: Assignee | null;
  pausedUntil: number | null; botOff: boolean; lastInboundAt: number | null; windowEndsAt: number | null;
  comment?: boolean; fromComment?: boolean; lastIntent?: string | null; updatedAt: number;
}
export interface ChannelState { connected: boolean; username: string | null; bots: { dm: boolean; comments: boolean }; expiresAt: number | null; lastError: string | null }
export interface Keyword { word: string; reply: string; dm: string; on: boolean }
export interface ConectaConfig {
  exists: boolean; allowed: boolean; businessName: string | null; info: string; ai: { name?: string };
  keywords: Keyword[]; team: { seeAll: boolean }; channels: Partial<Record<ChannelId, ChannelState>>;
  learned?: Lesson[];
}
export interface QuickReply { id: string; shortcut: string; text: string }
export interface ConectaContact { id: string; name: string | null; username: string | null; pic: string | null; channels: ChannelId[]; identities: Partial<Record<ChannelId, string>>; lastActivityAt: number; createdAt: number }
export interface Activity { by: string; action: string; at: number; convId?: string; channel?: string; detail?: string | null }

export const CHANNEL_LABEL: Record<ChannelId, string> = { ig: 'Instagram', fb: 'Facebook', wa: 'WhatsApp', web: 'Chat web', tg: 'Telegram' };
/** Horas que deja cada canal para contestar después del último mensaje del cliente */
export const WINDOW_HOURS: Partial<Record<ChannelId, number>> = { ig: 24, fb: 24, wa: 24 };

/** Nombre para mostrar de una charla o un contacto */
export function displayName(c: { name?: string | null; username?: string | null; peer?: string; id?: string; comment?: boolean }): string {
  if (c.name) return c.name;
  if (c.username) return `@${c.username}`;
  const tail = String(c.peer || c.id || '').slice(-4);
  return c.comment ? 'Comentario' : `Cliente ${tail}`;
}

/** ¿Hay que contestarla? (la pasó la IA o tiene mensajes sin leer y está abierta) */
export const needsAnswer = (c: ConectaConv) => c.status !== 'closed' && (c.needsHuman || c.unread > 0);

/** Cuánto falta para que se cierre la ventana del canal (ms; negativo = ya se cerró; null = el canal no tiene ventana) */
export function windowLeft(c: ConectaConv, now = Date.now()): number | null {
  if (!WINDOW_HOURS[c.channel] || c.comment) return null;
  const end = c.windowEndsAt || (c.lastInboundAt ? c.lastInboundAt + (WINDOW_HOURS[c.channel] || 24) * 3600e3 : null);
  return end == null ? null : end - now;
}

// ─── Quién está usando la app (va en cada acción: permisos de pantalla y registro de actividad) ───
export function currentActor() {
  const u = useAuthStore.getState().user;
  let unlocked = false;
  try { unlocked = sessionStorage.getItem('admin_unlocked') === 'true'; } catch { /* sin sessionStorage */ }
  return { id: u?.id || 'dueño', name: u?.fullName || u?.username || 'Dueño', role: unlocked ? 'ADMIN' : u?.role || 'CASHIER' };
}

// ─── Las dos formas de datos ───
type Unsub = () => void;
export interface ConectaBackend {
  storeId(): Promise<string>;
  config(storeId: string, on: (c: ConectaConfig | null) => void): Unsub;
  conversations(storeId: string, max: number, on: (list: ConectaConv[]) => void, onError?: (e: Error) => void): Unsub;
  messages(storeId: string, convId: string, on: (list: ConectaMsg[]) => void): Unsub;
  quickReplies(storeId: string, on: (list: QuickReply[]) => void): Unsub;
  contacts(storeId: string, on: (list: ConectaContact[]) => void): Unsub;
  call<T = any>(storeId: string, action: string, body?: Record<string, unknown>): Promise<T>;
}

const ms = (t: any): number => (t && typeof t.toMillis === 'function' ? t.toMillis() : typeof t === 'number' ? t : 0);

function toConv(id: string, d: any): ConectaConv {
  return {
    id, channel: d.channel || 'ig', peer: d.peer, name: d.name || null, username: d.username || null, pic: d.pic || null,
    status: d.status === 'closed' ? 'closed' : 'open', needsHuman: !!d.needsHuman, needsHumanWhy: d.needsHumanWhy || null, unread: d.unread || 0,
    last: d.last ? { by: d.last.by, text: d.last.text || '', at: ms(d.last.at) } : null, assignee: d.assignee || null,
    pausedUntil: ms(d.pausedUntil) || null, botOff: !!d.botOff, lastInboundAt: ms(d.lastInboundAt) || null, windowEndsAt: ms(d.windowEndsAt) || null,
    comment: !!d.comment, fromComment: !!d.fromComment, lastIntent: d.lastIntent || null, updatedAt: ms(d.updatedAt) || ms(d.last && d.last.at),
  };
}
function toConfig(d: any): ConectaConfig {
  const ch: ConectaConfig['channels'] = {};
  for (const [k, v] of Object.entries<any>(d.channels || {})) {
    ch[k as ChannelId] = { connected: !!v.connected, username: v.username || null, bots: v.bots || { dm: false, comments: false }, expiresAt: ms(v.expiresAt) || null, lastError: v.lastError || null };
  }
  const learned = (Array.isArray(d.learned) ? d.learned : []).map((x: any) => ({ q: String(x.q || ''), a: String(x.a || ''), at: ms(x.at) || null, by: x.by || null }));
  return { exists: true, allowed: !!d.allowed, businessName: d.businessName || null, info: d.info || '', ai: d.ai || {}, keywords: d.keywords || [], team: d.team || { seeAll: true }, channels: ch, learned };
}

/** La real: Firestore para leer, ventraConecta para cambiar. */
const cloud: ConectaBackend = {
  async storeId() {
    // El comercio en la nube (no se inventa uno: sin comercio vinculado no hay Conecta)
    const { STORE_ID_KEY } = await import('./ventraFirebase');
    const id = localStorage.getItem(STORE_ID_KEY);
    if (!id) throw new Error('Este equipo todavía no está vinculado a la nube de Ventra');
    return id;
  },
  config(storeId, on) {
    let unsub: Unsub = () => {};
    let off = false;
    (async () => {
      const [{ doc, onSnapshot }, { getVentraDb, ensureVentraSession }] = await Promise.all([import('firebase/firestore'), import('./ventraFirebase')]);
      await ensureVentraSession();
      if (off) return;
      unsub = onSnapshot(doc(getVentraDb(), 'ventra_conecta', storeId), (s) => on(s.exists() ? toConfig(s.data()) : null), () => on(null));
    })().catch(() => on(null));
    return () => { off = true; unsub(); };
  },
  conversations(storeId, max, on, onError) {
    let unsub: Unsub = () => {};
    let off = false;
    (async () => {
      const [{ collection, query, orderBy, limit, onSnapshot }, { getVentraDb, ensureVentraSession }] = await Promise.all([import('firebase/firestore'), import('./ventraFirebase')]);
      await ensureVentraSession();
      if (off) return;
      const q = query(collection(getVentraDb(), 'ventra_conecta', storeId, 'conversations'), orderBy('updatedAt', 'desc'), limit(max));
      unsub = onSnapshot(q, (s) => on(s.docs.map((d) => toConv(d.id, d.data()))), (e) => onError?.(e));
    })().catch((e) => onError?.(e));
    return () => { off = true; unsub(); };
  },
  messages(storeId, convId, on) {
    let unsub: Unsub = () => {};
    let off = false;
    (async () => {
      const [{ collection, query, orderBy, limit, onSnapshot }, { getVentraDb }] = await Promise.all([import('firebase/firestore'), import('./ventraFirebase')]);
      if (off) return;
      const q = query(collection(getVentraDb(), 'ventra_conecta', storeId, 'conversations', convId, 'messages'), orderBy('at', 'desc'), limit(120));
      unsub = onSnapshot(q, (s) => on(s.docs.map((d) => { const x = d.data(); return { id: d.id, by: x.by, text: x.text || '', at: ms(x.at), who: x.who || null, via: x.via || null, attachments: x.attachments || [], images: (x.images || []).map((i: any) => i && i.url).filter(Boolean) }; }).reverse()));
    })();
    return () => { off = true; unsub(); };
  },
  quickReplies(storeId, on) {
    let unsub: Unsub = () => {};
    let off = false;
    (async () => {
      const [{ collection, onSnapshot }, { getVentraDb }] = await Promise.all([import('firebase/firestore'), import('./ventraFirebase')]);
      if (off) return;
      unsub = onSnapshot(collection(getVentraDb(), 'ventra_conecta', storeId, 'quickReplies'), (s) => on(s.docs.map((d) => ({ id: d.id, shortcut: d.data().shortcut, text: d.data().text })).sort((a, b) => a.shortcut.localeCompare(b.shortcut))));
    })();
    return () => { off = true; unsub(); };
  },
  contacts(storeId, on) {
    let unsub: Unsub = () => {};
    let off = false;
    (async () => {
      const [{ collection, query, orderBy, limit, onSnapshot }, { getVentraDb, ensureVentraSession }] = await Promise.all([import('firebase/firestore'), import('./ventraFirebase')]);
      await ensureVentraSession();
      if (off) return;
      const q = query(collection(getVentraDb(), 'ventra_conecta', storeId, 'contacts'), orderBy('lastActivityAt', 'desc'), limit(500));
      unsub = onSnapshot(q, (s) => on(s.docs.map((d) => { const x = d.data(); return { id: d.id, name: x.name || null, username: x.username || null, pic: x.pic || null, channels: x.channels || [], identities: x.identities || {}, lastActivityAt: ms(x.lastActivityAt), createdAt: ms(x.createdAt) }; })));
    })();
    return () => { off = true; unsub(); };
  },
  async call(storeId, action, body = {}) {
    const { ensureVentraSession } = await import('./ventraFirebase');
    const user = await ensureVentraSession();
    const res = await fetch('https://us-central1-ventra-9cba5.cloudfunctions.net/ventraConecta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
      body: JSON.stringify({ storeId, action, actor: currentActor(), ...body }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'No se pudo completar. Probá de nuevo.');
    return data;
  },
};

let backend: ConectaBackend | null = null;
/** La vista previa de desarrollo y la demo pública usan los datos de ejemplo */
export function useExampleData(b: ConectaBackend) { backend = b; }
export async function getBackend(): Promise<ConectaBackend> {
  if (backend) return backend;
  if (IS_DEMO_BUILD) backend = (await import('./conectaExample')).exampleBackend();
  else backend = cloud;
  return backend;
}
export const isExample = () => !!backend && backend !== cloud;

// ─── ¿Este comercio tiene Conecta? (para el menú) ───
const ON_KEY = 'conecta_on';
const ON_EVENT = 'conecta-on';
/** Lo último que se supo (se guarda para que el menú no espere a la nube) */
export const conectaOn = () => IS_DEMO_BUILD || localStorage.getItem(ON_KEY) === '1';
export function rememberConectaOn(on: boolean) {
  if ((localStorage.getItem(ON_KEY) === '1') === on) return;
  localStorage.setItem(ON_KEY, on ? '1' : '0');
  window.dispatchEvent(new Event(ON_EVENT));
}
let checked = false;
/** Si el menú muestra Mensajes. Una vez por sesión se fija en la nube si Ventra se lo activó. */
export function useConectaOn(): boolean {
  const [on, setOn] = useState(conectaOn);
  useEffect(() => {
    const refresh = () => setOn(conectaOn());
    window.addEventListener(ON_EVENT, refresh);
    if (!checked && !IS_DEMO_BUILD) {
      checked = true;
      (async () => {
        const b = await getBackend();
        const id = await b.storeId();
        const off = b.config(id, (c) => { rememberConectaOn(!!(c && c.allowed)); setTimeout(() => off(), 0); });
      })().catch(() => { /* sin nube: queda lo último que se supo */ });
    }
    return () => window.removeEventListener(ON_EVENT, refresh);
  }, []);
  return on;
}

/** Charlas que esperan respuesta (para el número del menú). Solo escucha si el comercio tiene Conecta. */
export function useConectaPending(on: boolean): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!on) { setN(0); return; }
    let off = () => {};
    let dead = false;
    (async () => {
      const b = await getBackend();
      const id = await b.storeId();
      if (!dead) off = b.conversations(id, 50, (list) => setN(list.filter(needsAnswer).length));
    })().catch(() => {});
    return () => { dead = true; off(); };
  }, [on]);
  return n;
}
