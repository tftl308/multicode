'use strict';
const { ctx } = require('./harness');
const IDE = ctx.IDE;

function parsePy(src) { return IDE.langs.python.parse(src); }
function runJS(codeJs) { // сгенерированный JS прогоняем через eval (проверка корректности)
  return new Function('return 1')(); // placeholder
}

async function main() {
  let fails = 0;
  const src = `# сумма чисел и проверка
n = 5
s = 0
for i in range(1, n + 1):
    s = s + i
    # накопление
print("Сумма:", s)
if s > 10:
    print("много")
else:
    print("мало")
x = 3.5
while x > 0:
    x = x - 1
print(x)
def double(a):
    return a * 2
print(double(s))
`;

  const targets = {};
  for (const t of IDE.translators.targets) {
    try {
      targets[t] = IDE.translators.translate(parsePy(src), t);
    } catch (e) {
      fails++; console.log(`✗ translate python→${t}: ${e.message}`);
    }
  }
  // 1) Python→JS должен быть консистентен (обратный парс + тот же вывод)
  const expected = 'Сумма: 15\nмного\n-0.5\n30\n';
  for (const t of ['javascript', 'pascal', 'kumir', 'c', 'java']) {
    if (!targets[t]) continue;
    try {
      const { runLang } = require('./harness');
      const out = await runLang(t, targets[t]);
      if (out === expected) console.log(`✓ python→${t}: вывод совпадает`);
      else { fails++; console.log(`✗ python→${t}:\n${targets[t]}\n  ожидалось ${JSON.stringify(expected)} получено ${JSON.stringify(out)}`); }
    } catch (e) {
      fails++; console.log(`✗ python→${t} запуск: ${e.message} (строка ${e.line})\n---\n${targets[t]}\n---`);
    }
  }
  // 2) трансляция туда-обратно python→js→python
  try {
    const back = IDE.translators.translate(IDE.langs.javascript.parse(targets.javascript), 'python');
    const { runLang } = require('./harness');
    const out = await runLang('python', back);
    if (out === expected) console.log('✓ python→js→python: вывод совпадает');
    else { fails++; console.log('✗ python→js→python:\n' + back + '\nполучено ' + JSON.stringify(out)); }
  } catch (e) { fails++; console.log('✗ python→js→python: ' + e.message); }

  console.log(fails ? `\nПРОВАЛЕНО: ${fails}` : '\nТранслятор: все проверки пройдены ✓');
  process.exit(fails ? 1 : 0);
}
main().catch(e => { console.error('FAIL', e); process.exit(2); });
