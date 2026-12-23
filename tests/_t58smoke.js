// тур 58: браузерный дым — del в IDE (python и javascript, справка находит del)
const puppeteer = require('puppeteer-core');

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/tmp/pptr153/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-gpu'], defaultViewport: { width: 1280, height: 860 }
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto('file:///home/user/multicode/index.html', { waitUntil: 'load' });
  await new Promise(r => setTimeout(r, 900));

  const r = {};
  // 1) python: del в скетче с анимацией
  await page.evaluate(() => {
    IDE.app.setLanguage('python');
    IDE.editor.setText([
      'balls = []',
      'def setup():',
      '    size(300, 300)',
      '    for i in range(6):',
      '        balls.append(i * 40 + 20)',
      '    del balls[0]',
      '    del balls[-1]',
      'def draw():',
      '    background("mintcream")',
      '    fill("tomato")',
      '    for x in balls:',
      '        circle(x, 150, 20)',
      '    print(len(balls))',
    ].join('\n'));
    IDE.app.saveCurrent();
  });
  await page.evaluate(() => IDE.app.run());
  await new Promise(r2 => setTimeout(r2, 1800));
  r.py = await page.evaluate(() => ({
    console: document.querySelector('#consoleOut').textContent.split('\n').filter(l => l.trim() === '4').length,
    canvas: (() => {
      const c = document.querySelector('#canvas');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let lit = 0;
      for (let i = 0; i < d.length; i += 4)
        if (Math.abs(d[i] - 245) + Math.abs(d[i + 1] - 255) + Math.abs(d[i + 2] - 250) > 60) lit++;
      return (100 * lit / (c.width * c.height)).toFixed(2);
    })()
  }));

  // 2) ошибка del вне диапазона — баннер/консоль
  await page.evaluate(() => IDE.app.stop());
  await new Promise(r2 => setTimeout(r2, 300));
  await page.evaluate(() => {
    IDE.editor.setText('a = [1, 2]\ndel a[5]\n');
    IDE.app.saveCurrent();
    IDE.app.run();
  });
  await new Promise(r2 => setTimeout(r2, 900));
  r.err = await page.evaluate(() => document.querySelector('#consoleOut').textContent);

  // 3) javascript: del работает
  await page.evaluate(() => IDE.app.stop());
  await new Promise(r2 => setTimeout(r2, 300));
  await page.evaluate(() => {
    IDE.app.setLanguage('javascript');
    IDE.editor.setText('var a = [1, 2, 3, 4];\ndel a[1];\nprint(a);\n');
    IDE.app.saveCurrent();
    IDE.app.run();
  });
  await new Promise(r2 => setTimeout(r2, 900));
  r.js = await page.evaluate(() => document.querySelector('#consoleOut').textContent);

  // 4) справка F1 находит del
  r.help = await page.evaluate(() => {
    const docs = (IDE.docs && IDE.docs.api) || [];
    return docs.filter(d => /del a\[i\]|del /.test(String(d.desc || ''))).length;
  });

  console.log(JSON.stringify({
    pyConsole4: r.py.console, pyCanvasPct: r.py.canvas,
    errHasMsg: /Индекс удаления 5 вне диапазона/.test(r.err),
    jsOut: (r.js.match(/\[1, 3, 4\]/) || [null])[0],
    helpDel: r.help
  }));
  const okAll = r.py.console >= 1 && parseFloat(r.py.canvas) > 0.5 &&
    /Индекс удаления 5 вне диапазона/.test(r.err) &&
    /\[1, 3, 4\]/.test(r.js) && r.help >= 1 && errors.length === 0;
  console.log('ошибки страницы: ' + (errors.length ? errors.slice(0, 3).join(' | ') : 'нет'));
  console.log(okAll ? '✓ del работает в браузере (py/js, ошибки, справка)' : '✗ что-то не так');
  await browser.close();
  process.exit(okAll ? 0 : 1);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
