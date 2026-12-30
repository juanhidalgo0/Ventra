import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Cake, Users } from 'lucide-react';
import { birthdayIn, dayLabel, duplicateGroups, localNow, parseBirth, sameClient, type AgendaClient } from '../../services/agenda';
import { mergeClients, saveClientBirth } from '../../services/agendaPro';
import { useConfirm } from '../common/ConfirmDialog';
import { Modal, input, label } from './agendaUi';

/** Clientes repetidos (avisar al cargar y unir fichas) y cumpleaños. */

const visitsText = (c: AgendaClient) => `${c.visits || 0} visita${c.visits === 1 ? '' : 's'}`;

/** Al cargar un turno: ese cliente ya existe. Avisa, no traba: puede ser otra persona con el mismo nombre. */
export function SameClientHint({ clients, name, phone, onUse }: { clients: AgendaClient[]; name: string; phone: string; onUse: (c: AgendaClient) => void }) {
  const hit = useMemo(() => sameClient(clients, name, phone), [clients, name, phone]);
  if (!hit) return null;
  const c = hit.client;
  return (
    <div role="status" className="mt-2 rounded-xl bg-amber-50 text-amber-950 px-3.5 py-3 flex flex-wrap items-center gap-x-3 gap-y-2">
      <p className="flex-1 min-w-[200px] text-cuerpo">
        {hit.why === 'phone' ? <>Ese WhatsApp ya es de <b>{c.name}</b> ({visitsText(c)}). Si guardás así, el cliente pasa a llamarse {name.trim()}.</>
          : <>Ya tenés a <b>{c.name}</b> con el {c.phone} ({visitsText(c)}). Si es el mismo, usá su ficha para no repetirlo.</>}
      </p>
      <button type="button" onClick={() => onUse(c)} className="ag-press h-11 px-4 rounded-xl bg-white border border-amber-300 text-cuerpo font-semibold shrink-0">Es el mismo</button>
    </div>
  );
}

/** Arriba de la lista de clientes: "Hay 3 clientes que parecen repetidos" */
export function DuplicatesBanner({ storeId, clients }: { storeId: string; clients: AgendaClient[] }) {
  // Los que el dueño dijo que son personas distintas no se vuelven a mostrar en este equipo
  const flag = `agenda_not_same:${storeId}`;
  const [skip, setSkip] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(flag) || '[]'); } catch { return []; } });
  const [open, setOpen] = useState(false);
  const idOf = (g: AgendaClient[]) => g.map((c) => c.key).sort().join('|');
  const groups = useMemo(() => duplicateGroups(clients).filter((g) => !skip.includes(idOf(g))), [clients, skip]);
  const notSame = (g: AgendaClient[]) => { const n = [...skip, idOf(g)].slice(-300); setSkip(n); try { localStorage.setItem(flag, JSON.stringify(n)); } catch { /* sin lugar: se vuelve a mostrar */ } };
  if (!groups.length && !open) return null;
  return (
    <>
      <button onClick={() => setOpen(true)} className="ag-press w-full rounded-2xl bg-amber-50 text-amber-950 px-4 py-3 flex items-center gap-3 text-left">
        <Users className="w-5 h-5 shrink-0" />
        <span className="flex-1 text-cuerpo"><b>{groups.length === 1 ? 'Hay un cliente que parece repetido' : `Hay ${groups.length} clientes que parecen repetidos`}</b></span>
        <span className="text-cuerpo font-semibold underline underline-offset-2 shrink-0">Revisar</span>
      </button>
      {open && (
        <Modal title="Clientes repetidos" onClose={() => setOpen(false)}>
          {groups.length === 0 ? <p className="py-8 text-center text-cuerpo text-slate-500">No queda ninguno repetido.</p> : (
            <div className="space-y-4">
              <p className="text-cuerpo text-slate-600">Al unirlos, todos los turnos, las visitas y las notas quedan en una sola ficha.</p>
              {groups.map((g) => <DupGroup key={idOf(g)} storeId={storeId} group={g} onNotSame={() => notSame(g)} />)}
            </div>
          )}
        </Modal>
      )}
    </>
  );
}

