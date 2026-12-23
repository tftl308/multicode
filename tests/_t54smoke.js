// тур 54: браузерный дым ООП+3D — классы в P3D (сферы на орбитах + куб)
const puppeteer = require('puppeteer-core');
const fs = require('fs');

const sketch = [
  'class Orb():',
  '    def __init__(self, r, ph):',
  '        self.r = r',
  '        self.ph = ph',
  '        self.ang = 0',
  '    def orbit(self):',
  '        self.ang += 0.05',
  '    def pos(self):',
  '        return (self.r * cos(self.ang + self.ph), self.r * sin(self.ang + self.ph))',
  '    def display(self):',
  '        pushMatrix()',
  '        translate(150 + self.pos()[0], 150 + self.pos()[1], 0)',
  '        rotateX(self.ang)',
  '        sphere(14)',
  '        popMatrix()',
  '',
  'class Cube():',
  '    Size = 40',
  '    def display(self):',
  '        pushMatrix()',
  '        translate(150, 150, -30)',
  '        box(Cube.Size)',
  '        popMatrix()',
  '',
  'orbs = []',
  '',
  'def setup():',
  '    size(300, 300, P3D)',
  '    lights()',
  '    noStroke()',
  '    fill(255)',
  '    for i in range(4):',
  '        orbs.append(Orb(60 + i * 18, i))',
  '',
  'def draw():',
  '    background(0)',
  '    Cube().display()',
  '    for o in orbs:',
  '        o.orbit()',
  '        o.display()',
  '',
].join('\n');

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
    if (!ctx || c.width === 0) return { err: 'canvas пуст' };
    let lit = 0, total = 0;
    const step = 3;
    for (let y = 0; y < c.height; y += step)
      for (let x = 0; x < c.width; x += step) {
        total++;
        const d = ctx.getImageData(x, y, 1, 1).data;
        if (d[0] > 40 || d[1] > 40 || d[2] > 40) lit++;
      }
    return { w: c.width, h: c.height, lit, total, pct: (100 * lit / total).toFixed(2) };
  });
  const frames = await page.evaluate(() => IDE.gfx && IDE.gfx.frameCount ? IDE.gfx.frameCount : -1);
  // орбиты реально вращаются? два кадра в разные моменты должны отличаться
  const snap = () => page.evaluate(() => {
    const c = document.querySelector('#canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let lit = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 40 || d[i + 1] > 40 || d[i + 2] > 40) lit++;
    return { sig: lit, d: Array.from(d.filter((_, i) => i % 16 === 0)) };
  });
  const a1 = await snap();
  await new Promise(r => setTimeout(r, 400));
  const a2 = await snap();
  let diff = 0;
  for (let i = 0; i < Math.min(a1.d.length, a2.d.length); i++) if (a1.d[i] !== a2.d[i]) diff++;
  await page.screenshot({ path: '/tmp/oop3d.png' });
  await page.evaluate(() => IDE.app.stop());
  console.log('canvas: ' + JSON.stringify(res));
  console.log('кадров за 2.5с: ' + frames + ', движение: diff=' + diff + '/' + a1.d.length);
  console.log('ошибки страницы: ' + (errors.length ? errors.slice(0, 3).join(' | ') : 'нет'));
  const okAll = res.w === 300 && res.h === 300 && parseFloat(res.pct) > 1 && frames >= 10 &&
    diff > 20 && errors.length === 0;
  console.log(okAll ? '✓ ООП+3D в браузере работает' : '✗ ООП+3D в браузере НЕ работает');
  await browser.close();
  process.exit(okAll ? 0 : 1);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
