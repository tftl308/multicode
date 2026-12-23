/* тур 65: примеры «Составные логические выражения (метод Монте-Карло)» —
   математические имена r и R (вместо rMin/rMax) в регистрозависимых языках
   (python/js/c/java); в Pascal/КуМир/1С имена rMin/rMax ОСТАЮТСЯ — там регистр
   не важен и r с R — одна переменная (в примерах добавлено пояснение).
   КАЖДОЕ простое условие составного выражения — в скобках:
   «(y > x) or (y > -x)» вместо «y > x or y > -x» — детям легче писать
   составные выражения. Запуск: node tests/_t65mc.js [сборка] */
'use strict';
const puppeteer = require('puppeteer-core');
const path = require('path');
const BUILD = process.argv[2] || path.join(__dirname, '..', 'index.html');
const MC = 'Составные логические выражения (метод Монте-Карло)';

/* ожидания по языкам: [декларация r, декларация R, скобочное условие, оператор] */
const EXPECT = {
  python:      ['r = 150', 'R = 300', 'b = (hypot(x, y) < R) and ((not (hypot(x, y) < r)) and ((y > x) or (y > -x)))'],
  javascript:  ['var r = 150;', 'var R = 300;', 'var b = (hypot(x, y) < R) && ((!(hypot(x, y) < r)) && ((y > x) || (y > -x)));'],
  c:           ['float r = 150;', 'float R = 300;', 'bool b = (hypot(x, y) < R) && ((!(hypot(x, y) < r)) && ((y > x) || (y > -x)));'],
  java:        ['float r = 150;', 'float R = 300;', 'boolean b = (hypot(x, y) < R) && ((!(hypot(x, y) < r)) && ((y > x) || (y > -x)));'],
  /* регистронезависимые: имена rMin/rMax + пояснение + скобочное условие */
  pascal:      ['rMin := 150;', 'rMax := 300;', 'b := (hypot(x, y) < rMax) and ((not (hypot(x, y) < rMin)) and ((y > x) or (y > -x)));', 'регистр имён не важен'],
  kumir:       ['rMin := 150', 'rMax := 300', 'b := (hypot(x, y) < rMax) и ((не (hypot(x, y) < rMin)) и ((y > x) или (y > -x)))', 'регистр не важен'],
  onesc:       ['rMin = 150;', 'rMax = 300;', 'b = (hypot(x, y) < rMax) И ((НЕ (hypot(x, y) < rMin)) И ((y > x) ИЛИ (y > -x)));', 'регистр имён не важен']
};
const NO_RMIN = ['python', 'javascript', 'c', 'java'];

let fails = 0, checks = 0;
const ok = (c, name, extra) => { checks++; if (!c) { fails++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + extra : '')); } };

(async () => {
  const b = await puppeteer.launch({ executablePath: process.env.PPTR || '/tmp/pptr153/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
  const p = await b.newPage();
  const pageErrs = [];
  p.on('pageerror', e => pageErrs.push(String(e && e.message).slice(0, 120)));
  p.on('dialog', d => d.accept());
  await p.goto('file://' + path.resolve(BUILD), { waitUntil: 'load' });
  await p.waitForFunction('window.IDE && IDE.app && IDE.editor && IDE.editor.ta && IDE.examples', { timeout: 20000 });

  const res = await p.evaluate((MC, EXPECT, NO_RMIN) => {
    const out = {};
    Object.keys(EXPECT).forEach(function (L) {
      const e = (IDE.examples[L] || []).filter(function (x) { return x.name === MC; })[0];
      out[L] = e ? e.code : null;
    });
    return out;
  }, MC, EXPECT, NO_RMIN);

  for (const L of Object.keys(EXPECT)) {
    const code = res[L];
    ok(!!code, L + ': пример «Монте-Карло» есть');
    if (!code) continue;
    const exp = EXPECT[L];
    ok(code.indexOf(exp[0]) >= 0, L + ': малый радиус — «' + exp[0] + '»');
    ok(code.indexOf(exp[1]) >= 0, L + ': большой радиус — «' + exp[1] + '»');
    ok(code.indexOf(exp[2]) >= 0, L + ': составное условие — каждое простое в скобках');
    if (NO_RMIN.indexOf(L) >= 0)
      ok(code.indexOf('rMin') < 0 && code.indexOf('rMax') < 0, L + ': старых имён rMin/rMax нет');
    else
      ok(code.indexOf(exp[3]) >= 0, L + ': пояснение о регистре имён (r и R — одна переменная)');
    ok(code.indexOf('каждое простое условие — в скобках') >= 0, L + ': подсказка в комментарии');
  }

  /* исполнение всех 7 вариантов — без ошибок (поведение проверяет компаратор _t59cmp) */
  const runOk = await p.evaluate(async (MC) => {
    const bad = [];
    const orig = IDE.ui.consoleWrite.bind(IDE.ui);
    let lastErr = '';
    IDE.ui.consoleWrite = function (s) { s = String(s); if (s.indexOf('⚠') !== 0 && (/не определена|Ошибка|✗/.test(s))) lastErr = s.slice(0, 90); return orig.apply(IDE.ui, arguments); };
    for (const L of Object.keys(IDE.examples)) {
      const e = (IDE.examples[L] || []).filter(x => x.name === MC)[0];
      if (!e) continue;
      lastErr = '';
      try { IDE.app.setLanguage(L); IDE.editor.setText(e.code); await IDE.app.run(); } catch (err) { lastErr = 'EXC ' + String(err && err.message).slice(0, 90); }
      await new Promise(r => setTimeout(r, 500));
      if (lastErr) bad.push(L + ': ' + lastErr);
    }
    IDE.ui.consoleWrite = orig;
    return bad;
  }, MC);
  ok(runOk.length === 0, 'все 7 примеров исполняются без ошибок (' + runOk.length + (runOk.length ? ': ' + runOk[0] : '') + ')');
  ok(pageErrs.length === 0, 'нет ошибок страницы (' + pageErrs.length + (pageErrs.length ? ': ' + pageErrs[0] : '') + ')');

  await b.close();
  console.log('═ ТУР 65: ' + (fails ? 'ЕСТЬ ОШИБКИ' : 'все ' + checks + ' проверок пройдены') + ' ═');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FATAL ' + e.message); process.exit(2); });
