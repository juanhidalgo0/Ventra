import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import api from '../../services/api';
import { BadgeCheck, Gift, MessageCircle, Plus, Search } from 'lucide-react';
import { PageHeader } from '../ui/Page';
import { ScreenHeader, money } from '../mobile/ui';
import { useOwnerMobile } from '../../utils/ownerMobile';
import { useOnlineOrders, startOnlineOrdersSync } from '../../services/onlineStoreOrders';
import { loadStoreConfig, saveStoreConfig } from '../../services/onlineStore';
import { localNow, newId, type AgendaConfig, type Membership } from '../../services/agenda';
import { subscribeVouchers, creditsLeft, isExpired, type Voucher } from '../../services/agendaVouchers';
import { input } from './agendaUi';
import { Detail, PlanSheet, Sell, primary, shortDate, soft } from './VoucherSheets';

const box = 'bg-white rounded-2xl border border-slate-200/80';

/** Gift cards y abonos: se venden acá, el cliente reserva con su código y el turno ya figura pago. */
export default function VouchersScreen() {
  const mobile = useOwnerMobile().active;
  const navigate = useNavigate();
  const { storeId } = useOnlineOrders();
  const [cfg, setCfg] = useState<{ agenda: AgendaConfig; slug: string; business: string } | null>(null);
  const [list, setList] = useState<Voucher[] | null>(null);
  const [tab, setTab] = useState<'gift' | 'member'>('gift');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [selling, setSelling] = useState(false);
  const [plan, setPlan] = useState<Membership | null>(null);
  const today = localNow().dateKey;

  useEffect(() => { startOnlineOrdersSync(); }, []);
  useEffect(() => {
    if (!storeId) return;
    loadStoreConfig(storeId)
      .then((c: any) => setCfg({ agenda: { services: [], staff: [], ...c.agenda }, slug: c.subdomain, business: c.businessName }))
      .catch(() => toast.error('No se pudo cargar tu agenda'));
    return subscribeVouchers(storeId, setList, () => { setList([]); toast.error('No se pudieron cargar las gift cards'); });
  }, [storeId]);

  /** Se relee la agenda antes de guardar, para no pisar un cambio hecho desde otro equipo */
  const saveAgenda = async (patch: Partial<AgendaConfig>) => {
    if (!storeId || !cfg) return false;
    try {
      const live: any = await loadStoreConfig(storeId);
      const agenda = { services: [], staff: [], ...live.agenda, ...patch };
      await saveStoreConfig(storeId, { agenda } as any);
      setCfg({ ...cfg, agenda });
      return true;
    } catch { toast.error('No se pudo guardar. Revisá internet.'); return false; }
  };

  const offered = !!cfg?.agenda.gifts?.enabled;
  const giftItems = cfg?.agenda.gifts?.items || [];
  const online = !!cfg?.agenda.gifts?.online;
  // Para cobrar online hace falta su Mercado Pago conectado (se conecta en Reservas y señas)
  const setOnline = async (on: boolean) => {
    if (on) {
      const mp = await api.get('/mercadopago/status', { silent: true } as any).then(({ data }) => data).catch(() => null);
      if (!mp) return toast.error('No se pudo consultar tu Mercado Pago. Revisá internet.');
      if (!mp.connected || mp.needsReconnect) { toast('Primero conectá tu Mercado Pago acá'); return navigate('/agenda/reservas'); }
    }
    if (await saveAgenda({ gifts: { enabled: offered, online: on, items: giftItems } })) toast.success(on ? 'Listo: ya las pueden pagar en tu página' : 'Ahora te las piden por WhatsApp');
  };
  const plans = tab === 'gift' ? giftItems : cfg?.agenda.memberships || [];
  const savePlans = (l: Membership[]) => saveAgenda(tab === 'member' ? { memberships: l }
    // La primera gift card ya queda a la vista en la página
    : { gifts: { enabled: cfg?.agenda.gifts?.items ? offered : true, online, items: l } });
  const activePlans = plans.filter((p) => p.active !== false);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase(), code = t.replace(/[^a-z0-9]/g, '');
    return (list || []).filter((v) => v.kind === tab && (!t || v.name.toLowerCase().includes(t)
      || (code && (v.code.toLowerCase().includes(code) || (v.phone || '').replace(/\D/g, '').includes(code)))));
  }, [list, tab, q]);
  const stats = useMemo(() => {
    const live = (list || []).filter((v) => v.active);
    const members = live.filter((v) => v.kind === 'member');
    return {
      month: (list || []).filter((v) => v.kind === tab).flatMap((v) => v.sales || []).filter((s) => s.dateKey.startsWith(today.slice(0, 7))).reduce((s, x) => s + x.amount, 0),
      unused: live.filter((v) => v.kind === 'gift' && !isExpired(v, today) && creditsLeft(v) > 0).length,
      ok: members.filter((v) => !isExpired(v, today)).length,
      late: members.filter((v) => isExpired(v, today)).length,
    };
  }, [list, tab, today]);

  const stateOf = (v: Voucher): [string, string] => {
    const off = 'bg-slate-100 text-slate-500', good = 'bg-emerald-50 text-emerald-700', warn = 'bg-amber-50 text-amber-800';
    if (!v.active) return [v.kind === 'gift' ? 'Anulada' : 'Anulado', off];
    if (isExpired(v, today)) return [v.kind === 'member' ? 'Hay que renovar' : 'Vencida', warn];
    if (v.kind === 'gift') return creditsLeft(v) > 0 ? ['Sin usar', good] : ['Usada', off];
    const n = creditsLeft(v);
    return n ? [n === 1 ? 'Le queda 1 visita' : `Le quedan ${n} visitas`, good] : ['Usó todas', 'bg-sky-50 text-sky-700'];
  };

  const newPlan = () => setPlan({ id: newId(), name: '', price: 0, includes: [], active: true });
  const noPlans = !activePlans.length;
  const sellBtn = (
    <button onClick={noPlans ? newPlan : () => setSelling(true)} disabled={!cfg || !list} className={`${primary} ${mobile ? 'w-full' : ''}`}>
      <Plus className="w-5 h-5" /> {tab === 'gift' ? (noPlans ? 'Crear la primera gift card' : 'Vender gift card') : noPlans ? 'Crear el primer abono' : 'Vender abono'}
    </button>
  );

  const body = !storeId ? <p className="p-10 text-center text-medio text-slate-500">Primero armá tu página de turnos en Agenda.</p> : (
    <div className={`${mobile ? 'px-4 py-4 pb-24' : 'p-6 ancho-pagina w-full mx-auto'} space-y-4`}>
      <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 max-w-md">
        {([['gift', 'Gift cards'], ['member', 'Abonos']] as const).map(([id, text]) => (
          <button key={id} onClick={() => { setTab(id); setQ(''); }} aria-pressed={tab === id} className={`h-10 rounded-lg text-cuerpo font-semibold ${tab === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>{text}</button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className={`${box} p-4`}>
          <p className="text-chico text-slate-500">Vendido este mes</p>
          <p className="text-titulo font-bold text-slate-900 tabular-nums">{list ? money(stats.month) : '…'}</p>
        </div>
        <div className={`${box} p-4`}>
          <p className="text-chico text-slate-500">{tab === 'gift' ? 'Gift cards sin usar' : 'Abonos al día'}</p>
          <p className="text-titulo font-bold text-slate-900 tabular-nums">{!list ? '…' : tab === 'gift' ? stats.unused : stats.ok}</p>
          {tab === 'member' && stats.late > 0 && <p className="text-chico font-semibold text-amber-800">{stats.late} para renovar</p>}
        </div>
      </div>
      {mobile && sellBtn}

      <div className={`grid gap-4 ${mobile ? '' : 'lg:grid-cols-[minmax(0,1fr)_340px] items-start'}`}>
        <section className={`${box} overflow-hidden`}>
          <div className="p-3 border-b border-slate-100 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-6 top-1/2 -translate-y-1/2" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre, teléfono o código" className={`${input} !pl-9`} />
          </div>
          {!list ? <p className="p-6 text-cuerpo text-slate-400">Cargando…</p> : !shown.length ? (
            <div className="px-6 py-10 text-center">
              <p className="text-medio font-semibold text-slate-800">{q ? 'No encontramos nada con eso' : tab === 'gift' ? 'Todavía no vendiste gift cards' : 'Todavía no vendiste abonos'}</p>
              {!q && <p className="mt-1 text-cuerpo text-slate-500 max-w-sm mx-auto">{tab === 'gift' ? 'Cobrás hoy y quien la recibe reserva con su código, sin pagar.' : 'El cliente paga una vez por mes y reserva sin pagar en el momento.'}</p>}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {shown.map((v) => {
                const [text, cls] = stateOf(v);
                return (
                  <button key={v.code} onClick={() => setOpen(v.code)} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-slate-50">
                    <span className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${v.active ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-400'}`}>{v.kind === 'gift' ? <Gift className="w-5 h-5" /> : <BadgeCheck className="w-5 h-5" />}</span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-medio font-semibold text-slate-900 truncate">{v.name}</span>
                      <span className="block text-chico text-slate-500 truncate">{v.kind === 'gift' ? `${v.title}${v.from ? ` · de ${v.from}` : ''}` : v.planName}{v.validUntil ? ` · hasta el ${shortDate(v.validUntil)}` : ''}</span>
                    </span>
                    <span className={`text-chico font-semibold px-2.5 py-1 rounded-full shrink-0 ${cls}`}>{text}</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {cfg && (
          <section className={`${box} p-4`}>
            <p className="text-medio font-semibold text-slate-900">{tab === 'gift' ? 'Las que vendés' : 'Tus abonos'}</p>
            <p className="text-chico text-slate-500 mb-3">{tab === 'gift' ? 'Cada una es un vale por el servicio que elijas.' : 'Se ven en tu página y te los piden por WhatsApp.'}</p>
            <div className="space-y-2">
              {plans.map((p) => (
                <button key={p.id} onClick={() => setPlan(p)} className={`w-full text-left rounded-xl border border-slate-200 p-3 hover:bg-slate-50 ${p.active === false ? 'opacity-60' : ''}`}>
                  <span className="flex justify-between gap-2 text-medio font-semibold text-slate-900"><span>{p.name}</span><span className="tabular-nums shrink-0">{money(p.price)}</span></span>
                  {(tab === 'member' || p.active === false) && <span className="block text-chico text-slate-500">{tab === 'member' ? `Por mes: ${p.includes.map((i) => `${i.qty} ${cfg.agenda.services.find((s) => s.id === i.serviceId)?.name || 'servicio'}`).join(' + ')}` : ''}{p.active === false ? ' No se ofrece' : ''}</span>}
                </button>
              ))}
              <button onClick={newPlan} className={`${soft} w-full`}><Plus className="w-4 h-4" /> {tab === 'gift' ? 'Nueva gift card' : 'Nuevo abono'}</button>
            </div>
            {tab === 'gift' && giftItems.length > 0 && (
              <div className="mt-4 pt-4 border-t border-slate-100 space-y-4">
                <label className="flex items-center gap-3 cursor-pointer">
                  <span className="flex-1">
                    <span className="block text-medio font-semibold text-slate-900">Ofrecerlas en mi página</span>
                    <span className="block text-chico text-slate-500">{online ? 'Las compran y pagan solos.' : 'Tus clientes las ven y te las piden por WhatsApp.'}</span>
                  </span>
                  <input type="checkbox" className="w-6 h-6 accent-rose-600" checked={offered} onChange={(e) => saveAgenda({ gifts: { enabled: e.target.checked, online, items: giftItems } })} />
                </label>
                {offered && (
                  <label className="flex items-center gap-3 cursor-pointer">
                    <span className="flex-1">
                      <span className="block text-medio font-semibold text-slate-900">Que paguen con Mercado Pago</span>
                      <span className="block text-chico text-slate-500">La plata va a tu cuenta y la tarjeta les llega sola por email y WhatsApp.</span>
                    </span>
                    <input type="checkbox" className="w-6 h-6 accent-rose-600" checked={online} onChange={(e) => setOnline(e.target.checked)} />
                  </label>
                )}
              </div>
            )}
          </section>
        )}
      </div>

      {open && cfg && <Detail storeId={storeId} v={list?.find((x) => x.code === open)} slug={cfg.slug} business={cfg.business} onClose={() => setOpen(null)} />}
      {selling && cfg && <Sell storeId={storeId} kind={tab} agenda={cfg.agenda} plans={activePlans} onClose={() => setSelling(false)} onSold={(v) => { setSelling(false); setOpen(v.code); }} />}
      {plan && cfg && (
        <PlanSheet kind={tab} plan={plan} agenda={cfg.agenda} isNew={!plans.some((p) => p.id === plan.id)} onClose={() => setPlan(null)}
          onSave={async (p) => {
            const next = plans.some((x) => x.id === p.id) ? plans.map((x) => (x.id === p.id ? p : x)) : [...plans, p];
            if (await savePlans(next)) { toast.success('Guardado'); setPlan(null); }
          }}
          onDelete={async () => { if (await savePlans(plans.filter((x) => x.id !== plan.id))) setPlan(null); }} />
      )}
    </div>
  );

  if (mobile) {
    return (
      <div className="flex-1 min-h-0 flex flex-col">
        <ScreenHeader back title="Gift cards y abonos" />
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">{body}</div>
      </div>
    );
  }
  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50">
      <div className="ancho-pagina w-full mx-auto px-6 pt-6">
        <PageHeader eyebrow="Agenda" title="Gift cards y abonos" description="Cobrás ahora, y el cliente reserva con su código sin volver a pagar." actions={storeId ? sellBtn : undefined} />
      </div>
      {body}
    </div>
  );
}
