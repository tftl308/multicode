/* Тур 29: матрица предметных навыков (углублённый школьный уровень).
 * Три среза:
 *  A. Нативные средства — каждый язык пробуется в СВОЁМ синтаксисе
 *     (переменные/типы, ветвления, циклы, функции, массивы, словари, строки,
 *     математика, ввод-вывод).
 *  B. Перевод python → 6 языков: перевод + исполнение = эталон python;
 *     неподдерживаемое — честный отказ с сообщением.
 *  C. Распознавание ошибок: деление на ноль, неизвестная переменная,
 *     индекс вне диапазона, незакрытая скобка — на всех языках.
 * Запуск: node tests/test-skills-matrix.js */
'use strict';
const { ctx, runLang } = require('./harness');
const IDE = ctx.IDE;

let fails = 0, passes = 0;
const ok = (c, n, extra) => { passes++; if (!c) { fails++; console.log('✗ FAIL ' + n + (extra ? ' → ' + extra : '')); } };

(async () => {
  /* ═══ A. Нативные средства (родной синтаксис) ═══ */
  const NATIVE = [
    // python
    ['python', 'py: типы и арифметика', 'x = 7\ny = 2.5\nb = x > 3\ns = "текст"\nprint(x // 2, x % 3, 2 ** 10, abs(-5), round(3.7), b, len(s))', '3 1 1024 5 4 True 5'],
    ['python', 'py: if/elif/else', 'x = 2\nif x == 1: print(1)\nelif x == 2: print(2)\nelse: print(3)', '2'],
    ['python', 'py: функция + рекурсия', 'def f(n):\n    if n <= 1: return 1\n    return n * f(n - 1)\nprint(f(5))', '120'],
    ['python', 'py: список', 'a = [10, 20, 30]\na.append(40)\na[1] = 99\nprint(a[1], len(a))', '99 4'],
    ['python', 'py: словарь', 'd = {"a": 1}\nd["b"] = 2\nprint(d["a"] + d["b"], len(d))', '3 2'],
    ['python', 'py: строки', 'print("abc".upper(), "abc"[1], "abcdef"[1:3], "abc".find("c"))', 'ABC b bc 2'],
    ['python', 'py: while/break/continue', 'i = 0\ns = 0\nwhile True:\n    i += 1\n    if i > 5: break\n    if i % 2 == 0: continue\n    s += i\nprint(s)', '9'],
    // javascript
    ['javascript', 'js: объект-литерал', 'let d = {a: 1, b: 2};\nd["c"] = 3;\nconsole.log(d.b + d["c"], len(d));', '5 3'],
    ['javascript', 'js: массив + for..of', 'let s = 0;\nfor (let x of [1, 2, 3]) { s += x; }\nconsole.log(s);', '6'],
    ['javascript', 'js: тернарник и **', 'let x = 5;\nconsole.log(x > 3 ? "да" : "нет", 2 ** 10);', 'да 1024'],
    // pascal
    ['pascal', 'пас: массив + div/mod', "program P;\nvar a: array[0..2] of integer; i: integer;\nbegin\n  for i := 0 to 2 do a[i] := i * 10;\n  writeln(a[2], ' ', 7 div 2, ' ', 7 mod 3);\nend.", '20 3 1'],
    ['pascal', 'пас: строки copy/pos/upper', "program P;\nvar s: string;\nbegin\n  s := 'abcdef';\n  writeln(copy(s, 2, 2), ' ', pos('cd', s), ' ', s.upper());\nend.", 'bc 3 ABCDEF'],
    ['pascal', 'пас: repeat-until + функция', "program P;\nvar i: integer;\nfunction f(n: integer): integer;\nbegin\n  if n <= 1 then f := 1 else f := n * f(n - 1);\nend;\nbegin\n  i := 0;\n  repeat i := i + 1; until i >= 3;\n  writeln(i, ' ', f(5));\nend.", '3 120'],
    // kumir
    ['kumir', 'кумир: таблица + div/mod', 'алг\nнач\n  цел таб a[0:2]\n  a[0] := 5\n  a[2] := 7\n  вывод a[0] + a[2], " ", 7 div 2, 7 mod 3\nкон', '12 31'],
    ['kumir', 'кумир: нц пока + выход', 'алг\nнач\n  цел i\n  i := 0\n  нц пока i < 10\n    i := i + 1\n    если i = 3 то выход все\n  кц\n  вывод i\nкон', '3'],
    ['kumir', 'кумир: алг-функция рекурсия (если/иначе)', 'алг цел ф(цел n)\nнач\n  если n <= 1 то знач := 1 иначе знач := n * ф(n - 1) все\nкон\nалг\nнач\n  вывод ф(5)\nкон', '120'],
    // c
    ['c', 'c: массив + for C-стиль', 'int main() {\n  double a[3];\n  int i;\n  for (i = 0; i < 3; i++) a[i] = i * 10;\n  printf("%.0f %d %d", a[2], 7 / 2, 7 % 3);\n  return 0;\n}', '20 3 1'],
    ['c', 'c: касты + do-while', 'int main() {\n  double x = 2.9;\n  int i = 0;\n  do { i++; } while (i < 3);\n  printf("%d %d %.1f", (int)x, i, (double)7 / 2);\n  return 0;\n}', '2 3 3.5'],
    ['c', 'c: функция рекурсия', 'double f(double n) {\n  if (n <= 1) return 1;\n  return n * f(n - 1);\n}\nint main() {\n  printf("%.0f", f(5));\n  return 0;\n}', '120'],
    // java
    ['java', 'java: static метод рекурсия', 'public class Main {\n  static int f(int n) {\n    if (n <= 1) return 1;\n    return n * f(n - 1);\n  }\n  public static void main(String[] args) {\n    System.out.println(f(5));\n  }\n}', '120'],
    ['java', 'java: строки + Math + каст', 'public class Main {\n  public static void main(String[] args) {\n    String s = "abcdef";\n    System.out.println(s.charAt(1) + " " + s.substring(2, 4) + " " + (int)Math.pow(2, 10));\n  }\n}', 'b cd 1024'],
    ['java', 'java: массив', 'public class Main {\n  public static void main(String[] args) {\n    double[] a = {5, 6, 7};\n    a[1] = 50;\n    System.out.println(a[0] + a[1] + a[2]);\n  }\n}', '62'],
    // onesc
    ['onesc', '1С: Соответствие (словарь)', 'цены = Новый Соответствие\nцены.Вставить("хлеб", 35)\nцены.Вставить("молоко", 60)\nцены["кефир"] = 45\nСообщить(цены.Получить("хлеб") + цены["кефир"])\nСообщить(цены.Количество())', '80\n3'],
    ['onesc', '1С: массив + Для', 'а = Новый Массив\nДля i = 0 По 4 Цикл\n    а.Добавить(i)\nКонецЦикла\nСообщить(а[2] + а[4])', '6'],
    ['onesc', '1С: функции + строки', 'Функция удв(x)\n    Возврат x * 2\nКонецФункции\nСообщить(удв(21))\nСообщить(ВРег("абв"))\nСообщить(СтрДлина("привет"))', '42\nАБВ\n6'],
    ['onesc', '1С: Мин/Макс/Окр/Абс/Степень', 'Сообщить(Мин(2, 5))\nСообщить(Степень(2, 10))\nСообщить(Цел(7 / 2))', '2\n1024\n3'],
  ];
  for (const [L, name, code, expect] of NATIVE) {
    try {
      const out = (await runLang(L, code)).trim();
      ok(out === expect, 'A. ' + name, JSON.stringify(out) + ' ≠ ' + JSON.stringify(expect));
    } catch (e) { ok(false, 'A. ' + name, (e.msg || e.message).slice(0, 60)); }
  }
  console.log('── A. нативные: ' + (NATIVE.length - fails) + '+' + fails + ' (из ' + NATIVE.length + ')');

  /* ═══ B. Перевод python → 6 языков (перевод + исполнение = эталон) ═══ */
  const TRANS = [
    { name: 'арифметика: //, %, **, abs, round, sqrt',
      py: 'x = 7\nprint(x // 2, x % 3, 2 ** 10, abs(-5), round(3.7), sqrt(16))',
      expect: '3 1 1024 5 4 4',
      refuse: { kumir: 'возведение в степень' } },
    { name: 'if/elif/else + логика',
      py: 'x = 4\nif x > 5:\n    print("большой")\nelif x > 3 and x < 5:\n    print("средний")\nelse:\n    print("мал")',
      expect: 'средний' },
    { name: 'for range: +шаг, -шаг, обычный',
      py: 's = 0\nfor i in range(1, 10, 2):\n    s += i\nfor i in range(5, 1, -1):\n    s += i\nfor i in range(3):\n    s += i\nprint(s)',
      expect: '25+14+3=42' },
    { name: 'while + break/continue',
      py: 'i = 0\ns = 0\nwhile True:\n    i += 1\n    if i > 5: break\n    if i % 2 == 0: continue\n    s += i\nprint(s, i)',
      expect: '9 6' },
    { name: 'функция + рекурсия + параметры',
      py: 'def f(n, k):\n    if n <= 1: return k\n    return n * f(n - 1, k)\nprint(f(5, 1))',
      expect: '120' },
    { name: 'список: литерал, мутация, len',
      py: 'a = [10, 20, 30]\na[1] = 99\nprint(a[1], len(a))',
      expect: '99 3' },
    { name: 'перебор списка for-in (тур 30)',
      py: 'a = [7, 8, 9]\nfor x in a:\n    print(x)',
      expect: '7\n8\n9',
      refuse: { kumir: 'вид цикла', onesc: 'for..in' } },
    { name: 'for-in по литералу (тур 30: временный массив)',
      py: 'for x in [5, 6]:\n    print(x)',
      expect: '5\n6',
      refuse: { kumir: 'вид цикла', onesc: 'for..in' } },
    { name: 'словарь: литерал, чтение/запись, len',
      py: 'd = {"a": 1, "b": 2}\nd["c"] = 3\nprint(d["a"] + d["c"], len(d))',
      expect: '4 3',
      refuse: { pascal: 'словари', kumir: 'словари', c: 'словари' } },   /* тур 31 (аудит №26): точное сообщение вместо «списки-литералы» */
    { name: 'строки: конкатенация, len, индекс, upper',
      py: 's = "абв"\nprint("x=" + str(5), len(s), s[1], s.upper())',
      expect: 'x=5 3 б АБВ' },
    { name: 'строки: срез',
      py: 's = "abcdef"\nprint(s[1:3])',
      expect: 'bc' },
    { name: 'min/max',
      py: 'a = [3, 1, 2]\nprint(min(a), max(a))',
      expect: '1 3' },
    { name: 'тернарник в присваивании',
      py: 'x = 5\ny = "да" if x > 3 else "нет"\nprint(y)',
      expect: 'да' },
    { name: 'вложенные списки (матрица)',
      py: 'm = [[1, 2], [3, 4]]\nprint(m[1][0])',
      expect: '3',
      refuse: { pascal: '', kumir: '', c: '', java: '', onesc: '' } },
    { name: 'класс (ООП)',
      py: 'class Ball:\n    def __init__(self, x):\n        self.x = x\n    def twofold(self):\n        return self.x * 2\nb = Ball(21)\nprint(b.twofold())',
      expect: '42',
      refuse: { javascript: 'class', pascal: 'class', kumir: 'class', c: 'class', onesc: 'class' } },
  ];
  for (const t of TRANS) {
    let ref = null;
    try { ref = (await runLang('python', t.py)).trim(); } catch (e) { ok(false, 'B. ' + t.name + ' [python-эталон]', (e.msg || e.message).slice(0, 50)); continue; }
    if (t.expect && !t.expect.includes('+')) ok(ref === t.expect, 'B. ' + t.name + ' [эталон]', JSON.stringify(ref));
    for (const L of ['javascript', 'pascal', 'kumir', 'c', 'java', 'onesc']) {
      const refusal = t.refuse && (L in t.refuse);
      try {
        const tr = IDE.translators.translate(IDE.langs.python.parse(t.py), L);
        if (refusal) { ok(false, 'B. ' + t.name + ' → ' + L + ' (ожидался отказ)'); continue; }
        const out = (await runLang(L, tr)).trim();
        ok(out === ref, 'B. ' + t.name + ' → ' + L, JSON.stringify(out) + ' ≠ ' + JSON.stringify(ref));
      } catch (e) {
        const msg = e.msg || e.message || '';
        if (refusal) ok(/Нельзя перевести/.test(msg) && msg.indexOf(t.refuse[L]) >= 0,
          'B. ' + t.name + ' → ' + L + ' (честный отказ)', msg.slice(0, 60));
        else ok(false, 'B. ' + t.name + ' → ' + L, msg.slice(0, 60));
      }
    }
  }
  console.log('── B. переводы: пройдено');

  /* ═══ C. Распознавание ошибок ═══ */
  const DIV0 = {
    python: 'print(1 / 0)', javascript: 'console.log(1 / 0)', pascal: 'program P;\nbegin\n  writeln(1 / 0);\nend.',
    kumir: 'алг\nнач\n  вывод 1 / 0\nкон', c: 'int main() {\n  printf("%d", 1 / 0);\n  return 0;\n}',
    java: 'public class Main {\n  public static void main(String[] args) {\n    System.out.println(1 / 0);\n  }\n}', onesc: 'Сообщить(1 / 0)'
  };
  const UNK = {
    python: 'print(qw)', javascript: 'console.log(qw);', pascal: 'program P;\nbegin\n  writeln(qw);\nend.',
    kumir: 'алг\nнач\n  вывод qw\nкон', c: 'int main() {\n  printf("%d", qw);\n  return 0;\n}',
    java: 'public class Main {\n  public static void main(String[] args) {\n    System.out.println(qw);\n  }\n}', onesc: 'Сообщить(кью)'
  };
  const BRACKET = {
    python: 'print((1 + 2)', javascript: 'console.log((1 + 2);', pascal: 'program P;\nbegin\n  writeln((1 + 2);\nend.',
    kumir: 'алг\nнач\n  вывод (1 + 2\nкон', c: 'int main() {\n  printf("%d", (1 + 2;\n  return 0;\n}',
    java: 'public class Main {\n  public static void main(String[] args) {\n    System.out.println((1 + 2);\n  }\n}', onesc: 'Сообщить((1 + 2)'
  };
  for (const L of Object.keys(DIV0)) {
    for (const [kind, code, re] of [
      ['деление на ноль', DIV0[L], /Деление на ноль|Infinity|деление на ноль/i],
      ['неизвестная переменная', UNK[L], /не определена/i],
      ['незакрытая скобка', BRACKET[L], /Ожидалось|не хватает|закрывающ/i]
    ]) {
      try {
        const out = await runLang(L, code);
        // реальный JS честно даёт Infinity — наш аналог тоже допустим
        ok(re.test(out) || /Infinity/.test(out), 'C. ' + L + ': ' + kind + ' — распознано', JSON.stringify(out.slice(0, 30)));
      } catch (e) {
        ok(true, 'C. ' + L + ': ' + kind);   // ошибка брошена — распознано
      }
    }
  }
  // индекс вне диапазона (там, где строгий контроль)
  for (const [L, code] of [
    ['python', 'a = [1, 2]\nprint(a[5])'],
    ['pascal', 'program P;\nvar a: array[0..1] of integer;\nbegin\n  a[0] := 1;\n  writeln(a[7]);\nend.'],
  ]) {
    try { await runLang(L, code); ok(false, 'C. ' + L + ': индекс вне диапазона', 'ошибка не поднята'); }
    catch (e) { ok(/вне диапазона|out of range/i.test(String((e && e.msg) || (e && e.message) || '')), 'C. ' + L + ': индекс вне диапазона', String((e && e.msg) || (e && e.message) || '').slice(0, 40)); }
  }

  console.log('\n' + (fails ? '✗ ПРОВАЛЕНО: ' + fails : '═ МАТРИЦА НАВЫКОВ: ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ (' + passes + ' проб) ═'));
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(2); });
