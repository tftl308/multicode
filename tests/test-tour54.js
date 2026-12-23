/* Тур 54: стек ООП — наследование, полиморфизм, словарное затенение,
   множественные java-классы, super(), переводы py↔java, ООП+графика 2D/3D.
   Найдено при расширении проверок (жалоба тура 53 — Bouncy Bubbles):
   1) экземпляр без метода проваливался в словарную ветку (b.get() → null);
   2) python class B(A) — родитель молча выбрасывался парсером;
   3) java: только ПЕРВЫЙ class обрабатывался как класс (второй пожирался
      обёрткой — методы утекали на верхний уровень);
   4) java: явный super() в конструкторе → «Функция «super» не определена»;
   5) lights() из p5 отсутствовала. */
'use strict';
const h = require('./harness');
const IDE = h.ctx.IDE;

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ FAIL ' + name + (extra !== undefined ? ' (' + extra + ')' : '')); }
}

(async () => {
  console.log('── Тур 54: стек ООП ──');

  // ── A. python: наследование ──
  ok((await h.runLang('python',
    'class A:\n    def __init__(self, x):\n        self.x = x\n    def get(self):\n        return self.x\n    def hi(self):\n        return 1\nclass B(A):\n    def hi(self):\n        return 2\nb = B(7)\nprint(b.get(), b.hi())\n')) === '7 2\n',
    'py: наследование — поля/методы родителя + override');
  ok((await h.runLang('python',
    'class A:\n    def greet(self):\n        return 1\nclass B(A):\n    pass\nprint(B().greet())\n')) === '1\n',
    'py: пустой потомок наследует методы');
  ok((await h.runLang('python',
    'class A:\n    V = 5\nclass B(A):\n    pass\nprint(B.V, B().V)\n')) === '5 5\n',
    'py: статик родителя через класс и экземпляр');
  ok((await h.runLang('python',
    'class A:\n    def __init__(self, x):\n        self.x = x\nclass B(A):\n    def __init__(self, y):\n        self.y = y\nb = B(3)\nprint(b.y)\n')) === '3\n',
    'py: собственный __init__ — родитель НЕ вызывается (семантика python)');
  ok((await h.runLang('python',
    'class Shape:\n    def __init__(self, v):\n        self.v = v\n    def area(self):\n        return 0\nclass Sq(Shape):\n    def area(self):\n        return self.v * self.v\nclass Cir(Shape):\n    def area(self):\n        return 3 * self.v\nshapes = [Sq(4), Cir(2), Shape(9)]\ns = 0\nfor sh in shapes:\n    s += sh.area()\nprint(s)\n')) === '22\n',
    'py: полиморфизм — список разнородных экземпляров');
  // super() в python-подмножестве не поддерживается — честная ошибка
  let msgS = '';
  try { await h.runLang('python', 'class A:\n    def f(self):\n        return 1\nclass B(A):\n    def f(self):\n        return super().f()\n'); } catch (e) { msgS = e.message; }
  ok(/не определена|Неизвестный/.test(msgS), 'py: super().f() — честная ошибка (не поддержано)', msgS);
  let threw = false;
  try { await h.runLang('python', 'class A:\n    pass\nclass B(A, A):\n    pass\n'); } catch (e) { threw = /Множественное наследование/.test(e.message); }
  ok(threw, 'py: множественное наследование — честный отказ');
  ok((await h.runLang('python',
    'class B(object):\n    def f(self):\n        return 3\nprint(B().f())\n')) === '3\n',
    'py: class B(object) — база object игнорируется');

  // ── B. python: словарное затенение (тур 54, фикс 1) ──
  let msg = '';
  try { await h.runLang('python', 'class A:\n    def get(self):\n        return 5\na = A()\nprint(a.missing())\n'); } catch (e) { msg = e.message; }
  ok(/Неизвестный метод/.test(msg), 'py: отсутствующий метод — ошибка (не словарный null)', msg);
  msg = '';
  try { await h.runLang('python', 'class A:\n    pass\na = A()\nprint(a.get())\n'); } catch (e) { msg = e.message; }
  ok(/Неизвестный метод/.test(msg), 'py: a.get() на экземпляре без get — ошибка (раньше null)', msg);

  // ── C. java: множественные классы, extends, super() ──
  const jTwo = 'class P {\n    double px;\n    P(double px) {\n        this.px = px;\n    }\n    double px2() {\n        return this.px * 2;\n    }\n}\nclass Q {\n    double qy;\n    Q(double qy) {\n        this.qy = qy;\n    }\n    double qy3() {\n        return this.qy * 3;\n    }\n}\nprintln(new P(10).px2() + new Q(10).qy3());\n';
  ok((await h.runLang('java', jTwo)).trim() === '50', 'java: ДВА класса на верхнем уровне (раньше второй ломался)');
  const jPoly = 'class Shape {\n    double v;\n    Shape(double v) {\n        this.v = v;\n    }\n    double area() {\n        return 0;\n    }\n}\nclass Sq extends Shape {\n    Sq(double v) {\n        super();\n        this.v = v;\n    }\n    double area() {\n        return this.v * this.v;\n    }\n}\nShape[] shapes = { new Sq(4), new Shape(9) };\ndouble s = 0;\nfor (int i = 0; i < shapes.length; i++) {\n    s += shapes[i].area();\n}\nprintln(s);\n';
  ok((await h.runLang('java', jPoly)).trim() === '16', 'java: extends + super() + полиморфизм массива');
  /* тур 64: super(args) ТЕПЕРЬ ПОДДЕРЖАН (раньше — честный отказ «super с
     аргументами не поддерживается»); проверяем исполнение с аргументами */
  const jSupArg = 'class A {\n    int ax;\n    A(int x) {\n        this.ax = x;\n    }\n}\nclass B extends A {\n    B() {\n        super(5);\n    }\n}\nprintln(new B().ax);\n';
  ok((await h.runLang('java', jSupArg)).trim() === '5', 'java: super(args) передаёт аргументы (тур 64)', '');

  // ── D. переводы py↔java с наследованием ──
  const pyInh = 'class A:\n    def __init__(self, x):\n        self.x = x\n    def get(self):\n        return self.x\nclass B(A):\n    def hi(self):\n        return self.get() * 2\nb = B(5)\nprint(b.hi())\n';
  const dInh = (await h.runLang('python', pyInh)).trim();
  const jInh = IDE.translators.translate(IDE.langs.python.parse(pyInh), 'java');
  ok(/class B extends A/.test(jInh), 'py→java: extends эмитится');
  ok((await h.runLang('java', jInh)).trim() === dInh, 'py→java: наследование исполняется одинаково');
  const pyBack = IDE.translators.translate(IDE.langs.java.parse(jInh), 'python');
  ok(/^class B\(A\):$/m.test(pyBack), 'java→py: (A) эмитится');
  ok((await h.runLang('python', pyBack)).trim() === dInh, 'py→java→py: круг наследования сходится');
  const jTwoTr = IDE.translators.translate(IDE.langs.python.parse(
    'class P:\n    def __init__(self, x):\n        self.x = x\n    def d2(self):\n        return self.x * 2\nclass Q:\n    def __init__(self, y):\n        self.y = y\n    def d3(self):\n        return self.y * 3\nprint(P(10).d2() + Q(10).d3())\n'), 'java');
  ok((await h.runLang('java', jTwoTr)).trim() === '50', 'py→java: два класса переводятся и исполняются');

  // ── E. ООП + графика 2D/3D (прямой режим, 300 кадров) ──
  const runSketch = async (lang, code, frames) => {
    const ctx = h.ctx;
    const ast = IDE.langs[lang].parse(code);
    const compiled = IDE.codegen.compile(ast);
    const rt = ctx.IDE.rt.create({ lang: lang, profile: lang });
    const S = ctx.IDE.rt.makeScope({
      mouseX: 0, mouseY: 0, mouseDown: false, mousePressed: false, mouseIsPressed: false,
      mouseButton: 0, keyPressed: false, keyIsPressed: false, key: '', keyCode: 0, frameCount: 0,
      PI: Math.PI, TAU: Math.PI * 2, TWO_PI: Math.PI * 2, width: 300, height: 300,
      P3D: 'P3D', RADIUS: 3, CENTER: 3,
    });
    const f = compiled.factory(S, rt, ...compiled.values);
    await f();
    if (!S.setup || !S.draw) return { err: 'нет setup/draw' };
    await S.setup();
    for (let i = 0; i < frames; i++) await S.draw();
    return { S };
  };
  // 2D: класс с позициями и скоростями
  const py2d = [
    'class Mover():',
    '    Speed = 2',
    '    def __init__(self, x, y):',
    '        self.x = x',
    '        self.y = y',
    '    def step(self):',
    '        self.x += Mover.Speed',
    '        if self.x > width:',
    '            self.x = 0',
    '    def display(self):',
    '        ellipse(self.x, self.y, 10, 10)',
    'ms = []',
    'def setup():',
    '    size(300, 300)',
    '    for i in range(5):',
    '        ms.append(Mover(i * 20, 150))',
    'def draw():',
    '    background(0)',
    '    for m in ms:',
    '        m.step()',
    '        m.display()',
  ].join('\n');
  const r2 = await runSketch('python', py2d, 50);
  ok(!r2.err && r2.S.ms.length === 5 && r2.S.ms.every(m => isFinite(m.x) && m.x >= 0 && m.x <= 300),
    'ООП 2D: 5 объектов, 50 кадров, координаты в границах', r2.err);
  ok(r2.S.Mover.Speed === 2 && r2.S.ms[4].x !== undefined, 'ООП 2D: статик и поля на месте');
  // 3D: классы с sphere/box + translate/rotate/pushMatrix + lights()
  const py3d = [
    'class Orb():',
    '    def __init__(self, r, ph):',
    '        self.r = r',
    '        self.ph = ph',
    '        self.ang = 0',
    '    def orbit(self):',
    '        self.ang += 0.05',
    '    def place(self):',
    '        return (self.r * cos(self.ang + self.ph), self.r * sin(self.ang + self.ph))',
    '    def display(self):',
    '        pushMatrix()',
    '        translate(150 + self.place()[0], 150 + self.place()[1], 0)',
    '        rotateX(self.ang)',
    '        sphere(12)',
    '        popMatrix()',
    'class Cube():',
    '    def display(self):',
    '        pushMatrix()',
    '        translate(150, 150, -40)',
    '        box(30)',
    '        popMatrix()',
    'orbs = []',
    'def setup():',
    '    size(300, 300, P3D)',
    '    lights()',
    '    noStroke()',
    '    for i in range(4):',
    '        orbs.append(Orb(60 + i * 20, i))',
    'def draw():',
    '    background(0)',
    '    Cube().display()',
    '    for o in orbs:',
    '        o.orbit()',
    '        o.display()',
  ].join('\n');
  const r3 = await runSketch('python', py3d, 300);
  ok(!r3.err && r3.S.orbs.length === 4 && r3.S.orbs.every(o => isFinite(o.ang)),
    'ООО 3D: 4 орбиты + куб, 300 кадров без ошибок', r3.err);
  ok(r3.S.orbs[0].ang > 10, 'ООП 3D: орбиты вращаются (ang > 10)');
  const j3d = [
    'class Orb {',
    '    double ang;',
    '    Orb() {',
    '        this.ang = 0;',
    '    }',
    '    void orbit() {',
    '        this.ang += 0.05;',
    '    }',
    '    void display() {',
    '        pushMatrix();',
    '        translate(150 + 60 * cos(this.ang), 150 + 60 * sin(this.ang), 0);',
    '        sphere(12);',
    '        popMatrix();',
    '    }',
    '}',
    'Orb o;',
    'void setup() {',
    '    size(300, 300, P3D);',
    '    lights();',
    '    o = new Orb();',
    '}',
    'void draw() {',
    '    background(0);',
    '    o.orbit();',
    '    o.display();',
    '}',
  ].join('\n');
  const r3j = await runSketch('java', j3d, 100);
  ok(!r3j.err && r3j.S.o && r3j.S.o.ang > 3, 'ООП 3D java: класс в P3D, 100 кадров, вращение', r3j.err);

  console.log('══ ТУР 54: ' + pass + ' проверок, провалов ' + fail + ' ══');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
