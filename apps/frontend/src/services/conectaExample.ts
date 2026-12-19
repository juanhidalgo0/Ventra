/**
 * Conecta con datos de ejemplo, en memoria: la demo pública y la vista previa de desarrollo.
 * Misma interfaz que la nube (services/conecta.ts). Nada sale a ningún lado.
 */
import type { ConectaBackend, ConectaConfig, ConectaConv, ConectaMsg, QuickReply, ConectaContact, Activity, ChannelId, MsgBy } from './conecta';
import { currentActor } from './conecta';

const MIN = 60e3;
const H = 3600e3;

interface Store {
  config: ConectaConfig;
  convs: Map<string, ConectaConv>;
  msgs: Map<string, ConectaMsg[]>;
  quick: QuickReply[];
  activity: Activity[];
}

/** Foto de ejemplo que "mandó" un cliente (un cargador dibujado) */
const DEMO_PHOTO = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360"><rect width="480" height="360" fill="#e8ecef"/><rect x="170" y="70" width="140" height="150" rx="22" fill="#fff" stroke="#c9d1d6" stroke-width="4"/><rect x="214" y="30" width="18" height="44" rx="4" fill="#9aa5ad"/><rect x="248" y="30" width="18" height="44" rx="4" fill="#9aa5ad"/><path d="M240 220 C240 270 300 260 300 320" fill="none" stroke="#fff" stroke-width="14" stroke-linecap="round"/><text x="240" y="155" font-family="Arial" font-size="22" fill="#8a959c" text-anchor="middle">20W</text></svg>');

