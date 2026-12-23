/* Тур 28 (п.6): экспорт.
 * Порядок кнопок: 1) ZIP-проект, 2) исходный код, 3) PNG.
 * Исходник: python → .pyde, java → .pde (Processing-скетчи); остальным —
 * родное расширение + комментарий-заголовок «код для МультиКод, на родном
 * ядре не запустится». README в ZIP — «создан в МультиКод».
 * Запуск: node tests/test-export-order.js */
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

  // ── порядок кнопок в диалоге экспорта ──
  IDE.ui.openExportDialog();
  const btns = Array.prototype.slice.call(w.document.querySelectorAll('.modal .modal-body .tb-btn'))
    .map(b => b.textContent.replace(/^[^\w📄🗜🖼📦📁🔗]+\s*/, '').trim());
  /* тур 32 (задание 2): в экспорте только ZIP + PNG + файл проекта */
  ok(/ZIP/i.test(btns[0]), 'кнопка 1 — ZIP-архив (код + файлы + HTML, время в имени)', btns[0]);
  ok(/PNG/i.test(btns[1]), 'кнопка 2 — картинка PNG', btns[1]);
  ok(/файл проекта/i.test(btns[2]) && /pyde/i.test(btns[2]), 'кнопка 3 — файл проекта (.pyde/.pde)', btns[2]);
  ok(btns.length === 3, 'ровно 3 кнопки экспорта (тур 32)', btns.join(' | '));
  IDE.ui.closeAllModals();

  // ── исходник: расширения и заголовки ──
  IDE.app.state.projectName = 'demo';
  IDE.editor.setText('circle(100, 100, 50)');

  IDE.app.setLanguage('python');
  let info = IDE.app.sourceExportInfo();
  ok(info.name === 'demo.pyde' && !info.note, 'python → demo.pyde (Processing-скетч), без примечания', info.name);

  IDE.app.setLanguage('java');
  info = IDE.app.sourceExportInfo();
  ok(info.name === 'demo.pde' && !info.note, 'java → demo.pde (Processing-скетч), без примечания', info.name);

  IDE.app.setLanguage('pascal');
  info = IDE.app.sourceExportInfo();
  ok(info.name === 'demo.pas' && info.note && /^\/\/ Код экспортирован из МультиКод/.test(info.text),
    'pascal → demo.pas + заголовок «для МультиКод»', info.text.split('\n')[0]);

  IDE.app.setLanguage('kumir');
  info = IDE.app.sourceExportInfo();
  ok(info.name === 'demo.kum' && /^\| Код экспортирован из МультиКод/.test(info.text),
    'кумир → demo.kum + «|»-заголовок', info.text.split('\n')[0]);

  IDE.app.setLanguage('onesc');
  info = IDE.app.sourceExportInfo();
  ok(info.name === 'demo.bsl' && /^\/\/ Код экспортирован из МультиКод/.test(info.text),
    '1С → demo.bsl + «//»-заголовок', info.text.split('\n')[0]);

  IDE.app.setLanguage('c');
  info = IDE.app.sourceExportInfo();
  ok(info.note && /не запустится/.test(info.text), 'C → примечание «на родном ядре не запустится»');

  IDE.app.setLanguage('javascript');
  info = IDE.app.sourceExportInfo();
  ok(info.name === 'demo.js' && info.note, 'JS → demo.js + примечание');

  // заголовок обязан парситься обратно родным парсером (roundtrip загрузки)
  const NATIVE = {
    pascal: 'begin\n  circle(100, 100, 50);\nend.',
    kumir: 'алг\nнач\n  circle(100, 100, 50)\nкон',
    c: 'circle(100, 100, 50);',
    onesc: 'circle(100, 100, 50)',
    javascript: 'circle(100, 100, 50);'
  };
  for (const L of Object.keys(NATIVE)) {
    IDE.app.setLanguage(L);
    IDE.editor.setText(NATIVE[L]);
    const inf = IDE.app.sourceExportInfo();
    let parsed = true, emsg = '';
    try { IDE.langs[L].parse(inf.text); } catch (e) { parsed = false; emsg = e.msg || e.message; }
    ok(parsed, L + ': файл с заголовком парсится родным парсером (можно открыть обратно)', emsg.slice(0, 60));
  }

  // ── README в ZIP ──
  IDE.app.setLanguage('python');
  const rm = IDE.app.zipReadme('python', 'py', [{ name: 'cat.png' }]);
  ok(/создан в МультиКод/.test(rm), 'README в ZIP: «Проект создан в МультиКод IDE»');
  ok(/cat\.png/.test(rm), 'README перечисляет файлы проекта');

  IDE.app.setLanguage('python');
  console.log(fails ? '\n✗ ПРОВАЛЕНО: ' + fails : '\n═ ЭКСПОРТ: ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ ═');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(2); });
