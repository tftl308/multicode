/* Дымовой прогон ВСЕХ примеров из Справки (каждый язык × каждый пример):
   запуск в реальном браузере, тихие ошибки приложения перехватываются
   обёрткой IDE.ui.consoleWrite (run() не бросает исключений — тур 59).
   Запуск: node tests/_smoke.js [сборка]   (по умолчанию index.html) */
'use strict';
const puppeteer = require('puppeteer-core');
const path = require('path');
const BUILD = process.argv[2] || path.join(__dirname, '..', 'index.html');
(async () => {
  const b = await puppeteer.launch({ executablePath: process.env.PPTR || '/tmp/pptr153/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
  const p = await b.newPage();
  const pageErrs = [];
  p.on('pageerror', e => pageErrs.push(String(e && e.message).slice(0, 120)));
  p.on('dialog', d => d.accept());
  await p.goto('file://' + path.resolve(BUILD), { waitUntil: 'load' });
  await p.waitForFunction('window.IDE && IDE.app && IDE.editor && IDE.editor.ta && IDE.examples', { timeout: 20000 });
  const res = await p.evaluate(async () => {
    const out = { total: 0, bad: [] };
    const origCW = IDE.ui.consoleWrite.bind(IDE.ui);
    let lastErr = '';
    IDE.ui.consoleWrite = function (s, kind, quiet) {
      s = String(s);
      if (s.indexOf('⚠') === 0) { /* предупреждение — не ошибка */ }
      else if (s.indexOf('✗') === 0 || /не определена|Ошибка|error/i.test(s)) lastErr = s.slice(0, 140);
      return origCW(s, kind, quiet);
    };
    const langs = Object.keys(IDE.examples);
    for (const L of langs) {
      for (const ex of IDE.examples[L]) {
        out.total++;
        lastErr = '';
        try {
          IDE.app.setLanguage(L);
          IDE.editor.setText(ex.code);
          await IDE.app.run();
          await new Promise(r => setTimeout(r, 450));
        } catch (e) { lastErr = 'EXC ' + String(e && e.message).slice(0, 120); }
        if (lastErr) out.bad.push(L + ' / ' + (ex.name || ex.title || '?') + ': ' + lastErr);
      }
    }
    IDE.ui.consoleWrite = origCW;
    return out;
  });
  await b.close();
  console.log('дым: ' + (res.total - res.bad.length) + '/' + res.total + (res.bad.length ? ' — ПЛОХИЕ:' : ' — ок') );
  res.bad.forEach(x => console.log('  ✗ ' + x));
  if (pageErrs.length) { console.log('pageerrors: ' + pageErrs.length); pageErrs.slice(0, 5).forEach(x => console.log('  ' + x)); }
  process.exit(res.bad.length || pageErrs.length ? 1 : 0);
})().catch(e => { console.log('FATAL ' + e.message); process.exit(2); });
