// Pasa diseno.html a los BMP del instalador (24 bits), en 1x, 1,5x y 2x.
// Uso: node src-tauri/windows/instalador/render.cjs   (necesita Chrome y el ffmpeg de marketing/remotion)
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const dir = __dirname;
const root = path.resolve(dir, '../../..');
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
const ffmpeg = path.join(root, 'marketing/remotion/node_modules/ffmpeg-static/ffmpeg.exe');
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ventra-inst-'));
const html = 'file:///' + path.join(dir, 'diseno.html').replace(/\\/g, '/');
for (const p of ['bienvenida', 'final', 'instalando']) {
  const tam = p === 'instalando' ? '452,150' : '497,314';
  for (const [esc, suf] of [[1, '100'], [1.25, '125'], [1.5, '150'], [1.75, '175'], [2, '200']]) {
    const png = path.join(tmp, `${p}-${suf}.png`);
    execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files',
      `--force-device-scale-factor=${esc}`, `--window-size=${tam}`, '--virtual-time-budget=3000', `--screenshot=${png}`, `${html}?p=${p}`], { stdio: 'ignore' });
    execFileSync(ffmpeg, ['-loglevel', 'error', '-y', '-i', png, '-pix_fmt', 'bgr24', path.join(dir, `${p}-${suf}.bmp`)]);
  }
}
console.log('listo:', tmp);
