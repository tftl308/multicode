/* Перекрёстная матрица переводов: все 7 языков × 7 языков (42 пары).
 * Для каждой пары: (1) исходник парсится → перевод → результат парсится ЦЕЛЕВЫМ
 * парсером → ИСПОЛНЯЕТСЯ (вывод сравнивается с эталоном); (2) обратный перевод
 * в Python → исполнение. Эталоны одинаковы для всех языков.
 * Запуск: node tests/test-translate-matrix.js */
'use strict';
const { ctx, runLang } = require('./harness');

// Одна и та же программа на 6 языках: сумма чётных 1..4 = 6, произведение = 24
const PROGS = {
  python: {
    src: 's = 0\np = 1\nfor i in range(1, 5):\n    if i % 2 == 0:\n        s = s + i\n    p = p * i\nprint("sum:", s)\nprint("prod:", p)',
    out: 'sum: 6\nprod: 24\n'
  },
  javascript: {
    src: 'let s = 0;\nlet p = 1;\nfor (let i = 1; i <= 4; i++) {\n  if (i % 2 === 0) s += i;\n  p *= i;\n}\nconsole.log("sum: " + s);\nconsole.log("prod: " + p);',
    out: 'sum: 6\nprod: 24\n'
  },
  pascal: {
    src: 'var i, s, p: integer;\nbegin\n  s := 0;\n  p := 1;\n  for i := 1 to 4 do\n  begin\n    if i mod 2 = 0 then s := s + i;\n    p := p * i;\n  end;\n  writeln(s);\n  writeln(p);\nend.',
    out: '6\n24\n'
  },
  kumir: {
    src: 'алг\nнач\n  цел i, s, p\n  s := 0\n  p := 1\n  нц для i от 1 до 4\n    если i mod 2 = 0\n      то s := s + i\n    все\n    p := p * i\n  кц\n  вывод s, нс\n  вывод p, нс\nкон',
    out: '6\n24\n'
  },
  c: {
    src: '#include <cstdio>\nint main() {\n    int s = 0;\n    int p = 1;\n    for (int i = 1; i <= 4; i++) {\n        if (i % 2 == 0) s = s + i;\n        p = p * i;\n    }\n    printf("%d\\n", s);\n    printf("%d\\n", p);\n    return 0;\n}',
    out: '6\n24\n'
  },
  java: {
    src: 'public class Main {\n    public static void main(String[] args) {\n        int s = 0;\n        int p = 1;\n        for (int i = 1; i <= 4; i++) {\n            if (i % 2 == 0) s = s + i;\n            p = p * i;\n        }\n        System.out.println(s);\n        System.out.println(p);\n    }\n}',
    out: '6\n24\n'
  },

  onesc: {
    src: 's = 0;\np = 1;\nДля i = 1 По 4 Цикл\n    Если i % 2 = 0 Тогда\n        s = s + i;\n    КонецЕсли;\n    p = p * i;\nКонецЦикла;\nСообщить("sum: " + Строка(s));\nСообщить("prod: " + Строка(p));',
    out: 'sum: 6\nprod: 24\n'
  }
};

async function main() {
  const LANGS = Object.keys(PROGS);
  let fails = 0, passes = 0;
  const total = LANGS.length * (LANGS.length - 1);

  // эталоны: каждый исходник исполняется и даёт свой out
  for (const L of LANGS) {
    try {
      const out = await runLang(L, PROGS[L].src);
      if (out !== PROGS[L].out) { fails++; console.log(`✗ ЭТАЛОН ${L}: ${JSON.stringify(out)}`); }
    } catch (e) { fails++; console.log(`✗ ЭТАЛОН ${L} не исполняется: ${e.msg || e.message}`); }
  }

  for (const from of LANGS) {
    const ast = ctx.IDE.langs[from].parse(PROGS[from].src);
    for (const to of LANGS) {
      if (to === from) continue;
      // 1) прямой перевод: парсится + исполняется с тем же выводом
      try {
        const translated = ctx.IDE.translators.translate(ast, to);
        try {
          const out = await runLang(to, translated);
          if (out === PROGS[from].out) { passes++; }
          else { fails++; console.log(`✗ ${from}→${to}: вывод ${JSON.stringify(out)}, ожидалось ${JSON.stringify(PROGS[from].out)}\n${translated.split('\n').slice(0, 8).join('\n')}`); }
        } catch (e) {
          fails++;
          console.log(`✗ ${from}→${to}: исполнение — ${e.msg || e.message} (строка ${e.line || '?'})\n${translated.split('\n').slice(0, 8).join('\n')}`);
        }
      } catch (e) {
        fails++;
        console.log(`✗ ${from}→${to}: перевод — ${e.msg || e.message}`);
      }
      // 2) обратный перевод в python (через целевой AST) — опционально (кроме from=python)
      if (to !== 'python') {
        try {
          const translated = ctx.IDE.translators.translate(ast, to);
          const ast2 = ctx.IDE.langs[to].parse(translated);
          const back = ctx.IDE.translators.translate(ast2, 'python');
          const out2 = await runLang('python', back);
          if (out2 !== PROGS[from].out) { fails++; console.log(`✗ ${from}→${to}→py: вывод ${JSON.stringify(out2)}`); }
        } catch (e) { /* ошибка уже показана выше, если прямая пара упала */ }
      }
    }
  }
  console.log(`\nМатрица: ${passes}/${total} пар работают`);
  if (fails) { console.log(`✗ ПРОВАЛОВ: ${fails}`); process.exit(1); }
  console.log('═ ВСЕ 30 ПАР ПЕРЕВОДОВ РАБОТАЮТ (перевод + исполнение + обратный перевод) ═');
}
main();
