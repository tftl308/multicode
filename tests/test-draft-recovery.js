/* Тур 31, задания 1–2: черновик (автовосстановление) + beforeunload.
 * 1) API хранилища: saveDraft/getDraft/killDraft.
 * 2) Свежий черновик ≠ текущему коду → модалка «Найден несохранённый код от HH:MM»
 *    с кнопками «Восстановить» / «Удалить»; восстановление загружает код+язык.
 * 3) «Удалить» — черновик удалён, редактор не тронут.
 * 4) Черновик старше 10 минут — молча удаляется, модалки нет
 *    (другой ученик после перемены чужой код не увидит).
 * 5) Черновик === текущему коду — модалки нет, черновик удалён.
 * 6) hasUnsavedChanges/markSaved — семантика beforeunload-предупреждения.
 * Запуск: node tests/test-draft-recovery.js (нужен jsdom) */
'use strict';
const fs = require('fs'), path = require('path');
const { JSDOM } = require(path.join(__dirname, '..', 'node_modules', 'jsdom'));
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

let fails = 0;
const ok = (c, n, extra) => { console.log((c ? '✓' : '✗ FAIL') + ' ' + n + (extra ? ' → ' + extra : '')); if (!c) fails++; };
const step = (ms) => new Promise(r => setTimeout(r, ms));
const sleepBoot = () => step(1200);

function boot(seed) {
  return new JSDOM(html, {
    runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/',
    beforeParse(w) { if (seed) seed(w); }
  }).window;
}

(async () => {
  /* ── 1. API хранилища черновика + семантика «сохранено» ── */
  {
    const w = boot();
    await sleepBoot();
    const IDE = w.IDE;
    IDE.store.saveDraft('a = 1', 'python');
    const d = IDE.store.getDraft();
    ok(d && d.code === 'a = 1' && d.lang === 'python' && typeof d.ts === 'number', 'store: saveDraft/getDraft roundtrip', JSON.stringify(d));
    ok(IDE.app.hasUnsavedChanges() === false, 'после boot: несохранённых изменений нет');
    IDE.editor.setText('b = 2');
    ok(IDE.app.hasUnsavedChanges() === true, 'правка кода → есть несохранённые изменения');
    IDE.store.saveDraft('b = 2', 'python');
    IDE.app.markSaved();
    ok(IDE.app.hasUnsavedChanges() === false, 'markSaved: точка «сохранено»');
    ok(IDE.store.getDraft() === null, 'markSaved: черновик очищен (задание 1)');
    IDE.store.killDraft();
    ok(IDE.store.getDraft() === null, 'store: killDraft');
    w.close();
  }

  /* ── 2. Свежий черновик → модалка → «Восстановить» ── */
  {
    const DRAFT = 'x = 999\nprint(x * 2)';
    const w = boot((w) => {
      w.localStorage.setItem('multicode_draft', JSON.stringify({ code: DRAFT, lang: 'python', ts: Date.now() - 60 * 1000 }));
    });
    await sleepBoot();
    const IDE = w.IDE;
    const mb = w.document.querySelector('.modal-back');   // модалка (не textContent body — там исходники скриптов!)
    ok(!!mb && /Найден несохранённый код/.test(mb.textContent), 'модалка: «Найден несохранённый код»');
    ok(!!mb && /\d{2}:\d{2}/.test(mb.textContent), 'модалка: время черновика HH:MM');
    const btns = Array.from(w.document.querySelectorAll('.modal-foot button'));
    const restore = btns.find(b => /Восстановить/.test(b.textContent));
    ok(!!restore, 'модалка: кнопка «Восстановить» есть');
    restore.click();
    await step(200);
    ok(w.document.getElementById('editor').value === DRAFT, 'восстановление: код в редакторе');
    ok(w.IDE.app.state.lang === 'python', 'восстановление: язык');
    ok(w.localStorage.getItem('multicode_draft') === null, 'восстановление: черновик удалён');
    ok(w.IDE.app.hasUnsavedChanges() === true, 'восстановленный черновик — несохранённая работа');
    w.close();
  }

  /* ── 3. Свежий черновик → «Удалить» ── */
  {
    const w = boot((w) => {
      w.localStorage.setItem('multicode_draft', JSON.stringify({ code: 'q = 1', lang: 'python', ts: Date.now() - 60 * 1000 }));
    });
    await sleepBoot();
    const btns = Array.from(w.document.querySelectorAll('.modal-foot button'));
    const del = btns.find(b => /Удалить/.test(b.textContent));
    ok(!!del, 'модалка: кнопка «Удалить» есть');
    const before = w.document.getElementById('editor').value;
    del.click();
    await step(150);
    ok(w.localStorage.getItem('multicode_draft') === null, '«Удалить»: черновик удалён');
    ok(w.document.getElementById('editor').value === before, '«Удалить»: редактор не тронут');
    w.close();
  }

  /* ── 4. Черновик старше 10 минут — молча удалить, модалки нет ── */
  {
    const w = boot((w) => {
      w.localStorage.setItem('multicode_draft', JSON.stringify({ code: 'old = 1', lang: 'python', ts: Date.now() - 11 * 60 * 1000 }));
    });
    await sleepBoot();
    ok(!w.document.querySelector('.modal-back'), 'старше 10 минут: модалки нет');
    ok(w.localStorage.getItem('multicode_draft') === null, 'старше 10 минут: черновик удалён молча');
    w.close();
  }

  /* ── 5. Черновик === текущему коду — модалки нет ── */
  {
    const SAME = 'z = 7\nprint(z)';
    const w = boot((w) => {
      w.sessionStorage.setItem('mc.current', JSON.stringify({ lang: 'python', code: SAME, ts: Date.now() }));
      w.localStorage.setItem('multicode_draft', JSON.stringify({ code: SAME, lang: 'python', ts: Date.now() - 30 * 1000 }));
    });
    await sleepBoot();
    ok(!w.document.querySelector('.modal-back'), 'эквивалентный код: модалки нет');
    ok(w.localStorage.getItem('multicode_draft') === null, 'эквивалентный код: черновик удалён');
    ok(w.document.getElementById('editor').value === SAME, 'текущий код не тронут');
    w.close();
  }

  console.log(fails ? '\n✗ ПРОВАЛЕНО: ' + fails : '\n═ ЧЕРНОВИК+BEFOREUNLOAD (ТУР 31): ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ ═');
  process.exit(fails ? 1 : 0);
})();
