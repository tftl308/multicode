/* тур 68 (Chrome): кнопка «⬇ Скачать портативную версию» одной кнопкой.
   1) локальный http-сервер отдаёт сборку: Справка → «О программе» —
      <a download="МультиКод.html"> на саму страницу + ссылка ZIP;
      клик по кнопке не даёт pageerror;
   2) file:// — кнопки нет, есть пояснение «уже портативная версия»;
   3) приветствие консоли упоминает портативную копию.
   Запуск: node tests/_t68dl.js [сборка]   (по умолчанию index.html) */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const puppeteer = require('puppeteer-core');
const BUILD = process.argv[2] || path.join(__dirname, '..', 'index.html');
const HTML = fs.readFileSync(BUILD);

let pass = 0, fail = 0;
function ok(c, n, extra) {
  console.log((c ? '✓' : '✗ FAIL') + ' ' + n + (extra !== undefined ? ' → ' + extra : ''));
  if (c) pass++; else fail++;
}

(async () => {
  const srv = http.createServer(function (req, res) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(HTML);
  }).listen(8168, '127.0.0.1');
  const b = await puppeteer.launch({ executablePath: '/tmp/pptr153/chrome-headless-shell-linux64/chrome-headless-shell',
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });

  /* ── 1. http: кнопка скачивания ── */
  let p = await b.newPage();
  let errs = [];
  p.on('pageerror', e => errs.push(String(e && e.message).slice(0, 120)));
  await p.goto('http://127.0.0.1:8168/', { waitUntil: 'load' });
  await p.waitForFunction('window.IDE && IDE.app && IDE.editor && IDE.editor.ta', { timeout: 20000 });
  let r = await p.evaluate(() => {
    const out = { greet: false };
    IDE.ui.openHelp();
    const modal = document.querySelector('.modal');
    const tab = Array.from(modal.querySelectorAll('.mtab')).find(t => t.textContent === 'О программе');
    tab.click();
    const dl = modal.querySelector('a[download="МультиКод.html"]');
    out.dl = dl ? { href: dl.href, text: dl.textContent } : null;
    const zip = Array.from(modal.querySelectorAll('a')).find(a => (a.getAttribute('download') || '') === 'multicode-portable.zip');
    out.zip = zip ? zip.href : null;
    if (dl) dl.click();               /* клик по кнопке — не должно падать */
    out.aboutTxt = modal.textContent;
    return out;
  });
  ok(errs.length === 0, 'http: pageerror нет (вкл. клик по кнопке)', errs.join(' | '));
  ok(!!r.dl, 'http: кнопка «⬇ Скачать портативную версию» есть');
  ok(r.dl && r.dl.href === 'http://127.0.0.1:8168/', 'http: ссылка — сама страница (same-origin download)', r.dl && r.dl.href);
  ok(r.zip === 'http://127.0.0.1:8168/multicode-portable.zip', 'http: рядом ссылка на ZIP', r.zip);
  ok(r.aboutTxt && r.aboutTxt.indexOf('Портативная версия') >= 0, 'http: раздел «Портативная версия» в «О программе»');
  const greet = await p.evaluate(() => {
    const lines = Array.from(document.querySelectorAll('.console-line, #console div, .console div'));
    return (document.body.textContent.match(/Портативная копия|Portable copy/) || [])[0] || '';
  });
  ok(!!greet, 'приветствие консоли упоминает портативную копию', greet);
  await p.close();

  /* ── 2. file:// — пояснение ── */
  p = await b.newPage();
  errs = [];
  p.on('pageerror', e => errs.push(String(e && e.message).slice(0, 120)));
  await p.goto('file://' + path.resolve(BUILD), { waitUntil: 'load' });
  await p.waitForFunction('window.IDE && IDE.app && IDE.editor && IDE.editor.ta', { timeout: 20000 });
  r = await p.evaluate(() => {
    IDE.ui.openHelp();
    const modal = document.querySelector('.modal');
    const tab = Array.from(modal.querySelectorAll('.mtab')).find(t => t.textContent === 'О программе');
    tab.click();
    return { dl: modal.querySelector('a[download]') ? 1 : 0,
             note: /уже работаете в портативной версии|already running the portable/.test(modal.textContent) };
  });
  ok(errs.length === 0, 'file://: pageerror нет', errs.join(' | '));
  ok(r.dl === 0, 'file://: кнопки скачивания нет (локальная копия уже есть)');
  ok(!!r.note, 'file://: показано пояснение «уже портативная версия»');
  await p.close();

  await b.close();
  srv.close();
  console.log('═══ t68dl: ' + pass + ' ✓, ' + fail + ' ✗ ═══');
  process.exit(fail ? 1 : 0);
})();
