/* Прогон ВСЕХ встроенных примеров всех языков + порты канонических примеров
 * Processing (Bounce — processing.org/examples/bounce; MouseFunctions —
 * processing.org/examples/mousefunctions; волна букв — Learning Processing гл.17).
 * Каждый пример: парсинг → исполнение → setup()/draw()×N кадров с симуляцией мыши.
 * Запуск: node tests/test-examples.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = path.join(__dirname, '..', 'src');
const ctx = {
  console, Math, JSON, Promise, Object, Array, String, Number, Boolean, Date, Error,
  setTimeout, clearTimeout, Proxy, Reflect, Symbol, isFinite, isNaN, parseFloat, parseInt,
  btoa: s => Buffer.from(s, 'binary').toString('base64'),
  atob: s => Buffer.from(s, 'base64').toString('binary'),
  navigator: {}, performance: { now: () => Date.now() }
};
ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of fs.readdirSync(SRC).filter(x => /^\d\d-.*\.js$/.test(x)).sort())
  vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), ctx, { filename: f });
const IDE = vm.runInContext('IDE', ctx);

// gfx → счётчики (canvas в Node нет)
vm.runInContext(`
  var __gfxCalls = 0;
  for (var __k in IDE.gfx) if (typeof IDE.gfx[__k] === 'function' &&
      ['attach','bindEvents','reset','stopLoop','startLoop','loop','whenClick','whenMouseDown','whenKeyDown','whenMouseMove'].indexOf(__k) < 0)
    IDE.gfx[__k] = (function (orig) { return function () { __gfxCalls++; }; })(IDE.gfx[__k]);
  IDE.ui = { consoleWrite: function () {}, onRuntimeError: function () {},
    consoleAwaitInput: function (prompt, cb) { cb('7'); } };
  IDE.rt.input = function (prompt2, cb2) { if (cb2) cb2('7'); return '7'; };
`, ctx);
const runProgram = vm.runInContext(`(async function (langId, code, frames, mouse) {
  __gfxCalls = 0;
  var lang = IDE.langs[langId];
  var ast = lang.parse(code);
  var compiled = IDE.codegen.compile(ast);
  var rt = IDE.rt.create(Object.assign({ lang: langId, profile: lang.profile }, lang.runtimeFlags || {}));
  // бюджет операторов: интерактивные примеры (input-циклы) не вешают тест
  var __st = rt.stmt, __cnt = 0, __budget = false;
  rt.stmt = function (l) { if (++__cnt > 200000) { __budget = true; throw new Error('TEST-BUDGET'); } return __st.call(rt, l); };
  rt.__hitBudget = function () { return __budget; };
  var G = IDE.gfx;
  var S = IDE.rt.makeScope({
    get mouseX() { return G.mouse.x; }, get mouseY() { return G.mouse.y; },
    get mouseDown() { return G.mouse.down; }, get mousePressed() { return G.mouse.down; },
    get keyPressed() { return G.keys.down; }, get key() { return G.keys.last; }, get keyCode() { return G.keys.code; },
    get frameCount() { return G.frameCount; }, get width() { return G.W; }, get height() { return G.H; },
    PI: Math.PI, E: Math.E, TWO_PI: Math.PI * 2,
    LEFT: 37, RIGHT: 39, CENTER: 3, UP: 38, DOWN: 40,
    RGB: 1, HSB: 3, CORNER: 0, CORNERS: 1, RADIUS: 2,
    TOP: 101, BOTTOM: 102, BASELINE: 0, OPEN: 1, CHORD: 2, PIE: 3,
    POINTS: 'POINTS', LINES: 'LINES', CLOSE: 'CLOSE',
    TAU: Math.PI * 2, HALF_PI: Math.PI / 2, QUARTER_PI: Math.PI / 4,
    ENTER: 10, SPACE: 32, TAB: 9, ESC: 27, BACKSPACE: 8, ALT: 18, CONTROL: 17, SHIFT: 16,
    P2D: 'P2D', P3D: 'P3D'   /* тур 50: esfera использует P3D */
  });
  var fn = compiled.factory.apply(null, [S, rt].concat(compiled.values));
  await fn();
  var NM = { python: ['setup','draw'], javascript: ['setup','draw'], c: ['setup','draw'], java: ['setup','draw'],
    pascal: ['setup','draw'], kumir: ['установки','рисование'] };
  var nms = NM[langId] || NM.python;
  var f1 = null, f2 = null;
  try { if (typeof S[nms[0]] === 'function') f1 = S[nms[0]]; else if (typeof S['setup'] === 'function') f1 = S['setup']; } catch (e) {}
  try { if (typeof S[nms[1]] === 'function') f2 = S[nms[1]]; else if (typeof S['draw'] === 'function') f2 = S['draw']; } catch (e) {}
  if (f1) { var p1 = f1(); if (p1 && p1.then) await p1; }
  if (f2) for (var f = 0; f < (frames || 0); f++) {
    G.frameCount = f + 1;
    if (mouse && mouse[f]) { G.mouse.x = mouse[f][0]; G.mouse.y = mouse[f][1]; G.mouse.down = true; }
    var p2 = f2(); if (p2 && p2.then) await p2;
  }
  return __budget ? 'BUDGET' : __gfxCalls;
})`, ctx);

// ── Канонические примеры Processing, портированные на наш API ──
const PROCESSING_REFS = {
  'Bounce (processing.org/examples/bounce)': {
    lang: 'python',
    code: `# Bounce: мяч отскакивает от краёв окна (canon: Processing Bounce)
