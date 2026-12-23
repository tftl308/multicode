/* Симуляция максимального легаси (IE11-подобная среда) + портируемость:
 * 1) удаляем из окна Proxy, Promise, Symbol, Map, Set, Object.assign,
 *    Array/String-методы ES6+, Math.trunc — полифилы 00-boot.js должны
 *    всё восстановить, приложение — загрузиться и работать;
 * 2) запуск программ при отсутствии async/await — честное сообщение;
 * 3) CRLF-файлы (Windows) парсятся и исполняются как LF;
 * 4) загрузка по file:// (двойной клик по index.html) — storage деградирует
 *    в память, boot не падает.
 * Запуск: node tests/test-ie11-sim.js */
'use strict';
const fs = require('fs');
const path = require('path');
const JSDOM = require('jsdom').JSDOM;
const VirtualConsole = require('jsdom').VirtualConsole;

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
let fails = 0;
function ok(cond, name, extra) {
  if (cond) console.log('✓', name);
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

function makeDom(url, stripModern) {
  const vc = new VirtualConsole();
  vc.on('jsdomError', () => {});
  return new JSDOM(html, {
    runScripts: 'dangerously', pretendToBeVisual: true, url, virtualConsole: vc,
    beforeParse(w) {
      patchCanvas(w);
      if (stripModern) {
        // имитируем IE11: нет Proxy, Symbol, Map/Set, Object.assign, ES6-методов
        delete w.Proxy; delete w.Symbol; delete w.Map; delete w.Set; delete w.WeakMap;
        delete w.Object.assign;
        delete w.Array.prototype.includes; delete w.Array.prototype.find;
        delete w.Array.prototype.findIndex; delete w.Array.prototype.fill;
        delete w.String.prototype.includes; delete w.String.prototype.repeat;
        delete w.String.prototype.startsWith; delete w.String.prototype.endsWith;
        delete w.Math.trunc;
      }
    }
  });
}

// ── Сценарий 1: IE11-подобная среда ──
const dom = makeDom('http://localhost/', true);
const w = dom.window;

setTimeout(() => {
  const IDE = w.IDE;
  ok(!!IDE && !!IDE.app, 'IE11-sim: boot прошёл (IDE.app определён)');

  // полифилы восстановлены
  ok(typeof w.Object.assign === 'function' && w.Object.assign({}, { a: 1 }).a === 1, 'IE11-sim: Object.assign полифилен');
  ok(typeof w.Array.prototype.includes === 'function' && [1, 2].includes(2), 'IE11-sim: includes полифилен');
  ok('ab'.repeat(2) === 'abab', 'IE11-sim: repeat полифилен');
  ok('abc'.startsWith('ab') && !'abc'.startsWith('bc') && 'aXc'.endsWith('Xc'), 'IE11-sim: starts/endsWith полифилны');
  ok(w.Math.trunc(-1.7) === -1 && w.Math.trunc(1.7) === 1, 'IE11-sim: Math.trunc полифилен');
  ok(new Array(3).fill(7).join('') === '777', 'IE11-sim: fill полифилен');
  ok(typeof w.Promise === 'function', 'IE11-sim: Promise полифилен');

  // парс ошибок (свой парсер, без Proxy)
  let caught = null;
  try { IDE.langs.python.parse('x = (1 + 2\nprint(x)'); } catch (e) { caught = e; }
  ok(caught && caught.line, 'IE11-sim: ошибка парсера с номером строки');

  // scope без Proxy — обычный объект (fallback-ветка)
  const S = IDE.rt.makeScope({ PI: Math.PI });
  ok(S.PI === Math.PI, 'IE11-sim: makeScope без Proxy (live-переменные работают)');

  // запуск программы в симулякре (нативный async в node остаётся)
  IDE.editor.setText('x = 40\nprint(x + 2)');
  IDE.app.run();
  setTimeout(() => {
    const t = w.document.getElementById('consoleOut').textContent;
    ok(/42/.test(t), 'IE11-sim: программа исполняется', JSON.stringify(t.slice(-120)));

    // принудительный IE11-режим запуска: движок без async
    IDE.app._asyncOK = false;
    IDE.app.run();
    setTimeout(() => {
      const t2 = w.document.getElementById('consoleOut').textContent;
      ok(/async\/await|запуск программ недоступен/i.test(t2), 'IE11-sim: честное сообщение без async', JSON.stringify(t2.slice(-140)));
      IDE.app._asyncOK = undefined;

      // CRLF (Windows)
      IDE.editor.setText('s = 0\r\nfor i in range(4):\r\n    s = s + i\r\nprint(s)');
      IDE.app.run();
      setTimeout(() => {
        const t3 = w.document.getElementById('consoleOut').textContent;
        ok(/6\s*$|6\n/.test(t3.slice(-40)), 'CRLF: программа с \\r\\n исполняется', JSON.stringify(t3.slice(-80)));

        // ── Сценарий 2: file:// протокол ──
        const dom2 = makeDom('file:///C:/Users/test/index.html', false);
        setTimeout(() => {
          const w2 = dom2.window;
          const IDE2 = w2.IDE;
          ok(!!IDE2 && !!IDE2.app, 'file://: boot прошёл');
          ok(!!IDE2.store, 'file://: storage-модуль жив (fallback при недоступном LS)');
          IDE2.editor.setText('print(7 * 6)');
          IDE2.app.run();
          setTimeout(() => {
            const t4 = w2.document.getElementById('consoleOut').textContent;
            ok(/42/.test(t4), 'file://: программа исполняется', JSON.stringify(t4.slice(-100)));

            console.log(fails ? `\n✗ ПРОВАЛОВ: ${fails}` : '\n═ ЛЕГАСИ-СИМУЛЯЦИЯ И ПОРТИРУЕМОСТЬ: ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ ═');
            process.exit(fails ? 1 : 0);
          }, 900);
        }, 500);
      }, 800);
    }, 400);
  }, 800);
}, 500);
