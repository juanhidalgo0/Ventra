import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { ArrowDownRight, ArrowUpRight, Download, Lightbulb, Loader2, Share2, Trophy } from 'lucide-react';
import { addDays, fetchBookingsRange, localNow, subscribeClients, type AgendaClient, type AgendaConfig, type Booking } from '../../services/agenda';
import { agendaNumbers, WEEKDAYS, type AgendaNumbers, type Milestone, type Totals } from '../../services/agendaNumbers';
import { loadStoreConfig } from '../../services/onlineStore';
import { useOnlineOrders, startOnlineOrdersSync } from '../../services/onlineStoreOrders';
import { usePlanStore, isAgendaOnly } from '../../stores/planStore';
import { useOwnerMobile } from '../../utils/ownerMobile';
import { PageHeader } from '../ui/Page';
import { ScreenHeader, money } from '../mobile/ui';
import { Modal } from './agendaUi';

/** Números de la agenda en frases: cómo va el mes, cuándo viene la gente, qué deja más y logros para compartir */
export default function AgendaNumbersScreen() {
  const mobile = useOwnerMobile().active;
  const agendaOnly = usePlanStore((s) => isAgendaOnly(s.features));
  const { storeId } = useOnlineOrders();
  const today = localNow().dateKey;
  const [list, setList] = useState<Booking[] | null>(null);
  const [clients, setClients] = useState<AgendaClient[] | null>(null);
  const [store, setStore] = useState<any>(null);
  const [story, setStory] = useState<Milestone | null>(null);

  useEffect(() => { startOnlineOrdersSync(); }, []);
  useEffect(() => {
    if (!storeId) return;
    // 90 días alcanzan para el mes pasado entero y el mapa de 12 semanas
    fetchBookingsRange(storeId, addDays(today, -90), today).then(setList).catch(() => setList([]));
    loadStoreConfig(storeId).then((c) => setStore(c || {})).catch(() => setStore({}));
    return subscribeClients(storeId, setClients, () => setClients([]));
  }, [storeId, today]);

  const agenda: AgendaConfig | null = store?.agenda || null;
  const n = useMemo(() => (list ? agendaNumbers(list, today, agenda, clients) : null), [list, today, agenda, clients]);

  const body = !n ? (
    <p className="py-16 text-cuerpo text-slate-500 flex items-center justify-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Sacando cuentas…</p>
  ) : (
    <div className={`ancho-pagina w-full mx-auto space-y-4 ${mobile ? 'p-4' : 'px-6 pb-10'}`}>
      <Phrases n={n} />
      <MonthCompare n={n} />
      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Heat n={n} />
        <Milestones n={n} onShare={setStory} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Bars title={`Lo que más te dejó en ${n.monthName}`} rows={n.services.map((s) => ({ name: s.name, value: s.money, sub: `${s.turns} turno${s.turns === 1 ? '' : 's'}` }))} empty="Todavía no hay turnos atendidos este mes." />
        {n.staff.length > 1 && <Bars title={`Por profesional en ${n.monthName}`} rows={n.staff.map((s) => ({ name: s.name || 'Sin nombre', value: s.money, sub: `${s.turns} turno${s.turns === 1 ? '' : 's'}` }))} empty="" />}
      </div>
    </div>
  );

  const modal = story && <StoryModal m={story} name={store?.businessName || 'Mi negocio'} brand={store?.brandColor} onClose={() => setStory(null)} />;
  if (mobile) return (
    <div className="flex-1 min-h-0 flex flex-col">
      <ScreenHeader back={!agendaOnly} title="Números" subtitle={n ? `${n.monthName.charAt(0).toUpperCase() + n.monthName.slice(1)} hasta hoy` : 'Cargando…'} />
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain bg-slate-50">{body}</div>
      {modal}
    </div>
  );
  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50">
      <div className="ancho-pagina w-full mx-auto px-6 pt-6">
        <PageHeader eyebrow="Agenda" title="Números" description="Cómo viene tu negocio, dicho en simple." />
      </div>
      {body}
      {modal}
    </div>
  );
}

const card = 'bg-white rounded-2xl border border-slate-200/80 p-4 md:p-5';
const h2 = 'text-medio font-bold text-slate-900';

