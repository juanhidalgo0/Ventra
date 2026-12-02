import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import api from '../../services/api';
import DocumentPreview from '../common/DocumentPreview';
import { printA4 } from '../../utils/printA4';
import { loadEmisor, MissingStoreNameError, storeNameOf, type Emisor } from './SalesNoteSheet';
import { methodLabel } from '../../utils/paymentMethods';

/**
 * Hoja A5 de una venta, para los que compran para revender: los mismos datos del ticket pero con
 * letra grande y el precio de cada producto bien a la vista (cantidad, precio unitario y subtotal).
 *
 * Se dibuja sobre una hoja A4 y se imprime en A5 (misma proporción, al 70,7 %): por eso las letras
 * acá son grandes (15 pt quedan en 10,6 pt sobre el papel, el total de 30 pt en 21 pt).
 */

const money = (n: number) => `$ ${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('es-AR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const qtyTxt = (n: number) => (Math.round((Number(n) || 0) * 1000) / 1000).toLocaleString('es-AR');
const LETTER: Record<string, string> = { FACTURA_A: 'Factura A', FACTURA_B: 'Factura B', FACTURA_C: 'Factura C' };

export interface SaleA5Context { emisor: Emisor; invoice: any | null }

/** Datos del comercio (sin nombre igual sale, con lo que haya) y la factura si la venta se facturó */
export async function loadSaleA5Context(sale: any): Promise<SaleA5Context> {
  let emisor: Emisor;
  try { emisor = await loadEmisor(); }
  catch (err) {
    if (!(err instanceof MissingStoreNameError)) throw err;
    const own = (k: string) => (localStorage.getItem(k) || '').trim();
    emisor = { name: storeNameOf() || 'Comprobante de compra', phone: own('gd_store_phone'), razonSocial: '', cuit: own('gd_store_cuit'), domicilio: own('gd_store_address'), ivaCondition: '', iibb: '', logo: own('gd_store_logo'), inicioActividades: null } as Emisor;
  }
  let invoice: any = null;
  if (sale?.id && !sale.isOffline) {
    try {
      const { data } = await api.get(`/fiscal/sales/${sale.id}/invoice`, { timeout: 3000 });
      if (data?.invoice?.status === 'AUTHORIZED') invoice = data.invoice;
    } catch { /* sin facturación: va como comprobante interno */ }
  }
  return { emisor, invoice };
}

const payLabel = (sale: any) => {
  const pays: any[] = (sale?.payments || []).filter((p: any) => Number(p.amount) > 0);
  if (!pays.length) return sale?.paymentMethodSummary ? methodLabel(sale.paymentMethodSummary, { DEBT: 'Cuenta corriente' }) : '';
  return pays.map((p) => `${methodLabel(p.method, { DEBT: 'Cuenta corriente' })}${pays.length > 1 ? ` ${money(p.amount)}` : ''}`).join(' + ');
};

export function SaleA5Sheet({ sale, ctx, paper }: { sale: any; ctx: SaleA5Context; paper?: boolean }) {
  const { emisor, invoice } = ctx;
  const items: any[] = (sale?.items || []).filter((i: any) => Number(i.quantity) !== 0);
  const gross = items.reduce((t, i) => t + (Number(i.unitPrice ?? i.price) || 0) * (Number(i.quantity) || 0), 0);
  const total = Number(sale?.total) || 0;
  const discount = Math.round((gross - total) * 100) / 100;
  const notes = String(sale?.notes || '').split('\n').map((l) => l.trim()).filter((l) => /^(Recargo|Descuento|Redondeo)/.test(l));
  const date = sale?.createdAt ? new Date(sale.createdAt) : new Date();
  const client = sale?.client;
  const th = { textAlign: 'left', fontSize: '13pt', fontWeight: 700, padding: '8px 10px', borderBottom: '2px solid #000', textTransform: 'uppercase', letterSpacing: '0.02em' } as const;
  const td = { padding: '9px 10px', fontSize: '15pt', borderBottom: '1px solid #d4d4d8', verticalAlign: 'top' } as const;
  return (
    <section data-sheet="a5" style={{
      width: '100%', color: '#000', background: '#fff', fontFamily: 'Arial, Helvetica, sans-serif', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: '16px',
      ...(paper ? { width: '210mm', minHeight: '297mm', padding: '12mm', boxShadow: '0 4px 18px rgba(15,23,42,.18)', borderRadius: '2px', margin: '0 auto' } : {}),
    }}>
      {/* Comercio y comprobante */}
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '18px', borderBottom: '3px solid #000', paddingBottom: '12px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '13pt', minWidth: 0 }}>
          {emisor.logo && <img src={emisor.logo} alt="" style={{ maxWidth: '70mm', maxHeight: '20mm', width: 'auto', height: 'auto', alignSelf: 'flex-start', marginBottom: '4px' }} />}
          <div style={{ fontSize: '24pt', fontWeight: 800, textTransform: 'uppercase', lineHeight: 1.1 }}>{emisor.name}</div>
          {emisor.domicilio && <div>{emisor.domicilio}</div>}
          {emisor.phone && <div>Tel.: {emisor.phone}</div>}
          {emisor.cuit && <div>CUIT: {emisor.cuit}</div>}
        </div>
        <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '13pt', flexShrink: 0 }}>
          <div style={{ fontSize: '17pt', fontWeight: 800 }}>
            {invoice ? `${LETTER[invoice.type] || 'Factura'} ${String(invoice.pointOfSale).padStart(4, '0')}-${String(invoice.number).padStart(8, '0')}` : `Venta N° ${String(sale?.saleNumber ?? '').padStart(6, '0')}`}
          </div>
          <div>{date.toLocaleDateString('es-AR')} · {date.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</div>
          {!invoice && <div style={{ fontSize: '11pt', fontWeight: 700, border: '1.5px solid #000', padding: '2px 8px', alignSelf: 'flex-end' }}>NO VÁLIDO COMO FACTURA</div>}
        </div>
      </div>

      {client?.name && (
        <div style={{ fontSize: '15pt' }}>
          <b>Cliente:</b> {client.name}{client.cuit ? ` · CUIT ${client.cuit}` : ''}{client.locality ? ` · ${client.locality}` : ''}
        </div>
      )}

      {/* Productos: el precio de cada uno, grande */}
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th style={{ ...th, width: '13%', textAlign: 'right' }}>Cant.</th>
            <th style={th}>Producto</th>
            <th style={{ ...th, width: '21%', textAlign: 'right' }}>Precio unit.</th>
            <th style={{ ...th, width: '21%', textAlign: 'right' }}>Subtotal</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i, idx) => {
            const unit = Number(i.unitPrice ?? i.price) || 0;
            const q = Number(i.quantity) || 0;
            const pack = Number(i.packSize) > 1 ? Number(i.packSize) : 0;
            const lineDiscount = Number(i.discount) || 0;
            return (
              <tr key={i.id || idx} style={{ background: idx % 2 ? '#f4f4f5' : '#fff', breakInside: 'avoid' }}>
                <td style={{ ...td, textAlign: 'right', fontWeight: 700 }}>
                  {qtyTxt(q)}
                  {pack > 0 && <div style={{ fontSize: '11pt', fontWeight: 400 }}>{qtyTxt(q / pack)} bulto{q / pack === 1 ? '' : 's'}</div>}
                </td>
                <td style={td}>
                  {i.productName}
                  {lineDiscount > 0 && <div style={{ fontSize: '11.5pt' }}>Descuento −{money(lineDiscount)}</div>}
                </td>
                <td style={{ ...td, textAlign: 'right', fontWeight: 800, fontSize: '17pt', whiteSpace: 'nowrap' }}>{money(unit)}</td>
                <td style={{ ...td, textAlign: 'right', fontSize: '16pt', whiteSpace: 'nowrap' }}>{money(Number(i.total ?? unit * q - lineDiscount))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* Totales */}
      <div style={{ alignSelf: 'flex-end', minWidth: '58%', display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '15pt', breakInside: 'avoid' }}>
        {Math.abs(discount) > 0.5 && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Subtotal</span><span>{money(gross)}</span></div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{discount > 0 ? 'Descuentos' : 'Recargos'}</span><span>{discount > 0 ? '−' : '+'}{money(Math.abs(discount))}</span></div>
          </>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', borderTop: '3px solid #000', paddingTop: '8px', fontWeight: 800 }}>
          <span style={{ fontSize: '19pt' }}>TOTAL</span><span style={{ fontSize: '30pt' }}>{money(total)}</span>
        </div>
        {payLabel(sale) && <div style={{ textAlign: 'right', fontSize: '13pt' }}>Pagó con: <b>{payLabel(sale)}</b></div>}
        {notes.map((n) => <div key={n} style={{ textAlign: 'right', fontSize: '12pt' }}>{n}</div>)}
      </div>

      <div style={{ marginTop: 'auto', textAlign: 'center', fontSize: '11pt', color: '#52525b', paddingTop: '10px' }}>
        ¡Gracias por su compra! · Sistema Ventra · ventra.store
      </div>
    </section>
  );
}

/** Imprime la hoja A5 directo (impresora de hojas si la PC tiene una elegida; si no, el cuadro de impresión) */
export async function printSaleA5(sale: any) {
  const ctx = await loadSaleA5Context(sale);
  await printA4(<SaleA5Sheet sale={sale} ctx={ctx} />, 'A5');
}

/** La hoja A5 en pantalla: imprimir, PDF o WhatsApp */
export default function SaleA5Preview({ sale, onClose }: { sale: any; onClose: () => void }) {
  const [ctx, setCtx] = useState<SaleA5Context | null>(null);
  const [full, setFull] = useState<any>(sale);
  useEffect(() => {
    let alive = true;
    (async () => {
      // La lista del historial a veces trae la venta sin renglones
      let s = sale;
      if ((!Array.isArray(sale?.items) || !sale.items.length) && sale?.id && !sale.isOffline) {
        try { s = (await api.get(`/sales/${sale.id}`)).data || sale; } catch { /* va lo que hay */ }
      }
      const c = await loadSaleA5Context(s);
      if (alive) { setFull(s); setCtx(c); }
    })().catch(() => { toast.error('No se pudo armar la hoja A5'); onClose(); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sale]);
  const client = full?.client;
  const numero = String(full?.saleNumber ?? '').padStart(6, '0');
  return (
    <DocumentPreview
      title={`Hoja A5 · Venta N° ${numero}`}
      subtitle={client?.name || 'Consumidor final'}
      fixedPaper="A5"
      loading={!ctx}
      fileName={`Venta_${numero}${client?.name ? '_' + String(client.name).replace(/[^\wÀ-ſ]+/g, '_').slice(0, 30) : ''}`}
      whatsapp={ctx ? {
        phone: client?.phone,
        text: `¡Hola${client?.name ? ' ' + client.name : ''}! Te mando el detalle de tu compra N° ${numero} en ${ctx.emisor.name} por ${money(Number(full?.total) || 0)}.`,
        hint: client?.phone ? `Al ${client.phone}` : 'Elegís el contacto en WhatsApp',
      } : undefined}
      onClose={onClose}
      render={(paper) => ctx && <SaleA5Sheet sale={full} ctx={ctx} paper={paper} />}
    />
  );
}
