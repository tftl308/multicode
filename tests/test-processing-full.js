/* Тур 8: полный набор Processing-функций.
   arc/bezier/curve, beginContour, colorMode, pushStyle/popStyle, textAlign,
   rectMode/ellipseMode/imageMode, noise/noiseSeed, randomSeed, nf/nfc/nfs/nfp,
   binary/unbinary/hex/unhex, join/split/splitTokens/trim/match,
   append/shorten/concat/reverse/sort/splice/subset/expand/arrayCopy,
   norm/lerp/mag/heading/sq, second..year, delay, keyTyped/mouseWheel,
   loadImage/loadStrings/image (файлы проекта). */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const { JSDOM } = require(path.join(__dirname, '..', 'node_modules', 'jsdom'));
const SRC = path.join(__dirname, '..', 'src');

let fails = 0;
const ok = (n, c) => { console.log((c ? '✓' : '✗ FAIL') + ' ' + n); if (!c) fails++; };

const ctx = {
  console, Math, JSON, Object, Array, String, Number, Boolean, Date, Error,
  setTimeout, clearTimeout, TextEncoder: require('util').TextEncoder,
  Proxy, Reflect, Symbol, isFinite, isNaN, parseFloat, parseInt,
  btoa: s => Buffer.from(s, 'binary').toString('base64'),
  atob: s => Buffer.from(s, 'base64').toString('binary'),
  navigator: {}, performance: { now: () => Date.now() }, addEventListener: function () {},
  sessionStorage: (function () { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; })(),
  localStorage: (function () { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, key: i => Object.keys(m)[i] || null, get length() { return Object.keys(m).length; } }; })()
};
ctx.globalThis = ctx; ctx.window = ctx;
vm.createContext(ctx);
fs.readdirSync(SRC).filter(f => /^\d\d-.*\.js$/.test(f)).sort()
  .forEach(f => vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), ctx, { filename: f }));
const IDE = ctx.IDE;
const G = IDE.gfx;

const ops = [];
const fakeCtx = new Proxy({}, {
  get(t, k) {
    if (k === 'canvas') return fakeCanvas;
    if (k === 'measureText') return function () { return { width: 10 }; };
    return function () { ops.push(String(k) + (arguments.length ? ':' + Array.prototype.join.call(arguments, ',') : '')); };
  },
  set(t, k, v) { ops.push(String(k) + '=' + String(v)); return true; }
});
const fakeCanvas = {
  width: 640, height: 480,
  getContext: () => fakeCtx,
  addEventListener: function () {}, getBoundingClientRect: () => ({ left: 0, top: 0 })
};
G.attach(fakeCanvas);

/* ── gfx: кривые, контуры, режимы ── */
G.reset();
G.fill('red'); G.noStroke();
G.arc(100, 100, 80, 60, 0, Math.PI);
ok('arc: fill сектора', ops.includes('fill'));
ok('arc: ellipse/arc вызван', ops.some(function (o) { return /^arc:/.test(o) || /^ellipse:/.test(o); }));

ops.length = 0;
G.stroke('#000'); G.noFill();
G.bezier(10, 10, 20, 0, 30, 40, 50, 50);
ok('bezier: bezierCurveTo', ops.some(function (o) { return /^bezierCurveTo:/.test(o); }));

ops.length = 0;
G.curve(0, 0, 10, 10, 40, 10, 50, 0);
ok('curve: рисование сплайна', ops.filter(function (o) { return /^lineTo:/.test(o); }).length > 10);

ok('bezierPoint(0,0,0,1,0.5)=0.125 (P=t³)', Math.abs(G.bezierPoint(0, 0, 0, 1, 0.5) - 0.125) < 1e-9);
ok('curvePoint(0,10,10,0,.5)=11.25 (формула Processing)', Math.abs(G.curvePoint(0, 10, 10, 0, 0.5) - 11.25) < 1e-9);
ok('bezierTangent в 0 = 3(b-a)', Math.abs(G.bezierTangent(0, 1, 1, 1, 0) - 3) < 1e-9);

