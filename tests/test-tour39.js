/* Тур 39 — приёмочные проверки (jsdom; браузерные клавиши — test-tour39-chrome.js).
 * 1) горячие клавиши: Esc останавливает АНИМАЦИЮ (gfx._looping, не только
 *    state.running); F3 не падает (раньше — несуществующий IDE.ui.findNext);
 * 2) размер шрифта редактора — до 80 px;
 * 3) линтер «=» в условии: предупреждение только при «=» ВНУТРИ СКОБОК
 *    условия (C-подобные) или МЕЖДУ if и «:» (python) — не по всей строке;
 * 4) открытие .pyde/.pde: имя проекта без расширения, сохранение без дубля.
 * Запуск: node tests/test-tour39.js */
'use strict';
var fs = require('fs');
var path = require('path');

let fails = 0, done = 0;
function ok(cond, name, extra) {
  done++;
  if (cond) console.log('  ✓ ' + name);
  else { fails++; console.log('  ✗ FAIL ' + name + (extra ? ' (' + extra + ')' : '')); }
}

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
        canvas: this, fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', globalAlpha: 1,
        save: noop, restore: noop, translate: noop, rotate: noop, scale: noop, beginPath: noop,
        closePath: noop, moveTo: noop, lineTo: noop, arc: noop, rect: noop, fill: noop, stroke: noop,
        fillRect: noop, strokeRect: noop, clearRect: noop, fillText: noop,
        measureText: function () { return { width: 10 }; },
        setLineDash: noop, getLineDash: function () { return []; },
        createLinearGradient: function () { return { addColorStop: noop }; },
        drawImage: noop,
        getImageData: function (x, y, wd, h) { return { data: new Uint8ClampedArray(wd * h * 4), width: wd, height: h }; },
        putImageData: noop, setTransform: noop, quadraticCurveTo: noop, bezierCurveTo: noop, ellipse: noop
      };
    };
    w.HTMLCanvasElement.prototype.toDataURL = function () { return 'data:image/png;base64,' + 'A'.repeat(64); };
  }
});
var w = dom.window;
var tBoot = Date.now();
(function waitBoot() {
  var IDE = w.IDE;
  if (!IDE || !IDE.app || !IDE.editor || !IDE.editor.ta) {
    if (Date.now() - tBoot > 20000) { console.log('✗ FAIL boot'); process.exit(1); }
    return setTimeout(waitBoot, 150);
  }
  run(IDE);
})().catch ? null : null;

