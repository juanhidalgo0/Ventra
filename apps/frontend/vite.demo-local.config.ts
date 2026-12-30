// DEMO EN EL NAVEGADOR (sin servidor): la app entera con la API contestada en el navegador
// (src/demo/local) y Firebase local (src/demo/firebase). Nada sale a la nube.
//   Probar:   npx vite --config vite.demo-local.config.ts      (abre /demo.html)
//   Compilar: npx vite build --config vite.demo-local.config.ts (queda en dist-demo/)
// Cómo se publica: docs/demo-navegador.md
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';

process.chdir(__dirname);

const APP_VERSION = (() => {
  try { return JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8')).version || ''; } catch { return ''; }
})();

const firebaseLocal = ['app', 'auth', 'firestore', 'storage', 'messaging'].map((m) => ({
  find: new RegExp(`^firebase/${m}$`),
  replacement: path.resolve(__dirname, `./src/demo/firebase/${m}.ts`),
}));

export default defineConfig({
  base: './',
  plugins: [
    react(),
    // Se publica dentro de una carpeta (ventra.store/demo/): las imágenes que el código pide desde
    // la raíz ("/ventri/…", "/ventra-logo.png") pasan a relativas, así salen de la carpeta de la demo
    {
      name: 'demo-public-relative',
      apply: 'build',
      transform(code, id) {
        if (id.includes('node_modules')) return null;
        const out = code.replace(/(["'`])\/(ventri\/|ventra-logo(?:-256)?\.png|godelivery-logo\.jpg|product-placeholder\.png)/g, '$1./$2');
        return out === code ? null : { code: out, map: null };
      },
    },
    // demo.html queda como index.html en la carpeta publicada
    {
      name: 'demo-index',
      apply: 'build',
      enforce: 'post',
      generateBundle(_o, bundle) {
        const page = bundle['demo.html'];
        if (page) { page.fileName = 'index.html'; }
      },
    },
  ],
  define: { __VENTRA_DEMO__: 'true', __VENTRA_DEMO_LOCAL__: 'true', __APP_VERSION__: JSON.stringify(APP_VERSION) },
  resolve: {
    alias: [
      { find: '@', replacement: path.resolve(__dirname, './src') },
      ...firebaseLocal,
      { find: /^socket\.io-client$/, replacement: path.resolve(__dirname, './src/demo/local/socketio.ts') },
    ],
  },
  build: {
    outDir: 'dist-demo',
    emptyOutDir: true,
    rollupOptions: { input: path.resolve(__dirname, 'demo.html') },
  },
  server: { port: 5182, host: true, strictPort: true, open: false },
  preview: { port: 5183, host: true, strictPort: true },
});
