/* тур 64: транслирование python-ООП в java (единственный другой ООП-язык).
   Жалоба: «не хочет транслировать ООП python в другие поддерживающие ООП языки».
   Корни: (1) обход stmtTreeHasList падал на forin-выражении («(list||[]).forEach
   is not a function») — ЛЮБОЙ «for x in переменная» внутри функции ронял перевод;
   (2) Ball.__init__(self,…) не переводился (java-подмножество не умело super(args));
   (3) потомок без __init__ терял параметры конструктора; (4) «x = []» + append —
   java-массивы фиксированы. Проверки: round-trip python→java→запуск (вывод совпадает),
   java→python с super, честные отказы. Запуск: node tests/_t64tr.js [сборка] */
'use strict';
const puppeteer = require('puppeteer-core');
const path = require('path');
const BUILD = process.argv[2] || path.join(__dirname, '..', 'index.html');

const PY_SIMPLE = `class Game:
    isolate = False
    n = 5

class Ball:
    def __init__(self, x, y):
        self.x = x
        self.y = y
        self.health = 2
    def infect(self):
        if self.health == 2:
            self.health = 1
    def display(self):
        print(self.x, self.y, self.health)

class Doctor(Ball):
    def __init__(self, x, y):
        Ball.__init__(self, x, y)
        self.health = 3
    def infect(self):
        pass
    def display(self):
        print("doc", self.x, self.y)

def setup():
    size(200, 200)
    b = Ball(1, 2)
    d = Doctor(3, 4)
    b.infect()
    d.infect()
    b.display()
    d.display()
    Game.isolate = not Game.isolate
    print(Game.isolate, Game.n)
    noLoop()
`;

const PY_EPIDEMIC = `class Game:
    isolate = False

class Ball:
    def __init__(self, x, y, index):
        self.x = x
        self.y = y
        self.index = index
        self.health = 2
    def infect(self):
        if self.health == 2:
            self.health = 1
    def display(self):
        print("ball", self.index, self.health)

class Doctor(Ball):
    def __init__(self, x, y, index):
        Ball.__init__(self, x, y, index)
        self.health = 3
    def infect(self):
        pass
    def display(self):
        print("doc", self.index)

NUM = 6
NUM_DOC = 2
balls = []

def setup():
    size(400, 300)
    for i in range(NUM):
        if i < NUM_DOC:
            balls.append(Doctor(i * 10, 50, i))
        else:
            balls.append(Ball(i * 10, 100, i))

def draw():
    for b in balls:
        b.infect()
        b.display()
    print(len(balls), balls[0].health, Game.isolate)
    noLoop()
`;

const PY_CHILD_NOINIT = `class Ball:
    def __init__(self, x):
        self.x = x
    def show(self):
        print("ball", self.x)

class Big(Ball):
    def show(self):
        print("big", self.x)

def setup():
    size(100, 100)
    b = Big(7)
    b.show()
    noLoop()
`;

const JAVA_SUPER = `class Ball {
    double x;
    Ball(double x) {
        this.x = x;
    }
    void show() {
        println("ball " + this.x);
    }
}

class Big extends Ball {
    Big(double x) {
        super(x);
    }
    void show() {
        println("big " + this.x);
    }
}

void setup() {
    size(100, 100);
    Big b = new Big(7);
    b.show();
    noLoop();
}
`;

let fails = 0, checks = 0;
const ok = (c, name, extra) => { checks++; if (!c) { fails++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + extra : '')); } };
const norm = (s) => String(s).replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false')
  .replace(/(\d)\.0\b/g, '$1').replace(/\s+/g, ' ').trim();

