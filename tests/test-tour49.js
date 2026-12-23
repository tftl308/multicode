/* Тур 49: ускорение интерпретатора (гибридный синхронный кодген, как p5.js).
   1) Функция/метод без циклов → синхронная (plain function, без промисов).
   2) Цикл/рекурсия/new/input/delay → async-конвейер: «while True» остаётся
      останавливаемым (школьное требование тура 31).
   3) Вызов синхронной цели — без await (в т.ч. из async-кода).
   4) Хук строки — УСЛОВНЫЙ await (промис только каждый 1024-й шаг).
   5) Пул объектов сохранения + hoisted-константы кадра (без аллокаций на вызов). */
'use strict';
const h = require('./harness');
const IDE = h.ctx.IDE;

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ FAIL ' + name + (extra !== undefined ? ' (' + extra + ')' : '')); }
}

(async () => {
  console.log('── Тур 49: гибридный кодген ──');

  // 1. функция без циклов — синхронная
  let ast = IDE.langs.javascript.parse('var g = 1;\nfunction foo() { g = 2; return g; }\nfoo();\nconsole.log(g);');
  let c = IDE.codegen.compile(ast);
  ok(/\(function\(\)\{var __args=arguments;/.test(c.src) && !/async function/.test(c.src.split('S["foo"]')[1] || ''), 'функция без циклов компилируется в plain function');
  ok((await h.runLang('javascript', 'var g = 1;\nfunction foo() { g = 2; return g; }\nfoo();\nconsole.log(g);')) === '2\n', 'синхронная функция: мутация глобала и вывод («2»)');

  // 2. вызов синхронной функции — без await на месте вызова
  ast = IDE.langs.javascript.parse('function double(x) { return x + x; }\nconsole.log(double(21));');
  c = IDE.codegen.compile(ast);
  ok(/\(S\["double"\]\(/.test(c.src) && !/await S\["double"\]/.test(c.src), 'вызов синхронной функции — без await');

  // 3. функция с while — остаётся async (останавливаемость)
  ast = IDE.langs.javascript.parse('function spin() { while (true) { x = 1; } }\n');
  c = IDE.codegen.compile(ast);
  ok(/S\["spin"\]=\(async function/.test(c.src), 'while True → async (Стоп работает)');

  // 4. рекурсия — async (стек не растёт)
  ast = IDE.langs.javascript.parse('function fact(n) { if (n <= 1) return 1; return n * fact(n - 1); }\nconsole.log(fact(5));');
  c = IDE.codegen.compile(ast);
  ok(/S\["fact"\]=\(async function/.test(c.src), 'рекурсия → async (стеконезависимость)');
  ok((await h.runLang('javascript', 'function fact(n) { if (n <= 1) return 1; return n * fact(n - 1); }\nconsole.log(fact(5));')) === '120\n', 'рекурсивная функция считает («120»)');

  // 5. метод без циклов — синхронный, вызов без await; метод с циклом — async
  const clsCode = 'class P:\n    def __init__(self):\n        self.x = 0\n    def move(self):\n        self.x = self.x + 1\n    def spin(self):\n        while True:\n            self.x = 1\np = P()\np.move()\nprint(p.x)';
  ast = IDE.langs.python.parse(clsCode);
  c = IDE.codegen.compile(ast);
  ok(/"move":\(function/.test(c.src), 'метод без циклов — синхронный');
  ok(/"spin":\(async function/.test(c.src), 'метод с while — async');
  ok(!/await __method__\(.*move/.test(c.src), 'вызов синхронного метода move — без await');
  ok((await h.runLang('python', clsCode)) === '1\n', 'класс: p.move() → self.x == 1 («1»)');

  // 6. вызов async-функции из синхронной — запрещён анализом (sync-фн не зовёт async)
  const mixCode = 'function slow() { var s = 0; while (s < 5) { s = s + 1; } return s; }\nfunction fast() { return slow() + 1; }\nconsole.log(fast());';
  ast = IDE.langs.javascript.parse(mixCode);
  c = IDE.codegen.compile(ast);
  ok(/S\["fast"\]=\(async function/.test(c.src), 'функция, зовущая async-функцию, сама async');
  ok((await h.runLang('javascript', mixCode)) === '6\n', 'цепочка fast→slow считает («6»)');

  // 7. хук строки — условный await (промис только каждый 1024-й шаг)
  ast = IDE.langs.javascript.parse('var i = 0;\nwhile (i < 3) { i = i + 1; }\nconsole.log(i);');
  c = IDE.codegen.compile(ast);
  ok(/var __tk=__rt__\.stmt\(/.test(c.src) && /if\(__tk\)await __tk;/.test(c.src), 'хук инструкции — условный await');
  ok(!/await __rt__\.stmt\(/.test(c.src), 'безусловных await-хуков больше нет');

  // 8. программа с input — остаётся на async-конвейере целиком
  ast = IDE.langs.python.parse('x = input()\nprint(x + 1)');
  c = IDE.codegen.compile(ast);
  ok(!c.sync && /await __input__\(/.test(c.src), 'программа с input: верхний уровень async, ввод ждёт панели');

  // 9. legacy-режим (старые браузеры): compiled.sync = true
  c = IDE.codegen.compile(IDE.langs.python.parse('print(1)'), { legacy: true });
  ok(c.sync === true && !/async/.test(c.src), 'legacy-режим: синхронная сборка, ES5');

  // 10. пул сохранения: вложенные вызовы не путают слоты
  const nested = 'var a = 1; var b = 2;\nfunction inner() { var t = 10; return t; }\nfunction outer() { var u = 20; return inner() + u; }\nconsole.log(outer());\nconsole.log(a);';
  ast = IDE.langs.javascript.parse(nested);
  c = IDE.codegen.compile(ast);
  ok((await h.runLang('javascript', nested)) === '30\n1\n', 'вложенные вызовы: пул saveVarsM корректен («30\\n1»)');

  // 11. семантика тура 27 не тронута (мутация/затенение/school-модель)
  const t27 = 'var g = 1;\nfunction m1() { g = 2; }\nm1(); console.log(g);\nfunction m2() { var g = 5; }\nm2(); console.log(g);\n';
  ast = IDE.langs.javascript.parse(t27);
  ok((await h.runLang('javascript', t27)) === '2\n2\n', 'семантика тура 27: мутация 2, локал m2 удалён → 2');

  console.log(fail ? '✗ ПРОВАЛЕНО: ' + fail : '═ Тур 49: все проверки пройдены ═');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FAIL ' + e.message); process.exit(1); });