function seed(): Store {
  const now = Date.now();
  const convs = new Map<string, ConectaConv>();
  const msgs = new Map<string, ConectaMsg[]>();
  let n = 0;
  const add = (id: string, channel: ChannelId, who: { name?: string; username?: string }, list: [MsgBy, string, number, string?][], extra: Partial<ConectaConv> = {}) => {
    const m: ConectaMsg[] = list.map(([by, text, ago, w]) => ({ id: `m${++n}`, by, text, at: now - ago, who: w || null }));
    msgs.set(id, m);
    // Como en la nube: la nota interna no cuenta como último mensaje
    const last = [...m].reverse().find((x) => x.by !== 'note') || m[m.length - 1];
    const lastIn = [...m].reverse().find((x) => x.by === 'user');
    convs.set(id, {
      id, channel, peer: id.slice(3), name: who.name || null, username: who.username || null, pic: null,
      status: 'open', needsHuman: false, unread: 0, last: { by: last.by, text: last.text, at: last.at }, assignee: null,
      pausedUntil: null, botOff: false, lastInboundAt: lastIn ? lastIn.at : null, windowEndsAt: lastIn ? lastIn.at + 24 * H : null,
      updatedAt: last.at, ...extra,
    });
  };
  add('ig_1001', 'ig', { name: 'Lucía Fernández', username: 'lu.fernandez' }, [
    ['user', 'Hola! Tienen alfajores Havanna de los de 12?', 9 * MIN],
    ['bot', 'Ya se lo pasé a alguien del comercio y te contesta por este mismo chat 🙌', 9 * MIN - 8000],
    ['note', 'Hay 2 cajas en el depósito, fijate antes de contestar', 5 * MIN, 'Caro'],
  ], { needsHuman: true, needsHumanWhy: 'producto', unread: 1, lastIntent: 'consulta' });
  add('fb_2002', 'fb', { name: 'Marcelo Ruiz' }, [
    ['user', 'Buenas, hacen envíos a barrio Norte?', 22 * MIN],
    ['bot', '¡Hola Marcelo! Sí, hacemos envíos con GO Delivery a todo el barrio. ¿Qué te gustaría pedir?', 22 * MIN - 9000],
    ['user', 'Quiero 2 cocas de 2,25 y un paquete de puchos, lo pago por transferencia', 18 * MIN],
    ['bot', 'Ya se lo pasé a alguien del comercio y te contesta por este mismo chat 🙌', 18 * MIN - 8000],
  ], { needsHuman: true, needsHumanWhy: 'pedido', unread: 2, lastIntent: 'pedido' });
  add('ig_1003', 'ig', { name: 'Sofi', username: 'sofi.mdq' }, [
    ['user', 'Hasta qué hora abren hoy?', 40 * MIN],
    ['bot', 'Hoy abrimos hasta las 24 hs 😊', 40 * MIN - 7000],
    ['user', 'Genial gracias!!', 38 * MIN],
  ], { lastIntent: 'consulta' });
  add('ig_1004', 'ig', { username: 'martin_k' }, [
    ['user', '(comentó en una publicación) PRECIO', 2 * H],
    ['bot', 'La lista de precios: alfajor $900, coca 2,25 $3.500, fernet $14.900. ¿Querés que te guardemos algo?', 2 * H - 4000],
    ['user', 'Guardame un fernet que paso a la tarde', 100 * MIN],
    ['human', 'Listo Martín, te lo guardamos hasta las 20 👍', 95 * MIN, 'Juan'],
  ], { fromComment: true, assignee: { id: 'u1', name: 'Juan' }, pausedUntil: now + 10 * H });
  add('fb_2005', 'fb', { name: 'Graciela Ortiz' }, [
    ['user', 'Ayer compré un yogur y estaba vencido 😡', 5 * H],
    ['bot', 'Uy, perdón Graciela. Ya se lo pasé a alguien del comercio y te contesta por este mismo chat 🙌', 5 * H - 9000],
    ['human', 'Hola Graciela, mil disculpas. Pasá cuando quieras y te lo cambiamos.', 4 * H, 'Juan'],
    ['user', 'Bueno gracias', 4 * H - 10 * MIN],
  ], { status: 'closed', lastIntent: 'reclamo' });
  add('ig_1006', 'ig', { name: 'Nico Paz', username: 'nicopaz' }, [
    ['user', '(mandó una foto)', 27 * H + 20000],
    ['user', 'Tienen cargador de iPhone?', 27 * H],
    ['bot', 'Ya se lo pasé a alguien del comercio y te contesta por este mismo chat 🙌', 27 * H - 8000],
  ], { needsHuman: true, needsHumanWhy: 'producto', unread: 1 });
  // La foto que mandó Nico (en la nube: la baja y la guarda engine.js)
  msgs.get('ig_1006')![0].images = [DEMO_PHOTO];
  msgs.get('ig_1006')![0].attachments = ['image'];
  return {
    config: {
      exists: true, allowed: true, businessName: 'Tu comercio',
      info: 'Horario: todos los días de 8 a 24 hs.\nEnvíos: con GO Delivery a todo el barrio.\nPagos: efectivo, transferencia (alias tu.comercio) y Mercado Pago.\nPrecios: alfajor $900, coca 2,25 $3.500, fernet $14.900.',
      ai: { name: '' },
      keywords: [{ word: 'PRECIO', reply: '¡Te escribí por privado! 🙌', dm: 'La lista de precios: alfajor $900, coca 2,25 $3.500, fernet $14.900. ¿Querés que te guardemos algo?', on: true }],
      team: { seeAll: true },
      learned: [
        { q: '¿Aceptan tarjeta de crédito?', a: 'Sí, débito y crédito en 1 pago. En cuotas, con Mercado Pago.', at: now - 3 * 24 * H, by: 'Juan' },
        { q: '¿Tienen hielo?', a: 'Sí, bolsas de 2 kg a $2.500. Siempre hay en el freezer de la entrada.', at: now - 26 * H, by: 'Juan' },
      ],
      channels: {
        ig: { connected: true, username: 'tu_comercio', bots: { dm: true, comments: false }, expiresAt: now + 50 * 24 * H, lastError: null },
        fb: { connected: true, username: 'Tu comercio', bots: { dm: true, comments: false }, expiresAt: null, lastError: null },
      },
    },
    convs, msgs,
    quick: [
      { id: 'q1', shortcut: 'alias', text: 'Nuestro alias es tu.comercio 🙌 Cuando transfieras mandanos el comprobante.' },
      { id: 'q2', shortcut: 'horario', text: 'Abrimos todos los días de 8 a 24 hs.' },
      { id: 'q3', shortcut: 'envio', text: 'Hacemos envíos con GO Delivery a todo el barrio. ¿Me pasás tu dirección?' },
    ],
    activity: [
      { by: 'Juan', action: 'contestó', at: now - 95 * MIN, convId: 'ig_1004', channel: 'ig' },
      { by: 'bot', action: 'pasó a una persona', at: now - 18 * MIN, convId: 'fb_2002', channel: 'fb', detail: 'pedido' },
      { by: 'Caro', action: 'dejó una nota', at: now - 5 * MIN, convId: 'ig_1001' },
    ],
  };
}

