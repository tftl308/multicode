/* Матрица 20 типовых ошибок начинающих (практика из WebProcessing Studio / 20_errors.md):
 * каждая ошибка должна быть ПОЙМАНА — синтаксис на парсере (точная строка),
 * рантайм — с дружелюбным сообщением, смысловые — линтером IDE.app.lintRules.
 * Запуск: node tests/test-errors-matrix.js */
'use strict';
const { ctx, runLang } = require('./harness');

const CASES = [
  // ── Синтаксические (парсер, точная строка) ──
  { n: 'py: незакрытая скобка',        lang: 'python', code: 'x = (1 + 2\nprint(x)',            kind: 'parse' },
  { n: 'py: незакрытая строка',         lang: 'python', code: 's = "hello\nprint(s)',            kind: 'parse', line: 1, has: 'Незакрытая строка' },
  { n: 'py: сломанный заголовок def',   lang: 'python', code: 'def f(:\n    pass',               kind: 'parse' },
  { n: 'js: var a = ;',                 lang: 'javascript', code: 'var a = ;\nconsole.log(1);',  kind: 'parse', line: 1 },
  { n: 'js: незакрытая функция',        lang: 'javascript', code: 'function draw() {\n  drawCircle(1,1,1);', kind: 'parse' },
  { n: 'pas: пустое присваивание',      lang: 'pascal', code: 'begin\n  s := ;\nend.',           kind: 'parse', line: 2 },
  { n: 'kum: незакрытая кавычка вывода', lang: 'kumir', code: 'алг\nнач\n  вывод "Привет\nкон',  kind: 'parse' },
  { n: 'c: int a = ;',                  lang: 'c', code: 'int main() {\n    int a = ;\n    return 0;\n}', kind: 'parse', line: 2 },
  { n: 'java: int a = ;',               lang: 'java', code: 'public class Main {\n    public static void main(String[] args) {\n        int a = ;\n    }\n}', kind: 'parse', line: 3 },
  // ── Рантайм (дружелюбное сообщение + строка) ──
  { n: 'py: необъявленная переменная',  lang: 'python', code: 'x = 1\nprint(y)',                  kind: 'runtime', line: 2, has: '«y»' },
  { n: 'py: необъявленная функция',     lang: 'python', code: 'missingFunc(1, 2)',                kind: 'runtime', has: 'missingFunc' },
  { n: 'js: необъявленная функция',     lang: 'javascript', code: 'totalGarbage();', kind: 'runtime', has: 'totalGarbage' },
  { n: 'js: метод у числа',             lang: 'javascript', code: 'var x = 5;\nx = x.toLowerCase();\nconsole.log(x);', kind: 'runtime', has: 'toLowerCase' },
  { n: 'pas: необъявленная переменная', lang: 'pascal', code: 'begin\n  writeln(ghost)\nend.',     kind: 'runtime', has: 'ghost' },
  { n: 'kum: необъявленная величина',   lang: 'kumir', code: 'алг\nнач\n  вывод ghost, нс\nкон',  kind: 'runtime', has: 'ghost' },
  { n: 'c: необъявленная функция',      lang: 'c', code: 'int main() {\n    ghostFn(1);\n    return 0;\n}', kind: 'runtime', has: 'ghostFn' },
  { n: 'java: необъявленная переменная', lang: 'java', code: 'public class Main {\n    public static void main(String[] args) {\n        int a = nonexistent + 1;\n    }\n}', kind: 'runtime', has: 'nonexistent' },
  { n: 'py: индекс вне списка',         lang: 'python', code: 'a = [1, 2]\nprint(a[5])',           kind: 'runtime', line: 2 },
  { n: 'py: деление на ноль',           lang: 'python', code: 'print(1 / 0)',                      kind: 'runtime', has: 'Деление' },
];

// ── Смысловые (линтер, без запуска) ──
const LINT_CASES = [
  { n: 'py: if x = 5 (присваивание в условии)', lang: 'python', code: 'x = 5\nif x = 5:\n    print(x)', has: '==' },
  { n: 'py: print без скобок', lang: 'python', code: 'print "hi"', has: 'скобок' },
  { n: 'py: пропущено двоеточие if', lang: 'python', code: 'x = 1\nif x > 0\n    print(x)', has: 'двоеточие' },
  { n: 'pas: := в условии if', lang: 'pascal', code: 'var x: integer;\nbegin\n  if x := 5 then writeln(x);\nend.', has: 'присваивание' },
];

