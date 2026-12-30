import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, CircleAlert, Lightbulb, ListChecks, type LucideIcon } from 'lucide-react';
import api from '../../services/api';
import { addDays, fetchBookingsRange, localNow, waRemindersAvailable, waUsage, type AgendaConfig } from '../../services/agenda';
import { CHECK_DAYS, checkAgenda, readOk, splitOk, type CheckInput, type CheckIssue, type CheckLevel } from '../../services/agendaCheck';
import { setStoreSetting } from '../../services/storeSettings';
import { IS_DEMO_BUILD } from '../../demo/flag';
import { Modal } from './agendaUi';

/**
 * Lista de control de la agenda (solo el dueño). En Configurar está siempre; en la agenda del día sale solo si hay algo que no
 * deja reservar o cobra mal. Mira lo guardado, no lo que se está editando.
 */

const OK_KEY = 'agenda_check_ok';
const GROUPS: { level: CheckLevel; title: string; icon: LucideIcon; cls: string }[] = [
  { level: 'error', title: 'Hay que corregir', icon: CircleAlert, cls: 'text-red-600' },
  { level: 'aviso', title: 'Conviene revisar', icon: AlertTriangle, cls: 'text-amber-600' },
  { level: 'idea', title: 'Para aprovechar más', icon: Lightbulb, cls: 'text-sky-600' },
];

type Extra = Pick<CheckInput, 'bookings' | 'mp' | 'wa' | 'access'>;

/** Lo que hay que ir a buscar. Lo que falla queda sin dato y no se informa; `missed` avisa que la revisión quedó incompleta. */
async function loadExtra(storeId: string, remindersOn: boolean): Promise<Extra & { missed: boolean }> {
  const today = localNow().dateKey;
  let missed = false;
  const soft = <T,>(p: Promise<T>) => p.catch(() => { missed = true; return undefined; });
  const [bookings, mp, wa, access] = await Promise.all([
    soft(fetchBookingsRange(storeId, today, addDays(today, CHECK_DAYS))),
    soft(api.get('/mercadopago/status', { silent: true } as any).then(({ data }) => (typeof data?.connected === 'boolean' ? data : undefined))),
    remindersOn ? soft(waRemindersAvailable().then((ok) => (ok ? waUsage() : undefined))) : undefined,
    IS_DEMO_BUILD ? undefined : soft(api.get('/agenda-pros', { silent: true } as any).then(({ data }) => (Array.isArray(data) ? data.filter((x: any) => x.isActive !== false).map((x: any) => String(x.staffId)) : undefined))),
  ]);
  return { bookings, mp, wa, access, missed };
}

