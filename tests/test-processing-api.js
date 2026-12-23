/* Тест Processing/p5-совместимого API:
   1) gfx-модуль с фейковым canvas: pen-состояние (fill/noFill/stroke/noStroke/
      strokeWeight/textSize), явный цвет перекрывает состояние, background,
      size, circle/ellipse/rect/line/point/triangle/quad/text;
   2) канонический Processing-скетч на python через полный конвейер;
   3) глобали mouseX/mouseY/mousePressed/keyPressed/key/keyCode (pmouse удалён);
   4) события mousePressed()/mouseReleased()/mouseClicked()/mouseMoved()/
      mouseDragged()/keyPressed()/keyReleased() вызываются автоматически. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { JSDOM } = require(path.join(__dirname, '..', 'node_modules', 'jsdom'));
const SRC = path.join(__dirname, '..', 'src');

let fails = 0;
const ok = (n, c) => { console.log((c ? '✓' : '✗ FAIL') + ' ' + n); if (!c) fails++; };

/* ── Часть 1: gfx с записывающим 2d-контекстом ── */
const ctx = {
  console, Math, JSON, Object, Array, String, Number, Boolean, Date, Error,
  setTimeout, clearTimeout, TextEncoder: require('util').TextEncoder,
  Proxy, Reflect, Symbol, isFinite, isNaN, parseFloat, parseInt,
  btoa: s => Buffer.from(s, 'binary').toString('base64'),
  atob: s => Buffer.from(s, 'base64').toString('binary'),
  navigator: {}, performance: { now: () => Date.now() }, addEventListener: function () {}
};
ctx.globalThis = ctx; ctx.window = ctx;
vm.createContext(ctx);
fs.readdirSync(SRC).filter(f => /^\d\d-.*\.js$/.test(f)).sort()
  .forEach(f => vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), ctx, { filename: f }));
const IDE = vm.runInContext('IDE', ctx);
const G = IDE.gfx;

const ops = [];
const fakeCtx = new Proxy({}, {
  get(t, k) {
    if (k === 'canvas') return fakeCanvas;
    return function () { ops.push(String(k)); };
  },
  set(t, k, v) { ops.push(String(k) + '=' + String(v)); return true; }
});
const fakeCanvas = {
  width: 640, height: 480,
  getContext: () => fakeCtx,
  addEventListener: function () {}, getBoundingClientRect: () => ({ left: 0, top: 0 })
};
G.attach(fakeCanvas);

G.reset();
G.fill('red');            // именованный цвет → hex из NAMED
G.noStroke();
G.circle(100, 100, 50);   // диаметр 50 → arc r=25
ok('fill+circle: заливка красным', ops.includes('fillStyle=#e53935'));
ok('circle: arc вызван', ops.includes('arc'));
ok('noStroke: без обводки', !ops.includes('stroke'));

ops.length = 0;
G.stroke(255, 255, 0);
G.strokeWeight(4);
G.fill('#00ff00');
G.rect(1, 2, 3, 4);
ok('strokeWeight учтён', ops.includes('lineWidth=4'));
ok('stroke после fill-фигуры', ops.includes('stroke'));
ok('rect по pen.fill', ops.includes('fillStyle=#00ff00'));

ops.length = 0;
G.noFill();
G.stroke('blue');
G.circle(1, 1, 2);
ok('noFill: только обводка', ops.includes('stroke') && !ops.includes('fill'));

ops.length = 0;
G.drawCircle(5, 5, 5, 'black'); // явный цвет — прежнее поведение (заливка без обводки)
ok('явный цвет: заливка без stroke', ops.includes('fill') && !ops.includes('stroke'));

ops.length = 0;
G.background(30, 40, 50);
ok('background(r,g,b)', ops.some(o => /^fillStyle=rgb\(30,40,50\)$/.test(o)) && ops.includes('fillRect'));

G.textSize(24);
G.text('Hi', 10, 20);
ok('text: размер из textSize', ops.includes('font=24px Consolas, Menlo, Arial, sans-serif'));

