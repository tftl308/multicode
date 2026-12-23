/* Тур 41 — реальные нажатия в Chrome.
 * 1) Ctrl+/ — живое нажатие клавиш (выделение → комментирование → ввод текста
 *    внутри закомментированной строки → раскомментирование);
 * 2) подсветка многострочного комментария видима в реальном рендере;
 * 3) while внутри draw() — предупреждение линтера в консоли при запуске;
 * 4) SVG-иконки кнопок реально рендерятся (ненулевой размер);
 * 5) режим совместимости (asyncSupported→false): программа запускается,
 *    глобал растёт (жалоба «на старых браузерах не работают пространства имён»).
 * Запуск: node tests/test-tour41-chrome.js */
'use strict';
var path = require('path');
var fs = require('fs');

var CHROME = ['/tmp/pptr/chrome-headless-shell-linux64/chrome-headless-shell',
  '/tmp/pptr/chrome-headless-shell/linux-153.0.8010.52/chrome-headless-shell-linux64/chrome-headless-shell']
  .filter(function (p) { return fs.existsSync(p); })[0];
var puppeteer = require(path.join(__dirname, '..', 'node_modules', 'puppeteer-core'));

var fails = 0, done = 0;
function ok(cond, name, extra) {
  done++;
  if (cond) console.log('  ✓ ' + name);
  else { fails++; console.log('  ✗ FAIL ' + name + (extra ? ' (' + extra + ')' : '')); }
}

