// тур 56: браузерный дым вкладок файлов — клики по UI, диалог «+»,
// запуск программы из нескольких файлов, восстановление после перезагрузки
const puppeteer = require('puppeteer-core');

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/tmp/pptr153/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-gpu'], defaultViewport: { width: 1280, height: 860 }
  });
  const page = await browser.newPage();
  /* beforeunload-предупреждение о несохранённых изменениях — принимаем */
  page.on('dialog', d => { try { d.accept(); } catch (e) {} });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto('file:///home/user/multicode/index.html', { waitUntil: 'load' });
  await new Promise(r => setTimeout(r, 900));

  const r = {};
  // 1) панель вкладок видна: главная + «+»
  r.bar = await page.evaluate(() => ({
    tabs: document.querySelectorAll('#tabBar .tab').length,
    plus: !!document.querySelector('#tabBar .tab-plus'),
    main: document.querySelector('#tabBar .main-tab').textContent
  }));

  // 2) клик «+» → диалог → создаём код-вкладку classes.py
  await page.click('#tabBar .tab-plus');
  await new Promise(r2 => setTimeout(r2, 300));
  r.dialog = await page.evaluate(() => {
    const inp = document.querySelector('.modal input[type=text]');
    if (!inp) return null;
    inp.value = 'classes.py';
    return true;
  });
  await page.evaluate(() => {
    const btns = document.querySelectorAll('.modal-foot button');
    btns[btns.length - 1].click();   // «Создать»
  });
  await new Promise(r2 => setTimeout(r2, 300));
  r.afterCreate = await page.evaluate(() => ({
    active: IDE.app.state.activeTab,
    tabs: document.querySelectorAll('#tabBar .tab').length
  }));

  // 3) вводим класс в вкладку (как пользователь — через editor API)
  await page.evaluate(() => {
    IDE.editor.setText('class Orb:\n    def __init__(self, r):\n        self.r = r\n    def area(self):\n        return 3 * self.r * self.r\n');
  });

  // 4) ещё одна вкладка — текстовая data.txt
  await page.click('#tabBar .tab-plus');
  await new Promise(r2 => setTimeout(r2, 300));
  await page.evaluate(() => {
    const inp = document.querySelector('.modal input[type=text]');
    inp.value = 'data.txt';
    const radios = document.querySelectorAll('.modal input[type=radio]');
    if (radios.length > 1) radios[1].click();   // «Текст»
    const btns = document.querySelectorAll('.modal-foot button');
    btns[btns.length - 1].click();
  });
  await new Promise(r2 => setTimeout(r2, 300));
  await page.evaluate(() => {
    IDE.editor.setText('орбита\nспутник\nкольцо\n');
  });

  // 5) клик по главной вкладке, вводим программу
  await page.click('#tabBar .main-tab');
  await new Promise(r2 => setTimeout(r2, 200));
  await page.evaluate(() => {
    IDE.editor.setText(
      'o = Orb(3)\nprint(o.area())\nls = loadStrings("data.txt")\nprint(len(ls), ls[0])\n\n' +
      'def setup():\n    size(300, 300)\n\ndef draw():\n    background("mintcream")\n    fill("tomato")\n    circle(150, 150, 40 + o.area())\n');
  });
  r.activeAfterMain = await page.evaluate(() => IDE.app.state.activeTab);

  // 6) запуск: класс из вкладки + данные из текстовой + холст
  await page.evaluate(() => IDE.app.run());
  await new Promise(r2 => setTimeout(r2, 2500));
  r.console = await page.evaluate(() => document.querySelector('#consoleOut').textContent);
  r.canvas = await page.evaluate(() => {
    const c = document.querySelector('#canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let lit = 0;
    for (let i = 0; i < d.length; i += 4)
      if (Math.abs(d[i] - 245) + Math.abs(d[i + 1] - 255) + Math.abs(d[i + 2] - 250) > 60) lit++;
    return { w: c.width, h: c.height, pct: (100 * lit / (c.width * c.height)).toFixed(2) };
  });

  // 7) перезагрузка страницы — вкладки восстановились из sessionStorage
  await page.reload({ waitUntil: 'load' });
  await new Promise(r2 => setTimeout(r2, 1000));
  r.restored = await page.evaluate(() => ({
    tabs: (IDE.app.state.tabs || []).map(t => t.name),
    active: IDE.app.state.activeTab,
    ballContent: ((IDE.app.state.tabs || []).find(t => t.name === 'classes.py') || {}).content || ''
  }));

  // 8) клик по вкладке classes.py — переключение работает после рестарта
  await page.evaluate(() => {
    const el = Array.from(document.querySelectorAll('#tabBar .tab')).find(t => t.textContent.indexOf('classes.py') >= 0);
    if (el) el.click();
  });
  await new Promise(r2 => setTimeout(r2, 300));
  r.switchAfterReload = await page.evaluate(() => ({ active: IDE.app.state.activeTab, text: IDE.editor.getText().slice(0, 20) }));

  await page.screenshot({ path: '/tmp/tabs56.png' });
  console.log(JSON.stringify(r, null, 1).slice(0, 1600));

  const okAll =
    r.bar.tabs === 1 && r.bar.plus && r.bar.main === 'program.py' &&
    r.dialog === true &&
    r.afterCreate.active === 'classes.py' && r.afterCreate.tabs === 2 &&
    r.activeAfterMain === null &&
    /27/.test(r.console) && /3 орбита|орбита/.test(r.console) &&
    parseFloat(r.canvas.pct) > 0.5 && r.canvas.w === 300 &&
    r.restored.tabs.join(',') === 'classes.py,data.txt' &&
    r.restored.ballContent.indexOf('class Orb') === 0 &&
    r.switchAfterReload.active === 'classes.py' &&
    errors.length === 0;
  console.log('ошибки страницы: ' + (errors.length ? errors.slice(0, 3).join(' | ') : 'нет'));
  console.log(okAll ? '✓ вкладки работают в браузере (создание, данные, холст, восстановление)' : '✗ вкладки: что-то не так');
  await browser.close();
  process.exit(okAll ? 0 : 1);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
