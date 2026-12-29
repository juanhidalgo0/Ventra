// Tickets en espera y cierre de caja: el aviso no puede quedar pegado al reabrir el programa (Paulos, 25/12).
import assert from 'node:assert/strict';
import { heldBlockForSession, heldBlockForZ, reportHeldTickets } from '../src/modules/cash-register/held-tickets';

const rows = new Map<string, string>();
const prisma = {
  storeSetting: {
    deleteMany: async ({ where }: any) => { rows.delete(where.id); },
    upsert: async ({ where, create }: any) => { rows.set(where.id, create.value); },
    findMany: async ({ where }: any) => [...rows].filter(([id]) => id.startsWith(where.id.startsWith)).map(([id, value]) => ({ id, value })),
  },
};
const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };
const g = globalThis as any;
g.localStorage = store();
g.sessionStorage = store();

const mariel = { id: 'turno-mariel', terminalName: 'Terminal 1' };
const juan = { id: 'turno-juan', terminalName: 'Terminal 1' };
let ok = 0;
const t = async (name: string, fn: () => Promise<void>) => { rows.clear(); await fn(); ok++; console.log('ok', name); };

(async () => {
  const { getClientId, getDeviceId } = await import('../../frontend/src/utils/clientId');
  const report = (count: number, sessionId: string, clientId = getDeviceId()) =>
    reportHeldTickets(prisma, { clientId, sessionId, terminal: 'Terminal 1', count, names: count ? ['po'] : [] });

  await t('al reabrir el programa el id del equipo sigue igual (el de la ventana cambia)', async () => {
    const device = getDeviceId(), win = getClientId();
    g.sessionStorage = store();
    assert.equal(getDeviceId(), device);
    assert.notEqual(getClientId(), win);
  });
  await t('un ticket en espera de verdad frena el turno y el Z', async () => {
    await report(1, mariel.id);
    assert.match((await heldBlockForSession(prisma, mariel))!, /1 ticket en espera en Terminal 1 \(po\)/);
    assert.match((await heldBlockForZ(prisma))!, /cierre Z/);
    assert.equal(await heldBlockForSession(prisma, juan), null);
  });
  await t('pausar, reabrir el programa y cobrar: no queda nada pegado', async () => {
    await report(1, mariel.id);
    g.sessionStorage = store();
    await report(1, mariel.id);
    await report(0, mariel.id);
    assert.equal(rows.size, 0);
    assert.equal(await heldBlockForSession(prisma, mariel), null);
    assert.equal(await heldBlockForZ(prisma), null);
  });
  await t('el aviso viejo que quedó pegado ya no frena', async () => {
    await report(1, mariel.id, '895585de-3ce2-4ef4-be42-c0bc2e71f431');
    assert.equal(await heldBlockForSession(prisma, mariel), null);
    assert.equal(await heldBlockForZ(prisma), null);
  });
  await t('cobrar en una caja no destraba el ticket de otra', async () => {
    await report(1, mariel.id);
    await report(1, juan.id, 'caja-otra-pc');
    await report(0, mariel.id);
    assert.equal(await heldBlockForSession(prisma, mariel), null);
    assert.ok(await heldBlockForSession(prisma, juan));
  });
  console.log(`\n${ok} pruebas bien`);
})().catch((e) => { console.error(e); process.exit(1); });
