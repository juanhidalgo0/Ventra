import { Injectable } from '@nestjs/common';
import axios from 'axios';
import { SubscriptionService } from '../subscription/subscription.service';

const FUNCTIONS_URL = process.env.VENTRA_FUNCTIONS_URL || 'https://us-central1-ventra-9cba5.cloudfunctions.net';
const TTL_MS = 60 * 60 * 1000;

export interface SharedBarcode { name: string | null; imageUrl: string | null; votes: number }
/** Mapa compartido entre comercios (firebase/functions/supplier-codes.js) */
export interface SharedSupplierCode { barcode: string; name: string | null; unitsPerPack: number | null; votes: number; rivals: number; confidence: 'alta' | 'sugerencia' | 'contradice'; mine?: boolean }

/**
 * Catálogo compartido entre los comercios de Ventra (función ventraBarcodes en la nube): cuando
 * un dueño confirma un producto (nombre y foto de un código de barras), ese dato queda verificado
 * y le llega primero al próximo comercio que escanee el mismo código. Sin vinculación o sin
 * internet no hace nada (la búsqueda sigue con los supermercados).
 */
@Injectable()
export class SharedCatalogService {
  private cache = new Map<string, { at: number; value: SharedBarcode | null }>();

  constructor(private subscription: SubscriptionService) {}

  /** Catálogo inicial del rubro: los más vendidos de los últimos 90 días entre todos los comercios */
  async initialCatalog(rubro: string): Promise<{ items: { barcode: string | null; name: string; category: string | null; unit: string; imageUrl: string | null; rank: number }[] }> {
    const creds = this.subscription.getDeviceCredentials();
    if (!creds) return { items: [] };
    try {
      const { data } = await axios.post(`${FUNCTIONS_URL}/ventraInitialCatalog`, { ...creds, rubro }, { timeout: 15000 });
      return { items: Array.isArray(data?.items) ? data.items : [] };
    } catch {
      return { items: [] };
    }
  }

  async get(barcode: string): Promise<SharedBarcode | null> {
    const hit = this.cache.get(barcode);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
    const creds = this.subscription.getDeviceCredentials();
    if (!creds) return null;
    try {
      const { data } = await axios.post(`${FUNCTIONS_URL}/ventraBarcodes`, { ...creds, action: 'get', barcodes: [barcode] }, { timeout: 2500 });
      const value: SharedBarcode | null = data?.items?.[barcode] || null;
      this.cache.set(barcode, { at: Date.now(), value });
      return value;
    } catch {
      return null; // sin conexión o sin la función: se sigue sin el catálogo compartido
    }
  }

