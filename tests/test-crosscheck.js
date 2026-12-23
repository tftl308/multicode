/* Кросс-чек фишек параллельных агентов (VERIFY_PROMPT.md) в нашей реализации:
 * 1) автозакрытие скобок/кавычек + skip-over + удаление пары (их edittest);
 * 2) round-trip Esfera: Python → Java/C/Pascal/КуМИР → Python → запуск (их roundtrip);
 * 3) живая проверка кода на ВСЕХ 6 языках: баннер + номер строки (их liveerror);
 * 4) предупреждение об ошибках в диалоге перевода.
 * Запуск: node tests/test-crosscheck.js */
'use strict';
const fs = require('fs');
const path = require('path');
const JSDOM = require('jsdom').JSDOM;
const VirtualConsole = require('jsdom').VirtualConsole;

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
let fails = 0, passes = 0;
function ok(cond, name, extra) {
  if (cond) { passes++; console.log('✓', name); }
  else { fails++; console.log('✗', name, extra || ''); }
}
function patchCanvas(w) {
  w.HTMLCanvasElement.prototype.getContext = function () {
    var noop = function () {};
    return { canvas: this, fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', globalAlpha: 1,
      save: noop, restore: noop, translate: noop, rotate: noop, scale: noop, beginPath: noop,
      closePath: noop, moveTo: noop, lineTo: noop, arc: noop, ellipse: noop, rect: noop,
      fill: noop, stroke: noop, fillRect: noop, strokeRect: noop, clearRect: noop, fillText: noop,
      strokeText: noop, measureText: function () { return { width: 10 }; }, setLineDash: noop,
      drawImage: noop, setTransform: noop, quadraticCurveTo: noop, bezierCurveTo: noop,
      getImageData: function (x, y, wd, h) { return { data: new w.Uint8ClampedArray(wd * h * 4), width: wd, height: h }; },
      putImageData: noop };
  };
  w.HTMLCanvasElement.prototype.toDataURL = function () { return 'data:image/png;base64,AAAA'; };
}
const vc = new VirtualConsole();
vc.on('jsdomError', () => {});
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole: vc, beforeParse: patchCanvas });
const w = dom.window;

function key(k, opts) {
  return new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, opts || {}));
}
const ED = () => w.IDE.editor;

