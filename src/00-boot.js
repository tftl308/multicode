/* =====================================================================
   МультиКод IDE — ядро приложения.
   Все модули подключаются к единому пространству имён IDE.
   Модули соответствуют ролям шести «агентов»:
     AGENT 1 (UI/Layout)      → IDE.ui        (src/17-ui.js)
     AGENT 2 (Graphics)       → IDE.gfx       (src/04-graphics.js)
     AGENT 3 (Parsers)        → IDE.langs     (src/07…13)
     AGENT 4 (Debugger)       → IDE.rt        (src/05-runtime.js)
     AGENT 5 (Storage)        → IDE.store     (src/03-storage.js)
     AGENT 6 (Editor)         → IDE.editor    (src/14-editor.js)
   ===================================================================== */
(function () {
  'use strict';
  var g = (typeof window !== 'undefined') ? window : globalThis;
  var IDE = g.IDE = g.IDE || {};
  IDE.TOUR = 67;   // номер тура разработки — обновляется в каждом туре (см. README)
  /* тур 32: номер тура = номер версии (1.<тур>) */
  IDE.VERSION = '1.' + IDE.TOUR;
  IDE.modules = [];
  IDE.module = function (name, fn) { // регистрация модуля
    var obj = { name: name };
    IDE.modules.push(name);
    fn(IDE, obj);
    IDE[name] = obj;
    return obj;
  };
})();

/* =====================================================================
   Полифилы ES5+ для старых браузеров (IE11, старые Android WebView).
   Только то, что реально используется ядром. Все — на чистом ES5/ES3.
   ===================================================================== */
