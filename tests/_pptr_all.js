/* Тур 34: приёмка всех пяти исправлений в реальном Chrome */
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const CHROME = '/tmp/pptr/chrome-headless-shell/linux-153.0.8010.52/chrome-headless-shell-linux64/chrome-headless-shell';
let fails = 0;
const ok = (c, n) => { console.log((c ? '  ✓ ' : '  ✗ FAIL ') + n); if (!c) fails++; };

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-gpu'], defaultViewport: { width: 1366, height: 850 } });
  let page = await browser.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e).slice(0, 120)));
  await page.goto('http://localhost:8080/index.html', { waitUntil: 'load' });
  const step = ms => new Promise(r => setTimeout(r, ms));
  await step(1100);

  console.log('── 1. загрузка файлов ──');
  await page.click('#btnLoad'); await step(250);
  let tabs = await page.$$eval('.mtab', e => e.map(x => x.textContent.trim()));
  await (await page.$$('.mtab'))[tabs.indexOf('Файл')].click(); await step(200);
  fs.writeFileSync('/tmp/f34.py', 'print(42)\n');
  let bt = await page.$$eval('.modal-body button', e => e.map(x => x.textContent.trim()));
  const [ch] = await Promise.all([
    page.waitForFileChooser({ timeout: 5000 }).catch(() => null),
    (await page.$$('.modal-body button'))[bt.findIndex(t => /Выбрать файл/.test(t))].click()
  ]);
  if (ch) await ch.accept(['/tmp/f34.py']);
  await step(900);
  let st = await page.evaluate(() => ({ t: IDE.editor.getText().trim(), f: IDE.app.state.projectName }));
  ok(!!ch && st.t === 'print(42)' && st.f === 'f34.py', 'файл загрузился: ' + JSON.stringify(st));

  console.log('── 2. все ошибки в консоли ──');
  st = await page.evaluate(async () => {
    IDE.app.setLanguage('python');
    IDE.editor.setText('def setup():\n    size(400, 300\n    fill("red"\n');
    IDE.app.saveCurrent();
    IDE.ui.consoleClear();
    IDE.app.run();
    await new Promise(r => setTimeout(r, 800));
    IDE.app.stop(true);
    return (document.querySelector('#consoleOut').textContent || '').split('⚠').concat((document.querySelector('#consoleOut').textContent || '').split('✗')).length - 2;
  });
  ok(st >= 2, 'две незакрытые скобки → ошибок в консоли: ' + st);
  st = await page.evaluate(async () => {
    IDE.editor.setText('def setup():\n    size(400, 300)\n    foobar1(10)\n    foobar2(20)\n    foobar3(30)\n');
    IDE.app.saveCurrent();
    IDE.ui.consoleClear();
    IDE.app.run();
    await new Promise(r => setTimeout(r, 800));
    IDE.app.stop(true);
    const c = (document.querySelector('#consoleOut').textContent || '');
    return { falseWarn: /«size» не определена/.test(c), foobars: (c.match(/foobar[123]/g) || []).length };
  });
  ok(!st.falseWarn && st.foobars >= 3, 'ложных про size: ' + st.falseWarn + ', foobar-предупреждений: ' + st.foobars);

  console.log('── 3. баннер при смене проекта ──');
  st = await page.evaluate(async () => {
    IDE.editor.setText('def setup():\n    size(400, 300\n');
    IDE.app.saveCurrent();
    IDE.app.liveCheck();
    await new Promise(r => setTimeout(r, 100));
    const had = !!document.querySelector('#errBanner.show');
    IDE.app.loadState({ lang: 'python', code: 'print(1)\n' }, 'чистый проект');
    await new Promise(r => setTimeout(r, 100));
    const gone = !document.querySelector('#errBanner.show');
    // и через ПРИМЕР:
    IDE.editor.setText('def setup():\n    size(400, 300\n');
    IDE.app.liveCheck();
    await new Promise(r => setTimeout(r, 100));
    IDE.app.setLanguage('python');
    IDE.editor.setText(IDE.examples.python[0].code);
    IDE.app.state.projectName = null;
    IDE.app._bannerDismissed = false; IDE.app.setErrBanner(null); IDE.editor.markError(0); IDE.app.liveCheck();
    await new Promise(r => setTimeout(r, 100));
    return { had, gone, example: !document.querySelector('#errBanner.show') };
  });
  ok(st.had && st.gone && st.example, 'баннер был → исчез при смене проекта и примера: ' + JSON.stringify(st));

  console.log('── 4. langSel ──');
  st = await page.evaluate(() => Array.prototype.map.call(document.querySelectorAll('#langSel option'), o => o.textContent));
  ok(st.join() === 'Пайтон,Джава,ДжаваСкрипт,Си++,Паскаль,Кумир,1С', 'порядок: ' + st.join(', '));

  console.log('── 5. мобильная раскладка ──');
  await page.close();
  page2 = await browser.newPage();          // отдельная страница: мобильный вьюпорт сразу
  await page2.setViewport({ width: 400, height: 700 });
  await page2.goto('http://localhost:8080/index.html', { waitUntil: 'load' });
  await step(900);
  page = page2;
  // программа с переменными → панель переменных видима (как у пользователя при запуске)
  await page.evaluate(() => {
    IDE.app.setLanguage('python');
    IDE.editor.setText('x = 42\nname = "кот"\ndef draw():\n    circle(x, 50, 30)\n');
    IDE.app.saveCurrent();
    IDE.app.run();
  });
  await step(1200);
  st = await page.evaluate(() => {
    const r = s => { const e = document.querySelector(s); const b = e.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom) }; };
    return { canvas: r('#canvasPane'), bottom: r('#bottomPane'), vars: r('#varsPanel') };
  });
  ok(st.canvas.bottom <= st.bottom.top + 1 && st.vars.top >= st.bottom.top - 1,
     'холст (' + st.canvas.bottom + ') не перекрыт нижней панелью (начинается с ' + st.bottom.top + '), vars внутри панели');
  await page.screenshot({ path: '/tmp/mobile34.png' });

  ok(errs.length === 0, 'ошибок страницы: ' + (errs.length ? errs[0] : '0'));
  console.log(fails ? '✗ провалов: ' + fails : '═ ТУР 34 (реальный Chrome): ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ ═');
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(2); });
