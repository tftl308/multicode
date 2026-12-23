/* Тур 23: язык 1С (школьный диалект) + ООП-перевод python↔java.
 * Запуск: node tests/test-onesc.js */
'use strict';
const { ctx, runLang } = require('./harness');
const IDE = ctx.IDE;

let fails = 0, passes = 0;
function ok(cond, name, extra) {
  if (cond) { passes++; console.log('✓ ' + name); }
  else { fails++; console.log('✗ ' + name + (extra ? ' → ' + extra : '')); }
}

/* ---------- 1. Парсер: контрольные пробы ---------- */
const PARSE_PROBES = [
  ['если/иначе', 'а = 5;\nЕсли а > 3 Тогда\n    Сообщить("больше");\nИначе\n    Сообщить("меньше");\nКонецЕсли;', 'больше\n'],
  ['иначеесли', 'а = 5;\nЕсли а > 5 Тогда\n    Сообщить("A");\nИначеЕсли а = 5 Тогда\n    Сообщить("B");\nИначе\n    Сообщить("C");\nКонецЕсли;', 'B\n'],
  ['пока', 'i = 0;\nПока i < 3 Цикл\n    Сообщить(Строка(i));\n    i = i + 1;\nКонецЦикла;', '0\n1\n2\n'],
  ['для по', 's = 0;\nДля i = 1 По 5 Цикл\n    s = s + i;\nКонецЦикла;\nСообщить(Строка(s));', '15\n'],
  ['функция+рекурсия', 'Функция Факт(n)\n    Если n <= 1 Тогда\n        Возврат 1;\n    КонецЕсли;\n    Возврат n * Факт(n - 1);\nКонецФункции\nСообщить(Строка(Факт(5)));', '120\n'],
  ['параметры по умолчанию', 'Функция Привет(имя = \"мир\")\n    Сообщить(\"Привет, \" + имя);\nКонецФункции\nПривет();\nПривет(\"кот\");', 'Привет, мир\nПривет, кот\n'],
  ['массивы', 'м = Новый Массив;\nм.Добавить(7);\nм.Добавить(8);\nСообщить(Строка(м.Количество()));\nСообщить(Строка(м[1]));', '2\n8\n'],
  ['и-или-не', 'а = Истина;\nб = Ложь;\nЕсли а И Не б Тогда\n    Сообщить(\"да\");\nКонецЕсли;', 'да\n'],
  ['сравнение = и <>', 'Если 2 + 2 = 4 Тогда\n    Сообщить("равно");\nКонецЕсли;\nЕсли 2 <> 3 Тогда\n    Сообщить("не равно");\nКонецЕсли;', 'равно\nне равно\n'],
  ['строки с удвоенными кавычками', 'Сообщить("Он сказал ""привет""");', 'Он сказал "привет"\n'],
  ['ввод числа', 'Сообщить(Строка(ВвестиЧисло("х?") + 1));', 'х?8\n'],  // ввод в тестах = 7
  ['встроенные функции', 'Сообщить(Строка(Мин(3, 7)));\nСообщить(Строка(Окр(3.7)));\nСообщить(Строка(СтрДлина("абв")));', '3\n4\n3\n'],
  ['английские ключевые слова', 'x = 2;\nIf x = 2 Then\n    Message("ok");\nEndIf;\nFor i = 1 To 2 Do\n    Message(String(i));\nEndDo;', 'ok\n1\n2\n'],
  ['прервать/продолжить', 'Для i = 1 По 5 Цикл\n    Если i = 2 Тогда\n        Продолжить;\n    КонецЕсли;\n    Если i = 4 Тогда\n        Прервать;\n    КонецЕсли;\n    Сообщить(Строка(i));\nКонецЦикла;', '1\n3\n'],
  ['setup/draw', 'Функция setup()\n    size(300, 200);\n    Возврат Неопределено;\nКонецФункции\nФункция draw()\n    fill("tomato");\n    circle(150, 100, 30);\n    Возврат Неопределено;\nКонецФункции\nСообщить("скетч");', 'скетч\n'],
  ['переменные-функции без Возврата', 'Процедура П()\n    Сообщить("в процедуре");\nКонецПроцедуры\nП();', 'в процедуре\n']
];