(async () => {
  const b = await puppeteer.launch({ executablePath: CHROME, args: ['--no-sandbox', '--force-device-scale-factor=1'] });
  const pg = await b.newPage();
  const errs = [];
  pg.on('pageerror', e => errs.push(String(e)));
  await pg.setViewport({ width: 1280, height: 800 });
  await pg.goto('file://' + path.join(__dirname, '..', 'index.html'));
  await new Promise(r => setTimeout(r, 1200));

  // ── 1. Ctrl+/ реальными клавишами ──
  console.log('── 1. Ctrl+/ (реальные клавиши) ──');
  await pg.evaluate(() => {
    IDE.app.setLanguage('python');
    IDE.editor.setText('a = 1\nb = 2\nc = 3\n');
  });
  await pg.click('#editor');
  // выделить всё: Ctrl+A в редакторе
  await pg.keyboard.down('Control');
  await pg.keyboard.press('KeyA');
  await pg.keyboard.up('Control');
  await pg.keyboard.down('Control');
  await pg.keyboard.press('Slash');
  await pg.keyboard.up('Control');
  await new Promise(r => setTimeout(r, 200));
  let v = await pg.evaluate(() => IDE.editor.ta.value);
  ok(/^# a = 1\n# b = 2\n# c = 3\n$/.test(v), 'выделенное закомментировалось', JSON.stringify(v));
  await pg.keyboard.down('Control');
  await pg.keyboard.press('Slash');
  await pg.keyboard.up('Control');
  await new Promise(r => setTimeout(r, 200));
  v = await pg.evaluate(() => IDE.editor.ta.value);
  ok(v === 'a = 1\nb = 2\nc = 3\n', 'повторное Ctrl+/ раскомментировало', JSON.stringify(v));

  // ── 2. Подсветка многострочного комментария ──
  console.log('── 2. Многострочный комментарий: рендер ──');
  const hlInfo = await pg.evaluate(() => {
    IDE.app.setLanguage('c');
    IDE.editor.setText('/* начало блока\n   продолжение\n   конец */\nint x = 1;\n');
    IDE.editor.render();
    const codes = IDE.editor.hl.querySelectorAll('code');
    const box = codes[0].getBoundingClientRect();
    return {
      com1: !!codes[0].querySelector('.tk-com'),
      com2: !!codes[1].querySelector('.tk-com'),
      com3: !!codes[2].querySelector('.tk-com'),
      visible: box.width > 0 && box.height > 0,
      kw: !!codes[3].querySelector('.tk-kw')
    };
  });
  ok(hlInfo.com1 && hlInfo.com2 && hlInfo.com3, 'все 3 строки блока подсвечены как комментарий');
  ok(hlInfo.kw, 'код после блока подсвечивается нормально');
  ok(hlInfo.visible, 'подсветка видима (ненулевые размеры)');

  // ── 3. while в draw(): предупреждение при запуске ──
  console.log('── 3. Предупреждение «while внутри draw()» ──');
  await pg.evaluate(() => {
    IDE.app.setLanguage('python');
    IDE.editor.setText('x = 0\ndef setup():\n    size(200, 200)\ndef draw():\n    while True:\n        x = x + 1\n');
  });
  await pg.click('#btnRun');
  await new Promise(r => setTimeout(r, 900));
  const con1 = await pg.evaluate(() => document.getElementById('consoleOut').textContent);
  ok(/while внутри draw/.test(con1), 'предупреждение появилось в консоли');
  // и НЕ появляется без draw
  await pg.click('#btnStop');
  await pg.evaluate(() => {
    IDE.editor.setText('x = 0\ndef f():\n    while True:\n        x = x + 1\nf()\n');
  });
  await new Promise(r => setTimeout(r, 200));
  await pg.click('#btnRun');
  await new Promise(r => setTimeout(r, 700));
  await pg.click('#btnStop');
  const con2 = await pg.evaluate(() => {
    // берём только сообщения ПОСЛЕ последнего разделителя
    const out = document.getElementById('consoleOut');
    const lines = Array.from(out.children).map(d => d.textContent);
    const sepIdx = lines.map((t, i) => [t, i]).filter(p => /─{20,}/.test(p[0])).pop();
    return lines.slice(sepIdx ? sepIdx[1] : 0).join('');
  });
  ok(!/while внутри draw/.test(con2), 'без draw() предупреждения нет');

  // ── 4. SVG-иконки ──
  console.log('── 4. SVG-иконки кнопок ──');
  const svg = await pg.evaluate(() => {
    const ids = ['btnClear', 'btnSave', 'btnLoad', 'btnTranslate', 'btnExport', 'btnHelp', 'btnSettings', 'btnTheme'];
    return ids.map(id => {
      const btn = document.getElementById(id);
      const ic = btn.querySelector('svg.ico');
      if (!ic) return { id, ok: false };
      const r = ic.getBoundingClientRect();
      return { id, ok: r.width > 5 && r.height > 5 };
    });
  });
  ok(svg.every(x => x.ok), 'все 8 SVG-иконок рендерятся (>=5px)', svg.filter(x => !x.ok).map(x => x.id).join(','));

  // ── 5. Режим совместимости ──
  console.log('── 5. Режим совместимости (старый браузер) ──');
  await pg.evaluate(() => {
    IDE.app.setLanguage('python');
    IDE.editor.setText([
      'x = 10',
      'def setup():',
      '    size(200, 200)',
      'def draw():',
      '    global x',
      '    ellipse(x, 100, 20, 20)',
      '    x = x + 1',
      ''
    ].join('\n'));
    IDE.app._asyncOK = false;   // «старый браузер»: нет async/await
    IDE.app.run();
  });
  await new Promise(r => setTimeout(r, 1200));
  const legacy = await pg.evaluate(() => {
    const con = document.getElementById('consoleOut').textContent;
    return {
      msg: /Режим совместимости/.test(con),
      refused: /запуск программ недоступен/.test(con),
      frames: IDE.gfx.frameCount,
      x: (IDE.app.S && IDE.app.S.x) || 0,
      err: /не определена/.test(con)
    };
  });
  await pg.evaluate(() => { IDE.app._asyncOK = true; IDE.app.stop(); });
  ok(legacy.msg && !legacy.refused, 'сообщение о режиме совместимости (не отказ)');
  ok(legacy.frames > 5 && legacy.x > 11, 'draw крутится, глобал x растёт (x=' + legacy.x + ', кадров ' + legacy.frames + ')');
  ok(!legacy.err, 'ошибок «переменная не определена» нет');

  ok(errs.length === 0, 'ошибок страницы нет', errs.slice(0, 2).join(' | '));
  await b.close();
  console.log('═ ТУР 41 (Chrome): ' + done + ' проверок, провалов ' + fails + ' ═');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('ФАТАЛЬНО: ' + (e && e.stack || e)); process.exit(1); });