function Phrases({ n }: { n: AgendaNumbers }) {
  if (!n.phrases.length) return (
    <div className={card}><p className="text-medio text-slate-700">Cuando tengas más turnos cargados, acá te vamos a contar cómo viene tu negocio: si vas mejor que el mes pasado, tus días fuertes y los horarios flojos.</p></div>
  );
  const tone = { good: 'bg-emerald-50 text-emerald-900 ring-emerald-200', bad: 'bg-amber-50 text-amber-950 ring-amber-200', info: 'bg-white text-slate-800 ring-slate-200' } as const;
  return (
    <div className="grid gap-2.5 md:grid-cols-2">
      {n.phrases.map((p, i) => (
        <div key={i} className={`rounded-2xl ring-1 ring-inset px-4 py-3.5 ${tone[p.tone]} ${i === 0 ? 'md:col-span-2' : ''}`}>
          <p className={`${i === 0 ? 'text-titulo' : 'text-medio'} font-bold leading-snug flex items-start gap-2`}>
            {p.tone === 'good' ? <ArrowUpRight className="w-5 h-5 mt-0.5 shrink-0 text-emerald-600" /> : p.tone === 'bad' ? <ArrowDownRight className="w-5 h-5 mt-0.5 shrink-0 text-amber-600" /> : null}
            <span>{p.text}</span>
          </p>
          {p.hint && <p className="mt-1 text-cuerpo opacity-80 flex items-start gap-1.5"><Lightbulb className="w-4 h-4 mt-0.5 shrink-0" /> {p.hint}</p>}
        </div>
      ))}
    </div>
  );
}

