/* Тур 28 (п.5): списки-литералы в переводах.
 * `a = [1, 2, 3]` переводится в родные конструкции динамических/типизированных
 * массивов каждого языка и ИСПОЛНЯЕТСЯ с тем же выводом; обратный перевод
 * в python тоже исполняется. Отказы — честные, с сообщением.
 * Запуск: node tests/test-lists-translate.js */
'use strict';
const { ctx, runLang } = require('./harness');

let fails = 0;
const ok = (c, n, extra) => { console.log((c ? '✓' : '✗ FAIL') + ' ' + n + (extra ? ' → ' + extra : '')); if (!c) fails++; };
const IDE = ctx.IDE;

async function roundtrip(L, py, name) {
  try {
    const tr = IDE.translators.translate(IDE.langs.python.parse(py), L);
    const out1 = await runLang(L, tr);
    const back = IDE.translators.translate(IDE.langs[L].parse(tr), 'python');
    const out2 = await runLang('python', back);
    ok(out1 === out2, name + ': вывод ' + L + ' === roundtrip python', JSON.stringify(out1) + ' / ' + JSON.stringify(out2));
    return out1;
  } catch (e) {
    ok(false, name + ' (' + L + ')', (e.msg || e.message));
    return null;
  }
}

async function expectRefusal(L, py, name, word) {
  try {
    IDE.translators.translate(IDE.langs.python.parse(py), L);
    ok(false, name + ': ожидался отказ ' + L);
  } catch (e) {
    ok(/Нельзя перевести/.test(e.msg || '') && (!word || (e.msg || '').indexOf(word) >= 0),
      name + ': честный отказ', (e.msg || e.message).slice(0, 80));
  }
}

