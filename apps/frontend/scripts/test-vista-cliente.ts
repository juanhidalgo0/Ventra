/**
 * La "Vista del cliente" arma la página de la tienda reemplazando algunas piezas por texto. Si la
 * tienda cambia una de esas piezas, la vista queda en blanco ("No se pudo armar la vista previa"),
 * como pasó desde el 16/12. Correr después de tocar firebase/tienda/index.html.
 */
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { buildPreviewHtml } from '../src/services/clientPreviewHtml';

const raw = readFileSync(new URL('../../../firebase/tienda/index.html', import.meta.url), 'utf8');
for (const section of ['tienda', 'turnos'] as const) {
  // La página puede venir con saltos de línea de Windows o de Linux
  for (const page of [raw.replace(/\r\n/g, '\n'), raw.replace(/\r?\n/g, '\r\n')]) {
    const html = buildPreviewHtml(page, section);
    assert.ok(html, `la vista de ${section} se arma`);
    assert.ok(!html!.includes('firebase-firestore-compat.js'), 'no carga Firebase de verdad');
    assert.ok(html!.includes('if(!viaApp&&c.whatsappNumber) window.__previewWhatsApp(url);'), 'el pedido de prueba no abre WhatsApp y respeta la condición');
    assert.ok(!/window\.location\.href\s*=\s*url;/.test(html!), 'no queda ningún salto a WhatsApp');
    assert.ok(html!.includes(`window.__PREVIEW_HASH=${section === 'turnos' ? '"#turnos"' : '""'}`));
  }
}
console.log('OK: la vista del cliente se arma (tienda y turnos)');
