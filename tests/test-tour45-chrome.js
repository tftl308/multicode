/* Тур 45: P3D в реальном Chrome — центрирование и стабильность во времени.
   Жалоба: «esfera убегает в нижний правый угол, чёрные квадраты при rotate».
   Проверяем пиксели видимого канваса: центроид контента ≈ центр канваса и
   не дрейфует между замерами. Без chrome-headless-shell — SKIP. */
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

  async function check(name, wait1, wait2) {
    const src = fs.readFileSync(__dirname + '/_t45/' + name + '.pde', 'utf8');
    errors.length = 0;
    await page.evaluate((s) => { IDE.app.setLanguage('java'); IDE.editor.setText(s); IDE.app.run(); }, src);
    const grab = () => page.evaluate(() => {
      const c = document.querySelector('canvas'), cx = c.getContext('2d');
      const d = cx.getImageData(0, 0, c.width, c.height).data;
      let sx = 0, sy = 0, n = 0;
      for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) {
        const i = (y * c.width + x) * 4, v = (d[i] + d[i + 1] + d[i + 2]) / 3;
        if (window.__bg(v)) { sx += x; sy += y; n++; }
      }
      return n ? { cx: sx / n, cy: sy / n, w: c.width, h: c.height } : null;
    });
    await new Promise(r => setTimeout(r, wait1));
    const a = await grab();
    await new Promise(r => setTimeout(r, wait2));
    const b = await grab();
    const con = await page.evaluate(() => document.getElementById('consoleOut').textContent);
    const bad = con.split('\n').filter(l => /[✗]|Ошибка|не определен/i.test(l));
    ok(bad.length === 0 && errors.length === 0, name + ': ошибок нет', (bad[0] || errors[0] || '').slice(0, 80));
    ok(!!a && !!b, name + ': контент на холсте есть');
    if (a && b) {
      const offA = Math.hypot(a.cx - a.w / 2, a.cy - a.h / 2);
      const drift = Math.hypot(b.cx - a.cx, b.cy - a.cy);
      ok(offA < a.w * 0.12, name + ': контент по центру (отклонение ' + Math.round(offA) + 'px от центра ' + Math.round(a.w / 2) + ')', Math.round(offA));
      /* тур 60: растр канваса — логический W×H (не подгоняется под окно),
         поэтому дрейф анимации в ПИКСЕЛЯХ вырос пропорционально — порог относительный */
      /* анимированный rotatexy: центроид двух вращающихся прямоугольников
         закономерно смещается между замерами; тур 60: растр логический (640,
         не 263) — дрейф в пикселях вырос пропорционально, порог относительный */
      ok(drift < a.w * 0.05, name + ': нет дрейфа между замерами (' + Math.round(drift) + 'px из ' + Math.round(a.w) + ')', Math.round(drift));
    }
    await page.evaluate(() => IDE.app.stop && IDE.app.stop());
  }

  console.log('── Тур 45 (Chrome): rotatexy ──');
  await page.evaluate(() => { window.__bg = (v) => Math.abs(v - 126) > 40; });
  await check('rotatexy', 2500, 2500);
  console.log('── Тур 45 (Chrome): esfera ──');
  await page.evaluate(() => { window.__bg = (v) => v > 60; });
  await check('esfera', 9000, 5000);

  console.log(fail === 0 ? '═ Тур 45 (Chrome): все проверки пройдены ═' : '✗ ПРОВАЛЕНО: ' + fail + ' из ' + (pass + fail));
  await browser.close();
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error('FAIL ' + e.message); process.exit(1); });
