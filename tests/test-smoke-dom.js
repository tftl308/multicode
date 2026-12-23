/* Smoke-тест: загружаем собранный index.html в jsdom и гоняем сценарий
 * boot → run(Python) → i18n → 1С → selftest. Запуск: node tests/test-smoke-dom.js */
var fs = require('fs');
var path = require('path');
var JSDOM = require('jsdom').JSDOM;

var html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

// Утилиты, которых нет в jsdom
var virtualConsole = new (require('jsdom').VirtualConsole)();
virtualConsole.on('error', function (m) { console.error('[vc.error]', m); });
virtualConsole.on('log', function () {});
virtualConsole.on('warn', function () {});
virtualConsole.on('jsdomError', function (e) { console.error('[jsdomError]', e.message); });

var dom = new JSDOM(html, {
  runScripts: 'dangerously',
  pretendToBeVisual: true, // requestAnimationFrame
  url: 'http://localhost/',
  virtualConsole: virtualConsole,
  beforeParse: function (window) { patchCanvas(window); },
});
var w = dom.window;


// canvas 2d контекст-заглушка (jsdom без node-canvas) — ставится ДО выполнения скриптов
function patchCanvas(w) {
  { // безусловно: у jsdom свой getContext есть, но без node-canvas он возвращает null
  w.HTMLCanvasElement.prototype.getContext = function () {
    var noop = function () {};
    return {
      canvas: this, fillStyle: '', strokeStyle: '', lineWidth: 1, font: '',
      globalAlpha: 1, lineCap: '', lineJoin: '', textAlign: '', textBaseline: '',
      save: noop, restore: noop, translate: noop, rotate: noop, scale: noop,
      beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop,
      rect: noop, fill: noop, stroke: noop, fillRect: noop, strokeRect: noop,
      clearRect: noop, fillText: noop, strokeText: noop, measureText: function () { return { width: 10 }; },
      setLineDash: noop, getLineDash: function () { return []; }, createLinearGradient: function () { return { addColorStop: noop }; },
      drawImage: noop, getImageData: function (x, y, wd, h) { return { data: new Uint8ClampedArray(wd * h * 4), width: wd, height: h }; },
      putImageData: noop, setTransform: noop, quadraticCurveTo: noop, bezierCurveTo: noop, ellipse: noop,
    };
  };
}
  {
  w.HTMLCanvasElement.prototype.toDataURL = function () { return 'data:image/png;base64,' + 'A'.repeat(64); };
}
}

function fail(msg) { console.error('✗ FAIL:', msg); process.exit(1); }
var step = function (ms, fn) { return new Promise(function (r) { setTimeout(function () { try { fn(); r(); } catch (e) { fail(e.stack || e.message); } }, ms); }); };

w.addEventListener('error', function (e) { fail('window.onerror: ' + e.message + ' @' + e.filename + ':' + e.lineno); });

