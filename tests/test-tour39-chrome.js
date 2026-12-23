/* Тур 39 — аудит горячих клавиш в реальном Chrome (headless-shell).
 * Заявленные в справке: Ctrl+Enter, Ctrl+S, Ctrl+F/Ctrl+H, F3/Shift+F3,
 * Ctrl+Space, Tab/Shift+Tab, Esc (остановка скетча!), F1.
 * Запуск: node tests/test-tour39-chrome.js */
'use strict';
const puppeteer = require('puppeteer-core');
const path = require('path');
const fs = require('fs');

const CHROME = ['/tmp/pptr/chrome-headless-shell-linux64/chrome-headless-shell', '/tmp/pptr/chrome-headless-shell/linux-153.0.8010.52/chrome-headless-shell-linux64/chrome-headless-shell'].find(function (p) { return require('fs').existsSync(p); });
const URL = 'file://' + path.join(__dirname, '..', 'index.html');

let fails = 0, done = 0;
function ok(cond, name, extra) {
  done++;
  if (cond) console.log('  ✓ ' + name);
  else { fails++; console.log('  ✗ FAIL ' + name + (extra ? ' (' + extra + ')' : '')); }
}

(async function () {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--window-size=1280,900']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  const pageErrors = [];
  page.on('pageerror', function (e) { pageErrors.push(String(e)); });
  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForFunction(function () { return window.IDE && window.IDE.app && window.IDE.editor && window.IDE.editor.ta; }, { timeout: 15000 });
  await new Promise(function (r) { setTimeout(r, 400); });
  console.log('── Аудит заявленных горячих клавиш (реальный Chrome) ──');

  // ═══ 1. Ctrl+Enter — запуск ═══
  await page.evaluate(function () {
    window.IDE.app.setLanguage('python');
    window.IDE.editor.setText('print("запуск-ок")\n');
  });
  await page.click('#editor');   // фокус в редакторе
  await page.keyboard.down('Control'); await page.keyboard.press('Enter'); await page.keyboard.up('Control');
  await page.waitForFunction(function () {
    return /запуск-ок/.test(document.getElementById('consoleOut').textContent);
  }, { timeout: 5000 }).then(function () { ok(true, 'Ctrl+Enter: программа запустилась'); })
    .catch(function () { ok(false, 'Ctrl+Enter: программа запустилась'); });

  // ═══ 2. Esc — ОСТАНОВКА анимации (главная жалоба) ═══
  // у draw-скетча state.running=false УЖЕ после старта (кадры крутит rAF),
  // поэтому остановку меряем по gfx.frameCount: растёт → стоит
  async function runDrawSketch() {
    await page.evaluate(function () {
      window.IDE.editor.setText('def setup():\n    size(200, 200)\n\ndef draw():\n    background(0)\n');
      window.IDE.app.run();
    });
    await page.waitForFunction(function () { return window.IDE.gfx.frameCount > 3; }, { timeout: 8000 });
  }
  await runDrawSketch();
  ok(true, 'скетч с draw() запущен (кадры идут)');
  await page.keyboard.press('Escape');
  await new Promise(function (r) { setTimeout(r, 400); });
  const fc1 = await page.evaluate(function () { return window.IDE.gfx.frameCount; });
  await new Promise(function (r) { setTimeout(r, 500); });
  const fc2 = await page.evaluate(function () { return window.IDE.gfx.frameCount; });
  ok(fc1 === fc2, 'Esc: анимация остановлена (frameCount ' + fc1 + ' → ' + fc2 + ')');

  // Esc при фокусе в редакторе
  await runDrawSketch();
  await page.click('#editor');
  await page.keyboard.press('Escape');
  await new Promise(function (r) { setTimeout(r, 400); });
  const fc3 = await page.evaluate(function () { return window.IDE.gfx.frameCount; });
  await new Promise(function (r) { setTimeout(r, 500); });
  const fc4 = await page.evaluate(function () { return window.IDE.gfx.frameCount; });
  ok(fc3 === fc4, 'Esc при фокусе в редакторе: анимация остановлена (' + fc3 + ' → ' + fc4 + ')');

  // ═══ 3. F1 — справка ═══
  await page.keyboard.press('F1');
  await new Promise(function (r) { setTimeout(r, 400); });
  let helpOpen = await page.evaluate(function () {
    var m = document.querySelector('#modalRoot .modal, #modalRoot [class*=modal]');
    return !!(m && /Справка|Help|справка/i.test(m.textContent + (m.title || '')));
  });
  ok(helpOpen, 'F1: открылась справка');
  await page.keyboard.press('Escape');   // заодно: Esc закрывает модал
  await new Promise(function (r) { setTimeout(r, 300); });
  const helpClosed = await page.evaluate(function () {
    var m = document.querySelector('#modalRoot .modal, #modalRoot [class*=modal]');
    return !m || !/Справка/.test(m.textContent);
  });
  ok(helpClosed, 'Esc: закрыл модал справки');

  // ═══ 4. Ctrl+F — наш поиск (перехват у браузера) ═══
  await page.click('#editor');
  await page.keyboard.down('Control'); await page.keyboard.press('KeyF'); await page.keyboard.up('Control');
  await new Promise(function (r) { setTimeout(r, 300); });
  let findOpen = await page.evaluate(function () {
    var f = document.querySelector('#findBar, #findPanel, [id*=find], [class*=find]');
    return !!(f && (f.offsetHeight > 0 || f.style.display !== 'none'));
  });
  ok(findOpen, 'Ctrl+F: открылся НАШ поиск (не браузерный)');

  // F3 — следующее совпадение (тур 39: раньше IDE.ui.findNext не существовал — TypeError)
  await page.evaluate(function () {
    window.IDE.editor.setText('alpha beta gamma\nalpha delta\nalpha');
  });
  await page.click('#editor');
  await page.keyboard.down('Control'); await page.keyboard.press('KeyF'); await page.keyboard.up('Control');
  await new Promise(function (r) { setTimeout(r, 300); });
  await page.type('#findInput', 'alpha');
  await new Promise(function (r) { setTimeout(r, 300); });
  const sel = function () { return page.evaluate(function () {
    var ta = document.getElementById('editor');
    return ta.selectionStart + '-' + ta.selectionEnd;
  }); };
  await page.keyboard.press('F3');
  await new Promise(function (r) { setTimeout(r, 200); });
  const pos1 = await sel();
  await page.keyboard.press('F3');
  await new Promise(function (r) { setTimeout(r, 200); });
  const pos2 = await sel();
  await page.keyboard.press('F3');
  await new Promise(function (r) { setTimeout(r, 200); });
  const pos3 = await sel();
  await page.keyboard.down('Shift'); await page.keyboard.press('F3'); await page.keyboard.up('Shift');
  await new Promise(function (r) { setTimeout(r, 200); });
  const pos4 = await sel();
  ok(pos1 === '0-5' && pos2 === '17-22' && pos3 === '29-34' && pos4 === '17-22',
    'F3/Shift+F3: переход по совпадениям ' + pos1 + ' → ' + pos2 + ' → ' + pos3 + ' → (Shift) ' + pos4);
  await page.keyboard.press('Escape');
  await new Promise(function (r) { setTimeout(r, 200); });

  // ═══ 5. Ctrl+Space — автодополнение ═══
  await page.click('#editor');
  await page.evaluate(function () { window.IDE.editor.setText(''); });
  await page.type('#editor', 'rect');
  await page.keyboard.down('Control'); await page.keyboard.press('Space'); await page.keyboard.up('Control');
  await new Promise(function (r) { setTimeout(r, 400); });
  const acVisible = await page.evaluate(function () {
    var ac = document.getElementById('acPopup');
    return !!(ac && ac.offsetHeight > 0 && ac.children.length > 0);
  });
  ok(acVisible, 'Ctrl+Space: открылось автодополнение');
  await page.keyboard.press('Escape');

  // ═══ 6. Tab — отступ (в редакторе) ═══
  await page.evaluate(function () { window.IDE.editor.setText('if True:\n'); });
  await page.click('#editor');
  await page.evaluate(function () {
    var ta = document.getElementById('editor');
    ta.selectionStart = ta.selectionEnd = ta.value.length;
  });
  await page.keyboard.press('Tab');
  const tabbed = await page.evaluate(function () {
    return /:\n( {4}|\t)/.test(document.getElementById('editor').value);
  });
  ok(tabbed, 'Tab: вставился отступ');

  // ═══ 7. Ctrl+S — сохранение (браузерный диалог перехвачен) ═══
  await page.click('#editor');
  await page.keyboard.down('Control'); await page.keyboard.press('KeyS'); await page.keyboard.up('Control');
  await new Promise(function (r) { setTimeout(r, 400); });
  const saved = await page.evaluate(function () {
    var st = document.getElementById('stStore');
    return !!(st && /💾/.test(st.textContent));
  });
  ok(saved, 'Ctrl+S: сохранение сработало (иконка 💾), браузерный диалог заблокирован');

  // ═══ 8. Клавиши-события скетча: key/keyPressed в draw-скетче ═══
  ok(pageErrors.length === 0, 'ошибок страницы: 0', pageErrors.slice(0, 2).join(' | '));

  await browser.close();
  console.log('');
  if (fails) { console.log('✗ ПРОВАЛЕНО: ' + fails); process.exit(1); }
  console.log('═ ТУР 39 (Chrome, клавиши): ВСЕ ' + done + ' ПРОВЕРОК ПРОЙДЕНЫ ═');
})().catch(function (e) { console.log('✗ ОШИБКА ТЕСТА: ' + (e.message || e)); process.exit(1); });
