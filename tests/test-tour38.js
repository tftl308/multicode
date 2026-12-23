/* Тур 38 — приёмочные проверки портированных багфиксов (по внешнему ревью платного ИИ).
 * 1) [список]*N — линейное заполнение (было квадратично);
 * 2) ZIP: текстовые файлы в UTF-8 (кириллица ломалась), бинарные ассеты — Uint8Array;
 * 3) PNG-экспорт: проверка альфы каждого пикселя, порог 255 (было — каждый 10-й, <250);
 * 4) невидимые символы редактора — замена только в тексте токена (не по всей HTML-строке);
 * 5) повторный экспорт автономного HTML — старый снапшот __MC_EXPORT__ удаляется,
 *    транзиентный UI (консоль/подсветка/гуттер/модалки/тосты) вычищается;
 * 6) гуттер — перерисовка только при изменении числа строк;
 * 7) предупреждение о нативном запуске JS — «не изолированная песочница» (было «зависит вкладку»).
 * Запуск: node tests/test-tour38.js (jsdom обязателен) */
'use strict';
var fs = require('fs');
var path = require('path');

let fails = 0, done = 0;
function ok(cond, name, extra) {
  done++;
  if (cond) console.log('  ✓ ' + name);
  else { fails++; console.log('  ✗ FAIL ' + name + (extra ? ' (' + extra + ')' : '')); }
}

/* ═══ Часть 1. Ядро без DOM: __pymul__ и makeZip (harness) ═══ */
(function part1() {
  console.log('── Часть 1: повтор списка и ZIP (ядро) ──');
  var vm = require('vm'), SRC = path.join(__dirname, '..', 'src');
  var ctx = {
    console: console, Math: Math, JSON: JSON, Promise: Promise, Object: Object, Array: Array,
    String: String, Number: Number, Boolean: Boolean, Date: Date, Error: Error,
    setTimeout: setTimeout, clearTimeout: clearTimeout, Proxy: Proxy, Reflect: Reflect,
    Symbol: Symbol, isFinite: isFinite, isNaN: isNaN, parseFloat: parseFloat, parseInt: parseInt,
    btoa: function (s) { return Buffer.from(s, 'binary').toString('base64'); },
    atob: function (s) { return Buffer.from(s, 'base64').toString('binary'); },
    navigator: {}, performance: { now: function () { return Date.now(); } },
    addEventListener: function () {}, removeEventListener: function () {},
    innerWidth: 1280, innerHeight: 800
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  fs.readdirSync(SRC).filter(function (f) { return /^\d\d-.*\.js$/.test(f); }).sort()
    .forEach(function (f) { vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), ctx, { filename: f }); });
  ctx.IDE = vm.runInContext('IDE', ctx);
  var IDE = ctx.IDE;

  // 1) повтор списка — корректность и линейность
  var pyMul = IDE.rt.makeAPI().__pymul__;
  var r1 = pyMul([1, 2], 3);
  ok(JSON.stringify(r1) === '[1,2,1,2,1,2]', '[1,2]*3 → [1,2,1,2,1,2]', JSON.stringify(r1));
  var r2 = pyMul(3, [7]);
  ok(JSON.stringify(r2) === '[7,7,7]', '3*[7] → [7,7,7]', JSON.stringify(r2));
  ok(JSON.stringify(pyMul([5], 0)) === '[]', '[5]*0 → []');
  var t0 = Date.now();
  var big = pyMul([0], 200000);
  var dt = Date.now() - t0;
  ok(big.length === 200000 && dt < 1000, '[0]*200000 за ' + dt + ' мс (линейно, было квадратично)');
  ok(pyMul('ab', 3) === 'ababab' && pyMul(2, 'x') === 'xx', 'строка*N не сломана');

  // 2) ZIP: UTF-8 текст + бинарные ассеты
  var zip = IDE.utils.makeZip([
    { name: 'program.pyde', data: 'x = 5  # проверка кириллицы\nprint("привет")\n' },
    { name: 'данные.txt', data: 'русский текст' }
  ]);
  var buf = Buffer.from(zip);
  ok(buf.indexOf(Buffer.from('проверка кириллицы', 'utf8')) >= 0, 'ZIP: кириллица в СОДЕРЖИМОМ файла — UTF-8');
  ok(buf.indexOf(Buffer.from('данные.txt', 'utf8')) >= 0, 'ZIP: кириллица в ИМЕНИ файла — UTF-8');
  var binZip = IDE.utils.makeZip([{ name: 'b.bin', data: new Uint8Array([0xCA, 0xFE, 0xBA, 0xBE]) }]);
  ok(Buffer.from(binZip).indexOf(Buffer.from([0xCA, 0xFE, 0xBA, 0xBE])) >= 0,
    'ZIP: бинарные данные (Uint8Array) не портятся (store)');
})();