export default function AgendaCheck({ storeId, agenda, page, agendaOnly, mobile, full }: {
  storeId: string; agenda: AgendaConfig; page: CheckInput['page']; agendaOnly: boolean; mobile: boolean;
  /** Configurar: siempre a la vista y con todos los controles */
  full: boolean;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [extra, setExtra] = useState<(Extra & { missed: boolean }) | null>(null);
  const [ok, setOk] = useState<string[]>(() => readOk(localStorage.getItem(OK_KEY)));
  const [showHidden, setShowHidden] = useState(false);
  const remindersOn = !!agenda.reminders?.enabled;
  const need = full || open;
  const load = useCallback(() => loadExtra(storeId, remindersOn), [storeId, remindersOn]);
  useEffect(() => {
    if (!need) return;
    let alive = true;
    load().then((x) => { if (alive) setExtra(x); });
    return () => { alive = false; };
  }, [need, open, load]);

  const { open: issues, hidden } = useMemo(() => splitOk(checkAgenda({ agenda, page, agendaOnly, ...(extra || {}) }), ok), [agenda, page, agendaOnly, extra, ok]);
  const count = (l: CheckLevel) => issues.filter((i) => i.level === l).length;
  const errors = count('error'), warns = count('aviso'), ideas = count('idea');

  // Recién empieza: ya lo guían los primeros pasos
  if (!agenda.services.length || !agenda.staff.length) return null;
  if (!full && !errors && !open) return null;

  const saveOk = (next: string[]) => { setOk(next); setStoreSetting(OK_KEY, JSON.stringify(next.slice(-80))); };
  const go = (i: CheckIssue) => { setOpen(false); navigate(i.to === 'agenda' ? `/agenda${i.day ? `?dia=${i.day}` : ''}` : `/agenda/${i.to}`); };

  const checking = full && !extra;
  const summary = errors ? `${errors === 1 ? 'Hay 1 cosa' : `Hay ${errors} cosas`} para corregir${warns ? ` y ${warns} para revisar` : ''}`
    : checking ? 'Revisando tu agenda…'
      : warns ? `${warns === 1 ? 'Hay 1 cosa' : `Hay ${warns} cosas`} para revisar`
        : 'Tu agenda está bien cargada';
  const tone = errors ? 'border-red-200 bg-red-50 text-red-900' : warns && !checking ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-slate-200 bg-white text-slate-900';
  const Icon = errors ? CircleAlert : checking ? ListChecks : warns ? AlertTriangle : CheckCircle2;
  const first = issues[0];

  const row = (i: CheckIssue, done = false) => (
    <li key={i.id} className="py-3 first:pt-1">
      <p className="text-medio font-semibold text-slate-900">{i.title}</p>
      <p className="mt-0.5 text-cuerpo text-slate-600">{i.detail}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {done ? <button onClick={() => saveOk(ok.filter((x) => x !== i.id))} className="ag-press h-11 px-4 rounded-xl border border-slate-200 text-cuerpo font-semibold text-slate-700">Volver a avisarme</button> : (
          <>
            <button onClick={() => go(i)} aria-label={`Ir a corregir: ${i.title}`} className="ag-press h-11 px-4 rounded-xl bg-slate-100 text-cuerpo font-semibold text-slate-900 flex items-center gap-1">{i.to === 'agenda' ? 'Ver en la agenda' : 'Ir a corregir'} <ChevronRight className="w-4 h-4" /></button>
            {i.level !== 'error' && <button onClick={() => saveOk([...ok, i.id])} aria-label={`Está bien así: ${i.title}`} className="ag-press h-11 px-3 rounded-xl text-cuerpo font-semibold text-slate-600">Está bien así</button>}
          </>
        )}
      </div>
    </li>
  );

  return (
    <>
      <div className={mobile ? 'px-4 pt-4' : 'px-6 pt-4 ancho-pagina w-full mx-auto'}>
        <button onClick={() => setOpen(true)} className={`ag-press w-full text-left rounded-2xl border px-4 py-3 flex items-center gap-3 ${tone}`}>
          <Icon className={`w-5 h-5 shrink-0 ${errors ? 'text-red-600' : checking ? 'text-slate-500' : warns ? 'text-amber-600' : 'text-emerald-600'}`} />
          <span className="flex-1 min-w-0">
            <span className="block text-medio font-bold">{summary}</span>
            {/* La primera, para saber de qué se trata sin entrar */}
            {(errors || (warns && !checking)) ? <span className="block text-cuerpo truncate opacity-80">{first.title}</span>
              : !checking && ideas ? <span className="block text-cuerpo text-slate-600">{ideas === 1 ? 'Hay 1 idea' : `Hay ${ideas} ideas`} para aprovecharla más</span> : null}
          </span>
          <ChevronRight className="w-5 h-5 shrink-0 opacity-60" />
        </button>
      </div>
      {open && (
        <Modal side title="Lista de control" onClose={() => setOpen(false)}>
          <p className="text-cuerpo text-slate-600">Ventra revisa tus servicios, equipo, precios, avisos y turnos de los próximos {CHECK_DAYS} días. Mira lo que está guardado.</p>
          {extra?.missed && (
            <p role="status" className="mt-3 rounded-xl bg-slate-100 px-3 py-2 text-cuerpo text-slate-700">Una parte no se pudo revisar por la conexión. <button onClick={() => { setExtra(null); load().then(setExtra); }} className="font-semibold underline underline-offset-2 min-h-[44px]">Probar de nuevo</button></p>
          )}
          {!extra && <p role="status" className="mt-3 text-cuerpo text-slate-500">Revisando turnos y cobros…</p>}
          {GROUPS.map(({ level, title, icon: I, cls }) => {
            const list = issues.filter((x) => x.level === level);
            return list.length ? (
              <section key={level} className="mt-5">
                <h4 className="flex items-center gap-2 text-medio font-bold text-slate-900"><I className={`w-5 h-5 ${cls}`} /> {title} <span className="font-semibold text-slate-500">{list.length}</span></h4>
                <ul className="mt-1 divide-y divide-slate-100">{list.map((x) => row(x))}</ul>
              </section>
            ) : null;
          })}
          {extra && !issues.length && (
            <div className="py-10 text-center"><CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" /><p className="mt-3 text-grande font-bold text-slate-900">{extra.missed ? 'Lo que se pudo revisar está bien' : 'No encontramos nada para corregir'}</p></div>
          )}
          {hidden.length > 0 && (
            <section className="mt-5 border-t border-slate-100 pt-2">
              <button onClick={() => setShowHidden(!showHidden)} aria-expanded={showHidden} className="w-full h-11 flex items-center justify-between text-cuerpo font-semibold text-slate-600">Marcaste que están bien ({hidden.length}) <ChevronDown className={`w-4 h-4 transition-transform ${showHidden ? 'rotate-180' : ''}`} /></button>
              {showHidden && <ul className="divide-y divide-slate-100">{hidden.map((x) => row(x, true))}</ul>}
            </section>
          )}
        </Modal>
      )}
    </>
  );
}
