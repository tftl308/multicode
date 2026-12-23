const puppeteer = require('puppeteer-core');
(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/tmp/pptr/chrome-headless-shell/linux-153.0.8010.52/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-gpu'], defaultViewport: { width: 1200, height: 800 }
  });
  const page = await browser.newPage();
  await page.goto('file:///home/user/multicode/index.html', { waitUntil: 'load' });
  await new Promise(r => setTimeout(r, 1000));
  await page.evaluate(() => {
    IDE.app.setLanguage('python');
    IDE.editor.setText('def setup():\n    size(800, 400)\n    background("skyblue")\n    fill("red")\n    rect(50, 50, 120, 120)\n    textSize(48)\n    fill("black")\n    text("ТЕКСТ 48px", 220, 130)\n');
    IDE.app.saveCurrent();
    IDE.app.run();
  });
  await new Promise(r => setTimeout(r, 1200));
  const g = await page.evaluate(() => {
    const c = document.querySelector('#canvas');
    const wrap = document.querySelector('#canvasWrap');
    return {
      canvasInternal: { w: c.width, h: c.height },
      css: { w: c.getBoundingClientRect().width, h: c.getBoundingClientRect().height },
      wrap: { w: wrap.getBoundingClientRect().width, h: wrap.getBoundingClientRect().height }
    };
  });
  console.log(JSON.stringify(g));
  await page.screenshot({ path: '/tmp/text_full.png' });
  await page.setViewport({ width: 620, height: 500 });
  await new Promise(r => setTimeout(r, 500));
  const g2 = await page.evaluate(() => {
    const c = document.querySelector('#canvas');
    return { css: { w: c.getBoundingClientRect().width, h: c.getBoundingClientRect().height } };
  });
  console.log('после сжатия окна:', JSON.stringify(g2));
  await page.screenshot({ path: '/tmp/text_small.png' });
  await browser.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