async function main() {
  console.log('── Парсер 1С: пробы');
  for (const [name, src, ref] of PARSE_PROBES) {
    try {
      const out = await runLang('onesc', src);
      ok(out === ref, name, JSON.stringify(out) + ' ≠ ' + JSON.stringify(ref));
    } catch (e) { ok(false, name, (e.msg || e.message)); }
  }

  console.log('── Переводы 1С');
  const PY = 's = 0\nfor i in range(1, 5):\n    if i % 2 == 0:\n        s = s + i\nprint("sum:", s)';
  // 1С → python: тот же вывод
  try {
    const onescSrc = 's = 0;\nДля i = 1 По 4 Цикл\n    Если i % 2 = 0 Тогда\n        s = s + i;\n    КонецЕсли;\nКонецЦикла;\nСообщить("sum: " + Строка(s));';
    const py = IDE.translators.translate(IDE.langs.onesc.parse(onescSrc), 'python');
    const out = await runLang('python', py);
    ok(out === 'sum: 6\n', '1С→python: тот же вывод', JSON.stringify(out));
  } catch (e) { ok(false, '1С→python', e.message); }
  // python → 1С
  try {
    const onesc = IDE.translators.translate(IDE.langs.python.parse(PY), 'onesc');
    const out = await runLang('onesc', onesc);
    ok(out === 'sum: 6\n', 'python→1С: тот же вывод', JSON.stringify(out));
  } catch (e) { ok(false, 'python→1С', e.message); }
  // 1С→1С самоперевод
  try {
    const onescSrc = 'a = 2;\nПока a < 10 Цикл\n    a = a * 2;\nКонецЦикла;\nСообщить(Строка(a));';
    const again = IDE.translators.translate(IDE.langs.onesc.parse(onescSrc), 'onesc');
    const out = await runLang('onesc', again);
    ok(out === '16\n', '1С→1С: самоперевод', JSON.stringify(out));
  } catch (e) { ok(false, '1С→1С', e.message); }
  // англ. ключевые слова: If/Message → тоже переводятся
  try {
    const en = 'x = 2;\nIf x > 1 Then\n    Message(String(x));\nEndIf;';
    const py = IDE.translators.translate(IDE.langs.onesc.parse(en), 'python');
    const out = await runLang('python', py);
    ok(out === '2\n', '1С(англ)→python', JSON.stringify(out));
  } catch (e) { ok(false, '1С(англ)→python', e.message); }

  console.log('── Перевод ООП (тур 23)');
  const PY_CLASS = 'class Ball:\n' +
    '    def __init__(self, x, r):\n        self.x = x\n        self.r = r\n' +
    '    def move(self):\n        self.x = self.x + 2\n' +
    '    def show(self):\n        fill("tomato")\n        circle(self.x, 100, self.r * 2)\n\n' +
    'a = Ball(20, 30)\n' +
    'def setup():\n    size(300, 200)\n' +
    'def draw():\n    a.move()\n    a.show()\n';
  // py → java → py: класс переживает кольцо и работает
  try {
    const java = IDE.translators.translate(IDE.langs.python.parse(PY_CLASS), 'java');
    ok(/new Ball\(20, 30\)/.test(java) && /this\.x = x/.test(java), 'py→java: new Ball и this.x');
    const py2 = IDE.translators.translate(IDE.langs.java.parse(java), 'python');
    ok(/class Ball/.test(py2) && /def __init__/.test(py2) && /self\.x = x/.test(py2), 'java→py: класс собран обратно');
    await runLang('python', py2);
    ok(true, 'py→java→py: итог исполняется');
    await runLang('java', java);
    ok(true, 'py→java: java-код исполняется');
  } catch (e) { ok(false, 'ООП py↔java', e.message.slice(0, 100)); }
  // пример java «Шарики ООП» → python
  try {
    const ex = IDE.examples.java.filter(function (e) { return /Шарики ООП/.test(e.name); })[0];
    const pyEx = IDE.translators.translate(IDE.langs.java.parse(ex.code), 'python');
    await runLang('python', pyEx);
    ok(true, 'пример java «Шарики ООП» → python исполняется');
  } catch (e) { ok(false, 'java-пример → python', e.message.slice(0, 100)); }
  // ООП в другие языки — вежливый отказ с именем цели
  const REJECTS = [
    ['pascal', 'в Pascal'], ['onesc', 'в 1С'], ['c', 'в C'], ['kumir', 'в КуМир'], ['javascript', 'в JavaScript']
  ];
  for (const [target, label] of REJECTS) {
    try {
      IDE.translators.translate(IDE.langs.python.parse(PY_CLASS), target);
      ok(false, 'py→' + target + ': отказа нет');
    } catch (e) {
      ok(/Нельзя перевести/.test(e.message) && e.message.indexOf(label) >= 0,
        'py→' + target + ': вежливый отказ (' + label + ')', e.message);
    }
  }

  console.log('── Примеры 1С');
  try {
    const exs = IDE.examples.onesc;
    ok(exs.length === 10, '10 примеров 1С (тур 59: +Esfera)', 'найдено ' + exs.length);
    for (const ex of exs) {
      const lines = ex.code.split('\n').length;
      ok(lines >= 3, 'пример «' + ex.name + '» многострочный (' + lines + ' стр.)',
        'код с литеральными \\n — весь пример один // -комментарий (тур 25)');
      const out = await runLang('onesc', ex.code);
      ok(!/✗|Ошибка/.test(out), 'пример «' + ex.name + '» исполняется');
    }
  } catch (e) { ok(false, 'примеры 1С', e.message); }

  console.log('');
  if (fails) { console.log('✗ ПРОВАЛОВ: ' + fails); process.exit(1); }
  console.log('═ 1С И ООП: ' + passes + ' проб зелёные ═');
}
main().catch(function (e) { console.error('FATAL', e); process.exit(1); });