xpos = 320
ypos = 240
xspeed = 5.8
yspeed = 4.2
def setup():
    setBackground(102)
def draw():
    global xpos, ypos, xspeed, yspeed
    setBackground(102)
    xpos = xpos + xspeed
    ypos = ypos + yspeed
    rad = 40
    if xpos > width - rad or xpos < rad:
        xspeed = -xspeed
    if ypos > height - rad or ypos < rad:
        yspeed = -yspeed
    drawCircle(xpos, ypos, rad, "white")`,
    frames: 120, needGfx: true
  },
  'MouseFunctions (processing.org/examples/mousefunctions)': {
    lang: 'python',
    code: `# Перетаскивание бокса мышью (canon: Processing MouseFunctions)
bx = 320
by = 240
locked = False
xOff = 0.0
yOff = 0.0
def setup():
    setBackground(0)
def draw():
    global bx, by
    setBackground(0)
    if mouseDown:
        bx = mouseX - xOff
        by = mouseY - yOff
    drawRect(bx - 37, by - 37, 75, 75, "gray")
def mouseClicked(x, y):
    global xOff, yOff
    xOff = x - bx
    yOff = y - by
whenMouseDown(mouseClicked)`,
    frames: 40, mouse: Array.from({ length: 40 }, (_, i) => [200 + i * 5, 200 + i * 3]), needGfx: true
  },
  'Letter wave (Learning Processing, гл. 17)': {
    lang: 'python',
    code: `# Бегущая волна из букв (canon: Learning Processing 17-x)
msg = "PROCESSING"
def setup():
    setBackground(20)
def draw():
    setBackground(20)
    i = 0
    while i < len(msg):
        y = 240 + 40 * sin(frameCount / 10.0 + i / 2.0)
        drawText(msg[i], 40 + i * 55, y, 40, hsl(i * 36, 80, 60))
        i = i + 1`,
    frames: 30, needGfx: true
  }
};

(async () => {
  let fails = 0, passes = 0;
  const mouseSeq = Array.from({ length: 20 }, (_, i) => [100 + i * 9, 150 + Math.sin(i / 3) * 70]);

  // 1) все встроенные примеры всех языков
  for (const lang of Object.keys(IDE.examples)) {
    for (const ex of IDE.examples[lang]) {
      // тур 25: пример обязан быть НАСТОЯЩИМ многострочником (ловит класс баги
      // «код с литеральными \n» — весь пример становился одним // -комментарием)
      const lines = ex.code.split('\n').length;
      if (lines < 3) { fails++; console.log('✗ ' + lang + ' / «' + ex.name + '»: всего ' + lines + ' стр. в коде — пример пуст/битый'); continue; }
      try {
        const n = await runProgram(lang, ex.code, 12, /Рисование|поймай|Мыш/i.test(ex.name) ? mouseSeq : null);
        // тур 25: рисующий пример обязан рисовать (0 вызовов графики = FAIL,
        // раньше был лишь warning — так проскочили битые примеры 1С)
        if (n === 0 && ex.cat !== 'math' && !/консол/i.test(ex.name)) {
          fails++; console.log('✗ ' + lang + ' / «' + ex.name + '»: 0 вызовов графики (пример ничего не нарисовал)');
        } else passes++;
      } catch (e) {
        if ((e && e.message) === 'TEST-BUDGET') { console.log('⚠ ' + lang + '/' + ex.name + ': интерактивный (бюджет операторов) — пропущен'); }
        else { fails++; console.log('✗ ' + lang + ' / «' + ex.name + '»: ' + (e.msg || e.message) + ' (строка ' + (e.line || '?') + ')'); }
      }
    }
  }
  console.log('✓ встроенные примеры: ' + passes + ' исполняются, ошибок ' + fails);

  // 2) каноны Processing
  for (const [name, ref] of Object.entries(PROCESSING_REFS)) {
    try {
      const n = await runProgram(ref.lang, ref.code, ref.frames, ref.mouse || null);
      if (ref.needGfx && n === 0) { fails++; console.log('✗ ' + name + ': нет графики'); }
      else { passes++; console.log('✓ ' + name + ' — ' + n + ' вызовов графики'); }
    } catch (e) { fails++; console.log('✗ ' + name + ': ' + (e.msg || e.message) + ' (строка ' + (e.line || '?') + ')'); }
  }

  console.log(fails ? '✗ ПРОВАЛОВ: ' + fails : '═ ПРИМЕРЫ И РЕФЕРЕНСЫ PROCESSING: ВСЕ ПРОЙДЕНЫ (' + passes + ') ═');
  process.exit(fails ? 1 : 0);
})();
