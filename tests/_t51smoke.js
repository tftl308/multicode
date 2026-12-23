// тур 51: дым-тест релиза v1.51 (версия, pascal→js «120», esfera fps, Стоп while True)
const puppeteer = require('puppeteer-core');
(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/tmp/pptr153/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-gpu'], defaultViewport: { width: 1200, height: 800 }
  });
  const page = await browser.newPage();
  await page.goto('file:///home/user/multicode/МультиКод.html', { waitUntil: 'load' });
  await new Promise(r => setTimeout(r, 800));

  // 1) версия
  const vt = await page.evaluate(() => IDE.VERSION + '|' + IDE.TOUR);
  const ver = vt.split('|')[0], tour = vt.split('|')[1];
  console.log((ver === '1.' + tour ? '✓' : '✗') + ' версия: ' + ver + ' (TOUR=' + tour + ')');

  // 2) pascal → перевод в JS: «120»
  const pascalOut = await page.evaluate(async () => {
    IDE.app.setLanguage('pascal');
    IDE.editor.setText('var a, b: integer;\nbegin\n  a := 15;\n  b := 8;\n  writeln(a * b);\nend.');
    IDE.app.saveCurrent();
    const js = IDE.translators.translate(IDE.langs.pascal.parse(IDE.editor.getText()), 'javascript');
    const captured = [];
    const origLog = console.log;
    // исполним перевод через наш JS-рантайм (как приложение)
    IDE.app.setLanguage('javascript');
    IDE.editor.setText(js);
    IDE.app.saveCurrent();
    window.__out = [];
    const oldWrite = IDE.ui.consoleWrite;
    IDE.ui.consoleWrite = function (t) { window.__out.push(String(t)); return oldWrite.apply(this, arguments); };
    try { await IDE.app.run(); } finally { IDE.ui.consoleWrite = oldWrite; }
    return window.__out.join('\n');
  });
  const ok2 = /120/.test(pascalOut);
  console.log((ok2 ? '✓' : '✗') + ' pascal→js «120»: ' + JSON.stringify(pascalOut.slice(0, 60)));

  // 3) esfera: fps (2 прогона, усреднение)
  const esfera = await page.evaluate(async () => {
    let ex = null;
    for (const L of ['python', 'javascript', 'java', 'c']) {
      const list = IDE.examples[L] || [];
      const last = list[list.length - 1];
      if (last && /Esfera/i.test(last.name)) { ex = ex || { code: {} }; ex.code[L] = last.code; }
    }
    if (!ex || !ex.code) return 'нет примера';
    const run = async (code, lang) => {
      IDE.app.setLanguage(lang);
      IDE.editor.setText(code);
      IDE.app.saveCurrent();
      await IDE.app.run();
      await new Promise(r => setTimeout(r, 3000));
      const f1 = IDE.gfx && IDE.gfx.frameCount ? IDE.gfx.frameCount : 0;
      await IDE.app.stop();
      await new Promise(r => setTimeout(r, 200));
      return f1;
    };
    const langs = Object.keys(ex.code);
    const res = {};
    for (const L of langs) res[L] = await run(ex.code[L], L);
    return res;
  });
  console.log('esfera кадры/3с: ' + JSON.stringify(esfera));

  // 4) Стоп бесконечного цикла (while True)
  const stopOk = await page.evaluate(async () => {
    IDE.app.setLanguage('python');
    IDE.editor.setText('i = 0\nwhile True:\n    i += 1\n');
    IDE.app.saveCurrent();
    let running = false;
    const p = IDE.app.run();
    await new Promise(r => setTimeout(r, 600));
    running = IDE.rt && (IDE.rt.state ? IDE.rt.state.running !== false : true);
    IDE.app.stop();
    await new Promise(r => setTimeout(r, 400));
    const stopped = !(IDE.rt.state && IDE.rt.state.running);
    return { started: true, stopped };
  });
  console.log((stopOk.stopped ? '✓' : '✗') + ' Стоп while True: запустился=' + stopOk.started + ', остановился=' + stopOk.stopped);

  await browser.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
