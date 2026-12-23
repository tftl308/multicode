/* =====================================================================
   AGENT 3 (ядро): Общее AST + генератор исполняемого JavaScript.
   Все парсеры языков (python/pascal/kumir/c/java/js) строят ОБЩЕЕ AST,
   которое затем:
     1) исполняется (compile → async function с хуками отладки AGENT 4);
     2) транслируется в любой другой язык (src/13-translators.js).

   Узлы AST (поле k):
     Операторы: var, assign, expr, if, while, dowhile, for, forrange,
                forin, func, return, break, continue, print, printf,
                input, stop, comment
     Выражения: num, str, bool, null, var, list, bin, un, call, method,
                mget, index, ternary, inputexpr
   Каждый оператор несёт .line (номер строки исходника) — для отладчика.
   ===================================================================== */
(function () {
  'use strict';
  var g = (typeof window !== 'undefined') ? window : globalThis;
  var IDE = g.IDE;

  var RESERVED = { // нельзя как имя параметра (async вырезается legacyify)
    'async': 1,
    'break': 1, 'case': 1, 'catch': 1, 'class': 1, 'const': 1, 'continue': 1,
    'debugger': 1, 'default': 1, 'delete': 1, 'do': 1, 'else': 1, 'export': 1,
    'extends': 1, 'finally': 1, 'for': 1, 'function': 1, 'if': 1, 'import': 1,
    'in': 1, 'instanceof': 1, 'new': 1, 'return': 1, 'super': 1, 'switch': 1,
    'this': 1, 'throw': 1, 'try': 1, 'typeof': 1, 'var': 1, 'void': 1,
    'while': 1, 'with': 1, 'yield': 1, 'let': 1, 'static': 1, 'await': 1
  };

  /* ---------- Режим совместимости: убрать async/await ----------
     Сканер идёт по тексту сгенерированного кода, копируя строковые
     литералы как есть; ключевые слова async/await (со следующим
     пробелом) вне литералов удаляются. Комментарии // не генерируются. */
  function legacyify(src) {
    var out = '', i = 0, n = src.length;
    var isWord = function (c) {
      return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || c === '$' ||
             (c >= '0' && c <= '9');
    };
    while (i < n) {
      var c = src.charAt(i);
      /* тур 31 (аудит №38): комментарии и backtick-литералы копируем как есть —
         слова async/await внутри них не трогаем */
      if (c === '/' && src.charAt(i + 1) === '/') {
        var lc2 = src.indexOf('\n', i); if (lc2 < 0) lc2 = n;
        out += src.slice(i, lc2); i = lc2; continue;
      }
      if (c === '/' && src.charAt(i + 1) === '*') {
        var bc2 = src.indexOf('*/', i + 2); if (bc2 < 0) bc2 = n; else bc2 += 2;
        out += src.slice(i, bc2); i = bc2; continue;
      }
      if (c === '`') {
        var bt = i + 1;
        while (bt < n && src.charAt(bt) !== '`') { if (src.charAt(bt) === '\\') bt++; bt++; }
        bt = Math.min(bt + 1, n);
        out += src.slice(i, bt); i = bt; continue;
      }
      if (c === "'" || c === '"') {          // строковый литерал — целиком
        var q = c; out += c; i++;
        while (i < n) {
          if (src.charAt(i) === '\\') { out += src.substr(i, 2); i += 2; continue; }
          out += src.charAt(i);
          if (src.charAt(i) === q) { i++; break; }
          i++;
        }
        continue;
      }
      if (isWord(c) && !(c >= '0' && c <= '9')) { // слово
        var j = i;
        while (j < n && isWord(src.charAt(j))) j++;
        var w = src.slice(i, j);
        if (w === 'async' || w === 'await') { // вырезаем слово + пробелы
          i = j;
          while (i < n && src.charAt(i) === ' ') i++;
          continue;
        }
        out += w; i = j; continue;
      }
      out += c; i++;
    }
    return out;
  }

  /* ---------- Обход AST ---------- */
  function walkStmts(list, fn) { list.forEach(fn); }
  /** Список имён, сохраняемых при выходе из функции (мутация глобалов):
   *  'all' — все существовавшие до вызова имена (null = без фильтра);
   *  'decl' (python) — только объявленные `global имя, …` в теле функции;
   *  'locals' (тур 27: C/Pascal/КуМИР/JS/Java/1С — канонические парадигмы) —
   *    существующие глобалы функции мутируют, а НОВЫЕ имена (локальные
   *    переменные функции) удаляются при выходе. */
  function keepList(body) {
    if (globalsStyle === 'all') return 'null';
    if (globalsStyle === 'locals') return '[]';
    var names = [];
    (body || []).forEach(function (st) {
      if (st && st.k === 'globaldecl' && st.names) names = names.concat(st.names);
    });
    return '[' + names.map(function (n) { return IDE.utils.jsStr(n); }).join(',') + ']';
  }

  /** тур 27: рез-параметры функций (КуМИР: «алг ф(рез цел x)») — значения
   *  копируются обратно в переменные вызова после возврата */
  function collectRes(stmts) {
    (stmts || []).forEach(function (st) {
      if (!st || typeof st !== 'object') return;
      if (st.k === 'func') {
        var rs = [];
        (st.params || []).forEach(function (p, i) {
          if (p && typeof p === 'object' && p.res) rs.push({ i: i, name: p.name });
        });
        if (rs.length) resMap[st.name] = rs;
      }
      if (st.k === 'class') (st.methods || []).forEach(function (m) { collectRes([m]); });
      ['then', 'else'].forEach(function (key) { if (st[key]) collectRes(st[key]); });
      if (st.elifs) st.elifs.forEach(function (e) { collectRes(e.body); });
      if (st.body) collectRes(st.body);
      if (st.k === 'seq' && Array.isArray(st.list)) collectRes(st.list);   // list есть и у forin (выражение!) — не трогать
    });
  }

  /* тур 31 (аудит №4): локальные ОБЪЯВЛЕНИЯ (k:'var', C/JS/Java/Pascal/КуМИР/1С;
     python объявлений не имеет) внутри тела функции — живут в кадре вызова:
     сохраняются как параметры и восстанавливаются на выходе. Раньше
     «function f() { var x = 2; }» затирала одноимённый глобал навсегда. */
  /** тур 48: все имена, которые кадр функции/метода может создать или затенить:
      объявления, присваивания, счётчики циклов, цели ввода. Для быстрого
      save/restore (kill-list) вместо diff-скана Object.keys по Proxy-скоупу */
  function collectFrameNames(stmts, set) {
    (stmts || []).forEach(function (st) {
      if (!st || typeof st !== 'object') return;
      if (st.k === 'func' || st.k === 'class') return;   // вложенные — свой кадр
      if ((st.k === 'var' || st.k === 'assign') && !st.index) set[st.name] = 1;
      if (st.k === 'forrange' || st.k === 'forin') set[st.name] = 1;
      if (st.k === 'for' && st.init && st.init.name) set[st.init.name] = 1;
      if (st.k === 'input') (st.targets || []).forEach(function (t) { set[t] = 1; });
      if (st.k === 'chainassign') (st.targets || []).forEach(function (t) { if (t.k === 'var') set[t.name] = 1; });
      if (st.k === 'unpack') (st.targets || []).forEach(function (t) { if (t.k === 'var') set[t.name] = 1; });
      if (st.k === 'seq' && Array.isArray(st.list)) { collectFrameNames(st.list, set); return; }
      ['body', 'then', 'else'].forEach(function (k) { if (st[k]) collectFrameNames(st[k], set); });
      if (st.elifs) st.elifs.forEach(function (el) { collectFrameNames(el.body, set); });
    });
  }
  /* тур 49 (предложение 1, ГИБРИД): синхронной можно собрать функцию БЕЗ
     циклов (и не зовущую — прямо или косвенно — асинхронную/рекурсивную и
     без new/input/await/delay). Циклы остаются на async-конвейере: каждые
     1024 шага rt.stmt отдаёт управление событиям — Esc останавливает даже
     «while True» (школьное требование тура 31). Рекурсия → async: у async-
     вызовов стек не растёт. Методы разных классов с одним именем сливаются
     консервативно (по имени). */
  var fnSyncMap = {}, mSyncMap = {}, ctorSyncAll = false;
  /* выражение не зовёт ничего асинхронного? (для полей классов) */
  function syncSafeExpr(x, uf) {
    if (!x || typeof x !== 'object') return true;
    if (Array.isArray(x)) { for (var i = 0; i < x.length; i++) if (!syncSafeExpr(x[i], uf)) return false; return true; }
    if (x.k === 'call' && typeof x.name === 'string') {
      var ln = x.name.toLowerCase();
      if (ln === 'delay' || ln === 'sleep') return false;
      if (uf[x.name] && !fnSyncMap[x.name]) return false;
      return true;
    }
    if (x.k === 'method' && typeof x.name === 'string' && mSyncMap[x.name] === 0) return false;
    if (x.k === 'input' || x.k === 'inputexpr' || x.k === 'await' || x.k === 'new') return false;
    var ok = true;
    Object.keys(x).forEach(function (key) {
      if (ok && key !== 'line' && key !== 'col') { if (!syncSafeExpr(x[key], uf)) ok = false; }
    });
    return ok;
  }
  function analyzeSync(body, uf) {
    var nodes = {}, order = [], classNodes = [];
    function acc(id) {
      if (!nodes[id]) { nodes[id] = { seed: 0, edges: [] }; order.push(id); }
      return nodes[id];
    }
    function deep(x, a) {
      if (!x || typeof x !== 'object') return;
      if (Array.isArray(x)) { for (var i = 0; i < x.length; i++) deep(x[i], a); return; }
      var k = x.k;
      if (k === 'func' || k === 'class') {
        /* вложенное объявление — внешний кадр оставляем async (упрощение) */
        if (a) a.seed = 1;
        if (k === 'class') classNodes.push(x);
        if (k === 'func') {
          var na = acc('f:' + x.name);
          (x.params || []).forEach(function (pp) { if (pp && typeof pp === 'object' && pp.def) deep(pp.def, na); });
          deep(x.body, na);
        } else {
          /* тур 63: конструктор класса — ПОЛНОПРАВНЫЙ узел графа синхронности.
             Раньше класса в графе не было: вызов Doctor(…) в sync-функции
             эмитился БЕЗ await, async-конструктор возвращал Promise —
             «balls.append(Doctor(5))» складывал промис, атрибуты экземпляра
             читались как undefined (полиморфизм «не работал»). Конструктор
             зовёт __init__ (свой или унаследованный по цепочке) — ребро на
             слитый узел 'm:__init__' */ 
          var ca = acc('f:' + x.name);
          ca.edges.push('m:__init__');
          (x.methods || []).forEach(function (m) {
            var ma = acc('m:' + m.name);
            (m.params || []).forEach(function (pp) { if (pp && typeof pp === 'object' && pp.def) deep(pp.def, ma); });
            deep(m.body, ma);
          });
        }
        return;
      }
      if (a) {
        if (k === 'while' || k === 'dowhile' || k === 'for' || k === 'forrange' || k === 'forin' ||
            k === 'new' || k === 'input' || k === 'inputexpr' || k === 'await') a.seed = 1;
        else if (k === 'call' && typeof x.name === 'string') {
          var ln = x.name.toLowerCase();
          if (ln === 'delay' || ln === 'sleep') a.seed = 1;   /* API-промисы: await обязателен */
          else { if (uf[x.name]) a.edges.push('f:' + x.name); a.edges.push('m:' + x.name); }
        } else if (k === 'method' && typeof x.name === 'string') a.edges.push('m:' + x.name);
      }
      Object.keys(x).forEach(function (key) {
        if (key === 'line' || key === 'col') return;
        deep(x[key], a);
      });
    }
    (body || []).forEach(function (st) { deep(st, null); });
    /* рёбра — только на существующие узлы */
    var ed = {};
    order.forEach(function (id) {
      ed[id] = nodes[id].edges.filter(function (t) { return !!nodes[t]; });
    });
    /* транзитивное замыкание (узлов мало) → циклы = рекурсия → async */
    var R = {};
    order.forEach(function (i1) { R[i1] = {}; ed[i1].forEach(function (t) { R[i1][t] = 1; }); });
    order.forEach(function (k2) { order.forEach(function (i2) { order.forEach(function (j2) {
      if (R[i2][k2] && R[k2][j2]) R[i2][j2] = 1; }); }); });
    var asyncN = {};
    order.forEach(function (id) { if (nodes[id].seed || R[id][id]) asyncN[id] = 1; });
    var changed = true;
    while (changed) {
      changed = false;
      order.forEach(function (id) {
        if (asyncN[id]) return;
        for (var e2 = 0; e2 < ed[id].length; e2++) if (asyncN[ed[id][e2]]) { asyncN[id] = 1; changed = true; break; }
      });
    }
    fnSyncMap = {}; mSyncMap = {};
    order.forEach(function (id) {
      (id.charAt(0) === 'f' ? fnSyncMap : mSyncMap)[id.slice(2)] = asyncN[id] ? 0 : 1;
    });
    /* тур 49: конструкторы — синхронны, если все __init__ (по имени, слито)
       синхронны и все поля классов — безопасные выражения; new тогда без await */
    ctorSyncAll = (mSyncMap['__init__'] !== 0);
    if (ctorSyncAll) classNodes.forEach(function (cn) {
      (cn.attrs || []).forEach(function (at) {
        if (at && at.value && !syncSafeExpr(at.value, uf)) ctorSyncAll = false;
      });
    });
  }
  /* тур 51 (аудит, агент A): все имена, которые программа ОБЪЯВЛЯЕТ или
     ЗАПИСЫВАЕТ (включая локалы функций и параметры). Для ci-языков
     (pascal/КуМИР/1С) пользовательское имя обязано ЗАТЕНЯТЬ API-функцию:
     раньше «var random: integer; random := 5; writeln(random)» печатал
     исходник функции random. Ключ — lower для ciMode. */
  var userNames = {};
  function collectUserNames(x, set) {
    if (!x || typeof x !== 'object') return;
    if (Array.isArray(x)) { for (var i = 0; i < x.length; i++) collectUserNames(x[i], set); return; }
    var k = x.k;
    if (k === 'var' || k === 'vardecl') { if (x.name) set[x.name] = 1; }
    else if (k === 'assign' && !x.index) { if (x.name) set[x.name] = 1; }
    else if (k === 'func' || k === 'class') {
      if (x.name) set[x.name] = 1;
      (x.params || []).forEach(function (pp) { set[typeof pp === 'string' ? pp : pp.name] = 1; });
      collectUserNames(x.body, set);
      if (k === 'class') (x.methods || []).forEach(function (m) {
        set[m.name] = 1;
        (m.params || []).forEach(function (pp) { set[typeof pp === 'string' ? pp : pp.name] = 1; });
        collectUserNames(m.body, set);
      });
      if (k === 'class') return;   // attrs — атрибуты self, не скоуп-имена
      return;
    }
    else if (k === 'forrange' || k === 'forin') { if (x.name) set[x.name] = 1; }
    else if (k === 'for' && x.init && x.init.name) set[x.init.name] = 1;
    else if (k === 'input') (x.targets || []).forEach(function (t) { set[t] = 1; });
    else if (k === 'globaldecl') (x.names || []).forEach(function (n) { set[n] = 1; });
    if (k === 'chainassign' || k === 'unpack') (x.targets || []).forEach(function (t) { if (t.k === 'var') set[t.name] = 1; });
    Object.keys(x).forEach(function (key) {
      if (key === 'line' || key === 'col' || key === 'name' || key === 'value' && false) return;
      var v = x[key];
      if (v && typeof v === 'object') collectUserNames(v, set);
    });
  }
  function userKey(nm) { return ciMode ? String(nm).toLowerCase() : String(nm); }
  /* тур 50: имена верхнего уровня программы (статические глобалы) — для
     решения «замыкание с наследованием / без / S-модель» */
  var gNames = {};
  function collectGlobalNames(stmts) {
    (function walkTop(x) {
      if (!x || typeof x !== 'object') return;
      if (Array.isArray(x)) { for (var i = 0; i < x.length; i++) walkTop(x[i]); return; }
      if (x.k === 'func' || x.k === 'class') { gNames[x.name] = 1; return; }   // тело функции — свой кадр
      if ((x.k === 'var' || x.k === 'assign') && !x.index) gNames[x.name] = 1;
      if (x.k === 'forrange' || x.k === 'forin') gNames[x.name] = 1;
      if (x.k === 'for' && x.init && x.init.name) gNames[x.init.name] = 1;
      if (x.k === 'input') (x.targets || []).forEach(function (t) { gNames[t] = 1; });
      if (x.k === 'chainassign') (x.targets || []).forEach(function (t) { if (t.k === 'var') gNames[t.name] = 1; });
      if (x.k === 'unpack') (x.targets || []).forEach(function (t) { if (t.k === 'var') gNames[t.name] = 1; });
      ['body', 'then', 'else'].forEach(function (k) { if (x[k]) walkTop(x[k]); });
      if (x.elifs) x.elifs.forEach(function (e) { walkTop(e.body); });
    })(stmts || []);
  }
  /* тур 50: читается ли ПЕРЕМЕННАЯ nm в поддереве? Имена АТРИБУТОВ
     (mget self.x / obj.method() / propassign) — не чтения переменной */
  function mentionsVar(x, nm) {
    if (!x || typeof x !== 'object') return false;
    if (Array.isArray(x)) {
      for (var i = 0; i < x.length; i++) if (mentionsVar(x[i], nm)) return true;
      return false;
    }
    var skipName = (x.k === 'mget' || x.k === 'method' || x.k === 'propassign');
    var keys = Object.keys(x);
    for (var j = 0; j < keys.length; j++) {
      var key = keys[j];
      if (key === 'line' || key === 'col') continue;
      if (skipName && key === 'name') continue;   // имя атрибута/метода — не переменная
      var v = x[key];
      if (key === 'name' && v === nm) return true;
      if (v && typeof v === 'object' && mentionsVar(v, nm)) return true;
    }
    return false;
  }
  /* тур 50: первое вхождение имени в теле функции — ЗАПИСЬ на верхнем уровне
     (значение записи не читает имя)? Тогда замыканию не нужен пролог-наследование */
  function firstOccurrenceWrite(body, nm) {
    var stmts = body || [];
    for (var i = 0; i < stmts.length; i++) {
      var st = stmts[i];
      if (!st || typeof st !== 'object' || !mentionsVar(st, nm)) continue;
      var isWrite =
        ((st.k === 'var' || (st.k === 'assign' && !st.index)) && st.name === nm) ||
        (st.k === 'forrange' && st.name === nm) ||
        (st.k === 'forin' && st.name === nm) ||
        (st.k === 'for' && st.init && st.init.name === nm) ||
        (st.k === 'input' && (st.targets || []).indexOf(nm) >= 0);
      if (!isWrite) return false;                     // первое вхождение — чтение
      /* значение записи не должно читать само имя (x = x + 1 — чтение!) */
      var val = null;
      if (st.k === 'var' || st.k === 'assign') val = st.value;
      if (st.k === 'forrange') val = { a: st.from, b: st.to, c: st.step };
      if (st.k === 'forin') val = st.list;
      if (st.k === 'for') val = st.init && st.init.value;
      if (val !== null && val !== undefined && mentionsVar(val, nm)) return false;
      return true;
    }
    return false;   // имя не встречается на верхнем уровне (вложено) — консервативно
  }
  function collectLocalDecls(stmts, set) {
    (stmts || []).forEach(function (st) {
      if (!st || typeof st !== 'object') return;
      if (st.k === 'func' || st.k === 'class') return;   // вложенные — свой кадр
      if (st.k === 'var') set[st.name] = 1;
      if (st.k === 'for' && st.init && st.init.k === 'var' && st.init.name) set[st.init.name] = 1;
      if (st.k === 'seq' && Array.isArray(st.list)) { collectLocalDecls(st.list, set); return; }
      ['body', 'then', 'else'].forEach(function (k) { if (st[k]) collectLocalDecls(st[k], set); });
      if (st.elifs) st.elifs.forEach(function (el) { collectLocalDecls(el.body, set); });
    });
  }
  function collectFuncs(stmts, set) {
    stmts.forEach(function (st) {
      if (!st || typeof st !== 'object') return;
      if (st.k === 'func') { set[st.name] = 1; collectFuncs(st.body, set); }
      if (st.k === 'class') { set[st.name] = 1; st.methods.forEach(function (m) { collectFuncs(m.body, set); }); }
      if (st.k === 'seq') collectFuncs(st.list, set);
      ['then', 'else'].forEach(function (key) { if (st[key]) collectFuncs(st[key], set); });
      if (st.elifs) st.elifs.forEach(function (e) { collectFuncs(e.body, set); });
      if (st.body) collectFuncs(st.body, set);
      if (st.init) collectFuncs([st.init], set);
    });
  }

  var globalsStyle = 'all';
  var resMap = {};   // тур 27: имя функции → [{i, name}] рез-параметры (КуМИР)

  /* тур 31 (аудит №1): имена, связанные фабрикой compile() — только они могут
     вызываться; всё прочее — побег из песочницы (window/fetch/…), запрещаем */
  var boundNames = null;
  /* ---------- Канонизация имён API для регистронезависимых языков (pascal, kumir) ---------- */
  var ciMode = false;      // ast.ci = true у pascal/kumir
  var classMap = {};   /* тур 43: имя класса → узел (наследование) */
  var canonMap = null;     // lowercase → каноническое имя API (bound-параметры → bare)
  var liveCanon = null;    // LIVE-имена (mouseX, frameCount…) → обращение через S
  function canon(n) { return (ciMode && canonMap && canonMap[String(n).toLowerCase()]) || null; }
  function canonLiveRef(n) {
    if (!ciMode || !liveCanon) return null;
    var canonName = liveCanon[String(n).toLowerCase()];
    return canonName ? 'S[' + IDE.utils.jsStr(canonName) + ']' : null;
  }

  /* ---------- Генерация выражений ---------- */
  function expr(e, uf) {
    if (!e) return 'null';
    switch (e.k) {
      case 'num': return '(' + Number(e.v) + ')';
      case 'str': return IDE.utils.jsStr(e.v);
      case 'bool': return e.v ? 'true' : 'false';
      case 'null': return 'null';
      case 'var':
        var liveRef = canonLiveRef(e.name);
        if (liveRef) return liveRef;           // mouseX/frameCount… — живые геттеры скоупа
        /* тур 51: имя ОБЪЯВЛЕНО/ЗАПИСАНО учеником — это переменная (даже если
           совпадает с API-функцией: pascal «var random: integer») */
        if (ciMode && userNames[userKey(e.name)]) return nameRef(e.name);
        if (canon(e.name)) return canon(e.name); // API-функции — bound-имена
        return nameRef(e.name);   /* тур 50: локал-замыкание или S-глобал */
      case 'list': return '[' + e.items.map(function (x) { return expr(x, uf); }).join(',') + ']';
      case 'bin':
        switch (e.op) {
          case '/': return '__div__(' + expr(e.l, uf) + ',' + expr(e.r, uf) + ')';
          case '//': return '__floordiv__(' + expr(e.l, uf) + ',' + expr(e.r, uf) + ')';
          case '%': return '__mod__(' + expr(e.l, uf) + ',' + expr(e.r, uf) + ')';
          case '**': return '__pow__(' + expr(e.l, uf) + ',' + expr(e.r, uf) + ')';
          case 'in': return '__in__(' + expr(e.l, uf) + ',' + expr(e.r, uf) + ')';
          case 'notin': return '(!__in__(' + expr(e.l, uf) + ',' + expr(e.r, uf) + '))';
          default: return '(' + expr(e.l, uf) + e.op + expr(e.r, uf) + ')';
        }
      case 'un': return '(' + e.op + '(' + expr(e.e, uf) + '))';
      case 'call':
        if (uf[e.name]) {
          /* тур 49: вызов синхронной функции — обычный вызов (как в p5.js),
            без микрозадачи на каждом вызове; async-калли Await как раньше */
          var awF = fnSyncMap[e.name] ? '' : 'await ';
          return '(' + awF + 'S[' + IDE.utils.jsStr(e.name) + '](' + e.args.map(function (a) { return expr(a, uf); }).join(',') + '))';
        }
        /* тур 31 (аудит №1): неизвестный вызов — НЕ сырой идентификатор. Раньше имя
           попадало в сгенерированный JS как есть — из школьной программы были
           доступны window/fetch/document/Function (new Function — не песочница).
           Теперь: отказ на компиляции, до исполнения. */
        if (!canon(e.name) && !(boundNames && boundNames[e.name])) {
          var en1 = (g.IDE && g.IDE.i18n && g.IDE.i18n.lang === 'en');
          var msg1 = (en1 ? 'Function "' + e.name + '" is not defined — check the spelling (list in Help, F1).'
                          : 'Функция «' + e.name + '» не определена — проверьте написание (список — в Справке, F1).');
          var er1 = new Error(msg1);
          er1.parse = true; er1.line = e.line || 0; er1.col = 0; er1.msg = msg1;
          /* тур 31: 💡-подсказка и у compile-отказа — без неё консоль теряла
             подсказку, которая раньше была у рантайм-ошибки (test-stop-debug) */
          er1.hint = (en1 ? 'Check the spelling of the function name. The full list of functions is in Help (F1).'
                          : 'Проверьте написание имени функции. Полный список функций — в Справке (F1).');
          throw er1;
        }
        // await и для API-вызовов: delay()/sleep() и прочие промисы действительно ждут
        // (await на не-промисе безвреден); legacy-режим вырезает await при сборке
        return '(await (' + (canon(e.name) || e.name) + ')(' + e.args.map(function (a) { return expr(a, uf); }).join(',') + '))';
      case 'method':
        if (e.name === 'length' && !e.args.length) return '__len__(' + expr(e.obj, uf) + ')';
        /* тур 49: все одноимённые методы синхронны → прямой вызов __method__ */
        var awM = mSyncMap[e.name] ? '' : 'await ';
        return '(' + awM + '__method__(' + expr(e.obj, uf) + ',' + IDE.utils.jsStr(e.name) + ',[' + e.args.map(function (a) { return expr(a, uf); }).join(',') + ']))';
      case 'mget':
        if (e.name === 'length') return '__len__(' + expr(e.obj, uf) + ')';
        return '(' + expr(e.obj, uf) + ')[' + IDE.utils.jsStr(e.name) + ']';
      case 'index': return '__index__(' + expr(e.obj, uf) + ',' + expr(e.i, uf) + ')';
      case 'ternary': return '(' + expr(e.c, uf) + '?' + expr(e.a, uf) + ':' + expr(e.b, uf) + ')';
      case 'inputexpr': return '(await __input__(' + IDE.utils.jsStr(e.prompt || '') + '))';
      case 'await': return '(await ' + expr(e.e, uf) + ')';
      case 'new':
        // new Ball(…) — конструктор пользовательского класса (S['Ball'] — фабрика);
        // системные классы (Scanner…) отсутствуют в S — вернётся null
        return '(' + (ctorSyncAll ? '' : 'await ') + '__rt__.newInstance(S,' + IDE.utils.jsStr(e.typeName) + ',[' + (e.args || []).map(function (a) { return expr(a, uf); }).join(',') + ']))';
      case 'objlit':
        return '({' + e.props.map(function (p) { return IDE.utils.jsStr(p.key) + ':' + expr(p.val, uf); }).join(',') + '})';
      case 'listcomp': {
        // [элемент for имя in коллекция [if условие]]
        // как в Processing.py (Jython): переменная цикла ОСТАЁТСЯ доступной после
        // генератора (i в «r=[… for i in range(N)]» читается дальше — см. скетчи
        // с py.processing.org); сохраняем/восстанавливаем только если var не была
        var jq = IDE.utils.jsStr;
        return '(await (async function(){var __r=[];' +
          'var __had=(' + jq(e.target) + ' in S);var __sv=__had?__saveVars__(S,[' + jq(e.target) + ']):null;' +
          'var __it=' + expr(e.iter, uf) + ';' +
          'for(var __i=0;__i<__it.length;__i++){S[' + jq(e.target) + ']=__it[__i];' +
          (e.cond ? 'if(!(' + expr(e.cond, uf) + '))continue;' : '') +
          '__r.push(' + expr(e.elt, uf) + ');}' +
          'if(__had)__restoreVars__(S,__sv,[]);return __r;})())';
      }
    }
    return 'null';
  }

  /* ---------- Генерация операторов ---------- */
  var tmpN = 0;
  /* тур 49 (предложение 2): константы кадра функции (имена/kill-list/keep)
     поднимаются за тело — литералы массивов больше НЕ аллоцируются на каждый
     вызов (esfera: 16000 вызовов/кадр → мусор для GC) */
  var hoistArr = [], hoistN = 0;
  function hoistConst(arrSrc) {
    var id = '__hc' + (hoistN++) + '__';
    hoistArr.push('var ' + id + '=' + arrSrc + ';');
    return id;
  }
  var curRetName = null;   // тур 29: имя функции с retName — «stop» внутри неё = return __rv
  /* тур 50 (максимум скорости, «как p5.js instance mode»): локалы и параметры
     функций — НАСТОЯЩИЕ JS-переменные (замыкания), а не имена в скоупе S.
     curLocals — множество имён-замыканий текущей эмитируемой функции
     (null = верхний уровень программы). Глобалы остаются в S: панель
     «Переменные», school-модель setup→draw и живые имена не меняются. */
  var curLocals = null;
  /* тур 64: имя класса-ПРЕДКА при компиляции __init__ — цель явного super(args);
     null вне конструктора класса (маркер туда не попадает: парсер кладёт его
     только в ветке конструктора) */
  var curSuperCls = null;
  function nameRef(nm) {
    return (curLocals && curLocals[nm]) ? nm : 'S[' + IDE.utils.jsStr(nm) + ']';
  }
  /* есть ли вложенное объявление func/class (их тела видят S-имена внешнего
     кадра динамически — замыкания для такой функции не включаем) */
  function hasNestedDecl(stmts) {
    var found = false;
    (function walk(x) {
      if (found || !x || typeof x !== 'object') return;
      if (Array.isArray(x)) { for (var i = 0; i < x.length; i++) walk(x[i]); return; }
      if (x.k === 'func' || x.k === 'class') { found = true; return; }
      Object.keys(x).forEach(function (key) {
        if (!found && key !== 'line' && key !== 'col') walk(x[key]);
      });
    })(stmts || []);
    return found;
  }
  /* globaldecl-имена anywhere в теле (python: global x — записи идут в S) */
  function collectGlobalDecls(stmts, set) {
    (function walk(x) {
      if (!x || typeof x !== 'object') return;
      if (Array.isArray(x)) { for (var i = 0; i < x.length; i++) walk(x[i]); return; }
      if (x.k === 'globaldecl' && x.names) { x.names.forEach(function (n) { set[n] = 1; }); return; }
      if (x.k === 'func' || x.k === 'class') return;
      Object.keys(x).forEach(function (key) { if (key !== 'line' && key !== 'col') walk(x[key]); });
    })(stmts || []);
  }
  function stmt(st, uf, ind) {
    var pad = new Array(ind + 1).join('  ');
    /* тур 49: УСЛОВНЫЙ хук — sync-вызов, await только если рантайм вернул
       промис (каждый 1024-й шаг). В синхронных функциях legacyify уберёт await */
    var hook = function (s) { return pad + 'var __tk=__rt__.stmt(' + (st.line || 0) + ');if(__tk)await __tk;\n'; };
    var loopHook = function (line) { return 'var __tk=__rt__.stmt(' + (line || 0) + ');if(__tk)await __tk;\n'; };
    var out = '';
    if (st.comment && !st.generatedComment) out += pad + '/* ' + st.comment.replace(/\*\//g, '* /') + ' */\n';
    switch (st.k) {
      case 'var':
        out += hook();
        /* тур 51 (аудит, агент A): инициализация результатом рез-функции КуМИР —
           рез-значения копируются в переменные вызова (как у вызова-оператора);
           раньше «r := F(m)» молча терял рез-присваивания */
        if (st.value && st.value.k === 'call' && resMap[st.value.name]) {
          var rsV = resMap[st.value.name];
          var canV = rsV.every(function (r) { return st.value.args[r.i] && st.value.args[r.i].k === 'var'; });
          if (canV) {
            var callV = '(' + (fnSyncMap[st.value.name] ? '' : 'await ') + 'S[' + IDE.utils.jsStr(st.value.name) + '](' +
              st.value.args.map(function (a) { return expr(a, uf); }).join(',') + '))';
            var tV = '__rv' + (tmpN++);
            out += pad + 'var ' + tV + '=' + callV + ';\n';
            out += rsV.map(function (r) {
              return pad + nameRef(st.value.args[r.i].name) + '=S[' + IDE.utils.jsStr(r.name) + '];';
            }).join('\n') + '\n';
            out += pad + nameRef(st.name) + '=' + tV + ';';
            return out;
          }
        }
        out += pad + nameRef(st.name) + '=' +
          ((st.value !== undefined && st.value !== null) ? expr(st.value, uf) : '0') + ';';
        return out;
      case 'assign': {
        out += hook();
        /* тур 51 (аудит, агент A): присваивание результата рез-функции КуМИР —
           копируем рез-значения (симметрично вызову-оператору и case 'var') */
        if (!st.index && st.op === '=' && st.value && st.value.k === 'call' && resMap[st.value.name]) {
          var rsA = resMap[st.value.name];
          var canA = rsA.every(function (r) { return st.value.args[r.i] && st.value.args[r.i].k === 'var'; });
          if (canA) {
            var callA = '(' + (fnSyncMap[st.value.name] ? '' : 'await ') + 'S[' + IDE.utils.jsStr(st.value.name) + '](' +
              st.value.args.map(function (a) { return expr(a, uf); }).join(',') + '))';
            var tA = '__rv' + (tmpN++);
            out += pad + 'var ' + tA + '=' + callA + ';\n';
            out += rsA.map(function (r) {
              return pad + nameRef(st.value.args[r.i].name) + '=S[' + IDE.utils.jsStr(r.name) + '];';
            }).join('\n') + '\n';
            out += pad + nameRef(st.name) + '=' + tA + ';';
            return out;
          }
        }
        var opMap = { '+=': '+', '-=': '-', '*=': '*', '/=': '/' };
        var val;
        if (st.index !== undefined && st.index !== null) {
          var cur = '__index__(' + exprTarget(st) + ',' + expr(st.index, uf) + ')';
          val = combine(opMap[st.op] || '+', cur, st.value, uf, st.op);
          out += pad + '__setitem__(' + exprTarget(st) + ',' + expr(st.index, uf) + ',' + val + ');';
        } else {
          var curV = nameRef(st.name);
          val = combine(opMap[st.op] || '+', curV, st.value, uf, st.op);
          out += pad + curV + '=' + val + ';';
        }
        return out;
      }
      case 'chainassign': {
        // a = b = expr: значение вычисляется ОДИН раз
        out += hook();
        var cv = '__ch' + (tmpN++);
        out += pad + 'var ' + cv + '=' + expr(st.value, uf) + ';\n';
        st.targets.forEach(function (tg) {
          if (tg.k === 'var') out += pad + nameRef(tg.name) + '=' + cv + ';\n';
          else if (tg.k === 'index') out += pad + '__setitem__(' + placeExpr(tg.obj, uf) + ',' + expr(tg.i, uf) + ',' + cv + ');\n';
          else if (tg.k === 'mget') out += pad + '(' + expr(tg.obj, uf) + ')[' + IDE.utils.jsStr(tg.name) + ']=' + cv + ';\n';
        });
        return out;
      }
      case 'assignindex': {
        // a[i][j] = v (вложенная индексация): __setitem__(контейнер, j, v)
        out += hook();
        var plc = placeExpr(st.place.obj, uf);
        var idxA = expr(st.place.i, uf);
        var valA;
        if (st.op && st.op !== '=') {
          var curA = '__index__(' + plc + ',' + idxA + ')';
          valA = combine({ '+=': '+', '-=': '-', '*=': '*' }[st.op] || '+', curA, st.value, uf, st.op);
        } else valA = expr(st.value, uf);
        out += pad + '__setitem__(' + plc + ',' + idxA + ',' + valA + ');';
        return out;
      }
      case 'unpack': {
        // a, b = выражение-список: сначала вычисляем всё, потом раздаём по целям
        out += hook();
        var ut = '__u' + (tmpN++);
        out += pad + 'var ' + ut + '=__unpack__(' + expr(st.value, uf) + ',' + st.targets.length + ');\n';
        st.targets.forEach(function (tg, i2) {
          if (tg.k === 'var') out += pad + nameRef(tg.name) + '=' + ut + '[' + i2 + '];\n';
          else if (tg.k === 'index') out += pad + '__setitem__(' + placeExpr(tg.obj, uf) + ',' + expr(tg.i, uf) + ',' + ut + '[' + i2 + ']);\n';
          else if (tg.k === 'mget') out += pad + '(' + expr(tg.obj, uf) + ')[' + IDE.utils.jsStr(tg.name) + ']=' + ut + '[' + i2 + '];\n';
        });
        return out;
      }
      case 'expr':
        out += hook();
        // тур 27: вызов функции с рез-параметрами оператором — значения
        // копируются обратно в переменные вызова (КуМИР «рез»)
        if (st.e && st.e.k === 'call' && resMap[st.e.name]) {
          var rs2 = resMap[st.e.name];
          var canCopy = rs2.every(function (r) {
            return st.e.args[r.i] && st.e.args[r.i].k === 'var';
          });
          if (canCopy) {
            var callJs = '(' + (fnSyncMap[st.e.name] ? '' : 'await ') + 'S[' + IDE.utils.jsStr(st.e.name) + '](' +
              st.e.args.map(function (a) { return expr(a, uf); }).join(',') + '))';
            var cp = rs2.map(function (r) {
              return 'S[' + IDE.utils.jsStr(st.e.args[r.i].name) + ']=S[' + IDE.utils.jsStr(r.name) + '];';
            }).join('');
            out += pad + 'await (async function(){var __r=' + callJs + ';' + cp + 'return __r;})();';
            return out;
          }
        }
        out += pad + expr(st.e, uf) + ';';
        return out;
      case 'print': {
        out += hook();
        out = hook() + pad + '__print__([' + st.args.map(function (a) { return expr(a, uf); }).join(',') + '],' +
          (st.opts && st.opts.sep !== undefined ? IDE.utils.jsStr(st.opts.sep) : 'undefined') + ',' +
          (st.opts && st.opts.nl !== undefined ? (st.opts.nl ? 'true' : 'false') : 'true') + ');';
        return out;
      }
      case 'printf':
        out += hook();
        out += pad + '__printfmt__(' + IDE.utils.jsStr(st.fmt) + ',[' + st.args.map(function (a) { return expr(a, uf); }).join(',') + ']);';
        return out;
      case 'input': {
        out += hook();
        var prompt = st.prompt !== undefined ? st.prompt : '';
        st.targets.forEach(function (t, i) {
          out += pad + nameRef(t) + '=' +
            (st.kind === 'num' ? '__num__(await __input__(' : '(await __input__(') +
            IDE.utils.jsStr(i === 0 ? prompt : '') + '))' + ';';
        });
        return out;
      }
      case 'if': {
        out += hook();
        out += pad + 'if(' + expr(st.cond, uf) + '){\n' + block(st.then, uf, ind + 1);
        st.elifs.forEach(function (el) {
          out += pad + '} else if(' + expr(el.cond, uf) + '){\n' + block(el.body, uf, ind + 1);
        });
        if (st.else) out += pad + '} else {\n' + block(st.else, uf, ind + 1);
        out += pad + '}';
        return out;
      }
      /* тур 30: хук строки ВНУТРИ цикла — условие пересчитывается каждую итерацию
         без хука, и ошибка в условии на 2-й итерации указывала на последнюю строку
         тела (неверная строка). Для while/for хук стоит в САМОМ условии
         (вычисляется перед cond на каждой итерации), для прочих — в начале тела.
         Побочный эффект: пустые бесконечные циклы while(True){} теперь
         подчиняются стоп-кнопке (хук тикает рантайм). */
      case 'while':
        return hook() + pad + 'while(__rt__.mark(' + (st.line || 0) + '),(' + expr(st.cond, uf) + ')){\n' +
          pad + '  ' + loopHook(st.line || 0) +
          block(st.body, uf, ind + 1) + pad + '}';
      case 'dowhile': // until=true → повторять ПОКА НЕ cond (repeat..until)
        /* тур 31 (аудит №33): перед условием — хук с его строкой (ошибка в условии
           показывалась строкой тела); заодно корректный Стоп при долгом условии */
        return hook() + pad + 'do{\n' +
          pad + '  ' + loopHook(st.line || 0) +
          block(st.body, uf, ind + 1) + pad + '  __rt__.mark(' + ((st.cond && st.cond.line) || st.line || 0) + ');\n' +
          pad + '}while(' +
          (st.until ? '!(' : '(') + expr(st.cond, uf) + '));';
      case 'for': {
        out += hook();
        var init = st.init.k === 'assign' || st.init.k === 'var'
          ? nameRef(st.init.name) + '=' + expr(st.init.value, uf)
          : '(' + expr(st.init.e || null, uf) + ')';
        var upd = st.update.k === 'assign'
          ? assignCode(st.update, uf)
          : expr(st.update.e, uf);
        return out + pad + 'for(' + init + ';__rt__.mark(' + (st.line || 0) + '),(' + expr(st.cond, uf) + ');' + upd + '){\n' +
          pad + '  ' + loopHook(st.line || 0) +
          block(st.body, uf, ind + 1) + pad + '}';
      }
      case 'forrange': {
        out += hook();
        var id = tmpN++;
        var from = expr(st.from, uf), to = expr(st.to, uf);
        var step = st.step ? expr(st.step, uf) : null;
        var cmp = st.inclusive === false ? '<' : '<=';
        var cmpNeg = st.inclusive === false ? '>' : '>=';
        /* тур 31 (аудит №3): шаг 0 — честная ошибка (как в Python); раньше
           «(step||1)» молча превращал ноль в 1. Проверка — первым операндом
           запятой в УСЛОВИИ for (выполняется каждую итерацию, до сравнения) */
        var stInit = step ? ('(' + step + ')') : '1';
        var guard0 = step ? ('__st' + id + '===0&&__rt__.zeroStep(' + (st.line || 0) + '),') : '';
        return out + pad + 'for(var __i' + id + '=' + from + ',__to' + id + '=' + to + ',__st' + id + '=' + stInit +
          ';__rt__.mark(' + (st.line || 0) + '),' + guard0 + '(__st' + id + '>0' + ' ? __i' + id + cmp + '__to' + id + ' : __i' + id + cmpNeg + '__to' + id + ')' +
          '; __i' + id + '+=__st' + id + '){\n' +
          pad + '  ' + loopHook(st.line || 0) +
          pad + '  ' + nameRef(st.name) + '=__i' + id + ';\n' +
          block(st.body, uf, ind + 1) + pad + '}';
      }
      case 'forin': {
        out += hook();
        var j = tmpN++;
        return out + pad + 'var __a' + j + '=__iter__(' + expr(st.list, uf) + ');\n' +
          pad + 'for(var __j' + j + '=0;__rt__.mark(' + (st.line || 0) + '),__j' + j + '<__a' + j + '.length;__j' + j + '++){\n' +
          pad + '  ' + loopHook(st.line || 0) +
          pad + '  ' + nameRef(st.name) + '=__a' + j + '[__j' + j + '];\n' +
          block(st.body, uf, ind + 1) + pad + '}';
      }
      case 'func': {
        out += hook();
        var f = 'S[' + IDE.utils.jsStr(st.name) + ']=(async function(){var __args=arguments;';
        {
          var names = st.params.map(function (p) { return typeof p === 'string' ? p : p.name; });
          // setup()/draw() — точки входа скетча: их присваивания остаются глобальными
          // и без слова global (школьная модель «setup готовит переменные для draw»).
          // Прочие функции — канонический Python (нужен global).
          var isEntry = (function () {
            var n = String(st.name).toLowerCase();
            return n === 'setup' || n === 'draw' || n === 'установки' || n === 'рисование';
          })();
          var __mutF = (isEntry || globalsStyle === 'all' || globalsStyle === 'locals');
          /* ─── тур 50: ЗАМЫКАНИЯ — локалы/параметры как настоящие JS-переменные.
             Не применяется к точкам входа (school-модель: их имена — глобалы
             для панели «Переменные»), функциям с рез-параметрами (КуМИР) и
             функциям с вложенными объявлениями func/class. ─── */
          var resN0 = resMap[st.name] || [];
          if (!isEntry && !resN0.length && !hasNestedDecl(st.body)) {
            var clo = {}, cloPro = {};
            names.forEach(function (n) { clo[n] = 1; });   // параметры — всегда замыкания
            var candSet = {};
            if (globalsStyle === 'decl') {
              var gdP = {}; collectGlobalDecls(st.body, gdP);
              collectFrameNames(st.body, candSet);
              Object.keys(gdP).forEach(function (n) { delete candSet[n]; });   // python: global x — записи в S
            } else {
              collectLocalDecls(st.body, candSet);   // C-стиль: только объявления
            }
            var frameD = [], frameA = [];
            Object.keys(candSet).forEach(function (n) {
              if (names.indexOf(n) >= 0) return;
              if (firstOccurrenceWrite(st.body, n)) { clo[n] = 1; return; }   // пишется до всякого чтения — пролог не нужен
              if (gNames[n]) { clo[n] = 1; cloPro[n] = 1; return; }          // глобал: унаследовать значение на входе
              frameD.push(n);                                                 // чтение раньше записи — S-модель
            });
            if (globalsStyle !== 'decl') {
              var asgU2 = {}; collectFrameNames(st.body, asgU2);
              Object.keys(asgU2).forEach(function (n) {
                if (!clo[n] && frameD.indexOf(n) < 0 && names.indexOf(n) < 0) frameA.push(n);   // недекларированные — S-динамика (мутация глобала)
              });
            }
            var q50 = IDE.utils.jsStr;
            var fClo = 'S[' + q50(st.name) + ']=(async function(' + names.join(',') + '){var __args=arguments;';
            var cloVars = Object.keys(clo).filter(function (n) { return names.indexOf(n) < 0; });
            if (cloVars.length) fClo += 'var ' + cloVars.join(',') + ';';   /* strict mode: объявить до записи */
            if (st.params.some(function (pp) { return typeof pp === 'object' && pp.def; })) {
              fClo += 'var __tk=__rt__.stmt(' + (st.line || 0) + ');if(__tk)await __tk;';
              names.forEach(function (n, i) {
                var defC = (typeof st.params[i] === 'object') ? st.params[i].def : null;
                if (defC) fClo += n + '=(__args[' + i + ']!==undefined?__args[' + i + ']:' + expr(defC, uf) + ');';
              });
            }
            Object.keys(cloPro).forEach(function (n) {
              fClo += n + '=' + q50(n) + ' in S?S[' + q50(n) + ']:undefined;';   /* унаследовать значение глобала */
            });
            var hasFrame50 = frameD.length > 0 || frameA.length > 0;
            if (hasFrame50) {
              fClo += 'var __sv=__saveVarsM__(S,' + hoistConst('[' + frameD.map(function (n) { return q50(n); }).join(',') + ']')
                + ',' + hoistConst('[' + frameA.map(function (n) { return q50(n); }).join(',') + ']') + ');var __keep=' + hoistConst('[]') + ';';
            }
            if (hasFrame50) fClo += 'try{\n';
            if (st.retName) fClo += '  var __rv;\n';
            var prevRet50 = curRetName; curRetName = st.retName || null;
            var prevLoc50 = curLocals; curLocals = clo;
            var body50 = block(st.body, uf, ind + 1);
            curLocals = prevLoc50; curRetName = prevRet50;
            if (st.retName) body50 = body50.split('S[' + q50(st.retName) + ']=').join('__rv=');
            fClo += body50;
            if (st.retName) fClo += pad + '  return __rv;\n';
            if (hasFrame50) fClo += pad + '}finally{__restoreVarsM__(S,__sv,__keep);}';
            fClo += '});';
            if (fnSyncMap[st.name]) fClo = legacyify(fClo);
            return out + fClo;
          }
          /* тур 31 (аудит №4): локальные объявления (k:'var') — в тот же кадр, что и
             параметры: сохраняются на входе и восстанавливаются на выходе.
             Раньше «function f() { var x = 2; }» затирала одноимённый глобал
             навсегда (restoreVars с mutate=1 не возвращал старое значение).
             тур 48: полный kill-list (и присваивания) — только для обычных
             функций mutate-стиля; у ТОЧЕК ВХОДА присваивания глобалов
             живут (school-модель), python — прежняя семантика */
          var locSet = {}; collectLocalDecls(st.body, locSet);
          var asgSet = {};
          if (__mutF && !isEntry) collectFrameNames(st.body, asgSet);
          var locNames = Object.keys(locSet).filter(function (n) { return names.indexOf(n) < 0; });
          var asgNames = Object.keys(asgSet).filter(function (n) { return names.indexOf(n) < 0 && !locSet[n]; });
          var dSrc = '[' + names.map(function (n) { return IDE.utils.jsStr(n); }).join(',')
            + (locNames.length ? (names.length ? ',' : '') + locNames.map(function (n) { return IDE.utils.jsStr(n); }).join(',') : '') + ']';
          var dRef = hoistConst(dSrc);
          if (__mutF) {
            f += 'var __sv=__saveVarsM__(S,' + dRef + ','
              + hoistConst('[' + asgNames.map(function (n) { return IDE.utils.jsStr(n); }).join(',') + ']') + ');';
          } else {
            f += 'var __sv=__saveVars__(S,' + dRef + ');';
          }
          // точки входа скетча (setup/draw и др.) держат новые имена — школьная
          // модель «setup готовит переменные для draw» (упрощение режима рисования)
          var resN = resMap[st.name] || [];
          var keep;
          if (isEntry) keep = 'null';
          else if (resN.length) {   // рез-параметры выживают после вызова (для копирования обратно)
            var kn = resN.map(function (r) { return IDE.utils.jsStr(r.name); });
            if (globalsStyle === 'decl') (st.body || []).forEach(function (st2) {
              if (st2 && st2.k === 'globaldecl' && st2.names) kn = kn.concat(st2.names.map(function (n) { return IDE.utils.jsStr(n); }));
            });
            keep = '[' + kn.join(',') + ']';
          } else keep = keepList(st.body);
          var mut = isEntry || globalsStyle === 'all' || globalsStyle === 'locals';
          if (keep.charAt(0) === '[') keep = hoistConst(keep);   /* тур 49: keep — константа программы */
          f += 'var __keep=' + keep + ';';
          /* тур 31 (аудит №34): дефолты вычисляются в прологе — без хука их
             рантайм-ошибки атрибутировались на строку вызова функции */
          if (st.params.some(function (pp) { return typeof pp === 'object' && pp.def; }))
            f += 'var __tk=__rt__.stmt(' + (st.line || 0) + ');if(__tk)await __tk;';
          names.forEach(function (n, i) {
            var def = (typeof st.params[i] === 'object') ? st.params[i].def : null;
            f += 'S[' + IDE.utils.jsStr(n) + ']=(__args[' + i + ']!==undefined?__args[' + i + ']:' + (def ? expr(def, uf) : 'undefined') + ');';
          });
        }
        f += 'try{\n';
        if (st.retName) f += '  var __rv;\n';
        var prevRetName = curRetName;
        curRetName = st.retName || null;   // тур 29: stop внутри функции → return __rv
        var body = block(st.body, uf, ind + 1);
        curRetName = prevRetName;
        if (st.retName) body = body.split('S[' + IDE.utils.jsStr(st.retName) + ']=').join('__rv=');
        f += body;
        if (st.retName) f += pad + '  return __rv;\n';
        /* тур 51 (аудит, агент A): рез-параметры должны пережить restore —
           restoreVarsM ВОССТАНАВЛИВАЕТ затенённый глобал из снапшота даже при
           keep, поэтому со 2-го вызова «S[d]=S[y]» копировал СТАРОЕ значение.
           Читаем рез-имена до restore, возвращаем после */
        var resFin = (resMap[st.name] || []).map(function (r) {
          return 'S[' + IDE.utils.jsStr(r.name) + ']=__rz' + r.i + ';';
        }).join('');
        var resCap = (resMap[st.name] || []).length
          ? (resMap[st.name].map(function (r) { return 'var __rz' + r.i + '=S[' + IDE.utils.jsStr(r.name) + '];'; }).join(''))
          : '';
        f += pad + '}finally{' + resCap + (mut ? '__restoreVarsM__(S,__sv,__keep);' : '__restoreVars__(S,__sv,__keep,0);') + resFin + '}});';
        /* тур 49: функция без циклов/рекурсии/ввода — синхронная (как p5.js):
           вырезаем async/await (legacyify не трогает строковые литералы) */
        if (fnSyncMap[st.name]) f = legacyify(f);
        return out + f;
      }
      case 'class': {
        out += hook();
        // Методы регистрируются в rt.classes; экземпляр — объект с __cls__.
        // Конструктор: S['Имя'] = async function(...){ self; await __init__(self, ...); return self; }
        var cls = st.name;
        var q0 = IDE.utils.jsStr;
        /* тур 43: цепочка наследования (extends) — от корня к классу;
           методы/поля родителя сливаются статически, потомок перекрывает */
        var chain = [];
        (function up(c2, guard) {
          if (!c2 || guard > 16) return;
          up(classMap[c2.extends], guard + 1);
          chain.push(c2);
        })(st, 0);
        // поля: сначала предка, потом свои (порядок Java)
        var adefs = '';
        chain.forEach(function (c3) {
          (c3.attrs || []).forEach(function (at) {
            adefs += 'self[' + q0(at.name) + ']=' + (at.value ? expr(at.value, uf) : '0') + ';';
          });
        });
        /* компиляция метода (в т.ч. для родителя — bodies уже переписаны
           его парсером: self.поля/self.методы) */
        var compileMethod = function (m, owner) {
          var f2 = '(async function(){var __args=arguments;';
          var names2 = m.params.map(function (p) { return typeof p === 'string' ? p : p.name; });
          var __mutM2 = (globalsStyle === 'all' || globalsStyle === 'locals');
          /* ─── тур 50: ЗАМЫКАНИЯ для методов (self — первый параметр) ─── */
          if (!hasNestedDecl(m.body)) {
            var clo2 = {}, cloPro2 = {};
            names2.forEach(function (n) { clo2[n] = 1; });
            var cand2 = {};
            if (globalsStyle === 'decl') {
              var gdM = {}; collectGlobalDecls(m.body, gdM);
              collectFrameNames(m.body, cand2);
              Object.keys(gdM).forEach(function (n) { delete cand2[n]; });
            } else {
              collectLocalDecls(m.body, cand2);
            }
            var frD2 = [], frA2 = [];
            Object.keys(cand2).forEach(function (n) {
              if (names2.indexOf(n) >= 0) return;
              if (firstOccurrenceWrite(m.body, n)) { clo2[n] = 1; return; }
              if (gNames[n]) { clo2[n] = 1; cloPro2[n] = 1; return; }
              frD2.push(n);
            });
            if (globalsStyle !== 'decl') {
              var asgM2 = {}; collectFrameNames(m.body, asgM2);
              Object.keys(asgM2).forEach(function (n) {
                if (!clo2[n] && frD2.indexOf(n) < 0 && names2.indexOf(n) < 0) frA2.push(n);
              });
            }
            var qM = IDE.utils.jsStr;
            var fM = '(async function(' + names2.join(',') + '){var __args=arguments;';
            var cloVarsM = Object.keys(clo2).filter(function (n) { return names2.indexOf(n) < 0; });
            if (cloVarsM.length) fM += 'var ' + cloVarsM.join(',') + ';';   /* strict mode: объявить до записи */
            if (m.params.some(function (pp) { return typeof pp === 'object' && pp.def; })) {
              fM += 'var __tk=__rt__.stmt(' + (m.line || owner.line || 0) + ');if(__tk)await __tk;';
              names2.forEach(function (n, i) {
                var defM = (typeof m.params[i] === 'object') ? m.params[i].def : null;
                if (defM) fM += n + '=(__args[' + i + ']!==undefined?__args[' + i + ']:' + expr(defM, uf) + ');';
              });
            }
            Object.keys(cloPro2).forEach(function (n) {
              fM += n + '=' + qM(n) + ' in S?S[' + qM(n) + ']:undefined;';   /* унаследовать значение глобала */
            });
            var frM = frD2.length > 0 || frA2.length > 0;
            if (frM) {
              fM += 'var __sv=__saveVarsM__(S,' + hoistConst('[' + frD2.map(function (n) { return qM(n); }).join(',') + ']')
                + ',' + hoistConst('[' + frA2.map(function (n) { return qM(n); }).join(',') + ']') + ');var __keep=' + hoistConst('[]') + ';';
            }
            if (frM) fM += 'try{\n';
            var prevLocM = curLocals; curLocals = clo2;
            fM += block(m.body, uf, 1);
            curLocals = prevLocM;
            if (frM) fM += '  }finally{__restoreVarsM__(S,__sv,__keep);}';
            fM += '})';
            if (mSyncMap[m.name]) fM = legacyify(fM);
            return fM;
          }
          var locSet2 = {}; collectLocalDecls(m.body, locSet2);
          var asgSet2 = {};
          if (__mutM2) collectFrameNames(m.body, asgSet2);   /* тур 48: kill-list только для mutate-стиля */
          var locNames2 = Object.keys(locSet2).filter(function (n) { return names2.indexOf(n) < 0; });
          var asgNames2 = Object.keys(asgSet2).filter(function (n) { return names2.indexOf(n) < 0 && !locSet2[n]; });
          var __mutM = (globalsStyle === 'all' || globalsStyle === 'locals');
          var dSrc2 = '[' + names2.map(function (n) { return IDE.utils.jsStr(n); }).join(',')
            + (locNames2.length ? (names2.length ? ',' : '') + locNames2.map(function (n) { return IDE.utils.jsStr(n); }).join(',') : '') + ']';
          var dRef2 = hoistConst(dSrc2);
          if (__mutM) {
            f2 += 'var __sv=__saveVarsM__(S,' + dRef2 + ','
              + hoistConst('[' + asgNames2.map(function (n) { return IDE.utils.jsStr(n); }).join(',') + ']') + ');';
          } else {
            f2 += 'var __sv=__saveVars__(S,' + dRef2 + ');';
          }
          var keep2 = keepList(m.body);
          if (keep2.charAt(0) === '[') keep2 = hoistConst(keep2);   /* тур 49: keep — константа программы */
          f2 += 'var __keep=' + keep2 + ';';
          f2 += 'var __mut=' + (globalsStyle === 'all' || globalsStyle === 'locals' ? '1' : '0') + ';';
          if (m.params.some(function (pp) { return typeof pp === 'object' && pp.def; }))
            f2 += 'var __tk=__rt__.stmt(' + (m.line || owner.line || 0) + ');if(__tk)await __tk;';
          names2.forEach(function (n, i) {
            var def2 = (typeof m.params[i] === 'object') ? m.params[i].def : null;
            f2 += 'S[' + IDE.utils.jsStr(n) + ']=(__args[' + i + ']!==undefined?__args[' + i + ']:' + (def2 ? expr(def2, uf) : 'undefined') + ');';
          });
          f2 += 'try{\n' + block(m.body, uf, 1) + '  }finally{if(__mut)__restoreVarsM__(S,__sv,__keep);else __restoreVars__(S,__sv,__keep,0);}})';
          if (mSyncMap[m.name]) f2 = legacyify(f2);   /* тур 49: синхронный метод */
          return f2;
        };
        var mdefs = [];
        var seen = {};
        var prevSuperCls = curSuperCls;
        curSuperCls = chain.length > 1 ? chain[chain.length - 2].name : null;   /* тур 64 */
        chain.forEach(function (c3) {
          (c3.methods || []).forEach(function (m) {
            mdefs.push(IDE.utils.jsStr(m.name) + ':' + compileMethod(m, c3));
            seen[m.name] = 1;
          });
        });
        /* тур 43: конструктор родителя доступен потомку как __super__
           (java: явный/неявный super() БЕЗ аргументов — до собственного тела) */
        /* тур 63: неявный super() — ТОЛЬКО java-диалект. В python потомок со
           своим __init__ не зовёт родительский автоматически (иначе Ball.__init__
           выполнялся бы ДВАЖДЫ: раз неявно без аргументов, раз явно из тела);
           потомок БЕЗ __init__ наследует конструктор предка С аргументами —
           mdefs по цепочке уже кладёт __init__ предка в таблицу класса */
        var isPy = !!st.py;
        /* тур 64: ЯВНЫЙ super(args) в собственном __init__ ЗАМЕНЯЕТ неявный вызов
           родителя (java-семантика: super(x,y) вместо супер()-без-аргументов) */
        var explicitSuper = (function hasSup(ns) {
          return (ns || []).some(function (s4) {
            if (!s4 || typeof s4 !== 'object') return false;
            if (s4.k === 'super') return true;
            if (s4.k === 'seq') return hasSup(s4.list);
            return ['body', 'then', 'else'].some(function (k4) { return s4[k4] && typeof s4[k4] === 'object' && hasSup(Array.isArray(s4[k4]) ? s4[k4] : [s4[k4]]); });
          });
        })(((st.methods || []).filter(function (m) { return m.name === '__init__'; })[0] || {}).body);
        var parentHasInit = !isPy && !explicitSuper && chain.length > 1 && (chain[chain.length - 2].methods || []).some(function (m) { return m.name === '__init__'; });
        var superInit = '';
        if (parentHasInit) {
          var pm = null;
          (chain[chain.length - 2].methods || []).forEach(function (m) { if (m.name === '__init__') pm = m; });
          superInit = '__super__:' + compileMethod(pm, chain[chain.length - 2]) + ',';
        }
        var q = IDE.utils.jsStr;
        var ctorSrc =
          pad + 'S[' + q(cls) + ']=(async function(){var self={__cls__:' + q(cls) + '};var __m=__rt__.classes[' + q(cls) + '];var __a=Array.prototype.slice.call(arguments);' + adefs + '\n' +
          pad + '  if(__m[\'__super__\']) await __m[\'__super__\'].apply(null,[self]);\n' +
          pad + '  if(__m[\'__init__\']) await __m[\'__init__\'].apply(null,[self].concat(__a));\n' +
          pad + '  return self;});\n' +
          /* тур 63: метка класса на конструкторе — рантайм узнаёт «ИмяКласса.метод»
             (python-идиома Ball.__init__(self, x)) и statics читаются с той же функции */
          pad + 'try{S[' + q(cls) + '].__mcCls=' + q(cls) + ';}catch(e){}\n';
        /* тур 49: безопасный конструктор — синхронный (new ×16000 в setup без микрозадач) */
        if (ctorSyncAll) ctorSrc = legacyify(ctorSrc);
        /* тур 52 (жалоба: ООП-скетч Bouncy Bubbles): переменные класса обязаны
           читаться через ИмяКласса.поле (Ball.Spring, Main.counter) — раньше поле
           существовало только на ЭКЗЕМПЛЯРАХ (adefs), чтение с класса давало
           undefined/None → вся физика скетча превращалась в NaN. Кладём поля
           и на конструктор (статически, при регистрации класса) */
        var statics = '';
        chain.forEach(function (c3) {
          (c3.attrs || []).forEach(function (at) {
            statics += pad + 'S[' + q(cls) + '][' + q0(at.name) + ']=' + (at.value ? expr(at.value, uf) : '0') + ';\n';
          });
        });
        curSuperCls = prevSuperCls;   /* тур 64: область действия — только этот класс */
        return out +
          pad + '__rt__.classes[' + q(cls) + ']={' + superInit + mdefs.join(',') + '};\n' + ctorSrc + statics;
      }
      case 'return':
        return hook() + pad + 'return ' + (st.value ? expr(st.value, uf) : 'null') + ';';
      case 'break': return hook() + pad + 'break;';
      case 'continue': return hook() + pad + 'continue;';
      case 'stop':
        /* тур 29: Exit/выход внутри функции, возвращающей значение (pascal: f := …; Exit;
           кумир: знач := …; выход) — обязан вернуть накопленное __rv, а не undefined
           (раньше факториал с ранним выходом давал NaN/null) */
        return hook() + pad + (curRetName ? 'return __rv;' : 'return;');
      case 'super':
        /* тур 64: явный super(args) в java-конструкторе — __init__ предка
           с аргументами. Класс-приёмник (тур 63): S[предок].__mcCls, self —
           первый аргумент. Питон-диалект сюда не попадает (isPy-гейт) */
        return hook() + pad + 'await __method__(S[' + IDE.utils.jsStr(curSuperCls || '') + '],"__init__",[self' +
          (st.args || []).map(function (a2) { return ',' + expr(a2, uf); }).join('') + ']);';
      case 'globaldecl': return ''; // учтено в keep-списке функции
      case 'del':
        /* тур 58: del a[i] / del d[«ключ»] — единый оператор всех языков */
        if (st.target && st.target.k === 'index')
          return hook() + pad + '__delitem__(' + expr(st.target.obj, uf) + ',' + expr(st.target.i, uf) + ');';
        return pad + '/* unsupported: del */';
      case 'propassign':
        return hook() + pad + '(' + expr(st.obj, uf) + ')[' + IDE.utils.jsStr(st.prop) + ']=' +
          combine({ '+=': '+', '-=': '-', '*=': '*' }[st.op] || '+',
            '(' + expr(st.obj, uf) + ')[' + IDE.utils.jsStr(st.prop) + ']', st.value, uf, st.op) + ';';
      case 'seq':
        return st.list.map(function (s2) { return stmt(s2, uf, ind); }).join('\n');
      case 'comment': return pad + '/* ' + String(st.text || '').replace(/\*\//g, '* /') + ' */';
    }
    return pad + '/* unsupported: ' + st.k + ' */';
  }
  function exprTarget(st) { return nameRef(st.name); }
  /** Код контейнера для записи в a[i][j]…: var → S["a"], index → __index__(контейнер, i) */
  function placeExpr(x, uf) {
    if (x.k === 'var') return nameRef(x.name);
    if (x.k === 'index') return '__index__(' + placeExpr(x.obj, uf) + ',' + expr(x.i, uf) + ')';
    if (x.k === 'mget') return '(' + expr(x.obj, uf) + ')[' + IDE.utils.jsStr(x.name) + ']';
    return expr(x, uf);
  }
  /** Полное присваивание как ВЫРАЖЕНИЕ (для шага цикла for): S["x"]=… или __setitem__(…) */
  function assignCode(st, uf) {
    if (st.index !== undefined && st.index !== null) {
      var curI = '__index__(' + nameRef(st.name) + ',' + expr(st.index, uf) + ')';
      return '__setitem__(' + nameRef(st.name) + ',' + expr(st.index, uf) + ',' + combine({ '+=': '+', '-=': '-', '*=': '*' }[st.op] || '+', curI, st.value, uf, st.op) + ')';
    }
    return nameRef(st.name) + '=' + combine({ '+=': '+', '-=': '-', '*=': '*' }[st.op] || '+', nameRef(st.name), st.value, uf, st.op);
  }
  function combine(opSym, cur, value, uf, rawOp) {
    if (rawOp === '=') return expr(value, uf);
    if (rawOp === '/=') return '__div__(' + cur + ',' + expr(value, uf) + ')';
    if (rawOp === '//=') return '__floordiv__(' + cur + ',' + expr(value, uf) + ')';
    if (rawOp === '%=') return '__mod__(' + cur + ',' + expr(value, uf) + ')';
    if (rawOp === '**=') return '__pow__(' + cur + ',' + expr(value, uf) + ')';
    return '(' + cur + opSym + expr(value, uf) + ')';
  }
  function combineExpr(st, uf) {
    var cur = st.index !== undefined && st.index !== null
      ? '__index__(S[' + IDE.utils.jsStr(st.name) + '],' + expr(st.index, uf) + ')'
      : 'S[' + IDE.utils.jsStr(st.name) + ']';
    return combine({ '+=': '+', '-=': '-', '*=': '*' }[st.op] || '+', cur, st.value, uf, st.op);
  }
  function block(stmts, uf, ind) {
    var out = '';
    stmts.forEach(function (st) { out += stmt(st, uf, ind) + '\n'; });
    if (!stmts.length) out += new Array(ind + 1).join('  ') + 'var __tk=__rt__.stmt(0);if(__tk)await __tk;\n';
    return out;
  }

  /* ---------- Компиляция программы ---------- */
  IDE.codegen = {
    RESERVED: RESERVED,
    expr: expr, stmt: stmt,
    /** AST → строка JS (для отладки/показа) */
    generate: function (ast) {
      tmpN = 0;
      hoistArr = []; hoistN = 0;
      fnSyncMap = {}; mSyncMap = {}; ctorSyncAll = false;
      gNames = {}; collectGlobalNames(ast.body);   /* тур 50: статические глобалы программы */
      userNames = {}; collectUserNames(ast.body, userNames);   /* тур 51: пользовательские имена затеняют API (ci-языки) */
      if (!ciMode) { /* для не-ci пользовательские имена и так в S — карта не нужна, чистим чтобы не мешала */ }
      analyzeSync(ast.body, (function () { var u = {}; collectFuncs(ast.body, u); return u; })());   /* тур 49: карта синхронных функций ДО эмиссии */
      var uf = {};
      resMap = {};
      collectRes(ast.body);
      collectFuncs(ast.body, uf);
      globalsStyle = ast.globalsStyle || 'all'; // 'all' — C/Pascal/КуМИР/JS; 'decl' — python global
      /* тур 43: карта классов программы — для наследования (extends):
         методы/поля родителя сливаются в класс-потомок СТАТИЧЕСКИ,
         порядок объявления классов в исходнике не важен */
      classMap = {};
      (function scanCls(b) {
        (b || []).forEach(function (st) {
          if (!st || typeof st !== 'object') return;
          if (st.k === 'class' && st.name) classMap[st.name] = st;
          if (st.k === 'seq') scanCls(st.list);
        });
      })(ast.body);
      return block(ast.body, uf, 0);
    },
    /** AST → исполняемая async-функция. Возвращает {fn, names, values, src} */
    compile: function (ast, opts) {
      var api = IDE.rt.makeAPI();
      boundNames = {};
      Object.keys(api).forEach(function (n) { boundNames[n] = 1; });
      /* служебные имена фабрики (см. binds ниже) — тоже легальны в вызовах */
      ['__print__', '__printfmt__', '__input__', '__method__', '__len__', '__index__',
       '__setitem__', '__iter__', '__div__', '__floordiv__', '__mod__', '__pow__',
       '__num__', '__str__', '__in__', '__saveVars__', '__restoreVars__', '__saveVarsM__', '__restoreVarsM__', 'console'
      ].forEach(function (n) { boundNames[n] = 1; });
      ciMode = !!(ast && ast.ci);
      canonMap = {};
      Object.keys(api).forEach(function (n) { canonMap[n.toLowerCase()] = n; });
      liveCanon = {};
      (IDE.rt.LIVE_NAMES || []).forEach(function (n) { liveCanon[n.toLowerCase()] = n; });
      var src = this.generate(ast);
      if (hoistArr.length) src = hoistArr.join('') + src;   /* тур 49: константы кадра — в начало программы */
      var R = IDE.rt;
      var binds = [];
      Object.keys(api).forEach(function (n) { binds.push([n, api[n]]); });
      binds = binds.concat([
        ['__print__', function (items, sep, nl) { R.print(items, { sep: sep, nl: nl, profile: R.current ? R.current.profile : 'js' }); }],
        ['__printfmt__', function (fmt, args) { R.printfmt(fmt, args, R.current ? R.current.profile : 'js'); }],
        ['__input__', R.input],
        ['__method__', R.method],
        ['__len__', R.len],
        ['__index__', R.index],
        ['__setitem__', R.setitem],
        ['__delitem__', R.delitem],   /* тур 58: del a[i] */
        ['__iter__', R.iterable],
        ['__div__', R.div], ['__floordiv__', R.floordiv], ['__mod__', R.mod], ['__pow__', R.pow],
        ['__num__', R.num], ['__str__', R.str], ['__in__', R.inOp],
        ['__saveVars__', R.saveVars], ['__restoreVars__', R.restoreVars],
        ['__saveVarsM__', R.saveVarsM], ['__restoreVarsM__', R.restoreVarsM],
        ['console', { log: function () { R.print(Array.prototype.slice.call(arguments), { profile: R.current ? R.current.profile : 'js' }); } }]
      ]);
      /* тур 31 (аудит №1): затеняем опасные глобалы параметрами-undefined —
         прямые обращения window/fetch/document/… из программы больше не работают */
      /* eval не затеняем (strict mode запрещает такое имя параметра) — но вызов
         eval(...) блокируется проверкой неизвестных имён выше */
      var SHADOW = ['window', 'document', 'fetch', 'location', 'Function',
        'globalThis', 'self', 'top', 'parent', 'frames', 'XMLHttpRequest',
        'localStorage', 'sessionStorage', 'navigator', 'alert', 'confirm',
        'open', 'close', 'postMessage', 'history', 'requestAnimationFrame', 'setTimeout', 'setInterval'];
      var have = {};
      binds.forEach(function (b) { have[b[0]] = 1; });
      SHADOW.forEach(function (n) { if (!have[n]) binds.push([n, undefined]); });
      var names = binds.map(function (b) { return b[0]; });
      var values = binds.map(function (b) { return b[1]; });
      // Режим совместимости (старые браузеры без async/await):
      // вырезаем ключевые слова async/await вне строковых литералов —
      // все функции становятся синхронными, input() через window.prompt.
      var legacy = (opts && opts.legacy) ||
        (g.IDE && g.IDE.app && g.IDE.app.state && g.IDE.app.state.legacy);
      /* тур 49 (предложение 1, «как p5.js»): программа БЕЗ ввода/ожидания не
         нуждается в async вовсе — каждый await стоил микротаск+промис, а их
         ~30 тысяч на кадр esfera. Синхронный конвейер (тот же legacyify, что
         и для старых браузеров) даёт обычные функции, как в p5.js; выход —
         ES5, т.е. работает ВЕЗДЕ. rt получает noPromise: стоп Esc брошен
         синхронно из __rt__.stmt. Есть input/await/delay/sleep — остаёмся
         на async-конвейере (delay ждёт, input — через панель). */
      function astNeedsAsync(a) {
        var found = false;
        (function walk(x) {
          if (found || !x || typeof x !== 'object') return;
          if (Array.isArray(x)) { for (var i = 0; i < x.length; i++) walk(x[i]); return; }
          if (x.k === 'input' || x.k === 'inputexpr' || x.k === 'await') { found = true; return; }
          if (x.k === 'call' && typeof x.name === 'string' &&
              (x.name.toLowerCase() === 'delay' || x.name.toLowerCase() === 'sleep')) { found = true; return; }
          Object.keys(x).forEach(function (key) {
            if (key === 'line' || key === 'col') return;
            walk(x[key]);
          });
        })(a && a.body ? a.body : a);
        return found;
      }
      /* тур 49 (гибрид): целиком синхронная сборка — только legacy-браузеры;
         в обычном режиме синхронны ОТДЕЛЬНЫЕ функции без циклов (analyzeSync) */
      var useSync = legacy;
      var srcOut = src, header = 'return (async function(){\n', footer = '\n});';
      if (useSync) {
        srcOut = legacyify(src);
        header = 'return (function(){\n'; footer = '\n});';
      }
      var factory = new Function('S', '__rt__', names.join(','),
        '"use strict"; ' + header + srcOut + footer);
      return { factory: factory, names: names, values: values, src: srcOut, legacy: !!legacy, sync: useSync };
    }
  };
})();