/* ═══ Часть 2. Статические проверки источников ═══ */
(function part2() {
  console.log('── Часть 2: статические проверки src ──');
  var app = fs.readFileSync(path.join(__dirname, '..', 'src', '19-app.js'), 'utf8');
  ok(/pi \+= 4/.test(app) && /d2\[pi\] < 255/.test(app), 'PNG: альфа — каждый пиксель, порог 255');
  ok(app.indexOf('не является изолированной песочницей') >= 0, 'нативный запуск: предупреждение о песочнице');
  ok(app.indexOf('зависит вкладку') < 0, 'опечатка «зависит вкладку» удалена');
  ok(/data-mc-export/.test(app), 'экспорт HTML: метка data-mc-export');
  var ed = fs.readFileSync(path.join(__dirname, '..', 'src', '15-editor.js'), 'utf8');
  ok(ed.indexOf("escaped.replace(/[ \\t]/g") >= 0, 'невидимые символы: замена в тексте токена');
  ok(/_gutterCount === count/.test(ed), 'гуттер: кэш числа строк');
  var ut = fs.readFileSync(path.join(__dirname, '..', 'src', '02-utils.js'), 'utf8');
  ok(/if \(typeof data === 'string'\) return utf8\(data\);/.test(ut), 'makeZip: строки → utf8()');
})();

/* ═══ Часть 3. jsdom: редактор, повторный экспорт, ассеты ═══ */
var tBoot = Date.now();
(function part3() {
  console.log('── Часть 3: jsdom (редактор/экспорт) ──');
  var JSDOM = require('jsdom').JSDOM;
  var html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  var virtualConsole = new (require('jsdom').VirtualConsole)();
  virtualConsole.on('error', function () {});
  virtualConsole.on('log', function () {});
  virtualConsole.on('warn', function () {});
  virtualConsole.on('jsdomError', function () {});
  var dom = new JSDOM(html, {
    runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
    virtualConsole: virtualConsole,
    beforeParse: function (w) {
      w.HTMLCanvasElement.prototype.getContext = function () {
        var noop = function () {};
        return {
          canvas: this, fillStyle: '', strokeStyle: '', lineWidth: 1, font: '',
          globalAlpha: 1, lineCap: '', lineJoin: '', textAlign: '', textBaseline: '',
          save: noop, restore: noop, translate: noop, rotate: noop, scale: noop,
          beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop,
          rect: noop, fill: noop, stroke: noop, fillRect: noop, strokeRect: noop,
          clearRect: noop, fillText: noop, measureText: function () { return { width: 10 }; },
          setLineDash: noop, getLineDash: function () { return []; },
          createLinearGradient: function () { return { addColorStop: noop }; },
          drawImage: noop, getImageData: function (x, y, wd, h) { return { data: new Uint8ClampedArray(wd * h * 4), width: wd, height: h }; },
          putImageData: noop, setTransform: noop, quadraticCurveTo: noop, bezierCurveTo: noop, ellipse: noop
        };
      };
      w.HTMLCanvasElement.prototype.toDataURL = function () { return 'data:image/png;base64,' + 'A'.repeat(64); };
    }
  });
  var w = dom.window;

  (function waitBoot() {
    var IDE = w.IDE;
    if (!IDE || !IDE.app || !IDE.editor || !IDE.editor.ta) {
      if (Date.now() - tBoot > 8000) { console.log('  ✗ FAIL boot (редактор не инициализировался)'); process.exit(1); }
      return setTimeout(waitBoot, 150);
    }
    part3run(IDE).catch(function (e) { console.log('  ✗ FAIL части 3/4: ' + (e.message || e)); process.exit(1); });
  })();
})();

