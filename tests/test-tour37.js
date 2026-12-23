/* Тур 37 — приёмочные проверки (jsdom/harness).
 * Задание 1: кортеж в for — «for i in 1,2,3:» парсится и исполняется,
 *            переводится во все языки (КуМИР/1С — честный отказ, как раньше).
 * Задание 2: переводы в Java/JavaScript — лаконичный стиль Processing:
 *            без public class Main / static / System.out, типы void/int/float/String,
 *            println()/print() (в JS — println()/printn(), без __pyadd__/__pymul__/str()).
 * Дополнительно: java-парсер — int[] (префикс/постфикс, верхний уровень/метод),
 *            присваивания и a[0]=… на верхнем уровне, print без переноса.
 * Запуск: node tests/test-tour37.js */
'use strict';
const { ctx, runLang } = require('./harness');
const IDE = ctx.IDE;

let fails = 0, done = 0;
function ok(cond, name, extra) {
  done++;
  if (cond) console.log('  ✓ ' + name);
  else { fails++; console.log('  ✗ FAIL ' + name + (extra ? ' (' + extra + ')' : '')); }
}
function tr(from, code, to) {
  return IDE.translators.translate(IDE.langs[from].parse(code), to);
}

(async function () {
  console.log('── Задание 1: кортеж в for ──');

  // python: парсинг + исполнение
  ok((await runLang('python', 'for i in 1,2,3: print(i)')) === '1\n2\n3\n',
    'py: «for i in 1,2,3:» печатает 1 2 3');
  ok((await runLang('python', 'for i in 1,2,3,: print(i)')) === '1\n2\n3\n',
    'py: висячая запятая «1,2,3,»');
  ok((await runLang('python', 'for c in "красный", "синий": print(c)')) === 'красный\nсиний\n',
    'py: кортеж строк');
  ok((await runLang('python', 'for x in 1+1, 2*3: print(x)')) === '2\n6\n',
    'py: элементы — выражения');
  ok((await runLang('python', 'def setup():\n    size(200, 100)\n    for i in 1,2,3:\n        print(i)')) === '1\n2\n3\n',
    'py: кортеж внутри setup()');

  // переводы кортежа: исполнение переведённого кода
  const tuplePy = 'for i in 1,2,3: print(i)';
  for (const L of ['javascript', 'c', 'pascal', 'java']) {
    const out = await runLang(L, tr('python', tuplePy, L));
    ok(out === '1\n2\n3\n', 'py→' + L + ': кортеж исполняется', JSON.stringify(out));
  }
  for (const L of ['kumir', 'onesc']) {
    let refused = false;
    try { tr('python', tuplePy, L); } catch (e) { refused = true; }
    ok(refused, 'py→' + L + ': честный отказ (for..in, как раньше)');
  }

  console.log('── Задание 2: лаконичный Processing-стиль переводов ──');

  // py → java: структура вывода
  const demoPy =
    'def greet(name):\n' +
    '    return "Привет, " + name\n' +
    'def twice(n):\n' +
    '    return n * 2\n' +
    'x = 5\n' +
    'print(x, greet("мир"), twice(x))\n';
  const j = tr('python', demoPy, 'java');
  ok(j.indexOf('public class') < 0, 'py→java: НЕТ «public class»');
  ok(j.indexOf('static') < 0, 'py→java: НЕТ «static»');
  ok(j.indexOf('System.out') < 0, 'py→java: НЕТ «System.out»');
  ok(/void setup\(\)|^int x = 5;/m.test(j), 'py→java: верхний уровень скетча (int x = 5;)');
  ok(/^String greet\(String name\) \{/m.test(j), 'py→java: String greet(String name) — типы по использованию');
  ok(/^int twice\(int n\) \{/m.test(j), 'py→java: int twice(int n)');
  ok(/println\(x, /.test(j), 'py→java: println(...) лаконично (без обёрток лишних скобок; аудит-spec: многоаргументный вызов — рантайм форматирует массивы/словари как python)');
  ok((await runLang('java', j)) === '5 Привет, мир 10\n', 'py→java: перевод исполняется',
    JSON.stringify(await runLang('java', j)));

  // py → java: forrange → «for (int i = …)», float/String/boolean локалы
  const j2 = tr('python',
    'def area(r):\n    pi = 3.14\n    return pi * r * r\ns = 0\nfor i in range(1, 4):\n    s = s + i\nprint(s, area(2))\n', 'java');
  /* тур 52: range → скрытый счётчик while (значение переменной цикла после
     выхода = последнее значение тела — как в прямом режиме; раньше java-цель
     эмитила «for (int i = …)» и переменная получала значение за границей) */
  ok(/while \(__itv\d_? *</.test(j2), 'py→java: range → скрытый счётчик while');
  ok(/int i = __itv\d_?;/.test(j2), 'py→java: переменная цикла = значение счётчика');
  ok(/^float area\(/m.test(j2), 'py→java: дробный возврат типизирован (float)');
  ok((await runLang('java', j2)) === '6 12.56\n', 'py→java: floats исполняются',
    JSON.stringify(await runLang('java', j2)));

  // py → js: без служебных имён
  const js1 = tr('python', demoPy, 'javascript');
  ok(js1.indexOf('__pyadd__') < 0 && js1.indexOf('__pymul__') < 0, 'py→js: НЕТ __pyadd__/__pymul__');
  ok(!/\bstr\(/.test(js1), 'py→js: НЕТ str(...) вокруг аргументов');
  ok(/println\(/.test(js1), 'py→js: println(...)');
  ok((await runLang('javascript', js1)) === '5 Привет, мир 10\n', 'py→js: перевод исполняется',
    JSON.stringify(await runLang('javascript', js1)));
  const js2 = tr('python', 'print("a")\nprintn("b")\n', 'javascript');
  ok(/println\("a"\)/.test(js2) && /printn\("b"\)/.test(js2), 'py→js: перенос→println, без→printn');
  ok((await runLang('javascript', 'printn("a");\nprintn("b");\nprintln("c");\n')) === 'abc\n',
    'js-профиль: printn без переноса, println с переносом');

  // java-профиль: print/println — канон Processing
  ok((await runLang('java', 'void setup() {\n    print(1);\n    print(2);\n}')) === '12',
    'java: print() БЕЗ переноса (Processing)');
  ok((await runLang('java', 'void setup() {\n    println(1);\n    print(2);\n}')) === '1\n2',
    'java: println() С переносом');
  ok((await runLang('java', 'println(1);\nprintln(2);\n')) === '1\n2\n',
    'java: чистый print-скетч без main — работает');

  // из ДРУГИХ языков в java — тоже лаконично (матрица 42/42 — здесь структура)
  const jFromC = tr('c',
    '#include <cstdio>\nint main() {\n    int s = 0;\n    for (int i = 1; i <= 4; i++) { s = s + i; }\n    printf("%d\\n", s);\n    return 0;\n}', 'java');
  ok(jFromC.indexOf('public class') < 0 && jFromC.indexOf('System.out') < 0, 'c→java: без public class / System.out');
  ok(/^int s = 0;/m.test(jFromC), 'c→java: глобал с инициализатором по месту');
  ok((await runLang('java', jFromC)) === '10\n', 'c→java: исполняется', JSON.stringify(await runLang('java', jFromC)));

  const jFromJs = tr('javascript',
    'let s = 0;\nfor (let i = 1; i <= 4; i++) { s = s + i; }\nprintln(s);\n', 'java');
  ok(jFromJs.indexOf('public class') < 0 && jFromJs.indexOf('static') < 0, 'js→java: без обёртки Main');
  ok((await runLang('java', jFromJs)) === '10\n', 'js→java: исполняется', JSON.stringify(await runLang('java', jFromJs)));

  const jFromPascal = tr('pascal',
    'var i, s: integer;\nbegin\n  s := 0;\n  for i := 1 to 4 do s := s + i;\n  writeln(s);\nend.', 'java');
  ok(jFromPascal.indexOf('public class') < 0, 'pascal→java: без public class');
  ok((await runLang('java', jFromPascal)) === '10\n', 'pascal→java: исполняется',
    JSON.stringify(await runLang('java', jFromPascal)));

  console.log('── Задание 2 (доп): java-парсер — скетч-синтаксис ──');
  ok((await runLang('java', 'int[] a = new int[3];\na[0] = 7;\nprintln(a[0]);')) === '7\n',
    'java: int[] на верхнем уровне');
  ok((await runLang('java', 'void setup() {\n    int[] a = new int[2];\n    a[0] = 4;\n    println(a[0]);\n}')) === '4\n',
    'java: int[] внутри метода');
  ok((await runLang('java', 'int b[] = new int[2];\nb[1] = 9;\nprintln(b[1]);')) === '9\n',
    'java: постфиксная int b[] по-прежнему работает');
  ok((await runLang('java', 'String[] w = new String[2];\nw[0] = "мир";\nprintln(w[0]);')) === 'мир\n',
    'java: String[] на верхнем уровне');
  ok((await runLang('java', 'int s = 0;\ns = s + 3;\nprintln(s);')) === '3\n',
    'java: «имя = значение;» на верхнем уровне');

  // списки-строки py→java (тур 37: String[])
  const jStr = tr('python', 's = ["а", "б"]\nprint(s[1])', 'java');
  ok(/String\[\] s = new String\[2\];/.test(jStr), 'py→java: список строк → String[]');
  ok((await runLang('java', jStr)) === 'б\n', 'py→java: String[] исполняется',
    JSON.stringify(await runLang('java', jStr)));

  console.log('── Фикс по внешнему ревью: канонизация camelCase (Pascal/КуМИР/1С → Java/JS) ──');

  const pasApi = "var i: integer;\nbegin\n  TextSize(32);\n  DrawText('привет', 10, 50);\n  SetBackground(200, 220, 255);\n  FrameRate(30);\n  i := 7;\n  WriteLn(i, MouseX);\nend.";
  const jApi = tr('pascal', pasApi, 'java');
  ok(/textSize\(32\)/.test(jApi) && /drawText\(/.test(jApi) && /setBackground\(/.test(jApi) &&
     /frameRate\(30\)/.test(jApi), 'pascal→java: camelCase API восстановлен (textSize, drawText…)');
  ok(/mouseX/.test(jApi), 'pascal→java: живые переменные (mouseX, frameCount)');
  ok((await runLang('java', jApi)) === '70\n', 'pascal→java: WriteLn(i, mouseX) → «70» (конкатенация, не сложение)',
    JSON.stringify(await runLang('java', jApi)));
  ok(/textSize\(32\)/.test(tr('kumir', 'алг\nнач\n  TextSize(32)\nкон', 'java')), 'kumir→java: camelCase');
  ok(/textSize\(32\)/.test(tr('onesc', 'TextSize(32);', 'java')), '1С→java: camelCase');
  ok((await runLang('javascript', tr('pascal', pasApi, 'javascript'))) === '70\n', 'pascal→js: исполнение',
    JSON.stringify(await runLang('javascript', tr('pascal', pasApi, 'javascript'))));

  // sep='': числовые аргументы конкатенируются, а не складываются
  ok((await runLang('java', tr('python', 'print(1, 2, sep="")', 'java'))) === '12\n',
    'py→java: print(1, 2, sep="") → «12»');
  ok((await runLang('javascript', tr('python', 'print(1, 2, sep="")', 'javascript'))) === '12\n',
    'py→js: print(1, 2, sep="") → «12»');

  // пользовательские lowercase-имена из регистрозависимых языков НЕ трогаются
  const jOwn = tr('python', 'def textsize(x):\n    return x + 1\nprint(textsize(5))\n', 'java');
  ok(/textsize\(/.test(jOwn), 'py→java: своё имя «textsize» не переименовывается');
  ok((await runLang('java', jOwn)) === '6\n', 'py→java: своя textsize() исполняется',
    JSON.stringify(await runLang('java', jOwn)));

  console.log('');
  if (fails) { console.log('✗ ПРОВАЛЕНО: ' + fails); process.exit(1); }
  console.log('═ ТУР 37: ВСЕ ' + done + ' ПРОВЕРОК ПРОЙДЕНЫ ═');
})().catch(function (e) { console.log('✗ ОШИБКА ТЕСТА: ' + (e.msg || e.message)); process.exit(1); });
