import { Money } from '../ui/Money';

/** Lo que quedó en el período, como un ticket de caja: se lee de arriba a abajo. Reemplaza al "Resumen financiero". */
export default function DayTicket({ title, sales, cost, expenses, net, count, delta }: {
  title: string; sales: number; cost: number; expenses: number; net: number; count: number; delta?: React.ReactNode;
}) {
  const kept = sales > 0 ? Math.round((net / sales) * 100) : 0;
  const Line = ({ l, v }: { l: string; v: number }) => (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-[14px]">
      <dt className="text-slate-600 dark:text-slate-300">{l}</dt>
      <dd className="font-semibold text-slate-900 dark:text-white"><Money value={v} negativoRojo={false} /></dd>
    </div>
  );
  return (
    <section className="day-ticket" aria-label={`Ticket: ${title}`}>
      <div className="day-ticket-paper flex flex-col">
        <header className="text-center">
          <h2 className="text-[16px] font-bold tracking-[-0.01em] text-slate-900 dark:text-white first-letter:uppercase">{title}</h2>
          <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-0.5">{count.toLocaleString('es-AR')} {count === 1 ? 'venta' : 'ventas'}</p>
        </header>
        <dl className="day-ticket-cut mt-4 pt-3">
          <Line l="Vendiste" v={sales} />
          <Line l="Mercadería" v={-cost} />
          <Line l="Gastos" v={-expenses} />
        </dl>
        <div className="day-ticket-cut mt-3 pt-4 flex-1">
          <p className="text-[14px] font-semibold text-slate-700 dark:text-slate-200">{net < 0 ? 'Perdiste' : 'Te quedó'}</p>
          <p className={`mt-1 text-[30px] leading-none font-bold tracking-[-0.03em] ${net < 0 ? 'text-red-600 dark:text-red-400' : 'text-rose-700 dark:text-emerald-400'}`}><Money value={Math.abs(net)} /></p>
          {delta && <p className="mt-2.5 text-[12.5px] text-slate-500 dark:text-slate-400">{delta}</p>}
        </div>
        {sales > 0 && net > 0 && <p className="day-ticket-cut mt-4 pt-3 text-[13px] leading-snug text-slate-600 dark:text-slate-300 text-center [text-wrap:balance]">De cada $100 que vendés, te quedan ${kept}.</p>}
      </div>
    </section>
  );
}