  /**
   * Mapa compartido código del proveedor → código de barras (tanda 3 de boletas): los códigos de una
   * boleta que no se encontraron. Sin vinculación o sin internet: vacío, sin error (sigue como siempre).
   */
  async supplierCodes(cuit: string, codes: string[]): Promise<Record<string, SharedSupplierCode>> {
    const c = String(cuit || '').replace(/\D/g, '');
    const list = [...new Set(codes.map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 200);
    if (c.length !== 11 || !list.length) return {};
    const creds = this.subscription?.getDeviceCredentials();
    if (!creds) return {};
    try {
      const { data } = await axios.post(`${FUNCTIONS_URL}/ventraBarcodes`, { ...creds, action: 'supplierGet', cuit: c, codes: list }, { timeout: 4000 });
      return data?.items || {};
    } catch {
      return {};
    }
  }

  /**
   * Productos nuevos de una boleta sin código de barras (tanda 7.1): por cada nombre, hasta 3 códigos del
   * catálogo compartido con nombre parecido (y el mismo tamaño). Son sugerencias: el dueño elige con un toque.
   */
  async searchNames(names: string[]): Promise<{ barcode: string; name: string; votes: number; score: number }[][]> {
    const list = names.map((n) => String(n || '').trim()).slice(0, 40);
    if (!list.some(Boolean)) return list.map(() => []);
    const creds = this.subscription?.getDeviceCredentials();
    if (!creds) return list.map(() => []);
    try {
      const { data } = await axios.post(`${FUNCTIONS_URL}/ventraBarcodes`, { ...creds, action: 'searchName', names: list }, { timeout: 5000 });
      return Array.isArray(data?.results) ? data.results : list.map(() => []);
    } catch {
      return list.map(() => []);
    }
  }

  /**
   * La foto de un producto cargado sin código (o con un código que nadie tiene), por su nombre en el
   * catálogo compartido: la de otro comercio con un nombre casi igual y el mismo tamaño ("camel legend
   * box x20" encuentra "CAMEL LEGEND BOX 20", no el de 10). Si no hay una bien parecida, null.
   */
  async photoByName(name: string): Promise<string | null> {
    const n = String(name || '').trim();
    if (n.length < 4) return null;
    const [hits] = await this.searchNames([n]);
    for (const h of (hits || []) as { barcode: string; score: number; imageUrl?: string | null }[]) {
      if (h.score < 0.8) continue;
      // La nube vieja no manda la foto en la búsqueda: se pide por el código
      const url = h.imageUrl !== undefined ? h.imageUrl : (await this.get(h.barcode))?.imageUrl;
      if (url) return url;
    }
    return null;
  }

  /** Lo que asoció el dueño al confirmar una compra: su voto en el mapa compartido. Nunca precios ni cantidades. */
  async confirmSupplierCodes(cuit: string, items: { code?: string; barcode?: string | null; name?: string; unitsPerPack?: number }[]): Promise<void> {
    const c = String(cuit || '').replace(/\D/g, '');
    const clean = items.map((i) => ({ code: String(i.code || '').trim(), barcode: String(i.barcode || '').trim(), name: String(i.name || '').trim().slice(0, 120), unitsPerPack: Number(i.unitsPerPack) || 0 }))
      .filter((i) => i.code && /^\d{8,14}$/.test(i.barcode));
    if (c.length !== 11 || !clean.length) return;
    const creds = this.subscription?.getDeviceCredentials();
    if (!creds) return;
    try {
      await axios.post(`${FUNCTIONS_URL}/ventraBarcodes`, { ...creds, action: 'supplierConfirm', cuit: c, items: clean.slice(0, 200) }, { timeout: 8000 });
    } catch { /* se pierde ese voto: no es crítico */ }
  }

  /**
   * Fotos guardadas en la base (las de un catálogo PDF): la nube las sube y vota con su enlace, así le
   * llegan al próximo comercio que cargue el mismo código. Solo códigos de barras de verdad, de a 10
   * por llamada. Devuelve cuántas quedaron compartidas.
   */
  async share(items: { barcode: string; name?: string | null; dataUrl: string }[], strict = false): Promise<number> {
    const creds = this.subscription.getDeviceCredentials();
    if (!creds || !items.length) return 0;
    let shared = 0;
    for (let i = 0; i < items.length; i += 10) {
      const part = items.slice(i, i + 10).map((x) => ({ barcode: x.barcode, name: String(x.name || '').trim().slice(0, 120) || null, dataUrl: x.dataUrl }));
      try {
        const { data } = await axios.post(`${FUNCTIONS_URL}/ventraBarcodes`, { ...creds, action: 'share', items: part }, { timeout: 30000 });
        shared += Number(data?.saved) || 0;
        for (const x of part) this.cache.delete(x.barcode);
      } catch (e) {
        if (strict) throw e; // strict: quien llama reintenta después (ver PhotoShareService)
        /* sin conexión o la nube sin esta versión: esas fotos no se comparten, no es crítico */
      }
    }
    return shared;
  }

  /** Lo confirmó el dueño: suma su voto. La foto solo si es un enlace (no las guardadas en la base). */
  async confirm(items: { barcode?: string | null; name?: string | null; imageUrl?: string | null }[], strict = false): Promise<void> {
    const clean = items
      .map((i) => ({ barcode: String(i.barcode || '').trim(), name: String(i.name || '').trim().slice(0, 120), imageUrl: /^https:\/\//.test(String(i.imageUrl || '')) ? String(i.imageUrl).slice(0, 500) : null }))
      .filter((i) => /^\d{8,14}$/.test(i.barcode) && (i.name || i.imageUrl));
    if (!clean.length) return;
    const creds = this.subscription.getDeviceCredentials();
    if (!creds) return;
    try {
      await axios.post(`${FUNCTIONS_URL}/ventraBarcodes`, { ...creds, action: 'confirm', items: clean.slice(0, 50) }, { timeout: 8000 });
      for (const i of clean) this.cache.delete(i.barcode);
    } catch (e) {
      if (strict) throw e;
      /* se pierde ese voto: no es crítico */
    }
  }

  /** ¿La caja está vinculada a una cuenta? Sin eso no se puede hablar con el catálogo compartido */
  linked(): boolean {
    return !!this.subscription.getDeviceCredentials();
  }
}
