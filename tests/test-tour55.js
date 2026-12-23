/* Тур 55: жалоба «код не работает на столкновения» (Ball.collide).
   Корень в КОДЕ ПОЛЬЗОВАТЕЛЯ: в __init__ атрибут записан как self.other,
   а в collide читается self.others — атрибут не существует.
   Продуктовый дефект: среда ГЛОТАЛА это молча — чтение несуществующего
   атрибута давало undefined, срез от undefined молча возвращал undefined,
   итерация undefined — пустой цикл: ни ошибки, ни срабатываний.
   Исправлено (05-runtime.js):
   1) iterable(): for x in None/undefined — честная ошибка;
   2) __slice(): xs[a:b] от None/undefined — честная ошибка.
   Обе подсказки указывают на вероятную причину (опечатка в self.имя). */
'use strict';
const h = require('./harness');
const IDE = h.ctx.IDE;

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ FAIL ' + name + (extra !== undefined ? ' (' + extra + ')' : '')); }
}

(async () => {
  console.log('── Тур 55: честные ошибки вместо молчаливых пустых циклов ──');

  // ── A. код пользователя ДО исправления (опечатка) → честная ошибка ──
  const orig = [
    'class Ball:',
    '    def __init__(self, x, y, dx, dy, r, col, others, index):',
    '        self.x = x',
    '        self.y = y',
    '        self.dx = dx',
    '        self.dy = dy',
    '        self.r = r',
    '        self.col = col',
    '        self.other = others',
    '        self.index = index',
    '    def move(self):',
    '        self.x = self.x + self.dx',
    '        self.y = self.y + self.dy',
    '    def collide(self):',
    '      for other in self.others[self.index+1:]:',
    '        if dist(self.x,self.y,other.x,other.y)<self.r+other.r:',
    '          self.dx*=-1',
    '          other.dx*=-1',
    'balls = []',
    'def setup():',
    '    size(1000, 600)',
    '    for i in range(2):',
    '     balls.append(Ball(100,300,5,0,20,rgb(255,0,0),balls,i))',
    'def draw():',
    '    for ball in balls:',
    '      ball.move()',
    '      ball.collide()',
  ].join('\n');
  let msg = '';
  try {
    const rt = IDE.rt.create({ lang: 'python', profile: 'python' });
    const c = IDE.codegen.compile(IDE.langs.python.parse(orig));
    const S = IDE.rt.makeScope({ width: 1000, height: 600, frameCount: 0, PI: Math.PI, mouseX: 0, mouseY: 0, P3D: 'P3D' });
    const f = c.factory(S, rt, ...c.values);
    await f();
    await S.setup();
    await S.draw();
  } catch (e) { msg = e.message + ' ||| ' + (e.hint || ''); }
  ok(/Срез неопределённого значения/.test(msg), 'код с опечаткой: честная ошибка «Срез неопределённого значения»', msg);
  ok(/self\.имя|опечатка/.test(msg), 'подсказка указывает на вероятную опечатку в атрибуте', msg);

  // ── B. исправленный код пользователя → столкновения работают ──
  const fixed = orig.replace('self.other = others', 'self.others = others');
  {
    const rt = IDE.rt.create({ lang: 'python', profile: 'python' });
    const c = IDE.codegen.compile(IDE.langs.python.parse(fixed));
    const S = IDE.rt.makeScope({ width: 1000, height: 600, frameCount: 0, PI: Math.PI, mouseX: 0, mouseY: 0, P3D: 'P3D' });
    const f = c.factory(S, rt, ...c.values);
    await f();
    await S.setup();
    // два шара навстречу: b0 x=200 dx=5, b1 x=250 dx=-5 (расстояние 50 < 40? нет: 50>40 — сближутся)
    S.balls[0].x = 200; S.balls[0].dx = 5; S.balls[0].dy = 0;
    S.balls[1].x = 250; S.balls[1].dx = -5; S.balls[1].dy = 0;
    let flipped = false;
    for (let fr = 0; fr < 10; fr++) {
      const d0 = S.balls[0].dx;
      await S.draw();
      if (S.balls[0].dx !== d0) { flipped = true; break; }
    }
    ok(flipped && S.balls[0].dx === -5, 'исправленный код: столкновение разворачивает шары (dx 5 → -5)');
    ok(S.balls[1].dx === 5, 'исправленный код: второй шар тоже разворачивается (other.dx — чужой инстанс)');
  }

  // ── C. новые честные ошибки ──
  msg = '';
  try { await h.runLang('python', 'xs = None\nfor x in xs:\n    print(x)\n'); } catch (e) { msg = e.message; }
  ok(/Итерация неопределённого значения/.test(msg), 'py: for x in None — ошибка (не пустой цикл)', msg);
  msg = '';
  try { await h.runLang('python', 'for x in nothing:\n    print(x)\n'); } catch (e) { msg = e.message; }
  ok(/Переменная «nothing» не определена/.test(msg), 'py: несуществующая переменная — ошибка компиляции (первая линия обороны)', msg);
  msg = '';
  try { await h.runLang('python', 'xs = None\nprint(xs[1:])\n'); } catch (e) { msg = e.message; }
  ok(/Срез неопределённого значения/.test(msg), 'py: None[1:] — ошибка', msg);
  msg = '';
  try { await h.runLang('python', 'for x in 5:\n    print(x)\n'); } catch (e) { msg = e.message; }
  ok(/не является итерируемым/.test(msg), 'py: for x in 5 — ошибка (в Python TypeError)', msg);
  msg = '';
  try { await h.runLang('javascript', 'var ys;\nfor (var x of ys) {\n    print(x);\n}\n'); } catch (e) { msg = e.message; }
  ok(/не является итерируемым/.test(msg), 'js: var без значения (0) в for-of — ошибка (в JS TypeError)', msg);

  // ── D. обычные срезы/итерации не сломаны ──
  ok((await h.runLang('python', 'xs = [1, 2, 3, 4]\nprint(xs[1:3], xs[::-1], xs[2:])\nfor c in "аб":\n    print(c)\nfor v in range(3):\n    print(v)\n')) === '[2, 3] [4, 3, 2, 1] [3, 4]\nа\nб\n0\n1\n2\n',
    'py: срезы/итерации списка, строки, range — без регрессии');
  ok((await h.runLang('python', 'd = {}\nd["a"] = 1\nfor k in d:\n    print(k)\n')) === 'a\n',
    'py: итерация словаря по ключам — без регрессии');

  console.log('══ ТУР 55: ' + pass + ' проверок, провалов ' + fail + ' ══');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