(function () {
  'use strict';
  var g = (typeof window !== 'undefined') ? window : globalThis;

  // ── Object.assign (ES2015) ──
  if (!Object.assign) {
    Object.assign = function (target) {
      if (target === null || target === undefined) throw new TypeError('Cannot convert undefined or null to object');
      var to = Object(target);
      for (var i = 1; i < arguments.length; i++) {
        var src = arguments[i];
        if (src === null || src === undefined) continue;
        for (var k in src) if (Object.prototype.hasOwnProperty.call(src, k)) to[k] = src[k];
      }
      return to;
    };
  }

  // ── Array.prototype: fill / find / findIndex / includes / isArray ──
  if (!Array.prototype.fill) {
    Array.prototype.fill = function (v, start, end) {
      var n = this.length >>> 0;
      start = start === undefined ? 0 : (start < 0 ? Math.max(n + start, 0) : Math.min(start, n));
      end = end === undefined ? n : (end < 0 ? Math.max(n + end, 0) : Math.min(end, n));
      for (var i = start; i < end; i++) this[i] = v;
      return this;
    };
  }
  if (!Array.prototype.find) {
    Array.prototype.find = function (fn, thisArg) {
      for (var i = 0; i < this.length; i++) {
        if (i in this && fn.call(thisArg, this[i], i, this)) return this[i];
      }
      return undefined;
    };
  }
  if (!Array.prototype.findIndex) {
    Array.prototype.findIndex = function (fn, thisArg) {
      for (var i = 0; i < this.length; i++) {
        if (i in this && fn.call(thisArg, this[i], i, this)) return i;
      }
      return -1;
    };
  }
  if (!Array.prototype.includes) {
    Array.prototype.includes = function (v, from) {
      var n = this.length;
      if (n === 0) return false;
      var i = from === undefined ? 0 : (from < 0 ? Math.max(n + from, 0) : from);
      for (; i < n; i++) {
        if (i in this) {
          var x = this[i];
          if (x === v || (x !== x && v !== v)) return true; // NaN-совпадение
        }
      }
      return false;
    };
  }
  if (!Array.isArray) Array.isArray = function (x) { return Object.prototype.toString.call(x) === '[object Array]'; };

  // ── String.prototype: repeat / startsWith / endsWith / includes / trim ──
  if (!String.prototype.repeat) {
    String.prototype.repeat = function (n) {
      n = parseInt(n, 10) || 0;
      if (n < 0 || n === Infinity) throw new RangeError('Invalid count value');
      if (n === 0 || this === '') return '';
      var s = String(this), out = '';
      while (n > 0) { if (n & 1) out += s; s += s; n >>= 1; }
      return out;
    };
  }
  if (!String.prototype.startsWith) {
    String.prototype.startsWith = function (p, pos) {
      var s = String(this), i = pos === undefined ? 0 : pos;
      return s.slice(i, i + p.length) === p;
    };
  }
  if (!String.prototype.endsWith) {
    String.prototype.endsWith = function (p, end) {
      var s = String(this), e = end === undefined ? s.length : end;
      return s.slice(0, e).slice(0 - p.length) === p;
    };
  }
  if (!String.prototype.includes) {
    String.prototype.includes = function (p, pos) { return String(this).indexOf(p, pos === undefined ? 0 : pos) !== -1; };
  }
  if (!String.prototype.trim) {
    String.prototype.trim = function () { return String(this).replace(/^[\s\uFEFF\xA0]+|[\s\uFEFF\xA0]+$/g, ''); };
  }

  // ── Array.prototype.fill (ES6) ──
  if (!Array.prototype.fill) {
    Array.prototype.fill = function (v, start, end) {
      var len = this.length >>> 0;
      start = start === undefined ? 0 : (start < 0 ? Math.max(len + start, 0) : Math.min(start, len));
      end = end === undefined ? len : (end < 0 ? Math.max(len + end, 0) : Math.min(end, len));
      for (var i = start; i < end; i++) this[i] = v;
      return this;
    };
  }

  // ── Math.trunc (ES6) ──
  if (!Math.trunc) Math.trunc = function (x) { x = Number(x); return x < 0 ? Math.ceil(x) : Math.floor(x); };

  // ── Date.now (IE8) ──
  if (!Date.now) Date.now = function () { return +new Date(); };

  // ── requestAnimationFrame (IE9/старые Android) ──
  if (!g.requestAnimationFrame) {
    g.requestAnimationFrame = function (cb) { return setTimeout(function () { cb(Date.now()); }, 16); };
  }
  if (!g.cancelAnimationFrame) g.cancelAnimationFrame = function (id) { clearTimeout(id); };

  // ── performance.now ──
  if (!g.performance) g.performance = { now: function () { return Date.now(); } };
  else if (!g.performance.now) g.performance.now = function () { return Date.now(); };

  // ── Promise (компактный, для UI-путей; запуск программ требует нативный
  //    async/await — см. IDE.LEGACY_CHECK ниже) ──
  if (typeof g.Promise !== 'function') {
    g.Promise = function (fn) {
      var self = this;
      self._state = 'pending';
      self._vals = [];
      self._cbs = [];
      function settle(state) {
        if (self._state !== 'pending') return;
        self._state = state;
        self._vals = Array.prototype.slice.call(arguments, 1);
        setTimeout(function () {
          for (var i = 0; i < self._cbs.length; i++) self._cbs[i].apply(null, self._vals);
        }, 0);
      }
      try {
        fn(function (v) { settle('fulfilled', v); }, function (r) { settle('rejected', r); });
      } catch (e) { settle('rejected', e); }
    };
    g.Promise.prototype.then = function (onF, onR) {
      var self = this;
      return new g.Promise(function (res, rej) {
        function tick() {
          var cb = self._state === 'fulfilled' ? onF : onR;
          if (typeof cb !== 'function') {
            (self._state === 'fulfilled' ? res : rej).apply(null, self._vals);
            return;
          }
          try { res(cb.apply(null, self._vals)); } catch (e) { rej(e); }
        }
        if (self._state === 'pending') self._cbs.push(tick);
        else setTimeout(tick, 0);
      });
    };
    g.Promise.prototype.catch = function (onR) { return this.then(null, onR); };
    g.Promise.resolve = function (v) { return new g.Promise(function (res) { res(v); }); };
    g.Promise.reject = function (r) { return new g.Promise(function (res, rej) { rej(r); }); };
    g.Promise.all = function (arr) {
      return new g.Promise(function (res, rej) {
        var left = arr.length, out = new Array(arr.length);
        if (!left) { res(out); return; }
        arr.forEach(function (p, i) {
          g.Promise.resolve(p).then(function (v) {
            out[i] = v;
            if (--left === 0) res(out);
          }, rej);
        });
      });
    };
  }
})();

