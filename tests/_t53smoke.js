// тур 53: браузерный дым ООП python (Bouncy Bubbles) — шары рисуются, ошибок нет
const puppeteer = require('puppeteer-core');
const fs = require('fs');

const sketch = fs.readFileSync(__dirname + '/_t53sketch.txt', 'utf8');

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/tmp/pptr153/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-gpu'], defaultViewport: { width: 1200, height: 800 }
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto('file:///home/user/multicode/МультиКод.html', { waitUntil: 'load' });
  await new Promise(r => setTimeout(r, 800));

  await page.evaluate((code) => {
    IDE.app.setLanguage('python');
    IDE.editor.setText(code);
    IDE.app.saveCurrent();
  }, sketch);
  await page.evaluate(() => IDE.app.run());
  await new Promise(r => setTimeout(r, 2500));

  const res = await page.evaluate(() => {
    const c = document.querySelector('#canvas');
    if (!c) return { err: 'нет canvas' };
    const ctx = c.getContext('2d');
    const w = c.width, h = c.height;
    if (!ctx || w === 0) return { err: 'canvas пуст', w, h };
    let lit = 0, total = 0;
    const step = 4;
    for (let y = 0; y < h; y += step)
      for (let x = 0; x < w; x += step) {
        total++;
        const d = ctx.getImageData(x, y, 1, 1).data;
        if (d[0] > 40 || d[1] > 40 || d[2] > 40) lit++;
      }
    return { w, h, lit, total, pct: (100 * lit / total).toFixed(2) };
  });
  // кадры идут?
  const frames = await page.evaluate(() => IDE.gfx && IDE.gfx.frameCount ? IDE.gfx.frameCount : -1);
  await page.screenshot({ path: '/tmp/oop_balls.png' });
  await page.evaluate(() => IDE.app.stop());
  console.log('canvas: ' + JSON.stringify(res));
  console.log('кадров за 2.5с: ' + frames);
  console.log('ошибки страницы: ' + (errors.length ? errors.slice(0, 3).join(' | ') : 'нет'));
  /* headless без GPU: P3D ~10 fps — порог 10 кадров за 2.5с; главное —
       шары нарисованы (lit > 0.5%) и нет ошибок страницы */
  const ok = res.w === 640 && res.h === 360 && parseFloat(res.pct) > 0.5 && frames >= 10 && errors.length === 0;
  console.log(ok ? '✓ ООП-скетч в браузере работает' : '✗ ООП-скетч в браузере НЕ работает');
  await browser.close();
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
