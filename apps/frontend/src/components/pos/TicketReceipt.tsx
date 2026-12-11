import { isOrderNote } from './gastro';
import { TICKET_FONT, useTicketLook } from '../../utils/ticketLook';
interface TicketReceiptProps {
  createdSale: any;
  storeName: string;
  /** Comprobante fiscal (factura o nota de crédito), si la venta se facturó */
  invoice?: any | null;
  /** QR del comprobante ya dibujado como imagen */
  invoiceQr?: string | null;
  pickedUpBy?: string;
  /** Reimpresión: lo dice en el papel en vez de "ORIGINAL" */
  reprint?: boolean;
  formatPrice: (n: number) => string;
}

const IVA_LABEL: Record<string, string> = {
  RESPONSABLE_INSCRIPTO: 'IVA Responsable Inscripto',
  MONOTRIBUTO: 'Responsable Monotributo',
  EXENTO: 'IVA Exento',
  CONSUMIDOR_FINAL: 'Consumidor Final',
  NO_CATEGORIZADO: 'Sujeto no categorizado',
};
const DOC_LABEL: Record<number, string> = { 80: 'CUIT', 86: 'CUIL', 96: 'DNI' };

/** AAAA-MM-DD → DD/MM/AAAA sin pasar por Date (evita correrse de día por el huso) */
const fechaAr = (iso?: string | null) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');
const cuitAr = (c?: string | null) => {
  const d = String(c || '').replace(/\D/g, '');
  return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : d;
};
const nro = (pv: number, n: number) => `${String(pv ?? 0).padStart(5, '0')}-${String(n ?? 0).padStart(8, '0')}`;

/**
 * El ticket de 80 mm.
 *
 * Se usa dos veces con el mismo contenido: una escondida, que es la que se manda a la
 * impresora, y otra a la vista como previsualización. Un solo componente para las dos
 * evita que lo que se ve en pantalla y lo que sale en papel se separen con el tiempo.
 *
 * Con comprobante fiscal lleva lo que pide ARCA (RG 1415 y RG 4892): datos del emisor,
 * letra y código del comprobante, receptor, IVA discriminado en la A, "IVA contenido" en
 * la B (Ley 27.743), CAE con su vencimiento y el QR. Sin CAE, dice que no es factura.
 */
