// реальный Chrome: rotatexy (3D) и mandelbrot — что видит юзер
const path = require('path');
const fs = require('fs');
const CHROME = '/tmp/pptr/chrome-headless-shell-linux64/chrome-headless-shell';
const puppeteer = require('/home/user/multicode/node_modules/puppeteer-core');
(async () => {
  const b = await puppeteer.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const pg = await b.newPage();
  const errs = [];
  pg.on('pageerror', e => errs.push(String(e)));
  await pg.setViewport({ width: 1280, height: 800 });
  await pg.goto('file://' + path.resolve('/home/user/multicode/index.html'));
  await new Promise(r => setTimeout(r, 1200));

  // rotatexy в java
  const src = fs.readFileSync('tests/_t43/rotatexy.pde', 'utf8');
  await pg.evaluate(s => { IDE.app.setLanguage('java'); IDE.editor.setText(s); }, src);
  await pg.click('#btnRun');
  await new Promise(r => setTimeout(r, 1200));
  let r1 = await pg.evaluate(() => ({
    frames: IDE.gfx.frameCount,
    err: (document.getElementById('consoleOut').textContent.match(/[✗⚠][^\n]*/g) || []).slice(0, 2)
  }));
  console.log('rotatexy (java): ' + JSON.stringify(r1));
  await pg.click('#btnStop');

  // тот же код, но язык ПО УМОЛЧАНИЮ (python) — типичный сценарий юзера
  await pg.evaluate(s => {
    IDE.app.setLanguage('python');
    IDE.editor.setText(s);
  }, src);
  await pg.click('#btnRun');
  await new Promise(r => setTimeout(r, 800));
  let r2 = await pg.evaluate(() => ({
    frames: IDE.gfx.frameCount,
    banner: (document.getElementById('errBannerText') || {}).textContent || ''
  }));
  console.log('rotatexy (python по умолчанию): ' + JSON.stringify(r2).slice(0, 200));

  // mandelbrot в java — пиксели: что на холсте?
  const mb = fs.readFileSync('tests/_t43/mandelbrot.pde', 'utf8');
  await pg.evaluate(s => { IDE.app.setLanguage('java'); IDE.editor.setText(s); }, mb);
  await pg.click('#btnRun');
  await new Promise(r => setTimeout(r, 2500));
  let r3 = await pg.evaluate(() => ({
    err: (document.getElementById('consoleOut').textContent.match(/[✗⚠][^\n]*/g) || []).slice(0, 2),
    px: IDE.gfx.pixelsData ? IDE.gfx.pixelsData.length : -1,
    sample: IDE.gfx.pixelsData ? String(IDE.gfx.pixelsData.slice(230000, 230004)) : ''
  }));
  console.log('mandelbrot (java): ' + JSON.stringify(r3));
  console.log(errs.length ? 'pageerrors: ' + errs.slice(0, 2).join('|') : 'pageerrors: 0');
  await b.close();
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
