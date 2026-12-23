/* Тур 43: примеры processing.org в java-режиме — классы/наследование,
   pixels[]/color(), авто-детект языка. Прогон через собранный index.html. */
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
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole: vc,
  beforeParse: function (w) {
    w.HTMLCanvasElement.prototype.getContext = function () {
      var n = function () {};
      var c = { canvas: this, measureText: function () { return { width: 10 }; },
        getImageData: function (x, y, wd, h) { return { data: new Uint8ClampedArray(wd * h * 4), width: wd, height: h }; },
        createImageData: function (wd, h) { return { data: new Uint8ClampedArray(wd * h * 4), width: wd, height: h }; },
        putImageData: function () {}, isPointInPath: function () { return false; } };
      ['save','restore','translate','rotate','scale','transform','setTransform','beginPath','closePath','moveTo','lineTo','arc','arcTo','ellipse','rect','quadraticCurveTo','bezierCurveTo','fill','stroke','clip','fillRect','strokeRect','clearRect','fillText','strokeText','setLineDash','drawImage','putImageData'].forEach(function (m) { c[m] = n; });
      return c;
    };
    w.HTMLCanvasElement.prototype.toDataURL = function () { return 'data:image/png;base64,AAAA'; };
  } });
const w = dom.window;
const t0 = Date.now();
(function boot() {
  const IDE = w.IDE;
  if (!IDE || !IDE.editor || !IDE.editor.ta) {
    if (Date.now() - t0 > 20000) { console.log('ТАЙМАУТ загрузки'); process.exit(2); }
    return setTimeout(boot, 150);
  }
  console.log('── Тур 43: примеры processing.org (java-режим) ──');

  // 1) наследование: голые вызовы методов + поля родителя (penrose, scrollbar)
  // 2) pixels[]/color() (mandelbrot)
  const names = ['rotatexy', 'mandelbrot', 'scrollbar', 'penrose'];
  (function next(i) {
    if (i >= names.length) {
      // 3) авто-детект языка
      console.log('── Тур 43: авто-детект языка ──');
      const javaSrc = fs.readFileSync(path.join(__dirname, '_t43', 'rotatexy.pde'), 'utf8');
      ok(IDE.app.guessLang(javaSrc) === 'java', 'guessLang: скетч Processing → java');
      ok(IDE.app.guessLang('def setup():\n    print(1)\n') === 'python', 'guessLang: python остаётся python');
      ok(IDE.app.guessLang('#include <stdio.h>\nint main() { return 0; }\n') === 'c', 'guessLang: C остаётся C');
      // сценарий жалобы: python + java-код → подсказка в консоли при запуске
      IDE.app.setLanguage('python');
      IDE.editor.setText(javaSrc);
      IDE.app.run();
      setTimeout(function () {
        const con = w.document.getElementById('consoleOut').textContent;
        (function waitHint(n2) {
          const con2 = w.document.getElementById('consoleOut').textContent;
          if (con2.indexOf('похоже на язык') < 0 && con2.indexOf('looks like') < 0 && n2 < 20) {
            return setTimeout(function () { waitHint(n2 + 1); }, 500);
          }
          const con = w.document.getElementById('consoleOut').textContent;
          ok(con.indexOf('похоже на язык') >= 0 || con.indexOf('looks like') >= 0,
            'запуск с неверным языком: в консоли подсказка о языке');
        })(0);
        // вставка: модаль с предложением переключить
        IDE.ui.closeAllModals();
        IDE.app._langHintPair = null;
        IDE.app.langHintOnPaste(javaSrc);
        const modal = w.document.querySelector('#modalRoot .modal');
        ok(!!modal, 'вставка кода другого языка: модаль-подсказка появилась');
        // переключение → программа работает
        IDE.ui.closeAllModals();
        IDE.app.setLanguage('java');
        IDE.app.run();
        setTimeout(function () {
          ok(IDE.gfx.frameCount > 10, 'после переключения языка rotatexy анимируется (кадров > 10)', IDE.gfx.frameCount);
          console.log('── Тур 43: String/char-механика ──');
          console.log(fail === 0 ? '═ Тур 43: все проверки пройдены ═' : '✗ ПРОВАЛЕНО: ' + fail + ' из ' + (pass + fail));
          process.exit(fail === 0 ? 0 : 1);
        }, 1500);
      }, 800);
      return;
    }
    const nm = names[i];
    IDE.app.setLanguage('java');
    IDE.editor.setText(fs.readFileSync(path.join(__dirname, '_t43', nm + '.pde'), 'utf8'));
    IDE.app.run();
    setTimeout(function () {
      const con = w.document.getElementById('consoleOut').textContent;
      const bad = con.split('\n').filter(l => /[✗⚠]|Ошибка|не определен/i.test(l));
      ok(bad.length === 0, nm + ': ошибок в консоли нет', bad[0] || '');
      if (nm === 'mandelbrot') {
        const pc = IDE.gfx.pixelsColor;
        ok(pc && pc.length === 230400, 'mandelbrot: pixels[] полный (640×360)', pc && pc.length);
        let nw = 0; for (let k = 0; k < pc.length; k += 499) if (!/255,\s*255,\s*255/.test(pc[k])) nw++;
        ok(nw > 100, 'mandelbrot: цвета множества записаны в pixels[]', nw);
      } else {
        ok(IDE.gfx.frameCount > 10, nm + ': анимация идёт (кадров > 10)', IDE.gfx.frameCount);
      }
      next(i + 1);
    }, nm === 'mandelbrot' ? 8000 : 1000);
  })(0);
})();