export default function TicketReceipt({ createdSale, storeName, invoice, invoiceQr, pickedUpBy, reprint, formatPrice: fp }: TicketReceiptProps) {
  // El importe nunca se parte en dos renglones
  const formatPrice = (n: number) => fp(n).replace(/\s/g, '\u00a0');
  // Logo, QR, mensaje y ancho del papel: Configuración → "Cómo sale el ticket"
  const look = useTicketLook();
  const fiscal = invoice && invoice.status === 'AUTHORIZED' && invoice.cae ? invoice : null;
  const emisor = fiscal?.emisor;
  const letra: string = fiscal?.letter || (fiscal?.type || '').slice(-1);
  const esNota = fiscal?.kind === 'NOTA_CREDITO' || String(fiscal?.type || '').startsWith('NC_');
  const esA = letra === 'A';
  const esB = letra === 'B';
  const lines: any[] = fiscal?.lines?.length ? fiscal.lines : createdSale.items;
  const excluded: any[] = fiscal?.excludedLines || [];
  const total = fiscal ? fiscal.total : createdSale.total;
  const cant = (l: any) => Number(l.quantity).toLocaleString('es-AR', { maximumFractionDigits: 3 });
  const neto = (l: any) => (l.rate ? l.total / (1 + l.rate / 100) : l.total);
  // Arriba va el nombre del comercio; en la factura, la razón social de ARCA debajo si es otra
  const comercio = storeName && storeName.toUpperCase() !== 'VENTRA POS' ? storeName : '';
  const titulo = comercio || emisor?.razonSocial || storeName;
  const razonAparte = !!(emisor?.razonSocial && comercio && emisor.razonSocial.trim().toUpperCase() !== comercio.trim().toUpperCase());

  // Letra según el rollo: en el de 58 mm, un poco más chica
  const pt = (n: number) => `${Math.round(n * (look.width === 58 ? 0.88 : 1) * 10) / 10}pt`;
  const row = { display: 'flex', justifyContent: 'space-between', gap: '6px' } as const;
  const dashed = { borderBottom: '1px dashed #000', paddingBottom: '6px' } as const;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', fontFamily: TICKET_FONT, fontSize: pt(10), lineHeight: 1.25, fontVariantNumeric: 'tabular-nums', color: '#000', background: '#fff', gap: '7px' }}>

      {/* Emisor: sale de la configuración fiscal, nunca inventado */}
      <div style={{ ...dashed, textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '1px' }}>
        {look.logo && <img src={look.logo} alt="" style={{ display: 'block', margin: '0 auto 4px auto', maxWidth: '70%', maxHeight: '22mm', width: 'auto', height: 'auto' }} />}
        <h4 style={{ margin: 0, fontSize: pt(15), fontWeight: 'bold', textTransform: 'uppercase' }}>
          {titulo}
        </h4>
        {!emisor && (look.address || look.phone) && (
          <>
            {look.address && <p style={{ margin: 0 }}>{look.address}</p>}
            {look.phone && <p style={{ margin: 0 }}>Tel.: {look.phone}</p>}
          </>
        )}
        {emisor && (
          <>
            {razonAparte && <p style={{ margin: 0, fontWeight: 'bold' }}>{emisor.razonSocial}</p>}
            {emisor.domicilio && <p style={{ margin: 0 }}>{emisor.domicilio}</p>}
            <p style={{ margin: 0, fontWeight: 'bold' }}>C.U.I.T.: {cuitAr(emisor.cuit)}</p>
            {emisor.iibb && <p style={{ margin: 0 }}>Ing. Brutos: {emisor.iibb}</p>}
            {emisor.inicioActividades && <p style={{ margin: 0 }}>Inicio de actividades: {fechaAr(emisor.inicioActividades)}</p>}
            <p style={{ margin: 0, fontWeight: 'bold', textTransform: 'uppercase' }}>{IVA_LABEL[emisor.ivaCondition] || emisor.ivaCondition}</p>
          </>
        )}
      </div>

      {/* Comprobante */}
      <div style={{ ...dashed, display: 'flex', flexDirection: 'column', gap: '2px' }}>
        {fiscal ? (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={{ border: '2px solid #000', width: '30px', height: '30px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: pt(18), fontWeight: 900, flexShrink: 0 }}>
                {letra}
              </div>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                <span style={{ fontWeight: 'bold', fontSize: pt(12) }}>{esNota ? 'NOTA DE CRÉDITO' : 'FACTURA'}</span>
                <span style={{ fontSize: pt(8.5) }}>COD. {String(fiscal.cbteTipo ?? '').padStart(3, '0')}</span>
              </div>
              <span style={{ fontSize: pt(8.5), fontWeight: 'bold' }}>{reprint ? 'REIMPRESIÓN' : 'ORIGINAL'}</span>
            </div>
            <div style={{ ...row, fontWeight: 'bold' }}>
              <span>Pto. Vta.-N°:</span>
              <span>{nro(fiscal.pointOfSale, fiscal.number)}</span>
            </div>
            <div style={row}>
              <span>Fecha de emisión:</span>
              <span>{fechaAr(fiscal.issueDate || fiscal.date)}</span>
            </div>
            {esNota && fiscal.assoc && (
              <div style={{ ...row, fontSize: pt(9.5) }}>
                <span>Anula:</span>
                <span style={{ textAlign: 'right' }}>
                  {(fiscal.assoc.type || '').replace('FACTURA_', 'Factura ')} {nro(fiscal.assoc.pointOfSale, fiscal.assoc.number)} del {fechaAr(fiscal.assoc.issueDate)}
                </span>
              </div>
            )}
          </>
        ) : (
          <div style={{ textAlign: 'center', border: '1px solid #000', padding: '3px 0', fontSize: pt(9.5), fontWeight: 'bold' }}>
            {reprint ? 'REIMPRESIÓN · ' : ''}DOCUMENTO NO VÁLIDO COMO FACTURA
          </div>
        )}
        <div style={{ ...row, flexWrap: 'wrap', gap: '0 6px', fontSize: pt(9.5) }}>
          <span style={{ whiteSpace: 'nowrap' }}>Ticket interno #{String(createdSale.saleNumber ?? '').padStart(6, '0')}</span>
          <span style={{ whiteSpace: 'nowrap' }}>{createdSale.createdAt ? new Date(createdSale.createdAt).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short', hour12: false }) : ''}</span>
        </div>
      </div>

      {/* Gastronomía: tipo de pedido bien grande (Mesa 4 / Para llevar / Delivery) */}
      {isOrderNote(createdSale.notes) && (
        <div style={{ border: '2px solid #000', padding: '4px 6px', margin: '4px 0' }}>
          <div style={{ textAlign: 'center', fontSize: pt(19), fontWeight: 'bold' }}>{String(createdSale.notes).split('\n')[0]}</div>
          {/* Aclaraciones de la comanda ("1x Pizza muzzarella: sin aceitunas") */}
          {String(createdSale.notes).split('\n').slice(1).filter((line: string) => !line.startsWith('Recargo +')).map((line: string, i: number) => (
            <div key={i} style={{ fontSize: pt(9.5), fontWeight: 'bold', marginTop: '2px' }}>» {line}</div>
          ))}
        </div>
      )}

      {/* Receptor */}
      {fiscal?.receptor && (
        <div style={{ ...dashed, display: 'flex', flexDirection: 'column', gap: '1px' }}>
          <div style={row}>
            <span>Cliente:</span>
            <span style={{ textAlign: 'right', fontWeight: 'bold' }}>{fiscal.receptor.name || 'Consumidor Final'}</span>
          </div>
          {fiscal.receptor.docNro && fiscal.receptor.docNro !== '0' && (
            <div style={row}>
              <span>{DOC_LABEL[fiscal.receptor.docTipo] || 'Doc.'}:</span>
              <span>{fiscal.receptor.docTipo === 80 ? cuitAr(fiscal.receptor.docNro) : fiscal.receptor.docNro}</span>
            </div>
          )}
          <div style={row}>
            <span style={{ whiteSpace: 'nowrap' }}>Cond. IVA:</span>
            <span style={{ textAlign: 'right' }}>{IVA_LABEL[fiscal.receptor.ivaCondition] || 'Consumidor Final'}</span>
          </div>
          {(() => {
            // La escuela (sucursal) a la que fue; si no se eligió, la de la ficha del cliente con CUIT o DNI
            const ficha = fiscal.receptor.docNro && fiscal.receptor.docNro !== '0'
              ? [createdSale?.client?.address, createdSale?.client?.locality].filter(Boolean).join(', ')
              : '';
            const dom = fiscal.receptor.address || ficha;
            return dom ? (
              <div style={row}>
                <span>Domicilio:</span>
                <span style={{ textAlign: 'right' }}>{dom}</span>
              </div>
            ) : null;
          })()}
        </div>
      )}

      {/* Detalle. En la A los importes van sin IVA, que se discrimina abajo */}
      <div style={{ ...dashed, display: 'flex', flexDirection: 'column', gap: '3px' }}>
        <div style={{ ...row, fontWeight: 'bold' }}>
          <span>DETALLE</span>
          <span>{esA ? 'NETO' : 'IMPORTE'}</span>
        </div>
        {lines.map((item: any, idx: number) => (
          <div key={idx}>
            <div style={{ ...row, fontWeight: 'bold' }}>
              {/* El nombre entero: si no entra, sigue en el renglón de abajo (nunca "…") */}
              <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                {cant(item)} x {item.productName || item.name}
              </span>
              <span style={{ whiteSpace: 'nowrap' }}>{formatPrice(esA ? neto(item) : item.total)}</span>
            </div>
            {Number(item.quantity) > 0 && Number(item.quantity) !== 1 && (
              <div style={{ fontSize: pt(8.5) }}>{Number.isInteger(Number(item.quantity)) ? '' : `${cant(item)} x `}{formatPrice((esA ? neto(item) : Number(item.total) + Math.max(0, Number(item.discount) || 0)) / Number(item.quantity))}{Number.isInteger(Number(item.quantity)) ? ' c/u' : ''}</div>
            )}
            {esA && item.rate ? <div style={{ fontSize: pt(8) }}>IVA {String(item.rate).replace('.', ',')}%</div> : null}
            {/* Descuento de este producto (promo o puesto a mano): el importe de arriba ya lo tiene restado */}
            {Number(item.discount) > 0.004 && (
              <div style={{ fontSize: pt(8.5) }}>Desc. −{formatPrice(Number(item.discount))}</div>
            )}
            {Number(item.packSize) > 1 && (
              <div style={{ fontSize: pt(8.5) }}>
                {(Number(item.quantity) / Number(item.packSize)).toLocaleString('es-AR', { maximumFractionDigits: 2 })} bulto(s) x{item.packSize}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Totales */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', fontWeight: 'bold', fontSize: pt(10.5) }}>
        {esA && (
          <>
            <div style={row}>
              <span>Neto gravado:</span>
              <span>{formatPrice(fiscal.neto)}</span>
            </div>
            {(fiscal.ivaDetail || []).map((l: any) => (
              <div key={l.rate} style={{ ...row, fontSize: pt(10) }}>
                <span>IVA {String(l.rate).replace('.', ',')}%:</span>
                <span>{formatPrice(l.amount)}</span>
              </div>
            ))}
          </>
        )}
        {/* Recargo puesto a mano al cobrar: ya está sumado en los importes de arriba */}
        {String(createdSale.notes || '').split('\n').filter((line: string) => line.startsWith('Recargo +') || line.startsWith('Redondeo ')).map((line: string, i: number) => (
          <div key={`rec-${i}`} style={{ fontSize: pt(9.5), fontWeight: 'normal' }}>Incluye {line.charAt(0).toLowerCase() + line.slice(1)}</div>
        ))}
        <div style={{ ...row, flexWrap: 'wrap', fontSize: pt(17), fontWeight: 900, borderTop: '2px solid #000', paddingTop: '4px' }}>
          <span>TOTAL</span>
          <span>{formatPrice(total)}</span>
        </div>

        {/* Pagó una parte y el resto quedó a cuenta corriente */}
        {(() => {
          const pays: any[] = createdSale?.payments || [];
          const debt = pays.filter((p) => p.method === 'DEBT').reduce((t, p) => t + Number(p.amount || 0), 0);
          const paid = pays.filter((p) => p.method !== 'DEBT').reduce((t, p) => t + Number(p.amount || 0), 0);
          if (debt <= 0 || paid <= 0) return null;
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1px', fontSize: pt(10.5), fontWeight: 'bold' }}>
              <div style={row}><span>PAGÓ:</span><span>{formatPrice(paid)}</span></div>
              <div style={row}><span>QUEDA A CUENTA:</span><span>{formatPrice(debt)}</span></div>
            </div>
          );
        })()}

        {/* Factura A a un monotributista (RG 5003): el IVA solo le sirve para su régimen */}
        {esA && fiscal?.receptor?.ivaCondition === 'MONOTRIBUTO' && (
          <div style={{ border: '1px solid #000', padding: '3px 4px', marginTop: '3px', fontSize: pt(8), fontWeight: 'normal' }}>
            El crédito fiscal discriminado en el presente comprobante sólo podrá ser computado a efectos del Régimen de Sostenimiento e Inclusión Fiscal para Pequeños Contribuyentes de la Ley N° 27.618.
          </div>
        )}

        {/* Ley 27.743: el IVA que el consumidor paga dentro del precio */}
        {esB && (
          <div style={{ border: '1px solid #000', padding: '3px 4px', marginTop: '3px', fontSize: pt(8.5), fontWeight: 'normal', display: 'flex', flexDirection: 'column', gap: '1px' }}>
            <span style={{ fontWeight: 'bold' }}>Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)</span>
            <div style={row}><span>IVA contenido:</span><span>{formatPrice(fiscal.iva || 0)}</span></div>
            <div style={row}><span>Otros impuestos nacionales indirectos:</span><span>{formatPrice(0)}</span></div>
          </div>
        )}

        {/* Lo que se cobró pero no es venta propia (pagos de cuenta, cargas virtuales) */}
        {fiscal && excluded.length > 0 && (
          <div style={{ borderTop: '1px dashed #000', paddingTop: '4px', marginTop: '3px', fontSize: pt(9.5), fontWeight: 'normal', display: 'flex', flexDirection: 'column', gap: '1px' }}>
            <span style={{ fontWeight: 'bold' }}>Otros conceptos (no incluidos en el comprobante):</span>
            {excluded.map((l: any, i: number) => (
              <div key={i} style={row}><span style={{ textTransform: 'uppercase' }}>{l.name}</span><span>{formatPrice(l.total)}</span></div>
            ))}
            <div style={{ ...row, fontWeight: 'bold', fontSize: pt(10.5) }}>
              <span>TOTAL COBRADO:</span>
              <span>{formatPrice(createdSale.total)}</span>
            </div>
          </div>
        )}
      </div>

      {/* CAE y QR: sin esto el comprobante no cumple */}
      {fiscal && (
        <div style={{ borderTop: '1px dashed #000', paddingTop: '6px', display: 'flex', flexDirection: look.width === 58 ? 'column' : 'row', gap: '6px', alignItems: 'center', textAlign: look.width === 58 ? 'center' : 'left' }}>
          {/* En 58 mm el CAE va abajo del QR: al lado no entra entero */}
          {invoiceQr && <img src={invoiceQr} alt="QR" style={{ width: '24mm', height: '24mm' }} />}
          <div style={{ flex: 1, fontSize: pt(9.5), display: 'flex', flexDirection: 'column', gap: '2px' }}>
            <div style={{ fontWeight: 'bold' }}>CAE N°: {fiscal.cae}</div>
            <div>Vto. CAE: {fiscal.caeExpiresAt ? new Date(fiscal.caeExpiresAt).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }) : '—'}</div>
            <div style={{ fontSize: pt(8) }}>{(fiscal.environment || emisor?.environment) === 'PRACTICA' ? 'Simulado por Ventra (no fue a ARCA)' : 'Comprobante autorizado por ARCA'}</div>
            {(fiscal.environment || emisor?.environment) === 'PRACTICA' && (
              <div style={{ fontWeight: 'bold', border: '1px solid #000', padding: '2px', textAlign: 'center', marginTop: '2px' }}>
                PRÁCTICA · SIN VALIDEZ FISCAL
              </div>
            )}
            {(fiscal.environment || emisor?.environment) === 'HOMOLOGACION' && (
              <div style={{ fontWeight: 'bold', border: '1px solid #000', padding: '2px', textAlign: 'center', marginTop: '2px' }}>
                COMPROBANTE DE PRUEBA · SIN VALIDEZ FISCAL
              </div>
            )}
          </div>
        </div>
      )}

      <p style={{ margin: 0, fontSize: pt(8.5), textAlign: 'center', borderTop: '1px dashed #000', paddingTop: '8px', fontWeight: 'bold' }}>
        {look.footer || `¡Muchas gracias por su compra! - ${storeName}`}
      </p>

      {pickedUpBy && (
        <div style={{ borderTop: '1px dashed #000', paddingTop: '6px', fontSize: pt(9.5) }}>
          <div style={{ ...row, marginBottom: '8px' }}>
            <span style={{ fontWeight: 'bold' }}>RETIRADO POR:</span>
            <span style={{ fontWeight: 'bold', textTransform: 'uppercase' }}>{pickedUpBy}</span>
          </div>
          <div style={{ borderBottom: '1px solid #000', width: '70%', margin: '18px auto 4px auto' }} />
          <div style={{ textAlign: 'center', fontSize: pt(8) }}>Firma y Aclaración de Quien Retira</div>
        </div>
      )}

      {/* QR del comercio: su tienda online o su WhatsApp (no va en la factura, que ya lleva el de ARCA) */}
      {look.qr && !fiscal && (
        <div style={{ borderTop: '1px dashed #000', paddingTop: '6px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
          <img src={look.qr} alt="" style={{ width: look.width === 58 ? '24mm' : '28mm', height: look.width === 58 ? '24mm' : '28mm' }} />
          <span style={{ fontWeight: 'bold', fontSize: pt(9.5) }}>{look.qrLabel}</span>
        </div>
      )}

      <p style={{ margin: 0, fontSize: pt(8), textAlign: 'center' }}>Sistema Ventra · ventra.store</p>
    </div>
  );
}
