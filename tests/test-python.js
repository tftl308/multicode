'use strict';
const { runLang } = require('./harness');

async function main() {
  let fails = 0;
  async function check(name, code, expected) {
    try {
      const out = await runLang('python', code);
      const ok = out === expected;
      if (!ok) { fails++; console.log(`✗ ${name}\n  ожидалось: ${JSON.stringify(expected)}\n  получено:  ${JSON.stringify(out)}`); }
      else console.log(`✓ ${name}`);
    } catch (e) {
      fails++;
      console.log(`✗ ${name} — ИСКЛЮЧЕНИЕ: ${e.message} (строка ${e.line || '?'})\n${(e.stack||'').split('\n').slice(0,4).join('\n')}`);
    }
  }

  await check('присваивание и print', `
x = 5
y = x * 2
print("x =", x, "y =", y)
`, 'x = 5 y = 10\n');

  await check('for range', `
for i in range(3):
    print(i)
`, '0\n1\n2\n');

  await check('range(a,b) и range(a,b,step)', `
s = 0
for i in range(1, 5):
    s = s + i
print(s)
for i in range(10, 0, -3):
    print(i)
`, '10\n10\n7\n4\n1\n');

  await check('функция с параметром по умолчанию', `
def add(a, b=10):
    return a + b
print(add(2))
print(add(2, 3))
`, '12\n5\n');

  await check('while', `
x = 5
while x > 0:
    x = x - 1
print(x)
`, '0\n');

  await check('if/elif/else', `
for n in range(5):
    if n == 0:
        print("ноль")
    elif n < 3:
        print("мало")
    else:
        print("много")
`, 'ноль\nмало\nмало\nмного\nмного\n');

  await check('списки и методы', `
a = [3, 1, 2]
a.append(10)
print(a)
print(len(a))
a.sort()
print(a)
print(a[0], a[-1])
b = a.copy()
b.pop()
print(len(b))
`, "[3, 1, 2, 10]\n4\n[1, 2, 3, 10]\n1 10\n3\n");

  await check('строки и методы', `
s = "Hello"
print(s.upper())
print(s.replace("l", "L"))
print(s[1])
print("ell" in s, "xyz" in s)
`, 'HELLO\nHeLLo\ne\nTrue False\n');

  await check('f-строка', `
name = "Мир"
n = 7
print(f"Привет, {name}! {n * 2}")
`, 'Привет, Мир! 14\n');

  await check('input() и int()', `
age = int(input("Возраст: "))
print(age + 1)
`, 'Возраст: 8\n');

  await check('рекурсия: факториал', `
def fact(n):
    if n <= 1:
        return 1
    return n * fact(n - 1)
print(fact(6))
`, '720\n');

  await check('break/continue', `
for i in range(10):
    if i == 2:
        continue
    if i == 5:
        break
    print(i)
`, '0\n1\n3\n4\n');

  await check('div/mod в стиле Python', `
print(7 // 2)
print(-7 // 2)
print(7 % 3)
print(-7 % 3)
print(2 ** 10)
print(7 / 2)
`, '3\n-4\n1\n2\n1024\n3.5\n');

  await check('вложенные функции и логика', `
def is_prime(n):
    if n < 2:
        return False
    d = 2
    while d * d <= n:
        if n % d == 0:
            return False
        d = d + 1
    return True
c = 0
for i in range(2, 30):
    if is_prime(i):
        c = c + 1
print(c)
`, '10\n');

  await check('and/or/not и цепочки сравнений', `
a = 5
b = 7
print(a < b and b < 10)
print(a > b or b == 7)
print(not a > b)
print(1 < a < 6)
`, 'True\nTrue\nTrue\nTrue\n');

  await check('math.*', `
import math
print(math.sqrt(16))
print(math.floor(3.7))
print(math.pi)
`, '4\n3\n3.141592653589793\n');

  await check('комментарий сохраняется (косвенно — не ломает код)', `
# это комментарий
x = 1  # хвостовой
print(x)
`, '1\n');

  let threwOk = false;
  try { await runLang('python', 'print(nothing)\n'); }
  catch (e) { threwOk = /не определена/.test(e.message); }
  console.log((threwOk ? '✓' : '✗') + ' переменная не определена → ProgError');
  if (!threwOk) fails++;


  // ===== Тур 9: генераторы списков =====
  await check('генератор списка (квадраты)', `
a = [x*x for x in range(5)]
print(a)
`, '[0, 1, 4, 9, 16]\n');

  await check('генератор с условием', `
b = [x for x in range(10) if x % 2 == 0]
print(b)
`, '[0, 2, 4, 6, 8]\n');

  await check('генератор по строке', `
c = [ch + "!" for ch in "abc"]
print(len(c), c[0], c[2])
`, "3 a! c!\n");

  await check('переменная генератора не протекает', `
x = 100
d = [x for x in range(3)]
print(x)
`, '100\n');

  await check('range(n) одним аргументом в генераторе', `
s = 0
for v in [q for q in range(4)]:
    s = s + v
print(s)
`, '6\n');


  // ===== Тур 10: множественное присваивание и семантика списков =====
  await check('обмен a, b = b, a', `
a = 1
b = 2
a, b = b, a
print(a, b)
`, '2 1\n');

  await check('распаковка списка a, b = [x, y]', `
a, b = [10, 20]
print(a + b)
`, '30\n');

  await check('кортеж справа a, b = 1, 2', `
a, b = 1, 2
print(a * 10 + b)
`, '12\n');

  await check('распаковка элементов списка', `
p = [3, 4]
x, y = p
print(x * y)
`, '12\n');

  await check('for x, y in пары', `
s = 0
for x, y in [[1, 2], [3, 4]]:
    s = s + x * y
print(s)
`, '14\n');

  await check('for (x, y) в скобках', `
for (x, y) in [[5, 6]]:
    print(x + y)
`, '11\n');

  await check('enumerate с распаковкой', `
for i, v in enumerate(["a", "b"]):
    print(i, v)
`, '0 a\n1 b\n');

  await check('zip с распаковкой', `
for a, b in zip([1, 2], ["x", "y"]):
    print(a, b)
`, '1 x\n2 y\n');

  await check('вложенная индексация a[i][j] = v', `
m = [[1, 2], [3, 4]]
m[0][1] = 9
m[1][0] += 10
print(m[0][1], m[1][0])
`, '9 13\n');

  await check('запись по отрицательному индексу', `
a = [1, 2, 3]
a[-1] = 99
print(a[2])
`, '99\n');

  await check('повтор строки "ab" * 3', `
print("-" * 10)
print("ab" * 3)
`, '----------\nababab\n');

  await check('повтор списка [0] * 3', `
a = [0] * 3
print(len(a), a[2])
`, '3 0\n');

  await check('конкатенация списков [0] + [1]', `
a = [0] + [1] + [2]
print(len(a), a[1])
`, '3 1\n');

  await check('min/max от единственного списка', `
print(min([3, 1, 2]), max([3, 1, 2]), min(5, 2))
`, '1 3 2\n');

  await check('list(range(…))[i] и вызов[индекс]', `
print(list(range(4))[2])
def f():
    return [5, 6]
print(f()[1])
`, '2\n6\n');

  await check('однострочные блоки с ;', `
x = 1
if x: a = 1; b = 2
for i in range(2): print(i); print(i * 10)
`, '0\n0\n1\n10\n');

  await check('пустой список и заполнение', `
a = []
a.append(7)
a.append(a[0] + 1)
print(len(a), a[1])
`, '2 8\n');


  // ===== Тур 11: школьная программа — срезы/кортежи/словари/формат =====
  await check('срезы строки (все варианты)', `
s = "abcdef"
print(s[1:], s[:3], s[::2], s[::-1], s[4:1:-1])
`, 'bcdef abc ace fedcba edc\n');

  await check('срезы списка', `
a = [1, 2, 3, 4, 5]
print(a[::-1], a[::2], a[1:-1])
`, '[5, 4, 3, 2, 1] [1, 3, 5] [2, 3, 4]\n');

  await check('срез строки — строка', `
print("Hello"[::-1].upper())
`, 'OLLEH\n');

  await check('not in', `
print(5 not in [1, 2], "x" not in "abc")
`, 'True True\n');

  await check('//= и **=', `
x = 10
x //= 4
x **= 2
print(x)
`, '4\n');

  await check('кортеж и распаковка', `
t = (7, 8)
a, b = t
print(a + b, (7,)[0])
`, '15 7\n');

  await check('словарь: литерал, доступ, присвоение', `
d = {"a": 1, "b": 2}
d["c"] = d["a"] + d["b"]
print(d["c"], len(d))
`, '3 3\n');

  await check('словарь: keys/values/items/get/in', `
d = {"x": 10, "y": 20}
print(sorted(d.keys()), sum(d.values()), "x" in d, d.get("z", 0))
`, "['x', 'y'] 30 True 0\n");

  await check('цикл по словарю', `
n = 0
for k in {"a": 1, "b": 2}:
    n = n + 1
print(n)
`, '2\n');

  await check('print словаря', `
d = {"a": 1}
print(d)
`, "{'a': 1}\n");

  await check('%-формат: %s %d %.2f %05d', `
x = 3.14159
print("%s|%d|%.2f|%05d" % ("ab", 7, x, 42))
`, 'ab|7|3.14|00042\n');

  await check('%-формат: одно значение', `
print("x=%.1f" % 2.25)
`, 'x=2.2\n');

  await check('.format()', `
print("{} и {1}{0}".format("a", "b"))
`, 'a и ba\n');

  await check('f-строка со спецификаторами', `
v = 7.5
n = 42
print(f"{v:.2f}|{n:5d}|{v:>8}|{n:04d}")
`, '7.50|   42|     7.5|0042\n');

  await check('from math import', `
from math import pi, sqrt
print(pi > 3.14, sqrt(25))
`, 'True 5\n');

  await check('from random import randint', `
from random import randint
print(randint(3, 3))
`, '3\n');

  await check('import math: gcd/factorial/degrees/radians', `
import math
print(math.gcd(12, 18), math.factorial(5), round(math.degrees(math.pi)), round(math.radians(180), 2))
`, '6 120 180 3.14\n');

  await check('divmod', `
q, r = divmod(7, 2)
q2, r2 = divmod(-7, 2)
print(q, r, q2, r2)
`, '3 1 -4 1\n');

  await check('строковые методы школьного набора', `
s = "abra cadabra"
print(s.count("ra"), "123".isdigit(), "abc".isalpha(), "hello".capitalize())
print(s.rfind("ra"), "  x  ".strip(), "AbC".isupper())
`, '2 True True Hello\n10 x False\n');


  // ===== Тур 12: Processing.py-совместимость =====
  await check('переменная генератора доступна после (Processing.py)', `
r = [i for i in range(5)]
print(r[4], i)
`, '4 4\n');

  await check('существовавшая переменная не затирается генератором', `
x = 100
d = [x for x in range(3)]
print(x, d[2])
`, '100 2\n');

  await check('скетч: инициализация списков в setup как в no.txt', `
N = 5
r = [3 for i in range(N)]
x = []
while len(x) < N:
    x.append(r[i])
print(len(x), x[4])
`, '5 3\n');


  // ===== Тур 16 (аудит): дробные .5, delay в миллисекундах =====
  await check('дробное число с точкой в начале (.5)', `
x = .5
print(x + .25)
`, '0.75\n');

  {
    const tD = Date.now();
    const outD = await runLang('python', 'print("a")\ndelay(200)\nprint("b")');
    const dtD = Date.now() - tD;
    if (outD === 'a\nb\n' && dtD >= 190 && dtD < 3000) console.log('✓ delay(200) действительно ждёт (~' + dtD + ' мс, как в Processing)');
    else { console.log('✗ FAIL delay: ' + dtD + ' мс, ' + JSON.stringify(outD)); fails++; }
  }

  // ===== Тур 14: цепочки сравнений 3+ звеньев, тернарники =====
  await check('цепочка из 4 сравнений', `
print(1 < 2 < 3 < 4)
`, 'True\n');

  await check('цепочка: ложь посередине', `
x = 7
print(1 < x < 5 < 10)
`, 'False\n');

  await check('цепочка со смешанными операторами', `
print(0 <= 2 <= 2 <= 3 <= 3)
`, 'True\n');

  await check('двойное неравенство как в скетче (забор)', `
fencey = 10
print(0 <= fencey <= (900 - 150) // 2)
`, 'True\n');

  await check('тернарный оператор (A if C else B)', `
c = 5 > 2
x = 1 if c else 2
print(x)
`, '1\n');

  await check('порядок: глобальные выполняются до setup', `
seq = ['G']
def setup():
    seq.append('S')
    print('-'.join(seq))
`, 'G-S\n');

  // ===== Тур 13: цепочки присваивания, class-поля, rgba =====
  await check('двойное присваивание score = hscore = 0', `
score = hscore = 0
print(score, hscore)
`, '0 0\n');

  await check('цепочка a = b = c = выражение', `
x = 2
a = b = c = x * 3 + 1
print(a, b, c)
`, '7 7 7\n');

  await check('цепочка: значение вычисляется один раз', `
n = 0
def f():
    global n
    n = n + 1
    return 7
p = q = f()
print(p, q, n)
`, '7 7 1\n');

  await check('class Ball(object): — скобки не обязательны', `
class Ball(object):
    def m(self):
        return 2
print(Ball().m())
`, '2\n');

  await check('class с полями (до __init__)', `
class Ball:
    x = 5
    r = 10
    def __init__(self, r):
        self.r = r
    def get(self):
        return self.x + self.r
print(Ball(3).get(), Ball(10).get())
`, '8 15\n');

  console.log(fails ? `\nПРОВАЛЕНО: ${fails}` : '\nВсе тесты Python пройдены ✓');
  process.exit(fails ? 1 : 0);
}
main().catch(e => { console.error('HARNESS FAIL', e); process.exit(2); });
