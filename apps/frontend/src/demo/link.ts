import { IS_DEMO_BUILD } from './flag';

/**
 * SOLO DEMO PÚBLICA. Link personalizado que manda el bot de Instagram
 * (firebase/functions/ig-flow.js, demoUrl): ?negocio=Almacén Doña Rosa&perfil=KIOSKO, o
 * &plan=agenda&agenda=barberia. La demo se abre sola con ese nombre y los ejemplos del rubro.
 * Se importa al principio de main.tsx: los stores leen el navegador apenas se cargan.
 */
export interface DemoLink { name: string; profile: string; plan: string; agenda: string }

const KEY = 'ventra_demo_link';
const clean = (v: string | null, re: RegExp) => (v && re.test(v) ? v : '');

if (IS_DEMO_BUILD) {
  try {
    const q = new URLSearchParams(location.search);
    const name = (q.get('negocio') || '').replace(/[\p{Cc}\p{Cf}<>]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (name.length >= 2) {
      const link: DemoLink = { name, profile: clean(q.get('perfil'), /^[A-Z]{4,20}$/), plan: clean(q.get('plan'), /^[a-z_]{3,20}$/).replace('agenda_pro', 'agenda') || 'full', agenda: clean(q.get('agenda'), /^[a-z]{3,20}$/) };
      sessionStorage.removeItem('ventra_demo_link_used');
      sessionStorage.setItem(KEY, JSON.stringify(link));
      // La demo anterior de este navegador (sesión, tienda y agenda de ejemplo) no sigue
      for (const k of ['accessToken', 'refreshToken', 'user', 'ventra_demo_firestore_v2']) localStorage.removeItem(k);
      history.replaceState(null, '', `${location.pathname}#/login`);
    }
  } catch { /* sin almacenamiento: queda la demo común */ }
}

/** El link con el que se abrió esta demo */
export function readDemoLink(): DemoLink | null {
  if (!IS_DEMO_BUILD) return null;
  try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { return null; }
}
const USED = 'ventra_demo_link_used';
/** El link, si todavía no se entró con él */
export function pendingDemoLink(): DemoLink | null {
  try { return sessionStorage.getItem(USED) ? null : readDemoLink(); } catch { return null; }
}
export function markDemoLinkUsed() { try { sessionStorage.setItem(USED, '1'); } catch { /* nada */ } }
