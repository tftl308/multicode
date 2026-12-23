const puppeteer = require('puppeteer-core');
const fs = require('fs');
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/tmp/pptr/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox', '--disable-gpu'] });
  const page = await browser.newPage();
  page.on('pageerror', e => console.log('PAGEERROR: ' + String(e).slice(0, 100)));
  await page.goto('file:///home/user/multicode/index.html');
  await page.waitForFunction('window.IDE && IDE.editor && IDE.editor.ta', { timeout: 20000 });
  const names = process.argv.slice(2);
  for (const nm of names) {
    const src = fs.readFileSync(nm === 'esfera' ? 'tests/_t44/esfera.pde' : 'tests/_t43/' + nm + '.pde', 'utf8');
    await page.evaluate((s) => { IDE.app.setLanguage('java'); IDE.editor.setText(s); IDE.app.run(); }, src);
    const grab = () => page.evaluate(() => {
      const c = document.querySelector('canvas'), cx = c.getContext('2d');
      const d = cx.getImageData(0, 0, c.width, c.height).data;
      let sx = 0, sy = 0, n = 0, minX = 1e9, minY = 1e9, maxX = -1, maxY = -1;
      const step = 4;
      for (let y = 0; y < c.height; y += step) for (let x = 0; x < c.width; x += step) {
        const i = (y * c.width + x) * 4, bg = (nm2 => nm2)(0);
        const v = (d[i] + d[i + 1] + d[i + 2]) / 3;
        const isBg = window.__bgTest ? window.__bgTest(v) : false;
        if (!isBg) { sx += x; sy += y; n++; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
      }
      return n ? { cx: sx / n, cy: sy / n, n, w: c.width, h: c.height, bbox: [minX, minY, maxX, maxY] } : null;
    });
    await new Promise(r => setTimeout(r, nm === 'esfera' ? 9000 : 2500));
    await page.evaluate((nm2) => {
      window.__bgTest = nm2 === 'esfera' ? (v) => v < 60 : (v) => Math.abs(v - 126) < 40;
    }, nm);
    const a = await grab();
    await new Promise(r => setTimeout(r, nm === 'esfera' ? 6000 : 3000));
    const b = await grab();
    const con = await page.evaluate(() => document.getElementById('consoleOut').textContent);
    const bad = con.split('\n').filter(l => /[✗]|Ошибка|не определен/i.test(l));
    console.log('══ ' + nm + ': центроид t1=(' + Math.round(a.cx) + ',' + Math.round(a.cy) + ') t2=(' + Math.round(b.cx) + ',' + Math.round(b.cy) + ')' +
      ' | центр канваса=(' + Math.round(a.w / 2) + ',' + Math.round(a.h / 2) + ')' +
      ' | дрейф=' + Math.round(Math.hypot(b.cx - a.cx, b.cy - a.cy)) + 'px' +
      ' | bbox=' + a.bbox.join(',') + ' | пикселей контента=' + a.n * 16 +
      (bad.length ? ' | ОШИБКИ: ' + bad[0].slice(0, 80) : ' | ошибок нет'));
  }
  await browser.close();
})().catch(e => { console.error('FAIL ' + e.message); process.exit(1); });
