/* Тур 36 — реальный Chrome: раскладка 561–800px (редактор не перекрывает консоль)
 * и комментарии примеров под строками в живом интерфейсе. */
'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');
const CANDIDATES = ['/tmp/pptr/chrome-headless-shell-linux64/chrome-headless-shell', '/tmp/pptr/chrome-headless-shell/linux-153.0.8010.52/chrome-headless-shell-linux64/chrome-headless-shell'];
const CHROME = CANDIDATES.find(c => { try { return fs.existsSync(c); } catch (e) { return false; } });
const URL = 'file://' + path.join(__dirname, '..', 'index.html');
if (!CHROME) { console.log('⚠ chrome-headless-shell недоступен — пропуск'); process.exit(0); }
let fails = 0;
const ok = (c, n) => { console.log((c ? '  ✓ ' : '  ✗ FAIL ') + n); if (!c) fails++; };
(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-gpu'], defaultViewport: { width: 700, height: 640 } });
  console.log('── 1. Раскладка 561–800px (реальная геометрия) ──');
  for (const [w, h] of [[561, 640], [640, 700], [700, 640], [799, 900], [400, 700]]) {
    const page = await browser.newPage();
    await page.setViewport({ width: w, height: h });
    await page.goto(URL, { waitUntil: 'load' });
    await new Promise(r => setTimeout(r, 800));
    const g = await page.evaluate(() => {
      const ep = document.querySelector('#editorPane').getBoundingClientRect();
      const cp = document.querySelector('#canvasPane').getBoundingClientRect();
      const bp = document.querySelector('#bottomPane').getBoundingClientRect();
      return { epBot: Math.round(ep.bottom), cpTop: Math.round(cp.top), cpBot: Math.round(cp.bottom), bpTop: Math.round(bp.top), scroll: document.documentElement.scrollHeight, vh: innerHeight };
    });
    const okP = g.epBot <= g.cpTop + 1 && g.cpBot <= g.bpTop + 1 && g.scroll <= g.vh + 2;
    ok(okP, w + '×' + h + ': редактор до ' + g.epBot + ' ≤ холст ' + g.cpTop + ', холст до ' + g.cpBot + ' ≤ консоль ' + g.bpTop + ', scroll ' + g.scroll + '/' + g.vh);
    await page.close();
  }
  console.log('── 2. Комментарии под строками (живой редактор) ──');
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  await page.goto(URL, { waitUntil: 'load' });
  await new Promise(r => setTimeout(r, 1000));
  let st = await page.evaluate(() => {
    IDE.app.setLanguage('python');
    IDE.editor.setText(IDE.examples.python.filter(e => e.name === 'Графические примитивы')[0].code);
    IDE.app.state.projectName = null;
    IDE.app.saveCurrent();
    const lines = IDE.editor.getText().split('\n');
    // пара: код fill(...) и следующая строка — комментарий с сутью
    let pair = 0;
    for (let i = 0; i < lines.length; i++) {
      if (/\bfill\s*\(/.test(lines[i]) && (lines[i + 1] || '').trim().charAt(0) === '#') pair++;
    }
    return { pair, total: lines.length };
  });
  ok(st.pair >= 5, 'пример «Примитивы»: ' + st.pair + ' строк fill с комментарием ПОД строкой (всего строк ' + st.total + ')');
  st = await page.evaluate(() => {
    // текст редактора не перекрывает панели: текстовая область внутри editorPane
    const ta = document.querySelector('#editor').getBoundingClientRect();
    const ep = document.querySelector('#editorPane').getBoundingClientRect();
    return { taBot: Math.round(ta.bottom), epBot: Math.round(ep.bottom) };
  });
  ok(st.taBot <= st.epBot + 2, 'текстовая область внутри редактора: ' + st.taBot + ' ≤ ' + st.epBot);
  console.log(fails ? '✗ провалов: ' + fails : '═ ТУР 36 (реальный Chrome): ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ ═');
  await browser.close();
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(2); });
