/**
 * DEMO EN EL NAVEGADOR (sin servidor). Se carga antes que la app (ver entry.ts):
 *  - los pedidos de axios a la API los contesta server.ts, acá mismo;
 *  - cualquier otro pedido a la nube (functions, fly, la API de otra máquina) se corta;
 *  - lo que hace el visitante queda en su navegador (db.ts), con "Reiniciar demo".
 */
import axios from 'axios';
import api from '../../services/api';
import { DB_KEY, loadDb, saveDbNow, seedDb, type CatalogItem } from './db';
import { attachDb, handle, HttpError, NotSimulated } from './server';

// La sesión de la app se borra al arrancar si no ve esta marca (igual que la vista de videos)
try { sessionStorage.setItem('session_initialized', 'true'); } catch { /* sin almacenamiento */ }

// ---- La base del visitante: se arma la primera vez y después se lee del navegador ----
const ready: Promise<void> = (async () => {
  // Fotos de ejemplo del catálogo (pedazo aparte del build: no frena la primera pantalla)
  const catalog = (await import('../../dev/reelCatalog.json')).default as (CatalogItem & { imageUrl: string })[];
  const images: Record<string, string> = {};
  for (const p of catalog) images[p.id] = p.imageUrl;
  let db = loadDb();
  if (!db) {
    db = seedDb(catalog);
    saveDbNow(db);
  }
  attachDb(db, images);
  // Otra pestaña o la vista "Ver en celular" (un iframe) guardó cambios: se toman, así no se pisan
  window.addEventListener('storage', (e) => {
    if (e.key !== DB_KEY) return;
    const fresh = loadDb();
    if (fresh) attachDb(fresh, images);
  });
})();

/** Borra lo que hizo el visitante y vuelve a la entrada de la demo */
export function resetDemo() {
  try {
    const epoch = localStorage.getItem('ventra_demo_epoch');
    localStorage.clear();
    sessionStorage.clear();
    if (epoch) localStorage.setItem('ventra_demo_epoch', epoch);
  } catch { /* sin almacenamiento: no hay nada guardado */ }
  location.hash = '#/login';
  location.reload();
}
(window as any).__ventraResetDemo = resetDemo;

const DEMO_ONLY = 'En la demo no está disponible';
const seenUnsimulated = new Set<string>();

function parseBody(data: any) {
  if (data === undefined || data === null || data === '') return {};
  if (typeof data === 'string') { try { return JSON.parse(data); } catch { return {}; } }
  if (typeof FormData !== 'undefined' && data instanceof FormData) return {};
  return data;
}

function userFromAuth(header: any): string | null {
  const m = /^Bearer demo\.(.+)$/.exec(String(header || ''));
  return m ? m[1] : null;
}

/** Ruta de la API ("/products/1") a partir de una URL cualquiera ("/api/products/1?x", "http://127.0.0.1:3001/api/...") */
function apiPath(url: string): { path: string; query: Record<string, string> } | null {
  let u: URL;
  try { u = new URL(url, location.origin); } catch { return null; }
  const at = u.pathname.indexOf('/api/');
  const path = at >= 0 ? u.pathname.slice(at + 4) : u.pathname;
  return { path: path.replace(/\/+$/, '') || '/', query: Object.fromEntries(u.searchParams) };
}

/** Contesta un pedido a la API: { status, data } */
async function respond(method: string, url: string, params: Record<string, any> | undefined, body: any, auth: any) {
  await ready;
  const parsed = apiPath(url);
  if (!parsed) return { status: 404, data: { message: 'No encontrado' } };
  const query: Record<string, string> = { ...parsed.query };
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null) query[k] = String(v);
  const m = method.toLowerCase();
  try {
    const data = handle({ method: m, path: parsed.path, query, body: parseBody(body), userId: userFromAuth(auth) });
    // Copia: la pantalla puede tocar lo que recibe sin cambiar la "base"
    return { status: 200, data: data === undefined ? null : JSON.parse(JSON.stringify(data)) };
  } catch (err: any) {
    if (err instanceof HttpError) return { status: err.status, data: { message: err.message, statusCode: err.status, ...err.extra } };
    if (err instanceof NotSimulated) {
      const key = `${m} ${parsed.path}`;
      if (!seenUnsimulated.has(key)) { seenUnsimulated.add(key); console.info('[demo] sin simular:', key); }
      // Lecturas: vacío, la pantalla sigue andando. Escrituras: aviso de que en la demo no está.
      if (m === 'get') return { status: 200, data: [] };
      return { status: 400, data: { message: DEMO_ONLY, statusCode: 400 } };
    }
    console.info('[demo] error interno en', parsed.path, err);
    return { status: 500, data: { message: 'Algo falló en la demo. Probá de nuevo o tocá Reiniciar demo.' } };
  }
}

// ---- axios: la instancia de la app y cualquier axios suelto (renovar sesión) ----
const adapter = async (config: any) => {
  const res = await respond(config.method || 'get', (config.baseURL && !/^https?:/.test(config.url || '') ? config.baseURL.replace(/\/$/, '') : '') + (config.url || ''), config.params, config.data, config.headers?.get?.('Authorization') ?? config.headers?.Authorization ?? config.headers?.authorization);
  const response = { data: res.data, status: res.status, statusText: String(res.status), headers: {}, config, request: {} };
  if (res.status >= 200 && res.status < 300) return response;
  const err: any = new Error(res.data?.message || `Error ${res.status}`);
  err.response = response; err.config = config; err.isAxiosError = true; err.code = 'ERR_BAD_RESPONSE';
  throw err;
};
api.defaults.adapter = adapter as any;
axios.defaults.adapter = adapter as any;

// ---- fetch: la API se contesta acá; la nube real nunca se toca ----
const CLOUD = /cloudfunctions\.net|\.run\.app|\.fly\.dev|ventra\.store\/api|firebaseio\.com|firestore\.googleapis\.com|identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com|firebasestorage|googleapis\.com\/upload|\/_ventra\//;
const realFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const abs = (() => { try { return new URL(url, location.origin); } catch { return null; } })();
  if (abs && (abs.pathname.startsWith('/api/') || (/^(127\.0\.0\.1|localhost)$/.test(abs.hostname) && /^30\d\d$/.test(abs.port)))) {
    const method = init?.method || (typeof input !== 'string' && !(input instanceof URL) ? input.method : 'GET');
    const headers = new Headers(init?.headers || (typeof input !== 'string' && !(input instanceof URL) ? input.headers : undefined));
    const res = await respond(method, abs.href, undefined, init?.body, headers.get('Authorization'));
    return new Response(JSON.stringify(res.data), { status: res.status, headers: { 'Content-Type': 'application/json' } });
  }
  if (CLOUD.test(url)) {
    // Ej. el aviso de errores a la nube o una función de la agenda: en la demo no sale nada
    return new Response(JSON.stringify({ ok: false, demo: true, message: DEMO_ONLY }), { status: 503, headers: { 'Content-Type': 'application/json' } });
  }
  return realFetch(input as any, init);
};

// sendBeacon a la nube (por las dudas): no sale
if (navigator.sendBeacon) {
  const realBeacon = navigator.sendBeacon.bind(navigator);
  navigator.sendBeacon = (url: string | URL, data?: BodyInit | null) => (CLOUD.test(String(url)) ? true : realBeacon(url, data));
}

export { DB_KEY };