(async () => {
  const b = await puppeteer.launch({ executablePath: process.env.PPTR || '/tmp/pptr153/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
  const p = await b.newPage();
  const pageErrs = [];
  p.on('pageerror', e => pageErrs.push(String(e && e.message).slice(0, 120)));
  p.on('dialog', d => d.accept());
  await p.goto('file://' + path.resolve(BUILD), { waitUntil: 'load' });
  await p.waitForFunction('window.IDE && IDE.app && IDE.editor && IDE.editor.ta', { timeout: 20000 });

  /** запустить текущий код (python/java), собрать вывод консоли */
  const runCapture = () => p.evaluate(async () => {
    const lines = [];
    const orig = IDE.ui.consoleWrite.bind(IDE.ui);
    IDE.ui.consoleWrite = function (s, kind, raw) { lines.push(String(s)); return orig(s, kind, raw); };
    try { await IDE.app.run(); } catch (e) { lines.push('EXC:' + (e && e.message)); }
    await new Promise(r => setTimeout(r, 700));   // setup выполняется асинхронно (gfx-конвейер)
    IDE.ui.consoleWrite = orig;
    return lines.join('\n');
  });
  /** перевести на target; вернуть {ok, text|err} */
  const translate = (target) => p.evaluate((target) => {
    const from = IDE.app.state.lang;
    const ast = IDE.langs[from].parse(IDE.app.programText());
    try { return { ok: true, text: IDE.translators.translate(ast, target) }; }
    catch (e) { return { ok: false, err: e.msg || e.message }; }
  }, target);

  // ─── 1. простой ООП python → java ───
  await p.evaluate((code) => { IDE.app.setLanguage('python'); IDE.editor.setText(code); }, PY_SIMPLE);
  const pyOut1 = await runCapture();
  const tr1 = await translate('java');
  ok(tr1.ok, 'ООП python→java переводится без отказа', tr1.err);
  if (tr1.ok) {
    ok(/super\(x, y\);/.test(tr1.text), 'Ball.__init__(self,x,y) → super(x, y)');
    ok(/static boolean isolate/.test(tr1.text), 'True/False → static boolean');
    ok(!/Ball\.__init__/.test(tr1.text), 'python-идиома super не осталась в коде');
    ok(!/\n\s*0;\n/.test(tr1.text), 'pass не оставляет «0;»');
    ok(/Ball b = new Ball\(1, 2\);/.test(tr1.text), 'локальная «Ball b = new Ball(…)» типизирована');
    const jOut1 = await p.evaluate((code) => { IDE.app.setLanguage('java'); IDE.editor.setText(code); }, tr1.text)
      .then(runCapture);
    ok(norm(pyOut1) === norm(jOut1), 'round-trip: вывод java ≡ python',
      JSON.stringify({ py: norm(pyOut1).slice(0, 80), j: norm(jOut1).slice(0, 80) }));
  }

  // ─── 2. эпидемия: списки объектов + append + for..in + len ───
  await p.evaluate((code) => { IDE.app.setLanguage('python'); IDE.editor.setText(code); }, PY_EPIDEMIC);
  const pyOut2 = await runCapture();
  const tr2 = await translate('java');
  ok(tr2.ok, 'скетч с «balls = []»+append переводится (массив + счётчик)', tr2.err);
  if (tr2.ok) {
    ok(/Ball\[\] balls = new Ball\[NUM\];/.test(tr2.text), 'массив с inferred размером из глобала');
    ok(/int __cnt_balls = 0;/.test(tr2.text), 'счётчик наполнения объявлен');
    ok(/balls\[__cnt_balls\] = new (Doctor|Ball)\(/.test(tr2.text), 'append → индексная запись');
    const jOut2 = await p.evaluate((code) => { IDE.app.setLanguage('java'); IDE.editor.setText(code); }, tr2.text)
      .then(runCapture);
    ok(norm(pyOut2) === norm(jOut2), 'эпидемия: вывод java ≡ python',
      JSON.stringify({ py: norm(pyOut2).slice(0, 90), j: norm(jOut2).slice(0, 90) }));
  }

  // ─── 3. потомок без __init__ наследует конструктор С аргументами ───
  await p.evaluate((code) => { IDE.app.setLanguage('python'); IDE.editor.setText(code); }, PY_CHILD_NOINIT);
  const pyOut3 = await runCapture();
  const tr3 = await translate('java');
  ok(tr3.ok, 'потомок без __init__ переводится', tr3.err);
  if (tr3.ok) {
    ok(/Big\(double x\) \{\s*super\(x\);/.test(tr3.text), 'синтезирован конструктор Big(x){super(x);}');
    const jOut3 = await p.evaluate((code) => { IDE.app.setLanguage('java'); IDE.editor.setText(code); }, tr3.text)
      .then(runCapture);
    ok(norm(pyOut3) === norm(jOut3), 'наследуемый конструктор: вывод java ≡ python',
      JSON.stringify({ py: norm(pyOut3), j: norm(jOut3) }));
  }

  // ─── 4. java → python: явный super(args) ───
  await p.evaluate((code) => { IDE.app.setLanguage('java'); IDE.editor.setText(code); }, JAVA_SUPER);
  const jOut4 = await runCapture();
  ok(/big 7/.test(jOut4), 'java-скетч с super(x) работает сам по себе');
  const tr4 = await translate('python');
  ok(tr4.ok, 'java→python с super(x) переводится', tr4.err);
  if (tr4.ok) {
    ok(/Ball\.__init__\(self, x\)/.test(tr4.text), 'super(x) → Ball.__init__(self, x)');
    const pyOut4 = await p.evaluate((code) => { IDE.app.setLanguage('python'); IDE.editor.setText(code); }, tr4.text)
      .then(runCapture);
    ok(norm(jOut4) === norm(pyOut4), 'java→python: вывод совпадает',
      JSON.stringify({ j: norm(jOut4), py: norm(pyOut4) }));
  }

  // ─── 5. честные отказы ───
  const refuseCases = [
    ['cpp', PY_SIMPLE, 'class (ООП)'],
    ['pascal', PY_SIMPLE, 'class (ООП)'],
    ['javascript', PY_SIMPLE, 'class (ООП)']
  ];
  for (const [tgt, code, msg] of refuseCases) {
    await p.evaluate((code) => { IDE.app.setLanguage('python'); IDE.editor.setText(code); }, code);
    const r = await translate(tgt);
    ok(!r.ok && r.err.indexOf(msg) >= 0, 'отказ ' + tgt + ': «' + msg + '»', r.err);
  }
  ok(pageErrs.length === 0, 'нет ошибок страницы (' + pageErrs.length + (pageErrs.length ? ': ' + pageErrs[0] : '') + ')');
  await b.close();
  console.log('═ ТУР 64: ' + (fails ? 'ЕСТЬ ОШИБКИ' : 'все ' + checks + ' проверок пройдены') + ' ═');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FATAL ' + e.message); process.exit(2); });
