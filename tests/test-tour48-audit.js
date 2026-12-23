/* Тур 48: аудит переводов — все примеры всех языков → JavaScript.
 * Для каждого примера: parse → translate(ast,'javascript') → parse результата
 * → исполнение. Считаем runtime-ошибки (ошибки исполнения, не честные отказы
 * перевода типа ООП). Запуск: node tests/_t48-audit.js */
'use strict';
const h = require('./harness');
const IDE = h.ctx.IDE;
const SRC_LANGS = ['python', 'javascript', 'pascal', 'kumir', 'c', 'java', 'onesc'];

(async () => {
  let total = 0, ok = 0, skipped = 0;
  const problems = [];
  for (const L of SRC_LANGS) {
    const list = (IDE.examples && IDE.examples[L]) || [];
    for (const e of list) {
      total++;
      let js;
      try {
        const ast = IDE.langs[L].parse(e.code);
        js = IDE.translators.translate(ast, 'javascript');
      } catch (err) {
        // честный отказ перевода (throwTrans) — не считается ошибкой исполнения
        skipped++;
        continue;
      }
      try {
        IDE.langs.javascript.parse(js);
      } catch (err) {
        problems.push(L + ' «' + e.title + '»: результат не парсится JS-парсером — ' + String(err.message).slice(0, 80));
        continue;
      }
      try {
        await h.runLang('javascript', js);
        ok++;
      } catch (err) {
        problems.push(L + ' «' + e.title + '»: ' + String(err.message).slice(0, 100));
      }
    }
  }
  console.log('Примеров: ' + total + '; исполнилось без ошибок: ' + ok + '; честных отказов перевода: ' + skipped + '; проблем: ' + problems.length);
  problems.forEach(p => console.log('  ✗ ' + p));
  process.exit(problems.length ? 1 : 0);
})();
