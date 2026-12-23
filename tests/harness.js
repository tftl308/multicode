/* Тестовый стенд: загружает исходники модулей и проверяет конвейер язык→AST→JS→вывод */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = path.join(__dirname, '..', 'src');

const ctx = {
  console, Math, JSON, Promise, Object, Array, String, Number, Boolean, Date, Error,
  setTimeout, clearTimeout, TextEncoder: require('util').TextEncoder,
  Proxy, Reflect, Symbol, isFinite, isNaN, parseFloat, parseInt,
  btoa: s => Buffer.from(s, 'binary').toString('base64'),
  atob: s => Buffer.from(s, 'base64').toString('binary'),
  navigator: {}, performance: { now: () => Date.now() },
  addEventListener: function () {}, removeEventListener: function () {},
  innerWidth: 1280, innerHeight: 800,
};
ctx.globalThis = ctx;
vm.createContext(ctx);

function load(f) {
  vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), ctx, { filename: f });
}
// Загружаем все модули (порядок важен)
const files = fs.readdirSync(SRC).filter(f => /^\d\d-.*\.js$/.test(f)).sort();
files.forEach(load);
ctx.IDE = vm.runInContext('IDE', ctx);
// стаб-canvas: рисование no-op (в браузере настоящий canvas подключается attach'ем)
if (ctx.IDE.gfx && ctx.IDE.gfx.attach) {
  ctx.IDE.gfx.attach({ getContext: function () { return null; }, width: 640, height: 480,
    addEventListener: function () {}, style: {} });
}

// --- Заглушки UI ---
const output = [];
ctx.IDE.ui = {
  consoleWrite(s, cls, raw) { output.push(raw ? s : (s + '\n')); },
  consoleAwaitInput(prompt, cb) { cb('7'); },
  onDebugPause() {}, onRuntimeError(e) { console.error('RT error:', e); }
};

async function runLang(langId, code) {
  output.length = 0;
  const lang = ctx.IDE.langs[langId];
  const ast = lang.parse(code);
  const compiled = ctx.IDE.codegen.compile(ast);
  const rt = ctx.IDE.rt.create({ lang: langId, profile: lang.profile, ...(lang.runtimeFlags || {}) });
  rt.varsSnapshot = () => ctx.__lastVars;
  const S = ctx.IDE.rt.makeScope({ mouseX: 0, mouseY: 0,
    mouseDown: false, mousePressed: false, mouseIsPressed: false, mouseButton: 0,
    keyPressed: false, keyIsPressed: false, key: '', keyCode: 0,
    frameCount: 0, PI: Math.PI, E: Math.E, width: 640, height: 480,
    /* тур 50: константы как в реальном скоупе приложения (19-app.js) —
       примеры используют P3D/TWO_PI/LINES (esfera) */
    TAU: Math.PI * 2, TWO_PI: Math.PI * 2, HALF_PI: Math.PI / 2, QUARTER_PI: Math.PI / 4,
    LEFT: 37, RIGHT: 39, CENTER: 3, UP: 38, DOWN: 40,
    RGB: 1, HSB: 3, CORNER: 0, CORNERS: 1, RADIUS: 2,
    TOP: 101, BOTTOM: 102, BASELINE: 0, OPEN: 1, CHORD: 2, PIE: 3,
    POINTS: 'POINTS', LINES: 'LINES', CLOSE: 'CLOSE',
    ENTER: 10, SPACE: 32, TAB: 9, ESC: 27, BACKSPACE: 8,
    ALT: 18, CONTROL: 17, SHIFT: 16,
    P2D: 'P2D', P3D: 'P3D' });
  const f = compiled.factory(S, rt, ...compiled.values);
  await f();
  // скетч-подобные точки входа (кумир: «Установки»/«Рисование», прочие: setup)
  for (const nm of ['установки', 'setup']) {
    let fn2 = null;
    try { if (typeof S[nm] === 'function') fn2 = S[nm]; } catch (e) {}
    if (fn2) { await fn2(); break; }
  }
  // захват переменных
  ctx.__lastVars = {};
  for (const k of Object.keys(S)) { try { ctx.__lastVars[k] = S[k]; } catch (e) {} }
  return output.join('');
}
ctx.runLang = runLang;
module.exports = { ctx, load, runLang, output };
