/* Тур 41 — приёмочные проверки (jsdom).
 * 1) линтер: while внутри draw() — предупреждение (дети забывают, что draw()
 *    сам бесконечный цикл); while ВНЕ draw — молчит; do..while — тоже ловится;
 *    «Рисование» (КуМИР) — тоже точка входа;
 * 2) многострочные комментарии: подсветка блочных комментариев C-типа,
 *    фигурных и круглых скобок Pascal и тройных кавычек python переносится
 *    между строками (раньше hl.blockComments игнорировался);
 * 3) Ctrl+/: закомментировать/раскомментировать выделенные строки — все 7
 *    языков, отступ сохраняется, русская раскладка (e.code='Slash');
 * 4) старые браузеры: (а) кнопки — SVG-иконки вместо эмодзи; (б) режим
 *    совместимости: без async/await программа ЗАПУСКАЕТСЯ синхронно (раньше —
 *    отказ), глобалы и global работают; (в) makeScope без Proxy: присваивание
 *    live-имени (width = 400) не падает; (г) неполный canvas 2D — отсутствующие
 *    методы становятся no-op (не «Функция «beginPath» не определена»).
 * Запуск: node tests/test-tour41.js */
'use strict';
var fs = require('fs');
var path = require('path');

var fails = 0, done = 0;
function ok(cond, name, extra) {
  done++;
  if (cond) console.log('  ✓ ' + name);
  else { fails++; console.log('  ✗ FAIL ' + name + (extra ? ' (' + extra + ')' : '')); }
}

/* ═══ часть 1: линтер и кодеген на модулях (без DOM) ═══ */
console.log('── 1. Предупреждение «while внутри draw()» ──');
var harness = require('./harness');
var IDE = harness.ctx.IDE;

var W = function (lang, code) {
  try { return IDE.app.getLintWarnings(code, lang); } catch (e) { return [{ msg: 'EXC: ' + e.message }]; }
};
var hasWhileWarn = function (ws) {
  return (ws || []).some(function (x) { return /while внутри draw|while inside draw/i.test(x.msg); });
};

var pyWhile = 'x = 0\ndef draw():\n    while True:\n        x = x + 1\n';
ok(hasWhileWarn(W('python', pyWhile)), 'python: while в draw() — предупреждение');
ok(!hasWhileWarn(W('python', 'def f():\n    while True:\n        pass\n')), 'python: while в обычной функции — молчит');
ok(!hasWhileWarn(W('python', 'def setup():\n    while x < 3:\n        x = x + 1\n')), 'python: while в setup() — не draw, молчит');
var jsWhile = 'function draw() {\n  while (x < 10) { x++; }\n}\n';
ok(hasWhileWarn(W('javascript', jsWhile)), 'javascript: while в draw()');
var cWhile = 'void draw() {\n  while (1) { }\n}\n';
ok(hasWhileWarn(W('c', cWhile)), 'c: while в draw()');
var cDo = 'void draw() {\n  do { x++; } while (x < 10);\n}\n';
ok(hasWhileWarn(W('c', cDo)), 'c: do..while в draw() — тоже ловится');
var pasWhile = 'procedure Draw;\nbegin\n  while x < 10 do x := x + 1;\nend;\nbegin end.\n';
ok(hasWhileWarn(W('pascal', pasWhile)), 'pascal: while в Draw (регистронезависимо)');
var kumWhile = 'алг Рисование\nнач\n  нц пока x < 10\n    x := x + 1\n  кц\nкон\n';
ok(hasWhileWarn(W('kumir', kumWhile)), 'кумир: нц пока в Рисование');
var onescDraw = 'Процедура draw()\n    Пока x < 10 Цикл\n        x = x + 1\n    КонецЦикла\nКонецПроцедуры\n';
ok(hasWhileWarn(W('onesc', onescDraw)), '1С: Пока в draw()');
// неполный canvas старого браузера (модульно, без document → без буфера)
(function () {
  var broken = { canvas: null, fill: function () {}, fillStyle: '', lineWidth: 1 };
  IDE.gfx.attach({ getContext: function () { return broken; }, width: 200, height: 200,
    addEventListener: function () {}, style: {} });
  var patched = typeof broken.beginPath === 'function' && typeof broken.setLineDash === 'function';
  var wrote = broken.fillStyle === '#ffffff';
  try { IDE.gfx.drawEllipse(100, 100, 30, 30); var drew = true; } catch (e) { var drew = false; }
  ok(patched, 'старый браузер: неполный canvas — методы получили no-op');
  ok(wrote, 'старый браузер: свойства контекста записываются');
  ok(drew, 'старый браузер: drawEllipse не падает на отсутствующих методах');
})();

// строка ошибки — строка while
var wsLine = W('python', pyWhile);
var lineOk = false;
(wsLine || []).forEach(function (x) { if (/while внутри draw/.test(x.msg) && x.line === 3) lineOk = true; });
ok(lineOk, 'номер строки — строка while (3)');
// предупреждение печатается при запуске? (формат как у остальных предупреждений)
ok(hasWhileWarn(IDE.app.getLintWarnings(pyWhile, 'python')), 'getLintWarnings включает новое правило');

