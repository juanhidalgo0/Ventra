import { createContext, useContext, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { PageHeader } from '../ui/Page';
import toast from 'react-hot-toast';
import { Star,
  CalendarDays, ChevronLeft, ChevronRight, Plus, Ban, Settings, Clock, User, Phone, MessageCircle, Check, X, Trash2,
  ExternalLink, ClipboardList, Users, SlidersHorizontal, CalendarClock, Globe, Loader2, Banknote, Share2, HelpCircle, Eye, BellRing, Mail,
  Wallet, BadgeCheck, Smartphone, CloudRain, Car, Tags, Sparkles, Copy, GraduationCap, Pencil, Camera,
} from 'lucide-react';
import { useOnlineOrders, startOnlineOrdersSync } from '../../services/onlineStoreOrders';
import { loadStoreConfig, saveStoreConfig, resolveStoreId, isSubdomainAvailable, uploadStaffPhoto, StoreOwnedElsewhereError, dayRanges, withRanges, type StoreConfig, type DayHours } from '../../services/onlineStore';
import { usePlanStore, isAgendaOnly } from '../../stores/planStore';
import { useBusinessStore, isConsultorio } from '../../stores/businessStore';
import { setStoreSetting } from '../../services/storeSettings';
import { AGENDA_TEMPLATES, detectAgendaKind, type AgendaTemplate } from '../../services/agendaTemplates';
import { agendaTemplateForRubro } from '../../services/signupRubro';
import { useAutoTour } from '../common/tour/GuidedTour';
import { useTourStore, registerTourActions, tourAction } from '../common/tour/tourStore';
import { setTourScreen, AGENDA_WORDS, type AgendaWords } from '../common/tour/tourContext';
import { useClientPreview, demoShareInstead } from '../../services/clientPreview';
import { IS_DEMO_BUILD } from '../../demo/flag';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import api from '../../services/api';
import QRCode from 'qrcode';
import {
  fullAgenda, subscribeBookings, freeStarts, canDo, occupies, localNow, addDays, weekday, dayLabel, hhmm, toMin, newId, STAFF_COLORS,
  createManualBooking, createBlock, setBookingStatus, deleteBooking, whatsappToCustomer, chargeBooking, changePayment, attendBooking, creditOf, dueOf, noShowsOf, saveMyGoal, subscribeClients, aggregateClient, clientKeyOf, PAY_METHODS, type AgendaClient,
  rescheduleBooking, fetchBookingsRange, fetchBooking, markReminded, depositPaid, paidInFull, waRemindersAvailable, REMINDER_WHEN,
  prizeFits, prizeWord, staffRanges, waUsage, payWaUsage, seriesDates, createSeries, seriesUpcoming, cancelBookings, depositFor, subscribePending, type WaUsage,
  isDeskKey, permsOf, staffBookingLink, payoutFor, subscribeStaffPrivate, saveMyHours, createDaysOff, type StaffPerms, type StaffPrivate,
  tipsOf, localTip, paidOnlineAll, extraPaid, stepByService, fitsAt, clashIds, effService, extrasOf, sizesOf, movedPrice, isPlaceKind, plateOf,
  subscribeHolds, holdLive, phoneKeyOf, CHANNEL_LABEL, MANUAL_CHANNELS, type AgendaHold, type BookingChannel,
  type ReminderWhen, type AgendaConfig, type AgendaService, type AgendaStaff, type Booking, type BookingStatus,
} from '../../services/agenda';
import { useOwnerMobile } from '../../utils/ownerMobile';
import { openExternal } from '../subscription/SubscriptionPanel';
import { ScreenHeader, money } from '../mobile/ui';
import { Modal, STATUS, StaffFace, input, label } from './agendaUi';
import { publicStoreUrl, storeHost } from '../../utils/storeLinks';
import { useConfirm } from '../common/ConfirmDialog';
import { CheckCheck, ChevronDown, Gift, MoreHorizontal } from 'lucide-react';
import VoucherPicker from './VoucherPicker';
import { removeVoucher } from '../../services/agendaVouchers';
import { GettingStartedCard } from '../onboarding/GettingStarted';
import { COMING_SOON, comingSoon } from '../../utils/comingSoon';
import PageLook from './PageLook';
import AgendaCheck from './AgendaCheck';
import { ProAccess, StaffExtras, DeskAccess, useAgendaPros } from './ProAccess';
import { ComingSoonBadge } from '../common/ComingSoon';
import { WaitlistBanner } from './Waitlist';
import { VisitFicha } from './ClientFicha';
import { AgendaProSettings, AgendaEmailSettings, WeeklySummarySetting, ReviewSettings } from './ProSettings';
import { AskReview } from './Reviews';
import PlaceGrid from './places/PlaceGrid';
import { ChannelLinks } from './ChannelInsights';
import { ClientSummary, CameOrNot, TurnHistory } from './TurnPanel';
import { MyCashSheet } from './CashClose';
import DaySummary, { gapsToday } from './DaySummary';
import NextTurn, { PayMethods } from './NextTurn';
import SlowHours from './SlowHours';
import { TipPicker, TipsSettings } from './Tips';
import FillGaps from './FillGaps';
import StoryShare from './StoryShare';
import Vacations, { TurnsToMove, turnsToMove } from './Vacations';
import { RaisePrices, SortServices } from './ServiceTools';
import { BookingPolicy, NoShowRule, RequiredData, RulePresets } from './BookingRules';
import { SameClientHint } from './ClientTools';
import MonthGrid, { monthDays } from './MonthGrid';
import { FillBar, occupancy, shortState, span, stateColor, turnExtras, turnState, turnStyle, TurnTicket } from './turnLook';
import { cardKeyOfPhone, LoyaltyBox, LoyaltyRule, PrizeOffer, useLoyaltyCard } from './Loyalty';
import NoticePreview from './NoticePreview';
import WhatsAppBot from './WhatsAppBot';
import { BookingNotices, NoticesSheet, NoticesStatus, noticeSummary } from './Notices';
import { useFitHeight } from './useFitHeight';
import { useTurnDrag, whyNoMove } from './useTurnDrag';
import ImageCropModal, { STORE_LOGO } from '../common/ImageCropModal';
import WashBoard, { Plate } from './places/WashBoard';
import RainSheet from './places/RainSheet';
import { PlaceStart, RatesEditor, ExtrasEditor, SizesEditor, ServiceSizes, CourtFields } from './places/PlaceConfig';

/**
 * Profesional con usuario propio (barbero, estilista...): la agenda muestra solo lo suyo, sin la
 * configuración ni la página. Lo pone ProAgendaShell; null = el dueño (ve todo).
 */
export const AgendaProCtx = createContext<string | null>(null);
/** Permisos del profesional que mira (el dueño y la recepción: todo a la vista) */
const ProPermsCtx = createContext<Required<StaffPerms>>(permsOf({ phones: true, earnings: true, hours: true }));

/** Quien no es el dueño (profesional o recepción): sin configuración, sin plata */
const useAgendaKey = () => useContext(AgendaProCtx);
/** Profesional con agenda propia (no la recepción, que ve a todos) */
const useAgendaPro = () => { const k = useContext(AgendaProCtx); return k && !isDeskKey(k) ? k : null; };

/** La agenda recortada a un profesional: él solo y los servicios que hace */
function scopeToPro(a: AgendaConfig, staffId: string): AgendaConfig {
  const staff = a.staff.filter((x) => x.id === staffId && x.active !== false);
  return { ...a, staff, services: staff[0] ? a.services.filter((sv) => canDo(staff[0], sv)) : [] };
}

const WEEK = [1, 2, 3, 4, 5, 6, 0];
const DAY_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/**
 * Agenda de turnos (planes Tienda, Agenda y Full): los clientes reservan desde la tienda
 * online y el comercio los ve, confirma, carga a mano, bloquea horarios y configura
 * servicios y profesionales. Datos en Firestore (ver services/agenda.ts).
 * Con el plan Agenda (solo turnos) es la pantalla de inicio: la "tienda" es solo la
 * página de reservas, y se arma y se publica desde acá.
 */
export default function AgendaScreen({ proActions, forceMobile }: { /** Botones del profesional (avisos, salir) */ proActions?: React.ReactNode; forceMobile?: boolean } = {}) {
  const proKey = useAgendaKey();
  const desk = isDeskKey(proKey);
  const proId = desk ? null : proKey;
  const [proPerms, setProPerms] = useState<Required<StaffPerms>>(() => permsOf(null));
  const ownerMobile = useOwnerMobile().active;
  const mobile = ownerMobile || !!forceMobile;
  const agendaOnly = usePlanStore((s) => isAgendaOnly(s.features));
  const { storeId } = useOnlineOrders();
  const [config, setConfig] = useState<StoreConfig | null>(null);
  // Los avisos abren directo lo suyo: ?ver=config (cupo de recordatorios) o ?turno=<id> (en DayView)
  const [params] = useSearchParams();
  // Configurar está partido en secciones con su propia dirección (/agenda/equipo, /agenda/servicios…)
  const { seccion } = useParams();
  const nav = useNavigate();
  const section = CONFIG_SECTIONS.find((x) => x.id === seccion)?.id || (params.get('ver') === 'config' ? 'avisos' : null);
  const tab: 'agenda' | 'config' = section && !proKey ? 'config' : 'agenda';
  const setTab = (t: 'agenda' | 'config', replace = false) => nav(t === 'config' ? '/agenda/servicios' : '/agenda', { replace });

  useEffect(() => { startOnlineOrdersSync(); }, []);
  useEffect(() => {
    if (!storeId) return;
    loadStoreConfig(storeId).then((c) => {
      setConfig(c);
      if (!(c as any).agenda?.services?.length && !proKey && !section) setTab('config', true);
    }).catch(() => toast.error('No se pudo cargar la tienda'));
  }, [storeId]);

  useEffect(() => {
    if (!storeId || !proId) return;
    return subscribeStaffPrivate(storeId, proId, (m) => setProPerms(permsOf(m[proId]?.perms)));
  }, [storeId, proId]);
  const agenda = useMemo(() => {
    const full = fullAgenda((config as any)?.agenda);
    return proId ? scopeToPro(full, proId) : full;
  }, [config, proId]);
  // Los recorridos hablan el idioma del rubro (pacientes, alumnos, barberos...): el que eligió en la agenda o,
  // si todavía no eligió, el de su alta. Los ejemplos salen de sus propios servicios y de su equipo.
  const signupKind = agendaTemplateForRubro(usePlanStore((s) => s.signupRubro));
  const kind = agenda.kind ? detectAgendaKind(agenda) : signupKind || 'otro';
  if (config) setTourScreen({ agendaKind: kind, mobile, agenda, link: config.subdomain ? publicStoreUrl(config.subdomain).replace('https://', '') : undefined });
  const words = AGENDA_WORDS[kind];
  const ready = !!storeId && !!config;
  useAutoTour('agendaGuia', ready && !proKey);
  const startTour = useTourStore((s) => s.start);
  const saveAgenda = async (next: AgendaConfig) => {
    if (!storeId) return;
    // Solo turnos: la página existe para reservar, así que se publica o no junto con la agenda
    const extra = agendaOnly ? { isPublished: next.enabled } : {};
    await saveStoreConfig(storeId, { agenda: next, ...extra } as any);
    setConfig((c) => (c ? ({ ...c, agenda: next, ...extra } as any) : c));
  };
  const savePage = async (id: string, page: PageData) => {
    await saveStoreConfig(id, page);
    setConfig((c) => (c ? { ...c, ...page } : c));
    // Sin nombre de comercio todavía (plan Agenda recién creado): se usa el de la página
    if (!localStorage.getItem('gd_store_name')) setStoreSetting('store_name', page.businessName);
    if (!storeId) {
      // Recién creada: la agenda (y los avisos de reservas) arrancan con esta tienda
      useOnlineOrders.setState({ storeId: id });
      startOnlineOrdersSync();
    }
  };

  // Link de los turnos: ventra.store/<dirección> si la página es solo de turnos; con tienda, /turnos abre directo la reserva
  const publicUrl = config?.subdomain ? publicStoreUrl(config.subdomain, agendaOnly ? '' : 'turnos') : null;
  // Compartir el link es lo que trae los primeros turnos: en el celular abre el menú de compartir
  const shareLink = async () => {
    if (!publicUrl || demoShareInstead(storeId, 'turnos')) return;
    const url = publicUrl;
    const text = `Reservá tu turno en ${config?.businessName || 'nuestro local'}:`;
    try {
      if (navigator.share) await navigator.share({ title: config?.businessName, text, url });
      else { await navigator.clipboard.writeText(`${text} ${url}`); toast.success('Link copiado: pegalo en tu WhatsApp o Instagram'); }
      setStoreSetting('agenda_link_shared', '1');
    } catch (err: any) {
      if (err?.name !== 'AbortError') toast.error('No se pudo compartir el link');
    }
  };
  const canShare = !!publicUrl && agenda.enabled;
  // Vista del cliente: la página de turnos como la ven los clientes (aunque no esté publicada)
  const showPreview = useClientPreview((s) => s.show);
  const canPreview = !!storeId && !!config && agenda.services.length > 0 && agenda.staff.length > 0;
  const preview = () => storeId && showPreview(storeId, 'turnos');
  const subtitle = !storeId ? 'Armá tu página de turnos' : !config ? 'Cargando…'
    : agenda.enabled ? (config.isPublished || agendaOnly ? 'Tomando turnos online' : 'Activa · la tienda no está publicada') : 'Turnos online apagados';

  const tabs = (
    <div className={`inline-flex p-1 rounded-xl ${mobile ? 'bg-white/15' : 'bg-slate-100'}`}>
      {([['agenda', 'Agenda', CalendarDays], ['config', 'Configurar', Settings]] as const).map(([id, text, Icon]) => (
        <button key={id} onClick={() => setTab(id)} data-tour={id === 'config' ? 'agenda-tab-config' : undefined}
          className={`ag-press transition-colors h-9 px-3.5 rounded-lg text-cuerpo font-semibold flex items-center gap-1.5 ${tab === id ? (mobile ? 'bg-white text-rose-700' : 'bg-white text-slate-900 shadow-sm') : (mobile ? 'text-white/85' : 'text-slate-500')}`}>
          <Icon className="w-4 h-4" /> {text}
        </button>
      ))}
    </div>
  );

  const check = !proKey && storeId && config ? <AgendaCheck storeId={storeId} agenda={agenda} page={config} agendaOnly={agendaOnly} mobile={mobile} full={tab === 'config'} /> : null;
  const body = proKey ? (
    !storeId || !config ? <div className="p-10 text-center text-medio text-slate-500">Cargando…</div>
      : !agenda.staff.length ? (
        <div className="p-6 max-w-md mx-auto text-center">
          <CalendarClock className="w-10 h-10 text-slate-300 mx-auto" />
          <p className="mt-3 text-grande font-bold text-slate-900">Tu agenda no está disponible</p>
          <p className="text-cuerpo text-slate-500 mt-1">No te encontramos entre los profesionales del local. Pedile al dueño que revise tu acceso.</p>
        </div>
      ) : (
        <>
          {proId && <ProTools storeId={storeId} staff={agenda.staff[0]} slug={config.subdomain} mobile={mobile} />}
          <DayView storeId={storeId} agenda={agenda} businessName={config.businessName} slug={config.subdomain} mobile={mobile} onConfigure={() => {}} />
        </>
      )
  ) : !storeId ? (
    <PageSetup mobile={mobile} agendaOnly={agendaOnly} onSave={savePage} />
  ) : !config ? (
    <div className="p-10 text-center text-medio text-slate-500">Cargando…</div>
  ) : tab === 'agenda' ? (
    <DayView storeId={storeId} agenda={agenda} businessName={config.businessName} slug={config.subdomain} mobile={mobile} onConfigure={() => setTab('config')} />
  ) : (
    <ConfigView businessName={config.businessName} slug={config.subdomain} whatsapp={config.whatsappNumber} section={section || 'servicios'} words={words} storeId={storeId} agenda={agenda} storeHours={config.hours} mobile={mobile} onSave={saveAgenda} publicUrl={publicUrl}
      agendaOnly={agendaOnly}
      page={<PageSetup key={storeId} mobile={mobile} agendaOnly={agendaOnly} storeId={storeId} initial={config} publicUrl={publicUrl} onSave={savePage} embedded />}
      look={<PageLook storeId={storeId} config={config} mobile={mobile} sharedWithStore={!agendaOnly}
        kindLabel={AGENDA_TEMPLATES.find((t) => t.id === agenda.kind)?.title}
        onSaved={(patch) => setConfig((c) => (c ? { ...c, ...patch } : c))} />} />
  );

  if (proKey) {
    const who = desk ? 'Recepción' : agenda.staff[0]?.name;
    if (mobile) {
      return (
        <ProPermsCtx.Provider value={proPerms}>
        <div className="flex-1 min-h-0 flex flex-col">
          <ScreenHeader title={desk ? 'Agenda' : 'Mi agenda'} subtitle={[who, config?.businessName].filter(Boolean).join(' · ') || 'Cargando…'} action={proActions} />
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain"><div className="ag-fade">{body}</div></div>
        </div>
        </ProPermsCtx.Provider>
      );
    }
    return (
      <ProPermsCtx.Provider value={proPerms}>
      <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50">
        <div className="ancho-pagina w-full mx-auto px-6 pt-6 flex items-end justify-between gap-4 flex-wrap">
          <PageHeader className="w-full" eyebrow={config?.businessName || 'Turnos'} title={desk ? 'Agenda' : 'Mi agenda'} description={who || undefined} actions={proActions} />
        </div>
        <div className="ag-fade">{body}</div>
      </div>
      </ProPermsCtx.Provider>
    );
  }

  if (mobile) {
    return (
      <div className="flex-1 min-h-0 flex flex-col">
        <ScreenHeader back={!agendaOnly} title="Agenda" subtitle={subtitle}
          action={storeId && config ? (
            <span className="flex items-center gap-1.5">
              {canPreview && <button data-tour="agenda-preview" onClick={preview} className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center shrink-0 active:bg-white/25 ag-press" aria-label="Ver como cliente"><Eye className="w-5 h-5" /></button>}
              <button onClick={() => startTour('agendaGuia')} className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center shrink-0 active:bg-white/25 ag-press" aria-label="Guía paso a paso"><HelpCircle className="w-5 h-5" /></button>
              {canShare && <button data-tour="agenda-share" onClick={shareLink} className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center shrink-0 active:bg-white/25 ag-press" aria-label="Compartir mi link"><Share2 className="w-5 h-5" /></button>}
            </span>
          ) : undefined}>
          {storeId && tabs}
        </ScreenHeader>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">{check}<div key={tab} className="ag-fade">{body}</div></div>
      </div>
    );
  }
  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50">
      <div className="ancho-pagina w-full mx-auto px-6 pt-4 flex items-center justify-between gap-4 flex-wrap">
        <PageHeader title="Agenda" description={<span className="inline-flex items-center gap-1.5">{agenda.enabled && storeId && <span className="w-2 h-2 rounded-full bg-emerald-500" />}{subtitle}</span>} />
        <div className="flex items-center gap-2 flex-wrap">
          {storeId && config && (
            <button onClick={() => startTour('agendaGuia')} className="ag-press h-10 px-4 rounded-xl bg-white border border-slate-200 text-cuerpo font-semibold text-slate-700 flex items-center gap-2">
              <GraduationCap className="w-4 h-4" /> Guía paso a paso
            </button>
          )}
          {canShare && (
            <button data-tour="agenda-share" onClick={shareLink} className="ag-press h-10 px-4 rounded-xl bg-white border border-slate-200 text-slate-700 text-cuerpo font-semibold flex items-center gap-2">
              <Share2 className="w-4 h-4" /> Compartir mi link
            </button>
          )}
          {canPreview && (
            <button data-tour="agenda-preview" onClick={preview} className="ag-press h-10 px-4 rounded-xl bg-white border border-slate-200 text-cuerpo font-semibold text-slate-700 flex items-center gap-2">
              <Eye className="w-4 h-4" /> Ver como cliente
            </button>
          )}
          {/* La página real (en la demo no existe en internet) */}
          {!IS_DEMO_BUILD && publicUrl && agenda.enabled && (config?.isPublished || agendaOnly) && (
            <button onClick={() => window.open(publicUrl, '_blank', 'noopener')} title={agendaOnly ? 'Abrir mi página' : 'Abrir en la tienda'} aria-label={agendaOnly ? 'Abrir mi página' : 'Abrir en la tienda'} className="ag-press w-10 h-10 rounded-xl bg-white border border-slate-200 text-slate-700 flex items-center justify-center">
              <ExternalLink className="w-4 h-4" />
            </button>
          )}
          {storeId && tabs}
        </div>
      </div>
      {check}
      <div key={tab} className="ag-fade">{body}</div>
    </div>
  );
}

// ─── Agenda del día ─────────────────────────────────────────

type AgendaView = 'day' | 'week' | 'place' | 'three' | 'month';
type BookingPreset = { day: string; staffId: string; start: number };

function DayView({ storeId, agenda, businessName, slug, mobile, onConfigure }: { storeId: string; agenda: AgendaConfig; businessName: string; slug?: string; mobile: boolean; onConfigure: () => void }) {
  const proId = useAgendaPro();
  const proKey = useAgendaKey();
  const agendaOnly = usePlanStore((s) => isAgendaOnly(s.features)) && !proKey;
  // Sin permiso para ver teléfonos, tampoco los recordatorios por WhatsApp (los manda el local)
  const perms = useContext(ProPermsCtx);
  const today = localNow().dateKey;
  const [day, setDay] = useState(today);
  const [staffFilter, setStaffFilter] = useState<string>('ALL');
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<Booking | null>(null);
  const [creating, setCreating] = useState(false);
  // Tocar un rato libre en la planilla de canchas: el turno nuevo arranca con esa cancha y esa hora
  const [preset, setPreset] = useState<BookingPreset | null>(null);
  const [raining, setRaining] = useState(false);
  // Turno arrastrado en la planilla: se confirma antes de moverlo
  const [moveTo, setMoveTo] = useState<{ b: Booking; to: BookingPreset & { outside: boolean } } | null>(null);
  const [blocking, setBlocking] = useState(false);
  // La guía abre y cierra el turno nuevo para mostrarlo
  useEffect(() => registerTourActions({ 'agenda:abrirTurno': () => setCreating(true), 'agenda:cerrarTurno': () => setCreating(false) }), []);
  const [reminding, setReminding] = useState(false);
  const [tool, setTool] = useState<null | 'gaps' | 'story' | 'move' | 'notices'>(null);
  // Aviso de un turno (?turno=<id>): se abre su día y su detalle
  const [params, setParams] = useSearchParams();
  const turnoId = params.get('turno');
  // La lista de control abre el día a mirar (?dia=AAAA-MM-DD)
  const diaParam = params.get('dia');
  useEffect(() => {
    if (!diaParam) return;
    if (/^\d{4}-\d{2}-\d{2}$/.test(diaParam)) setDay(diaParam);
    params.delete('dia');
    setParams(params, { replace: true });
  }, [diaParam]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!turnoId || !storeId) return;
    let alive = true;
    fetchBooking(storeId, turnoId).then((b) => {
      if (!alive) return;
      if (b && b.kind === 'booking') { setDay(b.dateKey); setOpen(b); }
      else toast('Ese turno ya no está en la agenda');
    }).catch(() => {}).finally(() => {
      if (!alive) return;
      params.delete('turno');
      setParams(params, { replace: true });
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnoId, storeId]);
  // Hacia dónde se movió el día: la tira y la lista entran desde ese lado
  const prevDay = useRef(day);
  const dir = day === prevDay.current ? '' : day > prevDay.current ? 'ag-from-right' : 'ag-from-left';
  useEffect(() => { prevDay.current = day; }, [day]);
  // Turnos que cambiaron de estado o se cobraron (acá o desde otro equipo): destellan una vez
  const seen = useRef<Map<string, string> | null>(null);
  const [flash, setFlash] = useState<Set<string>>(new Set());
  useEffect(() => {
    const sig = (b: Booking) => `${b.status}|${b.payment ? 1 : 0}`;
    const prev = seen.current;
    seen.current = new Map(bookings.map((b) => [b.id, sig(b)]));
    if (!prev) return;
    const changed = bookings.filter((b) => prev.has(b.id) && prev.get(b.id) !== sig(b)).map((b) => b.id);
    if (!changed.length) return;
    setFlash(new Set(changed));
    const t = setTimeout(() => setFlash(new Set()), 1200);
    return () => clearTimeout(t);
  }, [bookings]);
  // Reloj para la línea de "ahora" y el turno en curso
  const [nowMin, setNowMin] = useState(() => localNow().min);
  useEffect(() => { const t = setInterval(() => setNowMin(localNow().min), 30000); return () => clearInterval(t); }, []);

  // Se escucha una ventana alrededor del día elegido (para los contadores de la tira de días)
  // Vista Día (lista) o Semana (calendario lunes a domingo); se recuerda en este equipo
  // Canchas y lavaderos abren en su propia pantalla (la planilla o el playón)
  // Con dos o más barberos (o profesionales), la misma planilla: una columna por cada uno. En la PC abre así.
  const placeKind = isPlaceKind(agenda.kind) && !proId;
  const place = true;
  const gridFirst = placeKind || (!proId && !mobile);
  const dayWords = AGENDA_WORDS[detectAgendaKind(agenda)];
  const viewKey = placeKind ? 'agenda_view_place' : 'agenda_view';
  const [picked, setView] = useState<AgendaView>(() => { try { return (localStorage.getItem(viewKey) as AgendaView) || (gridFirst ? 'place' : 'day'); } catch { return gridFirst ? 'place' : 'day'; } });
  const view: AgendaView = picked === 'place' && !place ? 'day' : picked;
  const changeView = (v: AgendaView) => { setView(v); try { localStorage.setItem(viewKey, v); } catch { /* sin almacenamiento */ } };
  const monday = addDays(day, -((weekday(day) + 6) % 7));
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  // Se escucha una ventana que cubre la tira de días y la semana entera
  const three = [day, addDays(day, 1), addDays(day, 2)];
  const month = view === 'month' ? monthDays(day) : null;
  const from = month ? month[0] : [addDays(day, -3), monday].sort()[0], to = month ? month[month.length - 1] : [addDays(day, 10), weekDays[6]].sort()[1];
  // Flechas: de a un día, de a tres, de a una semana o de a un mes
  const go = (n: number) => {
    if (view !== 'month') return setDay(addDays(day, n * (view === 'week' ? 7 : view === 'three' ? 3 : 1)));
    const [y, m] = day.split('-').map(Number), d = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
    setDay(d.slice(0, 7) === today.slice(0, 7) ? today : d);
  };
  const shortDay = (k: string) => `${+k.slice(8)}/${+k.slice(5, 7)}`;
  const MONTH = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const heading = view === 'month' ? `${MONTH[+day.slice(5, 7) - 1]} ${day.slice(0, 4)}` : view === 'week' ? `${shortDay(monday)} al ${shortDay(weekDays[6])}` : view === 'three' ? `${shortDay(day)} al ${shortDay(three[2])}` : dayLabel(day);
  const atToday = view === 'month' ? day.slice(0, 7) === today.slice(0, 7) : view === 'week' ? weekDays.includes(today) : day === today;
  // Tocó un rato vacío de la semana: el turno arranca ahí, con quien esté libre a esa hora
  const newAt = (k: string, min: number) => {
    const step = Math.max(5, Math.min(30, Number(agenda.slotStepMin) || 15)), start = Math.floor(min / step) * step;
    if (k === today && start < nowMin) return void toast('Esa hora ya pasó');
    const free = agenda.staff.filter((s) => s.active !== false && (staffFilter === 'ALL' || s.id === staffFilter)).find((s) => staffRanges(s.hours?.[weekday(k)]).some((r) => start >= r.s && start < r.e)
      && !bookings.some((b) => b.dateKey === k && occupies(b) && (b.staffId === 'ALL' || clashIds(agenda, s.id).includes(b.staffId)) && b.startMin <= start && start < b.endMin));
    if (!free) return void toast('A esa hora no hay nadie libre');
    setPreset({ day: k, staffId: free.id, start }); setCreating(true);
  };
  const [more, setMore] = useState(false);
  const moreMenu = (
      <div className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setMore(false); }} onKeyDown={(e) => { if (e.key === 'Escape') setMore(false); }}>
        <button data-tour="agenda-block" aria-haspopup="menu" aria-expanded={more} onClick={(e) => { e.currentTarget.focus(); setMore(!more); }} aria-label="Más opciones" className={`ag-press h-11 ${mobile ? 'w-11 justify-center' : 'px-4'} rounded-xl bg-white border border-slate-200 text-cuerpo font-semibold text-slate-700 flex items-center gap-1.5`}>{mobile ? <MoreHorizontal className="w-5 h-5" /> : <>Más <ChevronDown className="w-4 h-4" /></>}</button>
        {more && (
          <div role="menu" className="absolute right-0 top-12 z-40 w-60 rounded-2xl bg-white border border-slate-200 shadow-xl p-1.5 ag-fade">
            {([
              [Ban, 'Bloquear un horario', () => setBlocking(true), true],
              [Sparkles, 'Llenar huecos', () => setTool('gaps'), !proId && !placeKind && perms.phones],
              [CheckCheck, 'Avisos mandados', () => setTool('notices'), !proId && perms.phones],
              [CloudRain, 'Se larga a llover', () => setRaining(true), placeKind],
            ] as [any, string, () => void, boolean][]).filter((x) => x[3]).map(([Icon, t, f]) => (
              <button key={t} role="menuitem" onClick={() => { setMore(false); f(); }} className="w-full h-11 px-3 rounded-xl text-left text-cuerpo font-semibold text-slate-800 flex items-center gap-2.5 hover:bg-slate-100 focus-visible:bg-slate-100"><Icon className="w-4 h-4 text-slate-500" /> {t}</button>
            ))}
          </div>
        )}
      </div>
  );
  useEffect(() => {
    setLoading(true);
    return subscribeBookings(storeId, from, to, (list) => { setBookings(list); setLoading(false); }, () => setLoading(false));
  }, [storeId, from, to]);
  // Horarios que un cliente está reservando ahora en la página (se ven hasta que reserva o se le vence el rato)
  const [holdsAll, setHolds] = useState<AgendaHold[]>([]);
  useEffect(() => subscribeHolds(storeId, from, to, setHolds), [storeId, from, to]);
  const holds = holdsAll.filter((h) => holdLive(h) && (staffFilter === 'ALL' || view === 'place' || h.staffId === staffFilter));

  const staff = agenda.staff.filter((s) => s.active !== false);
  const staffById = useMemo(() => Object.fromEntries(agenda.staff.map((s, i) => [s.id, { ...s, color: s.color || STAFF_COLORS[i % STAFF_COLORS.length] }])), [agenda.staff]);
  const ofDay = bookings.filter((b) => b.dateKey === day && (view === 'place' || staffFilter === 'ALL' || b.staffId === staffFilter || b.staffId === 'ALL'));
  const visible = ofDay.filter((b) => b.status !== 'CANCELLED');
  const cancelled = ofDay.filter((b) => b.status === 'CANCELLED');
  const countFor = (k: string) => bookings.filter((b) => b.dateKey === k && b.kind === 'booking' && occupies(b)).length;
  // Por confirmar de hoy en adelante, aunque estén lejos del día que se mira (con la confirmación manual)
  const [pendingList, setPendingList] = useState<Booking[]>([]);
  useEffect(() => subscribePending(storeId, setPendingList), [storeId]);
  const pending = pendingList.length;
  // Turnos de mañana para los recordatorios, aunque se esté mirando otra semana
  const tomorrow = addDays(today, 1);
  const [tomorrowList, setTomorrowList] = useState<Booking[]>([]);
  useEffect(() => subscribeBookings(storeId, tomorrow, tomorrow, setTomorrowList), [storeId, tomorrow]);
  const autoReminders = usePlanStore((s) => !!s.features.reminders) && !!agenda.reminders?.enabled;
  const strip = Array.from({ length: 7 }, (_, i) => addDays(day, i - 3));
  // Lo que suman los turnos del día que siguen en pie (sin los que no vinieron ni los que todavía esperan el pago)
  const dayIncome = visible.filter((b) => b.kind === 'booking' && b.status !== 'NO_SHOW' && b.status !== 'AWAITING_PAYMENT').reduce((s, b) => s + (Number(b.price) || 0), 0);
  const dayCharged = visible.reduce((s, b) => s + (b.payment ? Number(b.payment.amount) || 0 : 0), 0);

  // La recepción y el barbero sin permiso no ven la plata
  const showMoney = proKey ? !!proId && perms.earnings : true;
  const consultorio = useBusinessStore((s) => isConsultorio(s.profile));
  // Los turnos que quedaron adentro de unas vacaciones o un horario bloqueado
  const stuck = turnsToMove(bookings, today, nowMin);
  // Un turno por vez (Llegó, Terminé): el barbero, o un local de una sola persona
  const oneByOne = day === today && view === 'day' && !loading && agenda.kind !== 'lavadero' && (!!proId || staff.length === 1 || staffFilter !== 'ALL');
  const told = visible.map((b) => noticeSummary(b)).filter((n) => !!n);
  const toldOk = told.filter((n) => !n!.bad).length, toldBad = told.length - toldOk;
  const working = bookings.some((b) => b.kind === 'booking');
  // En la lista, los ratos libres que quedan (con varias personas a la vez no se entendería de quién son)
  const lone = staffFilter !== 'ALL' ? staffFilter : staff.length === 1 ? staff[0].id : null;
  const listGaps = view === 'day' && lone && day >= today && agenda.kind !== 'lavadero' ? gapsToday({ ...agenda, staff: agenda.staff.filter((s) => s.id === lone) }, day, bookings, day === today ? nowMin : 0) : [];
  const summary = day === today && (view === 'place' || view === 'day') && !loading && agenda.kind !== 'lavadero';

  if (proId && !agenda.services.length) {
    return (
      <div className={`${mobile ? 'px-4 py-6' : 'p-6 max-w-5xl mx-auto'}`}>
        <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center">
          <ClipboardList className="w-10 h-10 text-slate-300 mx-auto" />
          <p className="mt-3 text-grande font-bold text-slate-900">Todavía no tenés servicios</p>
          <p className="text-cuerpo text-slate-500 mt-1 max-w-sm mx-auto">Pedile al dueño que te asigne los servicios que hacés (en la agenda, Configurar). Después vas a ver y cargar tus turnos acá.</p>
        </div>
      </div>
    );
  }
  if (!agenda.services.length || !staff.length) {
    return (
      <div className={`${mobile ? 'px-4 py-6' : 'p-6 max-w-5xl mx-auto'} space-y-4`}>
        {agendaOnly && mobile && <GettingStartedCard mobile />}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center">
          <CalendarClock className="w-10 h-10 text-rose-500 mx-auto" />
          <p className="mt-3 text-grande font-bold text-slate-900">Configurá tu agenda</p>
          <p className="text-cuerpo text-slate-500 mt-1 max-w-sm mx-auto">Cargá tus servicios (con duración y precio) y quiénes atienden, con sus horarios. Después activás los turnos online y tus clientes reservan desde {agendaOnly ? 'tu página' : 'tu tienda'}.</p>
          <button onClick={onConfigure} className="mt-4 h-11 px-5 rounded-xl bg-rose-600 text-white text-medio font-semibold">Empezar</button>
        </div>
      </div>
    );
  }

  return (
    <div className={`${mobile ? 'px-4 pt-3 pb-24' : 'px-6 pt-3 pb-4 ancho-pagina w-full mx-auto'} space-y-2.5`}>
      {agendaOnly && mobile && !loading && !working && <GettingStartedCard mobile />}
      {!agenda.enabled && !proKey && (
        <button onClick={onConfigure} className="w-full text-left bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-center gap-3">
          <CalendarClock className="w-5 h-5 text-amber-700 shrink-0" />
          <span className="flex-1 text-cuerpo text-amber-900">Los turnos online están apagados: podés cargar turnos a mano, pero tus clientes todavía no pueden reservar. Tocá para activarlos.</span>
          <ChevronRight className="w-4 h-4 text-amber-700" />
        </button>
      )}
      {/* Recordatorios de mañana: un toque por cliente, quedan marcados */}
      {(() => {
        if (!perms.phones) return null;
        const list = tomorrowList.filter((b) => b.kind === 'booking' && (b.status === 'PENDING' || b.status === 'CONFIRMED') && b.customerPhone);
        const left = list.filter((b) => !b.remindedAt).length;
        if (!list.length || !left) return null;
        // Con los automáticos (y el plan que los trae) solo se avisa de los que no salieron: número mal cargado o sin cupo
        if (autoReminders) {
          const failed = list.filter((b) => !b.remindedAt && (b.reminder?.status === 'failed' || b.reminder?.status === 'noquota')).length;
          if (!failed) return null;
          return (
            <button onClick={() => setReminding(true)} className="anim-rise ag-press w-full text-left bg-red-50 border border-red-200 rounded-2xl p-4 flex items-center gap-3">
              <BellRing className="w-5 h-5 text-red-700 shrink-0" />
              <span className="flex-1 text-cuerpo text-red-900"><b>{failed === 1 ? 'A 1 cliente no le llegó' : `A ${failed} clientes no les llegó`} el recordatorio de mañana.</b> Tocá para mandarlo vos por WhatsApp.</span>
              <ChevronRight className="w-4 h-4 text-red-700" />
            </button>
          );
        }
        return (
          <button onClick={() => setReminding(true)} className="anim-rise ag-press w-full text-left bg-sky-50 border border-sky-200 rounded-2xl p-4 flex items-center gap-3">
            <BellRing className="w-5 h-5 text-sky-700 shrink-0" />
            <span className="flex-1 text-cuerpo text-sky-900">
              <b>Mañana tenés {list.length} turno{list.length === 1 ? '' : 's'}.</b> {left === list.length ? 'Mandales el recordatorio por WhatsApp' : `Faltan ${left} recordatorio${left === 1 ? '' : 's'}`}: así nadie se olvida.
            </span>
            <ChevronRight className="w-4 h-4 text-sky-700" />
          </button>
        );
      })()}
      {!proId && perms.phones && <WaitlistBanner storeId={storeId} agenda={agenda} businessName={businessName} slug={slug} />}
      {pending > 0 && (
        <button onClick={() => { const first = pendingList[0]; setDay(first.dateKey); setOpen(first); }}
          className="anim-rise ag-press w-full text-left bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 text-cuerpo text-amber-900 font-medium flex items-center gap-3">
          <span className="flex-1">{pending === 1 ? 'Hay 1 turno por confirmar' : `Hay ${pending} turnos por confirmar`} · el próximo, {dayLabel(pendingList[0].dateKey, true).toLowerCase()} {hhmm(pendingList[0].startMin)}</span>
          <ChevronRight className="w-4 h-4 text-amber-700" />
        </button>
      )}

      {stuck.length > 0 && (
        <button onClick={() => setTool('move')} className="ag-press w-full text-left bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 text-cuerpo text-amber-900 font-medium flex items-center gap-3">
          <CalendarClock className="w-5 h-5 shrink-0" /><span className="flex-1">{stuck.length === 1 ? 'Un turno quedó en un horario bloqueado: movelo.' : `${stuck.length} turnos quedaron en un horario bloqueado: movelos.`}</span><ChevronRight className="w-4 h-4" />
        </button>
      )}
      {oneByOne && <NextTurn storeId={storeId} agenda={agenda} bookings={visible} nowMin={nowMin} showMoney={showMoney} onOpen={setOpen} onFinish={(b) => (consultorio ? setBookingStatus(storeId, b.id, 'DONE', b) : attendBooking(storeId, b))} />}
      {/* Fecha, vistas y acciones */}
      <div className={mobile ? 'space-y-2.5' : 'flex items-center gap-x-3 gap-y-2 flex-wrap'}>
        <div className="flex items-center gap-2 min-w-0">
          <div data-tour={mobile ? undefined : 'agenda-days'} className="flex items-center rounded-xl border border-slate-200 bg-white shrink-0">
            <button onClick={() => go(-1)} className="ag-press w-10 h-11 flex items-center justify-center text-slate-600" aria-label="Anterior"><ChevronLeft className="w-5 h-5" /></button>
            <button onClick={() => setDay(today)} disabled={atToday} className="ag-press h-11 px-1.5 text-cuerpo font-semibold text-slate-900 disabled:text-slate-400">Hoy</button>
            <button onClick={() => go(1)} className="ag-press w-10 h-11 flex items-center justify-center text-slate-600" aria-label="Siguiente"><ChevronRight className="w-5 h-5" /></button>
          </div>
          <label className="relative min-w-0 cursor-pointer rounded-lg px-1.5 focus-within:ring-2 focus-within:ring-rose-600" title="Elegir otra fecha">
            <h2 className={`${mobile ? 'text-grande max-[359px]:text-medio' : 'text-[26px] leading-tight'} font-bold text-slate-900 truncate`}>{mobile ? heading.replace(/ de ([a-z]{3})[a-z]+$/, ' $1') : heading}</h2>
            <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} onClick={(e) => { try { (e.currentTarget as any).showPicker?.(); } catch { /* lo abre el navegador */ } }} aria-label="Elegir otra fecha" className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
          </label>
          {mobile && <span className="ml-auto shrink-0">{moreMenu}</span>}
        </div>
        {mobile && (view === 'day' || view === 'place') && (
          <div data-tour="agenda-days" key={day} className={`grid grid-cols-7 gap-1 ${dir}`}>
            {strip.map((k) => {
              const n = countFor(k), on = k === day;
              return (
                <button key={k} onClick={() => setDay(k)} aria-label={`${dayLabel(k)}: ${n} turnos`} aria-pressed={on} className={`ag-press h-[62px] min-w-0 rounded-xl flex flex-col items-center justify-center leading-tight ${on ? 'bg-rose-600 text-white' : k === today ? 'bg-rose-50 text-rose-700' : 'text-slate-700'}`}>
                  <span className="text-chico font-semibold">{DAY_NAMES[weekday(k)].slice(0, 3)}</span>
                  <span className="text-grande font-bold">{+k.slice(8)}</span>
                  <span className={`text-nota font-semibold ${on ? 'text-white/85' : n ? '' : 'opacity-60'}`}>{n || '·'}</span>
                </button>
              );
            })}
          </div>
        )}
        <div className={`flex gap-2 ${mobile ? '' : 'ml-auto'} flex-wrap`}>
          <div data-tour="agenda-view" role="group" aria-label="Vista" className={`flex p-1 rounded-xl bg-slate-100 ${mobile ? 'w-full' : ''}`}>
            {([['place', agenda.kind === 'deportes' ? 'Canchas' : agenda.kind === 'lavadero' ? 'Playón' : staff.length > 1 ? 'Equipo' : 'Día'], ['week', 'Semana'], ['three', '3 días'], ['day', 'Lista'], ['month', 'Mes']] as [AgendaView, string][]).map(([v, t]) => (
              <button key={v} aria-pressed={view === v} onClick={() => changeView(v)} className={`ag-press transition-colors h-9 rounded-lg text-cuerpo font-semibold whitespace-nowrap ${mobile ? 'flex-1 px-0.5' : 'px-3'} ${view === v ? 'bg-slate-900 text-white' : 'text-slate-600'}`}>{t}</button>
            ))}
          </div>
          {!mobile && <button data-tour="agenda-new" onClick={() => { setCreating(true); tourAction('agenda-nuevo'); }} className="ag-press h-11 px-4 rounded-xl bg-rose-600 text-white text-cuerpo font-semibold flex items-center justify-center gap-1.5"><Plus className="w-4 h-4" /> Nuevo turno</button>}
          {!mobile && moreMenu}
        </div>
      </div>
      {mobile && <button data-tour="agenda-new" onClick={() => { setCreating(true); tourAction('agenda-nuevo'); }} className="ag-press fixed right-4 z-30 bottom-[calc(80px+env(safe-area-inset-bottom))] h-14 pl-4 pr-5 rounded-2xl bg-rose-600 text-white text-medio font-bold flex items-center gap-2 shadow-xl"><Plus className="w-5 h-5" /> Turno</button>}
      {summary ? <DaySummary agenda={view === 'place' || staffFilter === 'ALL' ? agenda : { ...agenda, staff: agenda.staff.filter((s) => s.id === staffFilter) }} today={today} bookings={visible} nowMin={nowMin} showMoney={showMoney} showStaff={staff.length > 1 && !proId}
        onOpen={setOpen} onNew={(at) => { setPreset(at); setCreating(true); }} />
        : (view === 'day' || view === 'place') && !loading && (
          <p className="text-cuerpo text-slate-600 px-1">
            {(() => { const n = visible.filter((b) => b.kind === 'booking').length; return n === 1 ? '1 turno' : n ? `${n} turnos` : 'Sin turnos'; })()}
            {!showMoney ? '' : dayCharged ? ` · cobrado ${money(dayCharged)}${dayIncome > dayCharged ? ` de ${money(dayIncome)}` : ''}` : dayIncome ? ` · ${money(dayIncome)}` : ''}
          </p>
        )}
      {toldBad > 0 && perms.phones && !proId && <button onClick={() => setTool('notices')} className="px-1 text-cuerpo font-semibold text-red-700 underline underline-offset-2">{toldBad === 1 ? 'A 1 cliente no le llegó el aviso' : `A ${toldBad} clientes no les llegó el aviso`}</button>}

      {staff.length > 1 && view !== 'place' && (
        <div data-tour="agenda-staff" className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1">
          {[{ id: 'ALL', name: 'Todos', color: '#0f172a' }, ...staff.map((s) => staffById[s.id])].map((s) => (
            <button key={s.id} onClick={() => setStaffFilter(s.id)}
              className={`ag-press transition-colors h-9 px-3.5 rounded-full text-cuerpo font-semibold border shrink-0 flex items-center gap-1.5 ${staffFilter === s.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>
              {s.id !== 'ALL' && <span className="-ml-1.5"><StaffFace name={s.name} color={s.color} photoUrl={(s as any).photoUrl} size="w-6 h-6 text-nota" /></span>}{s.name}
            </button>
          ))}
        </div>
      )}

      {view === 'month' ? (
        <div data-tour="agenda-list"><MonthGrid day={day} today={today} agenda={agenda} bookings={bookings} staffId={staffFilter} onDay={(k) => { setDay(k); changeView(gridFirst ? 'place' : 'day'); }} /></div>
      ) : view === 'week' || view === 'three' ? (
        <div data-tour="agenda-list"><WeekGrid key={`${view === 'week' ? monday : day}-${staffFilter}`} className={dir} staffId={staffFilter} showMoney={showMoney || !proId} onNew={newAt} days={view === 'week' ? weekDays : three} today={today} nowMin={nowMin} loading={loading} agenda={agenda} staffById={staffById} holds={holds}
          bookings={bookings.filter((b) => (view === 'week' ? weekDays : three).includes(b.dateKey) && b.status !== 'CANCELLED' && (staffFilter === 'ALL' || b.staffId === staffFilter || b.staffId === 'ALL'))}
          onOpen={setOpen} onMove={(b, to) => setMoveTo({ b, to })} onDay={(k) => { setDay(k); changeView(gridFirst ? 'place' : 'day'); }} /></div>
      ) : view === 'place' ? (
        <div key={day} className={dir} data-tour="agenda-list">
          {agenda.kind !== 'lavadero'
            ? <PlaceGrid agenda={agenda} day={day} bookings={bookings} holds={holds} selectedId={open?.id} nowMin={nowMin} loading={loading} onOpen={setOpen} onNew={(at) => { setPreset(at); setCreating(true); }} onMove={(b, to) => setMoveTo({ b, to })} />
            : <WashBoard storeId={storeId} agenda={agenda} day={day} bookings={bookings} businessName={businessName} slug={slug} loading={loading} mobile={mobile} phones={perms.phones} onOpen={setOpen} />}
        </div>
      ) : (
      <div data-tour="agenda-list" key={`${day}-${staffFilter}`} className={`max-w-[760px] mx-auto space-y-2 ${dir}`}>
        {loading ? [0, 1, 2].map((i) => <div key={i} aria-label="Cargando" className="h-[70px] rounded-2xl ag-skel" />)
          : visible.length === 0 ? (
          <div className="px-4 py-10 text-center ag-fade">
            <CalendarDays className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="mt-2 text-medio text-slate-600">No hay turnos {day === today ? 'hoy' : 'este día'}.</p>
            {day >= today && <button onClick={() => setCreating(true)} className="mt-1 h-11 px-3 text-cuerpo font-semibold text-rose-700">Cargar uno</button>}
          </div>
        ) : [...visible.map((b) => ({ at: b.startMin, b, gap: null as null | { s: number; e: number; staffId: string } })), ...listGaps.map((g) => ({ at: g.s, b: null as null | Booking, gap: g }))].sort((x, y) => x.at - y.at).map(({ b, gap, at }, i, all) => {
          const nowLine = day === today && at > nowMin && (i === 0 || all[i - 1].at <= nowMin);
          const notice = b && perms.phones && !(day === today && b.endMin <= nowMin) ? noticeSummary(b) : null;
          return (
            <div key={b ? b.id : `g${at}`}>
              {nowLine && (
                <div className="flex items-center gap-2 pb-2 ag-fade" aria-label={`Ahora, ${hhmm(nowMin)}`}>
                  <span className="rounded-md bg-red-600 text-white text-chico font-bold px-1.5 py-0.5 tabular-nums">{hhmm(nowMin)}</span><span className="flex-1 h-0.5 bg-red-600" />
                </div>
              )}
              {gap ? <button onClick={() => { setPreset({ day, staffId: gap.staffId, start: gap.s }); setCreating(true); }} className="ag-hole v w-full min-h-[44px] rounded-xl text-cuerpo font-semibold">+ {span(gap.e - gap.s)} libre</button>
                : b!.kind === 'block' ? <button onClick={() => setOpen(b)} className="ag-block w-full min-h-[44px] px-3 rounded-xl text-cuerpo font-semibold text-slate-600">{hhmm(b!.startMin)} a {hhmm(b!.endMin)} · {b!.reason || 'Bloqueado'}{staff.length > 1 ? ` · ${b!.staffId === 'ALL' ? 'todo el local' : b!.staffName}` : ''}</button>
                  : <TurnTicket b={b!} i={i} flash={flash.has(b!.id)} color={staffById[b!.staffId]?.color || '#94a3b8'} nowMin={nowMin} showMoney={showMoney || !proId} showStaff={staff.length > 1 && staffFilter === 'ALL'} onOpen={() => setOpen(b)}
                    notice={notice && <span className={`flex items-center gap-1 text-chico font-semibold ${notice.bad ? notice.cls : 'opacity-80'}`}>{notice.bad ? <X className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />} {notice.text}</span>} />}
            </div>
          );
        })}
      </div>
      )}
      {view === 'day' && holds.some((h) => h.dateKey === day) && (
        <div className="rounded-2xl border-2 border-dashed border-amber-300 bg-amber-50/60 px-4 py-2.5 text-cuerpo text-amber-900 flex items-center gap-2.5">
          <span className="relative w-2 h-2 rounded-full bg-amber-500 ag-live shrink-0" />
          <span className="flex-1 min-w-0">{holds.filter((h) => h.dateKey === day).sort((a, b) => a.startMin - b.startMin).map((h) => `${hhmm(h.startMin)}${h.staffName && staff.length > 1 ? ` con ${h.staffName}` : ''}`).join(', ')}: un cliente lo está reservando ahora en tu página. Si no termina, se libera solo.</span>
        </div>
      )}
      {view === 'day' && cancelled.length > 0 && <p className="text-chico text-slate-400 px-1">{cancelled.length} cancelado{cancelled.length === 1 ? '' : 's'} este día</p>}

      {/* Con turnos cargados, los primeros pasos quedan abajo: arriba va el día */}
      {agendaOnly && mobile && working && <GettingStartedCard mobile />}

      {open && <BookingDetail storeId={storeId} agenda={agenda} slug={slug} booking={bookings.find((b) => b.id === open.id) || open} businessName={businessName} onClose={() => setOpen(null)} onMoved={(b) => setDay(b.dateKey)} />}
      {moveTo && <MoveSheet storeId={storeId} agenda={agenda} businessName={businessName} slug={slug} canNotify={perms.phones} {...moveTo} onClose={() => setMoveTo(null)} />}
      {creating && <NewBooking storeId={storeId} agenda={agenda} initialDay={preset?.day || day} preset={preset} onClose={() => { setCreating(false); setPreset(null); }} />}
      {raining && <RainSheet storeId={storeId} agenda={agenda} businessName={businessName} slug={slug} initialDay={day} phones={perms.phones} onClose={() => setRaining(false)} />}
      {reminding && <RemindersSheet kind={agenda.kind} storeId={storeId} businessName={businessName} slug={slug} list={tomorrowList.filter((b) => b.kind === 'booking' && (b.status === 'PENDING' || b.status === 'CONFIRMED') && b.customerPhone).sort((a, b) => a.startMin - b.startMin)} onClose={() => setReminding(false)} />}
      {tool === 'gaps' && <FillGaps storeId={storeId} agenda={agenda} businessName={businessName} slug={slug} page={agendaOnly ? '' : 'turnos'} onStory={() => setTool('story')} onClose={() => setTool(null)} />}
      {tool === 'story' && <StoryShare storeId={storeId} agenda={agenda} publicUrl={publicStoreUrl(slug, agendaOnly ? '' : 'turnos')} onClose={() => setTool(null)} />}
      {tool === 'notices' && <NoticesSheet storeId={storeId} onClose={() => setTool(null)} />}
      {tool === 'move' && <TurnsToMove list={stuck} businessName={businessName} slug={slug} kind={agenda.kind} phones={perms.phones} onClose={() => setTool(null)} renderMove={(b, close, done) => <RescheduleSheet storeId={storeId} agenda={agenda} booking={b} onClose={close} onDone={done} />} />}
      {blocking && <NewBlock storeId={storeId} agenda={agenda} initialDay={day} onClose={() => setBlocking(false)} />}
    </div>
  );
}

function BookingDetail({ storeId, agenda, slug, booking: b, businessName, onClose, onMoved }: { storeId: string; agenda: AgendaConfig; slug?: string; booking: Booking; businessName: string; onClose: () => void; onMoved: (b: Booking) => void }) {
  const [moving, setMoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [voucher, setVoucher] = useState(false);
  const [charging, setCharging] = useState(false);
  const [ask, askDialog] = useConfirm();
  // Consultorio: los packs se cobran en la ficha del paciente, así que atender no cobra
  const consultorio = useBusinessStore((s) => isConsultorio(s.profile));
  const proId = useAgendaPro();
  const proKey = useAgendaKey();
  const perms = useContext(ProPermsCtx);
  const act = async (status: BookingStatus, msg: string) => {
    setBusy(true);
    try { await setBookingStatus(storeId, b.id, status, b); toast.success(msg); } catch { toast.error('No se pudo guardar'); } finally { setBusy(false); }
  };
  // Un cancelado o "no vino" que vuelve a estar en pie: se revisa que nadie haya tomado ese horario mientras tanto
  const reactivate = async () => {
    if (b.status === 'CANCELLED' || b.status === 'NO_SHOW') {
      const day = await fetchBookingsRange(storeId, b.dateKey, b.dateKey).catch(() => [] as Booking[]);
      const clash = day.find((x) => x.id !== b.id && occupies(x) && (x.staffId === 'ALL' || b.staffId === 'ALL' || clashIds(agenda, b.staffId).includes(x.staffId)) && x.startMin < b.endMin && b.startMin < x.endMin);
      if (clash && !(await ask({
        title: '¿Volver a darlo igual?',
        message: `Ese horario ya está ocupado: ${clash.kind === 'block' ? `bloqueado${clash.reason ? ` (${clash.reason})` : ''}` : `${clash.customerName || 'otro turno'} a las ${hhmm(clash.startMin)}`}. Si lo confirmás, quedan dos turnos a la misma hora; también podés reprogramarlo.`,
        confirmLabel: 'Confirmar igual', cancelLabel: 'Volver',
      }))) return;
    }
    await act('CONFIRMED', 'Turno reactivado');
  };
  // Atendido = cobrado: lo que falta del servicio entra solo. Después no vuelve atrás (el medio y el monto se corrigen).
  const attend = async () => {
    const now = localNow();
    if ((b.dateKey > now.dateKey || (b.dateKey === now.dateKey && b.startMin > now.min + 15)) && !(await ask({
      title: 'Este turno todavía no empezó', message: `Es ${dayLabel(b.dateKey, true).toLowerCase()} a las ${hhmm(b.startMin)}. Si lo marcás como atendido, después no se puede volver atrás.`, confirmLabel: 'Ya lo atendí', cancelLabel: 'Volver',
    }))) return;
    if (consultorio) return act('DONE', 'Marcado como atendido');
    setBusy(true);
    try { await attendBooking(storeId, b); toast.success(due ? `Atendido y cobrado: ${money(due)}` : 'Marcado como atendido'); } catch { toast.error('No se pudo guardar'); } finally { setBusy(false); }
  };
  const due = dueOf(b);
  const doneWord = agenda.kind === 'lavadero' ? 'Entregado' : agenda.kind === 'deportes' ? 'Ya jugaron' : 'Atendido';
  const wa = (kind: 'confirm' | 'remind' | 'cancel' | 'moved' | 'bounced', bk: Booking = b) => openExternal(whatsappToCustomer(bk, businessName, kind, slug, agenda.kind));
  // Abre el WhatsApp del dueño con el mensaje listo: lo manda él (no sale solo)
  const offerWa = async (kind: 'cancel' | 'moved', bk: Booking) => {
    if (!bk.customerPhone || !perms.phones) return;
    const ok = await ask({
      title: kind === 'cancel' ? '¿Le avisás que se canceló?' : '¿Le avisás el nuevo horario?',
      message: `Se abre tu WhatsApp con el mensaje para ${String(bk.customerName || 'el cliente').split(' ')[0]} ya escrito: solo tenés que tocar enviar.`,
      confirmLabel: 'Abrir WhatsApp', cancelLabel: 'No avisar',
    });
    if (ok) wa(kind, bk);
  };
  if (b.kind === 'block') {
    return (
      <Modal title="Horario bloqueado" onClose={onClose}
        footer={proId && b.staffId === 'ALL' ? undefined : <button disabled={busy} onClick={async () => { setBusy(true); try { await deleteBooking(storeId, b.id); toast.success('Horario liberado'); onClose(); } catch { toast.error('No se pudo liberar'); setBusy(false); } }} className="w-full h-12 rounded-2xl bg-red-50 text-red-700 font-semibold flex items-center justify-center gap-2"><Trash2 className="w-4 h-4" /> Liberar horario</button>}>
        <div className="space-y-2 text-medio text-slate-700">
          <p><b>{dayLabel(b.dateKey)}</b>, de {hhmm(b.startMin)} a {hhmm(b.endMin)}</p>
          <p>{b.staffId === 'ALL' ? 'Todo el local' : b.staffName}{b.reason ? ` · ${b.reason}` : ''}</p>
          {proId && b.staffId === 'ALL' && <p className="text-chico text-slate-400">Lo bloqueó el local: solo el dueño lo puede liberar.</p>}
        </div>
      </Modal>
    );
  }

  const upcoming = b.status === 'PENDING' || b.status === 'CONFIRMED' || b.status === 'AWAITING_PAYMENT';
  // Desde el día del turno: "Vino / Faltó" a mano (canchas y lavaderos tienen su propio tablero)
  const cameAsk = upcoming && b.dateKey <= localNow().dateKey && !isPlaceKind(agenda.kind);
  if (voucher) return <VoucherPicker storeId={storeId} booking={b} onClose={() => setVoucher(false)} />;
  if (charging) return <ChargeSheet storeId={storeId} agenda={agenda} booking={b} onClose={() => setCharging(false)} onDone={onClose} />;
  if (moving) return (
    <RescheduleSheet storeId={storeId} agenda={agenda} booking={b} onClose={() => setMoving(false)} onDone={(nb) => {
      setMoving(false); onMoved(nb);
      offerWa('moved', nb);
    }} />
  );
  return (
    <Modal side title={b.customerName || 'Turno'} onClose={onClose}
      footer={b.status !== 'CANCELLED' && b.status !== 'NO_SHOW' ? (
        b.payment ? (
          <div className="space-y-2.5">
            <div className="flex items-center gap-3">
              <span className="flex-1 min-w-0 text-medio text-emerald-800 font-semibold flex items-center gap-2"><Check className="w-5 h-5 shrink-0" /> Cobrado {money(b.payment.amount)}{localTip(b) > 0 ? ` + ${money(localTip(b))} de propina` : ''}</span>
              <button disabled={busy} onClick={() => setCharging(true)} className="h-11 px-3 text-cuerpo font-semibold text-slate-600 shrink-0">Corregir monto</button>
            </div>
            <PayMethods storeId={storeId} b={b} agenda={agenda} />
          </div>
        ) : b.status === 'DONE' ? (
          due > 0 ? <button onClick={() => setCharging(true)} className="w-full h-12 rounded-2xl bg-rose-600 text-white text-medio font-semibold flex items-center justify-center gap-2 active:scale-[0.99]"><Banknote className="w-5 h-5" /> Cobrar {money(due)}</button>
            : paidInFull(b) ? <span className="text-medio text-emerald-800 font-semibold flex items-center gap-2"><Check className="w-5 h-5 shrink-0" /> {b.credit?.status === 'used' ? `Pagado con ${b.credit.label}` : `Pagado online ${money(depositPaid(b))}`}</span> : undefined
        ) : (
          <div>
            <button disabled={busy} onClick={attend} className="w-full h-12 rounded-2xl bg-rose-600 text-white text-medio font-semibold flex items-center justify-center gap-2 active:scale-[0.99] disabled:opacity-60">
              <Check className="w-5 h-5" /> {doneWord}{due && !consultorio ? `, cobrar ${money(due)}` : b.loyalty ? ': gratis, no cobrar' : ''}
            </button>
            {due > 0 && <button onClick={() => setCharging(true)} className="mt-1 w-full h-11 text-cuerpo font-semibold text-slate-600">{consultorio ? `Cobrar ${money(due)}` : 'Cobrar otro monto'}</button>}
          </div>
        )
      ) : undefined}>
      <div className="space-y-4">
        {(() => {
          const s = turnState(b, localNow().min, !proKey || !proId || perms.earnings), color = agenda.staff.find((x) => x.id === b.staffId)?.color || STAFF_COLORS[Math.max(0, agenda.staff.findIndex((x) => x.id === b.staffId)) % STAFF_COLORS.length];
          return (
            <div className="rounded-[18px] p-4" style={turnStyle(s.tone, color)}>
              <p className="flex items-baseline justify-between gap-3"><span className="ag-hora text-[38px] leading-none font-bold tabular-nums">{hhmm(b.startMin)}</span><span className="text-cuerpo text-right">{dayLabel(b.dateKey)}<br />hasta las {hhmm(b.endMin)}</span></p>
              <div className="my-3 border-t-2 border-dashed" style={{ borderColor: 'color-mix(in srgb, currentColor 26%, transparent)' }} />
              <p className="text-medio font-semibold">{[b.serviceName, b.staffName].filter(Boolean).join(' · ')}</p>
              <p className="mt-0.5 text-grande font-bold" style={{ color: stateColor(s.tone, color) }}>{s.text}</p>
              {b.loyalty && b.status !== 'CANCELLED' && <p className="mt-1 text-cuerpo">Premio de su tarjeta de turnos. Sin el premio son {money(b.loyalty.full)}.</p>}
            </div>
          );
        })()}
        {perms.phones && <ClientSummary storeId={storeId} b={b} />}
        <div className="flex items-center gap-2 flex-wrap">
          {b.code && <span className="text-chico font-mono font-semibold text-slate-500 bg-slate-100 rounded-md px-2 py-1">#{b.code}</span>}
          <span className="text-chico text-slate-400">{b.source === 'online' ? 'Reservó online' : 'Cargado a mano'}{b.channel && CHANNEL_LABEL[b.channel] ? ` · ${b.source === 'online' ? 'llegó por' : 'vino por'} ${CHANNEL_LABEL[b.channel]}` : ''}</span>
          {b.firstTime && <span className="text-chico font-semibold px-2.5 py-1 rounded-full bg-amber-50 text-amber-800">Primera vez</span>}
          {b.staffPicked && b.staffName && <span className="text-chico font-semibold px-2.5 py-1 rounded-full bg-pink-50 text-pink-700">Eligió a {b.staffName}</span>}
          {b.cancelledBy === 'client' && b.status === 'CANCELLED' && <span className="text-chico font-semibold text-red-600">Lo canceló el cliente {b.cancelVia === 'whatsapp' ? 'desde el recordatorio de WhatsApp' : 'desde su link'}</span>}
          {(() => { const r = reminderInfo(b); return r && b.status !== 'CANCELLED' ? <span className={`text-chico font-semibold flex items-center gap-1 ${r.cls}`}><MessageCircle className="w-3.5 h-3.5" /> {r.text}{b.reminder?.status === 'failed' && b.reminder.error ? ` (${b.reminder.error})` : ''}</span> : null; })()}
          {(b.cancelledBy as string) === 'expired' && b.status === 'CANCELLED' && <span className="text-chico font-semibold text-slate-500">No pagó a tiempo</span>}
          {b.deposit && (depositPaid(b)
            ? <span className="text-chico font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700">{!creditOf(b) && paidInFull(b) ? 'Pagado online' : 'Seña pagada'} {money(depositPaid(b))} · Mercado Pago</span>
            : b.status === 'AWAITING_PAYMENT' ? <span className="text-chico font-semibold px-2.5 py-1 rounded-full bg-sky-50 text-sky-700">Pago online de {money(b.deposit.amount)} sin pagar todavía</span> : null)}
          {b.deposit?.status === 'refunded' && <span className="text-chico font-semibold px-2.5 py-1 rounded-full bg-red-50 text-red-700">{b.deposit.refundReason === 'charged_back' ? `Desconocieron el pago de ${money(b.deposit.refundedAmount || 0)}: miralo en Mercado Pago` : `Pago devuelto: ${money(b.deposit.refundedAmount || 0)}`}</span>}
          {extraPaid(b) > 0 && <span className="text-chico font-semibold px-2.5 py-1 rounded-full bg-red-50 text-red-700">Pagó dos veces: devolvele {money(extraPaid(b))} desde Mercado Pago</span>}
          {b.credit && <span className={`text-chico font-semibold px-2.5 py-1 rounded-full ${b.credit.status === 'used' ? 'bg-violet-50 text-violet-700' : 'bg-slate-100 text-slate-500'}`}>{b.credit.label}{b.credit.amount ? ` ${money(b.credit.amount)}` : ''}{b.credit.status === 'returned' ? ' · devuelto' : ''}</span>}
          {b.phoneVerified === false && upcoming && perms.phones && <span className="text-chico font-semibold px-2.5 py-1 rounded-full bg-amber-50 text-amber-800">Número sin confirmar</span>}
          {b.payAt === 'local' && !b.payment && due > 0 && <span className="text-chico font-semibold px-2.5 py-1 rounded-full bg-amber-50 text-amber-800">Paga en el local</span>}
          {b.deposit?.refundNeeded && b.status === 'CANCELLED' && <span className="text-chico font-semibold text-red-600">{b.cancelledBy === 'client' ? `Pagó ${money(paidOnlineAll(b))} por Mercado Pago y canceló: devolvéselo desde tu cuenta de Mercado Pago` : b.cancelledBy === 'owner' || !b.cancelledBy ? `Pagó ${money(paidOnlineAll(b))} por Mercado Pago y lo cancelaste: devolvéselo o dale otro turno` : 'Pagó tarde y el horario ya estaba ocupado: reprogramalo o devolvele el pago'}</span>}
          {!b.deposit?.refundNeeded && b.status === 'CANCELLED' && b.cancelledBy === 'client' && depositPaid(b) > 0 && <span className="text-chico font-semibold text-emerald-700">Canceló: la seña de {money(depositPaid(b))} queda para vos</span>}
          {b.seriesId && <span className="text-chico font-semibold px-2.5 py-1 rounded-full bg-violet-50 text-violet-700">Turno fijo</span>}
          {b.movedFrom && <span className={`text-chico ${b.movedBy === 'client' ? 'font-semibold text-sky-700' : 'text-slate-400'}`}>{b.movedBy === 'client' ? 'El cliente lo cambió desde su link' : 'Reprogramado'} (antes {dayLabel(b.movedFrom.dateKey, true)} {hhmm(b.movedFrom.startMin)})</span>}
          {b.cancelledBy === 'unpaid' && b.status === 'CANCELLED' && <span className="text-chico font-semibold text-slate-500">No completó el pago</span>}
        </div>
        <div className="rounded-2xl bg-slate-50 p-4 space-y-2.5 text-medio text-slate-700 empty:hidden">
          {(b.vehicle?.plate || b.vehicle?.model) && <p className="flex items-center gap-2.5"><Car className="w-4 h-4 text-slate-400" /> {b.vehicle.model} <Plate value={b.vehicle.plate} /></p>}
          {b.customerPhone && perms.phones && <p className="flex items-center gap-2.5"><Phone className="w-4 h-4 text-slate-400" /> <a className="text-rose-700 font-medium" href={`tel:${b.customerPhone}`}>{b.customerPhone}</a></p>}
          {b.customerEmail && perms.phones && <p className="flex items-center gap-2.5"><Mail className="w-4 h-4 text-slate-400" /> <a className="text-rose-700 font-medium break-all" href={`mailto:${b.customerEmail}`}>{b.customerEmail}</a></p>}
          {b.customerEmail && perms.phones && b.emailBounce?.email === b.customerEmail.toLowerCase() && (
            <div className="rounded-xl bg-amber-50 text-amber-900 p-3 text-cuerpo">
              <p className="font-semibold">Este email no existe: no le llegan los avisos</p>
              {b.customerPhone && <button onClick={() => wa('bounced')} className="mt-2 h-11 px-4 rounded-xl bg-[#1FAF55] text-white font-semibold inline-flex items-center gap-1.5"><MessageCircle className="w-4 h-4" /> Escribirle por WhatsApp</button>}
            </div>
          )}
          {b.customerNote && <p className="text-cuerpo text-slate-500 whitespace-pre-line border-t border-slate-200 pt-2.5">“{b.customerNote}”</p>}
        </div>

        {cameAsk && <CameOrNot storeId={storeId} b={b} busy={busy} onNoShow={() => act('NO_SHOW', 'Marcado: faltó')} />}

        <LoyaltyBox storeId={storeId} agenda={agenda} b={b} />

        <TurnHistory b={b} title={label} />

        {perms.phones && <div>
          <p className={label}>Avisos que ya le llegaron</p>
          <BookingNotices b={b} />
        </div>}

        {b.status === 'DONE' && b.customerPhone && perms.phones && <AskReview storeId={storeId} agenda={agenda} b={b} businessName={businessName} owner={!proKey} />}

        {upcoming && b.customerPhone && perms.phones && (
          <div>
            <p className={label}>Avisarle por WhatsApp</p>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => wa('confirm')} className="h-11 rounded-xl bg-[#1FAF55] text-white text-cuerpo font-semibold flex items-center justify-center gap-1.5"><MessageCircle className="w-4 h-4" /> Confirmación</button>
              <button onClick={() => wa('remind')} className="h-11 rounded-xl bg-emerald-50 text-emerald-800 text-cuerpo font-semibold flex items-center justify-center gap-1.5"><Clock className="w-4 h-4" /> Recordatorio</button>
            </div>
          </div>
        )}

        {!proKey && !consultorio && !b.payment && b.status !== 'CANCELLED' && b.status !== 'NO_SHOW' && b.status !== 'AWAITING_PAYMENT' && (b.credit?.status === 'used'
          ? <button disabled={busy} onClick={async () => { setBusy(true); try { await removeVoucher(storeId, b); toast.success('Volvió a su código'); } catch { toast.error('No se pudo guardar'); } finally { setBusy(false); } }} className="w-full h-11 rounded-xl bg-slate-100 text-slate-700 text-cuerpo font-semibold">Quitar {b.credit.kind === 'member' ? 'el abono' : 'la gift card'} de este turno</button>
          : due > 0 && <button onClick={() => setVoucher(true)} className="w-full h-11 rounded-xl bg-violet-50 text-violet-800 text-cuerpo font-semibold flex items-center justify-center gap-1.5"><Gift className="w-4 h-4" /> Usar gift card o abono</button>)}

        {b.status !== 'CANCELLED' && !isPlaceKind(agenda.kind) && <VisitFicha storeId={storeId} booking={b} byName={(proId && agenda.staff.find((x) => x.id === proId)?.name) || (proKey ? 'Recepción' : businessName || 'El dueño')} />}

        {b.status !== 'DONE' && <div>
          <p className={label}>Estado</p>
          <div className="grid grid-cols-2 gap-2">
            {b.status === 'AWAITING_PAYMENT' && <button disabled={busy} onClick={() => act('CONFIRMED', 'Turno confirmado sin pago online')} className="h-11 rounded-xl bg-rose-600 text-white text-cuerpo font-semibold flex items-center justify-center gap-1.5"><Check className="w-4 h-4" /> Confirmar sin pagar</button>}
            {b.status === 'PENDING' && <button disabled={busy} onClick={() => act('CONFIRMED', 'Turno confirmado')} className="h-11 rounded-xl bg-rose-600 text-white text-cuerpo font-semibold flex items-center justify-center gap-1.5"><Check className="w-4 h-4" /> Confirmar</button>}
            {upcoming && !cameAsk && <button disabled={busy} onClick={() => act('NO_SHOW', 'Marcado: no vino')} className="h-11 rounded-xl bg-slate-100 text-slate-700 text-cuerpo font-semibold">No vino</button>}
            {upcoming && (
              <button disabled={busy} onClick={async () => {
                if (!(await ask({ title: '¿Cancelar este turno?', message: depositPaid(b) ? `El horario queda libre. Pagó ${money(paidOnlineAll(b))} online: devolvéselo desde tu cuenta de Mercado Pago.` : 'El horario queda libre para otro cliente.', confirmLabel: 'Cancelar turno', cancelLabel: 'Volver', danger: true }))) return;
                await act('CANCELLED', 'Turno cancelado');
                // Turno fijo: se ofrece cancelar también los que siguen (ej. el cliente dejó de venir)
                if (b.seriesId) {
                  const next = await seriesUpcoming(storeId, b.seriesId, b.dateKey, b.id).catch(() => []);
                  if (next.length && await ask({ title: `¿Cancelar también los ${next.length} que siguen?`, message: `Son los próximos turnos fijos de ${b.customerName || 'este cliente'}, hasta el ${dayLabel(next[next.length - 1].dateKey, true)}.`, confirmLabel: 'Cancelar los siguientes', cancelLabel: 'Solo este', danger: true })) {
                    try { await cancelBookings(storeId, next); toast.success(`Se cancelaron ${next.length} turnos más`); } catch { toast.error('No se pudieron cancelar los siguientes'); }
                  }
                }
                offerWa('cancel', b);
              }} className="h-11 rounded-xl bg-red-50 text-red-700 text-cuerpo font-semibold">Cancelar turno</button>
            )}
            {!upcoming && <button disabled={busy} onClick={reactivate} className="h-11 rounded-xl bg-slate-100 text-slate-700 text-cuerpo font-semibold">Volver a confirmado</button>}
            {!b.payment && (
              <button disabled={busy} onClick={() => setMoving(true)} className="ag-press h-11 rounded-xl bg-slate-100 text-slate-700 text-cuerpo font-semibold flex items-center justify-center gap-1.5"><CalendarClock className="w-4 h-4" /> Reprogramar</button>
            )}
          </div>
        </div>}
      </div>
      {askDialog}
    </Modal>
  );
}

/** Cobro de un turno: monto (por defecto el precio del servicio) y medio de pago. */
function ChargeSheet({ storeId, agenda, booking: b, onClose, onDone }: { storeId: string; agenda: AgendaConfig; booking: Booking; onClose: () => void; onDone: () => void }) {
  // Lo que falta: el precio menos lo que ya pagó online por Mercado Pago
  const [amount, setAmount] = useState(String(b.payment ? b.payment.amount : dueOf(b) || ''));
  const [method, setMethod] = useState(b.payment?.method || PAY_METHODS[0]);
  const tips = tipsOf(agenda);
  const [tip, setTip] = useState(localTip(b));
  const [busy, setBusy] = useState(false);
  const [ask, askDialog] = useConfirm();
  const value = Number(String(amount).replace(/\./g, '').replace(',', '.')) || 0;
  const save = async () => {
    if (value <= 0 && !(await ask({ title: '¿Registrarlo sin cobrar nada?', message: 'El turno queda como atendido, con $0.', confirmLabel: 'Registrar sin cobro', cancelLabel: 'Volver' }))) return;
    setBusy(true);
    try {
      await (b.payment ? changePayment : chargeBooking)(storeId, b, { method, amount: value, ...(tips ? { tip, tipCash: tips.cash } : {}) });
      toast.success(value > 0 ? `Cobrado ${money(value)}${tip ? ` + ${money(tip)} de propina` : ''} · ${method}` : 'Marcado como atendido');
      onDone();
    } catch { toast.error('No se pudo guardar el cobro'); setBusy(false); }
  };
  return (
    <Modal title={b.payment ? 'Corregir el cobro' : 'Cobrar turno'} onClose={onClose}
      footer={<button disabled={busy} onClick={save} className="w-full h-12 rounded-2xl bg-rose-600 text-white text-medio font-semibold disabled:opacity-60">{busy ? 'Guardando…' : value > 0 && !b.payment ? `Cobrar ${money(value)}` : 'Guardar'}</button>}>
      <div className="space-y-4">
        <p className="text-cuerpo text-slate-500">{b.customerName} · {b.serviceName}{b.staffName ? ` · ${b.staffName}` : ''}</p>
        <div>
          <label className={label}>Monto</label>
          <div className="flex items-center h-14 rounded-xl bg-slate-50 border border-slate-200 focus-within:border-rose-500 focus-within:bg-white px-3">
            <span className="text-titulo font-bold text-slate-400 mr-1">$</span>
            <input autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.,]/g, ''))} className="flex-1 min-w-0 bg-transparent text-[24px] font-bold text-slate-900 outline-none tabular-nums" />
          </div>
        </div>
        {tips && <div><span className={label}>Propina{b.staffName ? ` para ${b.staffName.split(' ')[0]}` : ''} (aparte del monto)</span><TipPicker tips={tips} base={value || b.loyalty?.full || 0} value={tip} onChange={setTip} disabled={busy} /></div>}
        <div>
          <label className={label}>Medio de pago</label>
          <div className="grid grid-cols-2 gap-2">
            {PAY_METHODS.map((m) => (
              <button key={m} onClick={() => setMethod(m)} className={`h-11 rounded-xl text-cuerpo font-semibold border ${method === m ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-slate-700 border-slate-200'}`}>{m}</button>
            ))}
          </div>
        </div>
      </div>
      {askDialog}
    </Modal>
  );
}

/**
 * Semana en calendario: una columna por día (lunes a domingo) y los turnos ubicados por hora,
 * con el color de quien atiende. Si dos turnos se pisan (varios profesionales), van lado a lado.
 */
function WeekGrid({ onMove, onNew, showMoney, days, today, staffId, nowMin, loading, agenda, staffById, bookings, holds = [], onOpen, onDay, className }: {
  staffId: string; days: string[]; today: string; nowMin: number; loading: boolean; agenda: AgendaConfig; staffById: Record<string, any>; holds?: AgendaHold[];
  bookings: Booking[]; onOpen: (b: Booking) => void; onDay: (k: string) => void; className?: string;
  onMove: (b: Booking, to: BookingPreset & { outside: boolean }) => void;
  /** Tocó un rato vacío: cargar un turno ahí (con quien esté libre) */
  onNew: (day: string, min: number) => void; showMoney: boolean;
}) {
  // Franja horaria: de la primera apertura al último cierre de la semana (y lo que haya fuera de eso)
  let first = 24 * 60, last = 0;
  for (const st of agenda.staff) for (const h of st.hours || []) if (h?.open) for (const r of dayRanges(h)) { const s = toMin(r.from), e = toMin(r.to); first = Math.min(first, s); last = Math.max(last, e <= s ? 24 * 60 : e); }
  for (const b of bookings) if (b.kind === 'booking') { first = Math.min(first, b.startMin); last = Math.max(last, b.endMin); }
  if (first >= last) { first = 9 * 60; last = 20 * 60; }
  const startH = Math.floor(first / 60), endH = Math.ceil(last / 60);
  // Píxeles por minuto: los que hacen que la semana entre entera en la pantalla (hasta que se deja de leer)
  const [fit, fitH] = useFitHeight<HTMLDivElement>(16);
  const PX = Math.max(0.5, Math.min(2, fitH ? (fitH - 64) / Math.max(60, (endH - startH) * 60) : 0.9));
  const height = (endH - startH) * 60 * PX;
  // Abre donde empieza la atención (canchas que cierran después de medianoche: no en la madrugada), o en la hora que es
  const opens = Math.min(...agenda.staff.flatMap((s) => (s.hours || []).flatMap((h) => (h?.open ? dayRanges(h).map((r) => toMin(r.from)) : []))), last);
  useEffect(() => {
    if (loading || !fit.current) return;
    fit.current.scrollTop = Math.max(0, (Math.max(opens, days.includes(today) ? nowMin - 60 : 0) - startH * 60) * PX);
    // En el celular entran tres días: que el de hoy quede a la vista
    const i = days.indexOf(today), el = fit.current;
    el.scrollLeft = days.length > 3 && i > 0 ? i * ((el.scrollWidth - 48) / days.length) : 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, fitH, days[0]]);
  const top = (m: number) => (Math.max(m, startH * 60) - startH * 60) * PX;
  const cols = { gridTemplateColumns: `48px repeat(${days.length}, minmax(0, 1fr))` };

  const { box, drag, startDrag, justDragged } = useTurnDrag({
    first: startH * 60, last: endH * 60, snap: 15, why: whyNoMove,
    check: (b, col, start, dur) => {
      const k = days[col], ids = clashIds(agenda, b.staffId);
      if (k < today) return { bad: 'Ese día ya pasó', outside: false };
      const hit = bookings.find((x) => x.id !== b.id && x.dateKey === k && occupies(x) && (x.staffId === 'ALL' || ids.includes(x.staffId)) && x.startMin < start + dur && start < x.endMin);
      if (hit) return { bad: hit.kind === 'block' ? 'Horario bloqueado' : `Ocupado por ${hit.customerName || 'otro turno'}`, outside: false };
      const h = agenda.staff.find((s) => s.id === b.staffId)?.hours?.[weekday(k)];
      return { bad: '', outside: !(h?.open && dayRanges(h).some((r) => start >= toMin(r.from) && (toMin(r.to) <= toMin(r.from) || start + dur <= toMin(r.to)))) };
    },
    onDrop: (b, col, start, outside) => onMove(b, { day: days[col], staffId: b.staffId, start, outside }),
  });

  // Carriles por día: los turnos que se pisan se reparten el ancho
  // (solo los que se pisan entre sí: uno suelto usa todo el ancho)
  const lanesOf = (list: Booking[]) => {
    const sorted = [...list].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
    const lane = new Map<string, { i: number; n: number }>();
    let ends: number[] = [], group: string[] = [];
    const close = () => { for (const id of group) lane.get(id)!.n = ends.length; ends = []; group = []; };
    for (const b of sorted) {
      if (group.length && Math.max(...ends) <= b.startMin) close();
      let i = ends.findIndex((e) => e <= b.startMin);
      if (i < 0) { i = ends.length; ends.push(0); }
      ends[i] = b.endMin; lane.set(b.id, { i, n: 1 }); group.push(b.id);
    }
    close();
    return lane;
  };

  return (
    <div className={className || ''}><div ref={fit} data-scroll style={fitH ? { maxHeight: fitH } : undefined} className="bg-white rounded-2xl border border-slate-200/80 overflow-auto">
      <div style={{ minWidth: days.length > 3 ? 48 + days.length * 104 : undefined }}>
        <div className="grid border-b border-slate-200 sticky top-0 bg-white z-10" style={cols}>
          <span className="sticky left-0 bg-white z-[1]" />
          {days.map((k) => (
            <button key={k} onClick={() => onDay(k)} className={`ag-press px-2 py-1.5 text-left min-w-0 border-l border-slate-100 ${k === today ? 'bg-rose-600 text-white' : 'text-slate-900 hover:bg-slate-50'}`}>
              <span className="block text-medio font-bold">{DAY_NAMES[weekday(k)].slice(0, 3)} {+k.slice(8)}</span>
              {(() => { const n = bookings.filter((b) => b.dateKey === k && b.kind === 'booking' && occupies(b)).length, pct = occupancy(agenda, k, bookings, staffId); return <><span className={`block text-nota ${k === today ? 'text-white/85' : 'text-slate-500'}`}>{pct === null && !n ? 'Cerrado' : n === 1 ? '1 turno' : n ? `${n} turnos` : k < today ? 'Sin turnos' : 'Libre'}</span><FillBar pct={pct} onDark={k === today} /></>; })()}
            </button>
          ))}
        </div>
        <div ref={box} className={`grid relative ${drag ? 'cursor-grabbing' : ''}`} style={{ ...cols, height }}>
          {/* Horas: quedan a la vista aunque se corra la semana para el costado */}
          <div className="sticky left-0 bg-white z-[7]">
            {Array.from({ length: endH - startH }, (_, i) => (
              <span key={i} className="absolute right-2 text-nota text-slate-400 tabular-nums -translate-y-1/2" style={{ top: i * 60 * PX }}>{i ? hhmm((startH + i) * 60) : ''}</span>
            ))}
          </div>
          {days.map((k) => {
            const list = bookings.filter((b) => b.dateKey === k);
            const lanes = lanesOf(list.filter((b) => b.kind === 'booking'));
            return (
              <div key={k} data-col onClick={(e) => { if (justDragged.current || k < today) return; const m = startH * 60 + (e.clientY - e.currentTarget.getBoundingClientRect().top) / PX; onNew(k, m); }} className={`relative border-l border-slate-100 ${k < today ? 'bg-slate-50/70' : 'cursor-pointer'}`}>
                {Array.from({ length: endH - startH }, (_, i) => <span key={i} className="absolute inset-x-0 border-t border-slate-100" style={{ top: i * 60 * PX }} />)}
                {list.filter((b) => b.kind === 'block').map((b) => (
                  <button key={b.id} onClick={(e) => { e.stopPropagation(); onOpen(b); }} title={`Bloqueado${b.reason ? ` · ${b.reason}` : ''}`}
                    className="ag-block absolute inset-x-0 text-nota font-semibold text-slate-600 px-1 overflow-hidden text-center"
                    style={{ top: top(b.startMin), height: Math.max(14, (Math.min(b.endMin, endH * 60) - Math.max(b.startMin, startH * 60)) * PX) }}>
                    Bloqueado{b.reason ? ` · ${b.reason}` : ''}
                  </button>
                ))}
                {holds.filter((h) => h.dateKey === k).map((h) => (
                  <div key={'h' + h.id} title={`${hhmm(h.startMin)}: un cliente lo está reservando ahora en tu página`}
                    className="absolute inset-x-0.5 rounded-lg border-2 border-dashed border-amber-400 bg-amber-50/80 text-nota font-semibold text-amber-900 px-1 overflow-hidden flex items-start gap-1 pt-0.5"
                    style={{ top: top(h.startMin) + 1, height: Math.max(14, (h.endMin - h.startMin) * PX - 2) }}>
                    <span className="relative mt-1 w-1.5 h-1.5 rounded-full bg-amber-500 ag-live shrink-0" /><span className="truncate">Reservando…</span>
                  </div>
                ))}
                {list.filter((b) => b.kind === 'booking').map((b, i) => {
                  const color = staffById[b.staffId]?.color || '#94a3b8';
                  const { i: l, n: count } = lanes.get(b.id) || { i: 0, n: 1 };
                  const h = Math.max(16, (b.endMin - b.startMin) * PX - 2);
                  const st = turnState(b, nowMin, showMoney);
                  return (
                    <button key={b.id} onPointerDown={(e) => startDrag(e, b, b.startMin, b.endMin - b.startMin, days.indexOf(k))} onClick={(e) => { e.stopPropagation(); if (!justDragged.current) onOpen(b); }} style={{ '--i': i, top: top(b.startMin) + 1, height: h, left: `calc(${(l / count) * 100}% + 2px)`, width: `calc(${100 / count}% - 4px)`, ...turnStyle(st.tone, color) } as React.CSSProperties}
                      className={`ag-item absolute z-[2] rounded-[9px] select-none ${whyNoMove(b) ? '' : 'cursor-grab'} ${drag?.b.id === b.id ? 'opacity-40' : ''} px-1.5 ${h < 24 ? 'py-0 flex items-center' : 'py-1'} text-left overflow-hidden leading-tight hover:shadow-md hover:z-[4]`}
                      aria-label={`${hhmm(b.startMin)} ${b.customerName}, ${b.serviceName}: ${st.text}`} title={`${hhmm(b.startMin)} ${b.customerName} · ${b.serviceName}${b.staffName ? ` · ${b.staffName}` : ''} · ${[st.text, ...turnExtras(b)].join(' · ')}`}>
                      <span className={`block text-chico font-bold truncate ${b.status === 'NO_SHOW' ? 'line-through' : ''}`}>{h <= 32 && st.tone === 'gift' && <span className="hidden md:inline">Gratis · </span>}{hhmm(b.startMin)} {b.customerName}</span>
                      {h > 32 && <span className="block text-nota font-bold truncate" style={{ color: stateColor(st.tone, color) }}>{shortState(b, st)}</span>}
                      {h > 48 && <span className="block text-nota truncate">{b.serviceName}</span>}
                    </button>
                  );
                })}
                {drag && days[drag.col] === k && (
                  <div className={`absolute inset-x-0.5 rounded-lg border-2 px-1.5 z-[6] pointer-events-none shadow-lg overflow-hidden ${drag.bad ? 'bg-red-50 border-red-500 text-red-800' : 'bg-rose-50 border-rose-600 text-rose-900'}`} style={{ top: top(drag.start), height: Math.max(22, drag.dur * PX) }}>
                    <span className="block text-chico font-bold leading-tight truncate tabular-nums">{hhmm(drag.start)} {drag.bad || drag.b.customerName}</span>
                  </div>
                )}
                {k === today && nowMin >= startH * 60 && nowMin <= endH * 60 && (
                  <span className="absolute inset-x-0 z-[1] pointer-events-none" style={{ top: top(nowMin) }}>
                    <span className="block h-0.5 bg-red-600" />
                  </span>
                )}
              </div>
            );
          })}
          {loading && <div className="absolute inset-0 bg-white/60 flex items-center justify-center"><Loader2 className="w-6 h-6 text-rose-600 animate-spin" /></div>}
        </div>
      </div>
    </div></div>
  );
}

/** Recordatorios de mañana: cada uno abre WhatsApp con el mensaje (y el link del turno) y queda marcado. */
function RemindersSheet({ storeId, businessName, slug, list, kind, onClose }: { kind?: string; storeId: string; businessName: string; slug?: string; list: Booking[]; onClose: () => void }) {
  const [sent, setSent] = useState<Set<string>>(new Set());
  const send = (b: Booking) => {
    window.open(whatsappToCustomer(b, businessName, 'remind', slug, kind), '_blank', 'noopener');
    setSent((s) => new Set(s).add(b.id));
    markReminded(storeId, b.id).catch(() => {});
  };
  const done = list.filter((b) => b.remindedAt || sent.has(b.id)).length;
  return (
    <Modal title="Recordatorios de mañana" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-cuerpo text-slate-500">Tocá cada uno: se abre WhatsApp con el mensaje listo y el link para que vea o cancele su turno. {done ? `Mandados: ${done} de ${list.length}.` : ''}</p>
        <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
          {list.map((b, i) => {
            const ok = !!b.remindedAt || sent.has(b.id);
            return (
              <div key={b.id} style={{ '--i': i } as React.CSSProperties} className="ag-item flex items-center gap-3 px-3.5 py-3">
                <span className="w-12 shrink-0 text-medio font-bold text-slate-900 tabular-nums">{hhmm(b.startMin)}</span>
                <span className="flex-1 min-w-0">
                  <span className="block text-medio font-semibold text-slate-900 truncate">{b.customerName}</span>
                  <span className="block text-chico text-slate-500 truncate">{b.serviceName}{b.staffName ? ` · ${b.staffName}` : ''}</span>
                </span>
                <button onClick={() => send(b)} className={`ag-press h-9 px-3 rounded-xl text-chico font-semibold flex items-center gap-1.5 shrink-0 transition-colors ${ok ? 'bg-emerald-50 text-emerald-700' : 'bg-[#1FAF55] text-white'}`}>
                  {ok ? <><Check className="w-4 h-4" /> Enviado</> : <><MessageCircle className="w-4 h-4" /> WhatsApp</>}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}

/** Turno arrastrado en la planilla: muestra el cambio y, si quiere, le avisa al cliente. */
function MoveSheet({ storeId, agenda, businessName, slug, canNotify, b, to, onClose }: { storeId: string; agenda: AgendaConfig; businessName: string; slug?: string; canNotify: boolean; b: Booking; to: BookingPreset & { outside: boolean }; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const staff = agenda.staff.find((s) => s.id === to.staffId);
  const other = staff && staff.id !== b.staffId;
  const save = async (notify: boolean) => {
    if (!staff) return;
    setBusy(true);
    try {
      const service = agenda.services.find((s) => s.id === b.serviceId);
      const at = { dateKey: to.day, startMin: to.start };
      // Recién leído de la nube: alguien pudo reservar ese horario mientras se miraba este cartel
      const end = to.start + (b.endMin - b.startMin);
      const now = await fetchBookingsRange(storeId, to.day, to.day);
      const ids = clashIds(agenda, staff.id);
      if (now.some((x) => x.id !== b.id && occupies(x) && (x.staffId === 'ALL' || ids.includes(x.staffId)) && x.startMin < end && to.start < x.endMin)) { toast.error('Ese horario se acaba de ocupar'); onClose(); return; }
      const nb = await rescheduleBooking(storeId, b, { ...at, staff, ...(service && isPlaceKind(agenda.kind) ? { price: movedPrice(agenda, service, b, at) } : {}) });
      toast.success(`Turno movido: ${dayLabel(to.day, true)}, ${hhmm(to.start)}`);
      if (notify) openExternal(whatsappToCustomer(nb, businessName, 'moved', slug, agenda.kind));
      onClose();
    } catch { toast.error('No se pudo mover el turno'); setBusy(false); }
  };
  const row = (t: string, min: number, who: string | undefined, strong?: boolean, k = b.dateKey) => (
    <div className={`flex-1 min-w-0 rounded-2xl p-4 ${strong ? 'bg-rose-50' : 'bg-slate-50'}`}>
      <p className="text-chico text-slate-500">{t}{to.day !== b.dateKey ? `, ${dayLabel(k, true).toLowerCase()}` : ''}</p>
      <p className={`text-titulo font-bold tabular-nums ${strong ? 'text-rose-700' : 'text-slate-500'}`}>{hhmm(min)}</p>
      <p className="text-cuerpo text-slate-600 truncate">{who}</p>
    </div>
  );
  const notify = canNotify && !!b.customerPhone;
  return (
    <Modal title="¿Mover este turno?" onClose={onClose}
      footer={<div className="space-y-2">
        {notify && <button disabled={busy} onClick={() => save(true)} className="w-full h-12 rounded-2xl bg-rose-600 text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-60"><MessageCircle className="w-4 h-4" /> Mover y avisarle por WhatsApp</button>}
        <button disabled={busy} onClick={() => save(false)} className={`w-full h-12 rounded-2xl font-semibold disabled:opacity-60 ${notify ? 'bg-slate-100 text-slate-700' : 'bg-rose-600 text-white'}`}>{busy ? 'Guardando…' : notify ? 'Mover sin avisar' : 'Mover turno'}</button>
      </div>}>
      <p className="text-medio text-slate-700 mb-3"><b>{b.customerName}</b> · {b.serviceName}</p>
      <div className="flex gap-2.5">
        {row('Antes', b.startMin, b.staffName)}
        {row('Ahora', to.start, staff?.name, true, to.day)}
      </div>
      {to.outside && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-cuerpo text-amber-900">Ese horario está fuera del horario de atención{other || staff ? ` de ${staff?.name}` : ''}.</p>}
    </Modal>
  );
}

/** Reprogramar: mismo servicio y duración; se elige día, profesional y un horario libre. */
function RescheduleSheet({ storeId, agenda, booking: b, onClose, onDone }: { storeId: string; agenda: AgendaConfig; booking: Booking; onClose: () => void; onDone: (b: Booking) => void }) {
  const today = localNow().dateKey;
  const service = agenda.services.find((s) => s.id === b.serviceId);
  const staffAll = agenda.staff.filter((s) => s.active !== false && (!service || canDo(s, service)));
  const [staffId, setStaffId] = useState(staffAll.some((s) => s.id === b.staffId) ? b.staffId : staffAll[0]?.id || '');
  const staff = staffAll.find((s) => s.id === staffId);
  const [day, setDay] = useState(b.dateKey < today ? today : b.dateKey);
  const [dayBookings, setDayBookings] = useState<Booking[] | null>(null);
  const [start, setStart] = useState<number | null>(null);
  const [custom, setCustom] = useState('');
  const [busy, setBusy] = useState(false);
  const [ask, askDialog] = useConfirm();
  useEffect(() => {
    let alive = true;
    setDayBookings(null); setStart(null);
    fetchBookingsRange(storeId, day, day).then((l) => alive && setDayBookings(l)).catch(() => alive && setDayBookings([]));
    return () => { alive = false; };
  }, [storeId, day]);
  // Duración real del turno (aunque el servicio haya cambiado después)
  const svc = { ...(service || { id: b.serviceId || '', name: b.serviceName || '', price: 0 }), durationMin: Math.max(5, b.endMin - b.startMin) } as AgendaService;
  const now = localNow();
  const slots = staff && dayBookings ? freeStarts(agenda, staff, svc, day, dayBookings, day === now.dateKey ? now.min : 0, b.id) : [];
  const save = async () => {
    const t = custom ? toMin(custom) : start;
    if (!staff) return toast.error('Elegí quién lo atiende');
    if (t == null) return toast.error('Elegí el nuevo horario');
    if (custom && !fitsAt(agenda, staff, svc, day, dayBookings || [], t, b.id) && !(await ask({ title: '¿Moverlo igual?', message: 'Ese horario se superpone con otro turno o está fuera del horario.', confirmLabel: 'Moverlo igual', cancelLabel: 'Volver' }))) return;
    setBusy(true);
    try {
      const nb = await rescheduleBooking(storeId, b, { dateKey: day, startMin: t, staff, ...(service && isPlaceKind(agenda.kind) ? { price: movedPrice(agenda, service, b, { dateKey: day, startMin: t }) } : {}) });
      toast.success(`Turno movido: ${dayLabel(day, true)}, ${hhmm(t)}`);
      onDone(nb);
    } catch { toast.error('No se pudo mover el turno'); setBusy(false); }
  };
  return (
    <Modal title="Reprogramar turno" onClose={onClose}
      footer={<button disabled={busy} onClick={save} className="w-full h-12 rounded-2xl bg-rose-600 text-white font-semibold disabled:opacity-60">{busy ? 'Guardando…' : 'Mover turno'}</button>}>
      <div className="space-y-4">
        <p className="text-cuerpo text-slate-500">{b.customerName} · {b.serviceName} · ahora {dayLabel(b.dateKey, true).toLowerCase()} {hhmm(b.startMin)}</p>
        {staffAll.length > 1 && (
          <div>
            <span className={label}>{cap1(AGENDA_WORDS[detectAgendaKind(agenda)].staffUno)}</span>
            <div className="flex flex-wrap gap-2">
              {staffAll.map((s) => (
                <button key={s.id} onClick={() => { setStaffId(s.id); setStart(null); }} className={`ag-press h-9 px-3.5 rounded-full text-cuerpo font-semibold border ${staffId === s.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>{s.name}</button>
              ))}
            </div>
          </div>
        )}
        <div><span className={label}>Día</span><DayPicker value={day} onChange={setDay} days={Math.max(30, agenda.maxDaysAhead)} /></div>
        <div>
          <span className={label}>Horario libre</span>
          {!dayBookings ? (
            <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">{Array.from({ length: 8 }, (_, i) => <span key={i} className="h-10 rounded-lg ag-skel" />)}</div>
          ) : slots.length ? (
            <div key={`${staffId}-${day}`} className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
              {slots.map((t, i) => (
                <button key={t} style={{ '--i': i } as React.CSSProperties} onClick={() => { setStart(t); setCustom(''); }} className={`ag-item ag-press transition-colors h-10 rounded-lg text-cuerpo font-semibold tabular-nums border ${start === t && !custom ? 'bg-rose-600 border-rose-600 text-white' : 'bg-white border-slate-200 text-slate-700'}`}>{hhmm(t)}</button>
              ))}
            </div>
          ) : <p className="text-cuerpo text-slate-400">No quedan horarios libres ese día.</p>}
          <div className="mt-2 flex items-center gap-2 text-chico text-slate-500">
            Otro horario:
            <input type="time" value={custom} onChange={(e) => setCustom(e.target.value)} className="h-9 px-2 rounded-lg border border-slate-200 text-medio" />
          </div>
        </div>
      </div>
      {askDialog}
    </Modal>
  );
}

function DayPicker({ value, onChange, days = 30 }: { value: string; onChange: (k: string) => void; days?: number }) {
  const today = localNow().dateKey;
  return (
    <div className="flex gap-1.5 overflow-x-auto no-scrollbar -mx-1 px-1 pb-1">
      {Array.from({ length: days }, (_, i) => addDays(today, i)).map((k) => (
        <button key={k} onClick={() => onChange(k)} className={`ag-press transition-colors w-14 h-14 shrink-0 rounded-xl flex flex-col items-center justify-center border ${k === value ? 'bg-rose-600 border-rose-600 text-white' : 'bg-white border-slate-200 text-slate-700'}`}>
          <span className="text-nota font-semibold uppercase opacity-80">{i18nShort(k)}</span>
          <span className="text-grande font-bold leading-tight">{+k.slice(8)}</span>
        </button>
      ))}
    </div>
  );
}
const i18nShort = (k: string) => (k === localNow().dateKey ? 'Hoy' : DAY_NAMES[weekday(k)].slice(0, 3));

function NewBooking({ storeId, agenda, initialDay, preset, onClose }: { storeId: string; agenda: AgendaConfig; initialDay: string; preset?: BookingPreset | null; onClose: () => void }) {
  const services = agenda.services.filter((s) => s.active !== false);
  const staffAll = agenda.staff.filter((s) => s.active !== false);
  const presetStaff = preset && staffAll.find((s) => s.id === preset.staffId);
  const [serviceId, setServiceId] = useState((presetStaff ? services.find((s) => canDo(presetStaff, s)) : services[0])?.id || '');
  const raw = services.find((s) => s.id === serviceId);
  // Lavadero: el vehículo y los extras cambian precio y minutos
  const [sizeId, setSizeId] = useState('');
  const [extraIds, setExtraIds] = useState<string[]>([]);
  const [plate, setPlate] = useState('');
  const [model, setModel] = useState('');
  const sizes = raw ? sizesOf(agenda, raw) : [], extras = raw ? extrasOf(agenda, raw) : [];
  const place = isPlaceKind(agenda.kind);
  const service = raw && effService(agenda, raw, { sizeId, extraIds });
  const staffOk = service ? staffAll.filter((s) => canDo(s, service)) : [];
  const [staffId, setStaffId] = useState(presetStaff?.id || '');
  const staff = staffOk.find((s) => s.id === staffId) || staffOk[0];
  const [day, setDay] = useState(initialDay < localNow().dateKey ? localNow().dateKey : initialDay);
  const [start, setStart] = useState<number | null>(preset ? preset.start : null);
  const [custom, setCustom] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  // Cómo llegó (solo para clientes nuevos): de ahí sale "de dónde vienen tus clientes"
  const [channel, setChannel] = useState<BookingChannel | null>(null);
  // Turno fijo: cada cuántas semanas (0 = no se repite) y cuántas veces en total
  const [every, setEvery] = useState(0);
  const [times, setTimes] = useState(8);
  const [busy, setBusy] = useState(false);
  const [ask, askDialog] = useConfirm();

  // Para cargar a mano no se exige anticipación; hoy, solo desde la hora actual
  const now = localNow();
  // Los turnos del día elegido, leídos para ese día: puede estar lejos de lo que muestra la agenda
  const [dayBookings, setDayBookings] = useState<Booking[] | null>(null);
  useEffect(() => {
    let alive = true;
    setDayBookings(null);
    fetchBookingsRange(storeId, day, day).then((l) => alive && setDayBookings(l)).catch(() => alive && setDayBookings([]));
    return () => { alive = false; };
  }, [storeId, day]);
  const slots = service && staff && dayBookings ? freeStarts(agenda, staff, service, day, dayBookings, day === now.dateKey ? now.min : 0) : [];
  const choice = [serviceId, staffId, day, sizeId, extraIds.join()].join('|');
  const lastChoice = useRef(choice);
  useEffect(() => { if (lastChoice.current !== choice) { lastChoice.current = choice; setStart(null); } }, [choice]);
  // "Lo de siempre": se escribe el nombre y se cargan sus datos, su servicio, quién lo atiende y el próximo lugar libre
  const proId = useAgendaPro();
  const perms = useContext(ProPermsCtx);
  const [clients, setClients] = useState<AgendaClient[]>([]);
  const [picked, setPicked] = useState<AgendaClient | null>(null);
  useEffect(() => {
    if (!perms.phones) return;
    if (!proId) return subscribeClients(storeId, setClients, () => setClients([]));
    // El profesional no lee la lista de clientes: se arma con sus propios turnos
    let alive = true;
    const today = localNow().dateKey;
    fetchBookingsRange(storeId, addDays(today, -90), today).then((l) => {
      const by = new Map<string, Booking[]>();
      for (const b of l) { const k = clientKeyOf(b); if (k) by.set(k, [...(by.get(k) || []), b]); }
      if (alive) setClients([...by].flatMap(([key, list]) => { const c = aggregateClient(list, today); return c ? [{ key, ...c } as AgendaClient] : []; }));
    }).catch(() => {});
    return () => { alive = false; };
  }, [storeId, proId, perms.phones]);
  const plain = (t: string) => t.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '').trim();
  const found = picked || plain(name).length < 2 ? [] : clients.filter((c) => c.name && plain(c.name).includes(plain(name))).sort((x, y) => (y.lastVisit || '').localeCompare(x.lastVisit || '')).slice(0, 4);
  const usual = async (c: AgendaClient) => {
    setPicked(c); setName(c.name); setPhone(c.phone || ''); setEmail(c.email || '');
    const sv = services.find((s) => s.id === c.lastServiceId && (!presetStaff || canDo(presetStaff, s)));
    const can = sv ? staffAll.filter((s) => canDo(s, sv)) : [];
    if (!sv || !can.length) return;
    const st = presetStaff || can.find((s) => s.id === c.lastStaffId) || can[0];
    const go = (k: string, t: number | null) => {
      lastChoice.current = [sv.id, st.id, k, '', ''].join('|');
      setServiceId(sv.id); setStaffId(st.id); setSizeId(''); setExtraIds([]); setDay(k); if (t != null) { setStart(t); setCustom(''); }
    };
    if (preset) return go(day, start);
    const list = await fetchBookingsRange(storeId, day, addDays(day, 13)).catch(() => null);
    for (let i = 0; list && i < 14; i++) {
      const k = addDays(day, i), n = localNow();
      const t = freeStarts(agenda, st, sv, k, list, k === n.dateKey ? n.min : 0)[0];
      if (t != null) return go(k, t);
    }
    go(day, null);
  };
  // El rato que se tocó en la planilla y no está entre los horarios sugeridos (ya empezó, o no entra el turno entero)
  useEffect(() => { if (preset && dayBookings && start === preset.start && !slots.includes(start)) { setCustom(hhmm(start)); } }, [dayBookings]);
  const at = custom ? toMin(custom) : start;
  const final = raw && effService(agenda, raw, { sizeId, extraIds, dateKey: day, startMin: at });
  // Ya vino antes: lo eligió de la lista o su WhatsApp es de un cliente conocido
  const pk = phoneKeyOf(phone);
  const card = useLoyaltyCard(storeId, agenda, cardKeyOfPhone(phone));
  const [usePrize, setUsePrize] = useState(true);
  const prize = card?.reward && usePrize && raw && prizeFits(agenda, raw.id) ? card.percent : undefined;
  const known = !!picked || (pk.length >= 6 && clients.some((c) => phoneKeyOf(c.phone) === pk));

  const save = async () => {
    const t = custom ? toMin(custom) : start;
    if (!service || !final || !staff) return toast.error('Elegí servicio y profesional');
    if (t == null) return toast.error('Elegí el horario');
    const who = name.trim() || (agenda.kind === 'lavadero' ? plateOf(plate) : '');
    if (!who) return toast.error('Escribí el nombre del cliente');
    if (email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email.trim())) return toast.error('Revisá el email del cliente');
    if (custom && !fitsAt(agenda, staff, service, day, dayBookings || [], t) && !(await ask({ title: '¿Cargarlo igual?', message: 'Ese horario se superpone con otro turno o está fuera del horario.', confirmLabel: 'Cargarlo igual', cancelLabel: 'Volver' }))) return;
    const car = { plate: plateOf(plate), model: model.trim() };
    const more = { sizeId: final.sizeId || undefined, sizeName: final.sizeName || undefined, extras: final.picked.length ? final.picked : undefined, vehicle: car.plate || car.model ? car : undefined };
    // "Primera vez" solo lo puede saber quien ve todos los clientes (el dueño o la recepción)
    const data = { dateKey: day, startMin: t, service: final, staff, customerName: who, more, customerPhone: phone, customerEmail: email, customerNote: note,
      channel: known ? null : channel, firstTime: !known && !proId && perms.phones && clients.length > 0, prize };
    setBusy(true);
    try {
      if (!every) {
        await createManualBooking(storeId, data);
        toast.success(prize ? `Turno cargado: va ${prizeWord(prize)}` : 'Turno cargado');
        return onClose();
      }
      // Turno fijo: se revisa qué semanas tienen ese horario libre antes de cargar
      const existing = await fetchBookingsRange(storeId, day, addDays(day, every * 7 * (times - 1)));
      const { ok, taken } = seriesDates(data, every, times, existing, agenda);
      if (taken.length && !(await ask({
        title: `¿Cargar ${ok.length} de ${times}?`,
        message: `Ese horario ya está ocupado ${taken.length === 1 ? 'el' : 'los días'} ${taken.map((k) => dayLabel(k, true)).join(', ')}. Se cargan los demás; esos los resolvés a mano.`,
        confirmLabel: `Cargar ${ok.length}`, cancelLabel: 'Volver',
      }))) { setBusy(false); return; }
      await createSeries(storeId, data, ok);
      const dn = DAY_NAMES[weekday(day)].toLowerCase(), dns = /o$/.test(dn) ? `${dn}s` : dn;
      toast.success(`${ok.length} turnos cargados: ${every === 1 ? `todos los ${dns}` : `un ${dn} sí y uno no`} a las ${hhmm(t)}`);
      onClose();
    } catch { toast.error('No se pudo cargar el turno'); setBusy(false); }
  };

  return (
    <Modal title="Nuevo turno" onClose={onClose} footer={<button disabled={busy} onClick={save} className="w-full h-12 rounded-2xl bg-rose-600 text-white font-semibold disabled:opacity-60">{busy ? 'Guardando…' : `Guardar turno${place && final?.price ? ` · ${money(final.price)}` : ''}`}</button>}>
      <div className="space-y-4" data-tour="agenda-new-form">
        <div>
          <div className="grid sm:grid-cols-2 gap-3">
            <label><span className={label}>Cliente</span><input className={input} value={name} onChange={(e) => { setName(e.target.value); setPicked(null); }} placeholder="Nombre" autoComplete="off" /></label>
            <label><span className={label}>WhatsApp (opcional)</span><input className={input} value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="11 5555-5555" /></label>
          </div>
          {found.length > 0 && (
            <div className="mt-2 rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
              {found.map((c) => (
                <button key={c.key} onClick={() => usual(c)} className="w-full min-h-[44px] px-3.5 py-2 text-left hover:bg-rose-50 flex items-center gap-3">
                  <span className="flex-1 min-w-0"><span className="block text-medio font-semibold text-slate-900 truncate">{c.name}</span><span className="block text-chico text-slate-500 truncate">{[c.lastService, c.lastStaffName].filter(Boolean).join(' · ') || c.phone}</span></span>
                  <span className="text-cuerpo font-semibold text-rose-700 shrink-0">Lo de siempre</span>
                </button>
              ))}
            </div>
          )}
          {!picked && <SameClientHint clients={clients} name={name} phone={phone} onUse={(c) => { setPicked(c); setName(c.name); setPhone(c.phone || ''); setEmail(c.email || ''); }} />}
          {picked && noShowsOf(picked) >= 2 && <p className="mt-2 rounded-xl bg-amber-50 text-amber-900 text-cuerpo px-3.5 py-2.5">{picked.name.split(' ')[0]} faltó {noShowsOf(picked)} veces. Conviene confirmarle el turno el día antes.</p>}
        </div>
        {!known && agenda.kind !== 'lavadero' && (
          <div className="anim-rise">
            <span className={label}>¿Cómo llegó? <span className="text-slate-400">(opcional, para saber de dónde vienen tus clientes)</span></span>
            <div className="flex flex-wrap gap-1.5">
              {MANUAL_CHANNELS.map((c) => (
                <button key={c} type="button" aria-pressed={channel === c} onClick={() => setChannel(channel === c ? null : c)}
                  className={`ag-press h-9 px-3.5 rounded-full text-cuerpo font-semibold border ${channel === c ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>{CHANNEL_LABEL[c]}</button>
              ))}
            </div>
          </div>
        )}
        <div>
          <span className={label}>Servicio</span>
          <select className={input} value={serviceId} onChange={(e) => { setServiceId(e.target.value); setExtraIds([]); }}>
            {services.map((s) => <option key={s.id} value={s.id}>{s.name}{sizesOf(agenda, s).length ? '' : ` · ${s.durationMin} min${s.price ? ` · ${money(s.price)}` : ''}`}</option>)}
          </select>
        </div>
        {sizes.length > 0 && (
          <div>
            <span className={label}>Vehículo</span>
            <div className="flex flex-wrap gap-2">
              {sizes.map((z) => <button key={z.id} aria-pressed={service?.sizeId === z.id} onClick={() => setSizeId(z.id)} className={`ag-press h-9 px-3.5 rounded-full text-cuerpo font-semibold border ${service?.sizeId === z.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>{z.name} · {money(raw!.sizes![z.id].price)}</button>)}
            </div>
          </div>
        )}
        {extras.length > 0 && (
          <div>
            <span className={label}>Extras</span>
            <div className="flex flex-wrap gap-2">
              {extras.map((x) => { const on = extraIds.includes(x.id); return <button key={x.id} aria-pressed={on} onClick={() => setExtraIds(on ? extraIds.filter((i) => i !== x.id) : [...extraIds, x.id])} className={`ag-press h-9 px-3.5 rounded-full text-cuerpo font-semibold border ${on ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>{x.name}{x.price ? ` +${money(x.price)}` : ''}</button>; })}
            </div>
          </div>
        )}
        {agenda.kind === 'lavadero' && (
          <div className="grid grid-cols-2 gap-3">
            <div><span className={label}>Patente (opcional)</span><input aria-label="Patente" className={`${input} uppercase`} value={plate} onChange={(e) => setPlate(e.target.value)} placeholder="AB 123 CD" autoComplete="off" /></div>
            <div><span className={label}>Marca y modelo</span><input aria-label="Marca y modelo" className={input} value={model} onChange={(e) => setModel(e.target.value)} placeholder="Gol gris" /></div>
          </div>
        )}
        {staffOk.length > 1 && (
          <div>
            <span className={label}>{cap1(AGENDA_WORDS[detectAgendaKind(agenda)].staffUno)}</span>
            <div className="flex flex-wrap gap-2">
              {staffOk.map((s) => (
                <button key={s.id} onClick={() => setStaffId(s.id)} className={`h-9 px-3.5 rounded-full text-cuerpo font-semibold border ${staff?.id === s.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>{s.name}</button>
              ))}
            </div>
          </div>
        )}
        {card && raw && <PrizeOffer card={card} fits={prizeFits(agenda, raw.id)} price={Number(final?.price) || 0} serviceName={raw.name} on={usePrize} onChange={setUsePrize} />}
        <div>
          <span className={label}>Día</span>
          <DayPicker value={day} onChange={setDay} days={Math.max(30, agenda.maxDaysAhead)} />
        </div>
        <div>
          <span className={label}>Horario libre</span>
          {!dayBookings ? (
            <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">{Array.from({ length: 8 }, (_, i) => <span key={i} className="h-10 rounded-lg ag-skel" />)}</div>
          ) : slots.length ? (
            <div key={`${serviceId}-${staff?.id}-${day}`} className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
              {slots.map((t, i) => (
                <button key={t} style={{ '--i': i } as React.CSSProperties} onClick={() => { setStart(t); setCustom(''); }} className={`ag-item ag-press transition-colors h-10 rounded-lg text-cuerpo font-semibold tabular-nums border ${start === t && !custom ? 'bg-rose-600 border-rose-600 text-white' : 'bg-white border-slate-200 text-slate-700'}`}>{hhmm(t)}</button>
              ))}
            </div>
          ) : <p className="text-cuerpo text-slate-400">No quedan horarios libres ese día.</p>}
          <div className="mt-2 flex items-center gap-2 text-chico text-slate-500">
            Otro horario:
            <input type="time" value={custom} onChange={(e) => setCustom(e.target.value)} className="h-9 px-2 rounded-lg border border-slate-200 text-medio" />
          </div>
        </div>
        <div><span className={label}>Email (opcional: le llega la confirmación y el recordatorio)</span><input className={input} value={email} onChange={(e) => setEmail(e.target.value)} type="email" inputMode="email" autoComplete="off" placeholder="cliente@gmail.com" /></div>
        <div><span className={label}>Nota (opcional)</span><input className={input} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej.: es la primera vez que viene" /></div>
        <div>
          <span className={label}>Repetir</span>
          <div className="flex flex-wrap gap-1.5">
            {([[0, 'No se repite'], [1, 'Cada semana'], [2, 'Cada 2 semanas']] as const).map(([v, t]) => (
              <button key={v} onClick={() => setEvery(v)} className={`ag-press h-9 px-3.5 rounded-full text-cuerpo font-semibold border ${every === v ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>{t}</button>
            ))}
          </div>
          {every > 0 && (
            <div className="mt-2 anim-rise flex items-center gap-2 text-cuerpo text-slate-600 flex-wrap">
              Turno fijo, {DAY_NAMES[weekday(day)].toLowerCase()} {custom || (start != null ? hhmm(start) : '…')} hs,
              <select className="h-9 px-2 rounded-lg border border-slate-200 bg-white text-cuerpo" value={times} onChange={(e) => setTimes(Number(e.target.value))}>
                {[4, 8, 12, 16, 26, ...(agenda.kind === 'deportes' ? [52] : [])].map((n) => <option key={n} value={n}>{n} veces</option>)}
              </select>
              <span className="text-slate-400">(hasta {dayLabel(addDays(day, every * 7 * (times - 1)), true)})</span>
            </div>
          )}
        </div>
      </div>
      {askDialog}
    </Modal>
  );
}

function NewBlock({ storeId, agenda, initialDay, onClose }: { storeId: string; agenda: AgendaConfig; initialDay: string; onClose: () => void }) {
  const [ask, askDialog] = useConfirm();
  const proId = useAgendaPro();
  const staff = agenda.staff.filter((s) => s.active !== false);
  // El profesional bloquea solo su horario; todo el local, solo el dueño
  const [staffId, setStaffId] = useState(proId || 'ALL');
  const [day, setDay] = useState(initialDay < localNow().dateKey ? localNow().dateKey : initialDay);
  const [allDay, setAllDay] = useState(false);
  // Vacaciones o días libres: un bloqueo de día entero desde `day` hasta `untilDay`
  const [several, setSeveral] = useState(false);
  const [untilDay, setUntilDay] = useState(addDays(initialDay < localNow().dateKey ? localNow().dateKey : initialDay, 6));
  const [from, setFrom] = useState('13:00');
  const [to, setTo] = useState('14:00');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const saveSeveral = async () => {
    if (untilDay < day) return toast.error('El último día tiene que ser después del primero');
    setBusy(true);
    const inside = (await fetchBookingsRange(storeId, day, untilDay).catch(() => [] as Booking[]))
      .filter((x) => x.kind === 'booking' && occupies(x) && x.status !== 'DONE' && (staffId === 'ALL' || x.staffId === staffId));
    if (inside.length && !(await ask({
      title: inside.length === 1 ? 'Hay 1 turno en esos días' : `Hay ${inside.length} turnos en esos días`,
      message: `${inside.slice(0, 4).map((x) => `${dayLabel(x.dateKey, true)} ${hhmm(x.startMin)} ${x.customerName || ''}`.trim()).join(', ')}${inside.length > 4 ? '…' : ''}. El bloqueo no los cancela: reprogramalos o avisales.`,
      confirmLabel: 'Bloquear igual', cancelLabel: 'Volver',
    }))) { setBusy(false); return; }
    try {
      const n = await createDaysOff(storeId, { fromKey: day, toKey: untilDay, staffId, staffName: staff.find((x) => x.id === staffId)?.name, reason: reason || 'Vacaciones' });
      toast.success(n === 1 ? 'Día bloqueado' : `${n} días bloqueados`);
      onClose();
    } catch { toast.error('No se pudo bloquear'); setBusy(false); }
  };
  const save = async () => {
    if (several) return saveSeveral();
    const s = allDay ? 0 : toMin(from), e = allDay ? 24 * 60 : toMin(to);
    if (e <= s) return toast.error('La hora de fin tiene que ser después del inicio');
    setBusy(true);
    // Los turnos que ya están en ese horario no se cancelan solos: se avisa para que el dueño los resuelva
    const inside = (await fetchBookingsRange(storeId, day, day).catch(() => [] as Booking[]))
      .filter((x) => x.kind === 'booking' && occupies(x) && x.status !== 'DONE' && (staffId === 'ALL' || x.staffId === staffId) && x.startMin < e && s < x.endMin);
    if (inside.length && !(await ask({
      title: inside.length === 1 ? 'Hay 1 turno en ese horario' : `Hay ${inside.length} turnos en ese horario`,
      message: `${inside.slice(0, 4).map((x) => `${hhmm(x.startMin)} ${x.customerName || ''}`.trim()).join(', ')}${inside.length > 4 ? '…' : ''}. El bloqueo no los cancela: reprogramalos o avisales.`,
      confirmLabel: 'Bloquear igual', cancelLabel: 'Volver',
    }))) { setBusy(false); return; }
    try {
      await createBlock(storeId, { dateKey: day, startMin: s, endMin: e, staffId, staffName: staff.find((x) => x.id === staffId)?.name, reason });
      toast.success('Horario bloqueado');
      onClose();
    } catch { toast.error('No se pudo bloquear'); setBusy(false); }
  };
  return (
    <Modal title="Bloquear horario" onClose={onClose} footer={<button disabled={busy} onClick={save} className="w-full h-12 rounded-2xl bg-slate-900 text-white font-semibold disabled:opacity-60">Bloquear</button>}>
      <div className="space-y-4">
        <p className="text-cuerpo text-slate-500">Nadie va a poder reservar en ese horario (almuerzo, trámite, día libre).</p>
        {!proId && <div>
          <span className={label}>Quién</span>
          <div className="flex flex-wrap gap-2">
            {[{ id: 'ALL', name: 'Todo el local' }, ...staff].map((s) => (
              <button key={s.id} onClick={() => setStaffId(s.id)} className={`h-9 px-3.5 rounded-full text-cuerpo font-semibold border ${staffId === s.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}>{s.name}</button>
            ))}
          </div>
        </div>}
        <div className="inline-flex p-1 rounded-xl bg-slate-100">
          {([[false, 'Un día'], [true, 'Varios días (vacaciones)']] as const).map(([v, t]) => (
            <button key={String(v)} onClick={() => setSeveral(v)} className={`ag-press h-8 px-3 rounded-lg text-cuerpo font-semibold ${several === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>{t}</button>
          ))}
        </div>
        <div><span className={label}>{several ? 'Desde' : 'Día'}</span><DayPicker value={day} onChange={(k) => { setDay(k); if (untilDay < k) setUntilDay(k); }} days={90} /></div>
        {several && <div><span className={label}>Hasta (inclusive)</span><DayPicker value={untilDay} onChange={setUntilDay} days={120} /></div>}
        {!several && <label className="flex items-center gap-2 text-medio text-slate-700"><input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} className="w-4 h-4 accent-rose-600" /> Todo el día</label>}
        {!allDay && !several && (
          <div className="flex items-center gap-2 text-cuerpo text-slate-500">
            De <input type="time" value={from} onChange={(e) => setFrom(e.target.value)} className="h-10 px-2 rounded-lg border border-slate-200 text-medio" />
            a <input type="time" value={to} onChange={(e) => setTo(e.target.value)} className="h-10 px-2 rounded-lg border border-slate-200 text-medio" />
          </div>
        )}
        <div><span className={label}>Motivo (opcional)</span><input className={input} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Almuerzo" /></div>
      </div>
      {askDialog}
    </Modal>
  );
}

// ─── Herramientas del profesional (su link, su horario, sus números) ─────────

function ProTools({ storeId, staff, slug, mobile }: { storeId: string; staff: AgendaStaff; slug?: string; mobile: boolean }) {
  const perms = useContext(ProPermsCtx);
  const agendaOnly = usePlanStore((s) => isAgendaOnly(s.features));
  const [open, setOpen] = useState<null | 'hours' | 'numbers' | 'cash'>(null);
  const link = staffBookingLink(publicStoreUrl(slug, agendaOnly ? '' : 'turnos'), staff.id);
  const share = async () => {
    if (!link) return toast.error('El local todavía no publicó su página de turnos');
    const text = `Reservá tu turno conmigo:`;
    try {
      if (navigator.share) await navigator.share({ title: staff.name, text, url: link });
      else { await navigator.clipboard.writeText(`${text} ${link}`); toast.success('Link copiado: pegalo en tu Instagram o WhatsApp'); }
    } catch (err: any) { if (err?.name !== 'AbortError') toast.error('No se pudo compartir'); }
  };
  const chip = 'ag-press h-9 px-3.5 rounded-full bg-white border border-slate-200 text-cuerpo font-semibold text-slate-700 flex items-center gap-1.5 shrink-0';
  return (
    <div className={`${mobile ? 'px-4 pt-4' : 'px-6 pt-4 ancho-pagina mx-auto'} flex gap-2 overflow-x-auto no-scrollbar`}>
      <button onClick={() => setOpen('cash')} className={chip}><Banknote className="w-4 h-4 text-rose-600" /> Cerrar mi caja</button>
      <button onClick={share} className={chip}><Share2 className="w-4 h-4 text-rose-600" /> Mi link de reservas</button>
      {perms.hours && <button onClick={() => setOpen('hours')} className={chip}><Clock className="w-4 h-4 text-rose-600" /> Mi horario</button>}
      {perms.earnings && <button onClick={() => setOpen('numbers')} className={chip}><Wallet className="w-4 h-4 text-rose-600" /> Mis números</button>}
      {open === 'cash' && <MyCashSheet storeId={storeId} staff={staff} showMoney={perms.earnings} onClose={() => setOpen(null)} />}
      {open === 'hours' && <MyHoursSheet staff={staff} onClose={() => setOpen(null)} />}
      {open === 'numbers' && <MyNumbersSheet storeId={storeId} staff={staff} onClose={() => setOpen(null)} />}
    </div>
  );
}

function MyHoursSheet({ staff, onClose }: { staff: AgendaStaff; onClose: () => void }) {
  const [hours, setHours] = useState<DayHours[]>(() => staff.hours || []);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await saveMyHours(hours);
      toast.success('Horario guardado: tus clientes ya reservan con este horario');
      onClose();
    } catch (e: any) { toast.error(e?.message || 'No se pudo guardar'); setBusy(false); }
  };
  return (
    <Modal title="Mi horario" onClose={onClose} footer={<button disabled={busy} onClick={save} className="w-full h-12 rounded-2xl bg-rose-600 text-white font-semibold disabled:opacity-60">{busy ? 'Guardando…' : 'Guardar mi horario'}</button>}>
      <p className="text-cuerpo text-slate-500 mb-3">Los días y horas en que atendés. Para un día suelto o vacaciones, usá <b>Bloquear</b>.</p>
      <HoursEditor hours={hours} onChange={setHours} />
    </Modal>
  );
}

function MyNumbersSheet({ storeId, staff, onClose }: { storeId: string; staff: AgendaStaff; onClose: () => void }) {
  const today = localNow().dateKey;
  const monday = addDays(today, -((weekday(today) + 6) % 7));
  const monthFrom = `${today.slice(0, 7)}-01`;
  const [list, setList] = useState<Booking[] | null>(null);
  const [priv, setPriv] = useState<StaffPrivate>({});
  const pay = priv.pay || null, goal = Number(priv.goal) || 0;
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => subscribeStaffPrivate(storeId, staff.id, (m) => setPriv(m[staff.id] || {})), [storeId, staff.id]);
  const saveGoal = async () => {
    const n = Number(editing) || 0;
    setBusy(true);
    try { await saveMyGoal(n); setPriv((p) => ({ ...p, goal: n })); setEditing(null); toast.success(n ? 'Meta guardada' : 'Meta quitada'); } catch (e: any) { toast.error(e?.message || 'No se pudo guardar'); } finally { setBusy(false); }
  };
  const month = list ? payoutFor(pay, list, monthFrom, today) : null;
  const got = month ? (pay ? month.toStaff : month.revenue) : 0;
  const lastDay = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate();
  const daysLeft = lastDay - Number(today.slice(8));
  useEffect(() => {
    const from = monday < monthFrom ? monday : monthFrom;
    fetchBookingsRange(storeId, from, today).then((l) => setList(l.filter((b) => b.staffId === staff.id))).catch(() => setList([]));
  }, [storeId, staff.id, today]);
  const rows: [string, string][] = [['Esta semana', monday], ['Este mes', monthFrom]];
  return (
    <Modal title="Mis números" onClose={onClose}>
      {!list ? <p className="text-cuerpo text-slate-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Cargando…</p> : (
        <div className="space-y-3">
          <div className="pb-2">
            {editing !== null ? (
              <div className="flex items-end gap-2">
                <label className="flex-1"><span className={label}>¿Cuánto querés juntar este mes?</span><input autoFocus className={input} inputMode="numeric" value={editing ? Number(editing).toLocaleString('es-AR') : ''} onChange={(e) => setEditing(e.target.value.replace(/\D/g, '').slice(0, 9))} placeholder="$" /></label>
                <button disabled={busy} onClick={saveGoal} className="ag-press h-11 px-4 rounded-xl bg-rose-600 text-white text-cuerpo font-semibold disabled:opacity-60">Guardar</button>
              </div>
            ) : goal ? (<>
              <div className="flex items-baseline justify-between gap-3"><p className="text-medio text-slate-600">Tu meta del mes</p><button onClick={() => setEditing(String(goal))} className="h-11 text-cuerpo font-semibold text-rose-700">Cambiar</button></div>
              <p className="text-titulo font-bold text-slate-900 tabular-nums">{money(got)} <span className="text-medio font-medium text-slate-500">de {money(goal)}</span></p>
              <div role="progressbar" aria-label="Meta del mes" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round((got / goal) * 100))} className="mt-2 h-3 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-emerald-600" style={{ width: `${Math.min(100, (got / goal) * 100)}%` }} /></div>
              <p className="mt-2 text-cuerpo text-slate-600">{got >= goal ? '¡Llegaste a tu meta!' : daysLeft ? `Te faltan ${money(goal - got)} y quedan ${daysLeft} día${daysLeft === 1 ? '' : 's'}.` : `Te faltan ${money(goal - got)} y hoy termina el mes.`}</p>
            </>) : <button onClick={() => setEditing('')} className="ag-press w-full h-12 rounded-xl bg-rose-50 text-rose-700 text-medio font-semibold">Ponerme una meta para este mes</button>}
          </div>
          {rows.map(([t, from]) => {
            const p = payoutFor(pay, list, from, today);
            return (
              <div key={t} className="rounded-2xl bg-slate-50 p-4">
                <p className="text-chico font-semibold text-slate-500 uppercase tracking-wide">{t}</p>
                <p className="mt-1 text-medio text-slate-700">{p.count} turno{p.count === 1 ? '' : 's'} atendido{p.count === 1 ? '' : 's'} · {money(p.revenue)}</p>
                {pay?.mode === 'commission' && <p className="mt-1 text-grande font-bold text-emerald-700">Te toca {money(p.toStaff)} <span className="text-chico font-medium text-slate-500">({pay.pct}%)</span></p>}
                {pay?.mode === 'chair' && <p className="mt-1 text-medio text-slate-700">Alquiler del sillón: <b>{money(p.rent)}</b> · te queda <b className="text-emerald-700">{money(p.toStaff)}</b></p>}
                {p.tips > 0 && <p className="mt-1 text-medio text-slate-700">Propinas: <b className="text-emerald-700">{money(p.tips)}</b>{p.tipsHeld > 0 ? ` · ${money(p.tipsHeld)} te las da el local` : ''}</p>}
              </div>
            );
          })}
          {!pay && <p className="text-chico text-slate-400">El local todavía no cargó cómo cobrás (comisión o alquiler): por ahora ves lo que atendiste.</p>}
          <p className="text-chico text-slate-400">Cuentan los turnos marcados como atendidos o cobrados, hasta hoy.</p>
        </div>
      )}
    </Modal>
  );
}

// ─── Configuración ─────────────────────────────────────────

function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${on ? 'bg-rose-600' : 'bg-slate-300'}`}>
      <span className={`absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform duration-200 ease-out ${on ? 'translate-x-5' : 'translate-x-0'}`} />
    </button>
  );
}

function Card({ icon: Icon, title, hint, children, action, tour }: { icon: any; title: string; hint?: string; children: React.ReactNode; action?: React.ReactNode; tour?: string }) {
  return (
    <section data-tour={tour} className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5">
      <div className="flex items-start gap-3 mb-3">
        <span className="w-9 h-9 rounded-xl bg-rose-50 flex items-center justify-center shrink-0"><Icon className="w-[18px] h-[18px] text-rose-600" /></span>
        <div className="flex-1 min-w-0">
          <p className="text-medio font-bold text-slate-900">{title}</p>
          {hint && <p className="text-chico text-slate-500">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

const DURATIONS = [10, 15, 20, 30, 40, 45, 60, 75, 90, 120, 150, 180, 240];

type PageData = Pick<StoreConfig, 'businessName' | 'subdomain' | 'whatsappNumber'>;

const slugOf = (text: string) => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

/**
 * Nombre, dirección web y WhatsApp de la página donde reservan los clientes. Sin tienda
 * todavía, la crea (es lo primero que ve un comercio del plan Agenda); con `embedded`
 * edita esos datos dentro de Configurar.
 */
function PageSetup({ mobile, agendaOnly, storeId, initial, publicUrl, onSave, embedded }: {
  mobile: boolean; agendaOnly: boolean; storeId?: string; initial?: Partial<PageData>; publicUrl?: string | null;
  onSave: (storeId: string, page: PageData) => Promise<void>; embedded?: boolean;
}) {
  const [name, setName] = useState(initial?.businessName || localStorage.getItem('gd_store_name') || '');
  const [slug, setSlug] = useState(initial?.subdomain || '');
  const [slugTouched, setSlugTouched] = useState(!!initial?.subdomain);
  const [wa, setWa] = useState(initial?.whatsappNumber || '');
  const [slugState, setSlugState] = useState<'idle' | 'checking' | 'ok' | 'taken'>('idle');
  const [saving, setSaving] = useState(false);
  const [ask, askDialog] = useConfirm();
  // Cambiar la dirección deja sin andar el link que ya circula: se puede, pero avisando (ver submit)
  const savedSlug = initial?.subdomain || '';
  const slugChanged = slug !== savedSlug;
  const savedWa = (initial?.whatsappNumber || '').replace(/\D/g, '');
  const dirty = !embedded || name !== (initial?.businessName || '') || wa !== (initial?.whatsappNumber || '') || slugChanged;

  useEffect(() => { if (!slugTouched) setSlug(slugOf(name)); }, [name, slugTouched]);
  useEffect(() => {
    if (!slugChanged || slug.length < 3) { setSlugState('idle'); return; }
    setSlugState('checking');
    const t = setTimeout(() => {
      isSubdomainAvailable(slug, storeId || '').then((ok) => setSlugState(ok ? 'ok' : 'taken')).catch(() => setSlugState('idle'));
    }, 450);
    return () => clearTimeout(t);
  }, [slug, slugChanged, storeId]);

  const submit = async () => {
    const businessName = name.trim();
    const whatsappNumber = wa.replace(/\D/g, '');
    if (businessName.length < 2) return toast.error('Poné el nombre de tu negocio');
    if (slugChanged && !/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(slug)) return toast.error('La dirección va de 3 a 40 letras, números o guiones');
    if (slugChanged && slugState === 'taken') return toast.error('Esa dirección ya la usa otro comercio. Elegí otra.');
    if (whatsappNumber.length < 8 && !(embedded && whatsappNumber === savedWa)) return toast.error('Poné tu WhatsApp con código de área (ej. 3815551234)');
    if (savedSlug && slugChanged && !(await ask({
      title: '¿Cambiar el link de tu página?',
      message: `El nuevo va a ser ${storeHost(slug)}/${slug}. El anterior (${storeHost(savedSlug)}/${savedSlug}) deja de funcionar: vas a tener que actualizarlo en Instagram, en los QR y donde lo hayas compartido.`,
      confirmLabel: 'Cambiar link', cancelLabel: 'Volver', danger: true,
    }))) return;
    setSaving(true);
    try {
      const id = storeId || await resolveStoreId();
      if (slugChanged && !(await isSubdomainAvailable(slug, id))) {
        setSlugState('taken');
        toast.error('Esa dirección ya la usa otro comercio. Elegí otra.');
        return;
      }
      await onSave(id, { businessName, subdomain: slug, whatsappNumber });
      toast.success(embedded ? 'Datos guardados' : 'Listo: ahora cargá tus servicios y horarios');
    } catch (err) {
      console.error(err);
      toast.error('No se pudo guardar. Revisá la conexión y probá de nuevo.');
    } finally { setSaving(false); }
  };

  const copyLink = async () => {
    if (!publicUrl || demoShareInstead(storeId || null, 'turnos')) return;
    try { await navigator.clipboard.writeText(publicUrl); toast.success('Link copiado'); }
    catch { toast.error('No se pudo copiar: mantené apretado el link y copialo'); }
  };

  const fields = (
    <div className="space-y-3">
      <div>
        <label className={label}>Nombre del negocio</label>
        <input className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej.: Estudio Norte" />
      </div>
      <div>
        <label className={label}>Dirección de tu página</label>
        <div className="flex items-center h-11 rounded-xl border border-slate-200 overflow-hidden bg-slate-50 focus-within:border-rose-500 focus-within:bg-white">
          <span className="pl-3 text-cuerpo text-slate-400 shrink-0">{storeHost(slug)}/</span>
          <input className="flex-1 min-w-0 h-full pr-3 bg-transparent text-medio outline-none" value={slug} aria-label="Dirección de tu página"
            onChange={(e) => { setSlugTouched(true); setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 40)); }} placeholder="estudio-norte" />
        </div>
        {slugChanged && slug.length >= 3 && slugState !== 'idle' && (
          <p className={`mt-1.5 text-chico font-medium flex items-center gap-1.5 ${slugState === 'ok' ? 'text-emerald-600' : slugState === 'taken' ? 'text-red-600' : 'text-slate-400'}`}>
            {slugState === 'checking' && <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Verificando…</>}
            {slugState === 'ok' && <><Check className="w-3.5 h-3.5" /> Disponible</>}
            {slugState === 'taken' && <><X className="w-3.5 h-3.5" /> Ya la usa otro comercio</>}
          </p>
        )}
      </div>
      <div>
        <label className={label}>WhatsApp para tus clientes</label>
        <input className={input} value={wa} onChange={(e) => setWa(e.target.value)} inputMode="tel" placeholder="Ej.: 3815551234" />
      </div>
    </div>
  );

  if (embedded) {
    return (
      <Card tour="agenda-cfg-page" icon={Globe} title="Tu página de turnos" hint="Nombre, link y WhatsApp: cómo te encuentran tus clientes para reservar."
        action={dirty ? <button onClick={submit} disabled={saving} className="h-9 px-3 rounded-xl bg-rose-600 text-white text-cuerpo font-semibold disabled:opacity-60">{saving ? 'Guardando…' : 'Guardar'}</button> : undefined}>
        {publicUrl && (
          <div className="mb-3 flex items-center gap-2 rounded-xl bg-rose-50 p-2 pl-3">
            <span className="flex-1 min-w-0 truncate text-cuerpo font-semibold text-rose-800 select-all">{publicUrl.replace(/^https:\/\//, '')}</span>
            <button onClick={copyLink} className="ag-press h-9 px-3 rounded-lg bg-rose-600 text-white text-cuerpo font-semibold flex items-center gap-1.5 shrink-0"><Copy className="w-4 h-4" /> Copiar link</button>
          </div>
        )}
        {fields}
        {askDialog}
        {!agendaOnly && <p className="mt-2 text-chico text-slate-500">Es la misma página que tu tienda online: lo que cambies acá cambia también ahí.</p>}
      </Card>
    );
  }

  return (
    <div className={mobile ? 'px-4 py-5' : 'p-6 max-w-xl w-full mx-auto'}>
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5">
        <span className="w-12 h-12 rounded-2xl bg-rose-50 flex items-center justify-center"><CalendarDays className="w-6 h-6 text-rose-600" /></span>
        <h2 className="mt-3 text-grande font-bold text-slate-900">Armá tu página de turnos</h2>
        <p className="mt-1 mb-4 text-cuerpo text-slate-500 leading-relaxed">
          {agendaOnly
            ? 'Es el link que les pasás a tus clientes para que reserven solos. Después cargás tus servicios, tu equipo y los horarios.'
            : 'Tus clientes reservan desde tu tienda online. Si todavía no la armaste, empezá por estos datos; el resto lo completás en Tienda online.'}
        </p>
        {fields}
        <button onClick={submit} disabled={saving} className="mt-5 w-full h-12 rounded-xl bg-rose-600 text-white text-medio font-semibold disabled:opacity-60 active:scale-[0.99]">
          {saving ? 'Creando…' : 'Crear mi página'}
        </button>
      </section>
    </div>
  );
}

/** Secciones de Configurar: cada una entra en la pantalla, en vez de una sola página larguísima */
const CONFIG_SECTIONS = [
  { id: 'servicios', label: 'Servicios y precios', icon: ClipboardList },
  { id: 'equipo', label: 'Equipo', icon: Users },
  { id: 'reservas', label: 'Reservas y señas', icon: SlidersHorizontal },
  { id: 'avisos', label: 'Avisos a clientes', icon: BellRing },
  { id: 'pagina', label: 'Mi página y link', icon: Globe },
] as const;
type ConfigSection = typeof CONFIG_SECTIONS[number]['id'];
const capital = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

/** Alta de un barbero, profesional, cancha…: solo el nombre y si va a manejar su agenda. Se guarda en el momento. */
function AddStaff({ uno, withAccess, hours, busy, onClose, onAdd }: { uno: string; withAccess: boolean; hours: DayHours[]; busy: boolean; onClose: () => void; onAdd: (name: string, access: boolean) => void }) {
  const [name, setName] = useState('');
  const [access, setAccess] = useState(withAccess);
  const submit = () => { if (name.trim()) onAdd(name.trim(), withAccess && access); else toast.error('Escribí el nombre'); };
  return (
    <Modal title={`Agregar ${uno}`} onClose={onClose} footer={<button disabled={busy} onClick={submit} className="w-full h-12 rounded-2xl bg-rose-600 text-white font-semibold disabled:opacity-60">{busy ? 'Guardando…' : 'Agregar'}</button>}>
      <div className="space-y-4">
        <div><span className={label}>Nombre</span>
          <input autoFocus className={input} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') submit(); }} placeholder={withAccess ? 'Ej.: Lucas' : `Ej.: ${capital(uno)} 1`} /></div>
        {withAccess && (
          <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3 cursor-pointer">
            <input type="checkbox" className="mt-0.5 w-5 h-5 accent-rose-600" checked={access} onChange={(e) => setAccess(e.target.checked)} />
            <span><span className="block text-medio font-semibold text-slate-900">Que maneje su propia agenda</span>
              <span className="block text-chico text-slate-500">Entra desde su celular y ve solo sus turnos. En el próximo paso le ponés una clave.</span></span>
          </label>
        )}
        <p className="text-chico text-slate-500">Horario para empezar: {hoursSummary(hours)}. Lo cambiás después con “Editar y horarios”.</p>
      </div>
    </Modal>
  );
}

function ConfigView({ businessName, slug, whatsapp, section, words, storeId, agenda, storeHours, mobile, onSave, publicUrl, agendaOnly, page, look }: { section: ConfigSection; words: AgendaWords; businessName: string; slug?: string; whatsapp?: string; agendaOnly: boolean; storeId: string; agenda: AgendaConfig; storeHours?: DayHours[]; mobile: boolean; onSave: (a: AgendaConfig) => Promise<void>; publicUrl: string | null; page?: React.ReactNode; look?: React.ReactNode }) {
  const consultorioCfg = useBusinessStore((st) => isConsultorio(st.profile));
  const [a, setA] = useState<AgendaConfig>(agenda);
  const draft = a;
  const [saving, setSaving] = useState(false);
  const [starting, setStarting] = useState<'deportes' | 'lavadero' | null>(null);
  const place = isPlaceKind(a.kind);
  const [editingStaff, setEditingStaff] = useState<string | null>(null);
  // Profesionales con usuario propio (ven solo sus turnos desde su celular), cómo cobra cada uno y sus permisos
  const pros = useAgendaPros();
  const [staffPriv, setStaffPriv] = useState<Record<string, StaffPrivate>>({});
  useEffect(() => (IS_DEMO_BUILD ? undefined : subscribeStaffPrivate(storeId, null, setStaffPriv)), [storeId]);
  const navigate = useNavigate();
  const [ask, askDialog] = useConfirm();
  useEffect(() => { setA(agenda); }, [agenda]);
  const dirty = JSON.stringify(a) !== JSON.stringify(agenda);
  const [adding, setAdding] = useState(false);
  const [sheet, setSheet] = useState<null | 'prices' | 'sort' | 'story'>(null);
  const [vacation, setVacation] = useState<AgendaStaff | null>(null);
  const autoNotice = usePlanStore((s) => !!s.features.agenda) && !!a.reminders?.enabled;
  // Foto de quien atiende: se elige, se encuadra y queda guardada en el momento
  const [photo, setPhoto] = useState<{ id: string; file: File } | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  // Recién agregado con "que maneje su propia agenda": se abre solo el paso de la clave
  const [grantFor, setGrantFor] = useState<string | null>(null);
  const isNew = agenda.services.length === 0 || agenda.staff.length === 0;

  const baseHours = (): DayHours[] => (storeHours && storeHours.length === 7 ? storeHours : [0, 1, 2, 3, 4, 5, 6].map((d) => ({ open: d !== 0, from: '09:00', to: '19:00' }))).map((h) => ({ ...h, ranges: dayRanges(h).map((r) => ({ ...r })) }));
  const setService = (id: string, p: Partial<AgendaService>) => setA({ ...a, services: a.services.map((s) => (s.id === id ? { ...s, ...p } : s)) });
  const setStaff = (id: string, p: Partial<AgendaStaff>) => setA({ ...a, staff: a.staff.map((s) => (s.id === id ? { ...s, ...p } : s)) });
  // Arranque rápido: servicios típicos del rubro y, si no hay nadie, el dueño como profesional
  const applyTemplate = (t: AgendaTemplate) => {
    if (isPlaceKind(t.id)) return setStarting(t.id as 'deportes' | 'lavadero');
    const me = (() => {
      try {
        const u = JSON.parse(localStorage.getItem('user') || 'null');
        const n = String(u?.fullName || '').trim().split(' ')[0];
        // El usuario de la caja (ADMIN, Administrador) no es un nombre de persona: mejor "Yo" y que lo cambie
        if (!n || /^admin/i.test(n) || n.toLowerCase() === String(u?.username || '').toLowerCase()) return '';
        return n === n.toUpperCase() ? capital(n.toLowerCase()) : n;
      } catch { return ''; }
    })();
    setA({
      ...a,
      kind: t.id,
      services: t.services.map((x) => ({ ...x, id: newId() })),
      staff: a.staff.length ? a.staff : [{ id: newId(), name: me || 'Yo', color: STAFF_COLORS[0], hours: baseHours(), active: true }],
    });
    toast.success('Listo: revisá las duraciones, poné tus precios y guardá');
  };
  // El rubro con el que se suscribió (landing /peluquerias…), o el consultorio de nutrición, va primero y marcado
  const fromSignup = agendaTemplateForRubro(usePlanStore((s) => s.signupRubro));
  const signupTemplate = useBusinessStore((s) => isConsultorio(s.profile)) ? 'nutricion' : fromSignup;
  const templates = signupTemplate
    ? [...AGENDA_TEMPLATES].sort((x, y) => Number(y.id === signupTemplate) - Number(x.id === signupTemplate))
    : AGENDA_TEMPLATES;
  const missingPrices = a.services.filter((x) => x.active !== false && x.name.trim() && (sizesOf(a, x).length ? sizesOf(a, x).some((z) => !(Number(x.sizes![z.id].price) > 0)) : !(Number(x.price) > 0))).length;

  /** `quick`: guarda en el momento (agregar o quitar a alguien), junto con lo que haya sin guardar */
  const save = async (quick?: AgendaConfig): Promise<boolean> => {
    const a = quick || draft;
    const services = a.services.filter((s) => s.name.trim());
    const staff = a.staff.filter((s) => s.name.trim());
    if (a.enabled && (!services.length || !staff.length)) { toast.error('Para tomar turnos online cargá al menos un servicio y un profesional'); return false; }
    if (!quick && a.enabled && missingPrices && !(await ask({ title: '¿Guardar igual?', message: `${missingPrices === 1 ? 'Un servicio no tiene' : `${missingPrices} servicios no tienen`} precio: tus clientes lo van a ver sin precio.`, confirmLabel: 'Guardar igual', cancelLabel: 'Volver' }))) return false;
    const dep = a.deposit;
    if (dep?.enabled && dep.mode === 'percent' && !(Number(dep.value) >= 1 && Number(dep.value) <= 100)) { toast.error('Elegí el porcentaje de la seña'); return false; }
    if (dep?.enabled && dep.mode === 'fixed' && !(Number(dep.value) >= 1)) { toast.error('Escribí el monto de la seña'); return false; }
    // Profesionales que dejan de atender (o se borran) con turnos por venir: esos turnos siguen en pie
    const gone = agenda.staff.filter((p) => p.active !== false && !staff.some((x) => x.id === p.id && x.active !== false));
    if (gone.length) {
      const today = localNow().dateKey;
      const ids = new Set(gone.map((p) => p.id));
      const future = (await fetchBookingsRange(storeId, today, addDays(today, 180)).catch(() => [] as Booking[]))
        .filter((x) => x.kind === 'booking' && ids.has(x.staffId) && (x.status === 'PENDING' || x.status === 'CONFIRMED' || x.status === 'AWAITING_PAYMENT'));
      if (future.length && !(await ask({
        title: `${gone.map((p) => p.name || 'Sin nombre').join(' y ')} tiene${gone.length > 1 ? 'n' : ''} ${future.length === 1 ? '1 turno' : `${future.length} turnos`} por venir`,
        message: `El primero es ${dayLabel(future[0].dateKey, true).toLowerCase()} ${hhmm(future[0].startMin)} (${future[0].customerName || 'cliente'}). Esos turnos no se cancelan solos: reprogramalos con otra persona o avisales.`,
        confirmLabel: 'Guardar igual', cancelLabel: 'Volver',
      }))) return false;
    }
    setSaving(true);
    try {
      await onSave({ ...a, services: services.map((s) => ({ ...s, name: s.name.trim(), price: Number(s.price) || 0 })), staff: staff.map((s) => ({ ...s, name: s.name.trim() })) });
      toast.success('Agenda guardada');
      return true;
    } catch (err) {
      console.error('[Agenda] No se pudo guardar la configuración', err);
      toast.error(err instanceof StoreOwnedElsewhereError ? err.message : 'No se pudo guardar');
      return false;
    } finally { setSaving(false); }
  };

  const savePhoto = async (id: string, src: string) => {
    setPhoto(null); setUploading(id);
    try {
      const url = await uploadStaffPhoto(storeId, id, src);
      const next = { ...a, staff: a.staff.map((s) => (s.id === id ? { ...s, photoUrl: url } : s)) };
      if (!(await save(next))) setA(next);
    } catch (err) {
      toast.error(err instanceof StoreOwnedElsewhereError ? err.message : 'No se pudo subir la foto. Revisá internet y probá de nuevo.');
    } finally { setUploading(null); }
  };
  const addStaff = async (name: string, access: boolean) => {
    const id = newId();
    const first = a.staff.find((x) => x.name.trim());
    const hours = first && place ? first.hours.map((h) => ({ ...h })) : baseHours();
    if (!(await save({ ...a, staff: [...a.staff, { id, name, color: STAFF_COLORS[a.staff.length % STAFF_COLORS.length], hours, active: true }] }))) return;
    setAdding(false);
    if (access) setGrantFor(id);
  };
  const removeStaff = async (p: AgendaStaff) => {
    if (!(await ask({ title: `¿Quitar a ${p.name || `este ${words.staffUno}`}?`, message: place ? 'Deja de aparecer en tu página. Los turnos que ya tiene no se borran.' : 'Deja de aparecer en tu página. Los turnos que ya tiene no se borran. Si es solo por unos días, mejor tocá “Editar y horarios” y desmarcá “Atiende”.', confirmLabel: 'Quitar', cancelLabel: 'Volver', danger: true }))) return;
    const next = { ...a, staff: a.staff.filter((x) => x.id !== p.id).map((x) => (x.uses ? { ...x, uses: x.uses.filter((u) => u !== p.id) } : x)), services: a.services.map((s) => ({ ...s, staffIds: (s.staffIds || []).filter((x) => x !== p.id) })) };
    if (agenda.staff.some((x) => x.id === p.id)) await save(next); else setA(next);
  };

  return (
    <div className={`${mobile ? 'px-4 py-4 pb-28' : 'p-6 ancho-pagina w-full mx-auto pb-28'} space-y-4`}>
      <nav aria-label="Secciones" data-tour="agenda-secciones" className={mobile ? 'flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4' : 'grid grid-cols-5 gap-2'}>
        {CONFIG_SECTIONS.map(({ id, label: text, icon: Icon }, i) => (
          <button key={id} onClick={() => navigate(`/agenda/${id}`)} aria-current={section === id ? 'page' : undefined}
            className={`ag-press transition-colors shrink-0 min-w-0 rounded-xl border font-semibold flex items-center gap-2.5 ${mobile ? 'h-10 px-3.5 text-cuerpo' : 'h-14 px-4 text-medio'} ${section === id ? 'bg-rose-600 border-rose-600 text-white' : 'bg-white border-slate-200 text-slate-700 hover:border-rose-300'}`}>
            {isNew && i < 2 ? <span className={`w-5 h-5 rounded-full text-chico font-bold flex items-center justify-center shrink-0 ${section === id ? 'bg-white text-rose-700' : 'bg-rose-100 text-rose-700'}`}>{i + 1}</span> : <Icon className="w-5 h-5 shrink-0" />}
            <span className={mobile ? 'truncate' : 'text-left leading-tight line-clamp-2'}>{id === 'equipo' ? capital(words.staff) : text}</span>
          </button>
        ))}
      </nav>
      {section === 'pagina' && (<>
      {page}
      {look}
      <section data-tour="agenda-cfg-online" className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 flex items-center gap-4">
        <div className="flex-1">
          <p className="text-medio font-bold text-slate-900">Tomar turnos online</p>
          <p className="text-chico text-slate-500">
            {a.enabled
              ? `Tus clientes reservan desde ${agendaOnly ? 'tu página' : 'la tienda'}${publicUrl ? ` (${publicUrl})` : ''}.`
              : agendaOnly ? 'Apagado: tu página no toma reservas.' : 'Apagado: la tienda no muestra la reserva de turnos.'}
          </p>
        </div>
        <Toggle on={a.enabled} onChange={(v) => setA({ ...a, enabled: v })} />
      </section>

      {publicUrl && a.enabled && (
        <Card icon={Share2} title="Un link para cada red" hint="Pegá en cada lugar su link: así sabés si tus clientes llegan por Instagram, WhatsApp o Google (lo ves en Clientes).">
          <ChannelLinks publicUrl={publicUrl} storeId={storeId} />
        </Card>
      )}
      {publicUrl && agenda.enabled && !place && (
        <Card icon={Camera} title="Historia para Instagram" hint="Una imagen con tus horarios libres, lista para subir."
          action={<button onClick={() => setSheet('story')} className="ag-press h-11 px-4 rounded-xl bg-rose-600 text-white text-cuerpo font-semibold shrink-0">Armarla</button>}>{null}</Card>
      )}
      <Card tour="agenda-cfg-kind" icon={Globe} title="¿A qué te dedicás?" hint="Adapta los textos y las pantallas. Las canchas y los lavaderos tienen las suyas.">
        <div className="flex flex-wrap gap-1.5">
          {[...AGENDA_TEMPLATES.map((t) => ({ id: t.id as string, label: `${t.emoji} ${t.title}` })), { id: 'otro', label: 'Otro' }].map((o) => {
            const on = (a.kind && AGENDA_TEMPLATES.some((t) => t.id === a.kind) ? a.kind : 'otro') === o.id;
            return (
              <button key={o.id} onClick={() => setA({ ...a, kind: o.id === 'otro' ? undefined : o.id })}
                className={`ag-press transition-colors h-9 px-3.5 rounded-full text-cuerpo font-semibold border ${on ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'}`}>{o.label}</button>
            );
          })}
        </div>
      </Card>

      </>)}

      {section === 'servicios' && (
      <Card tour="agenda-cfg-services" icon={ClipboardList} title="Servicios" hint="Lo que el cliente elige al reservar, con cuánto dura y cuánto sale."
        action={<button onClick={() => setA({ ...a, services: [...a.services, { id: newId(), name: '', durationMin: 30, price: 0, active: true }] })} className="h-9 px-3 rounded-xl bg-rose-50 text-rose-700 text-cuerpo font-semibold flex items-center gap-1"><Plus className="w-4 h-4" /> Agregar</button>}>
        {a.services.length > 1 && (
          <div className="mb-3 flex flex-wrap gap-2">
            <button onClick={() => setSheet('prices')} className="ag-press h-11 px-4 rounded-xl border border-slate-200 text-cuerpo font-semibold text-slate-700">Aumentar precios</button>
            <button onClick={() => setSheet('sort')} className="ag-press h-11 px-4 rounded-xl border border-slate-200 text-cuerpo font-semibold text-slate-700">Cambiar el orden</button>
          </div>
        )}
        {a.services.length === 0 ? (
          <div className="py-1">
            <p className="text-cuerpo text-slate-500 mb-2.5">Empezá con los servicios típicos de tu rubro y después los ajustás:</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {templates.map((t) => (
                <button key={t.id} onClick={() => applyTemplate(t)} className={`ag-press transition-colors h-12 rounded-xl border text-medio font-semibold text-slate-800 flex items-center justify-center gap-2 ${t.id === signupTemplate ? 'border-rose-400 bg-rose-50 ring-2 ring-rose-200' : 'border-slate-200 bg-white hover:border-rose-300 hover:bg-rose-50/50'}`}>
                  <span className="text-grande">{t.emoji}</span> {t.title}
                </button>
              ))}
            </div>
            <p className="text-chico text-slate-400 mt-2.5">¿Otro rubro? Tocá “Agregar” y cargalos a mano.</p>
          </div>
        ) : (
          <div className={mobile ? 'space-y-3' : 'grid grid-cols-1 xl:grid-cols-2 gap-3 items-start'}>
            {missingPrices > 0 && <p className="xl:col-span-2 text-chico font-medium text-amber-700 bg-amber-50 rounded-lg px-3 py-2">Completá los precios: {missingPrices === 1 ? 'falta 1' : `faltan ${missingPrices}`}.</p>}
            {a.services.map((s, i) => (
              <div key={s.id} style={{ '--i': i } as React.CSSProperties} className={`ag-item rounded-xl border border-slate-200 p-3 ${s.active === false ? 'opacity-60' : ''}`}>
                <div className="grid grid-cols-[1fr_auto] gap-2">
                  <input className={input} value={s.name} onChange={(e) => setService(s.id, { name: e.target.value })} placeholder="Nombre del servicio" />
                  <button onClick={async () => { if (await ask({ title: `¿Borrar "${s.name || 'este servicio'}"?`, confirmLabel: 'Borrar', cancelLabel: 'Volver', danger: true })) setA((cur) => ({ ...cur, services: cur.services.filter((x) => x.id !== s.id) })); }} className="w-11 h-11 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center" aria-label="Borrar"><Trash2 className="w-4 h-4 text-slate-500" /></button>
                </div>
                {!sizesOf(a, s).length && <div className="grid grid-cols-2 gap-2 mt-2">
                  <select className={input} value={s.durationMin} onChange={(e) => setService(s.id, { durationMin: Number(e.target.value) })}>
                    {Array.from(new Set([...DURATIONS, s.durationMin])).sort((x, y) => x - y).map((d) => <option key={d} value={d}>{d < 60 ? `${d} min` : `${Math.floor(d / 60)} h${d % 60 ? ` ${d % 60} min` : ''}`}</option>)}
                  </select>
                  <div className="relative"><span className="absolute left-3 inset-y-0 flex items-center text-slate-400">$</span>
                    <input className={`${input} pl-7`} inputMode="numeric" value={s.price || ''} onChange={(e) => setService(s.id, { price: Number(e.target.value.replace(/\D/g, '')) || 0 })} placeholder="Precio (opcional)" /></div>
                </div>}
                {!!a.sizes?.length && <ServiceSizes a={a} service={s} onChange={(p) => setService(s.id, p)} durations={DURATIONS} />}
                {a.kind === 'deportes' && (
                  <label className="mt-2 flex items-center gap-2 text-cuerpo text-slate-600">Juegan
                    <input className={`${input} !w-20`} inputMode="numeric" value={s.players || ''} onChange={(e) => setService(s.id, { players: Math.min(60, Number(e.target.value.replace(/\D/g, '')) || 0) })} aria-label={`Jugadores de ${s.name}`} />
                    personas: el cliente ve cuánto pone cada uno
                  </label>
                )}
                <input className={`${input} mt-2`} value={s.description || ''} onChange={(e) => setService(s.id, { description: e.target.value })} placeholder="Descripción corta (opcional)" />
                {a.staff.length > 1 && (
                  <div className="mt-2">
                    <p className="text-chico text-slate-500 mb-1">{place ? (s.staffIds?.length ? 'Solo en:' : 'En todos. Si es solo en algunos, tocalos:') : s.staffIds?.length ? 'Lo hacen solo:' : 'Lo hacen todos. Si lo hacen solo algunos, tocalos:'}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {a.staff.map((p) => {
                        const on = !!s.staffIds?.includes(p.id);
                        return <button key={p.id} onClick={() => setService(s.id, { staffIds: on ? (s.staffIds || []).filter((x) => x !== p.id) : [...(s.staffIds || []), p.id] })}
                          className={`h-8 px-3 rounded-full text-chico font-semibold border ${on ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'}`}>{p.name || 'Sin nombre'}</button>;
                      })}
                    </div>
                  </div>
                )}
                <label className="mt-2 flex items-center gap-2 text-cuerpo text-slate-600"><input type="checkbox" className="w-4 h-4 accent-rose-600" checked={s.active !== false} onChange={(e) => setService(s.id, { active: e.target.checked })} /> Se puede reservar online</label>
              </div>
            ))}
          </div>
        )}
      </Card>

      )}

      {photo && <ImageCropModal file={photo.file} {...STORE_LOGO} round title="Encuadrar la foto" hint="Que se vea bien la cara: es la que ve el cliente al reservar." onCancel={() => setPhoto(null)} onDone={(src) => savePhoto(photo.id, src)} />}
      {section === 'equipo' && (
      <Card tour="agenda-cfg-staff" icon={Users} title={capital(words.staff)} hint={a.kind === 'deportes' ? 'Cada cancha con sus horarios: se reserva por separado.' : a.kind === 'lavadero' ? 'Cada box es un auto que lavás a la vez. Con dos boxes, dos clientes pueden reservar a la misma hora.' : 'Quiénes atienden. Cada uno tiene sus horarios y puede manejar su agenda desde su celular.'}
        action={<button data-tour="agenda-staff-add" onClick={() => setAdding(true)} className="ag-press h-11 px-4 rounded-xl bg-rose-600 text-white text-medio font-semibold flex items-center gap-1.5 shrink-0"><Plus className="w-4 h-4" /> Agregar {mobile ? '' : words.staffUno}</button>}>
        {a.staff.length === 0 ? (
          <div className="py-6 text-center">
            <Users className="w-9 h-9 text-slate-300 mx-auto" />
            <p className="mt-2 text-medio text-slate-600">Todavía no hay nadie. Si trabajás solo o sola, agregate a vos.</p>
          </div>
        ) : (
          <div className={mobile ? 'space-y-3' : 'grid grid-cols-1 xl:grid-cols-2 gap-3 items-start'}>
            {a.staff.map((p, i) => (
              <div key={p.id} style={{ '--i': i } as React.CSSProperties} className={`ag-item rounded-2xl border border-slate-200 p-4 ${editingStaff === p.id ? 'xl:col-span-2' : ''}`}>
                <div className="flex items-center gap-3">
                  {(() => {
                    const face = p.photoUrl
                      ? <img src={p.photoUrl} alt="" className="w-14 h-14 rounded-full object-cover" style={{ boxShadow: `0 0 0 3px ${p.color}` }} />
                      : <span className="w-14 h-14 rounded-full flex items-center justify-center text-white text-grande font-bold" style={{ background: p.color }}>{(p.name.trim()[0] || '?').toUpperCase()}</span>;
                    if (place || !agenda.staff.some((x) => x.id === p.id)) return <span className="shrink-0">{face}</span>;
                    return (
                      <label className="relative shrink-0 cursor-pointer rounded-full focus-within:ring-2 focus-within:ring-rose-500 focus-within:ring-offset-2" title={p.photoUrl ? 'Cambiar la foto' : 'Poner una foto'}>
                        {face}
                        <span className="absolute -right-1 -bottom-1 w-7 h-7 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-700">{uploading === p.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}</span>
                        <input type="file" accept="image/*" className="sr-only" disabled={!!uploading} aria-label={`${p.photoUrl ? 'Cambiar' : 'Poner'} la foto de ${p.name}`}
                          onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) setPhoto({ id: p.id, file }); }} />
                      </label>
                    );
                  })()}
                  <div className="flex-1 min-w-0">
                    <p className="text-grande font-bold text-slate-900 truncate">{p.name || 'Sin nombre'}</p>
                    <p className="text-cuerpo text-slate-500">{p.active === false ? <b className="text-amber-700">{place ? 'No se puede reservar' : 'No está atendiendo'}</b> : hoursSummary(p.hours)}</p>
                  </div>
                </div>
                {!place && (
                  <ProAccess storeId={storeId} staffId={p.id} staffName={(agenda.staff.find((x) => x.id === p.id)?.name || p.name || '').trim()}
                    saved={agenda.staff.some((x) => x.id === p.id && x.active !== false && !!x.name?.trim())}
                    autoGrant={grantFor === p.id}
                    link={pros.list?.find((x) => x.staffId === p.id)} onChange={() => { setGrantFor(null); pros.reload(); }} />
                )}
                <div className="mt-3 flex gap-2">
                  <button onClick={() => setEditingStaff(editingStaff === p.id ? null : p.id)} aria-expanded={editingStaff === p.id} className="ag-press flex-1 h-10 rounded-xl bg-slate-50 border border-slate-200 text-cuerpo font-semibold text-slate-700 flex items-center justify-center gap-1.5"><Pencil className="w-4 h-4" /> {editingStaff === p.id ? 'Cerrar' : 'Editar y horarios'}</button>
                  {!place && agenda.staff.some((x) => x.id === p.id) && <button onClick={() => setVacation(agenda.staff.find((x) => x.id === p.id)!)} className="ag-press h-10 px-3 rounded-xl border border-slate-200 text-cuerpo font-semibold text-slate-700">Vacaciones</button>}
                  <button onClick={() => removeStaff(p)} disabled={saving} className="ag-press h-10 px-4 rounded-xl border border-slate-200 text-cuerpo font-semibold text-red-600 flex items-center gap-1.5"><Trash2 className="w-4 h-4" /> Quitar</button>
                </div>
                {editingStaff === p.id && (
                  <div className="mt-3 pt-3 border-t border-slate-100 anim-rise">
                    <span className={label}>Nombre</span>
                    <input className={`${input} mb-3`} value={p.name} onChange={(e) => setStaff(p.id, { name: e.target.value })} placeholder="Nombre" />
                    {p.photoUrl && <button onClick={() => setStaff(p.id, { photoUrl: '' })} className="mb-3 text-cuerpo font-semibold text-red-600">Quitar la foto</button>}
                    <span className={label}>Color en la agenda</span>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {STAFF_COLORS.map((c) => <button key={c} onClick={() => setStaff(p.id, { color: c })} className={`w-7 h-7 rounded-full ${p.color === c ? 'ring-2 ring-offset-2 ring-slate-900' : ''}`} style={{ background: c }} aria-label="Color" />)}
                    </div>
                    <span className={label}>{place ? 'Horarios' : 'Días y horarios en que atiende'}</span>
                    <HoursEditor hours={p.hours} late={a.kind === 'deportes'} onChange={(hours) => setStaff(p.id, { hours })} />
                    {a.kind === 'deportes' && <CourtFields a={a} court={p} onChange={(patch) => setStaff(p.id, patch)} />}
                    <label className="mt-2 flex items-center gap-2 text-cuerpo text-slate-600"><input type="checkbox" className="w-4 h-4 accent-rose-600" checked={p.active !== false} onChange={(e) => setStaff(p.id, { active: e.target.checked })} /> {place ? 'Se puede reservar (desmarcalo si está en arreglo)' : 'Atiende (desmarcalo si está de vacaciones)'}</label>
                    {!place && agenda.staff.some((x) => x.id === p.id) && (
                      <StaffExtras storeId={storeId} staffId={p.id} staffName={(p.name || '').trim() || 'este profesional'} storeUrl={publicUrl}
                        priv={staffPriv[p.id]} hasAccess={!!pros.list?.some((x) => x.staffId === p.id && x.isActive)} />
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {a.staff.length > 0 && (
          <>
            <DeskAccess storeId={storeId} links={pros.list || []} onChange={pros.reload} />
            {!place && <button onClick={() => navigate('/agenda/liquidacion')} className="mt-3 ag-press w-full h-11 rounded-xl bg-slate-50 border border-slate-200 text-cuerpo font-semibold text-slate-700 flex items-center justify-center gap-2">
              <Wallet className="w-4 h-4" /> Ver la liquidación de cada uno
            </button>}
          </>
        )}
      </Card>
      )}


      {section === 'servicios' && (a.kind === 'lavadero' || !!a.sizes?.length) && (
        <Card icon={Car} title="Vehículos" hint="El cliente elige el suyo y ve tu precio para ese. Los precios se ponen en cada servicio.">
          <SizesEditor a={a} setA={setA} />
        </Card>
      )}
      {section === 'servicios' && (place || !!a.extras?.length) && (
        <Card icon={Sparkles} title="Extras" hint={a.kind === 'deportes' ? 'Lo que se puede sumar a la reserva. Se agrega al precio.' : 'Lo que se puede sumar al lavado. Se agrega al precio y al tiempo.'}>
          <ExtrasEditor a={a} setA={setA} />
        </Card>
      )}
      {section === 'servicios' && !place && (
        <Card icon={Tags} title="Precio de horas flojas" hint="Bajá el precio solo en los días y horas en que viene poca gente, para llenarlos.">
          <SlowHours storeId={storeId} a={a} setA={setA} />
        </Card>
      )}
      {section === 'servicios' && place && (
        <Card icon={Tags} title="Precios según el día y la hora" hint="Cobrá más cuando todos quieren venir y llená las horas flojas. El cliente ve el precio en cada horario.">
          <RatesEditor a={a} setA={setA} />
        </Card>
      )}

      {section === 'reservas' && (<>
      <Card tour="agenda-cfg-rules" icon={SlidersHorizontal} title="Cómo te reservan" hint="Elegí la forma que más se parece a cómo trabajás.">
        <RulePresets a={a} setA={setA} />
        <p className="mt-6 mb-3 text-medio font-bold text-slate-900">Ajustar a mano</p>
        <div className="grid sm:grid-cols-2 gap-3">
          <div><span className={label}>Horarios que se ofrecen</span>
            <select className={input} value={stepByService(a) ? 'auto' : a.slotStepMin} onChange={(e) => setA(e.target.value === 'auto' ? { ...a, slotMode: 'auto' } : { ...a, slotMode: 'fixed', slotStepMin: Number(e.target.value) })}><option value="auto">Según lo que dura el servicio (recomendado)</option>{[10, 15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>Cada {m} minutos</option>)}</select></div>
          <div><span className={label}>Tiempo libre entre turnos</span>
            <select className={input} value={a.bufferMin} onChange={(e) => setA({ ...a, bufferMin: Number(e.target.value) })}>{[0, 5, 10, 15, 20, 30].map((m) => <option key={m} value={m}>{m ? `${m} minutos` : 'Sin tiempo libre'}</option>)}</select></div>
          <div><span className={label}>Reservar con al menos</span>
            <select className={input} value={a.minNoticeMin} onChange={(e) => setA({ ...a, minNoticeMin: Number(e.target.value) })}>{[[0, 'Sin anticipación'], [30, '30 minutos'], [60, '1 hora'], [120, '2 horas'], [240, '4 horas'], [720, '12 horas'], [1440, '1 día'], [2880, '2 días']].map(([m, t]) => <option key={m} value={m}>{t} de anticipación</option>)}</select></div>
          <div><span className={label}>Se puede reservar hasta</span>
            <select className={input} value={a.maxDaysAhead} onChange={(e) => setA({ ...a, maxDaysAhead: Number(e.target.value) })}>{[7, 14, 21, 30, 60, 90].map((d) => <option key={d} value={d}>{d} días para adelante</option>)}</select></div>
        </div>
        <div className="mt-4 flex items-center gap-4">
          <div className="flex-1">
            <p className="text-medio font-semibold text-slate-800">Confirmar automáticamente</p>
            <p className="text-chico text-slate-500">{a.autoConfirm ? 'Los turnos reservados online quedan confirmados al instante.' : 'Los turnos online quedan “Por confirmar” hasta que los confirmes vos.'}</p>
          </div>
          <Toggle on={a.autoConfirm} onChange={(v) => setA({ ...a, autoConfirm: v })} />
        </div>
        <NoShowRule a={a} setA={setA} toggle={(on, change) => <Toggle on={on} onChange={change} />} />
        <LoyaltyRule a={a} setA={setA} toggle={(on, change) => <Toggle on={on} onChange={change} />} />
      </Card>

      <Card icon={ClipboardList} title="Qué le pedís y qué le avisás" hint="Los datos obligatorios y tus condiciones, en la página donde reservan.">
        <RequiredData a={a} setA={setA} toggle={(on, change) => <Toggle on={on} onChange={change} />} />
        <BookingPolicy a={a} setA={setA} />
      </Card>

      {!place && !consultorioCfg && <Card icon={Banknote} title="Propinas" hint="Se anotan al cobrar y van aparte de la plata del local.">
        <TipsSettings a={a} setA={setA} />
      </Card>}
      <Card icon={Wallet} title="Cobro online con Mercado Pago" hint="Una seña o el turno completo al reservar: menos clientes que no vienen.">
        <OnlinePayment a={a} setA={setA} mobile={mobile} />
      </Card>

      </>)}
      {section === 'avisos' && (<>
      <Card icon={Check} title="¿Están llegando los avisos?" hint="Los de los últimos 7 días, por WhatsApp y por email.">
        <NoticesStatus storeId={storeId} limit={4} />
      </Card>
      <Card icon={Eye} title="Así le llega a tu cliente">
        <NoticePreview storeId={storeId} a={a} businessName={businessName} slug={slug} whatsapp={whatsapp} auto={autoNotice} />
      </Card>
      <WhatsAppBot storeId={storeId} />
      <Card tour="agenda-cfg-avisos" icon={BellRing} title="Recordatorios por WhatsApp">
        <div className="mb-4"><WhatsAppReminders a={a} setA={setA} /></div>
        <AgendaProSettings a={a} setA={setA} />
      </Card>

      <Card icon={BellRing} title="Emails a tus clientes">
        {/* Gratis en todos los planes: lo manda la nube (firebase/functions/email-reminders.js) */}
        {COMING_SOON.emailReminders ? (
          <div className="flex items-center gap-4">
            <div className="flex-1">
              <p className="text-medio font-semibold text-slate-800">Mandar recordatorio por email <ComingSoonBadge className="ml-1 align-middle" /></p>
              <p className="text-chico text-slate-500">Muy pronto el cliente va a poder dejar su email al reservar y le va a llegar un recordatorio con el turno para su calendario, gratis.</p>
            </div>
          </div>
        ) : (
        <div className="flex items-center gap-4">
          <div className="flex-1">
            <p className="text-medio font-semibold text-slate-800">Mandar recordatorio por email <span className="ml-1 text-nota font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 rounded-full px-2 py-0.5 align-middle">Gratis</span></p>
            <p className="text-chico text-slate-500">
              {a.emailReminders?.enabled === false
                ? 'Apagado: el email se pide igual para la ficha del cliente, pero no le mandamos el recordatorio.'
                : 'Al reservar online, el cliente deja su email (es obligatorio). Le llega un recordatorio con el link para ver o cancelar el turno y el turno para su calendario, a la misma hora que el de WhatsApp.'}
            </p>
          </div>
          <Toggle on={a.emailReminders?.enabled !== false} onChange={(v) => setA({ ...a, emailReminders: { enabled: v } })} />
        </div>
        )}
        {!COMING_SOON.emailReminders && <AgendaEmailSettings a={a} setA={setA} />}
        <WeeklySummarySetting a={a} setA={setA} />
      </Card>
      <Card icon={Star} title="Reseñas en Google" hint="Se piden por email, en tu página, con un botón en el turno atendido y con el cartel.">
        <ReviewSettings a={a} setA={setA} businessName={businessName} />
      </Card>
      </>)}
      {sheet === 'prices' && <RaisePrices a={a} busy={saving} onClose={() => setSheet(null)} onApply={async (n) => { if (await save(n)) setSheet(null); }} />}
      {sheet === 'sort' && <SortServices a={a} busy={saving} onClose={() => setSheet(null)} onApply={async (n) => { if (await save(n)) setSheet(null); }} />}
      {sheet === 'story' && <StoryShare storeId={storeId} agenda={agenda} publicUrl={publicUrl} onClose={() => setSheet(null)} />}
      {vacation && <Vacations storeId={storeId} agenda={agenda} staff={vacation} businessName={businessName} slug={slug} onClose={() => setVacation(null)} renderMove={(b, close, done) => <RescheduleSheet storeId={storeId} agenda={agenda} booking={b} onClose={close} onDone={done} />} />}
      {adding && <AddStaff uno={words.staffUno} withAccess={!place && !IS_DEMO_BUILD} hours={baseHours()} busy={saving} onClose={() => setAdding(false)} onAdd={addStaff} />}

      <div className={`fixed ${mobile ? 'left-0 right-0 bottom-[calc(64px+env(safe-area-inset-bottom))] px-4' : 'left-1/2 -translate-x-1/2 bottom-6'} z-30 transition-all duration-300 ease-out ${dirty ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none'}`}>
        <button onClick={() => save()} disabled={saving} className={`${mobile ? 'w-full' : 'px-8'} h-12 rounded-2xl bg-rose-600 text-white font-semibold shadow-lg shadow-rose-600/30 disabled:opacity-60`}>{saving ? 'Guardando…' : 'Guardar cambios'}</button>
      </div>
      {starting && <PlaceStart kind={starting} agenda={a} onClose={() => setStarting(null)} onDone={(n) => { setA(n); setStarting(null); toast.success('Listo: revisá y tocá “Guardar cambios”'); }} />}
      {askDialog}
    </div>
  );
}

type MpStatus = { connected: boolean; nickname?: string | null; email?: string | null; name?: string | null; needsReconnect?: boolean; connectedAt?: string | null };
type PayMode = 'percent' | 'fixed' | 'full';
const SENA_PERCENTS = [20, 30, 50];

/**
 * Cobro online al reservar (agenda.deposit), con la conexión de Mercado Pago en el mismo lugar para que
 * no haya que ir a Configuración → Integraciones: en el celular abre Mercado Pago ahí mismo, en la PC muestra un QR.
 * Seña (% del precio o monto fijo): obligatoria para reservar online. Turno completo: el cliente puede elegir
 * pagar en el local. Misma cuenta que depositFor (agendaCore.ts, functions/agenda.js y la tienda).
 * Los tokens de Mercado Pago quedan en la nube (ventraMpConnect), nunca en el equipo.
 */
function OnlinePayment({ a, setA, mobile }: { a: AgendaConfig; setA: React.Dispatch<React.SetStateAction<AgendaConfig>>; mobile: boolean }) {
  const soon = comingSoon('mercadoPago');
  const [mp, setMp] = useState<MpStatus | null>(null);
  const [link, setLink] = useState<null | { url: string; qr: string; expiresAt: number }>(null);
  const [busy, setBusy] = useState(false);
  const phone = mobile || !!window.matchMedia?.('(pointer: coarse)').matches;

  const refresh = () => api.get('/mercadopago/status', { silent: true } as any)
    .then(({ data }) => { setMp(data); return data as MpStatus; })
    .catch(() => { setMp((m) => m || { connected: false }); return null; });
  useEffect(() => { if (!soon) refresh(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Esperando que autorice en Mercado Pago: pregunta cada 3 s y apenas vuelve a esta pantalla
  useEffect(() => {
    if (!link) return;
    const before = mp?.connectedAt ?? null;
    const check = async () => {
      if (Date.now() > link.expiresAt) { setLink(null); toast.error('Pasó mucho tiempo. Tocá “Conectar” de nuevo.'); return; }
      const d = await refresh();
      if (d?.connected && !d.needsReconnect && d.connectedAt !== before) {
        setLink(null);
        // Recién conectado: queda prendido con una seña del 50% y solo falta guardar
        setA((cur) => (cur.deposit?.enabled ? cur : { ...cur, deposit: { enabled: true, mode: 'percent', value: 50 } }));
        toast.success('¡Listo! Tu Mercado Pago quedó conectado');
      }
    };
    const t = window.setInterval(check, 3000);
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', onVisible); };
  }, [link]); // eslint-disable-line react-hooks/exhaustive-deps

  const connect = async () => {
    setBusy(true);
    try {
      const { data } = await api.post('/mercadopago/connect');
      const qr = phone ? '' : await QRCode.toDataURL(data.url, { margin: 1, width: 440, errorCorrectionLevel: 'M' });
      setLink({ url: data.url, qr, expiresAt: Date.now() + (data.expiresInSeconds || 900) * 1000 });
      if (phone) openExternal(data.url);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'No se pudo abrir Mercado Pago. Probá de nuevo.');
    } finally { setBusy(false); }
  };

  if (soon) {
    return (
      <div>
        <p className="text-medio font-semibold text-slate-800">Cobrar al reservar <ComingSoonBadge className="ml-1 align-middle" /></p>
        <p className="text-chico text-slate-500">Muy pronto: el cliente paga una seña o el turno completo al reservar y la plata entra directo a tu cuenta de Mercado Pago.</p>
      </div>
    );
  }
  if (!mp) return <p className="text-cuerpo text-slate-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Revisando tu cuenta de Mercado Pago…</p>;

  const can = mp.connected && !mp.needsReconnect;
  if (!can) {
    return (
      <div className="space-y-3">
        {mp.needsReconnect && (
          <p className="text-chico font-medium text-amber-800 bg-amber-50 rounded-lg px-3 py-2">
            Tu Mercado Pago se desconectó{a.deposit?.enabled ? ': mientras tanto los turnos se reservan sin pagar' : ''}. Volvé a conectarlo.
          </p>
        )}
        {!link ? (
          <>
            <ul className="space-y-1.5">
              {['Tus clientes pagan una seña o el turno completo al reservar.', 'La plata entra directo a tu cuenta de Mercado Pago. Ventra no la toca.', 'Si no paga en 10 minutos, el horario se libera solo.'].map((t) => (
                <li key={t} className="flex gap-2 text-cuerpo text-slate-600"><Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />{t}</li>
              ))}
            </ul>
            <button onClick={connect} disabled={busy} className="ag-press w-full sm:w-auto h-12 px-5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-medio font-semibold flex items-center justify-center gap-2 disabled:opacity-60">
              {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <Wallet className="w-5 h-5" />} {mp.needsReconnect ? 'Volver a conectar Mercado Pago' : 'Conectar mi Mercado Pago'}
            </button>
            <p className="text-chico text-slate-500">Entrás a tu cuenta de Mercado Pago y tocás “Autorizar”. Tarda un minuto.</p>
          </>
        ) : phone ? (
          <div className="rounded-2xl border-2 border-dashed border-sky-200 bg-sky-50/50 p-4 space-y-2.5">
            <p className="text-medio font-bold text-slate-900 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin text-sky-600" /> Esperando que autorices…</p>
            <ol className="text-cuerpo text-slate-600 space-y-1 list-decimal pl-5">
              <li>Entrá con tu cuenta de Mercado Pago (donde querés recibir la plata).</li>
              <li>Tocá <b>Autorizar</b>.</li>
              <li>Volvé a Ventra: esta pantalla se actualiza sola.</li>
            </ol>
            <button onClick={() => openExternal(link.url)} className="ag-press w-full h-11 rounded-xl bg-sky-500 text-white text-medio font-semibold flex items-center justify-center gap-2">
              Abrir Mercado Pago <ExternalLink className="w-4 h-4" />
            </button>
            <button onClick={() => setLink(null)} className="w-full h-9 text-cuerpo font-semibold text-slate-500">Cancelar</button>
          </div>
        ) : (
          <div className="rounded-2xl border-2 border-dashed border-slate-300 p-4 flex flex-col sm:flex-row items-center gap-5">
            <img src={link.qr} alt="Código QR para conectar Mercado Pago" className="w-40 h-40 rounded-xl bg-white p-2 shrink-0" />
            <div className="space-y-2">
              <p className="text-medio font-bold text-slate-900 flex items-center gap-2"><Smartphone className="w-4 h-4" /> Escaneá el código con tu celular</p>
              <ol className="text-cuerpo text-slate-600 space-y-1 list-decimal pl-5">
                <li>Apuntá la cámara del celular al código.</li>
                <li>Entrá con tu cuenta de Mercado Pago (donde querés recibir la plata).</li>
                <li>Tocá <b>Autorizar</b>. Esta pantalla se actualiza sola.</li>
              </ol>
              <p className="text-chico text-slate-500 flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Esperando la autorización…</p>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <button onClick={() => openExternal(link.url)} className="inline-flex items-center gap-1.5 text-cuerpo font-semibold text-sky-700 hover:underline">Prefiero hacerlo en esta computadora <ExternalLink className="w-3.5 h-3.5" /></button>
                <button onClick={() => setLink(null)} className="text-cuerpo font-semibold text-slate-500 hover:underline">Cancelar</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  const d = a.deposit;
  const on = !!d?.enabled;
  const mode: PayMode = d?.mode === 'percent' || d?.mode === 'fixed' ? d.mode : 'full';
  const setMode = (m: PayMode) => setA({ ...a, deposit: m === 'full' ? { enabled: true, mode: 'full' } : { enabled: true, mode: m, value: m === 'percent' ? 50 : undefined, ...(d?.newOnly ? { newOnly: true } : {}) } });
  const setValue = (v: number) => setA({ ...a, deposit: { enabled: true, mode, value: v || undefined, ...(d?.newOnly ? { newOnly: true } : {}) } });
  const who = mp.nickname || mp.email || mp.name;
  const example = a.services.find((s) => s.active !== false && s.name.trim() && Number(s.price) > 0);
  const exAmount = example ? depositFor(a, example) : 0;
  const noPrice = mode !== 'fixed' ? a.services.filter((s) => s.active !== false && s.name.trim() && !(Number(s.price) > 0)).length : 0;
  const pill = (active: boolean) => `ag-press transition-colors h-10 px-3.5 rounded-xl text-cuerpo font-semibold border ${active ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1.5 text-cuerpo font-semibold text-emerald-700"><BadgeCheck className="w-4 h-4" /> Mercado Pago conectado{who ? ` · ${who}` : ''}</span>
        <a href="#/settings?tab=integraciones" className="text-chico font-semibold text-slate-400 hover:text-slate-600">Cambiar de cuenta</a>
      </div>
      <div className="flex items-center gap-4">
        <div className="flex-1">
          <p className="text-medio font-semibold text-slate-800">Cobrar al reservar</p>
          <p className="text-chico text-slate-500">{on ? 'Prendido: al reservar online, el cliente paga con Mercado Pago y el turno se confirma solo.' : 'Apagado: los turnos se reservan sin pagar.'}</p>
        </div>
        <Toggle on={on} onChange={(v) => setA({ ...a, deposit: v ? (d?.mode ? { ...d, enabled: true } : { enabled: true, mode: 'percent', value: 50 }) : { ...(d || { mode: 'full' }), enabled: false } })} />
      </div>
      {on && (
        <div className="space-y-3 anim-rise">
          <div>
            <span className={label}>¿Cuánto paga al reservar?</span>
            <div className="flex flex-wrap gap-1.5">
              <button onClick={() => setMode('percent')} className={pill(mode === 'percent')}>Una seña en %</button>
              <button onClick={() => setMode('fixed')} className={pill(mode === 'fixed')}>Una seña fija en $</button>
              <button onClick={() => setMode('full')} className={pill(mode === 'full')}>El turno completo</button>
            </div>
          </div>
          {mode === 'percent' && (
            <div className="flex flex-wrap items-center gap-1.5">
              {SENA_PERCENTS.map((p) => <button key={p} onClick={() => setValue(p)} className={`${pill(Number(d?.value) === p)} w-16`}>{p}%</button>)}
              <div className="relative w-28">
                <input className={`${input} pr-8`} inputMode="numeric" aria-label="Otro porcentaje" placeholder="Otro" value={d?.value && !SENA_PERCENTS.includes(Number(d.value)) ? d.value : ''}
                  onChange={(e) => setValue(Math.min(100, Number(e.target.value.replace(/\D/g, '')) || 0))} />
                <span className="absolute right-3 inset-y-0 flex items-center text-slate-400">%</span>
              </div>
            </div>
          )}
          {mode !== 'full' && (
            <div>
              <span className={label}>¿A quién se la pedís?</span>
              <div className="flex flex-wrap gap-1.5">
                <button onClick={() => setA({ ...a, deposit: { ...d!, newOnly: false } })} className={pill(!d?.newOnly)}>A todos</button>
                <button onClick={() => setA({ ...a, deposit: { ...d!, newOnly: true } })} className={pill(!!d?.newOnly)}>Solo a clientes nuevos</button>
              </div>
              {d?.newOnly && <p className="mt-1.5 text-chico text-slate-500">El que ya vino alguna vez reserva sin pagar. Si prendés “Pedir seña a los que faltan”, el que faltó la deja igual.</p>}
            </div>
          )}
          {mode === 'fixed' && (
            <div className="relative w-40"><span className="absolute left-3 inset-y-0 flex items-center text-slate-400">$</span>
              <input className={`${input} pl-7`} inputMode="numeric" aria-label="Monto de la seña" placeholder="Ej: 5000" value={d?.value || ''}
                onChange={(e) => setValue(Number(e.target.value.replace(/\D/g, '')) || 0)} /></div>
          )}
          {example && exAmount > 0 && (
            <p className="text-cuerpo text-slate-700 bg-slate-50 rounded-xl px-3 py-2.5">
              Ejemplo: <b>{example.name}</b> ({money(Number(example.price))}) →{' '}
              {exAmount >= Number(example.price)
                ? <>paga <b>{money(exAmount)}</b> al reservar{mode === 'full' ? ', o elige pagar en el local' : ''}.</>
                : <>paga <b>{money(exAmount)}</b> al reservar y <b>{money(Number(example.price) - exAmount)}</b> en el local.</>}
            </p>
          )}
          <ul className="space-y-1 text-chico text-slate-500">
            <li>{mode === 'full' ? 'El cliente elige: pagar ahora con Mercado Pago o en el local.' : d?.newOnly ? 'La seña es obligatoria para los clientes nuevos.' : 'La seña es obligatoria para reservar online.'} El horario se le guarda 10 minutos mientras paga; si no paga, se libera solo.</li>
            <li>{mode === 'full'
              ? 'Si un cliente cancela un turno que ya pagó, Ventra te avisa y la devolución la hacés vos desde Mercado Pago.'
              : 'Si el cliente cancela, la seña no se devuelve: para eso es (se lo avisamos antes de pagar). Si cancelás vos, se la devolvés desde Mercado Pago.'}</li>
          </ul>
          {noPrice > 0 && <p className="text-chico text-amber-700">{noPrice === 1 ? 'Un servicio no tiene precio y se reserva' : `${noPrice} servicios no tienen precio y se reservan`} sin pagar.</p>}
        </div>
      )}
    </div>
  );
}

/**
 * Recordatorio automático: lo manda Ventra desde su número de WhatsApp con el nombre del comercio
 * y dos botones (Confirmo / Necesito cambiarlo). Se prende aparte y se paga por uso: el dueño ve el
 * precio y elige su tope antes de activarlo. Ver firebase/functions/whatsapp.js y reminder-quota.js.
 */
function WhatsAppReminders({ a, setA }: { a: AgendaConfig; setA: (a: AgendaConfig) => void }) {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [use, setUse] = useState<WaUsage | null>(null);
  const [error, setError] = useState('');
  const [cap, setCap] = useState(0);
  const [busy, setBusy] = useState(false);
  const r = a.reminders || { enabled: false, when: 'dayBefore18' as ReminderWhen };
  // Prendido de antes, pero sin aceptar el precio: se muestra para activar
  const [asking, setAsking] = useState(r.enabled);
  const set = (p: Partial<typeof r>) => setA({ ...a, reminders: { ...r, ...p } });
  const load = useCallback(() => {
    setError('');
    waUsage().then((u) => { setUse(u); setCap(u.cap || u.defaultCap); }).catch((e) => setError(e.message || 'No se pudo cargar'));
  }, []);
  useEffect(() => { waRemindersAvailable().then((ok) => { setAvailable(ok); if (ok) load(); }); }, [load]);

  const act = async (action: 'enable' | 'disable', newCap?: number) => {
    setBusy(true);
    try {
      setUse(await waUsage(action, newCap));
      set({ enabled: action === 'enable' });
      setAsking(false);
      if (action === 'enable') toast.success('Recordatorios activados');
    } catch (err: any) { toast.error(err.message || 'No se pudo guardar'); } finally { setBusy(false); }
  };
  const pay = async () => {
    setBusy(true);
    try { openExternal(await payWaUsage()); } catch (err: any) { toast.error(err.message || 'No se pudo iniciar el pago'); } finally { setBusy(false); }
  };

  if (available === null || (available && !use && !error)) return <p className="text-chico text-slate-400">Cargando…</p>;
  if (!available) {
    return (
      <div className="flex items-start gap-3">
        <span className="text-nota font-bold uppercase tracking-wider text-sky-700 bg-sky-50 rounded-full px-2.5 py-1 shrink-0">Muy pronto</span>
        <p className="text-cuerpo text-slate-500">Ventra le va a mandar a cada cliente un WhatsApp antes de su turno, con botones para confirmar o cancelar, sin que tengas que hacer nada. Mientras tanto, los mandás con un toque desde la agenda.</p>
      </div>
    );
  }
  if (!use) return <p className="text-cuerpo text-slate-500">{error} <button onClick={load} className="font-semibold text-emerald-700 underline">Reintentar</button></p>;

  const on = use.enabled && r.enabled;
  const owed = Math.max(0, use.balance);
  const nextDebit = use.paidUntil && new Date(use.paidUntil).getTime() > Date.now() ? new Date(use.paidUntil).toLocaleDateString('es-AR', { day: 'numeric', month: 'long' }) : null;
  return (
    <div>
      <div className="flex items-center gap-4">
        <div className="flex-1">
          <p className="text-medio font-semibold text-slate-800">Mandar recordatorios automáticos</p>
          <p className="text-chico text-slate-500">
            {on
              ? 'A cada cliente con WhatsApp le llega el recordatorio solo. Si toca "Confirmo" el turno queda confirmado; si toca "Necesito cambiarlo" se cancela y te avisamos.'
              : `Cada cliente recibe un WhatsApp antes de su turno, con botones para confirmar o cancelar. Se paga aparte de tu plan: ${money(use.price)} cada uno que se manda.`}
          </p>
        </div>
        <Toggle on={on || asking} onChange={(v) => { if (busy) return; if (v) setAsking(true); else if (use.enabled) act('disable'); else { setAsking(false); set({ enabled: false }); } }} />
      </div>

      {!on && asking && (use.whyNot ? (
        <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 anim-rise">
          <p className="text-cuerpo text-amber-900">{use.whyNot}</p>
          <button onClick={() => openExternal('https://ventra.store/cuenta.html')} className="mt-2.5 h-10 px-3.5 rounded-xl bg-slate-900 text-white text-cuerpo font-semibold">Ir a Mi cuenta</button>
        </div>
      ) : (
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 anim-rise">
          <p className="text-cuerpo font-semibold text-slate-800">Pagás solo lo que usás</p>
          <ul className="mt-1 text-chico text-slate-600 space-y-1 list-disc pl-4">
            <li>{money(use.price)} por cada recordatorio. Los que no llegan no se cobran.</li>
            <li>{use.byDebit ? 'Se suma solo a tu próximo débito de Ventra.' : 'Cuando cierra el mes te avisamos y lo pagás con Mercado Pago.'}</li>
            <li>Lo apagás cuando quieras. Mandarlos vos con un toque sigue siendo gratis.</li>
          </ul>
          <label className="block mt-3">
            <span className={label}>No gastar más de, por mes</span>
            <select className={input} value={cap} onChange={(e) => setCap(Number(e.target.value))}>
              {use.caps.map((c) => <option key={c} value={c}>{money(c)} (hasta {Math.floor(c / use.price)} recordatorios)</option>)}
            </select>
          </label>
          <button onClick={() => act('enable', cap)} disabled={busy} className="mt-3 min-h-10 py-2 w-full sm:w-auto px-4 rounded-xl bg-emerald-600 text-white text-cuerpo font-semibold disabled:opacity-60">
            {busy ? 'Activando…' : `Activar por ${money(use.price)} cada uno`}
          </button>
        </div>
      ))}

      {on && (
        <div className="mt-3 anim-rise">
          <span className={label}>Cuándo se manda</span>
          <select className={input} value={r.when} onChange={(e) => set({ when: e.target.value as ReminderWhen })}>
            {REMINDER_WHEN.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </select>
          <p className="mt-2 text-chico text-slate-500">Nunca de noche (entre las 22 y las 8 h) y no a quien reservó hace un rato. Sale del número de WhatsApp de Ventra; si el cliente escribe, le pasamos tu WhatsApp.</p>
        </div>
      )}

      {(on || owed > 0) && (
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-cuerpo font-semibold text-slate-800">Este mes: {use.used} {use.used === 1 ? 'aviso' : 'avisos'}</p>
            <p className="text-medio font-bold tabular-nums text-slate-800">{money(use.amount)}</p>
          </div>
          <div className="mt-2 h-2 rounded-full bg-slate-200 overflow-hidden">
            <div className={`h-full rounded-full transition-[width] ${use.amount + use.price > use.cap ? 'bg-red-500' : 'bg-emerald-500'}`} style={{ width: `${Math.min(100, (use.amount / use.cap) * 100)}%` }} />
          </div>
          <p className="mt-1.5 text-chico text-slate-500 tabular-nums">Tope de {money(use.cap)} por mes{use.amount !== use.balance && owed > 0 ? ` · sin cobrar todavía: ${money(owed)}` : ''}{use.balance < 0 ? ` · a favor: ${money(-use.balance)}` : ''}</p>
          {use.overdue
            ? <p className="mt-2 text-chico font-medium text-red-700">Están frenados porque hay {money(owed)} sin pagar. Al pagarlo vuelven a salir solos.</p>
            : on && use.amount + use.price > use.cap && <p className="mt-2 text-chico font-medium text-red-700">Llegaste a tu tope: no salen más solos hasta el mes que viene. Subilo acá abajo o mandalos con un toque.</p>}
          {use.byDebit && use.planAmount != null && (
            <div className="mt-3 pt-3 border-t border-slate-200 text-chico text-slate-600 tabular-nums space-y-1">
              <p className="flex justify-between gap-3"><span>Tu plan</span><span>{money(use.planAmount)}</span></p>
              <p className="flex justify-between gap-3"><span>{use.balance < 0 ? 'Avisos a favor' : 'Avisos por WhatsApp'}</span><span>{money(use.balance)}</span></p>
              <p className="flex justify-between gap-3 font-semibold text-slate-800"><span>Próximo débito{nextDebit ? `, ${nextDebit}` : ''}, por ahora</span><span>{money(use.planAmount + use.balance)}</span></p>
            </div>
          )}
          {owed > 0 && (!use.byDebit || use.overdue) && (
            <button onClick={pay} disabled={busy} className="mt-3 h-10 w-full sm:w-auto px-4 rounded-xl bg-emerald-600 text-white text-cuerpo font-semibold disabled:opacity-60">
              {busy ? 'Abriendo Mercado Pago…' : `Pagar ${money(owed)}`}
            </button>
          )}
          {on && (
            <label className="block mt-3">
              <span className={label}>No gastar más de, por mes</span>
              <select className={input} value={use.cap} disabled={busy} onChange={(e) => act('enable', Number(e.target.value))}>
                {use.caps.map((c) => <option key={c} value={c}>{money(c)}</option>)}
              </select>
            </label>
          )}
          <p className="mt-2 text-chico text-slate-400">{money(use.price)} por recordatorio. Los que no llegan no se cobran.</p>
        </div>
      )}
    </div>
  );
}

/** Cómo va el recordatorio automático de un turno (en la lista y en el detalle). */
function reminderInfo(b: Booking): { text: string; cls: string } | null {
  if (b.kind !== 'booking') return null;
  if (b.clientConfirmedAt && b.status === 'CONFIRMED') return { text: 'Confirmó por WhatsApp', cls: 'text-emerald-700' };
  const s = b.reminder?.status;
  if (!s) return null;
  if (s === 'failed') return { text: 'No le llegó el recordatorio', cls: 'text-red-600' };
  if (s === 'noquota') return { text: 'Llegaste al tope de WhatsApp: mandalo con un toque', cls: 'text-amber-700' };
  if (s === 'read') return { text: 'Leyó el recordatorio', cls: 'text-sky-700' };
  if (s === 'delivered') return { text: 'Recordatorio entregado', cls: 'text-slate-500' };
  if (s === 'sent') return { text: 'Recordatorio enviado', cls: 'text-slate-500' };
  return null;
}

function hoursSummary(hours: DayHours[]) {
  const open = WEEK.filter((d) => hours?.[d]?.open && dayRanges(hours[d]).length);
  if (!open.length) return 'Sin horarios: no se le pueden reservar turnos';
  // Días seguidos con el mismo horario van juntos: "Lun a Sáb 9:30–20:45"
  const text = (d: number) => dayRanges(hours[d]).map((r) => `${r.from}–${r.to}`).join(' y ');
  const groups: { from: number; to: number; text: string }[] = [];
  for (const d of open) {
    const last = groups[groups.length - 1];
    if (last && last.text === text(d) && WEEK.indexOf(d) === WEEK.indexOf(last.to) + 1) last.to = d;
    else groups.push({ from: d, to: d, text: text(d) });
  }
  const sh = (d: number) => DAY_NAMES[d].slice(0, 3);
  return groups.map((g) => `${sh(g.from)}${g.to !== g.from ? ` a ${sh(g.to)}` : ''} ${g.text}`).join(' · ');
}

/** Otro turno del día, una hora después de que termina el último (sin pisarse con el que ya está) */
function nextRange(ranges: { from: string; to: string }[]) {
  const end = Math.max(0, ...ranges.map((r) => { const s = toMin(r.from), e = toMin(r.to); return e <= s ? 24 * 60 : e; }));
  const from = Math.min(end + 60, 22 * 60), to = Math.min(from + 180, 24 * 60);
  return { from: hhmm(from), to: to >= 24 * 60 ? '00:00' : hhmm(to) };
}

function HoursEditor({ hours, late, onChange }: { /** Canchas: lo de después de las 00 también se reserva */ late?: boolean; hours: DayHours[]; onChange: (h: DayHours[]) => void }) {
  const time = 'h-9 px-2 rounded-lg border border-slate-200 bg-white text-cuerpo text-slate-800';
  const setDay = (idx: number, h: DayHours) => onChange(hours.map((x, i) => (i === idx ? h : x)));
  return (
    <div className="rounded-xl bg-slate-50 divide-y divide-slate-200/70">
      {WEEK.map((idx) => {
        const h = hours[idx] || { open: false, from: '09:00', to: '19:00' };
        const ranges = dayRanges(h);
        return (
          <div key={idx} className="px-3 py-2.5 flex items-start gap-3">
            <label className="w-24 shrink-0 flex items-center gap-2 pt-1.5 text-cuerpo font-medium text-slate-700">
              <input type="checkbox" className="w-4 h-4 accent-rose-600" checked={h.open} onChange={(e) => setDay(idx, { ...h, open: e.target.checked })} /> {DAY_NAMES[idx].slice(0, 3)}
            </label>
            {h.open ? (
              <div className="flex-1 space-y-1.5">
                {ranges.map((r, i) => (
                  <div key={i} className="flex items-center gap-1.5 text-chico text-slate-500 flex-wrap">
                    <input type="time" className={time} value={r.from} onChange={(e) => setDay(idx, withRanges(h, ranges.map((x, j) => (j === i ? { ...x, from: e.target.value } : x))))} />
                    a
                    <input type="time" className={time} value={r.to} onChange={(e) => setDay(idx, withRanges(h, ranges.map((x, j) => (j === i ? { ...x, to: e.target.value } : x))))} />
                    {ranges.length > 1 && <button onClick={() => setDay(idx, withRanges(h, ranges.filter((_, j) => j !== i)))} className="font-semibold text-slate-400 px-1">Quitar</button>}
                    {r.from && r.to && toMin(r.to) <= toMin(r.from) && <span className="w-full text-chico text-slate-400">{late ? (toMin(r.to) ? `Sigue hasta las ${r.to} del otro día` : 'Hasta la medianoche') : 'Hasta la medianoche (lo que pasa de las 00 no se reserva)'}</span>}
                  </div>
                ))}
                <div className="flex gap-3">
                  {ranges.length < 3 && <button onClick={() => setDay(idx, withRanges(h, [...ranges, nextRange(ranges)]))} className="text-chico font-semibold text-rose-700">+ Turno</button>}
                  {idx === 1 && <button onClick={() => onChange(hours.map((d, j) => (j === 0 ? d : { ...h, ranges: ranges.map((r) => ({ ...r })) })))} className="text-chico font-semibold text-slate-500">Copiar a lun–sáb</button>}
                </div>
              </div>
            ) : <span className="pt-1.5 text-cuerpo text-slate-400">No atiende</span>}
          </div>
        );
      })}
    </div>
  );
}

const cap1 = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
