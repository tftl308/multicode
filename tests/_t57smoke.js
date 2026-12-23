// тур 57: браузерный дым — загрузка «папки» (файлы с webkitRelativePath):
// файлы классов открываются вкладками, программа рисует классом из вкладки
const puppeteer = require('puppeteer-core');

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/tmp/pptr153/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-gpu'], defaultViewport: { width: 1280, height: 860 }
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto('file:///home/user/multicode/index.html', { waitUntil: 'load' });
  await new Promise(r => setTimeout(r, 900));

  const r = {};
  // «папка» bouncy/: bouncy.pyde + ball.py (класс) + util.py (не-класс)
  await page.evaluate(() => {
    const mk = (parts, name, rel) => {
      const f = new File(parts, name, { type: 'text/plain' });
      Object.defineProperty(f, 'webkitRelativePath', { value: rel });
      return f;
    };
    IDE.app.loadFiles([
      mk(['b = Ball(40)\n\ndef setup():\n    size(300, 300)\n\ndef draw():\n    background("mintcream")\n    fill("tomato")\n    circle(150, 150, b.size())\n'], 'bouncy.pyde', 'bouncy/bouncy.pyde'),
      mk(['class Ball:\n    def __init__(self, r):\n        self.r = r\n    def size(self):\n        return self.r * 3\n'], 'ball.py', 'bouncy/ball.py'),
      mk(['def util():\n    return 1\n'], 'util.py', 'bouncy/util.py')
    ]);
  });
  await new Promise(r2 => setTimeout(r2, 1200));

  r.afterLoad = await page.evaluate(() => ({
    project: IDE.app.state.projectName,
    main: IDE.app.state.mainName,
    editorFirstLine: IDE.editor.getText().split('\n')[0],
    tabs: (IDE.app.state.tabs || []).map(t => t.name),
    active: IDE.app.state.activeTab,
    tabBar: Array.from(document.querySelectorAll('#tabBar .tab')).map(t => t.textContent.replace('●', '').trim()),
    consoleTail: document.querySelector('#consoleOut').textContent.split('\n').filter(l => /не открыт|вкладками/.test(l)).join(' | ')
  }));

  // запуск: круг размером с класс из вкладки
  await page.evaluate(() => IDE.app.run());
  await new Promise(r2 => setTimeout(r2, 2000));
  r.canvas = await page.evaluate(() => {
    const c = document.querySelector('#canvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let lit = 0;
    for (let i = 0; i < d.length; i += 4)
      if (Math.abs(d[i] - 245) + Math.abs(d[i + 1] - 255) + Math.abs(d[i + 2] - 250) > 60) lit++;
    return { w: c.width, h: c.height, pct: (100 * lit / (c.width * c.height)).toFixed(2) };
  });

  // клик по вкладке ball.py — редактор показывает класс
  await page.evaluate(() => {
    const el = Array.from(document.querySelectorAll('#tabBar .tab')).find(t => t.textContent.indexOf('ball.py') >= 0);
    el.click();
  });
  await new Promise(r2 => setTimeout(r2, 300));
  r.switch = await page.evaluate(() => ({ active: IDE.app.state.activeTab, first: IDE.editor.getText().split('\n')[0] }));

  await page.screenshot({ path: '/tmp/folder57.png' });
  console.log(JSON.stringify(r, null, 1).slice(0, 1200));
  const okAll =
    r.afterLoad.project === 'bouncy' && r.afterLoad.main === 'bouncy.pyde' &&
    r.afterLoad.editorFirstLine === 'b = Ball(40)' &&
    r.afterLoad.tabs.join(',') === 'ball.py' && r.afterLoad.active === null &&
    r.afterLoad.tabBar[0] === 'bouncy.pyde' && r.afterLoad.tabBar[1].indexOf('ball.py') === 0 &&
    /util\.py — не открыт/.test(r.afterLoad.consoleTail) &&
    r.canvas.w === 300 && parseFloat(r.canvas.pct) > 1.5 &&
    r.switch.active === 'ball.py' && r.switch.first === 'class Ball:' &&
    errors.length === 0;
  console.log('ошибки страницы: ' + (errors.length ? errors.slice(0, 3).join(' | ') : 'нет'));
  console.log(okAll ? '✓ загрузка папки: классы открываются вкладками и работают' : '✗ что-то не так');
  await browser.close();
  process.exit(okAll ? 0 : 1);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
