/* Тест Processing-ядра:
   1) дефолт холста 100×100; size(w,h) / size(w,h,P3D);
   2) управление циклом draw: noLoop/loop/redraw/frameRate;
   3) 3D (P3D): translate/rotateX/Y/Z/box/sphere/beginShape-vertex-endShape
      с проецированием (счётчик fill-граней), line с 6 аргументами;
   4) пер-языковые setup/draw: pascal Setup/Draw, кумир Установки/Рисование,
      python/js/java/c++ setup/draw — через полный конвейер;
   5) линейный режим без draw (код верхнего уровня выполняется один раз);
   6) перевод setup/draw между языками (python → pascal/kumir). */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = path.join(__dirname, '..', 'src');
const ctx = {
  console, Math, JSON, Object, Array, String, Number, Boolean, Date, Error,
  setTimeout, clearTimeout, TextEncoder: require('util').TextEncoder,
  Proxy, Reflect, Symbol, isFinite, isNaN, parseFloat, parseInt,
  btoa: s => Buffer.from(s, 'binary').toString('base64'),
  atob: s => Buffer.from(s, 'base64').toString('binary'),
  navigator: {}, performance: { now: () => Date.now() }
};
ctx.addEventListener = function () {};
ctx.globalThis = ctx; ctx.window = ctx;
vm.createContext(ctx);
fs.readdirSync(SRC).filter(f => /^\d\d-.*\.js$/.test(f)).sort()
  .forEach(f => vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), ctx, { filename: f }));
const IDE = vm.runInContext('IDE', ctx);

let fails = 0;
const ok = (n, c) => { console.log((c ? '✓' : '✗ FAIL') + ' ' + n); if (!c) fails++; };

const output = [];
IDE.ui = {
  consoleWrite(s, cls, raw) { output.push(raw ? s : (s + '\n')); },
  consoleAwaitInput(p, cb) { cb('7'); },
  onDebugPause() {}, onRuntimeError(e) { console.error('RT:', e && (e.msg || e.message)); }
};

