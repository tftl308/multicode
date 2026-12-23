/* Тур 48: скорость esfera и переводы всех языков в JS.
   1) Батчинг штрихов P3D: 1000 последовательных line() одного стиля →
      ОДИН ctx.stroke (было 1000 — чересстрочность и тормоза старых браузеров).
   2) Быстрый save/restore скоупа (kill-list): семантика тура 27 сохранена —
      мутация глобала функцией C-стиля, объявленные локалы затеняют глобал
      и восстанавливаются, точки входа держат новые имена.
   3) Переводы isFuncRet: pascal/kumir → python/js печатают результат функции.
   4) mulRep: python «[0]*5» → корректный JS-массив. */
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ FAIL ' + name + (extra !== undefined ? ' (' + extra + ')' : '')); }
}

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const vc = new VirtualConsole();
['error', 'jsdomError'].forEach(k => vc.on(k, () => {}));
vc.on('log', () => {}); vc.on('warn', () => {});

const strokeCalls = [];
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole: vc,
  beforeParse: function (w) {
    w.HTMLCanvasElement.prototype.getContext = function () {
      var self2 = this;
      var n = function () {};
      var c = { canvas: self2, measureText: function () { return { width: 10 }; },
        getImageData: function (x, y, wd, h) { return { data: new Uint8ClampedArray(wd * h * 4), width: wd, height: h }; },
        createImageData: function (wd, h) { return { data: new Uint8ClampedArray(wd * h * 4), width: wd, height: h }; },
        putImageData: function () {}, isPointInPath: function () { return false; },
        drawImage: function () {},
        stroke: function () { strokeCalls.push(1); },
        beginPath: n, moveTo: n, lineTo: n, save: n, restore: n,
        translate: n, rotate: n, scale: n, transform: n, setTransform: n,
        closePath: n, arc: n, arcTo: n, ellipse: n, rect: n, quadraticCurveTo: n,
        bezierCurveTo: n, fill: n, clip: n, fillRect: n, strokeRect: n, clearRect: n,
        fillText: n, strokeText: n, setLineDash: n };
      return c;
    };
    w.HTMLCanvasElement.prototype.toDataURL = function () { return 'data:image/png;base64,AAAA'; };
  } });
const w = dom.window;