async function main() {
  let fails = 0, passes = 0;

  const catchErr = async (langId, code) => {
    try { await runLang(langId, code); return null; }
    catch (e) { return e; }
  };

  for (const c of CASES) {
    const e = await catchErr(c.lang, c.code);
    if (!e) { fails++; console.log(`✗ ${c.n} — ОШИБКА НЕ ПОЙМАНА`); continue; }
    // строка runtime-ошибки — как в IDE: через friendly() (rt.lastLine → исходник)
    const fr = (ctx.IDE.rt && ctx.IDE.rt.current && ctx.IDE.rt.friendly(e)) || {};
    const line = e.line || fr.line || (e.loc && e.loc.line) || 0;
    const msg = String(e.msg || e.message || fr.message || '');
    let ok = true, why = [];
    if (c.kind === 'parse' && !e.line && !e.msg) { ok = false; why.push('не похоже на ошибку парсера'); }
    if (c.line && line !== c.line) { ok = false; why.push(`строка ${line}, ожидалась ${c.line}`); }
    if (c.has && !msg.includes(c.has)) { ok = false; why.push(`в сообщении нет «${c.has}»: ${msg.slice(0, 80)}`); }
    if (ok) { passes++; console.log(`✓ ${c.n} — (строка ${line}) ${msg.slice(0, 60)}`); }
    else { fails++; console.log(`✗ ${c.n} — ${why.join('; ')}`); }
  }

  // линтер (без DOM: вызываем lintRules напрямую)
  ctx.IDE.app = ctx.IDE.app || {};
  // подменяем i18n-зависимости: lintRules в 19-app.js — загрузим его поверх
  const fs = require('fs'), path = require('path'), vm = require('vm');
  // минимальные заглушки для загрузки 19-app.js вне DOM
  ctx.IDE.editor = ctx.IDE.editor || { markError(){}, getText: () => '', setText(){}, setBreakpoints(){}, setLanguage(){}, onChangeCb: null };
  ctx.IDE.ui = ctx.IDE.ui || {};
  try {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', '19-app.js'), 'utf8'), ctx, { filename: '19-app.js' });
  } catch (e) { /* boot-часть может требовать DOM — методы уже в IDE.app */ }

  for (const c of LINT_CASES) {
    try {
      const w = ctx.IDE.app.lintRules(c.code, c.lang);
      if (w && w.length && (!c.has || w[0].msg.includes(c.has))) {
        passes++; console.log(`✓ ${c.n} — предупреждение: ${w[0].msg.slice(0, 60)}`);
      } else { fails++; console.log(`✗ ${c.n} — линтер промолчал: ${JSON.stringify(w)}`); }
    } catch (e) { fails++; console.log(`✗ ${c.n} — исключение линтера: ${e.message}`); }
  }

  console.log(`\n${passes}/${CASES.length + LINT_CASES.length} поймано`);
  if (fails) { console.log(`✗ ПРОВАЛЕНО: ${fails}`); process.exit(1); }
  console.log('═ ВСЕ 23 ОШИБКИ/ПРЕДУПРЕЖДЕНИЯ ПОЙМАНЫ ═');
}

