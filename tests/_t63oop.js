/* тур 63: python-ООП — наследование/полиморфизм (Doctor от Ball), super-семантика,
   класс-приёмник Ball.__init__(self,…), статика Game.isolate, производительность панели.
   Запуск: node tests/_t63oop.js [путь-к-сборке]   (по умолчанию index.html) */
'use strict';
const puppeteer = require('puppeteer-core');
const path = require('path');
const fs = require('fs');
const BUILD = process.argv[2] || path.join(__dirname, '..', 'index.html');
const CODE = `class Game:
    isolate = False
    fencey = 100
    cols = 8

class Graph:
    def __init__(self):
        self.sick = []
    def draw(self):
        for p in self.sick:
            line(p.x, p.y, p.x, p.y - 4)

class Fence:
    def __init__(self, df):
        self.df = df
    def draw(self):
        stroke(255, 128, 0)
        rect(0, 0, 300, 2)

class Ball:
    def __init__(self, x, y, radius, index, others):
        self.x = x
        self.y = y
        self.radius = radius
        self.index = index
        self.others = others
        self.vx = random(-1, 1)
        self.vy = random(-1, 1)
        self.health = 2
        self.sick_time = 0
        self.frameinf = 0
        self.health_status = 3

    def infect(self, fr):
        if self.health == 2:
            self.health = 1
            self.sick_time = 0
            self.frameinf = frameCount

    def display(self):
        noStroke()
        if self.health == 1:
            fill(255, 0, 0)
        elif self.health == 2:
            fill(0, 200, 0)
        else:
            fill(0, 0, 255)
        circle(self.x, self.y, self.radius * 2)

class Doctor(Ball):
    def __init__(self, x, y, radius, index, others):
        Ball.__init__(self, x, y, radius, index, others)
        self.health = 3
        self.is_doctor = True

    def infect(self, fr):
        pass

    def display(self):
        noStroke()
        fill(255, 255, 0)
        circle(self.x, self.y, self.radius * 2 + 4)

balls = []
graph = Graph()
fence1 = Fence(1)

def setup():
    size(300, 150)
    for i in range(8):
        balls.append(Ball(random(0, 300), random(0, 150), 5, i, balls))
    balls.append(Doctor(150, 75, 6, 8, balls))

def draw():
    background(0)
    Game.fencey = Game.fencey + 1
    for b in balls:
        b.x = b.x + b.vx
        b.display()
        if b.health == 2 and b.index == 0:
            b.infect(0)
    fence1.draw()
    graph.draw()

def keyPressed():
    if key == 'i':
        Game.isolate = not Game.isolate
`;
let fails = 0, checks = 0;
const ok = (c, name) => { checks++; if (!c) { fails++; console.log('  ✗ ' + name); } };
(async () => {
  const b = await puppeteer.launch({ executablePath: process.env.PPTR || '/tmp/pptr153/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(String(e && e.message).slice(0, 90)));
  p.on('dialog', d => d.accept());
  await p.goto('file://' + path.resolve(BUILD), { waitUntil: 'load' });
  await p.waitForFunction('window.IDE && IDE.app && IDE.editor && IDE.editor.ta', { timeout: 20000 });
  const r = await p.evaluate(async (code) => {
    const out = { };
    try {
      IDE.app.setLanguage('python');
      IDE.editor.setText(code);
      await IDE.app.run();
      for (let w = 0; w < 400; w++) { let n = 0; try { n = IDE.app.S.balls.length; } catch (e) {} if (n === 9) break; await new Promise(r => setTimeout(r, 25)); }
      const S = IDE.app.S, rt = IDE.rt.current;
      const doc0 = S.balls[8];   // снимаем ДО длительного ожидания: draw двигает x/vx
      out.docX = doc0.x; out.docY = doc0.y;
      out.balls = S.balls.length;
      out.doc = S.balls[8] && S.balls[8].is_doctor === true;
      out.docCtor = out.docX >= 140 && out.docX <= 160 && out.docY >= 65 && out.docY <= 85;   // Ball.__init__(self,…) через класс-приёмник (150,75 ±дрейф draw)
      out.inherited = S.balls[8] && S.balls[8].health_status === 3;              // атрибут предка на экземпляре
      out.viral = S.balls[8] && S.balls[8].vx !== undefined && S.balls[8].vy !== undefined;
      // полиморфизм: перекрытый display/infect доктора + Ball.infect на обычном
      out.poly = rt.classes.Doctor.display !== rt.classes.Ball.display && rt.classes.Doctor.infect !== rt.classes.Ball.infect;
      out.ballInfected = S.balls[0].health === 1;                                 // b.infect(0) полиморфно
      out.docImmune = S.balls[8].health === 3;                                    // Doctor.infect → pass
      // статика через имя класса: keyPressed инвертирует Game.isolate
      out.isolateWait = true;
      out.fenceyGrows = S.Game.fencey > 100;
      // ключ fence/graph — конструкторы с аргументами
      out.fence = S.fence1 && S.fence1.df === 1;
      out.graph = S.graph && S.graph.sick.length === 0;
      // производительность (панель переменных НЕ должна съедать кадр)
      const f0 = IDE.gfx.frameCount;
      await new Promise(r => setTimeout(r, 2000));
      out.fps = (IDE.gfx.frameCount - f0) / 2;
      out.running = true;
    } catch (e) { out.err = String(e && e.message).slice(0, 200); }
    return out;
  }, CODE);
  const iso = await p.evaluate(async () => {
    const S = IDE.app.S;
    const iso0 = S.Game.isolate;
    return { iso0 };
  });
  await p.keyboard.press('KeyI');
  const iso2 = await p.evaluate(async () => ({ iso1: IDE.app.S.Game.isolate }));
  r.iso0 = iso.iso0; r.iso1 = iso2.iso1;
  r.isolateToggled = (r.iso1 === !r.iso0);
  ok(r.balls === 9, 'шарики: 8 Ball + 1 Doctor (получено ' + r.balls + ')');
  ok(r.doc === true, 'Doctor создан (is_doctor=true)');
  ok(r.docCtor === true, 'Ball.__init__(self,x,y,…) класс-приёмник: x≈150,y≈75 (получено ' + r.docX + ',' + r.docY + ')');
  ok(r.inherited === true, 'наследование атрибутов: health_status=3 от Ball');
  ok(r.viral === true, 'унаследованный конструктор записал vx/vy');
  ok(r.poly === true, 'перекрытые display/infect различаются');
  ok(r.ballInfected === true, 'Ball.infect полиморфно: health=1');
  ok(r.docImmune === true, 'Doctor.infect (pass) полиморфно: health=3');
  ok(r.fence === true && r.graph === true, 'конструкторы с аргументами: Fence(1), Graph()');
  ok(r.isolateToggled === true, 'Game.isolate — статика: клавиша «i» инвертирует (было ' + r.iso0 + ', стало ' + r.iso1 + ')');
  ok(r.fenceyGrows === true, 'Game.fencey — запись статики из draw');
  ok(typeof r.fps === 'number' && r.fps >= 12, 'производительность: fps=' + (r.fps && r.fps.toFixed ? r.fps.toFixed(1) : r.fps) + ' (цель ≥12 в headless)');
  ok(errs.length === 0, 'нет ошибок страницы (' + errs.length + (errs.length ? ': ' + errs[0] : '') + ')');
  if (r.err) { fails++; console.log('  ✗ исключение: ' + r.err); }
  await b.close();
  console.log('═ ТУР 63: ' + (fails ? 'ЕСТЬ ОШИБКИ' : 'все ' + checks + ' проверок пройдены') + ' ═');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('FATAL ' + e.message); process.exit(2); });
