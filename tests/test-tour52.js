/* Тур 52: консистентность прямого режима и переводов (найдено при подготовке
   спецификации для стороннего проекта — Правила_Cpp.md §6).
   1) printf: %d — усечение к нулю (было округление в прямом / как есть в
      переводе), %.Nf — точность, %5d/%05d — ширина; %n и неизвестные
      конвертеры — одинаково в прямом и переводах.
   2) C: литеральное целочисленное деление — и в ИНИЦИАЛИЗАЦИИ объявлений
      (int x = 7 / 2 → 3; раньше 3.5).
   3) Range-циклы: значение переменной после цикла = последнее значение тела
      (как в прямом режиме) для js/c/java всегда; pascal/1С при шаге ≠ ±1.
   4) Инклюзивность десугара: pascal «1..3» с присваиванием в теле не теряет
      итерацию (было 12 вместо 123).
   5) s.c_str() работает в переводах C++ → JS. */
'use strict';
const h = require('./harness');
const IDE = h.ctx.IDE;

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ FAIL ' + name + (extra !== undefined ? ' (' + extra + ')' : '')); }
}

(async () => {
  console.log('── Тур 52: прямой режим = перевод ──');

  // 1. printf: форматы идентичны в прямом и во всех переводах
  const cFmt = 'int main() {\n  printf("%.2f|%d|%5d|%05d|%f|%5.1f|%n", 3.14159, 3.5, 42, 42, 3.5, 3.14159);\n}';
  const dFmt = (await h.runLang('c', cFmt)).trim();
  ok(dFmt === '3.14|3|   42|00042|3.500000|  3.1|', 'printf прямой: форматы+усечение %d', dFmt);
  for (const target of ['javascript', 'pascal', 'kumir', 'java', 'onesc', 'python']) {
    let out = null;
    try { out = (await h.runLang(target, IDE.translators.translate(IDE.langs.c.parse(cFmt), target))).trim(); }
    catch (e) { out = 'ERR: ' + e.message; }
    ok(out === dFmt, 'C→' + target + ': printf идентичен', out);
  }

  // 2. литеральное деление в инициализации объявлений
  const cDecl = 'int main() {\n  int x = 7 / 2;\n  double d = 7 / 2;\n  printf("%d %f\\n", x, d);\n  return 0;\n}';
  const dDecl = (await h.runLang('c', cDecl)).trim();
  ok(dDecl === '3 3.000000', 'C прямой: int x = 7/2 → 3 (целое деление литералов)', dDecl);
  const vDecl = (await h.runLang('javascript', IDE.translators.translate(IDE.langs.c.parse(cDecl), 'javascript'))).trim();
  ok(vDecl === dDecl, 'C→JS: объявление с 7/2 совпадает', vDecl);

  // 3. деление переменных + %d — усечение одинаково
  const cDiv = 'int main() {\n  int a = 7, b = 2;\n  printf("%d %d\\n", a / b, (int)(a / b));\n}';
  const dDiv = (await h.runLang('c', cDiv)).trim();
  const vDiv = (await h.runLang('javascript', IDE.translators.translate(IDE.langs.c.parse(cDiv), 'javascript'))).trim();
  ok(dDiv === '3 3' && vDiv === dDiv, 'C: деление переменных — прямой = перевод', dDiv + ' ≠ ' + vDiv);

  // 4. range-цикл: значение переменной после цикла (последнее значение тела)
  const loopCases = [
    ['python', 'for i in range(3):\n    pass\nprint(i)', '2'],
    ['python', 'for i in range(6, 0, -2):\n    print(i)\nprint(i)', '6\n4\n2\n2'],
    ['pascal', 'var x: integer;\nbegin\n  for x := 1 to 3 do write(x);\n  writeln(x);\nend.', '1233'],
    ['pascal', 'var x: integer;\nbegin\n  for x := 3 downto 1 do write(x);\n  writeln(x);\nend.', '3211'],
    ['kumir', 'алг\nнач\n  цел i\n  нц для i от 1 до 3\n    вывод i\n  кц\n  вывод i, нс\nкон', '1233'],
  ];
  for (const [L, code, want] of loopCases) {
    const d = (await h.runLang(L, code)).trim();
    ok(d === want, L + ' прямой: после цикла последнее значение', d);
    for (const target of ['javascript', 'c', 'java', 'pascal', 'kumir']) {
      if (target === L) continue;
      let out = null;
      try { out = (await h.runLang(target, IDE.translators.translate(IDE.langs[L].parse(code), target))).trim(); }
      catch (e) { out = 'ERR: ' + e.message; }
      // pascal write без разделителя vs newline-печать целей — сравниваем состав значений
      ok(out === d, L + '→' + target + ': после цикла совпадает', out);
    }
  }

  // 5. инклюзивность десугара: тело присваивает переменную цикла
  const pBody = 'var x: integer;\nbegin\n  for x := 1 to 3 do begin write(x); x := x end;\n  writeln;\nend.';
  const dBody = (await h.runLang('pascal', pBody)).trim();
  const vBody = (await h.runLang('javascript', IDE.translators.translate(IDE.langs.pascal.parse(pBody), 'javascript'))).trim();
  ok(dBody === '123' && vBody === dBody, 'pascal: тело-присваивание не теряет итерацию (123)', dBody + ' ≠ ' + vBody);

  // 6. c_str в переводах
  const cStr = 'int main() {\n  string s = "hi";\n  printf("%s\\n", s.c_str());\n  cout << s.c_str() << endl;\n}';
  const dStr = (await h.runLang('c', cStr)).trim();
  const vStr = (await h.runLang('javascript', IDE.translators.translate(IDE.langs.c.parse(cStr), 'javascript'))).trim();
  ok(dStr === 'hi\nhi' && vStr === dStr, 'C: s.c_str() — прямой = перевод', vStr);

  // 7. классический C for — семантика «за границей» сохранена
  const cFor = 'int main() {\n  int i;\n  for (i = 1; i <= 3; i++) printf("%d", i);\n  printf(" %d\\n", i);\n}';
  const dFor = (await h.runLang('c', cFor)).trim();
  const vFor = (await h.runLang('javascript', IDE.translators.translate(IDE.langs.c.parse(cFor), 'javascript'))).trim();
  ok(dFor === '123 4' && vFor === dFor, 'C: классический for — после цикла за границей (4)', vFor);

  // 8. аудит спецификации (после v1.66): строки/списки в python-переводах —
  //    '-'*10 во всех целях молча давал NaN, [1,2]+[3] в js — строку «1,23»
  const pySem = "print('-' * 10)\ns = 'ab'\nprint(s * 3)\nprint(3 * 4)";
  const dSem = (await h.runLang('python', pySem)).trim();
  ok(dSem === '----------\nababab\n12', 'python прямой: повтор строк', dSem);
  for (const target of ['javascript', 'pascal', 'kumir', 'java', 'onesc']) {
    let out = null;
    try { out = (await h.runLang(target, IDE.translators.translate(IDE.langs.python.parse(pySem), target))).trim(); }
    catch (e) { out = 'ERR: ' + e.message; }
    ok(out === dSem, 'python→' + target + ': повтор строк идентичен', out);
  }
  // склеивание/повторение списков: динамические цели — идентично,
  // типизированные — честный отказ (списки-литералы в выражениях вне подмножества)
  const pyLst = 'a = [1, 2] + [3]\nprint(a)\nb = [0]\nprint(b * 3)';
  const dLst = (await h.runLang('python', pyLst)).trim();
  ok(dLst === '[1, 2, 3]\n[0, 0, 0]', 'python прямой: склеивание/повтор списков', dLst);
  for (const target of ['javascript', 'pascal', 'kumir', 'java', 'onesc']) {
    let out = null, refused = false;
    try { out = (await h.runLang(target, IDE.translators.translate(IDE.langs.python.parse(pyLst), target))).trim(); }
    catch (e) { refused = /Нельзя перевести/.test(e.message); }
    if (target === 'javascript' || target === 'java')
      ok(out === dLst, 'python→' + target + ': списки идентичны', out);
    else
      ok(refused, 'python→' + target + ': списки-литералы в выражениях — честный отказ', out);
  }
  // стиль тура 37 сохранён: числа — обычным «*», без __pymul__
  const styCode = IDE.translators.translate(IDE.langs.python.parse('i = 5\nprint(i * 2, 3 * 4)'), 'javascript');
  ok(styCode.indexOf('__pymul__') < 0 && styCode.indexOf('*') >= 0, 'стиль: числовое «*» без __pymul__', styCode.replace(/\n/g, ' '));
  // 8b. аудит спецификации: python-дефолты параметров терялись (f(1) → NaN)
  const pyDef = "def f(t, u=2):\n    return t + u\nprint(f(1), f(1, 3))";
  const dDef = (await h.runLang('python', pyDef)).trim();
  ok(dDef === '3 4', 'python прямой: дефолт параметра', dDef);
  for (const target of ['javascript', 'pascal', 'c', 'java', 'kumir', 'onesc']) {
    let out = null;
    try { out = (await h.runLang(target, IDE.translators.translate(IDE.langs.python.parse(pyDef), target))).trim(); }
    catch (e) { out = 'ERR: ' + e.message; }
    ok(out === dDef, 'python→' + target + ': дефолт параметра работает', out);
  }
  const defJs = IDE.translators.translate(IDE.langs.python.parse(pyDef), 'javascript');
  ok(/if \(u == null\) u = 2;/.test(defJs), 'python→js: дефолт — пролог в теле функции', defJs.replace(/\n/g, ' '));
  // 8c. аудит спецификации: печать словарей/массивов в переводах — как в python
  const pyPr = "d = {'k': 5}\nprint(d)\nprint('d =', d, len(d))";
  const dPr = (await h.runLang('python', pyPr)).trim();
  for (const target of ['javascript', 'java', 'onesc']) {
    let out = null;
    try { out = (await h.runLang(target, IDE.translators.translate(IDE.langs.python.parse(pyPr), target))).trim(); }
    catch (e) { out = 'ERR: ' + e.message; }
    ok(out === dPr, 'python→' + target + ': печать словаря идентична', out);
  }
  const pyPr2 = "a = [1, 2]\nprint('a=', a, 'len', len(a))";
  const dPr2 = (await h.runLang('python', pyPr2)).trim();
  for (const target of ['javascript', 'pascal', 'c', 'kumir', 'onesc']) {
    let out = null;
    try { out = (await h.runLang(target, IDE.translators.translate(IDE.langs.python.parse(pyPr2), target))).trim(); }
    catch (e) { out = 'ERR: ' + e.message; }
    ok(out === dPr2, 'python→' + target + ': печать массива идентична', out);
  }
  // 8d. 1С: end='' — честный отказ (в 1С нет печати без переноса)
  let onescEnd = null;
  try { onescEnd = IDE.translators.translate(IDE.langs.python.parse("print('x', end='')"), 'onesc'); } catch (e) { onescEnd = null; }
  ok(onescEnd === null, "python→1С: end='' — честный отказ", onescEnd);
  // round-trip py→js→py: вывод идентичен
  const rtJs = IDE.translators.translate(IDE.langs.python.parse(pySem + "\na = [1, 2] + [3]\nprint(a)"), 'javascript');
  const rtPy = IDE.translators.translate(IDE.langs.javascript.parse(rtJs), 'python');
  const rtOut = (await h.runLang('python', rtPy)).trim();
  ok(rtOut === '----------\nababab\n12\n[1, 2, 3]', 'python→js→python: round-trip идентичен', rtOut);

  console.log('══ ТУР 52: ' + pass + ' проверок, провалов ' + fail + ' ══');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