// ══════════ Матрица типовых ошибок × ВСЕ 6 ЯЗЫКОВ (по 20_errors.md) ══════════
// Для каждого языка — свой набор из 20 канонических типов, где применим.
const LANG_CASES = {
    python: [
      ['распаковка: несовпадение длины', 'a, b = [1, 2, 3]\n', 'runtime', 1, 'Распаковка'],
      ['распаковка: не список', 'a, b = 5\n', 'runtime', 1, 'не является списком'],
      ['запись вне границ списка', 'a = [1, 2]\na[5] = 0\n', 'runtime', 2, 'вне диапазона'],
    ],
  python: [
    ['незакрытая скобка', 'x = (1 + 2\nprint(x)', 'parse'],
    ['незакрытая строка', 's = "hello\nprint(s)', 'parse'],
    ['пустое присваивание', 'x = ;', 'parse'],
    ['сломанный def', 'def f(:\n    pass', 'parse'],
    ['необъявленная переменная', 'x = 1\nprint(y)', 'runtime', 2, '«y»'],
    ['необъявленная функция', 'missingFunc(1, 2)', 'runtime', 0, 'missingFunc'],
    ['метод у числа', 'x = 5\nprint(x.lower())', 'runtime', 2, 'lower'],
    ['вызов не-функции', 'x = 5\nx()', 'runtime'],
    ['индекс вне списка', 'a = [1, 2]\nprint(a[5])', 'runtime', 2, 'вне диапазона'],
    ['деление на ноль', 'print(1 / 0)', 'runtime', 1, 'Деление на ноль'],
    ['«=» в условии', 'x = 5\nif x = 5:\n    print(x)', 'lint', '=='],
    ['пропущено двоеточие', 'x = 1\nif x > 0\n    print(x)', 'lint', 'двоеточие'],
    ['print без скобок', 'print "hi"', 'lint', 'скобок'],
    ['индексация числа', 'x = 5\nx[0] = 1\nprint(x)', 'runtime'],
  ],
  javascript: [
    ['незакрытая скобка', 'var a = (1 + 2;\nconsole.log(a);', 'parse'],
    ['незакрытая строка', 'var s = "hello;\nconsole.log(s);', 'parse'],
    ['пустая инициализация', 'var a = ;\nconsole.log(1);', 'parse'],
    ['незакрытая функция', 'function draw() {\n  drawCircle(1, 1, 1);', 'parse'],
    ['лишняя скобка', 'console.log(1);\n)', 'parse'],
    ['необъявленная переменная', 'var x = 1;\nconsole.log(nope);', 'runtime', 2, 'nope'],
    ['необъявленная функция', 'totalGarbage();', 'runtime', 0, 'totalGarbage'],
    ['метод у числа', 'var x = 5;\nx = x.toLowerCase();\nconsole.log(x);', 'runtime', 2, 'toLowerCase'],
    ['вызов не-функции', 'var x = 5;\nx();', 'runtime'],
    ['«=» в условии', 'let x = 5;\nif (x = 5) console.log(x);', 'lint', '=='],
    ['лишняя ) отдельной строкой', 'if (x > 1) {\n  console.log(1);\n}\n)', 'lint'],
    ['присваивание в while', 'let i = 0;\nwhile (i = 5) { break; }', 'lint', '=='],
  ],
  pascal: [
    ['незакрытая строка', "begin\n  writeln('hello);\nend.", 'parse'],
    ['пустое присваивание', 'begin\n  s := ;\nend.', 'parse', 2],
    ['пропущен end', 'begin\n  writeln(1);', 'parse'],
    ['необъявленная переменная', 'begin\n  writeln(ghost)\nend.', 'runtime', 2, '«ghost»'],
    ['необъявленная процедура', 'begin\n  ghostFn();\nend.', 'runtime', 0, 'ghostfn'],
    [':= в условии if', 'var x: integer;\nbegin\n  if x := 5 then writeln(x);\nend.', 'lint', 'присваивание'],
    ['вызов не-функции', 'var x: integer;\nbegin\n  x := 5;\n  x();\nend.', 'runtime'],
    ['индекс вне массива', 'var a: array[1..2] of integer;\nbegin\n  a[1] := 1;\n  writeln(a[9]);\nend.', 'runtime'],
  ],
  kumir: [
    ['незакрытая кавычка вывода', 'алг\nнач\n  вывод "Привет\nкон', 'parse'],
    ['пустое присваивание', 'алг\nнач\n  x := ;\nкон', 'parse'],
    ['нет кц', 'алг\nнач\n  нц для i от 1 до 3\n    вывод i, нс\nкон', 'parse'],
    ['нет все', 'алг\nнач\n  если 1 > 0\n    вывод 1, нс\nкон', 'parse'],
    ['необъявленная величина', 'алг\nнач\n  вывод ghost, нс\nкон', 'runtime', 3, '«ghost»'],
    ['необъявленный алгоритм', 'алг\nнач\n  ghostFn()\nкон', 'runtime', 0, 'ghostfn'],
    ['нечётные кавычки в выводе (lint)', 'алг\nнач\n  вывод "Привет"и", нс\nкон', 'lint', 'кавычк'],
  ],
  c: [
    ['незакрытая скобка', 'int main() {\n    int a = (1 + 2;\n    return 0;\n}', 'parse'],
    ['незакрытая строка', '#include <stdio.h>\nint main() {\n    printf("hello);\n    return 0;\n}', 'parse'],
    ['пустая инициализация', 'int main() {\n    int a = ;\n    return 0;\n}', 'parse', 2],
    ['нет закрывающей }', 'int main() {\n    printf("hi");', 'parse'],
    ['необъявленная переменная', 'int main() {\n    printf("%d", ghost);\n    return 0;\n}', 'runtime', 0, 'ghost'],
    ['необъявленная функция', 'int main() {\n    ghostFn(1);\n    return 0;\n}', 'runtime', 0, 'ghostFn'],
    ['«=» в условии', '#include <stdio.h>\nint main() {\n    int x = 5;\n    if (x = 5) printf("%d", x);\n    return 0;\n}', 'lint', '=='],
    ['метод у числа (формат)', 'int main() {\n    int x = 5;\n    printf(x.toLowerCase());\n    return 0;\n}', 'runtime'],
  ],
  java: [
    ['незакрытая скобка', 'public class Main {\n    public static void main(String[] args) {\n        int a = (1 + 2;\n    }\n}', 'parse'],
    ['незакрытая строка', 'public class Main {\n    public static void main(String[] args) {\n        System.out.println("hello);\n    }\n}', 'parse'],
    ['пустая инициализация', 'public class Main {\n    public static void main(String[] args) {\n        int a = ;\n    }\n}', 'parse', 3],
    ['нет закрывающей }', 'public class Main {\n    public static void main(String[] args) {\n        System.out.println("hi");', 'parse'],
    ['несуществующее поле класса', 'public class Main {\n    public static void main(String[] args) {\n        Main.missing = 1;\n    }\n}', 'parse'],
    ['необъявленная переменная', 'public class Main {\n    public static void main(String[] args) {\n        int a = nonexistent + 1;\n    }\n}', 'runtime', 3, '«nonexistent»'],
    ['необъявленная функция', 'public class Main {\n    public static void main(String[] args) {\n        ghostFn(1);\n    }\n}', 'runtime', 0, 'ghostFn'],
    ['«=» в условии', 'public class Main {\n    public static void main(String[] args) {\n        int x = 5;\n        if (x = 5) System.out.println(x);\n    }\n}', 'lint', '=='],
  ]
};

