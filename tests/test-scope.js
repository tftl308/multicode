'use strict';
const { runLang } = require('./harness');

/* Тур 27: парадигмы языков — видимость переменных.
 * Канонические правила: локальные переменные функций/процедур НЕ видны снаружи;
 * существующие глобалы функции мутируют; параметры по значению (кроме рез КуМИР);
 * setup()/draw() — точки входа скетча: держат новые имена (упрощение режима
 * рисования). Запуск: node tests/test-scope.js */
let fails = 0;
const CASES = [
  // [имя, язык, код, ожидание: 'err:подстрока' или 'out:строка']
  ['py локал def', 'python', 'def foo():\n    x = 5\nfoo()\nprint(x)', 'err:не определена'],
  ['py глобал-мутация', 'python', 'g = 1\ndef foo():\n    global g\n    g = 2\nfoo()\nprint(g)', 'out:2'],
  ['py setup→draw общие', 'python', 'def setup():\n    h = 100\ndef draw():\n    print(h)\nsetup()\ndraw()', 'out:100'],
  ['js локал function', 'javascript', 'function foo() { var x = 5; }\nfoo();\nconsole.log(x);', 'err:не определена'],
  ['js let локал', 'javascript', 'function foo() { let x = 5; }\nfoo();\nconsole.log(x);', 'err:не определена'],
  ['js мутация глобала', 'javascript', 'var g = 1;\nfunction foo() { g = 2; }\nfoo();\nconsole.log(g);', 'out:2'],
  ['pascal локал процедуры', 'pascal', 'procedure foo;\nvar x: integer;\nbegin\n  x := 5;\nend;\nbegin\n  foo;\n  writeln(x);\nend.', 'err:не определена'],
  ['pascal мутация глобала', 'pascal', 'var g: integer;\nprocedure foo;\nbegin\n  g := 2;\nend;\nbegin\n  g := 1;\n  foo;\n  writeln(g);\nend.', 'out:2'],
  ['kumir локал вспом.алг', 'kumir', 'алг\nнач\n  ф()\n  вывод x\nкон\nалг ф\nнач\n  цел x\n  x := 7\nкон', 'err:не определена'],
  ['kumir мутация глобала', 'kumir', 'алг\nнач\n  цел g\n  g := 1\n  у(g)\n  вывод g, нс\nкон\nалг у(арг цел a)\nнач\n  g := 2\nкон', 'out:2'],
  ['kumir рез копируется', 'kumir', 'алг\nнач\n  цел g\n  g := 1\n  удвоить(g)\n  вывод g, нс\nкон\nалг удвоить(рез цел a)\nнач\n  a := a * 2\nкон', 'out:2'],
  ['kumir арг по значению', 'kumir', 'алг\nнач\n  цел g\n  g := 1\n  ф(g)\n  вывод g, нс\nкон\nалг ф(арг цел a)\nнач\n  a := 99\nкон', 'out:1'],
  ['c локал функции', 'c', 'void foo() {\n    int x = 5;\n}\nint main() {\n    foo();\n    printf(\"%d\\n\", x);\n    return 0;\n}', 'err:не определена'],
  ['c мутация глобала', 'c', 'int g = 1;\nvoid foo() {\n    g = 2;\n}\nint main() {\n    foo();\n    printf(\"%d\\n\", g);\n    return 0;\n}', 'out:2'],
  ['java локал метода', 'java', 'public class Main {\n    public static void main(String[] args) {\n        foo();\n        System.out.println(x);\n    }\n    static void foo() { int x = 5; }\n}', 'err:не определена'],
  ['java мутация статика', 'java', 'public class Main {\n    static int g = 1;\n    public static void main(String[] args) {\n        foo();\n        System.out.println(g);\n    }\n    static void foo() { g = 2; }\n}', 'out:2'],
  ['1С локал процедуры', 'onesc', 'Процедура П()\n    х = 5\nКонецПроцедуры\nП();\nСообщить(Строка(х));', 'err:не определена'],
  ['1С мутация глобала', 'onesc', 'г = 1\nПроцедура П()\n    г = 2\nКонецПроцедуры\nП();\nСообщить(Строка(г));', 'out:2'],
  ['1С Перем модульная', 'onesc', 'Перем г;\nПроцедура П()\n    г = 2\nКонецПроцедуры\nП();\nСообщить(Строка(г));', 'out:2'],
  ['1С setup→draw общие', 'onesc', 'Процедура setup()\n    h = 100\nКонецПроцедуры\nПроцедура draw()\n    Сообщить(Строка(h))\nКонецПроцедуры\nsetup()\ndraw()', 'out:100']
];

(async () => {
  for (const [name, lang, code, expect] of CASES) {
    try {
      const out = await runLang(lang, code);
      const okk = expect.startsWith('out:') && out.trim() === expect.slice(4);
      console.log((okk ? '✓' : '✗') + ' ' + name.padEnd(24) + ' → ' + JSON.stringify(out.trim().slice(0, 24)));
      if (!okk) fails++;
    } catch (e) {
      const okk = expect.startsWith('err:') && e.message.indexOf(expect.slice(4)) >= 0;
      console.log((okk ? '✓' : '✗') + ' ' + name.padEnd(24) + ' → ' + e.message.slice(0, 40));
      if (!okk) fails++;
    }
  }
  console.log(fails ? '✗ ПРОВАЛОВ: ' + fails : '═ ВИДИМОСТЬ ПЕРЕМЕННЫХ: ВСЕ ПРОБЫ ЗЕЛЁНЫЕ ═');
  process.exit(fails ? 1 : 0);
})();
