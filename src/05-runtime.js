/* =====================================================================
   AGENT 4: Debugger & Error Handler + среда выполнения программ.
   - Хук __rt__.stmt(line) вставляется перед каждым оператором
     сгенерированного кода: контроль остановки, точки останова, шаг,
     предупреждение о бесконечном цикле.
   - Дружелюбные сообщения об ошибках для студентов + подсказки.
   - Ввод/вывод консоли (async), форматирование значений по языку.
   - Общие рантайм-функции: индексация, методы списков/строк, div/mod и т.д.
   ===================================================================== */
(function () {
  'use strict';
  var g = (typeof window !== 'undefined') ? window : globalThis;
  var IDE = g.IDE;

  /** Поддержка нативного async/await в этом движке (кэшируется). */
  var _asyncOK;
  function engineAsyncOK() {
    if (_asyncOK === undefined) {
      try { _asyncOK = !!(new Function('return (async function(){});'))(); }
      catch (e) { _asyncOK = false; }
    }
    return _asyncOK;
  }

  /* ---------- Ошибки ---------- */
  function ProgError(message, hint, line) {
    this.name = 'ProgError';
    this.message = message;
    this.hint = hint || '';
    this.line = line || 0;
    this.col = 0;
  }
  ProgError.prototype = Object.create(Error.prototype);
  function StopSignal() { this.name = 'StopSignal'; this.message = 'stopped'; }
  StopSignal.prototype = Object.create(Error.prototype);

  IDE.rt = {
    ProgError: ProgError, StopSignal: StopSignal,
    /* Текущий контекст выполнения (создаётся на каждый запуск) */
    current: null,
    /** Есть ли в движке нативный async/await (кэш). IE11/старые — false. */
    asyncOK: function () { return engineAsyncOK(); },

    /** Создание среды выполнения. opts: {lang, profile} */
    create: function (opts) {
      opts = opts || {};
      var rt = {
        lang: opts.lang || 'javascript',
        profile: opts.profile || 'js',       // правила вывода значений
        noPromise: !!(opts.noPromise || !engineAsyncOK()), // legacy: нет async/await в движке
        stopped: false,
        lastLine: 0, count: 0, lastYield: Date.now(),
        t0: Date.now(), longWarned: false,
        hasLoop: false,                        // есть ли setup/draw анимация
        varsSnapshot: function () { return {}; }
      };
      IDE.rt._svTop = 0;   /* тур 49: пул saveVarsM чист на новое выполнение */
      rt.newInstance = function (S2, name2, args2) { return IDE.rt.newInstance(S2, name2, args2); };
      /* тур 49: синхронная отметка строки для ПОЗИЦИЙ В ВЫРАЖЕНИЯХ (условие
         цикла): строка ошибки атрибутируется правильно, промис НЕ создаётся;
         yield остаётся на ведущем хуке тела цикла */
      rt.mark = function (line) { rt.lastLine = line; rt.count++; };
      rt.zeroStep = function (ln) { IDE.rt.zeroStep(ln); };   /* тур 31 (аудит №3): шаг range()=0 */
      rt.stop = function () {
        rt.stopped = true;
        if (rt._inputReject) { try { rt._inputReject(new StopSignal()); } catch (e) {} }
      };
      rt.tick = function () {
        if (rt.noPromise) { // старый браузер без Promise: синхронная деградация
          if (rt.stopped) throw new StopSignal();
          return;
        }
        return new Promise(function (resolve, reject) {
          if (rt.stopped) return reject(new StopSignal());
          var now = Date.now();
          if (now - rt.lastYield > 40) {           // уступаем поток UI
            rt.lastYield = now;
            if (!rt.hasLoop && now - rt.t0 > 8000 && !rt.longWarned && IDE.ui) {
              rt.longWarned = true;
              IDE.ui.consoleWrite(IDE.i18n.t('longRun'), 'warn');
            }
            return g.setTimeout(function () {
              if (rt.stopped) reject(new StopSignal()); else resolve();
            }, 0);
          }
          resolve();
        });
      };
      rt.stmt = function (line) {
        if (rt.noPromise) { // без Promise: только трекинг строки и проверка стопа
          rt.lastLine = line; rt.count++;
          if (rt.stopped) throw new StopSignal();
          return;
        }
        rt.lastLine = line;
        rt.count++;
        /* тур 50: синхронный стоп и в обычном режиме — СИНХРОННЫЕ функции
           (тур 50, без await) останавливаются мгновенно, а не на ближайшем
           async-границе; async-вызывающие получают обычный rejection */
        if (rt.stopped) throw new StopSignal();
        /* тур 49: обычный случай — undefined (промис НЕ создаётся); промис —
           только на тике (каждый 1024-й шаг), кодген ждёт его УСЛОВНО:
           «var __tk=__rt__.stmt(L); if(__tk) await __tk;» — микрозадачи на
           каждую инструкцию больше не платим, а остановка работает как раньше */
        var needTick = (rt.count % 1024 === 0);
        if (!needTick) return undefined;
        var prTick = new Promise(function (resolve, reject) {
          rt.tick().then(function () {
            if (rt.stopped) return reject(new StopSignal());
            resolve();
          }, reject);
        });
        /* тур 50: синхронный вызов может БРОСИТЬ этот промис (await нет) —
           защитный catch не даёт повиснуть unhandled rejection; ожидающие
           всё равно получают rejection (хэндлер не мешает другим) */
        if (typeof prTick.catch === 'function') prTick.catch(function () {});
        return prTick;
      };
      // языковые флаги: pythonMod, strictIndex, throwDivZero
      ['pythonMod', 'strictIndex', 'throwDivZero'].forEach(function (f) { if (opts[f]) rt[f] = true; });
      rt.classes = {}; // пользовательские классы (минимальное ООП python)
      rt.t0 = Date.now(); // старт программы — для time()/millis()
      IDE.rt.current = rt;
      return rt;
    },

    /* ---------- Область видимости (Proxy): контроль необъявленных имён ---------- */
    makeScope: function (live) {
      var target = {};
      var hasSym = typeof Symbol !== 'undefined';
      // IE11 (нет Proxy): обычный объект — необъявленные имена даст JS-движок
      // как ReferenceError, дружелюбный текст добавит friendly();
      // поведение «Переменная «x» не определена» доступно только с Proxy.
      if (typeof Proxy !== 'function') {
        /* тур 41 (задание 3): live-имена (mouseX, width…) — с set-ловушкой:
           раньше это был getter-only, и присваивание живого имени (width = 400)
           в strict mode падало TypeError. Теперь семантика как у Proxy:
           присвоили — читается присвоенное, не трогали — живое значение. */
        var liveVals = {};
        if (live) for (var lk in live) { (function (k) {
          try {
            Object.defineProperty(target, k, {
              get: function () { return (k in liveVals) ? liveVals[k] : live[k]; },
              set: function (v) { liveVals[k] = v; },
              configurable: true, enumerable: true
            });
          } catch (e) { target[k] = live[k]; }
        })(lk); }
        return target;
      }
      return new Proxy(target, {
        get: function (o, k) {
          if (k in o) return o[k];
          if (typeof k === 'string' && live && k in live) return live[k];
          /* тур 59: pascal/кумир/1С канонизируют имена в нижний регистр — константы
             (LINES, POINTS, CLOSE, P3D…) ищем без учёта регистра; python/js/java/c
             остаются регистрозависимыми */
          if (typeof k === 'string' && live) {
            var rtCI = IDE.rt.current;
            /* тур 59 (аудит): 1С-язык живёт с profile 'python' (формат вывода),
               поэтому для него проверяем ЯЗЫК, а не профиль — и приложение,
               и тестовый harness передают lang: 'onesc' */
            if (rtCI && (rtCI.profile === 'pascal' || rtCI.profile === 'kumir' || rtCI.lang === 'onesc' || rtCI.profile === 'onesc')) {
              var upCI = k.toUpperCase();
              if (upCI !== k && upCI in live) return live[upCI];
            }
          }
          if (typeof k === 'string' && k !== 'then' && !(hasSym && k === Symbol.asyncIterator) && typeof k !== 'symbol')
            throw new ProgError(
              IDE.i18n.lang === 'en'
                ? 'Variable "' + k + '" is not defined'
                : 'Переменная «' + k + '» не определена',
              IDE.i18n.lang === 'en'
                ? 'Assign a value to it first (x = 1) or check the spelling.'
                : 'Сначала присвойте ей значение (x = 1) или проверьте написание.',
              IDE.rt.current ? IDE.rt.current.lastLine : 0);
          return undefined;
        },
        set: function (o, k, v) { o[k] = v; return true; },
        has: function (o, k) { return k in o; },
        deleteProperty: function (o, k) { delete o[k]; return true; },
        ownKeys: function (o) { return Object.keys(o); }
      });
    },

    /* ---------- Ввод/вывод ---------- */
    print: function (items, opts) {
      opts = opts || {};
      var s = items.map(function (v) { return IDE.rt.fmt(v, opts.profile); }).join(opts.sep !== undefined ? opts.sep : ' ');
      if (opts.nl !== false) s += '\n';
      if (IDE.ui) IDE.ui.consoleWrite(s, 'log', true);
    },
    printfmt: function (fmt, args, profile) {
      var out = '', ai = 0, i = 0;
      while (i < fmt.length) {
        var ch = fmt[i];
        if (ch === '%' && i + 1 < fmt.length) {
          var spec = '';
          i++;
          while (i < fmt.length && '0123456789.-+ #'.indexOf(fmt[i]) >= 0) spec += fmt[i++];
          if (i >= fmt.length) break;
          var conv = fmt[i++];
          var arg = args[ai];
          var num = Number(arg);
          /* тур 52: ширина — ПЕРВЫЕ цифры спецификации («%5.1f» → 5);
             раньше брались последние («.1») и ширина терялась при точности */
          var w = (spec.match(/(^\d+)/)||[0,0])[1];
          function pad(s){ s=String(s); if(w>s.length){var need=w-s.length;s=spec[0]==='0'?'0'.repeat(need)+s:' '.repeat(need)+s;} return s;}
          /* тур 52: %d — усечение к нулю (как int()); раньше Math.round давал
             «4» для 3.5, а переводы печатали 3.5 — прямое и переведённое
             исполнение обязаны совпадать */
          if (conv === 'd') { ai++; out += pad(String(Math.trunc(num))); }
          else if (conv === 'f') { ai++; var pr=((spec.match(/\.(\d+)/))||[0,6])[1]; if(spec.indexOf('.')<0)pr=6; out += pad(num.toFixed(pr)); }
          else if (conv === 's') { ai++; out += pad(IDE.rt.fmt(arg, profile)); }
          else if (conv === 'c') { ai++; out += (typeof arg === 'string' ? arg : String.fromCharCode(num || 0)); }
          else if (conv === 'n') { out += '\n'; }
          else if (conv === '%') { out += '%'; }
          else { out += conv; }
        } else if (ch === '\\' && i + 1 < fmt.length) {
          var nx = fmt[i + 1];
          i += 2;
          out += nx === 'n' ? '\n' : nx === 't' ? '\t' : nx === '\\' ? '\\' : nx === '0' ? '' : nx;
        } else { out += ch; i++; }
      }
      if (IDE.ui) IDE.ui.consoleWrite(out, 'log', true);
    },
    /** Ожидание ввода пользователя в консоли */
    input: function (prompt) {
      var rt = IDE.rt.current;
      // python: числовой ответ input() становится числом (иначе '7' * 2 дало бы '77')
      function normIn(v) {
        if (rt && rt.profile === 'python' && typeof v === 'string') {
          var t = v.replace(/^\s+|\s+$/g, '');
          if (t && /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(t)) return Number(t);
        }
        return v;
      }
      if (rt && rt.noPromise) { // старый браузер: синхронный prompt()
        if (prompt) IDE.ui.consoleWrite(String(prompt), 'in', true);
        var pv = (typeof g !== 'undefined' && g.prompt) ? g.prompt(String(prompt || '')) : '';
        if (pv === null) pv = '';
        IDE.ui.consoleWrite(String(pv) + '\n', 'in', true);
        return normIn(pv);
      }
      return new Promise(function (resolve, reject) {
        /* тур 31 (аудит №37): без активной консоли ввода нет — молчаливый фиктивный
           ответ "5" маскировал ошибку (программа «работала» с неверными данными) */
        if (!IDE.ui || !IDE.ui.consoleAwaitInput) {
          reject(new ProgError('Ввод недоступен: консоль неактивна',
            'Запустите программу из IDE (Ctrl+Enter) и введите значение в консоли.',
            (rt && rt.lastLine) || 0));
          return;
        }
        if (prompt) IDE.ui.consoleWrite(String(prompt), 'in', true);
        IDE.ui.consoleAwaitInput('', function (val) { resolve(normIn(val)); },
          function (e) { reject(e); });
      });
    },
    sleep: function (sec) {
      var rt = IDE.rt.current;
      var ms = Math.max(0, Number(sec) * 1000);
      if (rt && rt.noPromise) { if (rt.stopped) throw new StopSignal(); return; } // мгновенно
      return new Promise(function (resolve, reject) {
        if (rt && rt.stopped) return reject(new StopSignal());
        g.setTimeout(function () {
          if (rt && rt.stopped) reject(new StopSignal()); else resolve();
        }, Math.min(ms, 60000));
      });
    },

    /* ---------- Форматирование значений (правила языка) ---------- */
    fmt: function (v, profile) {
      profile = profile || 'js';
      if (v === null || v === undefined) return profile === 'python' ? 'None' : (profile === 'kumir' ? 'None' : 'null');
      if (typeof v === 'boolean') {
        if (profile === 'python') return v ? 'True' : 'False';
        if (profile === 'pascal') return v ? 'TRUE' : 'FALSE';
        if (profile === 'kumir') return v ? 'да' : 'нет';
        return v ? 'true' : 'false';
      }
      if (typeof v === 'number') {
        return String(v);
      }
      if (typeof v === 'string') return v;
      if (Array.isArray(v)) {
        var self = this;
        var items = v.map(function (x) {
          if (typeof x === 'string') return profile === 'python' ? "'" + x + "'" : '"' + x + '"';
          return self.fmt(x, profile);
        });
        return '[' + items.join(', ') + ']';
      }
      if (typeof v === 'object' && v.__cls__) {
        var cls = IDE.rt.current && IDE.rt.current.classes && IDE.rt.current.classes[v.__cls__];
        if (cls && typeof cls.__str__ === 'function') return String(cls.__str__(v));
      }
      if (typeof v === 'object' && (profile === 'python' || v.__mcDict__)) {
        // словарь: {'a': 1, 'b': 2} (в т.ч. из python-перевода в любом профиле)
        var self2 = this;
        var kvs = Object.keys(v).map(function (k) {
          return "'" + k + "': " + self2.fmt(v[k], profile);
        });
        return '{' + kvs.join(', ') + '}';
      }
      return String(v);
    },

    /* ---------- Помощники для сгенерированного кода ---------- */
    /** Деление: для Python/КуМира — ошибка при делении на ноль */
    div: function (a, b) {
      var rt = IDE.rt.current;
      if (b === 0 && rt && rt.throwDivZero) {
        throw new ProgError(
          IDE.i18n.lang === 'en' ? 'Division by zero' : 'Деление на ноль',
          IDE.i18n.lang === 'en' ? 'Check the divisor before dividing.' : 'Проверьте делитель перед делением.',
          rt.lastLine);
      }
      return a / b;
    },
    floordiv: function (a, b) {
      var rt = IDE.rt.current;
      if (b === 0 && rt && rt.throwDivZero)
        throw new ProgError(IDE.i18n.lang === 'en' ? 'Division by zero' : 'Деление на ноль', '', rt.lastLine);
      return Math.floor(a / b);
    },
    mod: function (a, b) {
      var rt = IDE.rt.current;
      // python: "шаблон %s" % значение (или кортеж-список значений)
      if (typeof a === 'string') return IDE.rt.percentFmt(a, b);
      if (b === 0 && rt && rt.throwDivZero)
        throw new ProgError(IDE.i18n.lang === 'en' ? 'Division by zero (mod)' : 'Деление на ноль (остаток)', '', rt.lastLine);
      if (rt && rt.pythonMod) { // знак по делителю (правила Python)
        return ((a % b) + b) % b;
      }
      return a % b;
    },
    /** toFixed с округлением «к чётному» на точных полуслучаях (как в Python: '%.1f' % 2.25 → '2.2') */
    toFixedEven: function (v, p) {
      var m = Math.pow(10, p), y = v * m, fl = Math.floor(y), r;
      if (Math.abs(y - fl - 0.5) < 1e-12) r = (fl % 2 === 0) ? fl : fl + 1;  // ничья → чётный сосед
      else r = Math.round(y);
      return (r / m).toFixed(p);
    },
    /** python-подмножество форматирования %: %s %d %f %.Nf %x %o %e %g %% */
    percentFmt: function (fmt, vals) {
      if (!Array.isArray(vals)) vals = [vals];
      var vi = 0, out = '';
      for (var i = 0; i < fmt.length; i++) {
        var c = fmt[i];
        if (c !== '%') { out += c; continue; }
        if (fmt[i + 1] === '%') { out += '%'; i++; continue; }
        var m = /^%([-+ 0#]*)(\d*)(?:\.(\d+))?([diouxXeEfFgGrsca])/.exec(fmt.slice(i));
        if (!m) { out += c; continue; }
        i += m[0].length - 1;
        var v = vals[vi++];
        out += IDE.rt.fmtSpec(v, { flags: m[1], width: m[2] ? +m[2] : null, prec: m[3] !== undefined ? +m[3] : null, type: m[4] });
      }
      return out;
    },
    /** формат одного значения по спецификации (%-тип или f-строки {:type}) */
    fmtSpec: function (v, sp) {
      var type = sp.type || (typeof v === 'number' ? 'g' : 's');
      var r;
      switch (type) {
        case 's': r = IDE.rt.str(v); break;
        case 'c': r = String.fromCharCode(IDE.rt.int(v)); break;
        case 'd': case 'u': r = String(IDE.rt.int(v)); break;
        case 'x': r = (IDE.rt.int(v) >>> 0).toString(16); break;
        case 'X': r = (IDE.rt.int(v) >>> 0).toString(16).toUpperCase(); break;
        case 'o': r = (IDE.rt.int(v) >>> 0).toString(8); break;
        case 'b': r = (IDE.rt.int(v) >>> 0).toString(2); break;
        case 'e': r = Number(v).toExponential(sp.prec === null || sp.prec === undefined ? 6 : sp.prec); break;
        case 'E': r = Number(v).toExponential(sp.prec === null || sp.prec === undefined ? 6 : sp.prec).toUpperCase(); break;
        case 'f': case 'F': r = IDE.rt.toFixedEven(Number(v), sp.prec === null || sp.prec === undefined ? 6 : sp.prec); break;
        case 'g': case 'G': {
          var p = sp.prec === null || sp.prec === undefined ? 6 : sp.prec;
          var num = Number(v);
          r = String(Number(num.toPrecision(p <= 0 ? 1 : p)));
          break;
        }
        case '%': r = (Number(v) * 100).toFixed(sp.prec === null || sp.prec === undefined ? 6 : sp.prec) + '%'; break;
        default: r = IDE.rt.str(v);
      }
      if (sp.flags && sp.flags.indexOf('+') >= 0 && typeof v === 'number' && v >= 0 && 'defFgGeE%'.indexOf(type) >= 0) r = '+' + r;
      else if (sp.flags && sp.flags.indexOf(' ') >= 0 && typeof v === 'number' && v >= 0 && 'defFgGeE%'.indexOf(type) >= 0) r = ' ' + r;
      if (sp.width && r.length < sp.width) {
        var zeroPad = sp.flags && sp.flags.indexOf('0') >= 0 && 'difFgGeExXo%'.indexOf(type) >= 0;
        var neg = r.charAt(0) === '-' || r.charAt(0) === '+';
        while (r.length < sp.width) r = zeroPad && !neg ? '0' + r : (sp.fill || ' ') + r;
      }
      return r;
    },
    pow: Math.pow,
    /** Индексация списков/строк: отрицательные индексы как в Python */
    index: function (obj, i) {
      if (typeof obj === 'number') {
        var rtN = IDE.rt.current;
        throw new ProgError('Число не поддерживает индексацию [i]',
          'Индексы работают у списков и строк: s[0], a[i].', rtN ? rtN.lastLine : 0);
      }
      if (obj === null || obj === undefined) {
        var rt0 = IDE.rt.current;
        throw new ProgError(
          IDE.i18n.lang === 'en' ? 'Value is not a list' : 'Значение не является списком',
          '', rt0 ? rt0.lastLine : 0);
      }
      if (typeof i === 'number' && i < 0) i += obj.length;
      var v = obj[i];
      if (v === undefined && typeof i === 'number' && (i < 0 || i >= obj.length)) {
        var rt = IDE.rt.current;
        if (rt && rt.strictIndex) {
          throw new ProgError(
            (IDE.i18n.lang === 'en' ? 'Index ' : 'Индекс ') + i +
            (IDE.i18n.lang === 'en' ? ' is out of range (length ' : ' вне диапазона (длина ') + obj.length + ')',
            '', rt.lastLine);
        }
      }
      return v;
    },
    /** тур 58: del a[i] / del d[«ключ»] — удаление элемента списка / ключа словаря.
        Отрицательный индекс — с конца (как у чтения a[-1]); вне диапазона и
        отсутствующий ключ — честные ошибки (python: IndexError/KeyError). */
    delitem: function (obj, i) {
      var rtD = IDE.rt.current;
      var lnD = rtD ? rtD.lastLine : 0;
      var enD = IDE.i18n.lang === 'en';
      if (obj === null || obj === undefined)
        throw new ProgError(enD ? 'Deleting from an undefined value' : 'Удаление элемента из неопределённого значения',
          enD ? 'The list is not set — create it before del.' : 'Список не задан — создайте его до del.', lnD);
      if (Array.isArray(obj)) {
        var n = obj.length;
        if (typeof i === 'number' && i < 0) i += n;
        if (typeof i !== 'number' || !isFinite(i) || Math.floor(i) !== i)
          throw new ProgError(enD ? 'The delete index must be an integer' : 'Индекс удаления должен быть целым числом',
            enD ? 'del a[i] — i must be an integer, e.g. del a[0].' : 'del a[i] — i: целое число, например del a[0].', lnD);
        if (i < 0 || i >= n)
          throw new ProgError((enD ? 'Delete index ' : 'Индекс удаления ') + i +
            (enD ? ' is out of range (length ' : ' вне диапазона (длина ') + n + ')',
            enD ? 'Allowed: 0…' + (n - 1) + '; negative counts from the end: -1 is the last.' :
              'Допустимо: 0…' + (n - 1) + '; отрицательный считается с конца: -1 — последний.', lnD);
        obj.splice(i, 1);
        return null;
      }
      if (typeof obj === 'object') {
        if (!Object.prototype.hasOwnProperty.call(obj, String(i)))
          throw new ProgError((enD ? 'Key "' : 'Ключ «') + i + (enD ? '" not found' : '» не найден'),
            enD ? 'Cannot delete a missing dictionary key.' : 'Нельзя удалить отсутствующий ключ словаря.', lnD);
        delete obj[i];
        return null;
      }
      throw new ProgError(enD ? 'del works with lists and dictionaries only' : 'Удаление элемента возможно только из списка или словаря',
        enD ? 'del a[i] — list, del d["key"] — dictionary. Strings cannot be changed.' :
          'del a[i] — список, del d["ключ"] — словарь. Строки изменить нельзя.', lnD);
    },
    setitem: function (obj, i, v) {
      var rt0 = IDE.rt.current;
      if (i < 0) i += obj.length;
      if (rt0 && rt0.strictIndex && (i < 0 || i >= obj.length)) {
        throw new ProgError(
          (IDE.i18n.lang === 'en' ? 'Index ' : 'Индекс ') + i +
          (IDE.i18n.lang === 'en' ? ' is out of range (length ' : ' вне диапазона (длина ') + (obj ? obj.length : 0) + ')',
          'Для добавления элемента в конец используйте append(): список.append(значение)', rt0.lastLine);
      }
      obj[i] = v;
      return v;
    },
    len: function (v) {
      var rtL = IDE.rt.current;
      if (typeof v === 'number' && rtL && rtL.profile === 'python')
        throw new ProgError('len() применим только к строке, списку или словарю (получено число)',
          'Для округления числа используйте round(), для модуля — abs().', rtL.lastLine);
      if (v === null || v === undefined) return 0;
      if (typeof v === 'string') {
        /* тур 31 (аудит №9): python — символы Unicode (len("😀")=1), не UTF-16
           юниты. Подсчёт code points — ES5-совместимым циклом (суррогатные пары
           схлопываются), без Array.from — его нет в IE11 (аудит ES5).
           JS-профиль — .length (юниты), как в реальном JavaScript */
        if (rtL && rtL.profile === 'python') {
          var cp = 0;
          for (var ci = 0; ci < v.length; ci++) {
            var cc = v.charCodeAt(ci);
            if (cc >= 0xD800 && cc <= 0xDBFF && ci + 1 < v.length) {
              var cc2 = v.charCodeAt(ci + 1);
              if (cc2 >= 0xDC00 && cc2 <= 0xDFFF) ci++;   // младшая половина пары — тот же символ
            }
            cp++;
          }
          return cp;
        }
        return v.length;
      }
      if (Array.isArray(v)) return v.length;
      if (typeof v === 'object') return Object.keys(v).length;
      return 0;
    },
    str: function (v) {
      if (typeof v === 'string') return v;
      if (v === null || v === undefined) return '';
      return IDE.rt.fmt(v, IDE.rt.current ? IDE.rt.current.profile : 'js');
    },
    num: function (v) {
      if (typeof v === 'number') return v;
      var n = parseFloat(v);
      return isNaN(n) ? 0 : n;   // для readln/ввода: некорректное число → 0
    },
    int: function (v) {
      v = Number(v);
      if (isNaN(v)) return 0;
      return Math.trunc(v);
    },
    /** Оператор in / не in (Python) */
    inOp: function (val, cont) {
      if (cont === null || cont === undefined) return false;
      if (typeof cont === 'string') return cont.indexOf(String(val)) >= 0;
      if (typeof cont === 'object' && !Array.isArray(cont)) return IDE.rt.str(val) in cont || String(val) in cont;
      return cont.indexOf(val) >= 0;
    },
    /** for x in …: массив — как есть, строка — посимвольно, объект (словарь) — по ключам */
    iterable: function (x) {
      /* тур 55: for x in None/неопределённое — честная ошибка вместо молчаливого
         пустого цикла (жалоба: опечатка self.other/self.others глоталась тихо) */
      if (x === null || x === undefined)
        throw new ProgError('Итерация неопределённого значения',
          'for x in … — то, что после in, не задано (None/undefined). Частая причина: несуществующий атрибут (опечатка в self.имя) или переменная без значения.',
          (IDE.rt.current && IDE.rt.current.lastLine) || 0);
      if (Array.isArray(x) || typeof x === 'string') return x;
      if (typeof x === 'object') return Object.keys(x);
      /* тур 55: число/логическое — тоже честная ошибка (for-of по числу в
         JS/Python — TypeError); раньше молчаливый пустой цикл */
      throw new ProgError('Значение не является итерируемым',
        'for x in … — ожидается список, строка, словарь или range, получено: ' +
        (typeof x === 'number' ? 'число ' + x : 'логическое ' + x) + '.',
        (IDE.rt.current && IDE.rt.current.lastLine) || 0);
    },
    /** тур 31 (аудит №3): шаг for-range = 0 в скомпилированном цикле — ошибка с именем строки */
    zeroStep: function (line) {
      throw new ProgError('Шаг range() не может быть нулём',
        'range(a, b, 0) — бесконечный цикл. Укажите ненулевой шаг: range(a, b, 2).', line || 0);
    },
    /** Диапазон range(a,b,step) как список (для for x in range) */
    rangeList: function (a, b, step) {
      if (b === undefined) { b = a; a = 0; }   // range(5) = range(0, 5)
      step = step === undefined ? 1 : step;
      /* тур 31 (аудит №3): range(a,b,0) — как в Python: ошибка, а не молчаливый шаг 1 */
      if (step === 0) throw new ProgError('Шаг range() не может быть нулём',
        'range(a, b, 0) — бесконечный цикл. Укажите ненулевой шаг: range(a, b, 2).',
        (IDE.rt.current && IDE.rt.current.lastLine) || 0);
      var out = [];
      if (step > 0) for (var i = a; i < b; i += step) { out.push(i); if (out.length > 1e6) break; }
      else for (var j = a; j > b; j += step) { out.push(j); if (out.length > 1e6) break; }
      return out;
    },
    /** new Имя(…) для пользовательских классов; системные → null */
    newInstance: function (S, name, args) {
      var f = null;
      try { f = S[name]; } catch (e) { return null; }
      if (typeof f !== 'function') return null;
      return f.apply(null, args || []);
    },
    /** Сохранение/восстановление параметров функций (лексическая область видимости) */
    /* Изоляция кадров функции: снимок области видимости на входе, восстановление на выходе.
     * Семантика: параметры — всегда локальны кадру; локальные переменные удаляются;
     * C/Pascal/КуМИР/JS (keep=null): внешние имена сохраняют новые значения (мутация глобалов);
     * python (keep=[…]): внешние имена восстанавливаются, КРОМЕ объявленных `global`. */
    saveVars: function (S, names) {
      var keys = Object.keys(S);
      var saved = { __keys__: keys, __params__: names || [] };
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        try { saved['__v__' + k] = S[k]; } catch (e) { saved['__v__' + k] = undefined; }
      }
      return saved;
    },
    /* тур 48 (профиль esfera: 57% кадра — save/restore скоупа): для
       mutate-стиля (C/Pascal/КуМИР/JS/Java/1С) значения из снапшота НЕ
       читаются — восстанавливаются только ЗАТОЕНЁННЫЕ ПАРАМЕТРЫ.
       Быстрый путь: ключи без значений + хеш вместо indexOf. */
    /* тур 48: имена кадра известны кодгену — Object.keys по Proxy НЕ нужен.
       Две категории (семантика тура 27 точно):
       - declared (параметры + var-объявления): существовавший глобал — ВОССТАНОВИТЬ
         (аудит №4 тур 31), нового — УДАЛИТЬ;
       - assigned (просто присваивания без объявления): существовавший глобал —
         МУТИРОВАТЬ (значение остаётся), нового — УДАЛИТЬ. */
    /* тур 49 (предложение 2): пул объектов сохранения — saveVarsM/restoreVarsM
       строго вложены (try/finally), поэтому объекты переиспользуются вместо
       аллокации 2 объектов на каждый вызов; _svTop сбрасывается в create() */
    _svPool: [], _svTop: 0,
    saveVarsM: function (S, declared, assigned) {
      var R = IDE.rt;
      var idx = R._svTop++;
      var pool = R._svPool;
      var sv = pool[idx];
      if (!sv) sv = pool[idx] = {};
      var pv = sv.__pv__;
      if (!pv) pv = sv.__pv__ = {};
      for (var pk in pv) delete pv[pk];
      if (declared) for (var i = 0; i < declared.length; i++) {
        var n = declared[i];
        if (n in S) { try { pv[n] = S[n]; } catch (e) { pv[n] = undefined; } }
      }
      var na = sv.__newA__;
      if (!na) na = sv.__newA__ = [];
      na.length = 0;
      if (assigned) for (var j = 0; j < assigned.length; j++) {
        var a = assigned[j];
        if (!(a in S)) na.push(a);
      }
      sv.__names__ = declared || [];
      return sv;
    },
    restoreVarsM: function (S, saved, keep) {
      if (!saved || !saved.__names__) return;
      try {
        var pv = saved.__pv__ || {};
        if (keep === null || keep === undefined) {   // keepAll (точки входа): новые имена остаются (school-модель)
          for (var pE in pv) { try { S[pE] = pv[pE]; } catch (e) {} }
          return;
        }
        var keepSet = null;
        if (keep && keep.length) { keepSet = {}; for (var w = 0; w < keep.length; w++) keepSet[keep[w]] = 1; }
        var ns = saved.__names__;
        for (var i = 0; i < ns.length; i++) {
          var n = ns[i];
          if (n in pv) { try { S[n] = pv[n]; } catch (e) {} }      // объявление затенило глобал — вернуть
          else if (!keepSet || !keepSet[n]) { try { delete S[n]; } catch (e) {} }   // новый локал — удалить
        }
        var na = saved.__newA__ || [];
        for (var k = 0; k < na.length; k++) {
          if (!keepSet || !keepSet[na[k]]) { try { delete S[na[k]]; } catch (e) {} }   // новое имя присваивания — удалить
        }
      } finally {
        IDE.rt._svTop--;   /* тур 49: вернуть слот пула (try/finally гарантирует парность) */
      }
    },
    restoreVars: function (S, saved, keep, mutate) {
      if (!saved || !saved.__keys__) return;
      var params = {};
      for (var q = 0; q < saved.__params__.length; q++) params[saved.__params__[q]] = 1;
      var keepAll = (keep === null || keep === undefined);
      // mutate (тур 27): 'locals'-стиль — существующие глобалы функция мутирует
      // (C/Pascal/КуМИР/JS/Java/1С), python без global — возвращает старое значение
      var keepSet = {};
      if (!keepAll && keep) for (var w = 0; w < keep.length; w++) keepSet[keep[w]] = 1;
      var now = Object.keys(S);
      /* тур 48 (esfera: 16000 вызовов методов на кадр): было indexOf по списку
         ключей на КАЖДОЕ имя — O(n×m) строковых сравнений на вызов; теперь
         хеш «было ли имя до вызова» — O(n+m) */
      var had = {};
      for (var h = 0; h < saved.__keys__.length; h++) had[saved.__keys__[h]] = 1;
      // 1) имена, появившиеся во время вызова: локальные — удалить.
      //    keepAll (C/Pascal/КуМИР/JS-стиль «все присваивания глобальны», а также
      //    точки входа setup/draw в Python) — новые имена ОСТАВЛЯЮТСЯ.
      for (var i = 0; i < now.length; i++) {
        var nk = now[i];
        if (!had[nk] && !keepAll && !keepSet[nk]) { try { delete S[nk]; } catch (e) {} }
      }
      // 2) имена, существовавшие до вызова
      for (var j = 0; j < saved.__keys__.length; j++) {
        var k2 = saved.__keys__[j];
        if (params[k2]) { try { S[k2] = saved['__v__' + k2]; } catch (e) {} continue; } // параметр: вернуть
        if (keepAll || mutate || keepSet[k2]) continue; // глобал: сохранить новую value (C-стиль / python global)
        try { S[k2] = saved['__v__' + k2]; } catch (e) {} // python без global: вернуть старое
      }
    },
    /** Методы списков/строк в стиле Python+JS */
    method: function (obj, name, args) {
      args = args || [];
      var rt = IDE.rt.current;
      /* тур 63: ИмяКласса.метод(self, …) — вызов через САМ КЛАСС (python-идиома
         Ball.__init__(self, x) в конструкторе потомка). Конструктор помечен
         __mcCls; метод ищется в таблице класса (в ней и унаследованные методы),
         self передаётся ПЕРВЫМ аргументом как в записи */
      if (typeof obj === 'function' && obj.__mcCls && rt && rt.classes && rt.classes[obj.__mcCls]) {
        var cm = rt.classes[obj.__mcCls][name];
        if (cm) return cm.apply(null, args);
        throw new ProgError((IDE.i18n.lang === 'en' ? 'Class ' : 'У класса «') + obj.__mcCls + (IDE.i18n.lang === 'en' ? '" has no method .' : '» нет метода .') + name + '()', '', rt.lastLine);
      }
      // Пользовательские классы: p.move(...) → метод класса p.__cls__
      if (obj && typeof obj === 'object' && !Array.isArray(obj) && obj.__cls__ &&
          rt && rt.classes && rt.classes[obj.__cls__]) {
        /* тур 54: экземпляр пользовательского класса — метод либо есть в таблице
           класса, либо это ОШИБКА. Раньше отсутствие проваливалось в словарную
           ветку ниже: b.get() на экземпляре без get возвращал null (словарный
           .get!) вместо «Неизвестный метод» */
        if (rt.classes[obj.__cls__][name]) return rt.classes[obj.__cls__][name].apply(null, [obj].concat(args));
        noMethod();
      }
      if (obj === null || obj === undefined)
        throw new ProgError((IDE.i18n.lang === 'en' ? 'Cannot call .' : 'Нельзя вызвать .') + name + '() ' + (IDE.i18n.lang === 'en' ? 'of nothing' : 'от «ничего»'), '', rt ? rt.lastLine : 0);
      function noMethod() {
        throw new ProgError(
          (IDE.i18n.lang === 'en' ? 'Unknown method .' : 'Неизвестный метод .') + name + '() ' +
          (IDE.i18n.lang === 'en' ? 'for ' : 'для ') + (Array.isArray(obj) ? 'list' : typeof obj), '', rt ? rt.lastLine : 0);
      }
      if (Array.isArray(obj)) {
        switch (name) {
          case 'append': case 'push': obj.push(args[0]); return null;
          case 'pop': return obj.length ? obj.pop() : (rt && rt.strictIndex ? function(){throw new ProgError('pop from empty list','',rt.lastLine);}() : undefined);
          case 'insert': obj.splice(IDE.rt.int(args[0]), 0, args[1]); return null;
          case 'remove': { var ix = obj.indexOf(args[0]); if (ix >= 0) obj.splice(ix, 1); return null; }
          case 'index': return obj.indexOf(args[0]);
          case 'count': return obj.filter(function (x) { return x === args[0]; }).length;
          case 'clear': obj.length = 0; return null;
          case 'reverse': obj.reverse(); return null;
          case 'sort': obj.sort(function (a, b) { return a < b ? -1 : (a > b ? 1 : 0); }); return null;
          case 'extend': case 'concat': Array.prototype.push.apply(obj, args[0] || []); return null;
          case 'copy': case 'slice': return obj.slice();
          case 'join': return obj.join(args[0] === undefined ? '' : args[0]);
          case 'includes': case 'contains': return obj.indexOf(args[0]) >= 0;
          case 'splice': return obj.splice.apply(obj, args);
          case 'shift': return obj.shift();
          case 'unshift': obj.unshift(args[0]); return obj.length;
          case 'length': return obj.length;
        }
      }
      if (typeof obj === 'string') {
        var s = obj;
        switch (name) {
          case 'upper': case 'toUpperCase': return s.toUpperCase();
          case 'c_str': return s;   /* тур 52: совместимость C++ (s.c_str() в переводах) */
          case 'lower': case 'toLowerCase': return s.toLowerCase();
          case 'split': { var sep = args[0]; return sep === undefined || sep === null ? [s] : s.split(sep); }
          case 'join': return (args[0] || []).join(s);
          case 'replace': return s.split(String(args[0])).join(String(args[1]));
          case 'find': case 'indexOf': { var r = s.indexOf(String(args[0])); return r; }
          case 'strip': case 'trim': return s.trim();
          case 'startswith': return s.indexOf(String(args[0])) === 0;
          case 'endswith': return s.indexOf(String(args[0]), s.length - String(args[0]).length) >= 0;
          case 'substring': case 'slice': return s.substring(args[0], args[1]);
          case 'charAt': return s.charAt(args[0]);
          case 'charCodeAt': return s.charCodeAt(args[0]);
          case 'repeat': return new Array(IDE.rt.int(args[0]) + 1).join(s);
          case 'digits': return s.split('').map(function (c) { return +c; });
          case 'capitalize': return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
          case 'title': return s.replace(/(^|\s|\()(\S)/g, function (m0, a, b) { return a + b.toUpperCase(); });
          case 'count': return s.split(String(args[0])).length - 1;
          case 'isdigit': return /^\d+$/.test(s);
          case 'isalpha': return /^[A-Za-zА-Яа-яЁё]+$/.test(s);
          case 'isalnum': return /^[0-9A-Za-zА-Яа-яЁё]+$/.test(s);
          case 'isspace': return s.length > 0 && /^\s+$/.test(s);
          case 'islower': return s === s.toLowerCase() && /[a-zа-яё]/.test(s);
          case 'isupper': return s === s.toUpperCase() && /[A-ZА-ЯЁ]/.test(s);
          case 'lstrip': return args[0] === undefined ? s.replace(/^\s+/, '') : s.replace(new RegExp('^[' + String(args[0]).replace(/([\]\\^-])/g, '\\$1') + ']+'), '');
          case 'rstrip': return args[0] === undefined ? s.replace(/\s+$/, '') : s.replace(new RegExp('[' + String(args[0]).replace(/([\]\\^-])/g, '\\$1') + ']+$'), '');
          case 'rfind': return s.lastIndexOf(String(args[0]));
          case 'rindex': { var ri = s.lastIndexOf(String(args[0])); if (ri < 0) throw new ProgError('Подстрока не найдена', '', rt ? rt.lastLine : 0); return ri; }
          case 'index': { var si = s.indexOf(String(args[0])); if (si < 0) throw new ProgError('Подстрока не найдена', '', rt ? rt.lastLine : 0); return si; }
          case 'zfill': { var w = IDE.rt.int(args[0]); var z = s.replace(/^([+-]?)/, '$1'); while (z.length < w) z = z.replace(/^([+-]?)(.)/, function (m0, sg, rest) { return sg + '0' + rest; }); return z; }
          case 'center': { var cw = IDE.rt.int(args[0]); var pad = Math.max(0, cw - s.length); var l = Math.floor(pad / 2); return new Array(l + 1).join(' ') + s + new Array(pad - l + 1).join(' '); }
          case 'format': { // "{} и {1}" (подмножество)
            var ai = 0;
            return s.replace(/\{(\d*)\}/g, function (m0, idx) {
              var v = (idx === '' ? args[ai++] : args[+idx]);
              return IDE.rt.str(v);
            });
          }
        }
      }
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) { // словари python
        switch (name) {
          case 'keys': return Object.keys(obj);
          case 'values': return Object.keys(obj).map(function (k) { return obj[k]; });
          case 'items': return Object.keys(obj).map(function (k) { return [k, obj[k]]; });
          case 'get': { var kk = IDE.rt.str(args[0]); return (kk in obj) ? obj[kk] : (args.length > 1 ? args[1] : null); }
          case 'pop': { var kp = IDE.rt.str(args[0]); var pv = obj[kp]; delete obj[kp]; return pv; }
          case 'clear': { Object.keys(obj).forEach(function (k2) { delete obj[k2]; }); return null; }
          case 'copy': { var c = {}; Object.keys(obj).forEach(function (k3) { c[k3] = obj[k3]; }); return c; }
          case 'update': { var u = args[0] || {}; Object.keys(u).forEach(function (k4) { obj[k4] = u[k4]; }); return null; }
        }
      }
      var fn = obj[name];
      if (typeof fn === 'function') return fn.apply(obj, args);
      noMethod();
    },
    chr: function (n) { return String.fromCharCode(n); },
    ord: function (s) { return String(s).charCodeAt(0) || 0; },

    /* ---------- Дружелюбная диагностика JS-ошибок ---------- */
    friendly: function (e) {
      if (e instanceof ProgError || e.name === 'ProgError') {
        return { message: e.message, hint: e.hint || '', line: e.line, kind: 'runtime' };
      }
      if (e instanceof StopSignal || e.name === 'StopSignal') {
        return { message: '__STOP__', kind: 'stop' };
      }
      /* тур 31 (аудит №1): отказ компиляции (неизвестная функция) — ошибка
         уже сформулирована кодгеном с 💡-подсказкой; передаём как есть,
         иначе классификация по тексту рантайм-ошибок теряла подсказку */
      if (e && e.parse && e.msg) {
        return { message: e.msg, hint: e.hint || '', line: e.line || 0, kind: 'parse' };
      }
      var m = String(e && e.message || e);
      var rt = IDE.rt.current;
      var line = rt ? rt.lastLine : 0;
      var en = IDE.i18n.lang === 'en';
      var hint = '';
      var notFn = m.match(/([^.\s]+)\s+is not a function/) || m.match(/(.+) is not a function/);
      var notDef = m.match(/^([A-Za-z_$][\w$]*) is not defined$/) || m.match(/^'([A-Za-z_$][\w$]*)' is not defined$/);
      if (notDef) {
        var nm = notDef[1];
        m = en ? 'Function "' + nm + '" is not defined' : 'Функция «' + nm + '» не определена';
        var near = IDE.rt.suggestName(nm);
        hint = near
          ? (en ? 'Did you mean "' + near + '"? The list of functions is in Help (F1).' : 'Возможно, имелась в виду «' + near + '». Полный список функций — в Справке (F1).')
          : (en ? 'Check the spelling — the list of functions is in Help (F1). To use your own function, define it earlier (def ' + nm + '(): ...).'
                : 'Проверьте написание — список функций есть в Справке (F1). Если это своя функция, определите её выше по коду (def ' + nm + '(): …).');
      } else if (notFn) {
        m = en ? 'Function "' + notFn[1] + '" is not defined' : 'Функция «' + notFn[1] + '» не определена';
        var near2 = IDE.rt.suggestName(notFn[1]);
        hint = near2
          ? (en ? 'Did you mean "' + near2 + '"? The list of functions is in Help (F1).' : 'Возможно, имелась в виду «' + near2 + '». Полный список функций — в Справке (F1).')
          : (en ? 'Check the name — see the API reference in Help.' : 'Проверьте имя функции — список функций есть в Справке (F1).');
      } else if (m.indexOf('Maximum call stack') >= 0) {
        m = en ? 'Too deep recursion (stack overflow)' : 'Слишком глубокая рекурсия (переполнение стека)';
        hint = en ? 'Make sure the recursion has a stopping condition.' : 'Убедитесь, что у рекурсии есть условие остановки.';
      } else if (m.indexOf('Cannot read') >= 0 && (m.indexOf('undefined') >= 0 || m.indexOf('null') >= 0)) {
        // Cannot read property 'x' of null/undefined → подсказка про инициализацию (аудит 4.9)
        var mPr = m.match(/Cannot read (?:property|properties) (?:'([^']+)'|"([^"]+)")?/);
        var prNm = mPr ? (mPr[1] || mPr[2] || '') : '';
        m = en ? 'Using a value that does not exist' + (prNm ? ' (.' + prNm + ')' : '')
               : 'Используется несуществующее значение' + (prNm ? ' (.' + prNm + ')' : '');
        hint = en ? 'Perhaps a variable is not initialized — assign it first (x = [] or x = 0), then use its parts.'
                  : 'Похоже, переменная не инициализирована — сначала присвойте значение (x = [] или x = 0), затем обращайтесь к её элементам/полям.';
      } else if (m.indexOf('Invalid attempt to spread') >= 0 || m.indexOf('not iterable') >= 0) {
        m = en ? 'Not a list where a list is expected' : 'Ожидался список, получено другое значение';
      }
      return { message: m, hint: hint, line: line, kind: 'runtime' };
    },

    /** Похожее имя функции (расстояние Левенштейна ≤ 2) для подсказок об ошибках */
    suggestName: function (name) {
      function lev(a, b) {
        var m = a.length, n = b.length;
        if (Math.abs(m - n) > 2) return 3;
        var d = [], i, j;
        for (i = 0; i <= m; i++) { d[i] = [i]; }
        for (j = 0; j <= n; j++) { d[0][j] = j; }
        for (i = 1; i <= m; i++) for (j = 1; j <= n; j++) {
          d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
        }
        return d[m][n];
      }
      var best = null, bestD = 3;
      var pool = (IDE.rt.apiNames || []).concat(IDE.rt.LIVE_NAMES || []);
      for (var i = 0; i < pool.length; i++) {
        var d = lev(String(name).toLowerCase(), pool[i].toLowerCase());
        if (d < bestD) { bestD = d; best = pool[i]; }
      }
      return best;
    },

    /** Живые переменные окружения (геттеры в скоупе программы) */
    LIVE_NAMES: ['mouseX', 'mouseY', 'mousePressed', 'mouseButton',
      'key', 'keyCode', 'keyPressed', 'frameCount', 'frameRate', 'focused',
      'width', 'height', 'displayWidth', 'displayHeight',
      'PI', 'TAU', 'HALF_PI', 'QUARTER_PI', 'TWO_PI',
      'LEFT', 'RIGHT', 'CENTER', 'UP', 'DOWN', 'ENTER', 'SPACE', 'TAB', 'ESC', 'BACKSPACE', 'ALT', 'CONTROL', 'SHIFT', 'P3D'],
    /** Список API-функций, доступных программе (GRAPHICS + рантайм) */
    apiNames: [],
    makeAPI: function () {
      var G = IDE.gfx, R = IDE.rt;
      function num0(x) { var v = Number(x); return isFinite(v) ? v : 0; }
      function pyType(x) {
        if (Array.isArray(x)) return 'list';
        if (typeof x === 'boolean') return 'bool';
        if (typeof x === 'number') return (x === Math.floor(x)) ? 'int' : 'float';
        if (typeof x === 'string') return 'str';
        return x === null ? 'NoneType' : 'object';
      }
      var api = {
        // Графика (AGENT 2)
        setBackground: G.setBackground.bind(G), clearCanvas: G.clearCanvas.bind(G),
        drawCircle: G.drawCircle.bind(G), drawRect: G.drawRect.bind(G),
        drawLine: G.drawLine.bind(G), drawText: G.drawText.bind(G),
        drawPoint: G.drawPoint.bind(G), drawEllipse: G.drawEllipse.bind(G),
        drawTriangle: G.drawTriangle.bind(G), drawPolygon: G.drawPolygon.bind(G),
        setLineWidth: G.setLineWidth.bind(G),
        // translate(x, y, [z]) — как в Processing: z включается в режиме P3D
        /* тур 45: в P3D translate/rotate/scale действуют на 3D-матрицу
           (камера Processing: мировой (0,0) — угол экрана), в 2D — на
           трансформацию холста, как раньше */
        translate: function (x, y, z) { if (G.is3D && G.is3D()) G.translate3(x, y, z || 0); else G.translate(x, y); },
        rotate: function (a) { if (G.is3D && G.is3D()) G.rotateZ(a); else G.rotate(a); },
        scale: function (sx, sy, sz) { if (G.is3D && G.is3D()) G.scale3(sx, sy, sz); else G.scale(sx, sy); },
        pushState: G.pushState.bind(G), popState: G.popState.bind(G),
        // p5-стиль: push()/pop() = pushState/popState (матрица + стили)
        push: G.pushState.bind(G), pop: G.popState.bind(G),
        cursor: G.cursor.bind(G), noCursor: G.noCursor.bind(G),
        loadPixels: G.loadPixels.bind(G), updatePixels: G.updatePixels.bind(G),
        setCanvasSize: G.setCanvasSize.bind(G),
        fullScreen: G.fullScreen.bind(G),
        width: G.width.bind(G), height: G.height.bind(G),
        // События (документированы в Справке)
        whenClick: G.whenClick.bind(G), whenMouseDown: G.whenMouseDown.bind(G),
        whenKeyDown: G.whenKeyDown.bind(G), whenMouseMove: G.whenMouseMove.bind(G),
        whenMouseUp: G.whenMouseUp.bind(G), whenKeyUp: G.whenKeyUp.bind(G),
        // Processing / p5.js-совместимые имена
        size: G.size.bind(G), background: G.background.bind(G),
        point: G.point.bind(G), line: G.line.bind(G),
        circle: G.circle.bind(G), ellipse: G.ellipse.bind(G),
        rect: G.rect.bind(G), square: G.square.bind(G),
        triangle: G.triangle.bind(G), quad: G.quad.bind(G),
        text: G.text.bind(G), textSize: G.textSize.bind(G),
        fill: G.fill.bind(G), noFill: G.noFill.bind(G),
        stroke: G.stroke.bind(G), noStroke: G.noStroke.bind(G), strokeWeight: G.strokeWeight.bind(G),
        pushMatrix: G.pushMatrix.bind(G), popMatrix: G.popMatrix.bind(G),
        // управление циклом draw (Processing)
        noLoop: G.noLoop.bind(G), loop: G.loop.bind(G), redraw: G.redraw.bind(G),
        frameRate: G.frameRate.bind(G),
        // 3D (P3D)
        translate3: G.translate3.bind(G),
        rotateX: G.rotateX.bind(G), rotateY: G.rotateY.bind(G), rotateZ: G.rotateZ.bind(G),
        box: G.box.bind(G), sphere: G.sphere.bind(G),
        /* тур 54: lights() из p5 — no-op (софтверный рендер без освещения);
           раньше p5-скетчи с lights() падали «Функция не определена» */
        lights: function () {},
        beginShape: G.beginShape.bind(G), vertex: G.vertex.bind(G), endShape: G.endShape.bind(G),
        P3D: 'P3D', TAU: Math.PI * 2,
        random: function (a, b) { if (a === undefined) return G.rand(); if (b === undefined) { b = a; a = 0; } return a + G.rand() * (b - a); },
        randomSeed: G.randomSeed.bind(G),
        map: function (v, a1, b1, a2, b2) { return a2 + (num0(v) - num0(a1)) * (num0(b2) - num0(a2)) / ((num0(b1) - num0(a1)) || 1); },
        // Время
        time: function () { var r = R.current; return r && r.t0 ? (Date.now() - r.t0) / 1000 : 0; },
        millis: function () { var r = R.current; return r && r.t0 ? (Date.now() - r.t0) : 0; },
        rgb: G.rgb, hsl: G.hsl, randColor: G.randColor,
        // Математика
        rand: function (a, b) { if (a === undefined) return G.rand(); if (b === undefined) { b = a; a = 0; } return a + G.rand() * (b - a); },
        randInt: function (a, b) { if (b === undefined) { b = a; a = 0; } return Math.floor(a + G.rand() * (b - a + 1)); },
        randItem: function (l) { return l && l.length ? l[Math.floor(G.rand() * l.length)] : null; },
        floor: Math.floor, ceil: Math.ceil, abs: Math.abs,
        /* тур 66: round(x, n) — округление до n знаков после запятой
           (round(3.14159, 2) = 3.14); n < 0 — до разрядов (round(1234, -2) = 1200);
           без n — до целого (0.5 вверх, как Math.round). PYTHON: round — как в
           CPython, банковское (round(2.5) = 2) — см. __pyround */
        round: function (x, n) {
          x = num0(x);
          if (n === undefined || n === null) return Math.round(x);
          n = Math.round(num0(n));
          if (!isFinite(n) || n === 0) return Math.round(x);
          if (n > 0) { var m = Math.pow(10, n); return Math.round(+(x * m).toPrecision(15)) / m; }
          var p = Math.pow(10, -n); return Math.round(+(x / p).toPrecision(15)) * p;
        },
        /* тур 66: roundTo(x, n) — ШКОЛЬНОЕ десятичное округление до нужной
           точности: 0.5 — ПО МОДУЛЮ (roundTo(-2.5) = -3), двоичный шум
           исправлен (roundTo(1.005, 2) = 1.01, roundTo(0.15, 1) = 0.2).
           Работает во ВСЕХ языках, включая python (у python свой round —
           CPython-совместимый, банковский) */
        roundTo: function (x, n) {
          x = num0(x);
          n = (n === undefined || n === null) ? 0 : Math.round(num0(n));
          if (!isFinite(x) || !isFinite(n)) return x;
          var sg = x < 0 ? -1 : 1, ax = Math.abs(x);
          if (n >= 0) { var m2 = Math.pow(10, n); return sg * Math.round(+(ax * m2).toPrecision(15)) / m2; }
          var p2 = Math.pow(10, -n); return sg * Math.round(+(ax / p2).toPrecision(15)) * p2;
        },
        sqrt: Math.sqrt, pow: Math.pow,
        /* asin/acos/atan/log10/log2 — уже есть ниже в этом же словаре (тур 66:
           дублирование ключей убрано — ES5-аудит ловил redefinition) */
        min: function () { var a = arguments; if (a.length === 1 && Array.isArray(a[0])) return Math.min.apply(null, a[0]); return Math.min.apply(null, a); },
        max: function () { var a = arguments; if (a.length === 1 && Array.isArray(a[0])) return Math.max.apply(null, a[0]); return Math.max.apply(null, a); },
        enumerate: function (seq) { seq = seq || []; var out = []; for (var i = 0; i < seq.length; i++) out.push([i, seq[i]]); return out; },
        zip: function () { var xs = Array.prototype.slice.call(arguments); var n = xs.length ? Math.min.apply(null, xs.map(function (x) { return (x && x.length) || 0; })) : 0; var out = []; for (var i = 0; i < n; i++) out.push(xs.map(function (x) { return x[i]; })); return out; },
        sin: Math.sin, cos: Math.cos, tan: Math.tan, atan2: Math.atan2,
        log: Math.log, exp: Math.exp,
        constrain: function (v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); },
        iff: function (c, a, b) { return c ? a : b; },   // для перевода тернарников на Pascal
        dist: function (x1, y1, x2, y2) { var dx = x2 - x1, dy = y2 - y1; return Math.sqrt(dx * dx + dy * dy); },
        PI: Math.PI, E: Math.E,
        // Общие
        len: IDE.rt.len, str: IDE.rt.str, num: IDE.rt.num, int: IDE.rt.int,
        chr: IDE.rt.chr, ord: IDE.rt.ord,
        print: function () { var items = Array.prototype.slice.call(arguments); IDE.rt.print(items, { profile: IDE.rt.current ? IDE.rt.current.profile : 'js' }); },
        println: function () { var items = Array.prototype.slice.call(arguments); IDE.rt.print(items, { profile: IDE.rt.current ? IDE.rt.current.profile : 'js' }); },
        printn: function () { var items = Array.prototype.slice.call(arguments); IDE.rt.print(items, { nl: false, profile: IDE.rt.current ? IDE.rt.current.profile : 'js' }); },
        stop: function () { throw new IDE.rt.StopSignal(); },
        sleep: IDE.rt.sleep, range: IDE.rt.rangeList,
        // ===== Полный набор Processing (тур 8) =====
        // Дуги и кривые
        arc: G.arc.bind(G), bezier: G.bezier.bind(G), curve: G.curve.bind(G),
        bezierPoint: G.bezierPoint.bind(G), bezierTangent: G.bezierTangent.bind(G),
        curvePoint: G.curvePoint.bind(G), curveTangent: G.curveTangent.bind(G),
        bezierDetail: function () {}, curveDetail: function () {}, curveTightness: function () {},
        beginContour: G.beginContour.bind(G), endContour: G.endContour.bind(G),
        curveVertex: G.curveVertex.bind(G), bezierVertex: G.bezierVertex.bind(G),
        // Стили и пиксели
        pushStyle: G.pushStyle.bind(G), popStyle: G.popStyle.bind(G),
        colorMode: G.colorMode.bind(G), color: G.color.bind(G),
        smooth: function () {}, noSmooth: function () {},
        pixelDensity: G.pixelDensity.bind(G), displayDensity: function () { return 1; },
        // Текст
        textAlign: G.textAlign.bind(G), textFont: G.textFont.bind(G), textLeading: G.textLeading.bind(G),
        textWidth: G.textWidth.bind(G), textMode: function () {},
        rectMode: G.rectMode.bind(G), ellipseMode: G.ellipseMode.bind(G), imageMode: G.imageMode.bind(G),
        image: G.image.bind(G),
        // Время и дата (Processing)
        second: function () { return new Date().getSeconds(); },
        minute: function () { return new Date().getMinutes(); },
        hour: function () { return new Date().getHours(); },
        day: function () { return new Date().getDate(); },
        month: function () { return new Date().getMonth() + 1; },
        year: function () { return new Date().getFullYear(); },
        // Processing: delay(мс) — миллисекунды; sleep() у нас в секундах
        delay: function (ms) { return IDE.rt.sleep(Math.max(0, Number(ms) || 0) / 1000); },
        // Шум Перлина (классический 3D)
        noise: null, noiseDetail: null, noiseSeed: null,   // назначаются ниже
        // Математика Processing
        sq: function (x) { x = Number(x); return x * x; },
        norm: function (v, lo, hi) { return (num0(v) - num0(lo)) / ((num0(hi) - num0(lo)) || 1); },
        lerp: function (a, b, t) { return num0(a) + (num0(b) - num0(a)) * num0(t); },
        mag: function (x, y, z) { return z === undefined ? Math.sqrt(num0(x) * num0(x) + num0(y) * num0(y)) : Math.sqrt(num0(x) * num0(x) + num0(y) * num0(y) + num0(z) * num0(z)); },
        heading: function (x, y) { return Math.atan2(num0(y), num0(x)); },
        // Строковые утилиты Processing
        nf: function (v, left, right) {
          v = Number(v);
          var neg = v < 0; v = Math.abs(v);
          var ip = Math.floor(v), fp = v - ip;
          var ips = String(ip), fps = right > 0 ? fp.toFixed(Math.min(8, right | 0)).slice(2) : '';
          while (ips.length < (left | 0)) ips = '0' + ips;
          return (neg ? '-' : '') + ips + (fps ? '.' + fps : '');
        },
        nfs: function (v, left, right) { var r = this.nf(v, left, right); return r[0] === '-' ? r : ' ' + r; },
        nfp: function (v, left, right) { var r = this.nf(v, left, right); return r[0] === '-' ? r : '+' + r; },
        nfc: function (v, left, right) {
          var r = this.nf(v, left, right), sign = '';
          if (r[0] === '-' || r[0] === '+' || r[0] === ' ') { sign = r[0]; r = r.slice(1); }
          var dot = r.indexOf('.'), ip = dot < 0 ? r : r.slice(0, dot), fp = dot < 0 ? '' : r.slice(dot);
          var out = '', cnt = 0;
          for (var i = ip.length - 1; i >= 0; i--, cnt++) { if (cnt && cnt % 3 === 0) out = ',' + out; out = ip[i] + out; }
          return sign + out + fp;
        },
        binary: function (v, digits) {
          var b = (Number(v) >>> 0).toString(2);
          if (digits) while (b.length < digits) b = '0' + b;
          return b;
        },
        unbinary: function (str) { return parseInt(String(str).replace(/[^01]/g, ''), 2) || 0; },
        hex: function (v, digits) {
          var h;
          if (typeof v === 'number' && (v | 0) === v && v < 0) h = (v >>> 0).toString(16).toUpperCase();
          else h = Math.round(Number(v)).toString(16).toUpperCase();
          if (digits) while (h.length < digits) h = '0' + h;
          return h;
        },
        unhex: function (str) { return parseInt(String(str).replace(/[^0-9a-fA-F]/g, ''), 16) || 0; },
        join: function (arr, sep) { return (arr || []).join(sep === undefined ? ' ' : sep); },
        split: function (str, delim) {
          str = String(str);
          if (delim === undefined) return str.split(/\s+/).filter(function (x) { return x !== ''; });
          if (delim === '') return str.split('');
          return str.split(delim);
        },
        splitTokens: function (str, tokens) {
          var re = tokens ? new RegExp('[' + String(tokens).replace(/([\]\\^\-])/g, '\\$1') + ']') : /\s+/;
          return String(str).split(re).filter(function (x) { return x !== ''; });
        },
        trim: function (x) {
          if (Array.isArray(x)) return x.map(function (si) { return String(si).replace(/^\s+|\s+$/g, ''); });
          return String(x).replace(/^\s+|\s+$/g, '');
        },
        match: function (str, re) { return String(str).match(new RegExp(re)) || null; },
        // Массивные утилиты Processing
        append: function (arr, v) { var a = (arr || []).slice(); a.push(v); return a; },
        shorten: function (arr) { var a = (arr || []).slice(); a.pop(); return a; },
        concat: function (a, b) { return (a || []).concat(b || []); },
        reverse: function (arr) { return (arr || []).slice().reverse(); },
        sort: function (arr, count) {
          var a = (arr || []).slice();
          var n = count === undefined ? a.length : Math.max(0, Math.min(a.length, count | 0));
          var head = a.slice(0, n).sort(function (x, y) { return x < y ? -1 : (x > y ? 1 : 0); });
          return head.concat(a.slice(n));
        },
        splice: function (arr, v, index) {
          var a = (arr || []).slice();
          a.splice(Math.max(0, Math.min(a.length, index | 0)), 0, v);
          return a;
        },
        subset: function (arr, start, count) {
          var a = arr || [];
          if (count === undefined) return a.slice(start | 0);
          return a.slice(start | 0, (start | 0) + count);
        },
        expand: function (arr, newSize) {
          var a = (arr || []).slice();
          var n = newSize === undefined ? a.length * 2 + 1 : newSize | 0;
          while (a.length < n) a.push(typeof a[0] === 'number' ? 0 : (typeof a[0] === 'string' ? '' : null));
          return a;
        },
        arrayCopy: function (src, dst, size) {
          var n = size === undefined ? Math.min(src.length, dst.length) : size | 0;
          for (var i = 0; i < n; i++) dst[i] = src[i];
          return dst;
        },
        // Цветовые компоненты (парсинг 'rgb(..)'/'hsl(..)')
        red: null, green: null, blue: null, hue: null, saturation: null, brightness: null,
        // Файлы проекта (картинки/текст)
        loadImage: function (name) {
          var a = IDE.store.assets.get(name);
          if (!a) { IDE.rt.print(['loadImage: в проекте нет файла «' + name + '» (добавьте его на вкладке «Файлы проекта»)'], {}); return null; }
          if (a.type !== 'image') { IDE.rt.print(['loadImage: «' + name + '» — текстовый файл'], {}); return null; }
          var img = (typeof Image === 'function') ? new Image() : { src: '' };
          var wrap = { width: 0, height: 0, _img: null };
          img.onload = function () { wrap._img = img; wrap.width = img.width || 1; wrap.height = img.height || 1; };
          img.onerror = function () {};
          img.src = a.data;
          if (img.width) { wrap._img = img; wrap.width = img.width; wrap.height = img.height; }
          return wrap;
        },
        loadStrings: function (name) {
          var a = IDE.store.assets.get(name);
          if (!a) { IDE.rt.print(['loadStrings: в проекте нет файла «' + name + '»'], {}); return null; }
          if (a.type === 'text') return String(a.data).split(/\r\n|\r|\n/);
          return null;
        },
        // Python-специфика
        __pybool: function (x) { return !!x; },
        __dict__: function (pairs) {
          var d = {};
          (pairs || []).forEach(function (kv, i) { if (i % 2 === 0) d[String(kv)] = pairs[i + 1]; });
          /* аудит спецификации (после v1.66): словарь из python-перевода печатается
             как {'k': 5} в ЛЮБОМ профиле исполнения (в js-профиле было [object Object]);
             флаг неenumerable — не виден в len/ключах */
          try { Object.defineProperty(d, '__mcDict__', { value: 1, enumerable: false }); } catch (e) { d.__mcDict__ = 1; }
          return d;
        },
        __pydivmod__: function (a, b) { var q = Math.floor(IDE.rt.num(a) / IDE.rt.num(b)); return [q, IDE.rt.num(a) - q * IDE.rt.num(b)]; },
        __fmt__: function (v, spec) {
          spec = String(spec || '');
          var m = /^(?:([^<>^=]{1,2})?([<>^=]))?([+\- ])?(0)?(\d+)?(?:\.(\d+))?([bcdeEfFgGnosxX%])?$/.exec(spec);
          if (!m) return IDE.rt.str(v);
          return IDE.rt.fmtSpec(v, {
            fill: m[1], align: m[2], flags: (m[3] || '') + (m[4] ? '0' : ''),
            width: m[5] ? +m[5] : null, prec: m[6] !== undefined ? +m[6] : null, type: m[7] || null
          });
        },
        atan: Math.atan, asin: Math.asin, acos: Math.acos,
        log2: Math.log2 || function (x) { return Math.log(x) / Math.LN2; },
        log10: Math.log10 || function (x) { return Math.log(x) / Math.LN10; },
        degrees: function (x) { return Number(x) * 180 / Math.PI; },
        radians: function (x) { return Number(x) * Math.PI / 180; },
        gcd: function (a, b) { a = Math.abs(IDE.rt.int(a)); b = Math.abs(IDE.rt.int(b)); while (b) { var t = b; b = a % b; a = t; } return a; },
        factorial: function (n) { n = IDE.rt.int(n); if (n < 0) return NaN; var r = 1; for (var i = 2; i <= n; i++) r *= i; return r; },
        isqrt: function (n) { n = IDE.rt.int(n); var r = Math.floor(Math.sqrt(n)); while (r * r > n) r--; return r; },
        trunc: Math.trunc || function (x) { return x < 0 ? Math.ceil(x) : Math.floor(x); },
        __pyadd__: function (a, b) { if (Array.isArray(a) && Array.isArray(b)) return a.concat(b); return a + b; },
        __pymul__: function (a, b) {
          if (typeof a === 'string' && typeof b === 'number') return b > 0 ? new Array(b + 1).join(a) : '';
          if (typeof b === 'string' && typeof a === 'number') return a > 0 ? new Array(a + 1).join(b) : '';
          /* тур 38 (фикс по внешнему ревью): повтор списка — линейное заполнение
             (конкатенация была квадратичной: [0]*100000 подвисала) */
          var listM = Array.isArray(a) && typeof b === 'number' ? a :
            (typeof a === 'number' && Array.isArray(b) ? b : null);
          if (listM) {
            var timesM = Math.max(0, (listM === a ? b : a) | 0);
            var lenM = listM.length * timesM;
            var repM = new Array(lenM);
            for (var ri = 0; ri < lenM; ri++) repM[ri] = listM[ri % listM.length];
            return repM;
          }
          return a * b;
        },
        __pylist__: function (x) { if (Array.isArray(x)) return x.slice(); if (typeof x === 'string') return x.split(''); return Array.prototype.slice.call(x || []); },
        __unpack__: function (v, n) {
          var rt0 = IDE.rt.current;
          if (!Array.isArray(v)) throw new ProgError('Распаковка: значение не является списком/кортежем',
            'Справа от «=» ожидается список, например: a, b = [1, 2]', rt0 ? rt0.lastLine : 0);
          if (v.length !== n) throw new ProgError('Распаковка: ожидалось ' + n + ' значений, получено ' + v.length,
            'Число переменных слева должно совпадать с длиной списка справа.', rt0 ? rt0.lastLine : 0);
          return v;
        },
        /* тур 31 (аудит №10/11): round() — к ближайшему ЧЁТНОМУ на точном полуслучае
           (round(2.5)=2, round(3.5)=4 — как в Python), раньше Math.round давал 3;
           отрицательные ndigits: round(123.456, -1)=120 */
        __pyround: function (x, n) {
          x = Number(x);
          if (x !== x || !isFinite(x)) return x;
          n = (n === undefined || n === null) ? 0 : Number(n);
          if (n >= 0) return Number(IDE.rt.toFixedEven(x, Math.max(0, Math.min(n, 100))));
          var m = Math.pow(10, -n);
          return Number(IDE.rt.toFixedEven(x / m, 0)) * m;
        },
        __pysorted: function (l) { return (l || []).slice().sort(function (a, b) { return a < b ? -1 : (a > b ? 1 : 0); }); },
        __pysum: function (l) { return (l || []).reduce(function (a, b) { return a + b; }, 0); },
        __pytype: pyType,
        __pyshuffle: function (l) { for (var i = (l || []).length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = l[i]; l[i] = l[j]; l[j] = t; } return null; },
        __slice: function (obj, a, b, step) {
          /* тур 55: срез от None/неопределённого — честная ошибка вместо
             молчаливого undefined (жалоба: self.others[…] с опечаткой глоталась) */
          if (obj === null || obj === undefined)
            throw new ProgError('Срез неопределённого значения',
              'xs[a:b] — xs не задано (None/undefined). Частая причина: несуществующий атрибут (опечатка в self.имя) или переменная без значения.',
              (IDE.rt.current && IDE.rt.current.lastLine) || 0);
          if (step === null || step === undefined) step = 1;
          /* тур 31 (аудит №2): шаг 0 — вечный цикл ВНУТРИ API (хук stmt не вызывается,
             Стоп не срабатывает) — честная ошибка вместо зависания вкладки */
          if (step === 0) throw new ProgError('Шаг среза не может быть нулём',
            's[::0] — бесконечный цикл. Используйте ненулевой шаг: s[::2], s[::-1].',
            (IDE.rt.current && IDE.rt.current.lastLine) || 0);
          var n = obj.length;
          if (step === 1) {
            if (a === null || a === undefined) a = 0;
            if (b === null || b === undefined) b = n;
            if (a < 0) a += n; if (b < 0) b += n;
            a = Math.max(0, Math.min(n, a)); b = Math.max(0, Math.min(n, b));
            return obj.slice(a, b);
          }
          var isStr = typeof obj === 'string';
          if (step < 0) { // s[::-1], s[5:1:-1]
            var st = -step;
            if (a === null || a === undefined) a = n - 1; else { if (a < 0) a += n; a = Math.min(n - 1, Math.max(-1, a)); }
            if (b === null || b === undefined) b = -1; else { if (b < 0) b += n; b = Math.min(n, Math.max(-1, b)); }
            var out = [];
            for (var k = a; k > b; k -= st) out.push(obj[k]);
            return isStr ? out.join('') : out;
          }
          var out2 = [];
          if (a === null || a === undefined) a = 0; else if (a < 0) a += n;
          if (b === null || b === undefined) b = n; else if (b < 0) b += n;
          for (var k2 = Math.max(0, a); k2 < Math.min(n, b); k2 += step) out2.push(obj[k2]);
          return isStr ? out2.join('') : out2;
        },
        __fix: function (x, d) { return Number(x).toFixed(Math.max(0, Math.min(20, IDE.rt.int(d)))); },
        /* тур 52: паддинг printf-форматов %5d/%05d в переводах (до ширины w,
           нулями или пробелами; ES5-safe — без padStart/repeat) */
        __pad: function (v, w, z) {
          var t = String(v);
          w = IDE.rt.int(w);
          if (t.length >= w) return t;
          return new Array(w - t.length + 1).join(z === '0' ? '0' : ' ') + t;
        },
        __pasint: function (x) { return Math.trunc(Number(x)) || 0; },
        __isNaN: function (x) { return isNaN(x); },
        __sign: function (x) { x = Number(x); return x > 0 ? 1 : (x < 0 ? -1 : (isNaN(x) ? NaN : 0)); },
        __newarr: function (n) { return new Array(Math.max(0, Math.min(1e7, IDE.rt.int(n)))).fill(0); }
      };
      /* --- Шум Перлина (классический, 3D) --- */
      (function () {
        var perm = new Array(512), octaves = 4, falloff = 0.5;
        function reseed(seed) {
          var r = (seed >>> 0) || 1;
          function nx() { r = (r * 1664525 + 1013904223) >>> 0; return r / 4294967296; }
          var p = [];
          for (var i = 0; i < 256; i++) p[i] = i;
          for (var j = 255; j > 0; j--) { var k = Math.floor(nx() * (j + 1)); var t = p[j]; p[j] = p[k]; p[k] = t; }
          for (var i2 = 0; i2 < 512; i2++) perm[i2] = p[i2 & 255];
        }
        reseed(0);
        function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
        function grad(h, x, y, z) {
          h = h & 15;
          var u = h < 8 ? x : y, v = h < 4 ? y : (h === 12 || h === 14 ? x : z);
          return ((h & 1) ? -u : u) + ((h & 2) ? -v : v);
        }
        function noise3(x, y, z) {
          y = y || 0; z = z || 0;
          var X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
          x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
          var u = fade(x), v = fade(y), w = fade(z);
          var A = perm[X] + Y, AA = perm[A & 255] + Z, AB = perm[(A + 1) & 255] + Z;
          var B = perm[(X + 1) & 255] + Y, BA = perm[B & 255] + Z, BB = perm[(B + 1) & 255] + Z;
          function lerp2(t, a, b) { return a + t * (b - a); }
          return lerp2(w,
            lerp2(v, lerp2(u, grad(perm[AA & 255], x, y, z), grad(perm[BA & 255], x - 1, y, z)),
                     lerp2(u, grad(perm[AB & 255], x, y - 1, z), grad(perm[BB & 255], x - 1, y - 1, z))),
            lerp2(v, lerp2(u, grad(perm[(AA + 1) & 255], x, y, z - 1), grad(perm[(BA + 1) & 255], x - 1, y, z - 1)),
                     lerp2(u, grad(perm[(AB + 1) & 255], x, y - 1, z - 1), grad(perm[(BB + 1) & 255], x - 1, y - 1, z - 1))));
        }
        api.noise = function (x, y, z) {
          // noiseDetail: несколько октав
          var total = 0, amp = 1, freq = 1, norm = 0;
          for (var o = 0; o < octaves; o++) {
            total += amp * noise3(num0(x) * freq, num0(y) * freq, (z === undefined ? 0 : num0(z)) * freq);
            norm += amp; amp *= falloff; freq *= 2;
          }
          return 0.5 + 0.5 * (total / (norm || 1));   // 0..1 как в Processing
        };
        api.noiseDetail = function (lod, falloff2) { if (lod !== undefined) octaves = Math.max(1, Math.min(8, lod | 0)); if (falloff2 !== undefined) falloff = Math.max(0, Math.min(1, falloff2)); };
        api.noiseSeed = function (seed) { reseed(num0(seed)); };
      })();

      /* --- Цветовые компоненты: red/green/blue/hue/saturation/brightness --- */
      (function () {
        function parts(c) {
          c = String(c);
          var m = c.match(/rgba?\(([^)]+)\)/);
          if (m) {
            var v = m[1].split(',').map(Number);
            return { type: 'rgb', v: v };
          }
          var h = c.match(/hsla?\(([^)]+)\)/);
          if (h) {
            var v2 = h[1].split(',').map(Number);
            return { type: 'hsl', v: v2 };
          }
          return null;
        }
        api.red = function (c) { var p = parts(c); return p ? Math.round(p.v[0]) : 0; };
        api.green = function (c) { var p = parts(c); return p ? Math.round(p.v[1]) : 0; };
        api.blue = function (c) { var p = parts(c); return p ? Math.round(p.v[2]) : 0; };
        api.hue = function (c) { var p = parts(c); if (!p) return 0; if (p.type === 'hsl') return p.v[0]; var hb = rgb2hsb(p.v[0], p.v[1], p.v[2]); return hb[0]; };
        api.saturation = function (c) { var p = parts(c); if (!p) return 0; if (p.type === 'hsl') return p.v[1] / 100 * 255; var hb = rgb2hsb(p.v[0], p.v[1], p.v[2]); return hb[1] / 100 * 255; };
        api.brightness = function (c) { var p = parts(c); if (!p) return 0; if (p.type === 'hsl') return p.v[2] / 100 * 255; var hb = rgb2hsb(p.v[0], p.v[1], p.v[2]); return hb[2] / 100 * 255; };
        function rgb2hsb(r, g2, b2) {
          r /= 255; g2 /= 255; b2 /= 255;
          var mx = Math.max(r, g2, b2), mn = Math.min(r, g2, b2), d = mx - mn;
          var h = 0;
          if (d !== 0) {
            if (mx === r) h = 60 * (((g2 - b2) / d) % 6);
            else if (mx === g2) h = 60 * ((b2 - r) / d + 2);
            else h = 60 * ((r - g2) / d + 4);
          }
          if (h < 0) h += 360;
          return [h, mx === 0 ? 0 : d / mx * 100, mx * 100];
        }
      })();

      IDE.rt.apiNames = Object.keys(api);
      return api;
    }
  };
  var EMPTY = (typeof Promise === 'function') ? Promise.resolve() : undefined;
})();
