'use strict';
/* Тур 25: continue/break/return на одной строке (недостижимый код — ошибка,
 * «;»-форма — легальна) + деление/остаток на ноль по всем языкам.
 * Запуск: node tests/test-continue-divzero.js */
const { runLang, ctx } = require('./harness');
const IDE = ctx.IDE;

const PY = [
  ['V3 однострочный continue print', 'for i in range(-3,4): if i==0: continue print(1/i)', 'Ошибк'],
  ['V3b return 5 print в блоке', 'def f():\n    return 5 print(1)\nprint(f())', 'Ошибк'],
  ['V3c break print', 'for i in range(3):\n    break print(i)\nprint("конец")', 'Ошибк'],
  ['continue; + след. оператор (легально)', 'k = 0\nfor i in range(3):\n    if i == 1: continue; k = k + 10\n    k = k + 1\nprint(k)', '2'],  // k+10 в then-ветке — мёртвый код, как в Python
  ['return; (легально)', 'def f():\n    return;\nprint(f())', 'None'],
  ['continue без «;» в блоке (легально)', 's = 0\nfor i in range(5):\n    if i == 2: continue\n    s = s + i\nprint(s)', '8'],
  ['пример юзера канонично', 'for i in range(-3, 4):\n    if i == 0:\n        continue\n    print(1 / i)', '-0.333'],
  ['print(1) print(2) без «;» — терпим (стиль)', 'print(1) print(2)', '1\n2']
];

const DIV = [
  ['py 1/0', 'python', 'print(1/0)', 'Деление на ноль'],
  ['pascal 1 div 0', 'pascal', 'var a: integer;\nbegin\n  a := 0;\n  writeln(1 div a);\nend.', 'Деление на ноль'],
  ['pascal 1 mod 0', 'pascal', 'var a: integer;\nbegin\n  a := 0;\n  writeln(1 mod a);\nend.', 'Деление на ноль'],
  ['kumir 7/a', 'kumir', 'алг\nнач\n  вещ a\n  a := 0\n  вывод 7 / a\nкон', 'Деление на ноль'],
  ['c 1/a', 'c', '#include <cstdio>\nint main() {\n    int a = 0;\n    printf("%d\\n", 1 / a);\n    return 0;\n}', 'Деление на ноль'],
  ['java 5%a', 'java', 'public class Main {\n    public static void main(String[] args) {\n        int a = 0;\n        System.out.println(5 % a);\n    }\n}', 'Деление на ноль'],
  ['1С 7/a', 'onesc', 'а = 0;\nСообщить(Строка(7 / а));', 'Деление на ноль'],
  ['1С 7%a', 'onesc', 'а = 0;\nСообщить(Строка(7 % а));', 'Деление на ноль'],
  ['js 1/0 (реальный JS)', 'javascript', 'console.log(1/0)', 'Infinity']
];

(async () => {
  let bad = 0;
  const show = (ok, name, detail) => { console.log((ok ? '✓' : '✗') + ' ' + name.padEnd(38) + (detail ? ' ' + detail : '')); if (!ok) bad++; };

  for (const [name, code, expect] of PY) {
    try {
      const out = await runLang('python', code);
      show(out.trim().indexOf(expect) === 0, name, '→ ' + JSON.stringify(out.slice(0, 34)));
    } catch (e) { show(/Ошибк|ожид/.test(expect), name, '→ ' + e.message.slice(0, 48)); }
  }
  for (const [name, lang, code, expect] of DIV) {
    try {
      const out = await runLang(lang, code);
      show(String(out).trim().indexOf(expect) === 0, name, '→ ' + JSON.stringify(String(out).slice(0, 24)));
    } catch (e) { show(e.message.indexOf(expect) >= 0, name, '→ ' + e.message.slice(0, 44)); }
  }

console.log(bad ? '✗ ПРОВАЛОВ: ' + bad : '═ CONTINUE/DIV-ZERO: ВСЕ ПРОБЫ ЗЕЛЁНЫЕ ═');
  process.exit(bad ? 1 : 0);
})();