/* ═══ часть 2: многострочные комментарии — парсеры ═══ */
console.log('── 2. Многострочные комментарии: исполнение ──');
harness.runLang('c', '/* блок\n   строк */\nvoid setup() { size(200, 200); }\nvoid draw() { /* внутр.\n блок */ ellipse(50, 50, 20, 20); }\n').then(function () {
  ok(true, 'c: /* */ на нескольких строках исполняется');
  return harness.runLang('pascal', '{ блок\n  строк }\nprocedure Draw;\nbegin\n  ellipse(50, 50, 20, 20);\nend;\nbegin Draw end.\n');
}).then(function () {
  ok(true, 'pascal: { } на нескольких строках исполняется');
  return harness.runLang('pascal', '(* блок\n   строк *)\nbegin end.\n');
}).then(function () {
  ok(true, 'pascal: (* *) на нескольких строках исполняется');
  return harness.runLang('javascript', '/* много\nстрок */\nfunction draw() { ellipse(1, 1, 2, 2); }\n');
}).then(function () {
  ok(true, 'javascript: /* */ исполняется');
  return harness.runLang('python', '"""docstring\n   вторая строка"""\ndef draw():\n    ellipse(50, 50, 20, 20)\n');
}).then(function () {
  ok(true, 'python: тройные кавычки (docstring) исполняются');

  /* ═══ части 3–4: DOM (jsdom) ═══ */
  console.log('── 3. Ctrl+/ и подсветка блоков (DOM) ──');
  var JSDOM = require('jsdom').JSDOM;
  var html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  var vc = new (require('jsdom').VirtualConsole)();
  ['error', 'jsdomError'].forEach(function (k) { vc.on(k, function () {}); });
  vc.on('log', function () {}); vc.on('warn', function () {});
  var dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole: vc,
    beforeParse: function (w) {
      w.HTMLCanvasElement.prototype.getContext = function () {
        var n = function () {};
        var c = { canvas: this, measureText: function () { return { width: 10 }; },
          getImageData: function (x, y, wd, h) { return { data: new Uint8ClampedArray(wd * h * 4), width: wd, height: h }; },
          createImageData: function (wd, h) { return { data: new Uint8ClampedArray(wd * h * 4), width: wd, height: h }; },
          isPointInPath: function () { return false; } };
        ['save','restore','translate','rotate','scale','transform','setTransform','beginPath','closePath','moveTo','lineTo','arc','arcTo','ellipse','rect','quadraticCurveTo','bezierCurveTo','fill','stroke','clip','fillRect','strokeRect','clearRect','fillText','strokeText','setLineDash','drawImage','putImageData'].forEach(function (m) { c[m] = n; });
        return c;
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
    var ed = IDEx.editor;

    // Ctrl+/: все языки
    var langs = [['python', '#'], ['javascript', '//'], ['c', '//'], ['java', '//'], ['pascal', '//'], ['kumir', '|'], ['onesc', '//']];
    langs.forEach(function (L) {
      ed.setLanguage(L[0]);
      ed.setText('a = 1\nb = 2\n');
      ed.ta.setSelectionRange(0, ed.ta.value.length);
      ed.toggleComment();
      var after1 = ed.ta.value;
      var allC = after1.split('\n').filter(function (l) { return l.trim(); })
        .every(function (l) { return l.trim().indexOf(L[1]) === 0; });
      ed.ta.setSelectionRange(0, ed.ta.value.length);
      ed.toggleComment();
      var back = ed.ta.value === 'a = 1\nb = 2\n';
      ok(allC && back, 'Ctrl+/: ' + L[0] + ' — закомментировать и вернуть');
    });

    // Ctrl+/ русская раскладка
    ed.setLanguage('python');
    ed.setText('a = 1\n');
    ed.ta.setSelectionRange(0, 0);
    ed.ta.focus();
    ed.ta.dispatchEvent(new w.KeyboardEvent('keydown', { key: '.', code: 'Slash', ctrlKey: true, bubbles: true, cancelable: true }));
    ok(ed.ta.value === '# a = 1\n', 'Ctrl+/ в русской раскладке (code=Slash, key=".")');

    // Tab/Shift+Tab — отступ выделенных строк (уже было, проверка не сломана)
    ed.setLanguage('python');
    ed.setText('a = 1\nb = 2\n');
    ed.ta.setSelectionRange(0, ed.ta.value.length);
    ed.ta.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    ok(/^    a = 1/.test(ed.ta.value), 'Tab — отступ выделенных строк работает');
    ed.ta.setSelectionRange(0, ed.ta.value.length);
    ed.ta.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
    ok(ed.ta.value === 'a = 1\nb = 2\n', 'Shift+Tab — снять отступ');

    // подсветка блочных комментариев и тройных кавычек
    var hl = [
      ['c', '/* начало\n   конец */\nint x = 1;', ['.tk-com', '.tk-com', null]],
      ['pascal', '{ коммент\n  строк }\nbegin end.', ['.tk-com', '.tk-com', null]],
      ['pascal', '(* коммент\n   строк *)\nbegin end.', ['.tk-com', '.tk-com', null]],
      ['python', '"""docstring\nстрока"""\nx = 1', ['.tk-str', '.tk-str', null]]
    ];
    hl.forEach(function (c) {
      ed.setLanguage(c[0]);
      ed.setText(c[1]);
      ed.render();
      var codes = ed.hl.querySelectorAll('code');
      var good = true;
      c[2].forEach(function (cls, i) {
        if (!cls) return;
        if (!codes[i] || !codes[i].querySelector(cls)) good = false;
      });
      ok(good && codes.length === c[1].split('\n').length + 1,
        'подсветка ' + c[0] + ': блок переносится между строками');
    });

    console.log('── 4. Старые браузеры ──');
    // (а) SVG-иконки кнопок
    var btns = ['btnClear', 'btnSave', 'btnLoad', 'btnTranslate', 'btnExport', 'btnHelp', 'btnSettings', 'btnTheme'];
    var svgOk = btns.every(function (b) {
      return w.document.getElementById(b) && w.document.getElementById(b).querySelector('svg.ico');
    });
    ok(svgOk, 'кнопки: SVG-иконки вместо эмодзи (8 шт.)');
    var emojiLeft = btns.some(function (b) { return /[\uD800-\uDFFF]/.test(w.document.getElementById(b).textContent); });
    ok(!emojiLeft, 'на кнопках не осталось эмодзи за пределами BMP');
    // тема — класс, SVG не затирается
    var bt = w.document.getElementById('btnTheme');
    IDEx.app.applySettings({ theme: 'light', fontSize: 13, tabSize: 4 });
    var lightOk = bt.classList.contains('theme-light') && bt.querySelector('svg.ico');
    IDEx.app.applySettings({ theme: 'dark', fontSize: 13, tabSize: 4 });
    var darkOk = !bt.classList.contains('theme-light') && bt.querySelector('.ico-moon') && bt.querySelector('.ico-sun');
    ok(lightOk && darkOk, 'переключение темы — классом, иконки на месте');

    // (б) makeScope без Proxy: присваивание live-имени
    var S2 = IDEx.rt.makeScope({ get width() { return 100; } });
    var setOk = true;
    try { S2.width = 400; } catch (e) { setOk = false; }
    ok(setOk && S2.width === 400, 'без Proxy: width = 400 не падает и читается');

    // (в) режим совместимости: asyncSupported → false, скетч запускается
    IDEx.app.setLanguage('python');
    IDEx.editor.setText([
      'x = 10',
      'def setup():',
      '    size(200, 200)',
      'def draw():',
      '    global x',
      '    x = x + 1',
      '    print("x =", x)',
      ''
    ].join('\n'));
    IDEx.app._asyncOK = false;      // «старый браузер»
    IDEx.app.run();
    setTimeout(function () {
      var con = w.document.getElementById('consoleOut').textContent;
      var frames = IDEx.gfx.frameCount;
      var legacyMsg = /Режим совместимости/.test(con);
      var refused = /запуск программ недоступен/.test(con);
      ok(legacyMsg && !refused, 'legacy: сообщение о режиме совместимости (не отказ)');
      ok(frames > 2 && /x = 1\d/.test(con), 'legacy: draw крутится, глобал x растёт (кадров ' + frames + ')');
      ok(/Переменная «x» не определена/.test(con) === false, 'legacy: глобал доступен, ошибок нет');

      // (г) неполный canvas: урезанный контекст (нет ellipse/setLineDash)
      var calls = 0;
      var broken = { canvas: null, fill: function () { calls++; }, fillStyle: '', lineWidth: 1 };   // fill — есть, остального нет
      try {
        IDEx.gfx.attach({ getContext: function () { return broken; }, width: 200, height: 200,
          addEventListener: function () {}, style: {} });
        IDEx.gfx.reset();
        IDEx.gfx.drawEllipse(100, 100, 30, 30);   // внутри — beginPath/ellipse/arc
        ok(true, 'неполный canvas: отсутствующие методы — no-op, исключений нет');
      } catch (e) {
        ok(false, 'неполный canvas упал: ' + e.message);
      }
      // drawEllipse уходит в двойной буфер (ensureBuf), поэтому проверяем сам факт:
      // (1) отсутствующие методы контекста получили no-op-заглушки,
      // (2) свойства контекста по-прежнему записываются (fillStyle из reset).
      ok(typeof broken.beginPath === 'function' && typeof broken.setLineDash === 'function',
        'отсутствующие методы получили no-op (patchCtx)');

      console.log('═ ТУР 41: ' + done + ' проверок, провалов ' + fails + ' ═');
      process.exit(fails ? 1 : 0);
    }, 1500);
  })();
}).catch(function (e) {
  console.log('✗ FAIL асинхронная часть: ' + (e && e.message));
  process.exit(1);
});
