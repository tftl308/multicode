/* Тур 8 (п.6): политика хранения для класса.
   Код и проекты — ТОЛЬКО в sessionStorage (привязаны к вкладке);
   localStorage — только настройки и точки останова;
   история версий отключена; wipeLegacy() чистит старые LS-ключи. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = path.join(__dirname, '..', 'src');

let fails = 0;
const ok = (n, c) => { console.log((c ? '✓' : '✗ FAIL') + ' ' + n); if (!c) fails++; };

const ls = {}, ss = {};
const ctx = {
  console, Math, JSON, Object, Array, String, Number, Boolean, Date, Error, Promise,
  setTimeout, clearTimeout, Proxy, Reflect, Symbol, isFinite, isNaN, parseFloat, parseInt,
  navigator: {}, performance: { now: () => Date.now() }, addEventListener: function () {},
  localStorage: {
    getItem: k => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); },
    removeItem: k => { delete ls[k]; }, key: i => Object.keys(ls)[i] || null,
    get length() { return Object.keys(ls).length; }
  },
  sessionStorage: {
    getItem: k => (k in ss ? ss[k] : null), setItem: (k, v) => { ss[k] = String(v); },
    removeItem: k => { delete ss[k]; }
  }
};
ctx.globalThis = ctx; ctx.window = ctx;
vm.createContext(ctx);
fs.readdirSync(SRC).filter(f => /^\d\d-.*\.js$/.test(f)).sort()
  .forEach(f => vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), ctx, { filename: f }));
const IDE = ctx.IDE;
const S = IDE.store;

/* легаси-мусор в localStorage (как до обновления) */
ls['mc.current'] = '{"lang":"js","code":"stolen"}';
ls['mc.history'] = '[{"code":"x"}]';
ls['mc.projects.v1'] = '{"a":{}}';
ls['mc.proj.a'] = '{}';
ls['mc.settings'] = '{"theme":"dark"}';
ls['mc.bp.python'] = '[3]';

S.wipeLegacy();
ok('wipeLegacy: код удалён из LS', !('mc.current' in ls) && !('mc.history' in ls) && !('mc.projects.v1' in ls) && !('mc.proj.a' in ls));
ok('wipeLegacy: настройки и точки останова остались', 'mc.settings' in ls && 'mc.bp.python' in ls);

S.saveCurrent({ lang: 'python', code: 'print(1)' });
ok('saveCurrent → sessionStorage', 'mc.current' in ss && !('mc.current' in ls));
const cur = S.loadCurrent();
ok('loadCurrent читает SS', cur && cur.code === 'print(1)' && cur.lang === 'python');

/* тур 31, задание 1: черновик — ЕДИНСТВЕННОЕ исключение: код в localStorage
   (автовосстановление после сбоя; TTL 10 минут проверяет app.checkDraft) */
S.saveDraft('x = 1', 'python');
ok('черновик → localStorage (исключение политики)', 'multicode_draft' in ls && !('multicode_draft' in ss));
const dr = S.getDraft();
ok('getDraft: {code, lang, ts}', !!dr && dr.code === 'x = 1' && dr.lang === 'python' && typeof dr.ts === 'number');
S.killDraft();
ok('killDraft', !('multicode_draft' in ls));
S.saveDraft('y = 2', 'python');
S.wipeLegacy();
ok('wipeLegacy не трогает черновик (жизненный цикл — app)', 'multicode_draft' in ls);
S.killDraft();

S.pushHistory({ lang: 'js', code: 'zzz' });
ok('история отключена: history() = []', Array.isArray(S.history()) && S.history().length === 0);
ok('mc.history не появляется', !('mc.history' in ls) && !('mc.history' in ss));

const nm = S.saveProject('домик', { lang: 'js', code: 'size(200,200)', assets: [{ name: 'cat.txt', type: 'text', data: 'мяу' }] });
ok('saveProject → sessionStorage', nm === 'домик' && ('mc.proj.домик' in ss) && !('mc.proj.домик' in ls));

const list = S.listProjects();
ok('listProjects видит проект + files=1', list.length === 1 && list[0].name === 'домик' && list[0].files === 1);

S.loadProject('домик').then(function (pr) {
  ok('loadProject: код + assets', pr && pr.code === 'size(200,200)' && pr.assets && pr.assets[0].name === 'cat.txt');
  S.deleteProject('домик');
  ok('deleteProject чистит SS', !('mc.proj.домик' in ss) && S.listProjects().length === 0);
  S.loadProject('домик').then(function (pr2) {
    ok('loadProject после удаления → null', pr2 === null);
    /* рантайм-доступ к файлам проекта */
    IDE.store.assets.setAssets([{ name: 'cat.txt', type: 'text', data: 'a\nb' }]);
    ok('IDE.store.assets.get', IDE.store.assets.get('cat.txt').type === 'text' && !IDE.store.assets.get('nope'));
    IDE.store.assets.clear();
    ok('assets.clear', IDE.store.assets.get('cat.txt') === null);
    console.log(fails ? 'FAIL: ' + fails : 'ALL PASS');
    process.exit(fails ? 1 : 0);
  });
}).catch(function (e) { console.error('FAIL', e); process.exit(1); });
