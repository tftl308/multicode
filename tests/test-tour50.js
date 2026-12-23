/* Тур 50: локалы функций — настоящие JS-переменные (замыкания, как p5.js).
   1) Параметры и объявленные локалы — замыкания (без S-скоупа, без save/restore).
   2) Семантика тура 27 сохранена: мутация существующего глобала, затенение,
      school-модель точек входа, рез-параметры КуМИР.
   3) Чтение необъявленной переменной — прежняя ошибка «не определена».
   4) Глобал в функции читается до записи — наследуется (пролог).
   5) Примеры Esfera есть в python/javascript/java/c (внизу списков) и работают. */
'use strict';
const h = require('./harness');
const IDE = h.ctx.IDE;

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ FAIL ' + name + (extra !== undefined ? ' (' + extra + ')' : '')); }
}

(async () => {
  console.log('── Тур 50: замыкания локалов ──');

  // 1. локалы — замыкания (без S-доступа в теле)
  let c = IDE.codegen.compile(IDE.langs.java.parse(
    'void setup() {\n  size(200, 200);\n  println(f(3));\n}\nint f(int n) {\n  int s = 0;\n  for (int i = 1; i <= n; i++) {\n    s = s + i;\n  }\n  return s;\n}'));
  let fnSrc = c.src.substr(c.src.indexOf('S["f"]=(async'));
  ok(/^S\["f"\]=\(async function\(n\)\{var __args=arguments;var s,i;/.test(fnSrc), 'функция: параметры+локалы — var-замыкания (цикл → async, но кадр чистый)');
  ok(fnSrc.indexOf('__saveVars') < 0 && fnSrc.indexOf('try{') < 0, 'функция без save/restore и try/finally');
  ok(/S\["s"\]/.test(fnSrc) === false, 'тело не ходит в S за локалами');

  // 2. семантика мутации/затенения
  ok((await h.runLang('javascript', 'var g = 1;\nfunction m() { g = 2; }\nm(); console.log(g);')) === '2\n', 'мутация существующего глобала (g=2)');
  ok((await h.runLang('javascript', 'var g = 1;\nfunction m() { var g = 5; }\nm(); console.log(g);')) === '1\n', 'var-локал затеняет глобал (g=1)');
  ok((await h.runLang('python', 'g = 1\ndef m():\n    g = 2\nm()\nprint(g)')) === '1\n', 'python: присваивание без global — локал (g=1)');
  ok((await h.runLang('python', 'g = 1\ndef m():\n    global g\n    g = 2\nm()\nprint(g)')) === '2\n', 'python: global — мутация (g=2)');

  // 3. чтение необъявленной — прежняя ошибка
  let threw = false, msg = '';
  try { await h.runLang('python', 'def foo():\n    x = 5\nfoo()\nprint(x)'); } catch (e) { threw = true; msg = e.message || String(e); }
  ok(threw && /не определена|not defined/.test(msg), 'чтение локала другой функции — «не определена»', msg.slice(0, 60));

  // 4. глобал читается в функции до записи — наследуется
  ok((await h.runLang('python', 'g = 7\ndef m():\n    print(g)\n    g = 2\nm()\nprint(g)')) === '7\n7\n', 'глобал наследуется до локальной записи (7, глобал не тронут)');

  // 5. school-модель: setup/draw держат имена (не замыкания)
  c = IDE.codegen.compile(IDE.langs.python.parse('def setup():\n    h = 100\ndef draw():\n    print(h)'));
  ok(/S\["setup"\]=[ (]*a?s?y?n?c? ?f?u?n?c?t?i?o?n?.*__saveVars/.test(c.src) && /S\["h"\]=/.test(c.src), 'setup — S-модель: имена идут в скоуп (school-модель)');

  // 6. рез-параметры КуМИР — прежний путь
  const kum = 'алг\nнач\n  цел a, b\n  a := 5\n  свап(a, b)\n  вывод a, " ", b, нс\nкон\nалг свап(арг цел x, рез цел y)\nнач\n  y := x * 2\nкон';
  let kout = '';
  try { kout = await h.runLang('kumir', kum); } catch (e) { kout = 'ERR ' + e.message; }
  ok(kout.trim() === '5 10', 'КуМИР рез-параметр работает (копирование обратно)', JSON.stringify(kout.slice(0, 40)));

  // 7. рекурсия + замыкания
  ok((await h.runLang('javascript', 'function fact(n) { if (n <= 1) return 1; var r = n * fact(n - 1); return r; }\nconsole.log(fact(5));')) === '120\n', 'рекурсия с локалом-замыканием («120»)');

  // 8. вложенные функции — S-модель (замыкания выключены)
  c = IDE.codegen.compile(IDE.langs.python.parse('def outer():\n    def inner():\n        print(1)\n    inner()'));
  ok(/S\["outer"\]=\(async function/.test(c.src) && /S\["inner"\]/.test(c.src), 'вложенный def — прежняя S-модель');

  // 9. примеры Esfera — внизу списков четырёх языков, работают
  console.log('── Тур 50: примеры Esfera ──');
  for (const L of ['python', 'javascript', 'java', 'c']) {
    const list = IDE.examples[L];
    const last = list[list.length - 1];
    ok(last && last.name.indexOf('Esfera') === 0, L + ': последний пример — Esfera');
    try {
      await h.runLang(L, last.code);
      ok(true, L + ': esfera запускается без ошибок');
    } catch (e) {
      ok(false, L + ': esfera запускается без ошибок', String(e.message).slice(0, 60));
    }
  }
  for (const L of ['pascal', 'kumir', 'onesc']) {
    const list = IDE.examples[L];
    /* тур 59: Esfera теперь во всех 7 языках — поведение идентично (tests/_t59cmp.js) */
    ok(list[list.length - 1].name.indexOf('Esfera') === 0, L + ': esfera добавлен (тур 59)');
  }

  console.log(fail ? '✗ ПРОВАЛЕНО: ' + fail : '═ Тур 50: все проверки пройдены ═');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FAIL ' + e.message); process.exit(1); });
