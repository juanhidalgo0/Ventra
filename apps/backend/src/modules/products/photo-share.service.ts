import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { resolveProductImage } from '../../database/product-images';
import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import { PrismaService } from '../../database/prisma.service';
import { SharedCatalogService } from './shared-catalog.service';
import { isBarcode } from '../purchases/invoice-reader/barcode-check';

const GENERIC = 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=400&q=80';
const BATCH = 30;
const FIRST_MS = 2 * 60 * 1000; // después de prender: no compite con el arranque
const BACKLOG_MS = 3 * 60 * 1000; // mientras haya fotos viejas por mandar
const IDLE_MS = 15 * 60 * 1000; // al día: solo las nuevas o cambiadas
const MAX_DATA_URL = 530_000; // ~400 KB de foto, el tope de la nube (barcodes.js SHARE_MAX_BYTES)

/** Cuánto se mandó: hasta qué producto (por fecha de cambio) y la huella de cada foto ya compartida */
interface State { cursorAt: string | null; cursorId: string | null; sent: Record<string, string> }

/**
 * Las fotos de cada comercio van solas al catálogo compartido, para que la base de fotos reales crezca
 * con cada caja. Toda foto de un producto con código de barras de verdad: la sacada con la cámara, la
 * de un PDF, la que eligió el dueño o la que trajo la búsqueda. Primero las que ya había (de a 30) y
 * después las nuevas o cambiadas. Cada comercio vota una vez por código: gana la foto con más votos
 * (firebase/functions/barcodes.js best).
 *
 * Recorre por fecha de cambio y guarda hasta dónde llegó (ventra-photo-share.json): no relee todo.
 * Sin vinculación o sin internet no avanza y reintenta en la próxima vuelta.
 */
@Injectable()
export class PhotoShareService implements OnModuleInit, OnModuleDestroy {
  private readonly file = path.join(process.cwd(), 'ventra-photo-share.json');
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(private prisma: PrismaService, private shared: SharedCatalogService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.VENTRA_PHOTO_SHARE === '0') return;
    this.schedule(FIRST_MS);
  }

  onModuleDestroy() {
    if (this.timer) clearTimeout(this.timer);
  }

  private schedule(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.tick().then((more) => this.schedule(more ? BACKLOG_MS : IDLE_MS), () => this.schedule(IDLE_MS));
    }, ms);
    this.timer.unref?.();
  }

  private load(): State {
    try {
      const s = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return { cursorAt: s.cursorAt || null, cursorId: s.cursorId || null, sent: s.sent && typeof s.sent === 'object' ? s.sent : {} };
    } catch {
      return { cursorAt: null, cursorId: null, sent: {} };
    }
  }

  private save(s: State) {
    try { fs.writeFileSync(this.file, JSON.stringify(s)); } catch { /* sin disco: se reintenta, la nube no duplica votos */ }
  }

  /** Una vuelta: hasta 30 productos con foto cambiados desde la última. true si quedan más por mandar */
  async tick(): Promise<boolean> {
    if (this.running || !this.shared.linked()) return false;
    this.running = true;
    try {
      const state = this.load();
      const after = state.cursorAt ? new Date(state.cursorAt) : null;
      const found = await this.prisma.product.findMany({
        where: {
          barcode: { not: null },
          imageUrl: { not: null },
          NOT: [{ imageUrl: '' }, { imageUrl: GENERIC }],
          ...(after ? { OR: [{ updatedAt: { gt: after } }, { updatedAt: after, id: { gt: state.cursorId || '' } }] } : {}),
        },
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
        take: BATCH,
        select: { id: true, barcode: true, name: true, imageUrl: true, updatedAt: true },
      });
      if (!found.length) return false;
      // Las fotos guardadas en la caja: la foto en sí (vive en product_images), no el enlace local
      const rows = await Promise.all(found.map(async (r) => ({ ...r, imageUrl: await resolveProductImage(this.prisma, r.imageUrl) })));

      const pick = pickToShare(rows, state.sent);
      if (pick.files.length) await this.shared.share(pick.files, true);
      if (pick.links.length) await this.shared.confirm(pick.links, true);

      Object.assign(state.sent, pick.hashes);
      const last = rows[rows.length - 1];
      state.cursorAt = last.updatedAt.toISOString();
      state.cursorId = last.id;
      this.save(state);
      if (pick.files.length || pick.links.length) console.log(`[PhotoShare] Fotos compartidas con los demás comercios: ${pick.files.length + pick.links.length}`);
      return rows.length === BATCH;
    } catch {
      return false; // sin internet o la nube no respondió: no avanza, se reintenta en la próxima vuelta
    } finally {
      this.running = false;
    }
  }
}

/**
 * De una tanda de productos, qué fotos mandar: solo con código de barras de verdad y si la foto no es
 * la misma que ya se mandó para ese código. Las guardadas en la base van como archivo; los enlaces,
 * como enlace. Pura (la usa la prueba).
 */
export function pickToShare(
  rows: { barcode: string | null; name: string | null; imageUrl: string | null }[],
  sent: Record<string, string>,
) {
  const files: { barcode: string; name: string | null; dataUrl: string }[] = [];
  const links: { barcode: string; name: string | null; imageUrl: string }[] = [];
  const hashes: Record<string, string> = {};
  for (const r of rows) {
    const barcode = String(r.barcode || '').trim();
    const img = String(r.imageUrl || '');
    if (!isBarcode(barcode) || !img || img === GENERIC) continue;
    const h = createHash('sha1').update(img).digest('hex').slice(0, 12);
    if (sent[barcode] === h || hashes[barcode] === h) continue;
    if (/^data:image\/(jpeg|png|webp);base64,/.test(img) && img.length <= MAX_DATA_URL) files.push({ barcode, name: r.name, dataUrl: img });
    else if (/^https:\/\//.test(img)) links.push({ barcode, name: r.name, imageUrl: img });
    else continue;
    hashes[barcode] = h;
  }
  return { files, links, hashes };
}