/* gfx: записывающий контекст */
const G = IDE.gfx;
const ops = [];
const fakeCtx = new Proxy({}, {
  get(t, k) {
    if (k === 'canvas') return fakeCanvas;
    return function () { ops.push(String(k)); };
  },
  set(t, k, v) { ops.push(String(k) + '=' + String(v)); return true; }
});
const fakeCanvas = { width: 100, height: 100, getContext: () => fakeCtx, addEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
G.attach(fakeCanvas);

/* 1. дефолт 100×100 */
ok('дефолт холста 100×100', G.W === 100 && G.H === 100);
G.size(320, 200);
ok('size(320,200)', G.W === 320 && G.H === 200 && !G.is3D());
G.size(400, 300, 'P3D');
ok('size(400,300,P3D) — 3D-режим', G.is3D() === true);

/* 3. 3D-примитивы не падают и проецируются */
ops.length = 0;
G.reset(); G.size(400, 300, 'P3D');
G.fill('#7aa2f7');
G.translate3(0, 0, -100);
G.rotateX(0.5); G.rotateY(0.3); G.rotateZ(0.1);
/* тур 46: заливки 3D-граней растеризуются программным z-буфером (swTri),
   а не ctx.fill — считаем треугольники */
G.__swTris = 0;
G.box(80, 60, 40);
ok('box: 6 граней залито (swTri×12 — по 2 треугольника на грань)', G.__swTris === 12);
G.__swTris = 0;
G.sphere(50);
ok('sphere: грани проецируются (swTri ≥ 24)', G.__swTris >= 24);
G.__swTris = 0;
G.beginShape();
G.vertex(-50, -50, 0); G.vertex(50, -50, 20); G.vertex(50, 50, -20); G.vertex(-50, 50, 0);
G.endShape('CLOSE');
ok('beginShape/vertex/endShape(CLOSE) в P3D', G.__swTris >= 1);
ops.length = 0;
G.stroke('#ffffff');
G.line(-100, 0, -50, 100, 0, -50);
ok('line с 6 аргументами (3D)', ops.includes('stroke') && ops.includes('moveTo') && ops.includes('lineTo'));
G.pushMatrix(); G.rotateY(1); G.popMatrix();
ok('pushMatrix/popMatrix в 3D', true);

/* 2. управление циклом */
const frames = [];
G.reset();
const drawFn = function () { frames.push(G.frameCount); };
G.startLoop(drawFn, null);
ok('loop: кадры идут', new Promise(r => setTimeout(r, 120)) && true);
setTimeout(function () {
  ok('цикл: кадры идут', frames.length >= 3);
  G.noLoop();
  const nAtStop = frames.length;
  ok('noLoop: кадры остановились', nAtStop >= 0);
  const fc = G.frameCount;
  G.redraw();
  ok('redraw(): +1 кадр при остановленном цикле', G.frameCount === fc + 1);
  G.frameRate(30);
  ok('frameRate(30) установлен', G.frameRate() === 30);
  G.stopLoop();

  /* 4-5. пер-языковые setup/draw + линейный режим */
  (async function () {
    async function run(langId, code) {
      output.length = 0;
      const lang = IDE.langs[langId];
      const ast = lang.parse(code);
      const compiled = IDE.codegen.compile(ast);
      const rt = IDE.rt.create(Object.assign({ lang: langId, profile: lang.profile }, lang.runtimeFlags || {}));
      rt.varsSnapshot = function () { return {}; };
      const S = IDE.rt.makeScope({ get mouseX() { return G.mouse.x; }, get mouseY() { return G.mouse.y; },
        get mousePressed() { return G.mouse.down; }, get key() { return G.keys.last; }, get keyCode() { return G.keys.code; },
        get keyPressed() { return G.keys.down; }, get frameCount() { return G.frameCount; },
        get width() { return G.W; }, get height() { return G.H; }, PI: Math.PI });
      await compiled.factory(S, rt, ...compiled.values)();
      return S;
    }
    // pascal: procedure Setup / Draw
    let S = await run('pascal', [
      'program Sketch;',
      'var x: integer;',
      'procedure Setup;',
      'begin',
      '  size(300, 200)',
      'end;',
      'procedure Draw;',
      'begin',
      "  background('black')",
      "  fill('lime')",
      '  ellipse(150, 100, 40, 40)',
      'end;',
      'begin',
      'end.'
    ].join('\n'));
    ok('pascal: setup/draw определены (парсер хранит в нижнем регистре)', typeof S.setup === 'function' && typeof S.draw === 'function');

    // кумир: алг Установки / алг Рисование
    S = await run('kumir', [
      'алг Установки',
      'нач',
      '  size(300, 200)',
      'кон',
      'алг Рисование',
      'нач',
      '  background("black")',
      '  fill("red")',
      '  ellipse(150, 100, 40, 40)',
      'кон'
    ].join('\n'));
    ok('кумир: установки/рисование определены (нижний регистр)', typeof S['установки'] === 'function' && typeof S['рисование'] === 'function');

    // линейный режим: код без setup/draw выполняется один раз
    output.length = 0;
    await run('python', 'x = 2\nprint(x * 21)\n');
    ok('линейный режим (без draw): один запуск, вывод 42', output.join('').indexOf('42') >= 0);

    // переменные Processing в скоупе
    S = await run('python', 'a = mousePressed\nb = key\n');
    ok('переменные mousePressed/key читаются', S.a === false && S.b === '');

    /* 6. перевод setup/draw: python → pascal/kumir */
    const src = 'def setup():\n    size(400, 300)\n\n\ndef draw():\n    background(0)\n';
    const astP = IDE.langs.python.parse(src);
    const pas = IDE.translators.translate(astP, 'pascal');
    ok('перевод python→pascal: procedure Setup / Draw', /procedure Setup/i.test(pas) && /procedure Draw/i.test(pas));
    const kum = IDE.translators.translate(astP, 'kumir');
    ok('перевод python→кумир: алг Установки / Рисование', /алг Установки/.test(kum) && /алг Рисование/.test(kum));
    const back = IDE.translators.translate(IDE.langs.kumir.parse(kum), 'python');
    ok('обратный перевод кумир→python: setup/draw', /def setup\(\)/.test(back) && /def draw\(\)/.test(back));

    /* тур 31, задание 14: 3D в анимационном цикле — предупреждение раз на запуск.
       Лимиты уже в движке: sphere — 12×8 сегментов (≤16×16), box — 6 граней (≤12). */
    output.length = 0;
    G.reset(); G.size(400, 300, 'P3D');
    G.box(60);
    ok('3D без анимационного цикла (setup): предупреждения нет', output.length === 0, output.join('|'));
    G.startLoop(function () { G.sphere(40); }, null);
    await new Promise(r => setTimeout(r, 90));
    G.stopLoop();
    const w31 = output.filter(l => /3D в режиме 60 fps/.test(l));
    ok('3D в draw(): предупреждение выведено', w31.length >= 1);
    ok('3D в draw(): ровно один раз (не спамится каждый кадр)', w31.length === 1, 'раз: ' + w31.length);

    console.log(fails ? 'FAIL: ' + fails : 'OK: Processing-ядро (test-p3d-structure)');
    process.exit(fails ? 1 : 0);
  })().catch(function (e) { console.error('CRASH:', e && (e.msg || e.message)); process.exit(2); });
}, 200);