function DupGroup({ storeId, group, onNotSame }: { storeId: string; group: AgendaClient[]; onNotSame: () => void }) {
  // Queda siempre uno con WhatsApp, si alguno lo tiene
  const canKeep = group.some((c) => c.phone) ? group.filter((c) => c.phone) : group;
  const [keepKey, setKeep] = useState(canKeep[0].key);
  const [busy, setBusy] = useState(false);
  const [ask, askDialog] = useConfirm();
  const keep = group.find((c) => c.key === keepKey) || canKeep[0];
  const join = async () => {
    const others = group.filter((c) => c.key !== keep.key);
    if (!(await ask({ title: `¿Unir en ${keep.name}?`, message: `Los turnos ${others.length === 1 ? 'de la otra ficha' : 'de las otras fichas'} pasan a ${keep.name}${keep.phone ? ` (${keep.phone})` : ''}. No se puede deshacer.`, confirmLabel: 'Unir' }))) return;
    setBusy(true);
    try {
      let k = keep;
      for (const o of others) {
        await mergeClients(storeId, k, o);
        // Lo que ya se juntó, para la próxima vuelta (tres fichas del mismo cliente)
        k = { ...k, note: [k.note, o.note].filter(Boolean).join('\n'), birth: k.birth || o.birth, noShowForgiven: (k.noShowForgiven || 0) + (o.noShowForgiven || 0) };
      }
      toast.success(`Listo, ${keep.name} quedó en una sola ficha`);
    } catch { toast.error('No se pudo terminar de unir. Probá de nuevo: no se perdió nada'); } finally { setBusy(false); }
  };
  return (
    <div className="rounded-2xl border border-slate-200 p-4">
      <div role="radiogroup" aria-label="Con qué ficha te quedás" className="space-y-1">
        {canKeep.length > 1 && <p className={label}>¿Qué WhatsApp usa ahora?</p>}
        {group.map((c) => {
          const can = canKeep.length > 1 && canKeep.includes(c);
          return (
            <label key={c.key} className={`flex items-center gap-3 min-h-[44px] ${can ? 'cursor-pointer' : ''}`}>
              {can && <input type="radio" name={group[0].key} className="w-5 h-5 accent-rose-600 shrink-0" checked={c.key === keep.key} onChange={() => setKeep(c.key)} />}
              <span className="flex-1 min-w-0">
                <span className="block text-medio font-semibold text-slate-900 truncate">{c.name}</span>
                <span className="block text-chico text-slate-500">{c.phone || 'Sin WhatsApp'}, {visitsText(c)}{c.lastVisit ? `, última ${dayLabel(c.lastVisit, true).toLowerCase()}` : ''}</span>
              </span>
            </label>
          );
        })}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button disabled={busy} onClick={join} className="ag-press h-11 rounded-xl bg-rose-600 text-white text-cuerpo font-semibold disabled:opacity-60">{busy ? 'Uniendo…' : 'Es el mismo, unir'}</button>
        <button disabled={busy} onClick={onNotSame} className="ag-press h-11 rounded-xl bg-slate-100 text-slate-700 text-cuerpo font-semibold">Son distintos</button>
      </div>
      {askDialog}
    </div>
  );
}

const showBirth = (b?: string) => (b ? b.split('-').reverse().join('/') : '');
/** "Hoy", "Mañana" o "vie 4/12, cumple 30" */
export function birthdayLabel(c: AgendaClient, today: string) {
  const b = birthdayIn(c.birth, today);
  if (!b) return '';
  return `${b.days === 0 ? 'Cumple hoy' : b.days === 1 ? 'Cumple mañana' : `Cumple el ${dayLabel(b.date, true).toLowerCase()}`}: ${b.age} años`;
}

/** En la ficha: la fecha de nacimiento, que se puede cargar o corregir a mano */
export function BirthField({ storeId, client: c }: { storeId: string; client: AgendaClient }) {
  const [v, setV] = useState(showBirth(c.birth));
  const [busy, setBusy] = useState(false);
  const today = localNow().dateKey, key = parseBirth(v, today), changed = v.trim() !== showBirth(c.birth), bad = !!v.trim() && !key;
  const save = async () => {
    setBusy(true);
    try { await saveClientBirth(storeId, c, key); setV(showBirth(key)); toast.success(key ? 'Cumpleaños guardado' : 'Cumpleaños borrado'); } catch { toast.error('No se pudo guardar'); } finally { setBusy(false); }
  };
  return (
    <div>
      <label className={label} htmlFor="ag-birth">Fecha de nacimiento</label>
      <div className="flex gap-2">
        <input id="ag-birth" className={input} value={v} onChange={(e) => setV(e.target.value)} inputMode="text" maxLength={10} placeholder="20/03/1990" aria-invalid={bad} />
        {changed && <button disabled={busy || bad} onClick={save} className="ag-press h-11 px-4 rounded-xl bg-rose-600 text-white text-cuerpo font-semibold disabled:opacity-50 shrink-0">Guardar</button>}
      </div>
      {changed && bad ? <p className="mt-1 text-chico text-slate-500">Escribila así: 20/03/1990.</p>
        : c.birth && !changed ? <p className="mt-1 text-chico text-slate-500 flex items-center gap-1.5"><Cake className="w-4 h-4" /> {birthdayLabel(c, today)}</p> : null}
    </div>
  );
}
