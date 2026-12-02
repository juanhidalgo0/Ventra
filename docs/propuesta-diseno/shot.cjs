// node docs/propuesta-diseno/shot.cjs caja 1440 900
const p = require('C:/Users/PC/Desktop/Kiosco/firebase/functions/node_modules/puppeteer-core');
const path = require('path');
(async () => {
  const [name, w, h] = process.argv.slice(2);
  const b = await p.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--allow-file-access-from-files'] });
  const pg = await b.newPage();
  await pg.setViewport({ width: +w, height: +h, deviceScaleFactor: 2 });
  await pg.goto('file:///' + path.join(__dirname, name + '.html').replace(/\\/g, '/'), { waitUntil: 'networkidle0' });
  await pg.evaluate(() => document.fonts.ready);
  await new Promise(r => setTimeout(r, 600));
  await pg.screenshot({ path: path.join(__dirname, name + '.png') });
  await b.close();
})();
