'use strict';
const { runLang } = require('./harness');

async function main() {
  let fails = 0;
  async function check(name, code, expected) {
    try {
      const out = await runLang('javascript', code);
      const ok = out === expected;
      if (!ok) { fails++; console.log(`✗ ${name}\n  ожидалось: ${JSON.stringify(expected)}\n  получено:  ${JSON.stringify(out)}`); }
      else console.log(`✓ ${name}`);
    } catch (e) {
      fails++; console.log(`✗ ${name} — ИСКЛЮЧЕНИЕ: ${e.message} (строка ${e.line || '?'})`);
    }
  }

  await check('console.log и переменные', `
var x = 5;
let y = 7;
const z = x + y;
console.log("x =", x, "z =", z);
`, 'x = 5 z = 12\n');

  await check('function и рекурсия', `
function fact(n) {
  if (n <= 1) return 1;
  return n * fact(n - 1);
}
console.log(fact(6));
`, '720\n');

  await check('for и массивы', `
let a = [];
for (let i = 0; i < 5; i++) {
  a.push(i * i);
}
console.log(a.join("-"));
console.log(a.length, a[3]);
`, '0-1-4-9-16\n5 9\n');

  await check('for..of', `
for (const x of [10, 20, 30]) {
  console.log(x / 10);
}
`, '1\n2\n3\n');

  await check('while, ++, +=', `
let i = 0, s = 0;
while (i < 5) {
  s += i;
  i++;
}
console.log(s);
`, '10\n');

  await check('Math и тернарник', `
console.log(Math.max(3, 7, 5), Math.floor(3.9), Math.sqrt(16));
console.log(Math.PI > 3 ? "да" : "нет");
`, '7 3 4\nда\n');

  await check('строки и методы', `
let s = "Hello";
console.log(s.toUpperCase(), s.length, s.substring(1, 3));
console.log(parseInt("42") + 1, Number("3.5") * 2);
`, 'HELLO 5 el\n43 7\n');

  await check('объекты', `
let p = { name: "Точка", x: 10, y: 20 };
p.x = 99;
console.log(p.name, p.x + p.y);
`, 'Точка 119\n');

  await check('prompt (ввод)', `
let name = prompt("Имя:");
console.log("Привет,", name + "!");
`, 'Имя:Привет, 7!\n');

  await check('вложенные функции + замыкание области', `
let g = 10;
function f(a) {
  let b = a * 2;
  return b + g;
}
console.log(f(5));
console.log(g);
`, '20\n10\n');

  await check('=== и ==', `
console.log(5 === 5, "5" == 5, "5" === "5");
console.log(1 < 2 && 2 < 3, false || true, !false);
`, 'true true true\ntrue true true\n');

  await check('break/continue и do..while', `
let i = 0;
do {
  i++;
  if (i === 2) continue;
  if (i === 5) break;
  console.log(i);
} while (i < 100);
`, '1\n3\n4\n');

  console.log(fails ? `\nПРОВАЛЕНО: ${fails}` : '\nВсе тесты JavaScript пройдены ✓');
  process.exit(fails ? 1 : 0);
}
main().catch(e => { console.error('FAIL', e); process.exit(2); });