async function mainLangMatrix() {
  let f2 = 0, p2 = 0;
  for (const lang of Object.keys(LANG_CASES)) {
    for (const [n, code, kind, line, has] of LANG_CASES[lang]) {
      if (kind === 'lint') {
        try {
          const w = ctx.IDE.app.lintRules(code, lang);
          if (w && w.length && (!has || w[0].msg.includes(has))) { p2++; }
          else { f2++; console.log(`✗ ${lang}/${n} — линтер промолчал`); }
        } catch (e) { f2++; console.log(`✗ ${lang}/${n} — исключение линтера: ${e.message}`); }
        continue;
      }
      let e = null;
      try { await runLang(lang, code); } catch (er) { e = er; }
      if (!e) { f2++; console.log(`✗ ${lang}/${n} — НЕ ПОЙМАНА`); continue; }
      const fr = (ctx.IDE.rt && ctx.IDE.rt.current && ctx.IDE.rt.friendly(e)) || {};
      const eline = e.line || fr.line || 0;
      const msg = String(e.msg || e.message || fr.message || '');
      let ok = true;
      if (line && eline !== line) { ok = false; }
      if (has && !msg.includes(has)) { ok = false; }
      if (ok) { p2++; }
      else f2++, console.log(`✗ ${lang}/${n} — строка ${eline} (ожид ${line || '?'}), msg: ${msg.slice(0, 60)}`);
    }
  }
  const total = Object.values(LANG_CASES).reduce((a, b) => a + b.length, 0);
  console.log(`\nМатрица ×6 языков: ${p2}/${total} поймано`);
  if (f2) { console.log('✗ ПРОВАЛОВ: ' + f2); process.exit(1); }
  console.log('═ ВСЕ ТИПОВЫЕ ОШИБКИ НА ВСЕХ ЯЗЫКАХ ПОЙМАНЫ ═');
}

main().then(mainLangMatrix);