function run(IDE) {
  console.log('── Задание 1: горячие клавиши (логика) ──');
  // F3: метод у редактора, вызов не падает
  IDE.editor.setText('alpha beta gamma\nalpha delta\nalpha');
  var f3ok = true;
  try { IDE.editor.findNext(1, 'alpha'); } catch (e) { f3ok = false; }
  ok(f3ok, 'F3: editor.findNext не падает (раньше — IDE.ui.findNext: TypeError)');
  var selF3 = IDE.editor.ta.selectionStart + '-' + IDE.editor.ta.selectionEnd;
  ok(selF3 === '0-5', 'F3: выделил первое совпадение (0-5)', selF3);
  IDE.editor.findNext(1, 'alpha');
  ok(IDE.editor.ta.selectionStart === 17, 'F3: второе совпадение (17)', String(IDE.editor.ta.selectionStart));

  // Esc: остановка анимации — проверяем ветку условия
  var uiSrc = fs.readFileSync(path.join(__dirname, '..', 'src', '18-ui.js'), 'utf8');
  ok(/IDE\.app\.state\.running \|\| \(IDE\.gfx && IDE\.gfx\._looping\)/.test(uiSrc),
    'Esc: условие останавливает и rAF-анимацию (gfx._looping), не только running');
  ok(/findNext\(e\.shiftKey \? -1 : 1, fIn && fIn\.value/.test(uiSrc),
    'F3 глобально: передаёт строку из поля поиска');

  console.log('── Задание 2: размер шрифта до 80 ──');
  var uiSrc2 = fs.readFileSync(path.join(__dirname, '..', 'src', '18-ui.js'), 'utf8');
  ok(/min: '11', max: '80'/.test(uiSrc2), 'настройки: слайдер 11–80 px');
  IDE.app.applySettings({ theme: 'dark', fontSize: 80, tabSize: 4, invisibles: false, autosave: true, varsPanel: true });
  /* тур 40: jsdom новых версий неверно каскадирует font-shorthand в
     getComputedStyle (inline fontSize игнорируется) — в реальном Chrome
     применяется корректно; проверяем inline-стиль, который ставит приложение */
  var px = parseFloat(IDE.editor.ta.style.fontSize) || parseFloat(w.getComputedStyle(IDE.editor.ta).fontSize);
  ok(px === 80, 'шрифт 80px применяется к редактору', px + 'px');
  var pxG = parseFloat(IDE.editor.gutter.style.fontSize) || parseFloat(w.getComputedStyle(IDE.editor.gutter).fontSize);
  ok(pxG === 80, 'гуттер тоже 80px (номера строк совпадают с кодом)', pxG + 'px');

  console.log('── Задание 3: линтер «=» в условии ──');
  var L = function (lang, code) { return IDE.app.getLintWarnings(code, lang); };
  var hasAssignWarn = function (ws) {
    return (ws || []).some(function (x) { return /используется присваивание|used in a condition/.test(x.msg); });
  };
  ok(!hasAssignWarn(L('c', 'int a[3] = {1, 5, 3};\nint m = a[0];\nfor (int i = 1; i < 3; i++) {\n    if (a[i] > m) m = a[i];\n}\nprintln(m);')),
    'C++: «if (a[i] > m) m = a[i];» — БЕЗ предупреждения (тело, не условие)');
  ok(hasAssignWarn(L('javascript', 'var a = 1;\nif (a = 5) {\n    println(a);\n}')),
    'js: «if (a = 5)» — предупреждение (= внутри скобок)');
  ok(hasAssignWarn(L('javascript', 'var c = 0;\nwhile ((c = 1) != 2) {\n    break;\n}')),
    'js: «while ((c = 1) != 2)» — предупреждение');
  ok(hasAssignWarn(L('python', 'x = 0\nif x = 5:\n    print(x)')),
    'python: «if x = 5:» — предупреждение (= между if и :)');
  ok(!hasAssignWarn(L('python', 'x = -1\nif x < 0: x = 0\nprint(x)')),
    'python: «if x < 0: x = 0» — БЕЗ предупреждения (тело после :)');
  ok(!hasAssignWarn(L('javascript', 'var a = 1, b = 2;\nif (a == b) {\n    println(a);\n}')),
    'js: «==» — не присваивание');
  ok(!hasAssignWarn(L('javascript', 'var a = 1, b = 2;\nif (a <= b) {\n    println(a);\n}')),
    'js: «<=» — не присваивание');
  ok(!hasAssignWarn(L('c', 'int a = 2, b = 1, m = 0;\nif (a >= b) m = a;')),
    'C: «if (a >= b) m = a;» — БЕЗ предупреждения');
  ok(!hasAssignWarn(L('onesc', 'Если a = 0 Тогда\n    Сообщить(\"ноль\");\nКонецЕсли;')),
    '1С: «=» — законное сравнение (без предупреждения)');

  console.log('── Задание 4: .pyde/.pde без дубля расширения ──');
  IDE.app._applyLoadedText({ name: 'myproj.pyde' }, 'x = 1\n');
  ok(IDE.app.state.projectName === 'myproj', 'открытие myproj.pyde: имя проекта «myproj»', IDE.app.state.projectName);
  ok(IDE.app.sourceExportInfo().name === 'myproj.pyde', 'сохранение: myproj.pyde (без дубля)', IDE.app.sourceExportInfo().name);
  IDE.app._applyLoadedText({ name: 'sketch.pde' }, 'void setup() {\n    size(200, 200);\n}\n');
  ok(IDE.app.sourceExportInfo().name === 'sketch.pde', 'java-проект: sketch.pde', IDE.app.sourceExportInfo().name);
  /* тур 56: #edFileName убран из DOM — имя файла показывает вкладка главного файла */
  ok((w.document.querySelector('#tabBar .tab.main-tab') || {}).textContent.indexOf('sketch.pde') === 0, 'вкладка главного файла показывает имя файла');
  IDE.app.setLanguage('python');
  IDE.app.state.projectName = 'старый.pyde.pyde';
  ok(IDE.app.sourceExportInfo().name === 'старый.pyde', 'задвоенное расширение лечится (→ старый.pyde)', IDE.app.sourceExportInfo().name);

  console.log('');
  if (fails) { console.log('✗ ПРОВАЛЕНО: ' + fails); process.exit(1); }
  console.log('═ ТУР 39: ВСЕ ' + done + ' ПРОВЕРОК ПРОЙДЕНЫ ═');
  process.exit(0);
}
