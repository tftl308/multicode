/* Тур 27: консоль-REPL — выражение вычисляется на языке программы
 * в контексте живых переменных последнего запуска (height, frameCount, x*2).
 * Запуск: node tests/test-repl.js */
'use strict';
const fs = require('fs'), path = require('path');
const { JSDOM } = require(path.join(__dirname, '..', 'node_modules', 'jsdom'));
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true });
const w = dom.window;
const step = (ms) => new Promise(r => setTimeout(r, ms));

let fails = 0;
const ok = (c, n, extra) => { console.log((c ? '✓' : '✗ FAIL') + ' ' + n + (extra ? ' → ' + extra : '')); if (!c) fails++; };

(async () => {
  await step(1100);
  const IDE = w.IDE;
  const cout = () => w.document.getElementById('consoleOut').textContent;

  // 1) до запуска — подсказка
  IDE.app.S = null;
  IDE.app.consoleEval('x');
  await step(200);
  ok(/Сначала запустите/.test(cout().slice(-120)) || /Run the program first/.test(cout().slice(-120)), 'до запуска: подсказка «сначала запустите»');

  // 2) python: переменные и арифметика
  IDE.editor.setText('x = 5\ndef setup():\n    size(300, 200)\ndef draw():\n    fill("tomato")\n    circle(100, 100, 20)\n');
  IDE.app.run();
  await step(900);
  const before = cout().length;
  IDE.app.consoleEval('x * 2');
  await step(250);
  ok(/\n10\n|10\s*$/.test(cout().slice(before)), 'python: x*2 → 10', cout().slice(before - 2, before + 30).replace(/\n/g, '⏎'));

  // 3) height — живой геттер холста (каждый consoleWrite — свой div, поэтому textContent без \n)
  const b3 = cout().length;
  IDE.app.consoleEval('height');
  await step(250);
  const h3 = cout().slice(b3);
  ok(/height/.test(h3) && /200/.test(h3) && !/не определена/.test(h3), 'python: height → 200 (size 300x200)', h3.slice(0, 30));

  // 4) frameCount — растёт во время анимации
  await step(600);
  const b4 = cout().length;
  IDE.app.consoleEval('frameCount');
  await step(250);
  const h4 = cout().slice(b4);
  const m4 = /frameCount\s*(\d+)/.exec(h4);
  ok(!!m4 && +m4[1] > 0, 'python: frameCount > 0 во время анимации', h4.slice(0, 30));

  // 5) ошибочное выражение — дружелюбно, без краха
  const b5 = cout().length;
  IDE.app.consoleEval('несуществующая +');
  await step(250);
  const tail5 = cout().slice(b5);
  ok(/✗/.test(tail5) || /Ошибк/.test(tail5), 'ошибочное выражение: сообщение об ошибке', tail5.slice(0, 40).replace(/\n/g, '⏎'));

  // 6) ввод через поле консоли (интеграция UI)
  IDE.app.stop();
  IDE.editor.setText('y = 7\n');
  IDE.app.run();
  await step(700);
  const cin = w.document.getElementById('consoleInput');
  cin.value = 'y + 1';
  cin.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await step(300);
  ok(/\n8(\n|$)/.test(cout().slice(-40)) || /8\s*$/.test(cout().slice(-10)), 'поле консоли: y+1 → 8', cout().slice(-30).replace(/\n/g, '⏎'));

  // 7) 1С: выражение на языке программы
  IDE.app.setLanguage('onesc');
  IDE.editor.setText('з = 21\nСообщить("го");');
  IDE.app.run();
  await step(700);
  const b7 = cout().length;
  IDE.app.consoleEval('з * 2');
  await step(300);
  ok(/42/.test(cout().slice(b7)), '1С: з*2 → 42 (выражение на языке программы)', cout().slice(b7, b7 + 30).replace(/\n/g, '⏎'));

  console.log(fails ? '✗ ПРОВАЛОВ: ' + fails : '═ КОНСОЛЬ-REPL: ВСЕ ПРОБЫ ЗЕЛЁНЫЕ ═');
  dom.window.close();
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('CRASH:', e); process.exit(2); });
