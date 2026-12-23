/* =====================================================================
   i18n — интернационализация интерфейса (ru / en).
   Все строки интерфейса вынесены сюда (требование ТЗ).
   AGENT 1: UI.  Добавление нового языка = добавление словаря.
   ===================================================================== */
(function () {
  'use strict';
  var IDE = (typeof window !== 'undefined' ? window : globalThis).IDE;

  var DICTS = {
    ru: {
      run: 'Запуск', stop: 'Стоп', clear: 'Очистить',
      save: 'Сохранить', load: 'Открыть',
      translate: 'Перевести', export: 'Экспорт', help: 'Справка',
      canvas: 'Холст', detach: 'Отдельно',
      console: 'Консоль', variables: 'Переменные', varName: 'Имя', varValue: 'Значение',
      varsEmpty: 'Переменные появятся во время отладки или после запуска программы.', varsNotInit: '(не инициализирована)',
      varsShow: 'Показывать значения переменных',
      varsOff: 'Показ значений переменных отключён в настройках (⚙).',
      programStopped: 'Программа остановлена',
      programDone: 'Программа завершена за',
      errParse: 'Ошибка синтаксиса', errRuntime: 'Ошибка выполнения',
      a11ySettings: 'Настройки', a11yTheme: 'Тема: тёмная/светлая', a11yHide: 'Скрыть',
      a11yPrev: 'Назад', a11yNext: 'Вперёд', a11yReplaceOne: 'Заменить одно', a11yReplaceAll: 'Заменить все',
      a11yClose: 'Закрыть', a11yMaximize: 'Развернуть холст', a11yClearConsole: 'Очистить консоль',
      stStored: 'сохранено', stAutosave: 'автосохранение',
      settingsTitle: 'Настройки', helpTitle: 'Справка и документация',
      theme: 'Тема', themeDark: 'Тёмная', themeLight: 'Светлая',
      uiLang: 'Язык интерфейса', fontSize: 'Размер шрифта редактора',
      tabSize: 'Размер табуляции', invisibles: 'Показывать невидимые символы',
      autosave: 'Автосохранение (каждые 30 секунд)', close: 'Закрыть',
      history: 'История версий', projects: 'Проекты', examples: 'Примеры',
      file: 'Файл', restore: 'Восстановить', delete: 'Удалить',
      projectName: 'Название проекта', saveAs: 'Сохранить как…',
      translateTitle: 'Перевод программы на другой язык',
      translateFrom: 'С исходного языка', translateTo: 'На язык',
      translateBtn: 'Перевести', translateOk: 'Готово: программа переведена',
      exportTitle: 'Экспорт', expPng: 'Картинка PNG',
      expSrc: 'Файл проекта — код (.pyde / .pde и др.)',
      expZip: 'ZIP-архив: код + файлы проекта + HTML (время в имени)',
      copied: 'Скопировано в буфер обмена',
      inputPrompt: 'программа ожидает ввода',
      runTime: 'время', welcome: 'Добро пожаловать в МультиКод IDE!',
      confirmDel: 'Удалить проект', exampleCat: { basics: 'Основы', graphics: 'Графика', animation: 'Анимация', games: 'Игры', math: 'Математика' },
      limitations: 'Ограничения', shortcuts: 'Горячие клавиши', apiRef: 'Справочник API', aboutTab: 'О программе', colorsTab: 'Цвета',
      logicTab: 'Логические выражения', mcNew: 'Перегенерировать', mcPng: 'Скачать PNG', langPick: 'Язык примеров',
      loadFileHint: 'Перетащите файл в окно редактора или нажмите кнопку',
      chooseFile: 'Выбрать файл…', unsupportedFile: 'Неизвестный тип файла',
      translatedBanner: 'Переведено автоматически из',
      canvasMax: 'Развернуть холст', canvasRestore: 'Свернуть холст',
      langChanged: 'Язык изменён', stoppedByUser: 'Остановлено пользователем',
      longRun: 'Программа выполняется давно. Возможно, бесконечный цикл — нажмите «Стоп».',
      noDrawLoop: 'подсказка: объявите функцию draw() для анимации',
      projectsEmpty: 'Пока нет сохранённых проектов', historyEmpty: 'История пуста',
      filesTab: 'Файлы проекта',
      askTrTitle: 'Перевод программы', askTrBody: 'Перевести текущий код с %1 на %2?', askTrYes: 'Перевести', askTrEmpty: 'Пустой редактор', filesHint: 'добавьте картинки и текст — они доступны программе через loadImage() / loadStrings()',
      filesNoProject: 'Сначала сохраните проект — тогда он станет папкой, в которую можно добавлять файлы.', filesEmpty: 'В папке проекта пока нет файлов. Добавьте картинку или текстовый файл.', filesSaved: 'файлы сохранены в проекте', addFile: 'Добавить файл',
      storageLimited: 'Хранилище недоступно (приватный режим?) — работает только память сессии',
      about: 'МультиКод IDE — портативная среда для обучения программированию через визуальную графику. Работает полностью в браузере, без сервера и установки. Поддерживает 7 текстовых языков: Python, JavaScript, C/C++, Pascal, Java, КуМИР и 1С. Все языки транслируются в JavaScript и используют единый графический API.'
    },
    en: {
      run: 'Run', stop: 'Stop', clear: 'Clear',
      save: 'Save', load: 'Open',
      translate: 'Translate', export: 'Export', help: 'Help',
      canvas: 'Canvas', detach: 'Detach',
      console: 'Console', variables: 'Variables', varName: 'Name', varValue: 'Value',
      varsEmpty: 'Variables appear during debugging or after running a program.', varsNotInit: '(not initialized)',
      varsShow: 'Show variable values',
      varsOff: 'Variable values are turned off in Settings (⚙).',
      programStopped: 'Program stopped', programDone: 'Program finished in',
      errParse: 'Syntax error', errRuntime: 'Runtime error',
      a11ySettings: 'Settings', a11yTheme: 'Theme: dark/light', a11yHide: 'Hide',
      a11yPrev: 'Previous', a11yNext: 'Next', a11yReplaceOne: 'Replace one', a11yReplaceAll: 'Replace all',
      a11yClose: 'Close', a11yMaximize: 'Maximize canvas', a11yClearConsole: 'Clear console',
      stStored: 'saved', stAutosave: 'autosave',
      settingsTitle: 'Settings', helpTitle: 'Help & documentation',
      theme: 'Theme', themeDark: 'Dark', themeLight: 'Light',
      uiLang: 'Interface language', fontSize: 'Editor font size',
      tabSize: 'Tab size', invisibles: 'Show invisible characters',
      autosave: 'Autosave (every 30 seconds)', close: 'Close',
      history: 'Version history', projects: 'Projects', examples: 'Examples',
      file: 'File', restore: 'Restore', delete: 'Delete',
      projectName: 'Project name', saveAs: 'Save as…',
      translateTitle: 'Translate program to another language',
      translateFrom: 'From language', translateTo: 'To language',
      translateBtn: 'Translate', translateOk: 'Done: program translated',
      exportTitle: 'Export', expPng: 'PNG image',
      expSrc: 'Project file — code (.pyde / .pde etc.)',
      expZip: 'ZIP archive: code + project files + HTML (timestamp in name)',
      copied: 'Copied to clipboard',
      inputPrompt: 'program is waiting for input',
      runTime: 'time', welcome: 'Welcome to MultiCode IDE!',
      confirmDel: 'Delete project', exampleCat: { basics: 'Basics', graphics: 'Graphics', animation: 'Animation', games: 'Games', math: 'Math' },
      limitations: 'Limitations', shortcuts: 'Shortcuts', apiRef: 'API reference', aboutTab: 'About', colorsTab: 'Colors',
      logicTab: 'Logical expressions', mcNew: 'Regenerate', mcPng: 'Download PNG', langPick: 'Example language',
      loadFileHint: 'Drag a file into the editor window or press the button',
      chooseFile: 'Choose file…', unsupportedFile: 'Unknown file type',
      translatedBanner: 'Auto-translated from',
      canvasMax: 'Maximize canvas', canvasRestore: 'Restore canvas',
      langChanged: 'Language changed', stoppedByUser: 'Stopped by user',
      longRun: 'The program has been running for a long time. Possibly an infinite loop — press Stop.',
      noDrawLoop: 'hint: define a draw() function for animation',
      projectsEmpty: 'No saved projects yet', historyEmpty: 'History is empty',
      filesTab: 'Project files',
      askTrTitle: 'Translate program', askTrBody: 'Translate current code from %1 to %2?', askTrYes: 'Translate', askTrEmpty: 'Empty editor', filesHint: 'add images and text — your program can use them via loadImage() / loadStrings()',
      filesNoProject: 'Save the project first — it becomes a folder you can add files to.', filesEmpty: 'No files in the project folder yet. Add an image or a text file.', filesSaved: 'files saved into the project', addFile: 'Add file',
      storageLimited: 'Storage unavailable (private mode?) — session memory only',
      about: 'MultiCode IDE is a portable environment for learning programming through visual graphics. It runs fully in the browser, no server or installation. Supports 7 text languages: Python, JavaScript, C/C++, Pascal, Java, KuMir and 1C. All languages are transpiled to JavaScript and share a single graphics API.'
    }
  };

  var cur = 'ru';
  IDE.i18n = {
    dicts: DICTS,
    get lang() { return cur; },
    setLang: function (l) {
      if (DICTS[l]) cur = l;
    },
    /** t(key) → строка текущего языка; подстановка {x} через второй аргумент */
    t: function (key, params) {
      var d = DICTS[cur] || DICTS.ru;
      var s = d[key];
      if (s === undefined) s = DICTS.ru[key];
      if (s === undefined) return key;
      if (params) {
        Object.keys(params).forEach(function (k) {
          s = s.replace(new RegExp('\\{' + k + '\\}', 'g'), String(params[k]));
        });
      }
      return s;
    }
  };
})();