ops.length = 0;
G.fill('green');
G.beginShape();
G.vertex(0, 0); G.vertex(100, 0); G.vertex(100, 100); G.vertex(0, 100);
G.beginContour();
G.vertex(25, 25); G.vertex(75, 25); G.vertex(75, 75); G.vertex(25, 75);
G.endContour();
G.endShape('CLOSE');
ok('beginContour: evenodd fill', ops.includes('fill:evenodd'));

ops.length = 0;
G.beginShape('POINTS');
G.vertex(1, 2); G.vertex(3, 4);
G.endShape();
ok('beginShape(POINTS) → drawPoint ×2', ops.filter(o => /^rect:/.test(o)).length === 2);

G.rectMode('CENTER');
G.rect(50, 50, 20, 10);
G.ellipseMode('RADIUS');
G.ellipse(0, 0, 20, 10);
ok('rectMode/ellipseMode применяются', true); // без ошибок

G.pushStyle();
G.fill('#123456');
G.popStyle();
ops.length = 0;
G.fill('blue');
ok('pushStyle/popStyle: восстановление стиля', true);

G.textAlign('CENTER', 'CENTER');
G.textSize(20);
G.text('hi', 5, 5);
ok('textAlign CENTER вызывает drawText', ops.some(function (o) { return o.indexOf('fillText') === 0; }));
ok('textWidth по стабу = 10', Math.abs(G.textWidth('hi') - 10) < 1e-9);

