/* Тур 43: 4 примера processing.org в реальном Chrome (chrome-headless-shell).
   Без установленного /tmp/pptr/chrome-headless-shell — SKIP (exit 0). */
const puppeteer = require('puppeteer-core');
const fs = require('fs');
if (!fs.existsSync('/tmp/pptr/chrome-headless-shell-linux64/chrome-headless-shell')) {
  console.log('SKIP: chrome-headless-shell не установлен (/tmp/pptr) — прогон только в среде с Chrome');
  process.exit(0);
}
(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/tmp/pptr/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-gpu', '--window-size=900,800']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 900, height: 800 });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 100)));
  await page.goto('file:///home/user/multicode/index.html');
  await page.waitForFunction('window.IDE && IDE.editor && IDE.editor.ta', { timeout: 20000 });
  const names = process.argv.slice(2).length ? process.argv.slice(2) : ['rotatexy', 'mandelbrot', 'scrollbar', 'penrose'];
  for (const nm of names) {
    const src = fs.readFileSync('tests/_t43/' + nm + '.pde', 'utf8');
    errors.length = 0;
    await page.evaluate((s) => { IDE.app.setLanguage('java'); IDE.editor.setText(s); IDE.app.run(); }, src);
    const wait = nm === 'mandelbrot' ? 60000 : 6000;
    await new Promise(r => setTimeout(r, wait));
    const res = await page.evaluate(() => {
      const con = document.getElementById('consoleOut').textContent;
      const bad = con.split('\n').filter(l => /[✗⚠]|Ошибка|не определен/i.test(l)).slice(0, 2);
      const pc = IDE.gfx.pixelsColor;
      let px = '';
      if (pc && pc.length) {
        let nw = 0; for (let i = 0; i < pc.length; i += 499) if (!/255,\s*255,\s*255/.test(pc[i])) nw++;
        px = ' | пиксели: ' + pc.length + ', не-белых сэмплов=' + nw;
      }
      return { frames: IDE.gfx.frameCount, bad, px };
    });
    console.log('══ ' + nm + ': кадров=' + res.frames + (res.bad.length ? ' | ' + res.bad.join(' ; ').slice(0, 140) : ' | ошибок нет') + res.px + (errors.length ? ' | PAGEERROR: ' + errors[0] : ''));
    if (res.bad.length || errors.length || (nm !== 'mandelbrot' && res.frames < 30)) process.exitCode = 1;
  }
  await browser.close();
})().catch(e => { console.error('FAIL ' + e.message); process.exit(1); });
