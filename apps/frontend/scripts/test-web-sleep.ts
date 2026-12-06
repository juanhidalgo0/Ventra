// Pestaña olvidada de la caja web (src/services/webSleep.ts): cuándo duerme, qué espera y cómo vuelve.
//   npx tsx scripts/test-web-sleep.ts
import { createSleeper, HIDDEN_MS, UNTOUCHED_MS } from '../src/services/webSleep';

let ok = 0, bad = 0;
const check = (name: string, cond: boolean, extra = '') => { if (cond) { ok++; console.log('ok    ' + name); } else { bad++; console.log('FALLA ' + name + ' ' + extra); } };

function make(go: () => Promise<boolean> = async () => false) {
  const st = { t: 1_000_000, hidden: false, sleeps: 0, wakes: 0 };
  const s = createSleeper({ now: () => st.t, hidden: () => st.hidden, mustStayAwake: go, onSleep: () => st.sleeps++, onWake: () => st.wakes++ });
  return { st, s, hide() { st.hidden = true; s.visibility(); }, show() { st.hidden = false; s.visibility(); } };
}

(async () => {
  { const { st, s } = make();
    st.t += HIDDEN_MS * 3; await s.tick();
    check('a la vista y quieta un rato: sigue despierta', !s.isAsleep());
    let n = 0; await s.get('/a', async () => ++n);
    check('despierta: cada consulta sale en el momento', n === 1);
    st.t += UNTOUCHED_MS; await s.tick();
    check('a la vista, 3 h sin tocarla: duerme', s.isAsleep() && st.sleeps === 1); }

  { const x = make(); x.hide();
    x.st.t += HIDDEN_MS - 1; await x.s.tick();
    check('de fondo menos de 10 min: sigue despierta', !x.s.isAsleep());
    x.st.t += 1; await x.s.tick();
    check('de fondo 10 min: duerme', x.s.isAsleep());
    let calls = 0; const run = async () => { calls++; return { data: calls }; };
    const ps = Array.from({ length: 3000 }, () => x.s.get('/cash/current|null', run));
    const other = x.s.get('/go/orders|{}', async () => 'otra');
    await new Promise((r) => setTimeout(r, 20));
    check('dormida: ninguna consulta sale', calls === 0);
    x.s.touch();
    check('un movimiento con la pestaña todavía de fondo no la despierta', x.s.isAsleep());
    x.show();
    const rs = await Promise.all(ps);
    check('al volver: las 3.000 repetidas salen como UNA', calls === 1 && rs.every((r) => r.data === 1), `calls ${calls}`);
    check('al volver: las distintas salen también', (await other) === 'otra');
    check('al volver: avisa una vez', x.st.wakes === 1 && !x.s.isAsleep());
    await x.s.get('/cash/current|null', run);
    check('despierta de nuevo: consulta de verdad', calls === 2);
    x.hide(); x.st.t += HIDDEN_MS; await x.s.tick();
    const p = x.s.get('/cash/current|null', run); x.show(); await p;
    check('segunda vez dormida: no repite la respuesta vieja', calls === 3); }

  { const x = make(); x.hide(); x.st.t += HIDDEN_MS; await x.s.tick();
    const a = x.s.get('/x', async () => { throw new Error('sin servidor'); }); const b = x.s.get('/x', async () => 1);
    x.show(); const r = await Promise.allSettled([a, b]);
    check('si al volver falla, falla como siempre (no queda colgada)', r.every((y) => y.status === 'rejected')); }

  { const x = make(async () => true); x.hide(); x.st.t += HIDDEN_MS * 50; await x.s.tick();
    check('comercio con GO: nunca duerme', !x.s.isAsleep()); }
  { const x = make(async () => { throw new Error('sin señal'); }); x.hide(); x.st.t += HIDDEN_MS * 50; await x.s.tick();
    check('si no se sabe si tiene GO: no duerme', !x.s.isAsleep()); }
  { let release: (v: boolean) => void = () => {}; const x = make(() => new Promise((r) => { release = r; }));
    x.hide(); x.st.t += HIDDEN_MS; const t = x.s.tick(); x.show(); release(false); await t;
    check('si la persona vuelve mientras se preguntaba: no duerme', !x.s.isAsleep()); }
  { const x = make(); x.hide(); x.st.t += HIDDEN_MS - 1; x.show(); x.hide(); x.st.t += HIDDEN_MS - 1; await x.s.tick();
    check('ir y volver reinicia la cuenta', !x.s.isAsleep()); }

  console.log(`\n${ok} bien, ${bad} mal`);
  process.exit(bad ? 1 : 0);
})();