setTimeout(() => {
  const IDE = w.IDE;
  ok(!!IDE && !!IDE.app, 'boot');

  // ── 0 (тур 14): перевод цепочек неравенств и тернарников; <> в Pascal/КуМИР ──
  {
    const chainAst = IDE.langs.python.parse('x = 5\nif 0 <= x <= 10:\n    print(1)');
    const jsT = IDE.translators.translate(chainAst, 'javascript');
    ok(/0\s*<=\s*x\s*&&\s*x\s*<=\s*10/.test(jsT), 'цепочка py→js: &&');
    const pasT = IDE.translators.translate(chainAst, 'pascal');
    ok(/\(0\s*<=\s*x\)\s+and\s+\(x\s*<=\s*10\)/.test(pasT), 'цепочка py→pascal: and (сравнения в скобках — приоритет and в Pascal мультипликативный, тур 29)');
    const kumT = IDE.translators.translate(chainAst, 'kumir');
    ok(/0\s*<=\s*x\s+и\s+x\s*<=\s*10/.test(kumT), 'цепочка py→КуМИР: и');
    const ternAst = IDE.langs.python.parse('c = True\nx = 1 if c else 2\nprint(x)');
    const pasT2 = IDE.translators.translate(ternAst, 'pascal');
    ok(/if c then[\s\S]*x := 1[\s\S]*else[\s\S]*x := 2/.test(pasT2) && pasT2.indexOf('iff') < 0, 'тернарник-присваивание py→pascal: if/else (без iff)');
    const kumT2 = IDE.translators.translate(ternAst, 'kumir');
    ok(/если c то/.test(kumT2) && /иначе/.test(kumT2) && /все/.test(kumT2), 'тернарник-присваивание py→КуМИР: если/иначе');
    const jsT2 = IDE.translators.translate(ternAst, 'javascript');
    ok(/c\s*\?\s*1\s*:\s*2/.test(jsT2), 'тернарник py→js: ? :');
    const iffPy = 'a = 2\nb = 3\nm = 1 + (5 if a != b else 10)\nprint(m)';
    const pasT3 = IDE.translators.translate(IDE.langs.python.parse(iffPy), 'pascal');
    ok(/iff\(/.test(pasT3), 'тернарник-выражение py→pascal: iff()');
    let pOk = true, kOk = true;
    try { IDE.langs.pascal.parse('program T;\nvar a, b: integer;\nbegin\n  if a <> b then writeln(1);\nend.'); } catch (e) { pOk = false; }
    ok(pOk, 'Pascal: <> парсируется');
    try { IDE.langs.kumir.parse('алг\nнач\n  цел a\n  если a <> 5 то\n    вывод 1\n  все\nкон'); } catch (e) { kOk = false; }
    ok(kOk, 'КуМИР: <> парсируется');
    const jsT3 = IDE.translators.translate(IDE.langs.javascript.parse('var c = 5 > 2;\nvar x = c ? 1 : 2;\nconsole.log(x);'), 'python');
    ok(/1 if c else 2/.test(jsT3), 'тернарник js→py: выражение if/else');
  }

  // ── 1. Автозакрытие / skip-over / удаление пары ──
  const ed = ED();
  ed.setText('');
  ed.ta.selectionStart = ed.ta.selectionEnd = 0;
  ed.ta.dispatchEvent(key('('));
  ok(ed.ta.value === '()' && ed.ta.selectionStart === 1, 'автозакрытие ( → ' + JSON.stringify(ed.ta.value) + ', caret=' + ed.ta.selectionStart);
  ed.ta.dispatchEvent(key(')'));
  ok(ed.ta.value === '()' && ed.ta.selectionStart === 2, 'skip-over: ) перескочила закрывающую (caret=' + ed.ta.selectionStart + ')');
  ed.setText(''); ed.ta.selectionEnd = 0;
  ed.ta.dispatchEvent(key('{'));
  ok(ed.ta.value === '{}', 'автозакрытие { → {}');
  ed.ta.dispatchEvent(key('Backspace'));
  ok(ed.ta.value === '', 'Backspace в пустой паре {} удаляет обе (получено ' + JSON.stringify(ed.ta.value) + ')');
  ed.setText(''); ed.ta.selectionEnd = 0;
  ed.ta.dispatchEvent(key('"'));
  ok(ed.ta.value === '""' && ed.ta.selectionStart === 1, 'автозакрытие кавычки " → ""');
  ed.setText('слово'); ed.ta.setSelectionRange(0, 5);
  ed.ta.dispatchEvent(key('"'));
  ok(ed.ta.value === '"слово"', 'выделение оборачивается кавычками: "слово"');
  // Enter после ( даёт дополнительный отступ — шаг = tabSize из настроек (тур 25)
  ed.setText(''); ed.ta.selectionEnd = 0;
  ed.ta.dispatchEvent(key('('));
  ed.ta.dispatchEvent(key('Enter'));
  var ts = ed.tabSize || 4;
  ok(new RegExp('\\(\\n {' + ts + '}\\)').test(ed.ta.value), 'Enter внутри пары — авто-отступ ' + ts + ' пр.: ' + JSON.stringify(ed.ta.value));
  // тур 25: Enter после «:» — отступ + tabSize (не 2!)
  ed.setText('if x:'); ed.ta.setSelectionRange(5, 5);
  ed.ta.dispatchEvent(key('Enter'));
  ok(new RegExp('if x:\\n {' + ts + '}$').test(ed.ta.value), 'Enter после «:» — +' + ts + ' пробела: ' + JSON.stringify(ed.ta.value));
  // тур 25: Tab вставляет tabSize пробелов
  ed.setText(''); ed.ta.selectionEnd = 0;
  ed.ta.dispatchEvent(key('Tab'));
  ok(new RegExp('^ {' + ts + '}$').test(ed.ta.value), 'Tab — ' + ts + ' пробела: ' + JSON.stringify(ed.ta.value));

  // ── 1b. ТУР 26: автодополнение — Enter не подменяет перевод строки ──
  {
    const key = (k, o) => new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o || {}));
    const type = (str) => { for (const ch of str) {
      const s0 = ed.ta.selectionStart, e0 = ed.ta.selectionEnd;
      ed.ta.value = ed.ta.value.slice(0, s0) + ch + ed.ta.value.slice(e0);
      ed.ta.selectionStart = ed.ta.selectionEnd = s0 + 1;
      ed.ta.dispatchEvent(new w.Event('input', { bubbles: true }));
    } };
    // печать «re» → popup жив; End → закрылся; Enter → перевод строки (не «rect()»)
    ed.setText(''); type('re');
    ok(ed.acActive === true, 'автодополнение: popup открылся по «re»');
    ed.ta.dispatchEvent(key('End'));
    ok(ed.acActive === false, 'автодополнение: End закрыл popup');
    ed.ta.dispatchEvent(key('Enter'));
    ok(ed.ta.value === 're\n', 'автодополнение: Enter — перевод строки, а не вставка', JSON.stringify(ed.ta.value));
    // полное слово + Enter — тоже перевод строки (без явного выбора)
    ed.setText(''); type('fill');
    ed.ta.dispatchEvent(key('Enter'));
    ok(ed.ta.value === 'fill\n', 'автодополнение: полное слово + Enter — перевод строки', JSON.stringify(ed.ta.value));
    // Tab — принимает
    ed.setText(''); type('circ');
    ed.ta.dispatchEvent(key('Tab'));
    ok(/^circle\(/.test(ed.ta.value), 'автодополнение: Tab принял «circle()»', JSON.stringify(ed.ta.value));
    // стрелки + Enter — принимает выбранный пункт
    ed.setText(''); type('strokeWe');
    ed.ta.dispatchEvent(key('ArrowDown'));
    ed.ta.dispatchEvent(key('Enter'));
    ok(/^strokeWeight\(/.test(ed.ta.value), 'автодополнение: ↓+Enter принял «strokeWeight()»', JSON.stringify(ed.ta.value));
    // тур 27: первый ↓ — «вход в меню» (первый пункт), не перескок на второй
    ed.setText(''); type('re');
    const firstItem = ed.acItems.length ? ed.acItems[0].name : '';
    ed.ta.dispatchEvent(key('ArrowDown'));
    ok(ed.acTouched === true && ed.acIndex === 0, 'автодополнение: первый ↓ — вход в меню (индекс 0)', 'индекс ' + ed.acIndex);
    ed.ta.dispatchEvent(key('Enter'));
    ok(ed.ta.value === firstItem + '()', 'автодополнение: ↓+Enter выбрал ПЕРВЫЙ пункт («' + firstItem + '»)', JSON.stringify(ed.ta.value));
    // второй ↓ уже двигает
    ed.setText(''); type('re');
    ed.ta.dispatchEvent(key('ArrowDown'));
    ed.ta.dispatchEvent(key('ArrowDown'));
    ok(ed.acIndex === 1, 'автодополнение: повторный ↓ двигает выбор (индекс 1)', 'индекс ' + ed.acIndex);
    // Ctrl+Space + Enter — принимает первый пункт
    ed.setText(''); type('rec');
    ed.ta.dispatchEvent(key(' ', { ctrlKey: true }));
    ed.ta.dispatchEvent(key('Enter'));
    ok(/^rect\(/.test(ed.ta.value), 'автодополнение: Ctrl+Space+Enter принял «rect()»', JSON.stringify(ed.ta.value));
    // группированные имена справки — отдельные пункты без «/»
    ed.setText(''); type('re');
    ok(ed.acItems.every(i => i.name.indexOf('/') < 0), 'автодополнение: в списке нет имён со «/» (группы развёрнуты)');
    // Escape закрывает
    ed.ta.dispatchEvent(key('Escape'));
    ok(ed.acActive === false, 'автодополнение: Escape закрыл popup');
  }

  // ── 2. Round-trip Esfera через переводчики ──
  const esferaPy = (IDE.examples.python.find(function (e) { return /Графические примитивы/.test(e.name); }) || {}).code;
  ok(!!esferaPy, 'пример «Примитивы» (python) найден');
  let drawCalls = 0;
  const GF = ['drawEllipse', 'drawText', 'drawRect', 'drawCircle', 'drawLine', 'drawTriangle'];
  const GFo = {}; GF.forEach(function (k) { GFo[k] = IDE.gfx[k]; IDE.gfx[k] = function () { drawCalls++; return GFo[k].apply(this, arguments); }; });

  const LANGS = ['javascript', 'pascal', 'kumir', 'c', 'java'];
  let done = 0;
  (function next(i) {
    if (i >= LANGS.length) {
      ok(done === LANGS.length, 'round-trip: «Шахматы» переведена py→' + LANGS.join('→…') + '→py и запущена (' + done + '/' + LANGS.length + ')');
      GF.forEach(function (k) { IDE.gfx[k] = GFo[k]; });

      // ── 3. Живая проверка на всех 6 языках ──
      const BAD = {
        python: 'x = (1 + 2\nprint(x)',
        javascript: 'var a = ;\nconsole.log(1);',
        pascal: 'begin\n  s := ;\nend.',
        kumir: 'алг\nнач\n  вывод "Привет\nкон',
        c: 'int main() {\n    int a = ;\n    return 0;\n}',
        java: 'public class Main {\n    public static void main(String[] args) {\n        int a = ;\n    }\n}'
      };
      let lc = 0;
      Object.keys(BAD).forEach(function (L) {
        IDE.app.setLanguage(L);
        IDE.editor.setText(BAD[L]);
        IDE.app.liveCheck();
        var b = w.document.getElementById('errBanner');
        var shown = /show/.test(b.className) && /Строка \d+|Line \d+/.test(b.textContent);
        ok(shown, 'liveCheck (' + L + '): ' + (shown ? b.textContent.slice(0, 60) : 'баннер не показан'));
        if (shown) lc++;
      });
      ok(lc === 6, 'liveCheck работает на всех 6 языках (' + lc + '/6)');

      // ── 4. Диалог перевода предупреждает об ошибках ──
      IDE.app.setLanguage('python');
      IDE.editor.setText('x = (1 + 2');
      IDE.ui.openTranslateDialog();
      var modalText = (w.document.getElementById('modalRoot') || w.document.body).textContent;
      ok(/синтаксическая ошибка|syntax error/i.test(modalText), 'диалог перевода предупреждает об ошибке исходника');
      IDE.ui.closeAllModals();

      // ── 5. Тач-события → мышь (мобильные браузеры) ──
      const cv = w.document.getElementById('canvas');
      let touchOK = true;
      try {
        const ev = new w.Event('touchstart', { bubbles: true, cancelable: true });
        Object.defineProperty(ev, 'changedTouches', {
          value: [{ clientX: 150, clientY: 90 }]
        });
        cv.dispatchEvent(ev);
        touchOK = touchOK && IDE.gfx.mouse.down === true;
        const ev2 = new w.Event('touchmove', { bubbles: true, cancelable: true });
        Object.defineProperty(ev2, 'changedTouches', { value: [{ clientX: 200, clientY: 120 }] });
        cv.dispatchEvent(ev2);
        touchOK = touchOK && IDE.gfx.mouse.x >= 0 && IDE.gfx.mouse.y >= 0;
        const ev3 = new w.Event('touchend', { bubbles: true, cancelable: true });
        Object.defineProperty(ev3, 'changedTouches', { value: [{ clientX: 200, clientY: 120 }] });
        cv.dispatchEvent(ev3);
        touchOK = touchOK && IDE.gfx.mouse.down === false;
      } catch (te) { touchOK = false; }
      ok(touchOK, 'тач: touchstart/move/end → mouse (down/x/y/отпускание)');


    // 6) перевод py→js: семантика важнее читаемости (тур 31, аудит №27):
    //    «+»/«*» остаются вызовами __pyadd__/__pymul__ (как len — часть API),
    //    иначе [1]+[2] в JS даст строку. Читаемость проверяем на Pascal,
    //    поведение — запуском перевода (вывод = эталону python).
    (function () {
      const astC = IDE.langs.python.parse('from math import sqrt\ndef f(x, y):\n    return sqrt(x * x + y * y)\nprint(f(3, 4))');
      const jsC = IDE.translators.translate(astC, 'javascript');
      ok(/sqrt\(/.test(jsC), 'перевод py→js: вызов sqrt сохранён');
      ok(jsC.indexOf('__pylist__') < 0, 'перевод py→js: конструкторы списков не протекают');
      const pasC = IDE.translators.translate(astC, 'pascal');
      ok(pasC.indexOf('__py') < 0 && /x\*x\+y\*y/.test(pasC), 'перевод py→pascal: обычные операторы + и * (без __py-хелперов)');
    })();
      console.log(fails ? '\n✗ ПРОВАЛОВ: ' + fails : '\n═ КРОСС-ЧЕК ФИШЕК: ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ ═');
      process.exit(fails ? 1 : 0);
    }
    const L = LANGS[i];
    let translated = null, back = null, runErr = null;
    try {
      const astPy = IDE.langs.python.parse(esferaPy);
      translated = IDE.translators.translate(astPy, L);                       // py → L
      const astL = IDE.langs[L].parse(translated);                            // L парсится своим парсером
      back = IDE.translators.translate(astL, 'python');                       // L → py
      drawCalls = 0;
      const ast2 = IDE.langs.python.parse(back);
      const compiled = IDE.codegen.compile(ast2);
      const rt = IDE.rt.create({ lang: 'python', profile: 'python' });
      const S = IDE.rt.makeScope({ PI: Math.PI, E: Math.E, width: 640, height: 480 });
      const fn = compiled.factory.apply(null, [S, rt].concat(compiled.values));
      const p = fn();
      const finishRun = function () {
        ok(drawCalls >= 5, 'roundtrip py→' + L + '→py: запущено, вызовов графики ' + drawCalls);
        done++; next(i + 1);
      };
      const runSetup = function () {
        // встроенные примеры канонические: вся графика — внутри setup()
        try {
          if (typeof S.setup === 'function') {
            var r2 = S.setup();
            if (r2 && r2.then) return r2.then(finishRun, function (e) { runErr = e; ok(false, 'roundtrip ' + L + ': setup — ' + (e.msg || e.message)); done++; next(i + 1); });
          }
          finishRun();
        } catch (e) { runErr = e; ok(false, 'roundtrip ' + L + ': setup — ' + (e.msg || e.message)); done++; next(i + 1); }
      };
      if (p && p.then) p.then(runSetup, function (e) { runErr = e; ok(false, 'roundtrip ' + L + ': ошибка запуска — ' + (e.msg || e.message)); done++; next(i + 1); });
      else runSetup();
    } catch (e) {
      ok(false, 'roundtrip py→' + L + '→py: ' + (e.msg || e.message) + ' (строка ' + (e.line || '?') + ')\n  переведено: ' + String(translated || '').split('\n').slice(0, 6).join('\n  '));
      done++; next(i + 1);
    }
  })(0);
}, 500);
