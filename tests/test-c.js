'use strict';
const { runLang } = require('./harness');

async function main() {
  let fails = 0;
  async function check(name, code, expected) {
    try {
      const out = await runLang('c', code);
      const ok = out === expected;
      if (!ok) { fails++; console.log(`✗ ${name}\n  ожидалось: ${JSON.stringify(expected)}\n  получено:  ${JSON.stringify(out)}`); }
      else console.log(`✓ ${name}`);
    } catch (e) {
      fails++; console.log(`✗ ${name} — ИСКЛЮЧЕНИЕ: ${e.message} (строка ${e.line || '?'})`);
    }
  }

  await check('hello printf', `#include <cstdio>
int main() {
    printf("Привет, мир!\\n");
    return 0;
}`, 'Привет, мир!\n');

  await check('printf форматы', `int main() {
    int a = 17;
    double b = 3.5;
    printf("a=%d b=%f b2=%.2f s=%s c=%c%%\\n", a, b, b, "текст", 'Z');
    return 0;
}`, 'a=17 b=3.500000 b2=3.50 s=текст c=Z%\n');

  await check('cout', `#include <iostream>
using namespace std;
int main() {
    int x = 5;
    cout << "x=" << x << endl;
    cout << x * 2 << "\\n";
    return 0;
}`, 'x=5\n10\n');

  await check('for + целочисленное деление литералов', `int main() {
    int i, s = 0;
    for (i = 1; i <= 5; i++) {
        s += i;
    }
    printf("%d %d\\n", s, 7 / 2);
    return 0;
}`, '15 3\n');

  await check('while + if/else', `int main() {
    int i = 0;
    while (i < 10) {
        if (i % 2 == 0) printf("ч %d ", i);
        else printf("н %d ", i);
        i++;
    }
    printf("\\n");
    return 0;
}`, 'ч 0 н 1 ч 2 н 3 ч 4 н 5 ч 6 н 7 ч 8 н 9 \n');

  await check('функция и рекурсия', `int fact(int n) {
    if (n <= 1) return 1;
    return n * fact(n - 1);
}
int main() {
    printf("%d\\n", fact(6));
    return 0;
}`, '720\n');

  await check('массивы', `int main() {
    int a[5];
    int i;
    for (i = 0; i < 5; i++) a[i] = i * i;
    for (i = 4; i >= 0; i--) printf("%d ", a[i]);
    printf("\\n");
    return 0;
}`, '16 9 4 1 0 \n');

  await check('cin', `#include <iostream>
using namespace std;
int main() {
    int x, y;
    cin >> x >> y;
    cout << x + y << endl;
    return 0;
}`, '14\n');

  await check('scanf', `int main() {
    int a;
    scanf("%d", &a);
    printf("%d\\n", a * 2);
    return 0;
}`, '14\n');

  await check('do..while и тернарник', `int main() {
    int i = 10;
    do {
        printf("%d ", i);
        i -= 3;
    } while (i > 0);
    printf("| %s\\n", i > 5 ? "много" : "мало");
    return 0;
}`, '10 7 4 1 | мало\n');

  await check('string и math', `#include <string>
#include <cmath>
int main() {
    string s = "C++";
    s = s + "!";
    printf("%s %d %.1f\\n", s, sqrt(81.0), pow(2, 10) * 1.0);
    return 0;
}`, 'C++! 9 1024.0\n');

  await check('глобальные переменные', `int counter = 100;
void inc() {
    counter++;
}
int main() {
    inc();
    inc();
    printf("%d\\n", counter);
    return 0;
}`, '102\n');

  console.log(fails ? `\nПРОВАЛЕНО: ${fails}` : '\nВсе тесты C/C++ пройдены ✓');
  process.exit(fails ? 1 : 0);
}
main().catch(e => { console.error('FAIL', e); process.exit(2); });
