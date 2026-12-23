/* Тур 28 (п.1): загрузка проекта с файлами.
 * В «Открыть» можно выделить код + картинки/тексты: файлы, чьи имена
 * упомянуты в коде (loadImage/loadStrings, в той же папке или по
 * относительному пути), попадают в «Файлы проекта» СТРОГО по именам из кода.
 * Не упомянутые файлы не добавляются; отсутствующие — подсказка.
 * Запуск: node tests/test-load-assets.js */
'use strict';
const fs = require('fs'), path = require('path');
const { JSDOM } = require(path.join(__dirname, '..', 'node_modules', 'jsdom'));
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true });
const w = dom.window;
const step = (ms) => new Promise(r => setTimeout(r, ms));

let fails = 0;
const ok = (c, n, extra) => { console.log((c ? '✓' : '✗ FAIL') + ' ' + n + (extra ? ' → ' + extra : '')); if (!c) fails++; };

// минимальный настоящий PNG (1×1, прозрачный) — чтобы FileReader дал data:image/png
const PNG1x1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

(async () => {
  await step(1100);
  const IDE = w.IDE;
  const F = w.File;
  const code = 'img = loadImage("cat.png")\nbg = loadImage("img/bg.jpg")\ndata = loadStrings("notes.txt")\nprint(1)\n';

  const files = [
    new F([code], 'demo.py', { type: 'text/x-python' }),
    new F([PNG1x1], 'cat.png', { type: 'image/png' }),
    new F([PNG1x1], 'bg.jpg', { type: 'image/jpeg' }),
    new F(['hello'], 'notes.txt', { type: 'text/plain' }),
    new F([PNG1x1], 'extra.png', { type: 'image/png' })   // не упомянут в коде
  ];
  IDE.app.loadFiles(files);
  await step(900);

  ok(IDE.editor.getText().replace(/\r/g, '') === code, 'код загружен в редактор');
  ok(IDE.app.state.lang === 'python', 'язык определён по расширению .py');
  const names = (IDE.app.state.assets || []).map(a => a.name).sort();
  ok(names.join(',') === 'cat.png,img/bg.jpg,notes.txt',
    'файлы добавлены СТРОГО по именам из кода (bg.jpg → «img/bg.jpg»)', names.join(','));

  const cat = IDE.store.assets.get('cat.png');
  const bg = IDE.store.assets.get('img/bg.jpg');
  const txt = IDE.store.assets.get('notes.txt');
  ok(cat && cat.type === 'image' && /^data:image/.test(cat.data), 'cat.png — картинка (data-URI)');
  ok(bg && bg.type === 'image', 'img/bg.jpg — под именем-путём из кода');
  ok(txt && txt.type === 'text' && txt.data === 'hello', 'notes.txt — текст (loadStrings)');
  ok(IDE.store.assets.get('extra.png') === null, 'не упомянутый extra.png НЕ добавлен');

  // рантайм находит картинку по имени из кода
  const a2 = IDE.store.assets.get('cat.png');
  ok(a2 === cat, 'store.assets — тот же реестр, что у loadImage()');

  // ── нет файлов-кандидатов: подсказка с именами ──
  const cout0 = w.document.getElementById('consoleOut').textContent.length;
  IDE.app.loadFiles([new F(['loadImage("dog.png")\ncircle(10, 10, 5)\n'], 'solo.py', { type: 'text/x-python' })]);
  await step(700);
  const cout = w.document.getElementById('consoleOut').textContent.slice(cout0);
  ok(/dog\.png/.test(cout) && /Файлы проекта|Не найдены/.test(cout), 'одиночный код с loadImage: подсказка про dog.png', cout.slice(0, 60));

  // повторная загрузка: старые ассеты не протекают в новый проект
  ok((IDE.app.state.assets || []).length === 0, 'новый проект стартует с чистым списком файлов');

  console.log(fails ? '\n✗ ПРОВАЛЕНО: ' + fails : '\n═ ЗАГРУЗКА ПРОЕКТА С ФАЙЛАМИ: ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ ═');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(2); });
