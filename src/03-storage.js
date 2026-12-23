/* =====================================================================
   AGENT 5: File System & Storage Manager.
   Виртуальная ФС в браузере: LocalStorage для мелкого + IndexedDB для
   крупных проектов (с fallback-ами). Автосохранение, история версий,
   проекты, примеры. Всё устойчиво к запрету хранилища (sandbox/приватный режим).
   ===================================================================== */
(function () {
  'use strict';
  var g = (typeof window !== 'undefined') ? window : globalThis;
  var IDE = g.IDE;
  var mem = {};                 // память сессии, если LS/IDB недоступны
  var lsOK = null;              // unknown → проверяется лениво

  /* Политика хранения (школьный класс): код и проекты — ТОЛЬКО в
     sessionStorage, привязаны к вкладке; закрыл вкладку — сброшено.
     В localStorage остаются лишь настройки и точки останова.
     ИСКЛЮЧЕНИЕ (тур 31, задание 1): черновик multicode_draft — автовосстановление
     после сбоя/случайного закрытия; живёт в localStorage не дольше 10 минут
     (севший позже другой ученик его не увидит), удаляется при «Сохранить»,
     «Удалить», восстановлении или устаревании. */
  function ssGet(k) {
    try { return g.sessionStorage.getItem(k); } catch (e) { return (k in mem ? mem[k] : null); }
  }
  function ssSet(k, v) {
    try { g.sessionStorage.setItem(k, v); return true; } catch (e) { mem[k] = v; return true; }
  }
  function ssDel(k) {
    try { g.sessionStorage.removeItem(k); } catch (e) {}
    delete mem[k];
  }
  function wipePersistent() {  // удалить из localStorage следы кода
    try {
      var kill = [];
      for (var i = 0; i < g.localStorage.length; i++) {
        var k = g.localStorage.key(i);
        if (k === 'mc.current' || k === 'mc.history' || k === 'mc.projects.v1' || k.indexOf('mc.proj.') === 0) kill.push(k);
      }
      kill.forEach(function (k) { try { g.localStorage.removeItem(k); } catch (e) {} });
    } catch (e) {}
  }

  function lsGet(k) {
    try { return g.localStorage.getItem(k); } catch (e) { lsOK = false; return (k in mem ? mem[k] : null); }
  }
  function lsSet(k, v) {
    try { g.localStorage.setItem(k, v); lsOK = true; return true; }
    catch (e) {
      lsOK = false;
      if (e && (e.name === 'QuotaExceededError' || e.code === 22)) return false;
      mem[k] = v; return true; // приватный режим — живём в памяти
    }
  }
  function lsDel(k) {
    try { g.localStorage.removeItem(k); } catch (e) {}
    delete mem[k];
  }

  /* ---------- IndexedDB (key-value, для больших проектов) ---------- */
  var idb = null, idbFail = false;
  function idbOpen() {
    if (idb || idbFail) return Promise.resolve(idb);
    return new Promise(function (resolve) {
      if (!g.indexedDB) { idbFail = true; return resolve(null); }
      var req;
      try { req = g.indexedDB.open('multicode-ide', 1); }
      catch (e) { idbFail = true; return resolve(null); }
      req.onupgradeneeded = function () {
        try { req.result.createObjectStore('kv'); } catch (e) {}
      };
      req.onsuccess = function () { idb = req.result; resolve(idb); };
      req.onerror = function () { idbFail = true; resolve(null); };
      setTimeout(function () { if (!idb) { idbFail = true; resolve(null); } }, 1500);
    });
  }
  function idbGet(k) {
    return idbOpen().then(function (db) {
      if (!db) return null;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction('kv', 'readonly').objectStore('kv').get(k);
          tx.onsuccess = function () { resolve(tx.result || null); };
          tx.onerror = function () { resolve(null); };
        } catch (e) { resolve(null); }
      });
    });
  }
  function idbSet(k, v) {
    return idbOpen().then(function (db) {
      if (!db) return false;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction('kv', 'readwrite').objectStore('kv').put(v, k);
          tx.onsuccess = function () { resolve(true); };
          tx.onerror = function () { resolve(false); };
        } catch (e) { resolve(false); }
      });
    });
  }

  /* ---------- Проекты ---------- */
  var PKEY = 'mc.projects.v1';   // индекс проектов {name:{lang,ts,size,idb}}
  function readIndex() {
    var raw = ssGet(PKEY);
    if (raw) { try { return JSON.parse(raw); } catch (e) {} }
    return {};
  }
  function writeIndex(idx) { ssSet(PKEY, JSON.stringify(idx)); }

  var store = {
    get available() {
      if (lsOK === null) lsGet('mc.probe');
      return lsOK !== false;
    },
    /* Текущее состояние (код+язык) — восстанавливается при запуске */
    saveCurrent: function (state) {
      /* тур 56: + вкладки файлов (tabs/activeTab/mainName) — обратная
         совместимость: старые сохранения просто без этих полей */
      return ssSet('mc.current', JSON.stringify({
        lang: state.lang, code: state.code, blocks: state.blocks || null, ts: Date.now(),
        tabs: state.tabs || [], activeTab: state.activeTab || null, mainName: state.mainName || null
      }));
    },
    loadCurrent: function () {
      var raw = ssGet('mc.current');
      if (!raw) return null;
      try { return JSON.parse(raw); } catch (e) { return null; }
    },
    /* ── тур 31, задание 1: ЧЕРНОВИК (автовосстановление после сбоя) ──
       {code, lang, ts} в localStorage; TTL 10 минут проверяет потребитель. */
    getDraft: function () {
      var raw = lsGet('multicode_draft');
      if (!raw) return null;
      try {
        var d = JSON.parse(raw);
        if (!d || typeof d.code !== 'string') { lsDel('multicode_draft'); return null; }
        return d;
      } catch (e) { lsDel('multicode_draft'); return null; }
    },
    saveDraft: function (code, lang, tabs, activeTab, meta) {
      /* тур 56: черновик — вместе с вкладками (восстановление возвращает проект целиком);
         тур 60: + имя проекта/главного файла и ассеты — «второй МультиКод»
         восстанавливает проект ПЕРВОГО целиком, а не только код */
      var body = {
        code: code, lang: lang, ts: Date.now(),
        tabs: (tabs && tabs.length) ? tabs : null, activeTab: activeTab || null,
        projectName: meta ? (meta.projectName || null) : null,
        mainName: meta ? (meta.mainName || null) : null,
        assets: (meta && meta.assets && meta.assets.length) ? meta.assets : null
      };
      if (lsSet('multicode_draft', JSON.stringify(body))) return true;
      /* квота localStorage (большие картинки в ассетах) — код важнее: без ассетов */
      body.assets = null;
      return lsSet('multicode_draft', JSON.stringify(body));
    },
    killDraft: function () { lsDel('multicode_draft'); },
    /** Одноразовое очищение старых persistent-данных (до обновления политики) */
    wipeLegacy: function () { wipePersistent(); },
    /* История версий ОТКЛЮЧЕНА: только текст текущей программы во вкладке
       (sessionStorage) — классы за одним компьютером не списывают друг у друга. */
    pushHistory: function () {},
    history: function () { return []; },
    /* Проекты: мелкие — в LS, крупные (> 400 КБ) — в IndexedDB */
    listProjects: function () {
      var idx = readIndex();
      return Object.keys(idx).map(function (name) {
        return { name: name, lang: idx[name].lang, ts: idx[name].ts, size: idx[name].size, files: idx[name].files || 0 };
      }).sort(function (a, b) { return b.ts - a.ts; });
    },
    /** Текущие файлы проекта (картинки/текст) — доступны рантайму через loadImage/loadStrings */
    assets: {
      current: {},
      setAssets: function (list) {
        this.current = {};
        (list || []).forEach(function (a) { if (a && a.name) this.current[a.name] = a; }, this);
      },
      get: function (name) { return this.current[name] || null; },
      clear: function () { this.current = {}; }
    },
    saveProject: function (name, state) {
      name = String(name || 'program').slice(0, 120);
      /* тур 56: + вкладки файлов */
      var payload = { lang: state.lang, code: state.code, blocks: state.blocks || null, assets: state.assets || null,
        tabs: state.tabs || [], activeTab: state.activeTab || null, mainName: state.mainName || null };
      var json = JSON.stringify(payload);
      var idx = readIndex();
      ssSet('mc.proj.' + name, json);   // проекты — только в sessionStorage
      idx[name] = { lang: payload.lang, ts: Date.now(), size: json.length, idb: false,
        files: (payload.assets || []).length + (payload.tabs || []).length };
      writeIndex(idx);
      return name;
    },
    loadProject: function (name) {
      return new Promise(function (resolve) {
        var json = ssGet('mc.proj.' + name);
        if (!json) return resolve(null);
        try { resolve(JSON.parse(json)); } catch (e) { resolve(null); }
      });
    },
    deleteProject: function (name) {
      var idx = readIndex();
      delete idx[name];
      writeIndex(idx);
      ssDel('mc.proj.' + name);
    },
    /* Настройки */
    saveSettings: function (s) { lsSet('mc.settings', JSON.stringify(s)); },
    loadSettings: function () {
      var raw = lsGet('mc.settings');
      try { return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
    },
    /* Точки останова по языкам */
    saveBreakpoints: function (lang, bps) { lsSet('mc.bp.' + lang, JSON.stringify(bps)); },
    loadBreakpoints: function (lang) {
      var raw = lsGet('mc.bp.' + lang);
      try { return raw ? JSON.parse(raw) : {}; } catch (e) { return {}; }
    }
  };
  IDE.store = store;
})();
