/* тур 66: математические функции — roundTo(x, n) школьное округление до нужной
   точности (все языки), round(x, n) для не-python, новые asin/acos/atan/log10,
   подробная справка. Запуск: node tests/test-math.js */
'use strict';
const h = require('./harness');
const IDE = h.ctx.IDE;

let fails = 0, checks = 0;
const ok = (c, name, extra) => { checks++; if (!c) { fails++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + extra : '')); } };

(async () => {
  /* ── roundTo: школьное десятичное округление (python) ── */
  const pyCases = [
    ['roundTo(1.005, 2)', '1.01'],          /* двоичный шум исправлен */
    ['roundTo(2.675, 2)', '2.68'],
    ['roundTo(0.15, 1)', '0.2'],
    ['roundTo(-2.5)', '-3'],                /* 0.5 — по модулю */
    ['roundTo(2.5)', '3'],
    ['roundTo(1234, -2)', '1200'],          /* до разрядов */
    ['roundTo(3.14159, 3)', '3.142'],
    ['roundTo(7)', '7'],
  ];
  for (const [expr, want] of pyCases) {
    const got = (await h.runLang('python', 'print(' + expr + ')')).trim();
    ok(got === want, 'python ' + expr + ' = ' + want, got);
  }
  /* python round — CPython-совместимость (банковское) НЕ сломана */
  ok((await h.runLang('python', 'print(round(2.5))')).trim() === '2', 'python round(2.5) = 2 (CPython, банковское)');
  ok((await h.runLang('python', 'print(round(3.14159, 2))')).trim() === '3.14', 'python round(x, n) работает');

  /* ── roundTo во всех остальных языках ── */
  const oneArg = {
    javascript: 'println(roundTo(1.005, 2));',
    pascal: 'begin\n  writeln(roundTo(1.005, 2));\nend.',
    kumir: 'алг\nнач\n  вывод roundTo(1.005, 2), нс\nкон',
    c: 'void setup() {\n    println(roundTo(1.005, 2));\n}',
    java: 'void setup() {\n    println(roundTo(1.005, 2));\n}',
    onesc: 'Сообщить(roundTo(1.005, 2));'
  };
  for (const L of Object.keys(oneArg)) {
    const got = (await h.runLang(L, oneArg[L])).trim();
    ok(got === '1.01', L + ': roundTo(1.005, 2) = 1.01', got);
  }
  /* не-python round(x, n) — десятичный */
  ok((await h.runLang('javascript', 'println(round(1234, -2));')).trim() === '1200', 'js: round(1234, -2) = 1200');
  ok((await h.runLang('pascal', 'begin\n  writeln(round(3.14159, 2));\nend.')).trim() === '3.14', 'pascal: round(x, n) = 3.14');

  /* ── новые функции ── */
  const fn = [
    ['log10(1000)', 3], ['asin(0.5)', Math.asin(0.5)], ['acos(1)', 0],
    ['atan(1)', Math.PI / 4], ['log(E)', 1], ['exp(0)', 1],
    ['floor(2.9)', 2], ['ceil(2.1)', 3], ['abs(-5)', 5],
    ['sqrt(16)', 4], ['pow(2, 10)', 1024], ['min(3, 1, 2)', 1], ['max(3, 1, 2)', 3],
    ['dist(0, 0, 3, 4)', 5], ['constrain(15, 0, 10)', 10],
  ];
  for (const [expr, want] of fn) {
    const got = parseFloat((await h.runLang('python', 'print(' + expr + ')')).trim());
    ok(Math.abs(got - want) < 1e-9, expr + ' = ' + want, got);
  }
  /* sin/cos в радианах */
  ok(Math.abs(parseFloat((await h.runLang('python', 'print(sin(PI / 6))')).trim()) - 0.5) < 1e-9, 'sin(PI/6) = 0.5 (радианы)');

  /* ── справка: каждая функция расписана отдельно ── */
  const names = {};
  IDE.docs.api.forEach(e => { names[e.name] = e; });
  for (const n of ['abs', 'sqrt', 'pow', 'floor', 'ceil', 'round', 'roundTo', 'min', 'max',
                   'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'log', 'log10', 'exp', 'dist', 'constrain']) {
    ok(!!names[n], 'справка: отдельная запись «' + n + '»');
  }
  ok(names.roundTo && /точности/.test(names.roundTo.desc), 'справка roundTo: описана точность');
  ok(names.round && /n знаков/.test(names.round.desc), 'справка round: описаны n знаков');
  ok(names.log && /НАТУРАЛЬНЫЙ/.test(names.log.desc), 'справка log: помечен как натуральный');

  console.log(fails ? 'FAIL: ' + fails + ' из ' + checks : 'OK: математика (тур 66) — ' + checks + ' проверок');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FATAL ' + e.message); process.exit(2); });
