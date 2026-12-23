/* Тур 58: del — удаление элемента списка/ключа словаря ВО ВСЕХ 7 ЯЗЫКАХ.
   Единый оператор del a[i] (КуМИР/1С — также «удалить a[i]»); отрицательный
   индекс — с конца; вне диапазона/отсутствующий ключ — честные ошибки;
   переводы между всеми языками — прямые. */
'use strict';
const h = require('./harness');
const IDE = h.ctx.IDE;

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ FAIL ' + name + (extra !== undefined ? ' (' + extra + ')' : '')); }
}

(async () => {
  console.log('── Тур 58: del во всех языках ──');

  // ── A. нативное исполнение ──
  const cases = [
    ['python', 'a = [1, 2, 3, 4]\ndel a[0]\ndel a[-1]\nprint(a)\n', '[2, 3]'],
    ['javascript', 'var a = [1, 2, 3, 4];\ndel a[1];\nprint(a[0], a[1], a[2]);\n', '1 3 4'],
    ['java', 'int[] a = {1, 2, 3, 4};\ndel a[2];\nprint(a[0], a[1], a[2]);\n', '1 2 4'],
    ['c', 'int a[4];\na[0] = 1;\na[1] = 2;\na[2] = 3;\ndel a[0];\nprintf("%d %d\\n", a[0], a[1]);\n', '2 3'],
  ];
  for (const [lang, code, want] of cases) {
    try { const o = (await h.runLang(lang, code)).trim(); ok(o === want, lang + ': del по индексу', o); }
    catch (e) { ok(false, lang + ': del по индексу', e.message + ' @' + e.line); }
  }
  // pascal: 1-базированные array[1..N]
  try {
    const o = (await h.runLang('pascal',
      'var\n  a: array[1..4] of integer;\nbegin\n  a[1] := 10;\n  a[2] := 20;\n  a[3] := 30;\n  del a[2];\n  writeln(a[1], \' \', a[2])\nend.')).trim();
    ok(o === '10 30', 'pascal: del (элементы сдвигаются)', o);
  } catch (e) { ok(false, 'pascal: del', e.message + ' @' + e.line); }
  // kumir: «удалить» + del, таблица [1:N]
  try {
    const o = (await h.runLang('kumir',
      'алг\nнач\n  цел таб a[1:4]\n  a[1] := 10\n  a[2] := 20\n  a[3] := 30\n  удалить a[1]\n  вывод a[1], " ", a[2]\nкон')).trim();
    ok(o === '20 30', 'kumir: удалить a[i] (русский алиас)', o);
  } catch (e) { ok(false, 'kumir: удалить', e.message + ' @' + e.line); }
  try {
    const o = (await h.runLang('kumir',
      'алг\nнач\n  цел таб a[1:3]\n  a[1] := 7\n  a[2] := 8\n  del a[2]\n  вывод a[1]\nкон')).trim();
    ok(o === '7', 'kumir: del a[i] (латинский)', o);
  } catch (e) { ok(false, 'kumir: del', e.message + ' @' + e.line); }
  // onesc
  try {
    const o = (await h.runLang('onesc',
      'а = Новый Массив;\nа.Добавить(10);\nа.Добавить(20);\nа.Добавить(30);\nудалить а[1];\nСообщить(а[0] + " " + а[1]);')).trim();
    ok(o === '10 30', '1С: удалить а[i]', o);
  } catch (e) { ok(false, '1С: удалить', e.message + ' @' + e.line); }

  // ── B. словари ──
  try {
    const o = (await h.runLang('python', 'd = {"x": 1, "y": 2, "z": 3}\ndel d["y"]\nprint(len(d), d["x"], d["z"])\n')).trim();
    ok(o === '2 1 3', 'py: del d[«ключ»] — словарь', o);
  } catch (e) { ok(false, 'py: del словарь', e.message); }
  try {
    const o = (await h.runLang('javascript', 'var d = {x: 1, y: 2};\ndel d["y"];\nprint(d.x);\n')).trim();
    ok(o === '1', 'js: del объекта по ключу', o);
  } catch (e) { ok(false, 'js: del объект', e.message); }

  // ── C. честные ошибки ──
  let msg = '';
  try { await h.runLang('python', 'a = [1, 2]\ndel a[5]\n'); } catch (e) { msg = e.message; }
  ok(/Индекс удаления 5 вне диапазона/.test(msg), 'py: вне диапазона — ошибка', msg);
  msg = '';
  try { await h.runLang('python', 'a = [1, 2]\ndel a[-3]\n'); } catch (e) { msg = e.message; }
  ok(/вне диапазона/.test(msg), 'py: отрицательный за пределами — ошибка', msg);
  msg = '';
  try { await h.runLang('python', 'd = {}\ndel d["нет"]\n'); } catch (e) { msg = e.message; }
  ok(/Ключ «нет» не найден/.test(msg), 'py: отсутствующий ключ — ошибка', msg);
  msg = '';
  try { await h.runLang('python', 'del x\n'); } catch (e) { msg = e.message; }
  ok(/После del ожидается элемент/.test(msg), 'py: del переменной — отказ с подсказкой', msg);
  msg = '';
  try { await h.runLang('python', 'a = [1, 2, 3]\ndel a[0:2]\n'); } catch (e) { msg = e.message; }
  ok(/После del ожидается элемент/.test(msg), 'py: del среза — отказ', msg);
  msg = '';
  try { await h.runLang('python', 'a = [1, 2]\ndel a[0], a[1]\n'); } catch (e) { msg = e.message; }
  ok(/несколькими целями/.test(msg), 'py: del a[0], a[1] — отказ', msg);
  msg = '';
  try { await h.runLang('python', 's = "abc"\ndel s[0]\n'); } catch (e) { msg = e.message; }
  ok(/только из списка или словаря/.test(msg), 'py: del из строки — ошибка', msg);
  msg = '';
  try { await h.runLang('javascript', 'var a = [1];\ndel a[3];\n'); } catch (e) { msg = e.message; }
  ok(/вне диапазона/.test(msg), 'js: вне диапазона — ошибка', msg);
  msg = '';
  try { await h.runLang('java', 'int[] a = {1};\ndel a[2];\n'); } catch (e) { msg = e.message; }
  ok(/вне диапазона/.test(msg), 'java: вне диапазона — ошибка', msg);

  // ── D. del в цикле (живой список) ──
  try {
    const o = (await h.runLang('python', 'a = [1, 2, 3, 4, 5]\ni = 0\nwhile i < len(a):\n    if a[i] % 2 == 0:\n        del a[i]\n    else:\n        i = i + 1\nprint(a)\n')).trim();
    ok(o === '[1, 3, 5]', 'py: удаление чётных в цикле (классика)', o);
  } catch (e) { ok(false, 'py: del в цикле', e.message); }

  // ── E. переводы: py → все → py ──
  const pySrc = 'a = [1, 2, 3, 4]\ndel a[1]\ndel a[-1]\nprint(a[0], a[1])\n';
  const want = (await h.runLang('python', pySrc)).trim();
  for (const tgt of ['javascript', 'java', 'c', 'pascal', 'kumir', 'onesc']) {
    try {
      const tr = IDE.translators.translate(IDE.langs.python.parse(pySrc), tgt);
      const o = (await h.runLang(tgt, tr)).trim();
      const delLine = (tr.split('\n').filter(l => /del |удалить |\.splice\(/.test(l))[0] || '').trim();
      ok(o === want, 'py→' + tgt + ': исполняется одинаково', o + ' | ' + delLine);
      const back = IDE.translators.translate(IDE.langs[tgt].parse(tr), 'python');
      const o2 = (await h.runLang('python', back)).trim();
      ok(o2 === want, tgt + '→py: обратный перевод сходится', o2);
    } catch (e) { ok(false, 'py↔' + tgt, e.message); }
  }

  // ── F. имена del не сломаны ──
  try {
    const o = (await h.runLang('javascript', 'var del = 5;\nprint(del);\n')).trim();
    ok(o === '5', 'js: del как имя переменной работает', o);
  } catch (e) { ok(false, 'js: del имя', e.message); }
  try {
    const o = (await h.runLang('java', 'int del = 3;\nprintln(del);\n')).trim();
    ok(o === '3', 'java: del как имя переменной работает', o);
  } catch (e) { ok(false, 'java: del имя', e.message); }

  console.log('══ ТУР 58: ' + pass + ' проверок, провалов ' + fail + ' ══');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
