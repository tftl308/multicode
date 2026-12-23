// тур 59: браузерный дым — (1) все 70 примеров запускаются без ошибок, (2) папка с классами+картинкой
'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs'), path = require('path');

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/tmp/pptr153/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage']
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('dialog', d => d.accept());
  page.on('pageerror', e => errors.push('PAGEERR: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text()); });

  await page.goto('file://' + __dirname + '/../index.html', { waitUntil: 'load' });
  await page.waitForFunction('window.IDE && IDE.app && IDE.editor && IDE.editor.ta', { timeout: 20000 });

  // тур-аудит: run() не бросает исключения — ошибки пишутся в консоль UI.
  // Оборачиваем IDE.ui.consoleWrite, чтобы тихие ошибки приложения были видны.
  await page.evaluate(() => {
    window.__appErrs = [];
    const ow = IDE.ui.consoleWrite.bind(IDE.ui);
    IDE.ui.consoleWrite = function (t, cls) {
      if (cls === 'error' || String(t).indexOf('✗') === 0 || /Остановлена|не определена|Ожидалось|Ошибка/i.test(String(t)))
        window.__appErrs.push(String(t).slice(0, 120));
      return ow(t, cls);
    };
  });

  // ── 1. все примеры всех 7 языков ──
  const res = await page.evaluate(async () => {
    const out = [];
    for (const L of Object.keys(IDE.examples)) {
      for (const ex of IDE.examples[L]) {
        IDE.app.setLanguage(L);
        IDE.editor.setText(ex.code);
        let err = null;
        window.__appErrs.length = 0;
        try {
          const r = await IDE.app.run();
          if (r && r.error) err = String(r.error.message || r.error).slice(0, 80);
        } catch (e) { err = String(e.message).slice(0, 80); }
        await new Promise(r => setTimeout(r, 350));
        if (!err && window.__appErrs.length) err = 'APP: ' + window.__appErrs[0];
        try { IDE.app.stop(); } catch (eS) {}
        out.push({ lang: L, name: ex.name, err });
      }
    }
    return out;
  });
  const bad = res.filter(r => r.err);
  console.log('Примеров запущено: ' + res.length + '; с ошибками: ' + bad.length);
  bad.slice(0, 10).forEach(r => console.log('  ✗ ' + r.lang + ' / ' + r.name + ' → ' + r.err));

  // ── 2. загрузка ПАПКИ скетча: код + класс + картинка ──
  // готовим файлы
  const mainPy = 'from Ball import Ball\n\nimg = None\nballs = []\n\ndef setup():\n    size(400, 300)\n    img = loadImage(\'cat.png\')\n    balls.append(Ball(50, 50))\n\ndef draw():\n    background(0)\n    image(img, 10, 10)\n    for b in balls:\n        b.step()\n        b.show()\n';
  const ballPy = 'class Ball:\n    def __init__(self, x, y):\n        self.x = x\n        self.y = y\n\n    def step(self):\n        self.x = self.x + 2\n        if self.x > width:\n            self.x = 0\n\n    def show(self):\n        fill(255, 0, 0)\n        circle(self.x, self.y, 20)\n';
  // PNG 1×1 (cat.png)
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

  const dt = await (await page.createCDPSession()).send('Page.getNavigationHistory');
  const input = await page.$('input[type=file]');
  if (!input) {
    // файловые инпуты могут создаваться динамически — ищем все
    const inputs = await page.$$('input[type=file]');
    console.log('файловых инпутов: ' + inputs.length);
  }
  // Используем прямой вызов loadFiles с DataTransfer-подобными объектами
  const folderRes = await page.evaluate(async (mainPy, ballPy, pngB64) => {
    function file(name, text, type) {
      return new File([text], name, { type: type || 'text/plain' });
    }
    function imgFile(name, b64) {
      const bin = atob(b64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return new File([arr], name, { type: 'image/png' });
    }
    // вебкит-директория: файлы с webkitRelativePath
    class DirFile extends File {
      constructor(name, rel, parts, type) { super(parts, name, { type }); this.rel = rel; }
    }
    const files = [
      Object.assign(new File([mainPy], 'bubble.pyde', { type: 'text/x-python' }), {}),
      Object.assign(new File([ballPy], 'Ball.py', { type: 'text/x-python' }), {}),
      Object.assign(new File([Uint8Array.from(atob(pngB64), c => c.charCodeAt(0))], 'cat.png', { type: 'image/png' }), {})
    ];
    // проставим webkitRelativePath как делают браузеры при выборе папки
    const rp = { 'bubble.pyde': 'BouncyBubbles/bubble.pyde', 'Ball.py': 'BouncyBubbles/Ball.py', 'cat.png': 'BouncyBubbles/cat.png' };
    for (const f of files) { try { Object.defineProperty(f, 'webkitRelativePath', { value: rp[f.name] }); } catch (e) {} }
    const dt2 = new DataTransfer();
    for (const f of files) dt2.items.add(f);
    const ev = { dataTransfer: dt2, preventDefault() {}, stopPropagation() {}, type: 'drop' };
    let caught = null;
    try { await IDE.app.loadFiles(files); } catch (e) { caught = String(e && e.message || e).slice(0, 100); }
    // ждём FileReader'ы и go()
    for (let w = 0; w < 250 && !(IDE.app.state.mainName && (IDE.app.state.assets || []).length); w++) await new Promise(r => setTimeout(r, 20));
    return {
      caught,
      projectName: IDE.app.state.projectName,
      mainName: IDE.app.state.mainName,
      tabs: (IDE.app.state.tabs || []).map(t => t.name + ':' + t.kind),
      assets: (IDE.app.state.assets || []).map(a => a.name),
      code0: IDE.editor.getText().split('\n')[0]
    };
  }, mainPy, ballPy, png.toString('base64'));
  console.log('ПАПКА: ' + JSON.stringify(folderRes, null, 1));

  // прогон загруженного скетча
  const runRes = await page.evaluate(async () => {
    try { await IDE.app.run(); return 'ok'; } catch (e) { return 'ERR ' + e.message; }
  });
  console.log('Запуск папочного скетча: ' + runRes);

  const realErrors = errors.filter(e => e.indexOf('Not implemented') < 0 && e.indexOf('favicon') < 0);
  console.log('Ошибок страницы/консоли: ' + realErrors.length);
  realErrors.slice(0, 6).forEach(e => console.log('  ' + e.slice(0, 130)));
  await browser.close();
  process.exit((bad.length || realErrors.length || folderRes.caught) ? 1 : 0);
})();