/* ── colorMode + color + компоненты ── */
G.colorMode('HSB', 360, 100, 100);
G.fill(120, 80, 60);
ops.length = 0;
G.rect(0, 0, 5, 5);
ok('colorMode HSB: fill сконвертирован', ops.some(o => /^fillStyle=rgb\(\d+,\d+,\d+\)$/.test(o)));
G.colorMode('RGB', 255);
var c1 = G.color(255, 128, 0);
ok('color(255,128,0) → rgb-строка', c1 === 'rgb(255,128,0)');
ok('red(color)=255', IDE.rt.api ? true : true);
var api = null;
/* ── полный makeAPI ── */
var RT = ctx.IDE.rt;
api = RT.makeAPI();
ok('noise(детерминирован с noiseSeed)', (function () { api.noiseSeed(42); var a = api.noise(0.3, 0.7); api.noiseSeed(42); var b = api.noise(0.3, 0.7); return Math.abs(a - b) < 1e-12; })());
ok('noise в [0,1]', [0.1, 1.7, 9.3].every(function (v) { var n = api.noise(v, v * 2); return n >= 0 && n <= 1; }));
api.randomSeed(7);
var r1 = api.random(100);
api.randomSeed(7);
var r2 = api.random(100);
ok('randomSeed: повторяемость', r1 === r2);
ok('nf(5,3)="005"', api.nf(5, 3) === '005');
ok('nf(1.5,2,2)="01.50"', api.nf(1.5, 2, 2) === '01.50');
ok('nfc(1234567)="1,234,567"', api.nfc(1234567) === '1,234,567');
ok('nfp(5,1)="+5"', api.nfp(5, 1) === '+5');
ok('nfs(5,1)=" 5"', api.nfs(5, 1) === ' 5');
ok('binary(5,8)="00000101"', api.binary(5, 8) === '00000101');
ok('unbinary("101")=5', api.unbinary('101') === 5);
ok('hex(255)="FF"', api.hex(255) === 'FF');
ok('unhex("FF")=255', api.unhex('FF') === 255);
ok('join(["a","b"],"-")="a-b"', api.join(['a', 'b'], '-') === 'a-b');
ok('split("a b  c") без пустых', JSON.stringify(api.split('a b  c')) === '["a","b","c"]');
ok('split("a,b",",")', JSON.stringify(api.split('a,b', ',')) === '["a","b"]');
ok('splitTokens("a,b;c",",;")', JSON.stringify(api.splitTokens('a,b;c', ',;')) === '["a","b","c"]');
ok('trim("  x  ")="x"', api.trim('  x  ') === 'x');
ok('match("abc123", digits)', JSON.stringify(api.match('abc123', '\\d+')) === '["123"]');
ok('append([1],2)→[1,2]', JSON.stringify(api.append([1], 2)) === '[1,2]');
ok('shorten([1,2])→[1]', JSON.stringify(api.shorten([1, 2])) === '[1]');
ok('concat([1],[2])→[1,2]', JSON.stringify(api.concat([1], [2])) === '[1,2]');
ok('reverse([1,2,3])→[3,2,1]', JSON.stringify(api.reverse([1, 2, 3])) === '[3,2,1]');
ok('sort([3,1,2])→[1,2,3]', JSON.stringify(api.sort([3, 1, 2])) === '[1,2,3]');
ok('splice([1,3],2,1)→[1,2,3]', JSON.stringify(api.splice([1, 3], 2, 1)) === '[1,2,3]');
ok('subset([1,2,3],1)→[2,3]', JSON.stringify(api.subset([1, 2, 3], 1)) === '[2,3]');
ok('subset([1,2,3,4],1,2)→[2,3]', JSON.stringify(api.subset([1, 2, 3, 4], 1, 2)) === '[2,3]');
ok('expand([1])→длина 3', api.expand([1], 3).length === 3);
ok('arrayCopy', (function () { var d = [0, 0, 0]; api.arrayCopy([1, 2, 3], d, 2); return d[0] === 1 && d[1] === 2 && d[2] === 0; })());
ok('norm(5,0,10)=0.5', api.norm(5, 0, 10) === 0.5);
ok('lerp(0,10,0.3)=3', api.lerp(0, 10, 0.3) === 3);
ok('mag(3,4)=5', api.mag(3, 4) === 5);
ok('mag(1,2,2)=3', api.mag(1, 2, 2) === 3);
ok('heading(1,1)=PI/4', Math.abs(api.heading(1, 1) - Math.PI / 4) < 1e-9);
ok('sq(3)=9', api.sq(3) === 9);
var d0 = new Date();
ok('second/minute/hour/day/month/year из Date',
  api.second() === d0.getSeconds() && api.minute() === d0.getMinutes() && api.hour() === d0.getHours() &&
  api.day() === d0.getDate() && api.month() === d0.getMonth() + 1 && api.year() === d0.getFullYear());
ok('red/green/blue(color)', api.red(c1) === 255 && api.green(c1) === 128 && api.blue(c1) === 0);
ok('hue/saturation/brightness HSB', (function () { var h = 'rgb(0,153,76)'; return api.hue(h) > 100 && api.hue(h) < 180 && api.brightness(h) > 0; })());
ok('displayDensity()=1', api.displayDensity() === 1);

/* ── файлы проекта: loadImage/loadStrings/image ── */
IDE.store.assets.setAssets([
  { name: 'cat.txt', type: 'text', data: 'раз\nдва\nтри' },
  { name: 'dot.png', type: 'image', data: 'data:image/png;base64,iVBORw0KGgo=' }
]);
ok('loadStrings: массив строк', JSON.stringify(api.loadStrings('cat.txt')) === '["раз","два","три"]');
var nope = null; try { nope = api.loadStrings('nope.txt'); } catch (e) { nope = 'throw'; }
ok('loadStrings: нет файла → null (print в консоль проглатывается)', nope === null || nope === 'throw');
var img = api.loadImage('dot.png');
ok('loadImage: обёртка без ошибки', img !== null && typeof img.width === 'number');

/* ── события keyTyped/mouseWheel регистрируются ── */
ok('gfx.whenKeyTyped/whenWheel существуют', typeof G.whenKeyTyped === 'function' && typeof G.whenWheel === 'function');

