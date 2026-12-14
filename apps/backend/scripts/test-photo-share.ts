/**
 * Pruebas de las fotos compartidas entre comercios: qué fotos se mandan al catálogo compartido
 * (photo-share.service pickToShare) y la foto por nombre (shared-catalog.service photoByName).
 *
 *   npm run test:fotos
 */
import * as assert from 'assert';
import { pickToShare } from '../src/modules/products/photo-share.service';
import { SharedCatalogService } from '../src/modules/products/shared-catalog.service';

const EAN = '7790580660000'; // dígito verificador correcto
const JPG = 'data:image/jpeg;base64,' + 'A'.repeat(200);

async function main() {
  // ─── Qué se manda ───
  {
    const r = pickToShare([
      { barcode: EAN, name: 'Camel Legend Box 20', imageUrl: JPG },
      { barcode: '12345', name: 'Código interno', imageUrl: JPG },
      { barcode: null, name: 'Sin código', imageUrl: JPG },
      { barcode: '7790070410016', name: 'Con enlace', imageUrl: 'https://x.com/a.jpg' },
      { barcode: '7790070410023', name: 'Genérica', imageUrl: 'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=400&q=80' },
      { barcode: '7790070410030', name: 'Muy grande', imageUrl: 'data:image/jpeg;base64,' + 'A'.repeat(600_000) },
    ], {});
    assert.deepStrictEqual(r.files.map((f) => f.barcode), [EAN], 'la foto guardada con código de barras de verdad va como archivo');
    assert.deepStrictEqual(r.links.map((f) => f.barcode), ['7790070410016'], 'los enlaces van como enlace');
    assert.strictEqual(Object.keys(r.hashes).length, 2);

    // La misma foto no se vuelve a mandar; si cambia, sí
    const again = pickToShare([{ barcode: EAN, name: 'x', imageUrl: JPG }], r.hashes);
    assert.strictEqual(again.files.length, 0, 'la misma foto no se manda dos veces');
    const changed = pickToShare([{ barcode: EAN, name: 'x', imageUrl: JPG + 'B' }], r.hashes);
    assert.strictEqual(changed.files.length, 1, 'si el dueño cambió la foto, se manda la nueva');
  }

  // ─── Foto por nombre en el catálogo compartido ───
  {
    const sub: any = { getDeviceCredentials: () => ({ deviceId: 'd', deviceSecret: 's' }) };
    const svc = new SharedCatalogService(sub);
    (svc as any).searchNames = async () => [[
      { barcode: '1', name: 'parecido', score: 0.7, imageUrl: 'https://a/poco.jpg', votes: 3 },
      { barcode: '2', name: 'CAMEL LEGEND BOX 20', score: 1.15, imageUrl: 'https://a/camel.jpg', votes: 1 },
    ]];
    assert.strictEqual(await svc.photoByName('camel legend box x20'), 'https://a/camel.jpg', 'toma la de nombre casi igual, no la parecida');

    (svc as any).searchNames = async () => [[{ barcode: '3', name: 'x', score: 0.9, votes: 1 }]];
    (svc as any).get = async (b: string) => (b === '3' ? { name: 'x', imageUrl: 'https://a/vieja.jpg', votes: 1 } : null);
    assert.strictEqual(await svc.photoByName('algo con nombre'), 'https://a/vieja.jpg', 'con la nube vieja pide la foto por el código');

    (svc as any).searchNames = async () => [[]];
    assert.strictEqual(await svc.photoByName('nada parecido'), null);
    assert.strictEqual(await svc.photoByName('ab'), null, 'un nombre muy corto no busca');
  }

  console.log('OK fotos compartidas');
}

main().catch((e) => { console.error(e); process.exit(1); });
