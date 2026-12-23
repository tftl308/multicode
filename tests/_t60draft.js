// тур 60: два МультиКод в одном браузере — черновик не затирается и восстанавливается ЦЕЛИКОМ
'use strict';
const puppeteer = require('puppeteer-core');
(async () => {
  const b = await puppeteer.launch({ executablePath: '/tmp/pptr153/chrome-headless-shell-linux64/chrome-headless-shell', args: ['--no-sandbox','--disable-gpu','--disable-dev-shm-usage'] });
  // ── вкладка A: работа с проектом ──
  const A = await b.newPage();
  A.on('dialog', d => d.accept());
  await A.goto('file://' + __dirname + '/../index.html', { waitUntil: 'load' });
  await A.waitForFunction('window.IDE && IDE.app && IDE.editor && IDE.editor.ta', { timeout: 20000 });
  await A.evaluate(() => {
    IDE.app.state.projectName = 'МояИгра';       // именованный проект
    IDE.editor.setText('# ПРОЕКТ A — важная работа\nx = 42\n');
    IDE.app.flushEditor();
  });
  console.log('[0s] A: код введён; ждём настоящий интервальный автосейв черновика (60 с)...');
  await new Promise(r => setTimeout(r, 68000));
  const d1 = await A.evaluate(() => { const d = JSON.parse(localStorage.getItem('multicode_draft')); return { code: d.code.split('\n')[0], projectName: d.projectName }; });
  console.log('[68s] A: черновик = ' + JSON.stringify(d1));
  // ── вкладка B ──
  const B = await b.newPage();
  B.on('dialog', d => d.accept());
  await B.goto('file://' + __dirname + '/../index.html', { waitUntil: 'load' });
  await B.waitForFunction('window.IDE && IDE.app && IDE.editor && IDE.editor.ta', { timeout: 20000 });
  await new Promise(r => setTimeout(r, 700));
  const offer = await B.evaluate(() => !!Array.from(document.querySelectorAll('button')).find(x => /Восстановить/.test(x.textContent)));
  console.log('[69s] B: предложение восстановления: ' + offer);
  console.log('[69s] ждём 70 с — интервал B НЕ должен затереть черновик A...');
  await new Promise(r => setTimeout(r, 70000));
  const d2 = await B.evaluate(() => { const d = JSON.parse(localStorage.getItem('multicode_draft')); return { code: d.code.split('\n')[0], projectName: d.projectName }; });
  console.log('[139s] черновик после 70с простоя B: ' + JSON.stringify(d2) + (d2.code.indexOf('ПРОЕКТ A') >= 0 ? '  ✓ НЕ ЗАТЁРТ' : '  ✗ ЗАТЁРТ!'));
  // ── B восстанавливает ──
  await B.evaluate(() => { const rb = Array.from(document.querySelectorAll('button')).find(x => /Восстановить/.test(x.textContent)); if (rb) rb.click(); });
  await new Promise(r => setTimeout(r, 700));
  const after = await B.evaluate(() => ({
    code: IDE.editor.getText().split('\n')[0],
    projectName: IDE.app.state.projectName
  }));
  console.log('[140s] B: после клика «Восстановить»: код=' + JSON.stringify(after.code) + ' проект=' + JSON.stringify(after.projectName));
  // ── B закрыл модал ранее? проверяем повторное предложение после F5 ──
  const B2 = await b.newPage();
  B2.on('dialog', d => d.accept());
  await B2.goto('file://' + __dirname + '/../index.html', { waitUntil: 'load' });
  await B2.waitForFunction('window.IDE && IDE.app && IDE.editor && IDE.editor.ta', { timeout: 20000 });
  await new Promise(r => setTimeout(r, 700));
  const d3 = await B2.evaluate(() => localStorage.getItem('multicode_draft') || 'НЕТ');
  console.log('[141s] черновик после восстановления (должен быть удалён): ' + (d3 === 'НЕТ' ? 'удалён ✓' : 'ЖИВ ✗'));
  await b.close();
  process.exit(d2.code.indexOf('ПРОЕКТ A') >= 0 && after.code.indexOf('ПРОЕКТ A') >= 0 ? 0 : 1);
})();