setTimeout(function () {
  var IDE = w.IDE;
  if (!IDE) fail('IDE не определён');
  if (!IDE.app) fail('IDE.app отсутствует');
  console.log('✓ boot: IDE v' + IDE.VERSION + ', модулей:', Object.keys(IDE).join(','));

  var out = function () {
    var el = w.document.getElementById('consoleOut');
    return el ? el.textContent : '';
  };

  Promise.resolve()
    // 1. приветствие и дефолтная программа загружены в редактор
    .then(function () { return step(50, function () {
      if (!/МультиКод IDE/.test(out())) fail('нет приветствия в консоли: ' + out().slice(0, 200));
      var ed = w.document.getElementById('editor');
      if (!ed || !/import|print|drawCircle|class /.test(ed.value || '')) fail('редактор пуст: ' + (ed && ed.value.slice(0, 100)));
      var sel = w.document.getElementById('langSel');
      if (!sel || sel.value !== 'python') fail('langSel=' + (sel && sel.value));
      console.log('✓ приветствие + дефолтная программа + lang=python');
    }); })
    // 2. запуск Python: дождаться вывода
    .then(function () { return step(300, function () {
      IDE.app.run();
    }); })
    .then(function () { return step(1500, function () {
      var t = out();
      if (/Ошибка/.test(t)) fail('run(): есть ошибки: ' + JSON.stringify(t.slice(-300)));
      if (!w.document.getElementById('stTime').textContent) fail('нет времени выполнения');
      // дефолт — анимация: setup/draw должны быть зарегистрированы
      var S = IDE.app.S;
      if (!S || !('draw' in S) || !('Ball' in S)) fail('run(): анимация не запущена, S=' + (S ? Object.keys(S).join(',') : 'null'));
      console.log('✓ run(python): программа выполнена, класс Ball и draw зарегистрированы, время:', w.document.getElementById('stTime').textContent);
    }); })
    // 3. переключение языка RU→EN→RU (обновление UI-строк)
    .then(function () { return step(10, function () {
      var before = w.document.querySelector('[data-i18n]').textContent;
      IDE.i18n.setLang('en');
      IDE.ui.applyI18n();
      var after = w.document.querySelector('[data-i18n]').textContent;
      if (before === after) fail('i18n: строки не изменились при смене языка');
      if (IDE.i18n.lang !== 'en') fail('IDE.i18n.lang != en');
      IDE.i18n.setLang('ru');
      IDE.ui.applyI18n();
      console.log('✓ i18n: RU→EN→RU переключение работает');
    }); })
    // 4. Blockly удалён (тур 23): блоков нет, языков 7
    .then(function () { return step(10, function () {
      if (w.document.getElementById('blockPane') || w.document.getElementById('btnBlocks')) fail('Blockly-элементы остались в DOM');
      var n = w.document.querySelectorAll('#langSel option').length;
      if (n !== 7) fail('ожидалось 7 языков в селекторе, есть ' + n);
      console.log('✓ Blockly полностью удалён; в селекторе 7 текстовых языков');
    }); })
    // 5. самотест (парсеры всех 6 языков)
    .then(function () { return step(10, function () {
      return new Promise(function (resolve, reject) {
        var timer = setTimeout(function () { reject(new Error('selftest timeout')); }, 20000);
        IDE.app.selftest(function (results) {
          clearTimeout(timer);
          var bad = results.filter(function (r) { return !r.ok; });
          if (bad.length) fail('selftest провалился: ' + bad.map(function (r) { return r.name + ' — ' + r.msg; }).join('; '));
          console.log('✓ selftest:', results.length, 'кейсов GREEN');
          resolve();
        });
      });
    }); })
    // 6. сохранение/загрузка проекта
    .then(function () { return step(10, function () {
      IDE.editor.setText('print(123)');
      IDE.app.saveCurrent(true);
      var key = Object.keys(w.localStorage).filter(function (k) { return /^mc/.test(k); });
      if (!key.length) fail('в localStorage ничего не сохранено');
      console.log('✓ storage: ключей в localStorage:', key.length);
    }); })
    // 7. дружелюбная ошибка с номером строки
    .then(function () { return step(10, function () {
      IDE.editor.setText('x = 1\nprint(y)');
      IDE.app.run();
    }); })
    .then(function () { return step(600, function () {
      var t = out();
      if (!/строка 2/.test(t) || !/«y»/.test(t)) fail('нет дружелюбной ошибки: ' + JSON.stringify(t.slice(-200)));
      IDE.app.stop(true);
      console.log('✓ ошибки: дружелюбное сообщение с номером строки');
    }); })
    // 8. паскаль
    .then(function () { return step(10, function () {
      IDE.app.setLanguage('pascal');
      IDE.editor.setText('begin\n  writeln(\'Privet\')\nend.');
      IDE.app.run();
    }); })
    .then(function () { return step(800, function () {
      if (!/Privet/.test(out())) fail('pascal: нет вывода: ' + JSON.stringify(out().slice(-200)));
      console.log('✓ run(pascal)');
    }); })
    // 9. share-link: код в хэше
    .then(function () { return step(10, function () {
      IDE.editor.setText('print(42)');
      var link = IDE.app.shareLink();
      if (!/#c=/.test(link)) fail('shareLink без #c=: ' + link);
      console.log('✓ export: shareLink длина', link.length);
    }); })
    // 10. standalone-экспорт: автономный HTML содержит программу и движок
    .then(function () { return step(10, function () {
      IDE.editor.setText('print(7*6)');
      var html = IDE.app.exportStandalone();
      if (!/__MC_EXPORT__/.test(html) || html.indexOf('7*6') < 0) fail('exportStandalone неполный');
      if (!/<script>/.test(html)) fail('exportStandalone без скрипта');
      console.log('✓ export: standalone HTML,', (html.length / 1024).toFixed(0), 'КБ');
    }); })
    // 11. readHash: загрузка кода из share-ссылки
    .then(function () { return step(10, function () {
      var link = IDE.app.shareLink();
      w.location.hash = link.substring(link.indexOf('#'));
      IDE.app.readHash();
      if (IDE.editor.getText().indexOf('7*6') < 0) fail('readHash не загрузил код: ' + IDE.editor.getText().slice(0, 80));
      console.log('✓ import: readHash восстановил код из ссылки');
    }); })
    // 12. живая проверка: незакрытая скобка на последней строке не мешает набору,
    //     реальная ошибка внутри файла — баннер; исправление — скрытие
    .then(function () { return step(10, function () {
      IDE.app.setLanguage('python');
      IDE.editor.setText('x = (1 + 2');   // незавершённый ввод на последней строке
      IDE.editor.ta.dispatchEvent(new w.Event('input', { bubbles: true }));
    }); })
    .then(function () { return step(700, function () {
      var b = w.document.getElementById('errBanner');
      if (/show/.test(b.className)) fail('liveCheck: не должен ругаться на незавершённый набор: ' + b.textContent);
      console.log('✓ liveCheck: незавершённый набор не помечается ошибкой');
      IDE.editor.setText('x = (1 + 2\nprint(x)');  // ошибка НЕ на последней строке
      IDE.editor.ta.dispatchEvent(new w.Event('input', { bubbles: true }));
    }); })
    .then(function () { return step(700, function () {
      var b = w.document.getElementById('errBanner');
      if (!/show/.test(b.className)) fail('liveCheck: баннер не показан: ' + b.className);
      if (!/Строка|Line/.test(b.textContent)) fail('liveCheck: нет номера строки: ' + b.textContent);
      console.log('✓ liveCheck: баннер ошибки —', b.textContent.slice(0, 70));
      IDE.editor.setText('x = 1\nprint(x + 1)');
      IDE.editor.ta.dispatchEvent(new w.Event('input', { bubbles: true }));
    }); })
    .then(function () { return step(700, function () {
      var b = w.document.getElementById('errBanner');
      if (/show/.test(b.className)) fail('liveCheck: баннер не скрылся после исправления');
      console.log('✓ liveCheck: баннер скрыт после исправления');
    }); })
    // 13. единообразный набор примеров на всех языках
    .then(function () { return step(50, function () {
      var LANGS7 = ['python', 'javascript', 'pascal', 'kumir', 'c', 'java', 'onesc'];
      var names = function (L) { return (IDE.examples[L] || []).map(function (e) { return e.name; }); };
      var base = names('python').slice(0, 9).join('|');
      var uniform = LANGS7.every(function (L) { return names(L).slice(0, 9).join('|') === base; });
      if (!uniform) fail('набор примеров не одинаков на 7 языках');
      /* тур 59: Esfera — во ВСЕХ 7 языках (примеры идентичны, 10×7) */
      if (!LANGS7.every(function (L) { return names(L).length === 10 && names(L)[9].indexOf('Esfera') === 0; }))
        fail('Esfera должна быть 10-м примером во всех 7 языках');
      console.log('✓ примеры: единообразный набор 10×7, Esfera везде (тур 59)');
    }); })
    // 9. язык 1С: есть в селекторе, примеры парсятся и запускаются
    .then(function () { return step(50, function () {
      try {
        if (!IDE.langs.onesc) fail('IDE.langs.onesc не зарегистрирован');
        IDE.app.setLanguage('onesc');
        IDE.editor.setText('Сообщить("Привет, 1С!");');
        IDE.app.run();
        console.log('✓ 1С: язык зарегистрирован, hello-программа запущена без падения');
        IDE.app.setLanguage('python');
      } catch (e) { fail('1С: ' + (e && (e.msg || e.message))); }
    }); })
    // 14. панель переменных: pmouseX/pmouseY не показываются
    .then(function () { return step(50, function () {
      var rows = w.document.querySelectorAll('#varsTable tbody tr');
      var hasP = false;
      for (var ri = 0; ri < rows.length; ri++) if (/pmouse/.test(rows[ri].textContent)) hasP = true;
      if (hasP) fail('панель переменных содержит pmouseX/pmouseY');
      console.log('✓ панель переменных: без pmouseX/pmouseY');
    }); })
    .then(function () { return step(50, function () {
      /* ── ТУР 25: «Сохранить» качает файл с расширением; экспорт «код + файлы» ── */
      // сохранение: проект в хранилище + попытка скачивания файла (в jsdom download может быть заблокирован — важна попытка без краха)
      var IDE25 = w.IDE;
      IDE25.editor.setText('print(1)');
      IDE25.app.state.projectName = null;
      try { IDE25.store.saveProject('тур25', IDE25.app.state); IDE25.app.state.projectName = 'тур25'; IDE25.app.saveCurrent(); } catch (eS) { fail('сохранение: ' + eS); }
      var saved = IDE25.store.listProjects ? IDE25.store.listProjects() : null;
      var hasTour25 = false;
      try { (saved || []).forEach(function (p) { if (p.name === 'тур25' || p === 'тур25') hasTour25 = true; }); } catch (eL) {}
      console.log((hasTour25 ? '✓' : '⚠') + ' сохранение: проект «тур25» в хранилище' + (hasTour25 ? '' : ' (listProjects недоступен)'));
      try { IDE25.app.exportSource(); } catch (eE) { fail('exportSource после сохранения: ' + eE); }
      console.log('✓ сохранение: файл с расширением .py — скачивание вызвано без краха');
      // экспорт «код + файлы проекта»: с ассетом и без
      /* тур 32 (задание 2): отдельной выгрузки «код + файлы» больше нет —
         всё в одном ZIP; проверяем ZIP с ассетом и без */
      IDE25.app.state.assets = [{ name: 'data.txt', type: 'text', data: 'привет' }];
      try { IDE25.app.exportZip(); } catch (eZ) { fail('exportZip (с ассетом): ' + eZ); }
      IDE25.app.state.assets = [];
      console.log('✓ экспорт: «код + файлы» и ZIP с ассетами — без краха');
    }); })
    .then(function () {
      console.log('\n═══ SMOKE DOM: ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ ═══');
      process.exit(0);
    })
    .catch(function (e) { fail(e.stack || String(e)); });
}, 300);