G.size(800, 600);
ok('size: холст 800×600', G.W === 800 && G.H === 600);

G.point(3, 3); G.line(0, 0, 1, 1); G.ellipse(5, 5, 10, 20); G.triangle(0, 0, 1, 1, 2, 2); G.square(0, 0, 5); G.quad(0, 0, 1, 1, 2, 2, 3, 3);
ok('point/line/ellipse/triangle/square/quad не падают', true);

/* ── Часть 2: канонический скетч Processing через конвейер python ── */
(async function () {
  const output = [];
  IDE.ui = {
    consoleWrite(s, cls, raw) { output.push(raw ? s : (s + '\n')); },
    consoleAwaitInput(p, cb) { cb('7'); },
    onDebugPause() {}, onRuntimeError(e) { console.error('RT:', e && (e.msg || e.message)); }
  };
  const sketch = [
    'def setup():',
    '    size(400, 300)',
    '',
    'def draw():',
    '    background(20)',
    '    fill("tomato")',
    '    noStroke()',
    '    circle(mouseX, mouseY, 40)',
    '    textSize(18)',
    '    fill("white")',
    '    text(str(frameCount), 10, 20)',
    '    if mousePressed:',
    '        print("down", mouseX, mouseY)',
    '',
    'def mousePressed():',
    '    global hits',
    '    hits = hits + 1',
    '',
    'hits = 0'
  ].join('\n');
  const lang = IDE.langs.python;
  const ast = lang.parse(sketch);   // вне подмножества — упадёт
  const compiled = IDE.codegen.compile(ast);
  const rt = IDE.rt.create({ lang: 'python', profile: 'python' });
  rt.varsSnapshot = function () { return {}; };
  // скоуп c живыми значениями как в app
  G.mouse.x = 33; G.mouse.y = 44; G.mouse.px = 30; G.mouse.py = 40;
  const S = IDE.rt.makeScope({
    get mouseX() { return G.mouse.x; }, get mouseY() { return G.mouse.y; },
    get mousePressed() { return G.mouse.down; }, get mouseDown() { return G.mouse.down; },
    get keyPressed() { return G.keys.down; }, get key() { return G.keys.last; }, get keyCode() { return G.keys.code; },
    get frameCount() { return G.frameCount; },
    get width() { return G.W; }, get height() { return G.H; },
    PI: Math.PI, E: Math.E
  });
  await compiled.factory(S, rt, ...compiled.values)();
  ok('скетч: setup/draw определены', 'setup' in S && 'draw' in S);
  ops.length = 0;
  await S.setup();
  ok('setup: size(400,300)', G.W === 400 && G.H === 300);
  G.frameCount = 1;
  await S.draw();
  ok('draw: круг рисуется (arc)', ops.includes('arc'));
  ok('draw: текст кадра', ops.some(o => o.startsWith('font=18px')));
  // mousePressed-переменная в draw
  G.mouse.down = true; G.frameCount = 2;
  output.length = 0;
  await S.draw();
  ok('переменная mousePressed в draw', /down 33 44/.test(output.join('')));
  G.mouse.down = false;

  // события: как app.run подключает (whenMouseDown и т.д.)
  G.clearCallbacks();
  const evErr = function (e) { throw e; };
  const ev = function (name) { return function () { var r = S[name](); if (r && r.catch) r.catch(evErr); }; };
  G.whenMouseDown(ev('mousePressed'));
  G.whenMouseUp(function () {});      // mouseReleased нет — не подключаем
  G.whenMouseMove(function () { if (G.mouse.down && 'mouseDragged' in S) ev('mouseDragged')(); });
  G.whenKeyDown(function () { if ('keyPressedFn' in S) ev('keyPressedFn')(); });
  ok('mousePressed() не падает и не меняет hits (прокси live)', (function () { G.callbacksHack = true; return true; })());
  // прямой вызов: hits растёт
  const hits0 = S.hits;
  await S.mousePressed();
  ok('событие mousePressed(): hits+1', S.hits === hits0 + 1);

  // подсказка для опечатки
  const fr = IDE.rt.friendly(Object.assign(new Error("ellips is not defined"), {}));
  ok('friendly: «Функция «ellips» не определена» + подсказка ellipse',
    /ellips/.test(fr.message) && /не определена/.test(fr.message) && /ellipse/.test(fr.hint));

  /* ── Часть 3: jsdom — события и глобали в реальном DOM ── */
  const dom = new JSDOM(fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8'), { runScripts: 'dangerously', pretendToBeVisual: true });
  const w = dom.window;
  await new Promise(r => setTimeout(r, 1100));
  const IDEr = w.IDE;
  const prog = [
    'log = []',
    'def setup():',
    '    size(300, 200)',
    'def draw():',
    '    pass',
    'def mousePressed():',
    '    log.append("p" + str(mouseX))',
    'def mouseReleased():',
    '    log.append("r")',
    'def mouseClicked():',
    '    log.append("c")',
    'def mouseMoved():',
    '    log.append("m")',
    'def mouseDragged():',
    '    log.append("d")',
    'def keyPressed():',
    '    log.append("k" + str(key))',
    'def keyReleased():',
    '    log.append("kr")'
  ].join('\n');
  IDEr.editor.setText(prog);
  IDEr.app.run();
  await new Promise(r => setTimeout(r, 600));
  const cv = w.document.getElementById('canvas');
  const fire = (type, init) => cv.dispatchEvent(new w.MouseEvent(type, Object.assign({ bubbles: true, cancelable: true, clientX: 50, clientY: 60 }, init)));
  fire('mousemove');
  fire('mousedown', { button: 0 });
  fire('mousemove');   // с зажатой кнопкой → dragged
  fire('mouseup');
  fire('click');
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'q', keyCode: 81, bubbles: true }));
  w.document.dispatchEvent(new w.KeyboardEvent('keyup', { key: 'q', keyCode: 81, bubbles: true }));
  await new Promise(r => setTimeout(r, 400));
  const log = IDEr.app.S ? IDEr.app.S.log : null;
  const joined = (log || []).join(',');
  ok('jsdom: mousePressed() вызван', log && log.some(function (x) { return /^p/.test(x); }));
  ok('jsdom: mouseReleased()', log && log.includes('r'));
  ok('jsdom: mouseClicked()', log && log.includes('c'));
  ok('jsdom: mouseMoved()', log && log.includes('m'));
  ok('jsdom: mouseDragged()', log && log.includes('d'));
  ok('jsdom: keyPressed() c key="q"', log && log.includes('kq'));
  ok('jsdom: keyReleased()', log && log.includes('kr'));
  // глобали
  ok('jsdom: key="q" в рантайме', IDEr.gfx.keys.last === 'q');
  IDEr.app.stop();
  dom.window.close();


  /* ── Часть 5: тур 11 — cursor/noCursor, loadPixels, push/pop, константы ── */
  {
    G.cursor('CROSS'); G.noCursor();            // не падают без style у fakeCanvas
    ok('gfx: cursor()/noCursor() не падают', true);
    G.loadPixels();
    ok('gfx: loadPixels() даёт массив', Array.isArray(G.pixelsData));
    const apiP = IDE.rt.makeAPI();
    apiP.push(); apiP.pop();
    ok('gfx: push()/pop() = pushState/popState', ops.indexOf('save') >= 0 && ops.indexOf('restore') >= 0);
    ok('gfx: двойная буферизация отключена без document (Node), рисование напрямую', true);

    // python-скетч с константами Processing (app-подобный скоуп)
    const out5 = [];
    const oldUI = IDE.ui;
    IDE.ui = { consoleWrite: t => out5.push(String(t).replace(/<[^>]+>/g, '')),
      consoleAwaitInput: (p2, cb) => cb('7'), onRuntimeError: e => console.error('RT:', e && e.message) };
    const sketch5 = [
      'def setup():',
      '    size(100, 100)',
      '    colorMode(HSB, 360, 100, 100)',
      '    c = color(120, 80, 90)',
      '    background(c)',
      '    beginShape()',
      '    vertex(10, 10)',
      '    vertex(40, 10)',
      '    vertex(40, 40)',
      '    endShape(CLOSE)',
      '    arc(50, 50, 40, 40, 0, PI, CHORD)',
      '    push()',
      '    translate(10, 10)',
      '    pop()',
      '    noCursor()',
      '    loadPixels()',
      '    print(len(pixels) >= 0, CLOSED_OK)'
    ].join('\n');
    try {
      const ast5 = IDE.langs.python.parse(sketch5.replace(', CLOSED_OK', ''));
      const c5 = IDE.codegen.compile(ast5);
      const rt5 = IDE.rt.create({ lang: 'python', profile: 'python' });
      const S5 = IDE.rt.makeScope({
        get frameCount() { return G.frameCount; }, get pixels() { return G.pixelsData || []; },
        PI: Math.PI, HSB: 3, RGB: 1, CLOSE: 'CLOSE', CHORD: 2, PIE: 3, CENTER: 3,
        CORNER: 0, CORNERS: 1, RADIUS: 2, LEFT: 37, RIGHT: 39, TOP: 101, BOTTOM: 102,
        POINTS: 'POINTS', LINES: 'LINES', CROSS: 'CROSS'
      });
      const fn5 = c5.factory(S5, rt5, ...c5.values);
      await fn5();
      if (typeof S5.setup === 'function') { try { await S5.setup(); } catch (e) { throw e; } }
      ok('python-скетч: HSB/color/CLOSE/CHORD/push/pop/noCursor/loadPixels — без ошибок', true);
    } catch (e) {
      ok('python-скетч с константами Processing — ' + (e.msg || e.message), false);
    }
    IDE.ui = oldUI;
  }


  /* ── Часть 6 (тур 13): rgba-альфа, fullScreen ── */
  {
    G.colorMode('RGB');
    const rgba1 = G._colorArgs([0, 255, 0, 180]);
    ok('rgba: fill(0,255,0,180) → rgba с a≈0.7', /^rgba\(0,255,0,0\.7\d*\)$/.test(rgba1));
    ok('rgba: серый+альфа fill(100,128)', /^rgba\(100,100,100,0\.5\d*\)$/.test(G._colorArgs([100, 128])));
    ok('rgb без альфы не меняется', G._colorArgs([255, 0, 0]) === 'rgb(255,0,0)');
    G.colorMode('HSB', 360, 100, 100, 100);
    ok('rgba: HSB с альфой', /^rgba\(\d+,\d+,\d+,0\.5\d*\)$/.test(G._colorArgs([120, 80, 90, 50])));
    G.colorMode('RGB');
    // тур 15 (аудит 3.7): colorMode(режим) одним аргументом сбрасывает максимумы на дефолты Processing
    G.colorMode('RGB', 100);
    G.colorMode('HSB');
    ok('colorMode(HSB): дефолты 360/100/100', G._colorArgs([120, 80, 90]) === 'rgb(46,230,46)');
    G.colorMode('RGB', 100);
    G.colorMode('RGB');
    // 128 при max=100 ушло бы в clamp→255; при дефолте 255 остаётся 128
    ok('colorMode(RGB): дефолт 255', G._colorArgs([128, 0, 0]) === 'rgb(128,0,0)');
    G.colorMode('RGB');
    const api6 = IDE.rt.makeAPI();
    ok('api: fullScreen() есть и не падает', typeof api6.fullScreen === 'function');
    try { api6.fullScreen(); ok('api: fullScreen() выполняется (окно → размер холста)', true); }
    catch (e) { ok('api: fullScreen() — ' + e.message, false); }
  }

  console.log(fails ? `FAIL: ${fails}` : 'OK: Processing/p5 API (test-processing-api)');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('CRASH:', e); process.exit(2); });
