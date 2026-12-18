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
    ['user', 'Tienen cargador de iPhone?', 27 * H],
    ['bot', 'Ya se lo pasé a alguien del comercio y te contesta por este mismo chat 🙌', 27 * H - 8000],
  ], { needsHuman: true, needsHumanWhy: 'producto', unread: 1 });
  return {
    config: {
      exists: true, allowed: true, businessName: 'Tu comercio',
      info: 'Horario: todos los días de 8 a 24 hs.\nEnvíos: con GO Delivery a todo el barrio.\nPagos: efectivo, transferencia (alias tu.comercio) y Mercado Pago.\nPrecios: alfajor $900, coca 2,25 $3.500, fernet $14.900.',
      ai: { name: '' },
      keywords: [{ word: 'PRECIO', reply: '¡Te escribí por privado! 🙌', dm: 'La lista de precios: alfajor $900, coca 2,25 $3.500, fernet $14.900. ¿Querés que te guardemos algo?', on: true }],
      team: { seeAll: true },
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
        case 'status': return { ...s.config, available: { ig: { label: 'Instagram', comments: true, oneTap: true }, fb: { label: 'Facebook', comments: true, oneTap: true } } };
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
        default: throw new Error('Acción desconocida');
      }
    }) as ConectaBackend['call'],
  };
}
