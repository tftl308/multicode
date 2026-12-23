/* ═══ РЕВЬЮЕР А «ПРОДУКТ» — тур 33 ═══ */
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');
const html = fs.readFileSync('index.html', 'utf8');
const vc = new VirtualConsole();
vc.on('jsdomError', () => {});
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole: vc });
const w = dom.window;
let p = 0;
const F = (s, t) => { if (s === 'P') p++; console.log('[' + s + '] ' + t); };
const step = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  await step(500);
  const IDE = w.IDE;
  const $ = s => w.document.querySelector(s);
  const $$ = s => Array.prototype.slice.call(w.document.querySelectorAll(s));

  // 1. справка: 5 вкладок
  IDE.ui.openHelp();
  const tabs = $$('.mtab').map(t => t.textContent.trim());
  F(tabs.length === 5 && tabs[1] === 'Цвета' ? 'ok' : 'P', 'справка: вкладки ' + tabs.join(' | '));
  for (const t of tabs) { $$('.mtab').find(x => x.textContent.trim() === t).click(); await step(50);
    if (!$('.modal-body').textContent.trim()) F('P', 'пустая вкладка ' + t); }
  // вкладка Цвета: генератор + пантон + копирование + клик по пантону
  $$('.mtab').find(x => x.textContent.trim() === 'Цвета').click();
  await step(80);
  const colorsTxt = $('.modal-body').textContent;
  F($('input[type="color"]') !== null, 'цвета: генератор открыт всегда');
  F((colorsTxt.match(/Ушко медведя|Звёзды в шоке|Влюблённая жаба/g) || []).length === 3, 'цвета: пантон-10 юзера');
  const chip = $$('[style*="--c:"]').length || $$('.pantone-chip, .chip, [data-hex]').length;
  const copyBtns = $$('.modal-body button').filter(b => /Копировать/.test(b.textContent));
  F(copyBtns.length >= 5, 'цвета: кнопок копирования ' + copyBtns.length);
  IDE.ui.closeAllModals();

  // 2. EN: смена языка через настройки (канонический путь)
  IDE.i18n.setLang('en');
  IDE.ui.openHelp(); await step(80);
  const enTabs = $$('.mtab').map(t => t.textContent.trim());
  F(/Colors/.test(enTabs.join()), 'EN: вкладки ' + enTabs.join(' | '));
  IDE.ui.closeAllModals();
  IDE.i18n.setLang('ru');

  // 3. примеры: все 63 открываются канонически и запускаются
  let ran = 0, errs = 0;
  for (const L of Object.keys(IDE.examples)) {
    for (const ex of IDE.examples[L]) {
      IDE.app.setLanguage(L);
      IDE.editor.setText(ex.code);
      IDE.app.state.projectName = null;
      IDE.app.saveCurrent();
      IDE.app.run();
      await step(110);
      const cons = ($('#consoleOut') || {textContent:''}).textContent;
      if (/Ошибка синтаксиса|Ошибка выполнения/.test(cons)) { errs++; F('P', 'падает ' + L + '/«' + ex.name + '»: ' + (cons.match(/.{0,40}Ошибка[^]{0,60}/) || [''])[0]); }
      else ran++;
      IDE.app.stop(true);
    }
  }
  F(errs === 0, 'примеры: ' + ran + '/63 запустились без ошибок (' + errs + ' падений)');

  // 4. диалог примеров: список языков (задание 4)
  $('#btnLoad').click(); await step(120);
  $$('.mtab').find(t => /Примеры/.test(t.textContent)).click(); await step(120);
  const sel = $('.modal-body select');
  const opts = sel ? $$('.modal-body option').map(o => o.textContent) : [];
  F(opts.join() === 'Python,Java,JavaScript,C++,Pascal,КуМИР,1С', 'примеры: выбор языка — ' + opts.join(','));  /* тур 34: порядок из ТЗ */
  IDE.ui.closeAllModals();

  // 5. перевод: py→6
  IDE.app.setLanguage('python');
  IDE.editor.setText('def setup():\n    size(400, 300)\n\ndef draw():\n    background(245)\n    circle(mouseX, mouseY, 40)\n');
  IDE.app.saveCurrent();
  let tOk = 0;
  for (const t of ['javascript', 'pascal', 'kumir', 'c', 'java', 'onesc']) {
    try { IDE.translators.translate(IDE.langs.python.parse(IDE.editor.getText()), t); tOk++; }
    catch (e) { F('P', 'перевод py→' + t + ': ' + String(e.message).split('\n')[0].slice(0, 50)); }
  }
  F(tOk === 6, 'перевод py→6: ' + tOk + '/6');

  // 6. экспорт: 3 кнопки, штампы
  IDE.ui.openExportDialog(); await step(80);
  const expBtns = $$('.modal-body button').map(b => b.textContent.trim()).filter(t => t && t !== 'Закрыть');
  F(expBtns.length === 3, 'экспорт: кнопки — ' + expBtns.join(' | '));
  IDE.ui.closeAllModals();
  F(/\.pyde$/.test(IDE.app.sourceExportInfo().name), 'файл проекта: ' + IDE.app.sourceExportInfo().name);

  // 7. проекты: сохранение + пометка о сессии
  IDE.editor.setText('x = 41\nprint(x + 1)');
  IDE.app.state.projectName = null;
  IDE.store.saveProject('ревью-А', { code: IDE.editor.getText(), lang: IDE.app.state.lang });
  $('#btnLoad').click(); await step(120);
  $$('.mtab').find(t => /Проекты/.test(t.textContent)).click(); await step(120);
  const projTxt = $('.modal-body').textContent;
  F(/ревью-А/.test(projTxt), 'проекты: сохранённый в списке');
  F(/закрыли вкладку — они уничтожены/.test(projTxt), 'проекты: пометка о хранении в сессии');
  IDE.ui.closeAllModals();

  // 8. REPL + черновик
  IDE.editor.setText('a = 5\nprint(a)');
  IDE.app.saveCurrent();
  IDE.app.run(); await step(400);
  try { IDE.app.consoleEval('a * 2'); await step(120); F('ok', 'REPL после запуска'); } catch (e) { F('P', 'REPL: ' + e.message.slice(0, 40)); }
  IDE.app.stop(true);

  console.log('═══ Ревьюер А: проблем ' + p + ' ═══');
  process.exit(0);
})().catch(e => { console.log('FAIL', e); process.exit(1); });
