/* Тур 53: ООП — переменные класса и присваивание полям (жалоба: скетч
   Bouncy Bubbles на python не работал).
   1) Переменные класса читаются через ИмяКласса.поле (Ball.Spring) —
      раньше поле существовало только на экземплярах, чтение с класса
      давало None → физика скетча превращалась в NaN.
   2) java: static-поля читаются через Main.counter.
   3) Присваивание полю с ЛЮБЫМ объектом-целью: qs[0].vx += 5 — раньше
      «+=» молча превращался в чтение поля (присваивание терялось),
      «qs[0].vx = 5» отвергалось ошибкой.
   4) Перевод python→java: переменные класса → static-поля с
      инициализатором; круг python→java→python сходится.
   5) Мини-физика Bouncy Bubbles: гравитация/пружина/трение — без NaN. */
'use strict';
const h = require('./harness');
const IDE = h.ctx.IDE;

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ FAIL ' + name + (extra !== undefined ? ' (' + extra + ')' : '')); }
}

(async () => {
  console.log('── Тур 53: ООП — переменные класса и поля ──');

  // 1. python: переменные класса
  ok((await h.runLang('python', 'class A:\n    V = 5\nprint(A.V)\n')) === '5\n', 'python: A.V на верхнем уровне');
  ok((await h.runLang('python', 'class A:\n    V = 5\n    def f(self):\n        return A.V\na = A()\nprint(a.f())\n')) === '5\n', 'python: A.V в методе');
  ok((await h.runLang('python', 'class A():\n    V = 5\n    def __init__(self, x):\n        self.x = x\n    def get(self):\n        return self.x + A.V\na = A(3)\nprint(a.get())\n')) === '8\n', 'python: self.x + A.V');
  ok((await h.runLang('python', 'class A:\n    V = 5\na = A()\nprint(a.V)\n')) === '5\n', 'python: чтение переменной класса через экземпляр');

  // 2. java: static-поля
  const jOut = await h.runLang('java', 'class Main {\n  static int counter = 5;\n  int y = 3;\n}\nvoid setup() {\n  println(Main.counter);\n  Main m = new Main();\n  println(m.y);\n  println(m.counter);\n}');
  ok(jOut === '5\n3\n5\n', 'java: Main.counter / m.y / m.counter', JSON.stringify(jOut));

  // 3. присваивание полю с любым obj
  ok((await h.runLang('python', 'class A:\n    def __init__(self):\n        self.vx = 1\nqs = [A(), A()]\nqs[0].vx += 5\nprint(qs[0].vx)\n')) === '6\n', 'python: qs[0].vx += 5 (было: присваивание терялось)');
  ok((await h.runLang('python', 'class A:\n    def __init__(self):\n        self.vx = 1\nqs = [A()]\nqs[0].vx = 7\nprint(qs[0].vx)\n')) === '7\n', 'python: qs[0].vx = 7');
  let threw = false;
  try { await h.runLang('python', 'x = 1\n5 += x\n'); } catch (e) { threw = /Нельзя присвоить/.test(e.message); }
  ok(threw, 'python: «5 += x» — ошибка, не молчаливое пропускание');

  // 4. переводы ООП
  const py = 'class Ball():\n    Spring = 0.05\n    def __init__(self, x):\n        self.x = x\n        self.vx = 0\n    def move(self):\n        self.vx += Ball.Spring\n        self.x += self.vx\nb = Ball(10)\nb.move()\nb.move()\nprint(b.x)\nprint(Ball.Spring)\n';
  const d = await h.runLang('python', py);
  const j = IDE.translators.translate(IDE.langs.python.parse(py), 'java');
  ok(/static double Spring = 0\.05;/.test(j), 'py→java: переменная класса → static с инициализатором');
  ok((await h.runLang('java', j)) === d, 'py→java: ООП исполняется одинаково');
  const py2 = IDE.translators.translate(IDE.langs.java.parse(j), 'python');
  ok(/^\s{4}Spring = 0\.05$/m.test(py2), 'java→py: переменная класса возвращается');
  ok((await h.runLang('python', py2)) === d, 'py→java→py: круг сходится');

  // 5. мини-физика Bouncy Bubbles
  const phys = await (async () => {
    const code = [
      'class Ball():',
      '    Spring = 0.05',
      '    Gravity = 0.03',
      '    Friction = -0.9',
      '    def __init__(self, x, y, r):',
      '        self.x = x',
      '        self.y = y',
      '        self.r = r',
      '        self.vx = 0',
      '        self.vy = 0',
      '    def move(self):',
      '        self.vy += Ball.Gravity',
      '        self.x += self.vx',
      '        self.y += self.vy',
      '        if self.y + self.r > 100:',
      '            self.y = 100 - self.r',
      '            self.vy *= Ball.Friction',
      'balls = []',
      'for i in range(3):',
      '    balls.append(Ball(i * 10, 5, 4))',
      'for step in range(200):',
      '    for b in balls:',
      '        b.move()',
      'for b in balls:',
      '    print(round(b.y))',
      'print(Ball.Spring)',
    ].join('\n');
    return h.runLang('python', code);
  })();
  const lines = phys.trim().split('\n');
  ok(lines.length === 4 && lines.slice(0, 3).every(v => isFinite(+v) && +v >= 0 && +v <= 100) && lines[3] === '0.05',
    'мини-физика: 200 кадров без NaN, шары на полу, Spring=0.05', phys.trim().replace(/\n/g, ' | '));

  console.log('══ ТУР 53: ' + pass + ' проверок, провалов ' + fail + ' ══');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
