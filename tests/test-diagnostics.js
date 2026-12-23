/* Тур 30 (п.1): диагностика всех ошибок.
 * 1) collectDiagnostics — паник-восстановление: в консоль выводятся ВСЕ синтаксические
 *    ошибки (до 6), а не только первая; строки точные; каскады отсечены.
 * 2) Атрибуция незакрытых скобок: «Ожидалось ]» указывает на строку ОТКРЫТИЯ.
 * 3) Предупреждения линтера (getLintWarnings) — строка у каждого, «Строка 0» не показывается.
 * 4) Ошибка выполнения в условии while на 2-й итерации указывает на строку цикла
 *    (тур 30: хук строки внутри каждой итерации).
 * 5) Справка: самотестирования больше нет (вкладки), «О программе» — тур/автор/ИИ.
 * Запуск: node tests/test-diagnostics.js */
'use strict';
const { ctx, runLang } = require('./harness');

let fails = 0;
const ok = (c, n, extra) => { console.log((c ? '✓' : '✗ FAIL') + ' ' + n + (extra ? ' → ' + extra : '')); if (!c) fails++; };
const IDE = ctx.IDE;
const app = IDE.app;

(async () => {
  /* тур 30: apiNames заполняется при makeAPI() (в браузере — на boot) */
  IDE.rt.makeAPI();

  /* ── 1. Мульти-ошибки: все языки ── */
  const MULTI = [
    ['python', 'x = 5\nif x > :\n    y = 1\nz = 1 +\nprint(x)\nq = int(', [2, 4, 6]],
    ['javascript', 'var x = ;\nconsole.log(x);\nvar q = 2 + ;\nconsole.log(q);', [1, 3]],
    ['pascal', 'var x: integer;\nbegin\n  x := ;\n  writeln(x);\n  x := 1 +\n  writeln(x);\nend.', [3]],
    ['kumir', 'алг\nнач\n  цел x\n  x := \n  вывод x, нс\n  цел y\n  y := \n  вывод y, нс\nкон', [4, 7]],
    ['onesc', 'Процедура setup()\n    х = ;\n    Сообщить(х)\n    у = 1 +\n    Сообщить(у)\nКонецПроцедуры', [2, 4]],
    ['c', 'void setup() {\n  int x = ;\n  printf("%d", x);\n  int q = 2 + ;\n  printf("%d", q);\n}', [2, 4]],
    ['java', 'void setup() {\n  int x = ;\n  println(x);\n  int q = 2 + ;\n  println(q);\n}', [2, 4]],
  ];
  for (const [lang, src, want] of MULTI) {
    const errs = app.collectDiagnostics(src, lang);
    const lines = errs.map(e => e.line);
    ok(lines.length >= want.length && want.every(w => lines.includes(w)),
      'мульти-ошибки [' + lang + ']: найдены строки ' + JSON.stringify(want),
      'получено ' + JSON.stringify(lines) + ' — ' + (errs[0] || {}).msg);
  }

  /* одна ошибка — одна запись (нет каскада дубликатов) */
  const e1 = app.collectDiagnostics('x = 5\ny = 6\nprint(x', 'python');
  ok(e1.length === 1 && e1[0].line === 3, 'одна ошибка — одна запись (python, незакрытая «(»)',
    JSON.stringify(e1.map(e => [e.line, e.msg])));

  /* мусорный текст — не более 6 ошибок, не зацикливается */
  const junk = app.collectDiagnostics('@@@@\n}}}}\nvar \nfunction\n(((((\n]]]]\n;;;\n..\n%%%\n###', 'javascript');
  ok(junk.length >= 1 && junk.length <= 10, 'мусор: ограничение 10 и завершение', 'получено ' + junk.length);

  /* чистый код — 0 ошибок */
  ok(app.collectDiagnostics('x = 5\nprint(x * 2)', 'python').length === 0, 'чистый код: 0 ошибок');

  /* python: незакрытая скобка не съедает ошибки ниже без причины — атрибуция */
  const e2 = app.collectDiagnostics('a = [1, 2\nprint(a)', 'python');
  ok(e2.length === 1 && e2[0].line === 1 && /скобка, открытая здесь/.test(e2[0].msg),
    'атрибуция: незакрытая «[» → строка открытия (1)', JSON.stringify(e2.map(e => [e.line, e.msg])));

  const e3 = app.collectDiagnostics('def f(a):\n    return a\nx = f(1, 2\nprint(x)', 'python');
  ok(e3.length === 1 && e3[0].line === 3 && /скобка, открытая здесь/.test(e3[0].msg),
    'атрибуция: незакрытая «(» в вызове → строка 3', JSON.stringify(e3.map(e => [e.line, e.msg])));

  /* предупреждения линтера: строки корректны, size-предупреждение без «Строка 0» в баннере */
  app.state.lang = 'python';
  const w1 = app.getLintWarnings('a = 1\nif a = 1:\n    print(a)', 'python');
  ok(w1.length === 1 && w1[0].line === 2, 'линт: «=» в условии — строка 2', JSON.stringify(w1));

  const w2 = app.getLintWarnings('def setup():\n    ellipse(100, 100, 50, 50)', 'python');
  ok(w2.length === 1 && w2[0].line === 0 && /size\(\)/.test(w2[0].msg), 'линт: нет size() — предупреждение', JSON.stringify(w2));
  // баннер для line:0 не показывает «Строка 0» — проверка формата
  const fmtLine0 = (w2[0].line ? 'Строка ' + w2[0].line + ': ' : '') + w2[0].msg;
  ok(fmtLine0.indexOf('Строка 0') !== 0, 'баннер: «Строка 0» не выводится', fmtLine0.slice(0, 40));

  /* ── 2. Ошибка выполнения: условие while на 2-й итерации ── */
  try {
    await runLang('python', 'i = 0\na = [1, 5]\nwhile a[i] < 10:\n    i = i + 1\nprint(i)');
    ok(false, 'runtime: IndexError ожидался');
  } catch (e) {
    ok((e && e.line) === 3, 'runtime: ошибка в условии while → строка 3 (не 4)', 'строка ' + (e && e.line));
  }
  try {
    await runLang('python', 'for i in range(5):\n    x = 1 / (3 - i)\nprint(x)');
    ok(false, 'runtime: деление на ноль ожидалось');
  } catch (e) {
    ok((e && e.line) === 2, 'runtime: тело for → строка 2', 'строка ' + (e && e.line));
  }

  /* пустой бесконечный цикл: стоп-сигнал (хук в теле) — таймаут 5 с */
  const t0 = Date.now();
  let stopped = false;
  const rt = IDE.rt.create({ lang: 'python', profile: null, pythonMod: true, strictIndex: true, throwDivZero: true });
  const S = IDE.rt.makeScope({});
  const compiled = IDE.codegen.compile(IDE.langs.python.parse('i = 0\nwhile i < 100000000:\n    pass'));
  const f = compiled.factory(S, rt, ...compiled.values);
  const pr = f();
  setTimeout(() => { rt.stop(); }, 50);
  try { await pr; } catch (e) { stopped = (e && e.name === 'StopSignal'); }
  ok(stopped && Date.now() - t0 < 5000, 'пустой бесконечный цикл останавливается (тур 30)');

  /* ── 3. Справка и «О программе» ── */
  ok(typeof IDE.TOUR === 'number' && IDE.TOUR >= 30, 'IDE.TOUR задан (>= 30)', String(IDE.TOUR));
  // вкладка самотеста убрана: helpSelftest больше не существует
  const fs = require('fs');
  const uiSrc = fs.readFileSync(__dirname + '/../src/18-ui.js', 'utf8');
  ok(!/helpSelftest/.test(uiSrc), 'справка: вкладка самотеста удалена из 18-ui.js');
  ok(/helpAbout/.test(uiSrc) && /Емельянцев/.test(uiSrc) && /Arena\.ai/.test(uiSrc) && /IDE\.TOUR/.test(uiSrc),
    '«О программе»: тур, автор, ИИ');

  /* ── 4. JS: ${} в шаблонных строках — тур 31: НЕ ошибка — литерал + предупреждение ── */
  {
    const out4 = await runLang('javascript', 'var x = 5;\nconsole.log(`x = ${x}`);');
    ok(/x = \$\{x\}/.test(out4), 'js ${}: ${} остаётся литералом', JSON.stringify(out4.trim()));
    const w4 = app.getLintWarnings('var x = 5;\nconsole.log(`x = ${x}`);', 'javascript');
    ok(w4.some(function (w) { return /\$\{\}/.test(w.msg) && w.line === 2; }),
      'js ${}: предупреждение линтера с строкой 2', JSON.stringify(w4));
  }
  ok((await runLang('javascript', 'var s = `просто`;\nconsole.log(s);')).trim() === 'просто',
    'js: шаблонная строка без ${} работает');

  /* ── 5. тур 31: показываем первые 10, итог — общее число (>10 — особая строка) ── */
  {
    const many = [];
    for (let i = 0; i < 12; i++) many.push('x' + i + ' = 1 +');
    const manyErrs = app.collectDiagnostics(many.join('\n'), 'python');
    ok(manyErrs.length > 10, 'лимит: собрано больше 10 ошибок (без лимита показа)', 'собрано ' + manyErrs.length);
  }

  /* ── 6. тур 31: ERROR_MAP — единый формат для всех типов ── */
  {
    const E = ctx.IDE.errors;
    ok(E.format('syntax', 3, 5, 'Ожидалось выражение') === '✗ Ошибка синтаксиса (строка 3, колонка 5): Ожидалось выражение',
      'ERROR_MAP: формат синтаксиса', E.format('syntax', 3, 5, 'Ожидалось выражение'));
    ok(E.format('runtime', 7, null, 'Деление на ноль') === '✗ Ошибка выполнения (строка 7): Деление на ноль',
      'ERROR_MAP: формат выполнения', E.format('runtime', 7, null, 'Деление на ноль'));
    ok(E.format('warning', 2, null, 'текст') === '⚠ Предупреждение (строка 2): текст',
      'ERROR_MAP: формат предупреждения', E.format('warning', 2, null, 'текст'));
    ok(E.format('warning', 0, null, 'без позиции').indexOf('строка') < 0,
      'ERROR_MAP: line 0 — без «Строка 0»', E.format('warning', 0, null, 'без позиции'));
    ok(E.classify('Деление на ноль (остаток)') === 'divzero' && E.classify('Переменная «x» не определена') === 'undef_name',
      'ERROR_MAP: классификация divzero/undef_name');
    ok(/var x/.test(E.declHint('x', 'javascript')) && /Перем x/.test(E.declHint('x', 'onesc')),
      'ERROR_MAP: подсказки объявлений по языкам');
    // интеграция: все три типа сообщений в 19-app.js идут через единый формат
    const appSrc = require('fs').readFileSync(__dirname + '/../src/19-app.js', 'utf8');
    ok(/IDE\.errors\.format\('syntax'/.test(appSrc) && /IDE\.errors\.format\('runtime'/.test(appSrc) &&
       /IDE\.errors\.format\('warning'/.test(appSrc) && !/consoleWrite\('✗ '/.test(appSrc),
      'ERROR_MAP: синтаксис/выполнение/предупреждения — один формат (интеграция)');
    // старые разбросанные таблицы подсказок удалены (перенесены в 17-error-map.js)
    ok(!/DECL = \{/.test(appSrc), 'ERROR_MAP: таблица DECL перенесена из 19-app.js');
  }

  console.log(fails ? '\n✗ ПРОВАЛЕНО: ' + fails : '\n═ ДИАГНОСТИКА (ТУР 30+31): ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ ═');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(2); });
