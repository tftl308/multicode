// тур 55: браузерный дым — скетч пользователя «Шарики ООП» со столкновениями
// (исправленная опечатка self.others) + проверка честной ошибки на опечатке
const puppeteer = require('puppeteer-core');

const sketchFixed = [
  '# Шарики ООП: класс Ball',
  'class Ball:',
  '    def __init__(self, x, y, dx, dy, r, col, others, index):',
  '        self.x = x',
  '        self.y = y',
  '        self.dx = dx',
  '        self.dy = dy',
  '        self.r = r',
  '        self.col = col',
  '        self.others = others',
  '        self.index = index',
  '',
  '    def move(self):',
  '        self.x = self.x + self.dx',
  '        self.y = self.y + self.dy',
  '        if self.x < self.r or self.x > width - self.r:',
  '            self.dx = -self.dx',
  '        if self.y < self.r or self.y > height - self.r:',
  '            self.dy = -self.dy',
  '',
  '    def show(self):',
  '        fill(self.col)',
  '        circle(self.x, self.y, self.r * 2)',
  '',
  '    def collide(self):',
  '      for other in self.others[self.index+1:]:',
  '        if dist(self.x,self.y,other.x,other.y)<self.r+other.r:',
  '          self.dx*=-1',
  '          self.dy*=-1',
  '          other.dx*=-1',
  '          other.dy*=-1',
  '',
  '',
  'N=10',
  'balls = []',
  'def setup():',
  '    global balls',
  '    size(1000, 600)',
  '    for i in range(N):',
  '     balls.append(Ball(random(100,900),random(100,500), random(-5,5), random(-5,5), random(10,40),color(random(255),random(255),random(255)),balls,i))',
  '',
  '',
  'def draw():',
  '    background("mintcream")',
  '    for ball in balls:',
  '      ball.move()',
  '      ball.show()',
  '      ball.collide()',
  '',
].join('\n');

// оригинал с опечаткой: self.other = others, читается self.others
const sketchTypo = sketchFixed.replace('self.others = others', 'self.other = others');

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

  // 1) скетч с опечаткой → в консоли среды честная ошибка
  await page.evaluate((code) => {
    IDE.app.setLanguage('python');
    IDE.editor.setText(code);
    IDE.app.saveCurrent();
  }, sketchTypo);
  const typoLog = await page.evaluate(async () => {
    const cap = [];
    const old = IDE.ui.consoleWrite;
    IDE.ui.consoleWrite = function (t, cls) { cap.push(String(t)); return old.apply(this, arguments); };
    try { await IDE.app.run(); } catch (e) {}
    /* ошибка приходит в ПЕРВОМ кадре draw — после разрешения run(); держим перехват */
    await new Promise(r => setTimeout(r, 900));
    IDE.ui.consoleWrite = old;
    return cap.join('\n');
  });
  const typoOk = /Срез неопределённого значения/.test(typoLog);
  console.log((typoOk ? '✓' : '✗') + ' опечатка: среда пишет честную ошибку «Срез неопределённого значения»');
  if (!typoOk) console.log('   лог: ' + typoLog.slice(0, 300));

  // 2) исправленный скетч → шары летают и сталкиваются
  await page.evaluate(() => IDE.app.stop());
  await new Promise(r => setTimeout(r, 300));
  await page.evaluate((code) => {
    IDE.editor.setText(code);
    IDE.app.saveCurrent();
  }, sketchFixed);
  await page.evaluate(() => IDE.app.run());
  await new Promise(r => setTimeout(r, 2500));

  const res = await page.evaluate(() => {
    const c = document.querySelector('#canvas');
    if (!c) return { err: 'нет canvas' };
    const ctx = c.getContext('2d');
    /* фон mintcream = rgb(245,255,250); считаем пиксели, заметно отличающиеся от фона (шары) */
    let lit = 0, tot = 0;
    for (let y = 0; y < c.height; y += 2)
      for (let x = 0; x < c.width; x += 2) {
        tot++;
        const d = ctx.getImageData(x, y, 1, 1).data;
        if (Math.abs(d[0] - 245) + Math.abs(d[1] - 255) + Math.abs(d[2] - 250) > 60) lit++;
      }
    return { w: c.width, h: c.height, lit, tot, pct: (100 * lit / tot).toFixed(2) };
  });
  const frames = await page.evaluate(() => IDE.gfx && IDE.gfx.frameCount ? IDE.gfx.frameCount : -1);
  /* движение: кадр сейчас и через 300 мс должны отличаться */
  const snap = () => page.evaluate(() => {
    const c = document.querySelector('#canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 40) sum = (sum + d[i]) % 1000003;
    return sum;
  });
  const s1 = await snap();
  await new Promise(r => setTimeout(r, 300));
  const s2 = await snap();
  await page.screenshot({ path: '/tmp/balls55.png' });
  await page.evaluate(() => IDE.app.stop());
  console.log('canvas: ' + JSON.stringify(res) + ', кадров за 2.5с: ' + frames);
  /* canvas 1000×600 вписывается в панель (аспект 5:3 сохраняется, ~644×386) */
  const aspect = res.w / res.h;
  console.log('движение: ' + s1 + ' → ' + s2 + (s1 !== s2 ? ' (меняется)' : ' (НЕ меняется!)'));
  const okAll = typoOk && res.w >= 400 && aspect > 1.55 && aspect < 1.78 &&
    parseFloat(res.pct) > 0.3 && frames >= 10 && s1 !== s2 && errors.length === 0;
  console.log('ошибки страницы: ' + (errors.length ? errors.slice(0, 3).join(' | ') : 'нет'));
  console.log(okAll ? '✓ скетч пользователя работает в браузере (столкновения, mintcream, color)' : '✗ что-то не так');
  await browser.close();
  process.exit(okAll ? 0 : 1);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
