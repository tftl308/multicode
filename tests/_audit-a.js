/* Тур 51 / АУДИТ: дифференциальный тестер «агент A».
   Для каждой программы каждого языка: (1) прямой запуск, (2) перевод в JS и
   запуск переведённого, (3) сравнение выводов. Ловит расхождения перевода
   (пространства имён, доступность переменных, семантика параметров). */
'use strict';
const h = require('./harness');
const IDE = h.ctx.IDE;

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ FAIL ' + name + (extra ? ' — ' + extra : '')); }
}

const CASES = [
  // ── доступность/мутация глобалов из функций ──
  ['python', 'g = 1\ndef m():\n    global g\n    g = g + 1\nm()\nm()\nprint(g)', 'global-мутация'],
  ['python', 'g = 1\ndef m():\n    print(g)\n    h = 2\nm()\nprint(g)', 'чтение глобала без global'],
  ['javascript', 'var g = 1;\nfunction m() { g = g + 1; }\nm(); m();\nconsole.log(g);', 'js мутация глобала'],
  ['pascal', 'var g: integer;\nprocedure inc;\nbegin\n  g := g + 1;\nend;\nbegin\n  g := 1;\n  inc; inc;\n  writeln(g);\nend.', 'pascal мутация глобала'],
  ['kumir', 'алг\nнач\n  цел g\n  g := 1\n  у(g)\n  у(g)\n  вывод g, нс\nкон\nалг у(арг цел a)\nнач\n  g := g + 1\nкон', 'кумир мутация глобала'],
  ['onesc', 'г = 1;\nПроцедура У()\n  г = г + 1;\nКонецПроцедуры\nУ(); У();\nСообщить(Строка(г));', '1С мутация глобала'],
  ['c', 'int g = 1;\nvoid inc() {\n  g = g + 1;\n}\nvoid setup() {\n  inc(); inc();\n  printf("%d\\n", g);\n}', 'C мутация глобала'],
  ['java', 'int g = 1;\nvoid inc() {\n  g = g + 1;\n}\nvoid setup() {\n  inc(); inc();\n  println(g);\n}', 'java static-мутация'],
  // ── локалы не видны снаружи, параметры по значению ──
  ['python', 'def m():\n    x = 5\nm()\ntry:\n    print(x)\nexcept Exception as e:\n    print("локал скрыт")', 'py локал скрыт'],
  ['pascal', 'procedure p;\nvar x: integer;\nbegin\n  x := 5;\nend;\nbegin\n  p;\n  writeln(1);\nend.', 'pascal локал'],
  ['kumir', 'алг\nнач\n  у\n  вывод 1, нс\nкон\nалг у\nнач\n  цел x\n  x := 5\nкон', 'кумир локал вспом.алг'],
  // ── рез-параметры КуМИР ──
  ['kumir', 'алг\nнач\n  цел a, b\n  a := 3\n  б(a, b)\n  вывод a, " ", b, нс\nкон\nалг б(арг цел x, рез цел y)\nнач\n  y := x * x\nкон', 'кумир арг+рез'],
  // ── функции с возвратом ──
  ['pascal', 'function f(n: integer): integer;\nbegin\n  if n <= 1 then f := 1\n  else f := n * f(n - 1);\nend;\nbegin\n  writeln(f(5));\nend.', 'pascal рекурсия f:='],
  ['kumir', 'алг цел F(цел n)\nнач\n  если n <= 1\n    то знач := 1\n    иначе знач := n * F(n - 1)\n  все\nкон\nалг\nнач\n  вывод F(5), нс\nкон', 'кумир знач рекурсия'],
  ['onesc', 'Функция Ф(н)\n  Если н <= 1 Тогда\n    Возврат 1;\n  КонецЕсли;\n  Возврат н * Ф(н - 1);\nКонецФункции\nСообщить(Строка(Ф(5)));', '1С функция рекурсия'],
  // ── массивы/списки: мутация элемента видна ──
  ['python', 'a = [1, 2, 3]\ndef m():\n    a[0] = 99\nm()\nprint(a[0])', 'py мутация списка'],
  ['javascript', 'var a = [1, 2, 3];\nfunction m() { a[0] = 99; }\nm();\nconsole.log(a[0]);', 'js мутация массива'],
  ['pascal', 'var a: array[0..2] of integer;\nprocedure m;\nbegin\n  a[0] := 99;\nend;\nbegin\n  a[0] := 1;\n  a[1] := 2;\n  a[2] := 3;\n  m;\n  writeln(a[0]);\nend.', 'pascal мутация массива'],
  ['c', 'int a[3];\nvoid m() {\n  a[0] = 99;\n}\nvoid setup() {\n  a[0] = 1; a[1] = 2; a[2] = 3;\n  m();\n  printf("%d\\n", a[0]);\n}', 'C мутация массива'],
  ['kumir', 'алг\nнач\n  цел таб a[0:2]\n  a[0] := 1\n  a[1] := 2\n  a[2] := 3\n  у(a)\n  вывод a[0], нс\nкон\nалг у(арг цел таб t)\nнач\n  t[0] := 99\nкон', 'кумир таблица-параметр'],
  // ── пространства имён: переменная с именем API-функции ──
  ['pascal', 'var random: integer;\nbegin\n  random := 5;\n  writeln(random);\nend.', 'pascal random-переменная'],
  ['kumir', 'алг\nнач\n  цел random\n  random := 5\n  вывод random, нс\nкон', 'кумир random-переменная'],
  ['onesc', 'random = 5;\nСообщить(Строка(random));', '1С random-переменная'],
  ['python', 'line = 5\nprint(line)', 'py line-переменная'],
  ['javascript', 'var sin = 42;\nconsole.log(sin);', 'js sin-переменная'],
  // ── вложенные функции (python) ──
  ['python', 'def outer():\n    x = 10\n    def inner():\n        print(x + 1)\n    inner()\nouter()', 'py вложенный def читает локал'],
  // ── классы/ООП ──
  ['python', 'class C:\n    def __init__(self):\n        self.v = 7\n    def get(self):\n        return self.v\nc = C()\nprint(c.get())', 'py класс поле+метод'],
  ['java', 'int total = 0;\nclass B {\n  int v;\n  B(int x) {\n    v = x;\n    total = total + v;\n  }\n  int get() {\n    return v;\n  }\n}\nvoid setup() {\n  B a = new B(3);\n  B b = new B(4);\n  println(a.get() + b.get());\n  println(total);\n}', 'java классы, static-поле класса'],
  // ── семантика деления/остатка (отрицательные) ──
  ['python', 'print(-7 // 2)\nprint(-7 % 2)', 'py floor-div/mod'],
  ['javascript', 'console.log(Math.floor(-7 / 2));\nconsole.log((( -7 % 2) + 2) % 2);', 'js floor-div/mod (руками)'],
  ['pascal', 'begin\n  writeln(-7 div 2);\n  writeln(-7 - (-7 div 2) * 2);\nend.', 'pascal div/mod'],
  ['c', 'void setup() {\n  printf("%d\\n", -7 / 2);\n  printf("%d\\n", -7 % 2);\n}', 'C trunc-div/mod'],
  ['kumir', 'алг\nнач\n  вывод -7 div 2, " ", -7 mod 2, нс\nкон', 'кумир div/mod'],
];

