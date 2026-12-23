/* Тест режима совместимости (старые браузеры без async/await/Promise):
   1) кодеген с opts.legacy:true не содержит async/await вне строк;
   2) фабрика полностью синхронна и работает в контексте БЕЗ Promise;
   3) строковые литералы с 'await 123'/'async function' не искажаются;
   4) input() в legacy через window.prompt (подставляем g.prompt);
   5) DEFAULT_PY (классы, методы, docstring) исполняется синхронно,
      setup/draw callable, шарики двигаются. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = path.join(__dirname, '..', 'src');

// Контекст БЕЗ Promise/async-хелперов (эмулируем IE11-окружение)
const ctx = {
  console, Math, JSON, Object, Array, String, Number, Boolean, Date, Error,
  setTimeout, clearTimeout, Proxy, Reflect, isFinite, isNaN, parseFloat, parseInt,
  btoa: s => Buffer.from(s, 'binary').toString('base64'),
  atob: s => Buffer.from(s, 'base64').toString('binary'),
  navigator: {}, performance: { now: () => Date.now() },
  // НЕТ Promise — ключевое условие legacy-режима
};
ctx.globalThis = ctx; ctx.window = ctx;
ctx.prompt = function (p) { return '7'; }; // «диалог» старого браузера
vm.createContext(ctx);
// Promise в контексте восстановит полифилл 00-boot — как в IE11; async/await нет → legacy
const files = fs.readdirSync(SRC).filter(f => /^\d\d-.*\.js$/.test(f)).sort();
files.forEach(f => vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), ctx, { filename: f }));
const IDE = vm.runInContext('IDE', ctx);

const output = [];
IDE.ui = {
  consoleWrite(s, cls, raw) { output.push(raw ? s : (s + '\n')); },
  consoleAwaitInput(prompt, cb) { cb('7'); },
  onDebugPause() {}, onRuntimeError(e) { console.error('RT error:', e && (e.msg || e.message)); }
};

let fails = 0;
function check(name, cond) {
  console.log((cond ? '✓' : '✗ FAIL') + ' ' + name);
  if (!cond) fails++;
}

/* --- 1. legacyify вырезает async/await вне строк --- */
const py = IDE.langs.python;
const compiled = IDE.codegen.compile(py.parse(
  "s = 0\nfor i in range(1, 6):\n    s = s + i\nprint(s)\nprint('await 123 and async function')\nx = input('Введите число')\nprint(x * 2)\n"), { legacy: true });
check('compiled.legacy выставлен', compiled.legacy === true);
// вне строковых литералов не должно остаться async/await: проверим сканером
function outsideStringsHas(src, word) {
  // конечный автомат: вне строковых литералов ищем слово с границами
  let inS = null, buf = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inS) { if (c === '\\') { i++; continue; } if (c === inS) inS = null; continue; }
    if (c === "'" || c === '"') { inS = c; buf = ''; continue; }
    if (/[A-Za-z0-9_$]/.test(c)) buf += c;
    else {
      if (buf === word) return true;
      buf = '';
    }
  }
  return buf === word;
}
check('src без async вне строк', !outsideStringsHas(compiled.src, 'async'));
check('src без await вне строк', !outsideStringsHas(compiled.src, 'await'));

/* --- 2-4. синхронное выполнение в контексте без Promise --- */
const rt = IDE.rt.create({ lang: 'python', profile: 'python', noPromise: true });
check('rt.noPromise выставлен', rt.noPromise === true);
const S = IDE.rt.makeScope({ mouseX: 0, mouseY: 0, mouseDown: false, keyPressed: '', frameCount: 0, PI: Math.PI, width: 640, height: 480 });
const fn = compiled.factory(S, rt, ...compiled.values);
const r = fn(); // sync: не должно упасть и не должно вернуть Promise
check('вызов синхронен (не Promise)', typeof r !== 'object' || r === null);
check('вывод: сумма 15', output.join('').indexOf('15\n') >= 0);
check('строка с await/async не искажена', output.join('').indexOf('await 123 and async function') >= 0);
check('input через prompt(): 7*2=14', output.join('').indexOf('14') >= 0);

/* --- 5. DEFAULT_PY (ООП) в legacy --- */
const appSrc = fs.readFileSync(path.join(SRC, '19-app.js'), 'utf8');
const m = appSrc.match(/var DEFAULT_PY = (\[[\s\S]*?\])\.join/);
const code = eval(m[1]).join('\n');
const G = IDE.gfx; G.W = 640; G.H = 480;
for (const k of Object.getOwnPropertyNames(Object.getPrototypeOf(G)))
  if (typeof G[k] === 'function' && k !== 'constructor') G[k] = function () {};
for (const k of Object.getOwnPropertyNames(G))
  if (typeof G[k] === 'function') G[k] = function () {};
const compiled2 = IDE.codegen.compile(py.parse(code), { legacy: true });
const rt2 = IDE.rt.create({ lang: 'python', profile: 'python', noPromise: true });
const S2 = IDE.rt.makeScope({ get width() { return 640; }, get height() { return 480; }, PI: Math.PI });
const fn2 = compiled2.factory(S2, rt2, ...compiled2.values);
fn2();
check('DEFAULT_PY: класс и функции на месте', 'Ball' in S2 && 'setup' in S2 && 'draw' in S2);
S2.setup();
const x0 = S2.red.x;
for (let i = 0; i < 120; i++) S2.draw();
check('DEFAULT_PY legacy: шарики двигаются', Math.abs(S2.red.x - x0) > 20);

/* --- 6. стоп: rt.stop() + stmt кидает StopSignal в sync-режиме --- */
let stopped = false;
try { rt2.stop(); rt2.stmt(1); } catch (e) { stopped = (e && e.stopSignal) || /stop/i.test(String(e && e.msg || e)); }
check('stmt после stop кидает StopSignal', stopped);

console.log(fails ? `FAIL: ${fails}` : 'OK: legacy-режим работает (test-legacy-mode)');
process.exit(fails ? 1 : 0);
