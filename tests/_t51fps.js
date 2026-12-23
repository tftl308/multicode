// тур 51: esfera fps — v1.50-эквивалент vs v1.51 в одном прогоне (чередование ×2)
const puppeteer = require('puppeteer-core');
(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/tmp/pptr153/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-gpu'], defaultViewport: { width: 1200, height: 800 }
  });
  const run = async (url) => {
    const page = await browser.newPage();
    await page.goto('file://' + url, { waitUntil: 'load' });
    await new Promise(r => setTimeout(r, 600));
    const frames = await page.evaluate(async () => {
      const res = {};
      for (const L of ['python', 'javascript', 'java', 'c']) {
        const list = IDE.examples[L] || [];
        const last = list[list.length - 1];
        if (!last || !/Esfera/i.test(last.name)) { res[L] = -1; continue; }
        IDE.app.setLanguage(L);
        IDE.editor.setText(last.code);
        IDE.app.saveCurrent();
        await IDE.app.run();
        await new Promise(r => setTimeout(r, 3000));
        res[L] = IDE.gfx ? IDE.gfx.frameCount : -1;
        await IDE.app.stop();
        await new Promise(r => setTimeout(r, 250));
      }
      return res;
    });
    await page.close();
    return frames;
  };
  const res = { v150: [], v151: [] };
  for (let round = 0; round < 2; round++) {
    // чередуем порядок, чтобы прогрев/усталость не сместили сравнение
    if (round % 2 === 0) { res.v150.push(await run('/tmp/mc150/v150.html')); res.v151.push(await run('/home/user/multicode/МультиКод.html')); }
    else { res.v151.push(await run('/home/user/multicode/МультиКод.html')); res.v150.push(await run('/tmp/mc150/v150.html')); }
  }
  const avg = (arr, L) => (arr.reduce((a, x) => a + x[L], 0) / arr.length).toFixed(1);
  let t150 = 0, t151 = 0;
  for (const L of ['python', 'javascript', 'java', 'c']) {
    const a = avg(res.v150, L), b = avg(res.v151, L);
    t150 += parseFloat(a); t151 += parseFloat(b);
    console.log(L + ': v1.50 ' + a + ' кадров/3с → v1.51 ' + b + ' кадров/3с');
  }
  console.log('СРЕДНЕЕ: v1.50 ' + (t150 / 4).toFixed(1) + ' → v1.51 ' + (t151 / 4).toFixed(1) + ' кадров/3с (fps ×3/3 = /3)');
  await browser.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