(async () => {
  console.log('── АУДИТ-А: дифференциальный прогон (прямой vs перевод→JS) ──');
  const problems = [];
  for (const [L, code, name] of CASES) {
    let direct = null, viaJs = null, dErr = '', jErr = '';
    try { direct = await h.runLang(L, code); } catch (e) { dErr = String(e.message || e).slice(0, 60); }
    if (!dErr) {
      try {
        const ast = IDE.langs[L].parse(code);
        const js = IDE.translators.translate(ast, 'javascript');
        viaJs = await h.runLang('javascript', js);
      } catch (e) { jErr = String(e.message || e).slice(0, 60); }
    }
    const same = dErr ? null : (jErr ? false : direct === viaJs);
    if (dErr) { problems.push(L + ' [' + name + ']: сам запуск упал — ' + dErr); ok(false, L + ' [' + name + '] запуск', dErr); }
    else if (jErr) { problems.push(L + ' [' + name + ']: перевод→JS упал — ' + jErr); ok(false, L + ' [' + name + '] перевод', jErr); }
    else if (!same) { problems.push(L + ' [' + name + ']: выводы РАЗНЫЕ: ' + JSON.stringify(direct) + ' vs ' + JSON.stringify(viaJs)); ok(false, L + ' [' + name + '] совпадение', JSON.stringify(direct) + ' vs ' + JSON.stringify(viaJs)); }
    else ok(true, L + ' [' + name + ']: ' + JSON.stringify(direct.trim().slice(0, 24)) + ' = перевод');
  }
  console.log('═══ АГЕНТ А: ' + pass + ' ✓, ' + fail + ' ✗ ═══');
  problems.forEach(p => console.log('  • ' + p));
  process.exit(fail ? 1 : 0);
})();
