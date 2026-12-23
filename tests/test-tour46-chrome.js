/* Тур 46: чередование плоскостей по z в реальном Chrome.
   В Processing (z-буфер) белая и чёрная плоскости rotatexy чередуются:
   вдоль строки развертки цвет меняется B..W..B (белый ВИДЕН между чёрными
   областями). Без z-буфера чёрный (нарисованный вторым) закрывал белый
   целиком — один сплошной прогон. Без chrome-headless-shell — SKIP. */
const puppeteer = require('puppeteer-core');
const fs = require('fs');
if (!fs.existsSync('/tmp/pptr/chrome-headless-shell-linux64/chrome-headless-shell')) {
  console.log('SKIP: chrome-headless-shell не установлен (/tmp/pptr)');
  process.exit(0);
}
(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/tmp/pptr/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-gpu']
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 120)));
  await page.goto('file:///home/user/multicode/index.html');
  await page.waitForFunction('window.IDE && IDE.editor && IDE.editor.ta', { timeout: 20000 });

  let pass = 0, fail = 0;
  const ok = (c, n, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ FAIL ' + n + (e !== undefined ? ' (' + e + ')' : '')); } };

  // 1) фиксированные наклоны: белый, затем чёрный с другим поворотом
  await page.evaluate(() => { IDE.app.setLanguage('java'); IDE.editor.setText(
    'void setup() { size(400, 400, P3D); }\n' +
    'void draw() { background(126); translate(width/2, height/2); rotateX(0.9); rotateY(1.3); noStroke(); fill(255); rect(-120, -120, 240, 240); rotateX(0.35); rotateY(-0.5); fill(0); rect(-120, -120, 240, 240); }\n');
    IDE.app.run(); });
  await new Promise(r => setTimeout(r, 2500));
  const fix = await page.evaluate(() => {
    const c = document.querySelector('canvas'), cx = c.getContext('2d');
    const d = cx.getImageData(0, 0, c.width, c.height).data;
    const row = Math.floor(c.height / 2);
    let prev = null, tr = 0, runs = [];
    for (let x = 0; x < c.width; x++) {
      const i = (row * c.width + x) * 4, v = (d[i] + d[i + 1] + d[i + 2]) / 3;
      let cls = null;
      if (v > 200) cls = 'W'; else if (v < 60) cls = 'B';
      if (cls && cls !== prev) { tr++; runs.push(cls); }
      if (cls) prev = cls;
    }
    return { tr, runs: runs.join('') };
  });
  ok(fix.tr >= 3, 'фиксированные наклоны: чередование B..W..B (переходов ' + fix.tr + ', порядок ' + fix.runs + ')', fix.tr);
  await page.evaluate(() => IDE.app.stop && IDE.app.stop());

  // 2) настоящий rotatexy: в большинстве замеров белый виден между чёрными
  const src = fs.readFileSync(__dirname + '/_t46/rotatexy.pde', 'utf8');
  errors.length = 0;
  await page.evaluate((s) => { IDE.app.setLanguage('java'); IDE.editor.setText(s); IDE.app.run(); }, src);
  let interlocks = 0, samples = 0;
  for (let k = 0; k < 10; k++) {
    await new Promise(r => setTimeout(r, 500));
    const best = await page.evaluate(() => {
      const c = document.querySelector('canvas'), cx = c.getContext('2d');
      const d = cx.getImageData(0, 0, c.width, c.height).data;
      let best2 = 0;
      for (const row of [Math.floor(c.height / 2), Math.floor(c.height / 3), Math.floor(2 * c.height / 3)]) {
        let prev = null, tr = 0;
        for (let x = 0; x < c.width; x++) {
          const i = (row * c.width + x) * 4, v = (d[i] + d[i + 1] + d[i + 2]) / 3;
          let cls = null;
          if (v > 200) cls = 'W'; else if (v < 60) cls = 'B';
          if (cls && cls !== prev) tr++;
          if (cls) prev = cls;
        }
        if (tr > best2) best2 = tr;
      }
      return best2;
    });
    samples++;
    if (best >= 3) interlocks++;
  }
  ok(interlocks >= samples * 0.6, 'rotatexy: чередование в ' + interlocks + '/' + samples + ' замерах', interlocks);
  const con = await page.evaluate(() => document.getElementById('consoleOut').textContent);
  ok(!/[✗]|Ошибка/.test(con) && errors.length === 0, 'rotatexy: ошибок нет');
  await page.evaluate(() => IDE.app.stop && IDE.app.stop());

  // 3) esfera не регрессировал: волоски-линии поверх сферы, центр на месте
  const esSrc = fs.readFileSync(__dirname + '/_t46/esfera.pde', 'utf8');
  errors.length = 0;
  let lines = 0;
  await page.evaluate((s) => {
    window.__l46 = 0;
    const orig = IDE.gfx.line.bind(IDE.gfx);
    IDE.gfx.line = function () { window.__l46++; return orig.apply(this, arguments); };
    IDE.app.setLanguage('java'); IDE.editor.setText(s); IDE.app.run();
  }, esSrc);
  await new Promise(r => setTimeout(r, 8000));
  const es = await page.evaluate(() => {
    const c = document.querySelector('canvas'), cx = c.getContext('2d');
    const d = cx.getImageData(0, 0, c.width, c.height).data;
    let sx = 0, sy = 0, n = 0;
    for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) {
      const i = (y * c.width + x) * 4, v = (d[i] + d[i + 1] + d[i + 2]) / 3;
      if (v > 60) { sx += x; sy += y; n++; }
    }
    return { cx: n ? sx / n : -1, cy: n ? sy / n : -1, w: c.width, h: c.height, lines: window.__l46, frames: IDE.gfx.frameCount };
  });
  ok(es.lines > 10000, 'esfera: волоски рисуются (' + es.lines + ' line-вызовов)', es.lines);
  ok(Math.hypot(es.cx - es.w / 2, es.cy - es.h / 2) < es.w * 0.12, 'esfera: по центру (отклонение ' + Math.round(Math.hypot(es.cx - es.w / 2, es.cy - es.h / 2)) + 'px)');
  ok(errors.length === 0, 'esfera: ошибок страницы нет');

  // 4) тур 47: после 3D-проекта ЛЮБОЙ следующий проект чист — последний кадр
  //    3D не проступает (пиксельная проверка)
  console.log('── Тур 47 (Chrome): утечка последнего 3D-кадра ──');
  await page.evaluate(() => { IDE.app.setLanguage('java'); IDE.editor.setText(
    'void setup() { size(300, 300, P3D); }\n' +
    'void draw() { background(0); translate(width/2, height/2); rotateY(0.4); noStroke(); fill(255); rect(-100, -100, 200, 200); }\n');
    IDE.app.run(); });
  await new Promise(r => setTimeout(r, 1800));
  await page.evaluate(() => IDE.app.stop && IDE.app.stop());
  await new Promise(r => setTimeout(r, 300));
  const stats = () => page.evaluate(() => {
    const c = document.querySelector('canvas'), cx = c.getContext('2d');
    const d = cx.getImageData(0, 0, c.width, c.height).data;
    let dark = 0, white = 0, n = 0;
    for (let y = 0; y < c.height; y += 3) for (let x = 0; x < c.width; x += 3) {
      const i = (y * c.width + x) * 4, v = (d[i] + d[i + 1] + d[i + 2]) / 3;
      n++;
      if (v < 60) dark++; else if (v > 220) white++;
    }
    return { dark: dark / n, white: white / n };
  });
  await page.evaluate(() => { IDE.app.setLanguage('python'); IDE.editor.setText('def setup():\n    size(300, 300)\n    background(200)\n'); IDE.app.run(); });
  await new Promise(r => setTimeout(r, 1200));
  const st = await stats();
  ok(st.dark < 0.02 && st.white < 0.02, 'статичный проект после 3D: фон чистый (тёмных ' + Math.round(st.dark * 100) + '%, белых ' + Math.round(st.white * 100) + '%)', Math.round(st.dark * 100) + '%/' + Math.round(st.white * 100) + '%');
  await page.evaluate(() => { IDE.app.setLanguage('python'); IDE.editor.setText('print(1 + 1)\n'); IDE.app.run(); });
  await new Promise(r => setTimeout(r, 800));
  const pr = await stats();
  ok(pr.dark < 0.02 && pr.white > 0.95, 'консольный проект после 3D: холст белый (белых ' + Math.round(pr.white * 100) + '%)', Math.round(pr.white * 100) + '%');

  console.log(fail === 0 ? '═ Тур 46 (Chrome): все проверки пройдены ═' : '✗ ПРОВАЛЕНО: ' + fail + ' из ' + (pass + fail));
  await browser.close();
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error('FAIL ' + e.message); process.exit(1); });