async function part3run(IDE) {
  var w = IDE.editor.ta.ownerDocument.defaultView;

    // 4) невидимые символы: разметка не ломается
    IDE.editor.invisibles = true;
    IDE.editor.setText('x = 5\nif x > 2:\n    print("ok")\n');
    IDE.editor.render();
    var hl = w.document.getElementById('highlight').innerHTML;
    ok(hl.indexOf('ws-visual') >= 0, 'невидимые: пробелы помечены ws-visual');
    ok(hl.indexOf('<span<') < 0, 'невидимые: теги подсветки НЕ ломаются (не <span<)');
    ok(hl.indexOf('<span class="ws-visual">·</span><span class="ws-visual">·</span><span class="ws-visual">·</span><span class="ws-visual">·</span>') >= 0,
      'невидимые: отступ 4 пробела — четыре маркера');
    var openN = (hl.match(/<span/g) || []).length, closeN = (hl.match(/<\/span>/g) || []).length;
    ok(openN === closeN, 'невидимые: баланс <span>/</span> (' + openN + '/' + closeN + ')');
    IDE.editor.invisibles = false;
    IDE.editor.render();

    // 6) гуттер: кэш
    IDE.editor.setText('a\nb\nc');
    IDE.editor.render();
    var gutter = w.document.getElementById('gutterIn') || w.document.getElementById('gutter');   /* тур 64 */
    var g0 = gutter.children[0];
    IDE.editor.setText('x\ny\nz');   // то же число строк
    IDE.editor.render();
    ok(gutter.children[0] === g0, 'гуттер: тот же узел при том же числе строк (кэш)');
    IDE.editor.setText('a\nb\nc\nd');
    IDE.editor.render();
    ok(gutter.children.length === 4 && gutter.children[0] !== g0, 'гуттер: перестроение при изменении числа строк');

    // 5) повторный экспорт автономного HTML
    var old = w.document.createElement('script');
    old.setAttribute('data-mc-export', '');
    old.textContent = 'window.__MC_EXPORT__={"lang":"python","code":"OLD"};';
    w.document.head.appendChild(old);
    w.document.getElementById('consoleOut').textContent = 'СТАРЫЙ-ВЫВОД-КОНСОЛИ';
    w.document.getElementById('gutter').innerHTML = '<span class="ln">GUTTER-MARK-777</span>';
    var h2 = IDE.app.standaloneHtml();
    /* считаем только РЕАЛЬНЫЕ снапшоты: литерал '<script data-mc-export>window.__MC_EXPORT__='
       есть и в исходнике самого приложения (в коде standaloneHtml) — он не считается */
    var snaps = h2.match(/<script data-mc-export>window\.__MC_EXPORT__=\{/g) || [];
    ok(snaps.length === 1, 'повторный экспорт: ровно ОДИН снапшот состояния', 'найдено: ' + snaps.length);
    ok(h2.indexOf('data-mc-export') >= 0, 'повторный экспорт: новый снапшот помечен data-mc-export');
    ok(h2.indexOf('СТАРЫЙ-ВЫВОД-КОНСОЛИ') < 0, 'повторный экспорт: консоль вычищена');
    ok(h2.indexOf('GUTTER-MARK-777') < 0, 'повторный экспорт: гуттер вычищен');
    ok(h2.indexOf('window.__MC_EXPORT__={"lang"') >= 0 && h2.indexOf('"code":"OLD"') < 0,
      'повторный экспорт: новый код, не старый снапшот');

    // 2b) assetFiles: бинарные ассеты → Uint8Array
    IDE.app.state.assets = [{
      name: 'pic.png', type: 'image',
      data: 'data:image/png;base64,' + w.btoa('\u00CA\u00FE\u00BA\u00BE')
    }];
    var files = IDE.app.assetFiles();
    ok(files.length === 1 && files[0].name === 'pic.png', 'assetFiles: файл собран');
    var d8 = files[0].data;
    var isU8 = d8 && typeof d8 === 'object' && typeof d8.length === 'number' &&
      d8[0] === 0xCA && d8[1] === 0xFE && d8[2] === 0xBA && d8[3] === 0xBE;
    ok(isU8, 'assetFiles: бинарные данные — байты 0xCA 0xFE 0xBA 0xBE (Uint8Array)');

    // ═══ Трансляция: баги, вскрытые реальными скетчами пользователя ═══
    console.log('── Часть 4: трансляция (реальные скетчи) ──');
    var IDE2 = w.IDE;
    var fs2 = require('fs');

    // 1) унарный NOT: раньше «undefinedhypot(…)» в js/c/java
    for (var tN of ['javascript', 'c', 'java']) {
      var outN = IDE2.translators.translate(IDE2.langs.python.parse('a = 7\nb = 3\nprint(not (a < b))\n'), tN);
      ok(outN.indexOf('undefined') < 0, 'not → ' + tN + ': без «undefined»');
    }
    var jsN = IDE2.translators.translate(IDE2.langs.python.parse('a = 7\nb = 3\nprint(not (a < b))\n'), 'javascript');
    var rN = await (function () { return require('/home/user/multicode/tests/harness').runLang('javascript', jsN); })();
    ok(rN === 'true\n', 'not → js: исполняется → «true»', JSON.stringify(rN));

    // 2) java→pascal: локалы цикла объявляются, «i := 0» (не «i := i + 0»)
    var pasJ = IDE2.translators.translate(IDE2.langs.java.parse(
      'void setup() {\n    int s = 0;\n    for (int i = 0; i < 5; i++) {\n        s = s + i;\n    }\n    println(s);\n}\n'), 'pascal');
    ok(/\nvar\n  s: integer;\n  i: integer;/.test(pasJ), 'java→pascal: локалы s, i в var-секции');
    ok(pasJ.indexOf('i := i + 0') < 0 && /i := 0;/.test(pasJ), 'java→pascal: «i := 0» (не «i := i + 0»)');

    // 3) списочное включение: python-цель нативно, js — разворот в цикл, прочие — отказ
    var lcPy = 'N = 5\nvx = [i * 2 for i in range(N)]\nw = [x + 1 for x in vx if x > 2]\nprint(w)\n';
    var lcJs = IDE2.translators.translate(IDE2.langs.python.parse(lcPy), 'javascript');
    var rA = await require('/home/user/multicode/tests/harness').runLang('python', lcPy);
    var rB = await require('/home/user/multicode/tests/harness').runLang('javascript', lcJs);
    ok(rA === rB && rA === '[5, 7, 9]\n', 'listcomp: py и js-перевод — одинаковый вывод', rA + ' / ' + rB);
    var lcPyE = IDE2.translators.translate(IDE2.langs.python.parse(lcPy), 'python');
    ok(/\[i\*2 for i in range\(N\)\]/.test(lcPyE), 'listcomp: python-цель — нативный синтаксис');
    var refusedLc = false;
    try { IDE2.translators.translate(IDE2.langs.python.parse(lcPy), 'java'); } catch (e) { refusedLc = true; }
    ok(refusedLc, 'listcomp → java: честный отказ (списки)');
    var refusedLcE = false;
    try { IDE2.translators.translate(IDE2.langs.python.parse('print([i for i in range(3)])\n'), 'javascript'); } catch (e) { refusedLcE = true; }
    ok(refusedLcE, 'listcomp в ВЫРАЖЕНИИ → js: честный отказ (не молчаливый 0)');

    // 4) global: без «??? globaldecl», все цели исполняются
    var gPy = 'def setup():\n    global c\n    c = 5\nsetup()\nprint(c)\n';
    for (var tG of ['python', 'javascript', 'java', 'c', 'pascal', 'kumir', 'onesc']) {
      var outG = IDE2.translators.translate(IDE2.langs.python.parse(gPy), tG);
      ok(outG.indexOf('???') < 0, 'global → ' + tG + ': без ???-мусора');
    }

    // 5) явный вызов setup(): переименовывается вместе с функцией (КуМИР: Установки)
    var kumS = IDE2.translators.translate(IDE2.langs.python.parse(gPy), 'kumir');
    ok(/алг Установки\(\)/.test(kumS) && !/\bsetup\(/.test(kumS), 'setup() → КуМИР: и функция, и вызов — Установки');

    console.log('');
    if (fails) { console.log('✗ ПРОВАЛЕНО: ' + fails); process.exit(1); }
    console.log('═ ТУР 38: ВСЕ ' + done + ' ПРОВЕРОК ПРОЙДЕНЫ ═');
    process.exit(0);
}
