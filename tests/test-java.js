'use strict';
const { runLang } = require('./harness');

async function main() {
  let fails = 0;
  async function check(name, code, expected) {
    try {
      const out = await runLang('java', code);
      const ok = out === expected;
      if (!ok) { fails++; console.log(`✗ ${name}\n  ожидалось: ${JSON.stringify(expected)}\n  получено:  ${JSON.stringify(out)}`); }
      else console.log(`✓ ${name}`);
    } catch (e) {
      fails++; console.log(`✗ ${name} — ИСКЛЮЧЕНИЕ: ${e.message} (строка ${e.line || '?'})`);
    }
  }

  await check('hello', `public class Main {
    public static void main(String[] args) {
        System.out.println("Привет, мир!");
    }
}`, 'Привет, мир!\n');

  await check('print без ln + конкатенация', `public class Main {
    public static void main(String[] args) {
        int a = 5;
        double b = 2.5;
        System.out.print("a=" + a + " ");
        System.out.println("b=" + b);
    }
}`, 'a=5 b=2.5\n');

  await check('for + массивы', `public class Main {
    public static void main(String[] args) {
        int[] a = new int[5];
        for (int i = 0; i < a.length; i++) {
            a[i] = i * i;
        }
        int s = 0;
        for (int i = 0; i < 5; i++) s += a[i];
        System.out.println(s);
    }
}`, '30\n');

  await check('метод-функция + рекурсия', `public class Main {
    static int fib(int n) {
        if (n <= 2) return 1;
        return fib(n - 1) + fib(n - 2);
    }
    public static void main(String[] args) {
        System.out.println(fib(10));
    }
}`, '55\n');

  await check('Scanner + Math', `import java.util.Scanner;
public class Main {
    public static void main(String[] args) {
        Scanner in = new Scanner(System.in);
        int x = in.nextInt();
        System.out.println(x * 2 + Math.sqrt(81) * 1);
    }
}`, '23\n');

  await check('while, if/else, тернарник, %d в printf', `public class Main {
    public static void main(String[] args) {
        int i = 0;
        while (i < 5) {
            if (i % 2 == 0) System.out.println(i + " чётное");
            else System.out.println(i + " нечётное");
            i++;
        }
        String r = (i > 3) ? "много" : "мало";
        System.out.printf("i=%d (%s)%n", i, r);
    }
}`, '0 чётное\n1 нечётное\n2 чётное\n3 нечётное\n4 чётное\ni=5 (много)\n');

  await check('строки', `public class Main {
    public static void main(String[] args) {
        String s = "Java";
        System.out.println(s.length() + " " + s.charAt(0) + " " + s.substring(1, 3));
        if (s.equals("Java")) System.out.println("равно");
        System.out.println(s.toUpperCase());
    }
}`, '4 J av\nравно\nJAVA\n');

  await check('static поля', `public class Main {
    static int counter = 10;
    static void inc() { counter++; }
    public static void main(String[] args) {
        inc(); inc();
        System.out.println(counter);
    }
}`, '12\n');

  await check('целочисленное деление литералов', `public class Main {
    public static void main(String[] args) {
        System.out.println(7 / 2);
        System.out.println(7.0 / 2);
    }
}`, '3\n3.5\n');


  // ===== Тур 9: пользовательские классы =====
  await check('класс: конструктор + метод + this', `
class Ball {
  int x, y;
  Ball(int a, int b) { this.x = a; this.y = b; }
  int sum() { return x + y; }
}
Ball t = new Ball(3, 4);
println(t.sum());
`, '7\n');

  await check('класс: поля по умолчанию, неявный this', `
class Counter {
  int n;
  void inc() { n = n + 2; }
}
Counter c = new Counter();
c.inc();
c.inc();
println(c.n);
`, '4\n');

  await check('скетч с классом и setup/draw', `
class P {
  int v;
  P(int s) { v = s; }
  int twofold() { return v * 2; }
}
P p = new P(21);
void setup() { size(100, 100); }
println(p.twofold());
`, '42\n');

  // ── тур 27: аудит ООП — вложенный static class + локальная переменная типа класса ──
  await check('вложенный static class в обёртке Main + локал «Ball b = new Ball(…)»', `public class Main {
  static class Ball {
    int x;
    Ball(int x) { this.x = x; }
    int move() { this.x = this.x + 2; return this.x; }
  }
  public static void main(String[] args) {
    Ball b = new Ball(10);
    b.move();
    b.move();
    System.out.println(b.x);
  }
}`, '14\n');
  await check('static поле типа класса на верхнем уровне', `public class Main {
  static class Ball {
    int x;
    Ball(int x) { this.x = x; }
  }
  static Ball b;
  public static void main(String[] args) {
    b = new Ball(5);
    System.out.println(b.x);
  }
}`, '5\n');

  console.log(fails ? `\nПРОВАЛЕНО: ${fails}` : '\nВсе тесты Java пройдены ✓');
  process.exit(fails ? 1 : 0);
}
main().catch(e => { console.error('FAIL', e); process.exit(2); });