function MonthCompare({ n }: { n: AgendaNumbers }) {
  const rows: [string, keyof Totals, (v: number) => string, boolean][] = [
    ['Cobrado', 'money', money, true], ['Turnos atendidos', 'turns', String, true], ['Clientes nuevos', 'fresh', String, true], ['Faltas', 'noShows', String, false],
  ];
  return (
    <div className={card}>
      <p className={h2}>{n.monthName.charAt(0).toUpperCase() + n.monthName.slice(1)} hasta hoy</p>
      <p className="text-cuerpo text-slate-500">Comparado con {n.prevName} hasta el mismo día</p>
      <div className="mt-3 grid grid-cols-2 md:grid-cols-4 gap-2.5">
        {rows.map(([label, k, fmt, upGood]) => {
          const a = n.now[k], b = n.prev[k], d = a - b;
          const good = d === 0 ? null : (d > 0) === upGood;
          return (
            <div key={k} className="rounded-xl bg-slate-50 px-3 py-3">
              <p className="text-chico text-slate-500">{label}</p>
              <p className="text-titulo font-bold text-slate-900 tabular-nums truncate">{fmt(a)}</p>
              <p className={`text-chico font-semibold tabular-nums ${good === null ? 'text-slate-400' : good ? 'text-emerald-700' : 'text-amber-700'}`}>
                {b === 0 && a === 0 ? 'Igual' : d === 0 ? `Igual que ${n.prevName}` : `${d > 0 ? '+' : '−'}${fmt(Math.abs(d))} vs ${fmt(b)}`}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Mapa de calor: días (lunes a domingo) por horas en que se atiende */
function Heat({ n }: { n: AgendaNumbers }) {
  const days = [1, 2, 3, 4, 5, 6, 0].filter((d) => n.open[d].some(Boolean) || n.heat[d].some((v) => v > 0));
  const hrs = Array.from({ length: 24 }, (_, h) => h).filter((h) => days.some((d) => n.open[d][h] || n.heat[d][h] > 0));
  const max = Math.max(1, ...days.flatMap((d) => hrs.map((h) => n.heat[d][h])));
  const total = n.heat.flat().reduce((a, b) => a + b, 0);
  return (
    <div className={card}>
      <p className={h2}>Cuándo viene la gente</p>
      <p className="text-cuerpo text-slate-500">Turnos de las últimas {n.heatWeeks} semanas, por día y hora</p>
      {!total || !hrs.length ? <p className="mt-4 text-cuerpo text-slate-500">Todavía no hay turnos para armar el mapa.</p> : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-separate" style={{ borderSpacing: 3 }}>
            <thead><tr><th />{hrs.map((h, i) => <th key={h} className="text-nota font-medium text-slate-400 tabular-nums">{hrs.length > 10 && i % 2 ? '' : h}</th>)}</tr></thead>
            <tbody>
              {days.map((d) => (
                <tr key={d}>
                  <th className="text-chico font-semibold text-slate-600 text-left pr-1 capitalize">{WEEKDAYS[d].slice(0, 3)}</th>
                  {hrs.map((h) => {
                    const v = n.heat[d][h], o = n.open[d][h];
                    const a = v ? 0.15 + 0.85 * (v / max) : 0;
                    return (
                      <td key={h} title={`${WEEKDAYS[d]} ${h} h: ${v} turno${v === 1 ? '' : 's'}`} aria-label={`${WEEKDAYS[d]} a las ${h}: ${v} turnos`}
                        className={`h-7 min-w-[18px] rounded-md ${!o && !v ? 'bg-slate-50' : ''}`}
                        style={v ? { background: `rgba(22, 113, 96, ${a})` } : o ? { background: 'var(--w-tile-2, #EEF2F1)' } : undefined} />
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-nota text-slate-500 flex items-center gap-2">Menos <span className="inline-flex gap-0.5">{[0.15, 0.4, 0.7, 1].map((x) => <span key={x} className="w-4 h-3 rounded-sm" style={{ background: `rgba(22, 113, 96, ${x})` }} />)}</span> Más</p>
        </div>
      )}
    </div>
  );
}

function Milestones({ n, onShare }: { n: AgendaNumbers; onShare: (m: Milestone) => void }) {
  return (
    <div className={`${card} flex flex-col`}>
      <p className={h2}>Logros</p>
      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <div className="rounded-xl bg-slate-50 px-3 py-3"><p className="text-titulo font-bold tabular-nums">{n.totalTurns.toLocaleString('es-AR')}</p><p className="text-chico text-slate-500">Turnos atendidos</p></div>
        <div className="rounded-xl bg-slate-50 px-3 py-3"><p className="text-titulo font-bold tabular-nums">{n.totalClients.toLocaleString('es-AR')}</p><p className="text-chico text-slate-500">Clientes distintos</p></div>
      </div>
      {n.reached ? (
        <div className="mt-3 rounded-2xl bg-gradient-to-br from-amber-50 to-amber-100/60 ring-1 ring-inset ring-amber-200 p-4 flex-1 flex flex-col">
          <p className="text-medio font-bold text-amber-950 flex items-center gap-2"><Trophy className="w-5 h-5 text-amber-600" /> ¡Llegaste a {n.reached.label}!</p>
          <p className="text-cuerpo text-amber-900/80 mt-1">Contalo en tus historias: a tus clientes les gusta ver que te va bien.</p>
          <button onClick={() => onShare(n.reached!)} className="ag-press mt-3 h-11 rounded-xl bg-slate-900 text-white font-semibold flex items-center justify-center gap-2"><Share2 className="w-4 h-4" /> Armar historia</button>
        </div>
      ) : <p className="mt-3 text-cuerpo text-slate-500">Cuando llegues a 50 turnos atendidos te armamos una historia para festejarlo.</p>}
      {n.next && <p className="mt-3 text-cuerpo text-slate-600">Te faltan <b>{n.next.left.toLocaleString('es-AR')}</b> para {n.next.label}.</p>}
    </div>
  );
}

function Bars({ title, rows, empty }: { title: string; rows: { name: string; value: number; sub: string }[]; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className={card}>
      <p className={h2}>{title}</p>
      {!rows.length ? <p className="mt-3 text-cuerpo text-slate-500">{empty}</p> : (
        <ul className="mt-3 space-y-3">
          {rows.map((r) => (
            <li key={r.name}>
              <div className="flex items-baseline justify-between gap-3"><span className="text-cuerpo font-semibold text-slate-800 truncate">{r.name}</span><span className="text-cuerpo font-bold tabular-nums">{money(r.value)}</span></div>
              <div className="mt-1 flex items-center gap-2"><span className="h-2 rounded-full bg-rose-600" style={{ width: `${Math.max(3, (r.value / max) * 100)}%` }} /><span className="text-nota text-slate-500 shrink-0">{r.sub}</span></div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------- Historia para Instagram (1080 x 1920) ----------
const W = 1080, H = 1920;
const FONT = '"Plus Jakarta Sans Variable", "Plus Jakarta Sans", system-ui, sans-serif';
function fit(g: CanvasRenderingContext2D, text: string, weight: number, size: number, max: number) {
  do { g.font = `${weight} ${size}px ${FONT}`; size -= 4; } while (g.measureText(text).width > max && size > 24);
}
function drawStory(c: HTMLCanvasElement, m: Milestone, name: string, brand: string) {
  const g = c.getContext('2d');
  if (!g) return;
  c.width = W; c.height = H;
  g.fillStyle = '#10221D'; g.fillRect(0, 0, W, H);
  // Papelitos de festejo
  const colors = [brand, '#F5B941', '#FFFFFF', '#E86F5C'];
  let seed = m.value;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  for (let i = 0; i < 70; i++) {
    g.save(); g.translate(rnd() * W, 200 + rnd() * 560); g.rotate(rnd() * Math.PI); g.globalAlpha = 0.8;
    g.fillStyle = colors[i % colors.length]; g.fillRect(-9, -18, 18, 36); g.restore();
  }
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillStyle = '#FFFFFF'; fit(g, name, 700, 56, W - 200); g.fillText(name, W / 2, 900);
  const num = m.value.toLocaleString('es-AR');
  g.fillStyle = brand; fit(g, num, 800, 340, W - 160); g.fillText(num, W / 2, 1230);
  const what = m.label.replace(/^[\d.]+\s/, '');
  g.fillStyle = '#FFFFFF'; fit(g, what, 800, 92, W - 160); g.fillText(what, W / 2, 1360);
  g.fillStyle = '#C3CFCA'; g.font = `500 46px ${FONT}`; g.fillText('¡Gracias a todos los que nos eligen!', W / 2, 1480);
}

function StoryModal({ m, name, brand, onClose }: { m: Milestone; name: string; brand?: string; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const color = /^#[0-9a-f]{6}$/i.test(brand || '') ? brand! : '#2FBF8F';
  useEffect(() => {
    let alive = true;
    const paint = () => { if (alive && canvas.current) drawStory(canvas.current, m, name, color); };
    paint();
    Promise.all([500, 700, 800].map((w) => document.fonts.load(`${w} 60px ${FONT}`))).then(paint).catch(() => {});
    return () => { alive = false; };
  }, [m, name, color]);
  const canShare = (() => { try { return !!navigator.canShare?.({ files: [new File([''], 'a.png', { type: 'image/png' })] }); } catch { return false; } })();
  const go = async (share: boolean) => {
    try {
      const blob = await new Promise<Blob>((ok, no) => canvas.current!.toBlob((b) => (b ? ok(b) : no(new Error('sin imagen'))), 'image/png'));
      const f = new File([blob], `logro-${m.value}.png`, { type: 'image/png' });
      if (share) return await navigator.share({ files: [f] });
      const a = document.createElement('a'), url = URL.createObjectURL(f);
      a.href = url; a.download = f.name; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast.success('Imagen guardada: subila a tu historia');
    } catch (err: any) { if (err?.name !== 'AbortError') toast.error('No se pudo preparar la imagen'); }
  };
  return (
    <Modal title="Historia para festejar" onClose={onClose} footer={
      <div className={`grid gap-2 ${canShare ? 'grid-cols-2' : ''}`}>
        <button onClick={() => go(false)} className={`ag-press h-12 rounded-2xl font-semibold flex items-center justify-center gap-2 ${canShare ? 'bg-slate-100 text-slate-800' : 'bg-rose-600 text-white'}`}><Download className="w-5 h-5" /> Guardar imagen</button>
        {canShare && <button onClick={() => go(true)} className="ag-press h-12 rounded-2xl bg-rose-600 text-white font-semibold flex items-center justify-center gap-2"><Share2 className="w-5 h-5" /> Compartir</button>}
      </div>
    }>
      <canvas ref={canvas} role="img" aria-label={`${name}: ${m.label}`} className="block mx-auto w-full max-w-[260px] rounded-2xl" style={{ aspectRatio: '9 / 16' }} />
    </Modal>
  );
}