(async () => {
  await new Promise(function (resolve) {
    const t0 = Date.now();
    (function boot() {
      if (w.IDE && w.IDE.editor && w.IDE.editor.ta) return resolve();
      if (Date.now() - t0 > 20000) { console.log('ТАЙМАУТ загрузки'); process.exit(2); }
      setTimeout(boot, 150);
    })();
  });
  const IDE = w.IDE;

  /* ── 1. Батчинг штрихов ── */
  console.log('── Тур 48: батчинг штрихов P3D ──');
  IDE.app.setLanguage('java');
  IDE.editor.setText(
    'float[] xs = new float[500];\n' +
    'void setup() { size(300, 300, P3D); for (int i = 0; i < 500; i++) xs[i] = i; }\n' +
    'void draw() {\n' +
    '  background(0); stroke(200); strokeWeight(1);\n' +
    '  for (int i = 0; i < 500; i++) line(xs[i] % 300, 0, xs[i] % 300, 299);\n' +
    '}\n');
  IDE.app.run();
  await new Promise(r => setTimeout(r, 900));
  IDE.app.stop();
  // батчинг: на КАЖДЫЙ кадр — не более 2 ctx.stroke (500 line() склеены)
  const perFrame = strokeCalls.length / Math.max(1, IDE.gfx.frameCount);
  ok(strokeCalls.length >= 1 && perFrame <= 2, '500 line() одного стиля → ≤2 ctx.stroke на кадр',
    'stroke=' + strokeCalls.length + ' кадров=' + IDE.gfx.frameCount + ' (' + perFrame.toFixed(2) + '/кадр)');

  /* ── 2. Семантика быстрого save/restore ── */
  console.log('── Тур 48: семантика скоупа (kill-list) ──');
  const runJS = async function (code) {
    IDE.app.setLanguage('javascript');
    IDE.editor.setText(code);
    IDE.app.run();
    await new Promise(r => setTimeout(r, 250));
    const out = w.document.getElementById('consoleOut').textContent;
    IDE.app.stop();
    return out;
  };
  const lastNum = function (s) { var m = s.match(/(\d+)\s*$/); return m ? m[1] : '?'; };
  let out = await runJS('var g = 1;\nfunction foo() { g = 2; }\nfoo(); console.log(g);');
  ok(lastNum(out) === '2', 'функция мутирует существующий глобал (g=2)', JSON.stringify(out));
  out = await runJS('var g = 1;\nfunction foo() { var g = 2; }\nfoo(); console.log(g);');
  ok(lastNum(out) === '1', 'var-локал затеняет глобал и восстанавливается (g=1)', JSON.stringify(out));
  out = await runJS('function setup() { var x = 41; x = x + 1; }\nfunction draw() { console.log(x); noLoop(); }\n');
  ok(/42/.test(out), 'точка входа держит локалы (school-модель)', JSON.stringify(out));
  await runJS('function setup() { noLoop(); }');

  /* ── 3+4. Переводы (через vm-harness src/, без браузера) ── */
  console.log('── Тур 48: переводы isFuncRet / mulRep ──');
  const vm = require('vm');
  const SRC = path.join(__dirname, '..', 'src');
  const ctx2 = { console: { log: function () {} }, Math, JSON, Promise, Object, Array, String, Number, Boolean, Date, Error,
    setTimeout, clearTimeout, Proxy, Reflect, Symbol, isFinite, isNaN, parseFloat, parseInt,
    btoa: s => Buffer.from(s, 'binary').toString('base64'),
    atob: s => Buffer.from(s, 'base64').toString('binary'),
    navigator: {}, performance: { now: () => Date.now() },
    addEventListener: function () {}, removeEventListener: function () {} };
  ctx2.globalThis = ctx2;
  vm.createContext(ctx2);
  fs.readdirSync(SRC).filter(f => /^\d\d-.*\.js$/.test(f)).sort().forEach(f => vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), ctx2, { filename: f }));
  const output2 = [];
  ctx2.IDE.ui = {
    consoleWrite(s, cls, raw) { output2.push(raw ? s : (s + '\n')); },
    consoleAwaitInput(prompt, cb) { cb('7'); },
    onRuntimeError() {}
  };
  const run2 = async function (langId, code) {
    output2.length = 0;
    const lang = ctx2.IDE.langs[langId];
    const compiled = ctx2.IDE.codegen.compile(lang.parse(code));
    const rt = ctx2.IDE.rt.create({ lang: langId, profile: lang.profile, ...(lang.runtimeFlags || {}) });
    const S = ctx2.IDE.rt.makeScope({ frameCount: 0, PI: Math.PI, width: 640, height: 480 });
    const f = compiled.factory(S, rt, ...compiled.values);
    await f();
    return output2.join('');
  };
  // pascal: f := … — return
  let js = ctx2.IDE.translators.translate(ctx2.IDE.langs.pascal.parse(
    'function f(n: integer): integer;\nbegin\n  if n <= 1 then f := 1 else f := n * f(n - 1);\nend;\nbegin\n  writeln(f(3) + f(2));\nend.'), 'javascript');
  ok((await run2('javascript', js)) === '8\n', 'pascal→js: результат функции печатается («8»)');
  // kumir: знач := … — return
  js = ctx2.IDE.translators.translate(ctx2.IDE.langs.kumir.parse(
    'алг цел F(цел n)\nнач\n  если n <= 1\n    то знач := 1\n    иначе знач := n * F(n - 1)\n  все\nкон\nалг\nнач\n  вывод F(3), нс\nкон'), 'javascript');
  ok((await run2('javascript', js)) === '6\n', 'kumir→js: знач → return («6»)');
  // pascal-программа без функций: ни одного top-level return
  js = ctx2.IDE.translators.translate(ctx2.IDE.langs.pascal.parse(
    'var s: integer;\nbegin\n  s := 5;\n  writeln(s + 1);\nend.'), 'python');
  ok(!/^\s*return/m.test(js) && (await run2('python', js)) === '6\n', 'pascal→python без функций: без return, вывод «6»');
  // python [0]*5 → JS-массив
  js = ctx2.IDE.translators.translate(ctx2.IDE.langs.python.parse('a = [0]*5\nprint(len(a))'), 'javascript');
  ok((await run2('javascript', js)) === '5\n', 'python→js: [0]*5 — массив длины 5');

  console.log(fail ? '✗ ПРОВАЛЕНО: ' + fail : '═ Тур 48: все проверки пройдены ═');
  process.exit(fail ? 1 : 0);
})();