export function exampleBackend(): ConectaBackend {
  const s = seed();
  const subs = new Set<() => void>();
  const emit = () => queueMicrotask(() => subs.forEach((f) => f()));
  const listen = (f: () => void) => { subs.add(f); f(); return () => { subs.delete(f); }; };
  const conv = (id: unknown) => {
    const c = s.convs.get(String(id));
    if (!c) throw new Error('No está esa charla');
    return c;
  };
  const push = (id: string, m: Omit<ConectaMsg, 'id'>) => {
    const list = s.msgs.get(id) || [];
    list.push({ id: `x${Date.now()}${Math.random()}`, ...m });
    s.msgs.set(id, list);
  };
  const log = (action: string, convId?: string) => s.activity.unshift({ by: currentActor().name, action, at: Date.now(), convId });
  const owner = () => { const r = currentActor().role; if (r !== 'ADMIN' && r !== 'OWNER') throw new Error('Eso lo hace el dueño'); };
  const wait = (n = 250) => new Promise((r) => setTimeout(r, n));

  // Publicaciones automáticas de muestra
  const posts = demoPosts();
  const demoStyle: { style: any; examples: string[] } = { style: null, examples: [] };
  const post = (id: unknown) => { const x = posts.list.find((y) => y.id === String(id)); if (!x) throw new Error('No está esa publicación'); return x; };
  const planDemo = () => {
    posts.planning = true;
    setTimeout(() => { posts.list.push(...demoBatch(Date.now(), posts.settings.approve ? 'draft' : 'approved')); posts.planning = false; posts.lastRunAt = Date.now(); }, 3500);
  };

  return {
    async storeId() { return 'ejemplo'; },
    config(_id, on) { return listen(() => on({ ...s.config })); },
    conversations(_id, max, on) { return listen(() => on([...s.convs.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, max).map((c) => ({ ...c })))); },
    messages(_id, convId, on) { return listen(() => on([...(s.msgs.get(convId) || [])])); },
    quickReplies(_id, on) { return listen(() => on([...s.quick].sort((a, b) => a.shortcut.localeCompare(b.shortcut)))); },
    contacts(_id, on) {
      return listen(() => on([...s.convs.values()].filter((c) => !c.comment).map((c): ConectaContact => ({
        id: c.id, name: c.name || null, username: c.username || null, pic: null, channels: [c.channel], identities: { [c.channel]: c.peer },
        lastActivityAt: c.updatedAt, createdAt: c.updatedAt - 30 * 24 * H,
      })).sort((a, b) => b.lastActivityAt - a.lastActivityAt)));
    },
    call: (async (_id: string, action: string, body: any = {}): Promise<any> => {
      await wait();
      const now = Date.now();
      switch (action) {
        // Premium de Conecta: arranca sin la prueba para mostrar el bloqueo
        // Lo que la IA sabe sola (profile.js): en la demo, un kiosco con caja
        case 'profile': case 'profileRefresh': owner(); return { profile: { builtAt: Date.now() - (action === 'profile' ? 2 * 3600e3 : 0), primary: 'caja', modes: { caja: true, tienda: false, agenda: false }, text: 'Nombre: Maxikiosco Demo\nRubro: kiosco\nQué hace: vende en su local (con la caja de Ventra).\nDirección: Av. 7 nro 1234\nHorario de atención: todos los días: las 24 horas\n\nPRECIOS (del local, los primeros 80 de 312):\n- Coca Cola 2,25 L: $3.200 (Bebidas)\n- Fernet Branca 750 ml: $9.800 (Bebidas)\n- Alfajor Jorgito: $900 (Golosinas)\n- Cigarrillos Marlboro 20: $4.100 (Cigarrillos)' } };
        case 'premiumTrial': owner(); demoPremium = { ...demoPremium, on: true, why: 'trial', until: Date.now() + 7 * 864e5 }; log('empezó la prueba gratis de Ventra Conecta'); return { premium: { ...demoPremium } };
        case 'status': return { ...s.config, premium: { ...demoPremium }, aiMonth: { pct: 34, full: false }, available: { ig: { label: 'Instagram', comments: true, oneTap: true }, fb: { label: 'Facebook', comments: true, oneTap: true } } };
        case 'reply': {
          const c = conv(body.id);
          if (c.lastInboundAt && now - c.lastInboundAt > 24 * H) throw new Error('Pasaron más de 24 h desde su último mensaje: no deja escribirle hasta que vuelva a escribir');
          push(c.id, { by: 'human', text: String(body.text), at: now, who: currentActor().name });
          Object.assign(c, { last: { by: 'human', text: String(body.text), at: now }, needsHuman: false, unread: 0, pausedUntil: now + 12 * H, updatedAt: now });
          log('contestó', c.id); emit(); return { ok: true };
        }
        case 'note': {
          const c = conv(body.id);
          push(c.id, { by: 'note', text: String(body.text), at: now, who: currentActor().name });
          log('dejó una nota', c.id); emit(); return { ok: true };
        }
        case 'assign': { const c = conv(body.id); c.assignee = body.to || null; log(body.to ? `le asignó la charla a ${body.to.name}` : 'dejó la charla sin asignar', c.id); emit(); return { assignee: c.assignee }; }
        case 'close': { const c = conv(body.id); Object.assign(c, { status: 'closed', needsHuman: false, unread: 0 }); log('cerró la charla', c.id); emit(); return { status: 'closed' }; }
        case 'reopen': { const c = conv(body.id); c.status = 'open'; log('volvió a abrir la charla', c.id); emit(); return { status: 'open' }; }
        case 'read': { const c = conv(body.id); c.unread = 0; emit(); return { ok: true }; }
        case 'state': {
          const c = conv(body.id);
          if (body.done) Object.assign(c, { needsHuman: false, unread: 0 });
          if (body.toBot) Object.assign(c, { needsHuman: false, pausedUntil: null, botOff: false });
          if (body.botOff) c.botOff = true;
          log(body.toBot ? 'devolvió la charla a la IA' : body.botOff ? 'apagó la IA en la charla' : 'marcó atendida', c.id); emit(); return { ok: true };
        }
        case 'quickSave': {
          owner();
          const shortcut = String(body.shortcut || '').toLowerCase().replace(/^\//, '').replace(/[^a-z0-9ñáéíóúü_-]/g, '');
          if (!shortcut || !String(body.text || '').trim()) throw new Error('Poné un atajo y el texto');
          if (s.quick.some((q) => q.shortcut === shortcut && q.id !== body.id)) throw new Error(`Ya hay una respuesta con el atajo /${shortcut}`);
          const q = s.quick.find((x) => x.id === body.id);
          if (q) Object.assign(q, { shortcut, text: String(body.text).trim() }); else s.quick.push({ id: `q${now}`, shortcut, text: String(body.text).trim() });
          emit(); return { ok: true };
        }
        case 'stats': {
          // Una semana de ejemplo: la IA contesta la mayoría
          const days = Array.from({ length: 7 }, (_, i) => {
            const d = new Date(now - (6 - i) * 24 * H);
            const ai = [18, 24, 15, 31, 27, 42, 12][i];
            const toYou = [3, 4, 2, 5, 3, 6, 2][i];
            return { day: d.toLocaleDateString('en-CA'), in: ai + toYou + [4, 6, 3, 7, 5, 9, 2][i], ai, toYou, byYou: toYou + 1 };
          });
          const total = { in: days.reduce((a, d) => a + d.in, 0), ai: days.reduce((a, d) => a + d.ai, 0), toYou: days.reduce((a, d) => a + d.toYou, 0), byYou: days.reduce((a, d) => a + d.byYou, 0), orders: 17 };
          return { days, total, savedMin: total.ai * 2, topics: [{ t: 'precio', n: 61 }, { t: 'horario', n: 38 }, { t: 'envío', n: 24 }, { t: 'stock', n: 19 }, { t: 'pago', n: 11 }] };
        }
        case 'teach': {
          owner();
          const q = String(body.q || '').trim(); const a = String(body.a || '').trim();
          if (!q || !a) throw new Error('Escribí la pregunta y la respuesta');
          const list = (s.config.learned || []).filter((x) => x.q.toLowerCase() !== q.toLowerCase());
          s.config.learned = [...list, { q, a, at: now, by: currentActor().name }].slice(-60);
          log('le enseñó una respuesta a la IA'); emit(); return { learned: [...s.config.learned] };
        }
        case 'learnedDelete': {
          owner();
          s.config.learned = (s.config.learned || []).filter((x) => !(body.at ? x.at === body.at : x.q === body.q));
          emit(); return { learned: [...s.config.learned] };
        }
        case 'quickDelete': owner(); s.quick = s.quick.filter((q) => q.id !== body.id); emit(); return { ok: true };
        case 'settings': {
          owner();
          if (body.info != null) s.config.info = String(body.info);
          if (body.ai) s.config.ai = { name: String(body.ai.name || '') };
          if (body.keywords) s.config.keywords = body.keywords.filter((k: any) => k.word && k.dm);
          if (body.team) s.config.team = { seeAll: body.team.seeAll !== false };
          if (body.bots && body.channel && s.config.channels[body.channel as ChannelId]) s.config.channels[body.channel as ChannelId]!.bots = { dm: !!body.bots.dm, comments: !!body.bots.comments };
          log('cambió los ajustes'); emit(); return { ...s.config };
        }
        case 'testChat': {
          owner();
          await wait(700);
          const last = String((body.messages || []).filter((m: any) => m.by === 'user').pop()?.text || '').toLowerCase();
          if (/hora|abren|cierran/.test(last)) return { action: 'reply', text: 'Abrimos todos los días de 8 a 24 hs 😊' };
          if (/env[ií]o|delivery|mandan/.test(last)) return { action: 'reply', text: 'Sí, hacemos envíos con GO Delivery a todo el barrio. ¿Qué te gustaría pedir?' };
          if (/precio|cu[aá]nto|sale/.test(last)) return { action: 'reply', text: 'El alfajor está $900, la coca de 2,25 $3.500 y el fernet $14.900.' };
          return { action: 'handoff', text: 'Ya se lo pasé a alguien del comercio y te contesta por este mismo chat 🙌' };
        }
        case 'suggest': {
          const c = conv(body.id);
          await wait(600);
          if (c.lastIntent === 'pedido') return { text: '¡Dale! Te lo mandamos con GO. Son [total]. Pasame tu dirección y el alias para transferir es tu.comercio 🙌' };
          return { text: '¡Hola! Sí, tenemos. ¿Querés que te guardemos? Abrimos hasta las 24 hs.' };
        }
        case 'connectLink': owner(); return { url: '#' };
        case 'disconnect': {
          owner();
          const ch = s.config.channels[body.channel as ChannelId];
          if (ch) Object.assign(ch, { connected: false, bots: { dm: false, comments: false } });
          emit(); return { connected: false };
        }
        case 'activity': owner(); return { activity: s.activity.slice(0, 50) };
        // Publicaciones automáticas (ConectaPosts): piezas de muestra, no sale nada
        case 'posts': return { settings: { ...posts.settings }, issue: null, lastRunAt: posts.lastRunAt, planning: posts.planning, posts: posts.list.filter((x) => x.status !== 'discarded').map((x) => ({ ...x })) };
        case 'postsSettings': {
          owner();
          const turnedOn = !!body.settings?.on && !posts.settings.on;
          posts.settings = { ...posts.settings, ...(body.settings || {}) };
          if (turnedOn) planDemo();
          log(turnedOn ? 'prendió las publicaciones automáticas' : 'cambió las publicaciones automáticas');
          return { settings: posts.settings };
        }
        // Estilo propio y publicaciones a mano (ConectaStudio): en la demo no mira las fotos de verdad
        case 'style': owner(); return { style: demoStyle.style, examples: demoStyle.examples };
        case 'styleLearn': {
          owner();
          const imgs: string[] = Array.isArray(body.images) ? body.images.slice(0, 6) : [];
          if (!imgs.length) throw new Error('Subí al menos una publicación de ejemplo');
          demoStyle.examples = imgs;
          demoStyle.style = {
            resumen: 'Fondos oscuros con un color fuerte, el producto grande y el precio bien a la vista. Escriben corto, con onda de barrio.',
            diseno: 'nocturno', fondoClaro: false, colorAcento: '#f2b705', precioGrande: true, tono: 'canchero y cercano', emojis: 'pocos',
            hashtags: ['#kiosco', '#lanoche', '#delivery'], frases: ['La previa arranca acá', 'Frío y al toque'], examples: imgs.length, learnedAt: now,
          };
          log('le enseñó su estilo a la IA'); return { style: demoStyle.style, examples: demoStyle.examples };
        }
        case 'styleClear': owner(); demoStyle.style = null; demoStyle.examples = []; return { style: null, examples: [] };
        case 'postCaption': owner(); return { caption: `¡Llegó lo que estabas esperando! 🙌 Pasá por el local o pedilo por mensaje.${body.hint ? ` ${String(body.hint)}.` : ''}\n\n#kiosco #barrio #delivery` };
        case 'postCreate': {
          owner();
          const imgs: string[] = Array.isArray(body.images) ? body.images : [];
          if (!imgs.length) throw new Error('Poné al menos una imagen');
          const type = body.type === 'story' ? 'story' : imgs.length > 1 ? 'carousel' : 'post';
          const at = body.publishAt === 'now' ? now : Number(body.publishAt);
          posts.list.push({ id: `m${now}`, type, status: 'approved', publishAt: at, publishedAt: null, caption: type === 'story' ? '' : String(body.caption || ''), image: imgs[0], products: [], permalink: null, error: null, auto: false, manual: true, images: imgs.length } as any);
          log(type === 'story' ? 'programó una historia' : 'programó una publicación'); return { id: `m${now}`, ig: true };
        }
        case 'postsPlanNow': owner(); if (!posts.settings.on) throw new Error('Primero prendé las publicaciones automáticas'); planDemo(); return { ok: true };
        case 'postApprove': { owner(); const x = post(body.id); x.status = 'approved'; x.error = null; return { ok: true }; }
        case 'postNow': {
          owner(); const x = post(body.id); Object.assign(x, { status: 'processing', publishAt: now });
          setTimeout(() => Object.assign(x, { status: 'published', publishedAt: Date.now(), permalink: 'https://www.instagram.com/' }), 4000);
          return { ok: true };
        }
        case 'postEdit': {
          owner(); const x = post(body.id);
          if (body.publishAt !== undefined && !(Number(body.publishAt) > now + 60e3)) throw new Error('Elegí un horario que todavía no pasó');
          if (body.caption !== undefined) x.caption = String(body.caption);
          if (body.publishAt !== undefined) x.publishAt = Number(body.publishAt);
          return { ok: true };
        }
        case 'postDiscard': { owner(); post(body.id).status = 'discarded'; return { ok: true }; }
        default: throw new Error('Acción desconocida');
      }
    }) as ConectaBackend['call'],
  };
}

// ─── Publicaciones automáticas de muestra ───
const DEMO_PRODUCTS: [string, number, string, string][] = [
  ['Fernet Branca 750', 9800, '#1f2937', '#f59e0b'], ['Coca-Cola 2,25 L', 3200, '#b91c1c', '#ffffff'], ['Alfajor Jorgito', 900, '#78350f', '#fde68a'],
  ['Manaos Cola 2 L', 1500, '#0f766e', '#ecfeff'], ['Quilmes 1 L', 2900, '#1e3a8a', '#e0f2fe'], ['Combo Mate', 6500, '#14532d', '#dcfce7'],
];
function demoImage(name: string, price: number, bg: string, fg: string, story: boolean): string {
  const h = story ? 1920 : 1080;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="${h}" viewBox="0 0 1080 ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg}"/><stop offset="1" stop-color="#000"/></linearGradient></defs><rect width="1080" height="${h}" fill="url(#g)"/><text x="540" y="${h * 0.22}" font-family="Arial" font-weight="900" font-size="64" fill="${fg}" text-anchor="middle" letter-spacing="6">PARA HOY</text><circle cx="540" cy="${h * 0.48}" r="230" fill="${fg}" opacity=".12"/><text x="540" y="${h * 0.5}" font-family="Arial" font-weight="900" font-size="92" fill="#fff" text-anchor="middle">${name}</text><rect x="300" y="${h * 0.66}" width="480" height="150" rx="75" fill="${fg}"/><text x="540" y="${h * 0.66 + 102}" font-family="Arial" font-weight="900" font-size="88" fill="${bg}" text-anchor="middle">$${price.toLocaleString('es-AR')}</text><text x="540" y="${h * 0.9}" font-family="Arial" font-weight="700" font-size="44" fill="#fff" text-anchor="middle" opacity=".85">MAXIKIOSCO PAULOS</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
let demoSeq = 0;
function demoBatch(from: number, status: 'draft' | 'approved') {
  const out: any[] = [];
  for (let i = 0; i < 4; i++) {
    const [name, price, bg, fg] = DEMO_PRODUCTS[(demoSeq + i) % DEMO_PRODUCTS.length];
    const story = i % 2 === 1;
    const d = new Date(from + (Math.floor(i / 2) + 1) * 864e5); d.setHours(story ? 11 : 19, 0, 0, 0);
    out.push({
      id: `demo${++demoSeq}`, type: story ? 'story' : 'post', status, publishAt: d.getTime(), publishedAt: null,
      caption: story ? '' : `${name} bien frío te espera 🧊\nPedilo por mensaje directo y te lo tenemos listo.\n#kiosco #barrio #previa`,
      image: demoImage(name, price, bg, fg, story), products: [{ name, price }], permalink: null, error: null, auto: true,
    });
  }
  return out;
}
let demoPremium: { on: boolean; why: string; until: number | null; price: number; name: string } = { on: false, why: 'available', until: null, price: 24900, name: 'Ventra Conecta' };

function demoPosts() {
  const now = Date.now();
  const published = demoBatch(now - 4 * 864e5, 'approved').slice(0, 2).map((x) => ({ ...x, status: 'published', publishedAt: x.publishAt, permalink: 'https://www.instagram.com/' }));
  return {
    settings: { on: true, postsPerWeek: 3, postDays: [1, 3, 5], postHour: '19:00', storiesPerDay: 1, storyHour: '11:00', approve: true, withPrice: true, focus: 'Somos el kiosco 24 h del barrio y hacemos envíos.' },
    lastRunAt: now - 2 * 3600e3, planning: false,
    list: [...published, ...demoBatch(now, 'draft')] as any[],
  };
}