(async () => {
  const pyNum = 'a = [10, 20, 30]\nb = [1.5, 2]\nprint(a[0] + a[2])\nprint(b[1])\nprint(len(a))';
  const expect = '40\n2\n3\n';
  for (const L of ['javascript', 'pascal', 'kumir', 'c', 'java', 'onesc']) {
    const out = await roundtrip(L, pyNum, 'числовые списки');
    ok(out === expect, 'числовые списки → ' + L + ': вывод канонический', JSON.stringify(out));
  }

  // список в блоке if
  const pyIf = 'a = [1, 2]\nif a[0] == 1:\n    a[1] = 99\nprint(a[1])';
  for (const L of ['pascal', 'kumir', 'c', 'java', 'onesc']) {
    const out = await roundtrip(L, pyIf, 'список + if');
    ok(out === '99\n', 'список + if → ' + L, JSON.stringify(out));
  }

  // строки в списках: pascal/1С/python/js/java — да; c/кумир — честный отказ
  // (тур 37: java-цель научилась String[] — лаконичный Processing-стиль)
  const pyStr = 's = ["а", "б"]\nprint(s[1])';
  ok((await roundtrip('pascal', pyStr, 'строки pascal')) === 'б\n', 'pascal: array of string');
  ok((await roundtrip('onesc', pyStr, 'строки 1С')) === 'б\n', '1С: Новый Массив + Добавить');
  ok((await roundtrip('java', pyStr, 'строки java')) === 'б\n', 'java: String[] (тур 37)');
  await expectRefusal('c', pyStr, 'строки → C', 'типа «str»');
  await expectRefusal('kumir', pyStr, 'строки → КуМИР', 'типа «str»');

  // пустой список: python/js/1С — ок; типизированные — отказ
  await roundtrip('onesc', 'a = []\nprint(len(a))', 'пустой список 1С');
  await expectRefusal('pascal', 'a = []\nprint(len(a))', 'пустой список → Pascal', 'пустой');
  await expectRefusal('c', 'a = []\nprint(len(a))', 'пустой список → C', 'пустой');

  // смешанные элементы — отказ везде, кроме динамических python/js/1С
  await expectRefusal('pascal', 'a = [1, "x"]\nprint(a[0])', 'смешанный список → Pascal', 'смешанными');
  await expectRefusal('c', 'a = [1, "x"]\nprint(a[0])', 'смешанный список → C', 'смешанными');

  // тур 30: for..in по списку-переменной — pascal/c/java переводят индексным циклом
  // (раньше перевод ПАДАЛ внутренней ошибкой «.map is not a function»)
  const pyForin = 'a = [7, 8, 9]\nfor x in a:\n    print(x)';
  for (const L of ['pascal', 'c', 'java']) {
    const out = await roundtrip(L, pyForin, 'for..in по списку');
    ok(out === '7\n8\n9\n', 'for..in по списку → ' + L, JSON.stringify(out));
  }
  await expectRefusal('kumir', pyForin, 'for..in → КуМИР', 'вид цикла');
  await expectRefusal('onesc', pyForin, 'for..in → 1С', 'for..in');

  // тур 30: for..in по списку-ЛИТЕРАЛУ — литерал поднимается во временный массив __lit<N>
  const pyForinLit = 'for x in [5, 6]:\n    print(x)';
  for (const L of ['pascal', 'c', 'java']) {
    const out = await roundtrip(L, pyForinLit, 'for..in по литералу');
    ok(out === '5\n6\n', 'for..in по литералу → ' + L, JSON.stringify(out));
  }

  // тур 30: append/insert к массиву фиксированного размера — честный отказ
  // (раньше эмитилось «a.append(5)» — в Pascal даже не парсился)
  await expectRefusal('pascal', 'a = [1, 2]\na.append(5)\nprint(a[0])', 'append → Pascal', 'фиксирован');
  await expectRefusal('c', 'a = [1, 2]\na.append(5)\nprint(a[0])', 'append → C', 'фиксирован');
  await expectRefusal('java', 'a = [1, 2]\na.append(5)\nprint(a[0])', 'append → Java', 'фиксирован');
  await expectRefusal('pascal', 'a = [1, 2]\na.insert(0, 9)\nprint(a[0])', 'insert → Pascal', 'фиксирован');
  // js — динамический: append работает как родной
  ok((await roundtrip('javascript', 'a = [1, 2]\na.append(5)\nprint(a[1], a[2])', 'append → js')) === '2 5\n',
    'append → JavaScript: динамический массив');

  // тур 30: повторное присваивание списку ДРУГОЙ длины — отказ (переполняло массив);
  // той же длины — работает
  await expectRefusal('pascal', 'a = [1, 2, 3]\na = [1, 2]\nprint(a[0])', 'resize → Pascal', 'другой длины');
  await expectRefusal('c', 'a = [1, 2, 3]\na = [1, 2]\nprint(a[0])', 'resize → C', 'другой длины');
  ok((await roundtrip('pascal', 'a = [1, 2, 3]\na = [7, 8, 9]\nprint(a[0])', 're-init той же длины')) === '7\n',
    'повторный литерал той же длины → Pascal');

  // тур 30: вывод массива целиком — Pascal/C печатают (writeln(a)/cout — как PascalABC),
  // Java — честный отказ (println(массив) в реальном Java печатает хеш-код)
  ok((await roundtrip('pascal', 'a = [1, 2, 3]\nprint(a)', 'print массива pascal')) === '[1, 2, 3]\n',
    'print(a) целиком → Pascal: writeln массива');
  ok((await roundtrip('c', 'a = [1, 2, 3]\nprint(a)', 'print массива c')) === '[1, 2, 3]\n',
    'print(a) целиком → C: cout массива');
  await expectRefusal('java', 'a = [1, 2, 3]\nprint(a)', 'print массива → Java', 'целиком');

  // список внутри функции: 1С — ок (динамический массив без деклараций), pascal — честный отказ
  const pyFn = 'def f(x):\n    a = [x, x + 1]\n    return a[1]\nprint(f(5))';
  ok((await roundtrip('onesc', pyFn, 'список в функции 1С')) === '6\n', '1С: список в процедуре');
  await expectRefusal('pascal', 'def f(x):\n    a = [x, x + 1]\n    return a[1]\nprint(f(5))', 'список в функции → Pascal', 'внутри функций');

  console.log(fails ? '\n✗ ПРОВАЛЕНО: ' + fails : '\n═ СПИСКИ-ЛИТЕРАЛЫ В ПЕРЕВОДАХ: ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ ═');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(2); });
