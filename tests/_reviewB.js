/* ═══ РЕВЬЮЕР Б «ИНЖЕНЕР» — тур 33 ═══ */
const fs = require('fs');
const path = require('path');
const { ctx } = require('./harness');
const IDE = ctx.IDE;
let p = 0;
const F = (s, t) => { if (s !== 'ok') p++; console.log('[' + s + '] ' + t); };
const SRC = f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

/* 1. i18n: все ключи ru есть в en и наоборот */
const dicts = IDE.i18n.dicts;
const ru = Object.keys(dicts.ru), en = Object.keys(dicts.en);
const missEn = ru.filter(k => !(k in dicts.en));
const missRu = en.filter(k => !(k in dicts.ru));
F(missEn.length === 0, 'i18n: ключей без EN-перевода ' + missEn.length + (missEn.length ? ' → ' + missEn.slice(0, 8).join(',') : ''));
F(missRu.length === 0, 'i18n: ключей без RU ' + missRu.length + (missRu.length ? ' → ' + missRu.slice(0, 8).join(',') : ''));

/* 2. data-i18n в шаблоне покрыты словарём */
const tpl = fs.readFileSync(path.join(__dirname, '..', 'src', 'template.html'), 'utf8');
const tags = (tpl.match(/data-i18n="([^"]+)"/g) || []).map(s => s.slice(11, -1));
const missTag = tags.filter(t => !(t in dicts.ru));
F(missTag.length === 0, 'шаблон: data-i18n без ключа ' + missTag.length + (missTag.length ? ' → ' + missTag.join(',') : ''));

/* 3. t('ключ') в JS покрыты словарём ru */
let missT = [];
for (const f of fs.readdirSync(path.join(__dirname, '..', 'src')).filter(x => /\.js$/.test(x))) {
  const s = SRC(f);
  (s.match(/i18n\.t\('([^']+)'\)/g) || []).forEach(m => {
    const k = m.slice(8, -2);
    if (!(k in dicts.ru)) missT.push(f + ':' + k);
  });
}
F(missT.length === 0, 't(): вызовы без ключа ' + missT.length + (missT.length ? ' → ' + missT.slice(0, 6).join(',') : ''));

/* 4. неиспользуемые ключи словаря (мертвые) */
const allJs = fs.readdirSync(path.join(__dirname, '..', 'src')).filter(x => /\.js$/.test(x)).map(f => SRC(f)).join('\n') + tpl;
const unused = ru.filter(k => allJs.indexOf(k) < 0);
F(unused.length <= 3, 'i18n: неиспользуемых ключей ' + unused.length + (unused.length ? ' → ' + unused.slice(0, 10).join(',') : ''));

/* 5. banned: точка останова/отладка не вернулись */
const banned = ['debugger;', 'breakpoint', 'Точка останова', 'debugMode'];
let hits = [];
for (const f of fs.readdirSync(path.join(__dirname, '..', 'src')).filter(x => /\.js$/.test(x))) {
  const s = SRC(f);
  banned.forEach(b => { if (s.indexOf(b) >= 0 && f !== '16-docs-examples.js') hits.push(f + ':' + b); });
}
F(hits.length === 0, 'запрещённое (отладка/точки останова): ' + (hits.join(',') || 'нет'));

/* 6. exportStandalone/shareLink — мёртвый код тура 31-32? */
const appS = SRC('19-app.js');
const TESTS = fs.readdirSync(__dirname).filter(x => /^test-/.test(x)).map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('');
['exportStandalone', 'shareLink', 'showExportText', 'standaloneHtml'].forEach(m => {
  const def = appS.indexOf(m + ':') >= 0;
  const use = (SRC('18-ui.js').indexOf(m) >= 0) || (appS.split(m).length > 2) || TESTS.indexOf(m) >= 0;
  if (def) F(use ? 'ok' : 'B', 'мёртвый код: ' + m + ' ' + (use ? 'используется (UI/ядро/тесты)' : 'НЕ используется'));
});
F(/standaloneHtml/.test(SRC('19-app.js').slice(SRC('19-app.js').indexOf('exportZip:'), SRC('19-app.js').indexOf('exportZip:') + 800)), 'экспорт: exportZip без дублирования HTML (через standaloneHtml)');
const i18nS = SRC('01-i18n.js');
F(/Точка останова/.test(i18nS) === false, 'i18n: пережитки отладки (Точка останова) удалены');

/* 7. ZIP-состав: подпись «+ HTML» соответствует содержимому */
const zipBtn = SRC('18-ui.js').indexOf('ZIP-архив');
const zipLabel = SRC('18-ui.js').match(/ZIP-архив[^'"]*/) || [''];
const hasHtml = /exportStandalone|standaloneHtml|makeStandalone/.test(appS);
F(/HTML/.test(zipLabel[0]) === hasHtml || !/HTML/.test(zipLabel[0]), 'ZIP: подпись «' + zipLabel[0].slice(0, 50) + '» — HTML ' + (hasHtml ? 'входит' : 'не входит'));

/* 8. примеры: категория каждого примера есть в exampleCat */
const cats = new Set();
Object.keys(IDE.examples).forEach(L => IDE.examples[L].forEach(e => cats.add(e.cat)));
const catDict = dicts.ru.exampleCat || {};
const missCat = [...cats].filter(c => !(c in catDict));
F(missCat.length === 0, 'категории примеров без перевода: ' + (missCat.join(',') || 'нет'));

/* 9. структуры примеров: у каждого примера name/code/cat */
let badEx = [];
Object.keys(IDE.examples).forEach(L => IDE.examples[L].forEach(e => {
  if (!e.name || !e.code || !e.cat || typeof e.code !== 'string') badEx.push(L + ':' + e.name);
}));
F(badEx.length === 0, 'структура примеров битая: ' + (badEx.join(',') || 'нет'));

/* 10. P3D в переводчиках: size(w,h,P3D) не должен валить перевод */
const astP3D = IDE.langs.python.parse('def setup():\n    size(400, 300, P3D)\n');
let trErr = [];
for (const t of ['javascript', 'pascal', 'kumir', 'c', 'java', 'onesc']) {
  try { IDE.translators.translate(astP3D, t); } catch (e) { trErr.push(t + ': ' + String(e.message).split('\n')[0].slice(0, 40)); }
}
F(trErr.length === 0, 'перевод size(w,h,P3D): ' + (trErr.join(' | ') || 'все 6 языков ок'));

/* 11. кумир/1С: баннер + примеры 9 штук, порядок стабильный */
F(IDE.examples.kumir.length === 9 && IDE.examples.onesc.length === 9, 'кумир/1С по 9 примеров');
F(IDE.examples.python.length === 9, 'python 9 примеров (было 9)');
const langs = Object.keys(IDE.examples);
F(langs.length === 7, 'языков с примерами: ' + langs.length);
const pyNames = IDE.examples.python.map(e => e.name);
const mismatch = langs.filter(L => IDE.examples[L].map(e => e.name).join() !== pyNames.join());
F(mismatch.length === 0, 'наборы примеров совпадают по именам во всех 7 языках' + (mismatch.length ? ' (кроме: ' + mismatch.join(',') + ')' : ''));

/* 12. дубль-имена пантон и hex валидны */
const pant = IDE.docs.colors.pantone;
F(new Set(pant.map(c => c.name)).size === 10 && new Set(pant.map(c => c.hex)).size === 10, 'пантон: 10 уникальных имён и hex');

console.log('═══ Ревьюер Б: проблем ' + p + ' ═══');
process.exit(0);
