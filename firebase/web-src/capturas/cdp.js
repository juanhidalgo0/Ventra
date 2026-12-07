// Maneja un Chrome sin ventana (sin instalar nada: usa el WebSocket de Node) para sacar las capturas
// de las páginas por rubro y revisar cómo se ven. abrir({ancho,alto,escala,celular}) → pestaña.
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function navegador() {
  const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'ventra-cap-'));
  const p = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${perfil}`, 'about:blank'], { stdio: 'ignore' });
  let puerto;
  for (let i = 0; i < 100 && !puerto; i++) { await espera(100); try { puerto = fs.readFileSync(path.join(perfil, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch {} }
  if (!puerto) throw new Error('Chrome no arrancó');
  async function abrir({ ancho = 390, alto = 844, escala = 2, celular = true, quieto = false } = {}) {
    const t = await (await fetch(`http://127.0.0.1:${puerto}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r) => { ws.onopen = r; });
    let n = 0; const pend = new Map(), avisos = [];
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.id) { const q = pend.get(d.id); pend.delete(d.id); d.error ? q.no(new Error(d.error.message)) : q.si(d.result); }
      else if (d.method === 'Runtime.exceptionThrown') avisos.push('EXCEPCIÓN ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text));
      else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') avisos.push('ERROR ' + d.params.args.map((a) => a.value || a.description).join(' '));
      else if (d.method === 'Network.responseReceived' && d.params.response.status >= 400) avisos.push(d.params.response.status + ' ' + d.params.response.url);
    };
    const cmd = (method, params = {}) => new Promise((si, no) => { const id = ++n; pend.set(id, { si, no }); ws.send(JSON.stringify({ id, method, params })); });
    await cmd('Page.enable'); await cmd('Runtime.enable'); await cmd('Network.enable');
    await cmd('Emulation.setDeviceMetricsOverride', { width: ancho, height: alto, deviceScaleFactor: escala, mobile: celular });
    if (celular) await cmd('Emulation.setTouchEmulationEnabled', { enabled: true });
    if (quieto) await cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    const tab = {
      avisos, cmd, espera,
      ir: async (url, ms = 1500) => { await cmd('Page.navigate', { url }); await espera(ms); },
      js: async (expr) => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; },
      foto: async (archivo, op = {}) => { const r = await cmd('Page.captureScreenshot', { format: 'png', ...op }); fs.mkdirSync(path.dirname(archivo), { recursive: true }); fs.writeFileSync(archivo, Buffer.from(r.data, 'base64')); },
      // Página entera: recorre hasta abajo (para que aparezca lo que aparece al bajar) y saca todo junto
      entera: async (archivo) => {
        const h = await tab.js('document.documentElement.scrollHeight');
        for (let y = 0; y < h; y += Math.round(alto * 0.6)) { await tab.js(`window.scrollTo({top:${y},behavior:"instant"})`); await espera(140); }
        await espera(900); await tab.js('window.scrollTo({top:0,behavior:"instant"})'); await espera(250);
        const H = await tab.js('document.documentElement.scrollHeight');
        await tab.foto(archivo, { captureBeyondViewport: true, clip: { x: 0, y: 0, width: ancho, height: H, scale: 1 } });
        return H;
      },
      cerrar: async () => { ws.close(); await fetch(`http://127.0.0.1:${puerto}/json/close/${t.id}`).catch(() => {}); },
    };
    return tab;
  }
  return { abrir, cerrar: async () => { p.kill(); await espera(400); try { fs.rmSync(perfil, { recursive: true, force: true }); } catch {} } };
}
module.exports = { navegador, espera };
