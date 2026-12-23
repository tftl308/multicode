'use strict';
const { runLang } = require('./harness');

async function main() {
  let fails = 0;
  async function check(name, code, expected) {
    try {
      const out = await runLang('kumir', code);
      const ok = out === expected;
      if (!ok) { fails++; console.log(`✗ ${name}\n  ожидалось: ${JSON.stringify(expected)}\n  получено:  ${JSON.stringify(out)}`); }
      else console.log(`✓ ${name}`);
    } catch (e) {
      fails++; console.log(`✗ ${name} — ИСКЛЮЧЕНИЕ: ${e.message} (строка ${e.line || '?'})`);
    }
  }

  await check('hello', `алг
нач
  вывод "Привет, мир!", нс
кон`, 'Привет, мир!\n');

  await check('объявления и арифметика', `алг
нач
  цел a, b
  вещ x
  a := 17
  b := 5
  вывод a div b, " ", a mod b, " ", a / b, нс
кон`, '3 2 3.4\n');

  await check('если/иначе', `алг
нач
  цел x
  x := -3
  если x > 0
    то
      вывод "плюс", нс
    иначе
      вывод "минус", нс
  все
кон`, 'минус\n');

  await check('нц для', `алг
нач
  цел i, s
  s := 0
  нц для i от 1 до 5
    s := s + i
  кц
  вывод s, нс
  нц для i от 3 до 1 шаг -1
    вывод i
  кц
  вывод нс
кон`, '15\n321\n');

  await check('нц пока + выход', `алг
нач
  цел i
  i := 0
  нц пока i < 100
    i := i + 1
    если i = 3
      то выход
    все
  кц
  вывод i, нс
кон`, '3\n');

  await check('нц N раз', `алг
нач
  нц 3 раз
    вывод "а"
  кц
  вывод нс
кон`, 'ааа\n');

  await check('функция знач', `алг цел квадрат(арг цел n)
нач
  знач := n * n
кон

алг
нач
  вывод квадрат(7), нс
кон`, '49\n');

  await check('рекурсия', `алг цел фиб(арг цел n)
нач
  если n <= 2
    то знач := 1
    иначе знач := фиб(n - 1) + фиб(n - 2)
  все
кон

алг
нач
  вывод фиб(10), нс
кон`, '55\n');

  await check('ввод', `алг
нач
  цел x
  ввод x
  вывод x * 3, нс
кон`, '21\n');

  await check('логика да/нет и или не', `алг
нач
  лог a, b
  a := да
  b := нет
  если a и (не b)
    то вывод "ok", нс
  все
кон`, 'ok\n');

  await check('стоп', `алг
нач
  цел i
  нц для i от 1 до 10
    вывод i
    если i = 3
      то стоп
    все
  кц
кон`, '123');

  await check('лит и строки', `алг
нач
  лит s
  s := "КуМИР"
  вывод s, " — ", "v1", нс
кон`, 'КуМИР — v1\n');


  // ===== Тур 9: таблицы =====
  await check('таблица цел таб a[1:3]', `
алг
нач
  цел таб a[1:3]
  цел i, s
  a[1] := 10; a[2] := 20; a[3] := 30
  s := 0
  нц для i от 1 до 3
    s := s + a[i]
  кц
  вывод s, нс
кон
`, '60\n');

  await check('вещ таб b[1:2] в скетче', `
вещ таб b[1:2]
алг Установки
нач
  b[1] := 1.5
  b[2] := 2.0
  вывод b[1] + b[2], нс
кон
`, '3.5\n');

  console.log(fails ? `\nПРОВАЛЕНО: ${fails}` : '\nВсе тесты КуМИР пройдены ✓');
  process.exit(fails ? 1 : 0);
}
main().catch(e => { console.error('FAIL', e); process.exit(2); });
