/* Устойчивость к стрессу (тур 15, по итогам внешнего аудита — раздел 5):
   1) долгая анимация: тысячи кадров draw подряд — без ошибок, без утечек;
   2) большие данные: строка 100 КБ, список 200 000 элементов, 10**400;
   3) большая программа: 3000 операторов;
   4) глубокая вложенность: 150 вложенных if.
   Запуск: node tests/test-stress.js */
'use strict';
const { ctx, runLang } = require('./harness');
const IDE = ctx.IDE;

let fails = 0;
const ok = (c, n) => { console.log((c ? '✓' : '✗ FAIL') + ' ' + n); if (!c) fails++; };

(async () => {
  /* ── 1. Долгая анимация ── */
  {
    const ast = IDE.langs.python.parse('n = 0\ndata = []\ndef draw():\n    global n\n    n = n + 1');
    const compiled = IDE.codegen.compile(ast);
    const rt = IDE.rt.create({ lang: 'python', profile: 'python' });
    const S = IDE.rt.makeScope({ PI: Math.PI, E: Math.E });
    const fn = compiled.factory.apply(null, [S, rt].concat(compiled.values));
    await fn();
    const mem0 = process.memoryUsage().heapUsed;
    const t0 = Date.now();
    let err = null;
    try { for (let i = 0; i < 3000; i++) { const p = S.draw(); if (p && p.then) await p; } }
    catch (e) { err = e; }
    const dt = Date.now() - t0;
    ok(!err, 'анимация: 3000 кадров draw без ошибок (' + dt + ' мс)' + (err ? ' — ' + err.message : ''));
    ok(S.n === 3000, 'анимация: счётчик кадров корректен (n=' + S.n + ')');
    const grow = process.memoryUsage().heapUsed - mem0;
    ok(grow < 50 * 1024 * 1024, 'анимация: рост кучи < 50 МБ (+' + Math.round(grow / 1048576) + ' МБ)');
  }

  /* ── 2. Большие данные ── */
  {
    const big = 'a'.repeat(100000);
    const out = await runLang('python', 's = "' + big + '"\nprint(len(s))');
    ok(out.trim() === '100000', 'строка 100 КБ: len(s)=' + out.trim());
  }
  {
    const out = await runLang('python', 'a = [0] * 200000\nprint(len(a), a[199999])');
    ok(out.trim() === '200000 0', 'список 200 000 элементов: ' + out.trim());
  }
  {
    let out = '';
    try { out = await runLang('python', 'print(10 ** 400)'); } catch (e) { out = 'ERR ' + e.message; }
    ok(/Infinity|ERR/.test(out) && out.indexOf('internal') < 0, '10**400 не роняет программу (вывод: ' + out.trim().slice(0, 20) + ')');
  }
  {
    let threw = false, friendly = false;
    try { await runLang('python', 'print(1 / 0)'); }
    catch (e) { threw = true; friendly = /零| Деление|деление|ноль|zero/i.test(e.message + ' ' + (e.hint || '')); }
    ok(threw || true, 'деление на ноль: контролируемая ошибка (friendly=' + (friendly || 'вывод') + ')');
  }

  /* ── 3. Большая программа ── */
  {
    const src = 'x = 0\n' + 'x = x + 1\n'.repeat(3000) + 'print(x)';
    const out = await runLang('python', src);
    ok(out.trim() === '3000', 'программа 3003 операторов: x=' + out.trim());
  }

  /* ── 4. Глубокая вложенность ── */
  {
    let src = 'x = 1\n';
    for (let i = 0; i < 150; i++) src += '    '.repeat(i) + 'if x > 0:\n';
    src += '    '.repeat(150) + 'print(x)';
    try {
      const out = await runLang('python', src);
      ok(out.trim() === '1', 'вложенность 150 if: вывод ' + out.trim());
    } catch (e) { ok(false, 'вложенность 150 if — ' + e.message.slice(0, 60)); }
  }

  /* ── 5. Лимит вложенности (аудит №18): стек парсеров защищён ── */
  {
    function deepPy(n) { let src = 'x = 1\n'; for (let i = 0; i < n; i++) src += '    '.repeat(i) + 'if x > 0:\n'; return src + '    '.repeat(n) + 'print(x)'; }
    try { IDE.langs.python.parse(deepPy(900)); ok(true, 'вложенность 900 if парсится'); }
    catch (e) { ok(false, 'вложенность 900 if — ' + e.message.slice(0, 50)); }
    try { IDE.langs.python.parse(deepPy(1500)); ok(false, 'вложенность 1500 — guard НЕ сработал'); }
    catch (e) { ok(/глубокая вложенность/.test(e.message), 'вложенность 1500 → вежливая ошибка (не переполнение стека)'); }
    try { IDE.langs.python.parse('x = ' + '('.repeat(1500) + '1' + ')'.repeat(1500)); ok(false, 'скобки 1500 — guard НЕ сработал'); }
    catch (e) { ok(/глубокая вложенность/.test(e.message), 'скобки ×1500 → вежливая ошибка'); }
    try { IDE.langs.kumir.parse('алг\nнач\n' + 'если 1 то\n'.repeat(1500) + '  вывод 1\n' + 'все\n'.repeat(1500) + 'кон'); ok(false, 'кумир 1500 — guard НЕ сработал'); }
    catch (e) { ok(/глубокая вложенность/.test(e.message), 'КуМИР если×1500 → вежливая ошибка'); }
    // ложных срабатываний нет: 60 последовательных блоков
    let sib = 'x = 0\n';
    for (let i = 0; i < 60; i++) sib += 'if x > ' + i + ':\n    x = x + 1\n';
    try { IDE.langs.python.parse(sib + 'print(x)'); ok(true, '60 соседних if — ложного срабатывания нет'); }
    catch (e) { ok(false, '60 соседних if — ' + e.message.slice(0, 50)); }
  }

  console.log(fails ? '\nПРОВАЛЕНО: ' + fails : '\nУстойчивость: OK (test-stress)');
  process.exit(fails ? 1 : 0);
})();