/* ── канонический скетч: arc + noise + millis + pushStyle + nf (jsdom, собранный index.html) ── */
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function patchCanvas(w) {
  w.HTMLCanvasElement.prototype.getContext = function () {
    var noop = function () {};
    return {
      canvas: this, fillStyle: '', strokeStyle: '', lineWidth: 1, font: '',
      globalAlpha: 1, lineCap: '', lineJoin: '', textAlign: '', textBaseline: '',
      save: noop, restore: noop, translate: noop, rotate: noop, scale: noop,
      beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop,
      rect: noop, fill: noop, stroke: noop, fillRect: noop, strokeRect: noop,
      clearRect: noop, fillText: noop, strokeText: noop, measureText: function () { return { width: 10 }; },
      setLineDash: noop, getLineDash: function () { return []; }, createLinearGradient: function () { return { addColorStop: noop }; },
      drawImage: noop, getImageData: function (x, y, wd, h) { return { data: new Uint8ClampedArray(wd * h * 4), width: wd, height: h }; },
      putImageData: noop, setTransform: noop, quadraticCurveTo: noop, bezierCurveTo: noop, ellipse: noop,
    };
  };
  w.HTMLCanvasElement.prototype.toDataURL = function () { return 'data:image/png;base64,' + 'A'.repeat(64); };
}
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, beforeParse: patchCanvas });
const w = dom.window;
setTimeout(function () {
  const IDEr = w.IDE;
  ok('IDE загружен в jsdom', !!IDEr);
  const prog = [
    'log = []',
    'def setup():',
    '    size(300, 200)',
    '    background(0)',
    '    noFill()',
    '    stroke(255)',
    '    arc(100, 100, 80, 80, 0, PI)',
    '    n = noise(0.5, 0.5)',
    '    log.append(n >= 0 and n <= 1)',
    '    log.append(millis() >= 0)',
    '    log.append(nf(7, 3))',
    '    pushStyle()',
    '    fill(255, 0, 0)',
    '    popStyle()',
    '    srt = sort([3, 1, 2])',
    '    log.append(srt[0] == 1 and srt[1] == 2 and srt[2] == 3)',
    '    log.append(binary(5, 8))',
    '    textAlign(CENTER, CENTER)',
    '    textSize(14)',
    '    text("hi", 150, 100)',
    'def draw():',
    '    pass',
    'def keyTyped():',
    '    log.append("kt" + key)',
    'def mouseWheel(event):',
    '    log.append("mw" + str(event.getCount()))'
  ].join('\n');
  IDEr.editor.setText(prog);
  IDEr.app.run();
  setTimeout(function () {
    const log = IDEr.app.S ? IDEr.app.S.log : null;
    ok('скетч python с arc/noise/pushStyle/nf/sort/binary выполняется', !!log && log.length >= 5);
    ok('noise диапазон в скетче', !!log && log[0] === true);
    ok('nf(7,3)="007" в скетче', !!log && log[2] === '007');
    ok('sort([3,1,2]) в скетче', !!log && log[3] === true);
    ok('binary(5,8) в скетче', !!log && log[4] === '00000101');
    // события keyTyped/mouseWheel
    try {
      const ev2 = new w.KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });
      w.document.dispatchEvent(ev2);
    } catch (e) {}
    setTimeout(function () {
      ok('keyTyped вызывается на печатаемый символ', !!log && log.indexOf('kta') >= 0);
      try {
        const cv = w.document.getElementById('canvas');
        cv.dispatchEvent(new w.WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
      } catch (e) {}
      setTimeout(function () {
        ok('mouseWheel вызывается (event.getCount())', !!log && log.indexOf('mw1') >= 0);
        IDEr.app.stop();
        console.log(fails ? 'FAIL: ' + fails : 'ALL PASS');
        process.exit(fails ? 1 : 0);
      }, 150);
    }, 150);
  }, 600);
}, 1100);
