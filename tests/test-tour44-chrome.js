/* Тур 44: пример Esfera в реальном Chrome (16000 объектов, P3D, LINES).
   Без установленного chrome-headless-shell — SKIP (exit 0). */
const puppeteer = require('puppeteer-core');
const fs = require('fs');
if (!fs.existsSync('/tmp/pptr/chrome-headless-shell-linux64/chrome-headless-shell')) {
  console.log('SKIP: chrome-headless-shell не установлен (/tmp/pptr) — прогон только в среде с Chrome');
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
  const src = fs.readFileSync(__dirname + '/_t44/esfera.pde', 'utf8');
  await page.evaluate((s) => {
    window.__lines = 0;
    const orig = IDE.gfx.line.bind(IDE.gfx);
    IDE.gfx.line = function () { window.__lines++; return orig.apply(this, arguments); };
    IDE.app.setLanguage('java'); IDE.editor.setText(s); IDE.app.run();
  }, src);
  await new Promise(r => setTimeout(r, 10000));
  const res = await page.evaluate(() => {
    const con = document.getElementById('consoleOut').textContent;
    const bad = con.split('\n').filter(l => /[✗]|Ошибка|не определен/i.test(l));
    return { frames: IDE.gfx.frameCount, lines: window.__lines, bad: bad.slice(0, 2) };
  });
  console.log('══ esfera (Chrome): кадров=' + res.frames + ', линий/кадр=' + Math.round(res.lines / Math.max(1, res.frames)) +
    (res.bad.length ? ' | ' + res.bad.join(' ; ') : ' | ошибок нет') + (errors.length ? ' | PAGEERROR: ' + errors[0] : ''));
  let okFlag = !res.bad.length && !errors.length && res.frames >= 10 && res.lines / Math.max(1, res.frames) > 10000;
  console.log(okFlag ? '═ Тур 44 (Chrome): пройден ═' : '✗ Тур 44 (Chrome): ПРОВАЛ');
  await browser.close();
  process.exit(okFlag ? 0 : 1);
})().catch(e => { console.error('FAIL ' + e.message); process.exit(1); });
