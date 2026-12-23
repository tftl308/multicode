/* Тур 42 — приёмочные проверки (jsdom).
 * 1) перевод в C: функция без return — void (процедура), с return — double;
 *    roundtrip C→py понимает void; исполнение C-кода работает;
 * 2) консоль: каждый запуск начинает с чистой консоли — ошибки прошлых
 *    запусков не остаются после успешного (жалоба юзера);
 * 3) анти-дребезжание: blit НЕ вызывает clearRect на видимом канвасе
 *    (одна операция drawImage за кадр — на старых Chromium «очистить+нарисовать»
 *    давало мерцание); двойная буферизация не сломана (drawImage есть).
 * Запуск: node tests/test-tour42.js */
'use strict';
var fs = require('fs');
var path = require('path');

var fails = 0, done = 0;
function ok(cond, name, extra) {
  done++;
  if (cond) console.log('  ✓ ' + name);
  else { fails++; console.log('  ✗ FAIL ' + name + (extra ? ' (' + extra + ')' : '')); }
}

var harness = require('./harness');
var IDE = harness.ctx.IDE;

/* ═══ 1. void в C-переводах ═══ */
console.log('── 1. Перевод в C: void для процедур ──');
var PY = [
  'def greet(name):',
  '    print("привет", name)',
  '',
  'def sq(x):',
  '    return x * x',
  '',
  'def nothing():',
  '    return',
  '',
  'def setup():',
  '    size(300, 200)',
  '',
  'def draw():',
  '    global t',
  '    t = sq(t) + 1',
  '',
  't = 0'
].join('\n');

var ast = IDE.langs.python.parse(PY);
var c = IDE.translators.translate(ast, 'c', 'python');
ok(/^void greet\(/m.test(c), 'C: greet (без return) → void', c.split('\n')[0]);
ok(/^double sq\(/m.test(c), 'C: sq (return x*x) → double');
ok(/^void nothing\(/m.test(c), 'C: return без значения → void');
ok(/^void setup\(/m.test(c), 'C: setup → void');
ok(/^void draw\(/m.test(c), 'C: draw → void');
// roundtrip: C-парсер понимает void
var back = null, rtOk = true;
try { back = IDE.translators.translate(IDE.langs.c.parse(c), 'python', 'c'); }
catch (e) { rtOk = false; }
ok(rtOk && /def greet\(/.test(back || '') && /def sq\(/.test(back || ''), 'roundtrip C→py: void-функции понимаются');
// исполнение C-кода
harness.runLang('c', c).then(function (out1) {
  ok(true, 'C-код с void-функциями исполняется');

  // Java: типы возврата не сломаны (void там был с тура 31/37)
  var j = IDE.translators.translate(ast, 'java', 'python');
  ok(/^void greet\(/m.test(j), 'Java: greet → void (не сломано)');
  ok(/^(int|double|float) sq\(/m.test(j), 'Java: sq → числовой тип', (j.match(/^.*sq\(.*$/m) || [''])[0]);

  // Pascal: процедура/функция — различаются и там
  var pas = IDE.translators.translate(ast, 'pascal', 'python');
  ok(/^procedure greet/m.test(pas), 'Pascal: greet → procedure');

  /* ═══ 2–3: DOM ═══ */
  console.log('── 2. Консоль очищается при запуске ──');
  var JSDOM = require('jsdom').JSDOM;
  var html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  var vc = new (require('jsdom').VirtualConsole)();
  ['error', 'jsdomError'].forEach(function (k) { vc.on(k, function () {}); });
  vc.on('log', function () {}); vc.on('warn', function () {});
  var clearCalls = 0, drawCalls = 0;
  var dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole: vc,
    beforeParse: function (w) {
      w.HTMLCanvasElement.prototype.getContext = function () {
        var n = function () {};
        var c2 = { canvas: this, measureText: function () { return { width: 10 }; },
          getImageData: function (x, y, wd, h) { return { data: new Uint8ClampedArray(wd * h * 4), width: wd, height: h }; },
          createImageData: function (wd, h) { return { data: new Uint8ClampedArray(wd * h * 4), width: wd, height: h }; },
          isPointInPath: function () { return false; },
          clearRect: function () { clearCalls++; },
          drawImage: function () { drawCalls++; } };
        ['save','restore','translate','rotate','scale','transform','setTransform','beginPath','closePath','moveTo','lineTo','arc','arcTo','ellipse','rect','quadraticCurveTo','bezierCurveTo','fill','stroke','clip','fillRect','strokeRect','clearRect','fillText','strokeText','setLineDash','drawImage','putImageData'].forEach(function (m) { if (!c2[m]) c2[m] = n; });
        return c2;
      };
      w.HTMLCanvasElement.prototype.toDataURL = function () { return 'data:image/png;base64,AAAA'; };
    } });
  var w = dom.window;
  var t0 = Date.now();
  (function boot() {
    var IDEx = w.IDE;
    if (!IDEx || !IDEx.editor || !IDEx.editor.ta) {
      if (Date.now() - t0 > 20000) { console.log('✗ FAIL страница не загрузилась'); process.exit(1); }
      return setTimeout(boot, 150);
    }

    var con = function () { return w.document.getElementById('consoleOut').textContent; };

    // 2а: запуск с ошибкой → в консоли ошибка
    IDEx.app.setLanguage('python');
    IDEx.editor.setText('x = y + 1\n');   // y не определена — ошибка времени выполнения
    IDEx.app.run();
    setTimeout(function () {
      var errRun1 = /не определена/.test(con());
      ok(errRun1, 'первый запуск: ошибка видна в консоли');

      // 2б: исправили код, успешный запуск — консоль ЧИСТАЯ от старой ошибки
      IDEx.editor.setText('x = 5\nprint("x =", x)\n');
      IDEx.app.run();
      setTimeout(function () {
        var after = con();
        ok(!/не определена/.test(after), 'повторный успешный запуск: старой ошибки нет');
        ok(/x = 5/.test(after), 'вывод новой программы виден');
        // 2в: синтаксическая ошибка не стирает только что показанный вывод? —
        // каждый запуск стирает: новая ошибка — в чистой консоли
        IDEx.editor.setText('def f(:\n    pass\n');
        IDEx.app.run();
        setTimeout(function () {
          var after2 = con();
          ok(/x = 5/.test(after2) === false, 'запуск с синтаксической ошибкой: консоль начинается заново');
          ok(/строка 1/i.test(after2), 'синтаксическая ошибка показана');

          /* ═══ 3. blit без clearRect ═══ */
          console.log('── 3. Анти-дребезжание: blit ──');
          clearCalls = 0; drawCalls = 0;
          IDEx.editor.setText('def setup():\n    size(200, 200)\ndef draw():\n    ellipse(100, 100, 30, 30)\n');
          IDEx.app.run();
          setTimeout(function () {
            var frames = IDEx.gfx.frameCount;
            ok(frames > 3, 'анимация идёт (кадров ' + frames + ')');
            ok(clearCalls === 0, 'clearRect на видимом канвасе НЕ вызывается (было ' + clearCalls + ')');
            ok(drawCalls >= frames, 'drawImage-блит есть на каждый кадр (' + drawCalls + ')');
            IDEx.app.stop();

            console.log('═ ТУР 42: ' + done + ' проверок, провалов ' + fails + ' ═');
            process.exit(fails ? 1 : 0);
          }, 800);
        }, 300);
      }, 300);
    }, 300);
  })();
}).catch(function (e) {
  console.log('✗ FAIL асинхронная часть: ' + (e && e.message));
  process.exit(1);
});
