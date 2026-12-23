/* =====================================================================
   AGENT 3: Транслятор между языками (общее AST → исходник любого языка).
   Подход AST-based: логика сохраняется, комментарии переносятся,
   переменные «поднимаются» в объявления для Pascal/C/Java/КуМИР.
   Неподдерживаемые конструкции дают понятную ошибку (fallback).
   ===================================================================== */
(function () {
  'use strict';
  var g = (typeof window !== 'undefined') ? window : globalThis;
  var FORVAR_ITV_N = 0;   // тур 31: счётчик скрытых счётчиков __itvN (десугар for range)
  var IDE = g.IDE;
  var err = IDE.tk.err;

  /* ---------- вспомогательное: типы переменных по использованию ---------- */
  function collectVars(stmts, out, inFunc) {
    out = out || { strs: {}, floats: {}, names: {} };
    stmts.forEach(function (st) {
      if (!st) return;
      var targets = [];
      function note(name, valExpr) {
        if (!name || name === 'знач') return;
        out.names[name] = 1;
        if (valExpr) guessType(valExpr, name);
      }
      function guessType(e, name) {
        if (!e || typeof e !== 'object') return;
        if (e.k === 'str') out.strs[name] = 1;
        if (e.k === 'num' && e.float) out.floats[name] = 1;
        if (e.k === 'inputexpr') out.strs[name] = 1;
        ['l', 'r', 'e', 'a', 'b', 'c', 'i'].forEach(function (k) { if (e[k]) guessType(e[k], name); });
        if (e.items) e.items.forEach(function (x) { guessType(x, name); });
        if (e.k === 'bin' && e.op === '/') out.floats[name] = 1;
      }
      switch (st.k) {
        case 'var': note(st.name, st.value); break;
        case 'assign': note(st.name, st.value); break;
        case '__listinit': (st.items || []).forEach(function (x) { note(st.name, x); }); break;   // тур 28
        case 'input': st.targets.forEach(function (t) { note(t, null); }); break;
        case 'forrange': case 'forin':
          note(st.name, st.from || { k: 'num', v: 0 });
          if (st.body) collectVars(st.body, out, inFunc);
          break;
        case 'func':
          if (!inFunc) {
            st.params.forEach(function (p) { out.names[typeof p === 'string' ? p : p.name] = 1; });
            collectVars(st.body, { strs: out.strs, floats: out.floats, names: out.names, localOf: st.name }, true);
          }
          break;
        case 'seq': collectVars(st.list, out, inFunc); break;
        case 'if': collectVars(st.then, out, inFunc); if (st.else) collectVars(st.else, out, inFunc);
          st.elifs.forEach(function (el) { collectVars(el.body, out, inFunc); }); break;
        case 'while': case 'dowhile': collectVars(st.body, out, inFunc); break;
        case 'for': collectVars([st.init], out, inFunc); collectVars(st.body, out, inFunc); break;
      }
    });
    return out;
  }

  /* ---------- генератор общего каркаса ---------- */
  function makeGen(id) {
    var G = {
      id: id, ind: '    ', comment: '//', nlStmt: true, declsAtTop: false,
      ops: {},                      // канонический оператор → целевой
      wordOps: { '&&': ' and ', '||': ' or ', '!': 'not ' },
      inOp: null, notIn: null, // ' in ' строки для python
      t: function (n) { return n; } // трансляция имён функций
    };
    /* тур 52: форматирование printf в переводах — как в прямом режиме.
       Раньше терялись %d-усечение (3.5 печаталось как «3.5»), точность
       %.Nf и ширина %5d/%05d — прямой запуск и перевод расходились */
    G.numToStr = function (a, conv, spec) {
      spec = String(spec || '');
      var w = 0, zeroPad = false, pr = -1;
      var mz = /^0(\d+)/.exec(spec), mw = /^(\d+)/.exec(spec), mp = /\.(\d+)/.exec(spec);
      if (mz) { w = +mz[1]; zeroPad = true; } else if (mw) w = +mw[1];
      if (mp) pr = +mp[1];
      var core;
      if (conv === 'd' || conv === 'i') core = 'int(' + a + ')';        // усечение к нулю
      else if (conv === 'f') core = '__fix(' + a + ', ' + (pr >= 0 ? pr : 6) + ')';   // %f — 6 знаков по умолчанию
      else core = 'str(' + a + ')';
      if (w > 0) core = '__pad(' + core + ', ' + w + ', ' + G.str(zeroPad ? '0' : ' ') + ')';
      return core;
    };
    G.expr = function (e, prec) {
      prec = prec || 0;
      if (!e) return '0';
      var s;
      switch (e.k) {
        case 'num': s = String(e.v); if (G.id === 'pascal' && e.float && s.indexOf('.') < 0) s += '.0'; break;
        case 'str': s = G.str(e.v); break;
        case 'bool': s = G.bool(!!e.v); break;
        case 'null': s = G.nullLit(); break;
        case 'var': s = e.name; break;
        case 'list': s = G.list(e.items.map(function (x) { return G.expr(x); })); break;
        case 'bin': {
          var op = G.ops[e.op] || e.op;
          if (G.wordOps[e.op]) op = G.wordOps[e.op];
          if (e.op === '**') { s = G.power(G.expr(e.l), G.expr(e.r)); break; }
          // тур 29: целочисленное деление. Дефолт «//» годится только для python;
          // в C/JS/1С «//» — комментарий, сгенерированный код не парсился
          if (e.op === '//') {
            s = (G.intdiv || function (l2, r2) { return '(' + l2 + ') // (' + r2 + ')'; })(G.expr(e.l), G.expr(e.r));
            break;
          }
          /* тур 51: % источника с floor-семантикой (python) → самодостаточная
             формула математического остатка (знак делителя; верна для целых и
             дробных, любых знаков) — раньше python -7 % 2 переводился в -1.
             Все цели кроме python — усекающий остаток (C/JS/Java/1С %, pascal/
             КуМИР mod — как FPC/КуМир, знак делимого); python-цель нативна.
             Формула через op цели: «%» либо « mod » */
          if (e.op === '%' && G.srcFloorMod && G.id !== 'python') {
            var ml = G.expr(e.l), mr = G.expr(e.r);
            s = '(((' + ml + ') ' + op + ' (' + mr + ')) + (' + mr + ')) ' + op + ' (' + mr + ')';
            break;
          }
          if (e.op === 'in' || e.op === 'notin') {
            if (!G.inOp) throwTrans('оператор in', G.id === 'c' ? 'C' : G.id);
            s = G.expr(e.l) + (e.op === 'notin' ? G.notIn : G.inOp) + G.expr(e.r); break;
          }
          /* тур 48 (python→js: «marks = [0]*5» превращалось в 0 — умножение
             массива на число в JS даёт NaN-подобный мусор): повторение списка
             [a, b] * N через хук генератора (JS — разворот литерала) */
          if (e.op === '*' && G.mulRep && e.l.k === 'list' && e.r.k === 'num') {
            s = G.mulRep(e.l, e.r);
            break;
          }
          var myPrec = binPrec(e.op), lPrec = (e.l.k === 'bin') ? binPrec(e.l.op) : 99, rPrec = (e.r.k === 'bin') ? binPrec(e.r.op) : 99;
          /* тур 29: pascal-ветка — and/or мультипликативны, сравнения обязаны быть
             в скобках (G.exprParens определён только в GenPascal) */
          if (G.exprParens && (e.op === '&&' || e.op === '||')) {
            s = G.exprParens(e.l) + op + G.exprParens(e.r);
            break;
          }
          var l = G.expr(e.l), r = G.expr(e.r);
          if (lPrec < myPrec) l = '(' + l + ')';
          if (rPrec <= myPrec && e.op !== '+' ) r = '(' + r + ')'; // правосторонние скобки
          if (e.op === '+' ) { if (rPrec < myPrec) r = '(' + r + ')'; }
          s = l + op + r;
          break;
        }
        case 'un': {
          if (e.op === '!') {
            /* тур 38 (реальный скетч вскрыл): wordOps['!'] задан только у словных
               целей (python/pascal/кумир/1С); c-style (js/c/java) получали
               undefined + expr → «undefinedhypot(x, y)<r» — теперь «!(…)» */
            var nwU = G.wordOps['!'];
            if (nwU) s = nwU + (G.exprParens ? G.exprParens(e.e) : G.expr(e.e, 4));   // тур 29: pascal — not (a = b)
            else s = '!(' + G.expr(e.e) + ')';
            break;
          }
          s = e.op + G.expr(e.e, 11);
          break;
        }
        case 'call': {
          /* тур 29: callHook — точечный перехват вызовов генератором
             (КуМИР: __slice с null-аргументами → 0/len(x)/1, т.к. null-литерал КуМИРа
             «0» превращал срез в БЕСКОНЕЧНЫЙ цикл с шагом 0) */
          var ch = G.callHook ? G.callHook(e) : null;
          if (ch !== null && ch !== undefined) { s = ch; break; }
          /* тур 51: рез-параметры КуМИР → JS. Значения копируются на уровне
             ОПЕРАТОРА (см. stmt 'expr'/'var'/'assign'); вызов внутри выражения
             честно отказываем — подмножество JS без объектных литералов и IIFE
             не может скопировать рез и вернуть значение одновременно */
          if (G.id === 'javascript' && G._resMap && G._resMap[e.name]) {
            if (G._resMap[e.name].some(function (r2) { return e.args[r2.i] && e.args[r2.i].k === 'var'; }))
              throwTrans('вызов функции с рез-параметром внутри выражения («' + e.name + '»)', 'JavaScript');
          }
          var cw = G.callWrap ? G.callWrap(G.t(e.name), e.args.map(function (a) { return G.expr(a); })) : null;
          s = cw || G.call(G.t(e.name), e.args.map(function (a) { return G.expr(a); }));
          break;
        }
        case 'method': {
          if (e.name === 'length' && !e.args.length) { s = G.len(G.expr(e.obj)); break; }
          /* тур 30: метод у массива-литерала (append/insert/pop/…) в типизированных
             целях (Pascal/C/Java/КуМИР): размер массива фиксирован. Раньше эмитилось
             «a.append(5)» — в Pascal код даже не парсился, в C/Java падал при
             выполнении. Честный отказ вместо молчаливой порчи. */
          if (G._arrDecls && e.obj && e.obj.k === 'var' && G._arrDecls[e.obj.name])
            throwTrans('метод «' + e.name + '» у массива «' + e.obj.name + '» — размер массива фиксирован',
              LANG_TITLE[G.id] || G.id);
          s = G.expr(e.obj) + G.dot + e.name + '(' + e.args.map(function (a) { return G.expr(a); }).join(', ') + ')';
          break;
        }
        case 'mget': s = G.expr(e.obj) + G.dot + e.name; break;
        case 'index': s = G.index(G.expr(e.obj), G.expr(e.i)); break;
        case 'ternary': s = G.ternary(G.expr(e.c), G.expr(e.a), G.expr(e.b)); break;
        case 'inputexpr': s = G.inputExpr(e.prompt); break;
        case 'new':   // тур 27: new Ball(10) — раньше терялся (default '0'); java добавит «new »
          s = (G.newPrefix || '') + e.typeName + '(' + (e.args || []).map(function (a) { return G.expr(a); }).join(', ') + ')';
          break;
        case 'objlit': s = '({' + e.props.map(function (p) { return p.key + ': ' + G.expr(p.val); }).join(', ') + '})'; break;
        default: s = '0';
      }
      return s;
    };
    G.block = function (stmts, ind, what) {
      return G.emitBlock(stmts, ind, what);
    };
    return G;
  }
  function binPrec(op) {
    return { '||': 1, '&&': 2, '==': 3, '!=': 3, '<': 3, '>': 3, '<=': 3, '>=': 3,
      '+': 9, '-': 9, '*': 10, '/': 10, '//': 10, '%': 10, '**': 12 }[op] || 9;
  }

  /* =====================================================================
     Канонизация имён API (тур 37, фикс по внешнему ревью)
     ===================================================================== */
  /* Pascal/КуМИР/1С — регистронезависимые языки: их парсеры нижнят регистр
     ВСЕХ идентификаторов. При переводе в регистрозависимые цели (java,
     javascript, c) «TextSize(32)» становилось «textsize(32)» и падало
     в рантайме «textsize is not defined». Таблица восстанавливает
     канонический camelCase API-функций и живых переменных (frameCount…).
     Единая для всех целей (python-цель использовала её и раньше). */
  var __apiCanon = null;
  function apiCanonTable() {
    if (!__apiCanon) {
      __apiCanon = {};
      var api = IDE.rt.makeAPI();
      for (var k in api) __apiCanon[String(k).toLowerCase()] = k;
      (IDE.rt.LIVE_NAMES || []).forEach(function (n2) { __apiCanon[String(n2).toLowerCase()] = n2; });
    }
    return __apiCanon;
  }

  /* =====================================================================
     Python-генератор
     ===================================================================== */
  function GenPython() {
    var G = makeGen('python');
    // Канонизация имён API: pascal/kumir/1с регистронезависимы (парсер нижнит регистр),
    // а python чувствителен к регистру → восстанавливаем camelCase (drawCircle, setBackground…)
    var apiCanon = null;
    function canonApi(n) {
      if (!apiCanon) apiCanon = apiCanonTable();
      return apiCanon[String(n).toLowerCase()] || n;
    }
    G.comment = '#';
    G.ops = { '==': ' == ', '!=': ' != ', '&&': ' and ', '||': ' or ' };
    G.wordOps = { '&&': ' and ', '||': ' or ', '!': 'not ' };
    G.inOp = ' in '; G.notIn = ' not in ';
    G.bool = function (b) { return b ? 'True' : 'False'; };
    G.nullLit = function () { return 'None'; };
    G.str = function (s) { return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n') + '"'; };
    G.list = function (items) { return '[' + items.join(', ') + ']'; };
    G.power = function (a, b) { return a + ' ** ' + b; };
    G.len = function (o) { return 'len(' + o + ')'; };
    G.call = function (n, args) {
      if (n === '__newarr') return '[0] * ' + args.join(', ');   // тур 28: таблица pascal/кумир → список
      if (n === '__dict__') {   // тур 29: Соответствие 1С → словарь-литерал python
        var pairs = (args[0] && args[0].k === 'list') ? args[0].items : [];
        var pp = [];
        for (var pi = 0; pi + 1 < pairs.length; pi += 2) pp.push(G.expr(pairs[pi]) + ': ' + G.expr(pairs[pi + 1]));
        return '{' + pp.join(', ') + '}';
      }
      return canonApi(n) + '(' + args.join(', ') + ')';
    };
    G.index = function (o, i) { return o + '[' + i + ']'; };
    G.ternary = function (c, a, b) { return '(' + a + ' if ' + c + ' else ' + b + ')'; };
    G.inputExpr = function (p) { return 'input(' + (p ? G.str(p) : '') + ')'; };
    G.dot = '.';
    var exprBase = G.expr;
    G.expr = function (e, prec) {
      if (e && e.k === 'var') return canonApi(e.name);
      /* тур 38: списочное включение — нативный python-синтаксис
         (прочие цели разворачивают в цикл, см. expandListComps) */
      if (e && e.k === 'listcomp')
        return '[' + G.expr(e.elt) + ' for ' + e.target + ' in ' + G.expr(e.iter) +
          (e.cond ? ' if ' + G.expr(e.cond) : '') + ']';
      return exprBase.call(G, e, prec);
    };
    G.emitBlock = function (stmts, ind) {
      var pad = new Array(ind + 1).join(G.ind);
      var out = '';
      stmts.forEach(function (st) { out += G.stmt(st, pad); });
      if (!stmts.length) out += pad + 'pass\n';
      return out;
    };
    G.stmt = function (st, pad) {
      var c = st.comment ? pad + '# ' + st.comment + '\n' : '';
      function S(s) { return c + pad + s + '\n'; }
      switch (st.k) {
        case 'var': case 'assign':
          if (st.k === 'var' && (st.value === undefined || st.value === null))
            return c; // объявление без инициализации: в целевом языке не требуется
          /* тур 48 (pascal/kumir → python печатали None): присваивание результата
             функции (f := … / знач := …) — это return, а не запись в переменную.
             Маркер pascal — СТРОКА-имя (стоит на каждом присваивании!): сверяем
             с именем текущей функции G._fn; маркер kumir «знач» — true */
          if (st.isFuncRet && st.op === '=' && !st.index &&
              (st.isFuncRet === true || (G._fn && st.isFuncRet === G._fn)))
            return S('return ' + G.expr(st.value));
          if (st.index !== undefined && st.index !== null)
            return S(st.name + '[' + G.expr(st.index) + '] ' + aug(st.op) + ' ' + G.expr(st.value));
          return S(st.name + ' ' + aug(st.op) + ' ' + G.expr(st.value));
        case 'propassign': return S(G.expr(st.obj) + '.' + st.prop + ' ' + aug(st.op) + ' ' + G.expr(st.value));
        case 'del': return S('del ' + G.expr(st.target));   /* тур 58 */
        case 'expr': return S(G.expr(st.e));
        case 'print': {
          var args = st.args.map(G.expr, G);
          var extra = '';
          if (st.opts && st.opts.sep === ' ' && args.length > 1) extra = ", sep=' '";
          if (st.opts && st.opts.sep === '' && args.length > 1) extra = ", sep=''";
          if (st.opts && st.opts.nl === false) extra += ", end=''";
          return S('print(' + args.join(', ') + extra + ')');
        }
        case 'printf': {
          // fmt + args → конкатенация; завершающий __nl проглатывается print
          var parts = splitFmt(st.fmt, st.args, G);
          var lastNl = parts.length && parts[parts.length - 1] && parts[parts.length - 1].k === '__nl';
          if (lastNl) parts = parts.slice(0, -1);
          var rawQ = parts.map(function (p) { return (p && p.k === '__nl') ? G.str('\n') : p; }).join(' + ');
          return S('print(' + rawQ + (lastNl ? '' : ", end=''") + ')');
        }
        case 'input': {
          var out = '';
          st.targets.forEach(function (t) {
            out += pad + t + ' = ' + (st.kind === 'num' ? 'int(input())' : 'input()') + '\n';
          });
          return c + out;
        }
        case 'if': {
          var s = c + pad + 'if ' + G.expr(st.cond) + ':\n' + G.emitBlock(st.then, indOf(pad) + 1);
          st.elifs.forEach(function (el) {
            s += pad + 'elif ' + G.expr(el.cond) + ':\n' + G.emitBlock(el.body, indOf(pad) + 1);
          });
          if (st.else && st.else.length) s += pad + 'else:\n' + G.emitBlock(st.else, indOf(pad) + 1);
          return s;
        }
        case 'while': return c + pad + 'while ' + G.expr(st.cond) + ':\n' + G.emitBlock(st.body, indOf(pad) + 1);
        case 'dowhile':
          return c + pad + 'while True:\n' +
            G.emitBlock(st.body, indOf(pad) + 1) +
            pad + '    if ' + (st.until ? '' : 'not ') + '(' + G.expr(st.cond) + '):\n' +
            pad + '        break\n';
        case 'for': {
          // C-стиль for → init + while (cond): body + update
          var out = c;
          if (st.init && st.init.k === 'assign') out += G.stmt(st.init, pad);
          var body2 = st.body.concat([st.update && st.update.k === 'assign' ? st.update : { k: 'expr', e: { k: 'num', v: 0 } }]);
          out += pad + 'while ' + G.expr(st.cond) + ':\n' + G.emitBlock(body2, indOf(pad) + 1);
          return out;
        }
        case 'forrange': {
          var rng = 'range(' + G.expr(st.from) + ', ' +
            (st.inclusive === false ? G.expr(st.to) : G.expr({ k: 'bin', op: '+', l: st.to, r: { k: 'num', v: 1 } })) +
            (st.step ? ', ' + G.expr(st.step) : '') + ')';
          return c + pad + 'for ' + st.name + ' in ' + rng + ':\n' + G.emitBlock(st.body, indOf(pad) + 1);
        }
        case 'forin': return c + pad + 'for ' + st.name + ' in ' + G.expr(st.list) + ':\n' + G.emitBlock(st.body, indOf(pad) + 1);
        case 'func': {
          var ps = st.params.map(function (p) { return typeof p === 'string' ? p : p.name + '=' + G.expr(p.def); });
          var fnSave = G._fn; G._fn = st.name;
          var body = G.emitBlock(st.body, indOf(pad) + 1);
          G._fn = fnSave;
          return c + pad + 'def ' + st.name + '(' + ps.join(', ') + '):\n' + body;
        }
        case 'return': return S('return' + (st.value ? ' ' + G.expr(st.value) : ''));
        case 'break': return S('break');
        case 'continue': return S('continue');
        case 'stop': return S('stop()');
        case 'super':
          /* тур 64: java «super(x, y)» → python «Родитель.__init__(self, x, y)» */
          return S((st.cls || 'object') + '.__init__(self' + (st.args || []).map(function (a4) { return ', ' + G.expr(a4); }).join('') + ')');
        case 'globaldecl':   /* тур 38: python — эмитим как есть */
          return S('global ' + st.names.join(', '));
        case 'seq': return st.list.map(function (s2) { return G.stmt(s2, pad); }).join('');
        case 'comment': return pad + '# ' + st.text + '\n';
        case 'class': {
          // ООП (тур 23): python-цель — поля класса как присваивания + методы
          var cbody = (st.attrs || []).concat(st.methods || []);
          if (!cbody.length) cbody = [{ k: 'comment', text: 'поля и методы класса' }];
          /* тур 54: java→python — extends возвращается в синтаксис python */
          return c + pad + 'class ' + st.name + (st.extends ? '(' + st.extends + ')' : '') + ':\n' + G.emitBlock(cbody, indOf(pad) + 1);
        }
      }
      return c + pad + 'pass  # ??? ' + st.k + '\n';
    };
    function indOf(pad) { return Math.round(pad.length / G.ind.length); }
    G.program = function (ast) {
      // top-level return (остаток main из C/Java) в python недопустим — пропускаем
      return ast.body.filter(function (st) { return st && st.k !== 'return'; })
        .map(function (st) { return G.stmt(st, ''); }).join('') + '\n';
    };
    return G;
  }
  function aug(op) {
    return (op === undefined || op === null || op === '=') ? '=' : op;
  }
  /** printf-формат "%d %s" + args → список выражений-строк для конкатенации */
  /** printf-формат → элементы: готовые строки-литералы, выражения и {k:'__nl'}.
   *  Реальный перенос строки (в т.ч. экранированный \\n) → маркер __nl,
   *  который каждый эмиттер печатает по-своему (endl / "\\n" / нс / writeln). */
  function splitFmt(fmt, args, G) {
    var parts = [], ai = 0, lit = '';
    function flush() {
      if (lit) { parts.push(G.str(lit)); lit = ''; }
    }
    for (var i = 0; i < fmt.length; i++) {
      var ch = fmt[i];
      if (ch === '%' && i + 1 < fmt.length) {
        /* тур 52: спецификация собирается ЦЕЛИКОМ до буквы-конвертера:
           «%05d» → spec='05', «%.2f» → spec='.2', «%5.2f» → '5.2'.
           Раньше первый символ после % съедался в conv: «%5d» теряло
           ширину, «%.2f» — точность */
        i++;
        while (i < fmt.length && /[-+ #]/.test(fmt[i])) i++;   /* флаги — игнорируем, как прямой режим */
        var spec = '';
        while (i < fmt.length && /[0-9]/.test(fmt[i])) { spec += fmt[i]; i++; }
        if (fmt[i] === '.') { spec += '.'; i++; while (i < fmt.length && /[0-9]/.test(fmt[i])) { spec += fmt[i]; i++; } }
        var conv = fmt[i] || '%';
        if (conv === '%') { lit += '%'; continue; }
        if (conv === 'n') { flush(); parts.push({ k: '__nl' }); continue; }   /* %n — перенос, без аргумента */
        if (!/[dfsc]/.test(conv)) { lit += conv; continue; }   /* неизвестный конвертер — литерально, без аргумента (как прямой режим) */
        flush();
        var a = G.expr(args[ai++]);
        parts.push(G.numToStr(a, conv, spec));
      } else if (ch === '\\' && i + 1 < fmt.length) {
        var nx = fmt[i + 1]; i++;
        if (nx === 'n') { flush(); parts.push({ k: '__nl' }); }
        else lit += nx === 't' ? '\t' : nx;
      } else if (ch === '\n') {
        flush(); parts.push({ k: '__nl' });
      } else lit += ch;
    }
    flush();
    if (!parts.length) parts.push(G.str(''));
    return parts;
  }



  /* =====================================================================
     Генераторы C-стиля (C, Java, JS) с фигурными скобками
     ===================================================================== */
  function GenCStyle(cfg) {
    var G = makeGen(cfg.id);
    G.comment = '//';
    G.ops = cfg.ops || {};
    G.wordOps = {}; // js/c/java: && || ! символами (не and/or/not)
    G.bool = function (b) { return cfg.boolWords ? (b ? 'true' : 'false') : (b ? 'true' : 'false'); };
    G.nullLit = function () { return cfg.nullLit || 'null'; };
    G.str = function (s) { return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n') + '"'; };
    G.list = function (items) { return cfg.listWrap ? cfg.listWrap(items) : '[' + items.join(', ') + ']'; };
    G.power = function (a, b) { return 'pow(' + a + ', ' + b + ')'; };
    G.intdiv = cfg.intDivWrap || function (l, r) { return 'Math.floor((' + l + ') / (' + r + '))'; };   // тур 29: js-ветка; тур 31: скобки; тур 51: Math.floor — код самодостаточен и вне IDE
    G.len = function (o) { return cfg.lenWrap ? cfg.lenWrap(o) : o + '.length'; };
    G.call = function (n, args) { return n + '(' + args.join(', ') + ')'; };
    G.index = function (o, i) { return o + '[' + i + ']'; };
    G.ternary = function (c, a, b) { return '(' + c + ' ? ' + a + ' : ' + b + ')'; };
    G.inputExpr = function (p) { return cfg.inputExpr(p, G); };
    G.dot = '.';
    G.emitBlock = function (stmts, ind) {
      var pad = new Array(ind + 1).join(G.ind), out = '';
      stmts.forEach(function (st) { out += G.stmt(st, pad); });
      if (!stmts.length) out += pad + ';\n';
      return out;
    };
    G.stmt = function (st, pad) {
      var c = st.comment ? pad + '// ' + st.comment + '\n' : '';
      function S(s) { return c + pad + s + '\n'; }
      var inner = pad + G.ind;
      switch (st.k) {
        case '__listinit':   // тур 28: заполнение массива (double a[N]; / double[] a = new double[N];)
          return (st.items || []).map(function (it, i2) {
            return c + pad + st.name + '[' + i2 + '] = ' + G.expr(it) + ';\n';
          }).join('');
        case 'var': case 'assign':
          if (st.k === 'var' && (st.value === undefined || st.value === null))
            return c; // объявление без инициализации: в целевом языке не требуется
          /* тур 64: java-ООП — первое присваивание «b = new Ball(…)» объявляем
             типизированно: «Ball b = new Ball(…)» (как ждёт java-парсер в ООП-режиме,
             раньше эмитилось динамическое «b = …») */
          if (cfg.id === 'java' && G._oopDecl && st.k === 'assign' && !st.index &&
              st.value && st.value.k === 'call' && G.classNames && G.classNames[st.value.name] &&
              !G._oopDecl[st.name]) {
            G._oopDecl[st.name] = 1;
            return S(st.value.name + ' ' + st.name + ' = new ' + st.value.name + '(' +
              (st.value.args || []).map(function (a3) { return G.expr(a3); }).join(', ') + ');');
          }
          /* тур 51: присваивание результата рез-функции (КуМИР → JS):
             x = f(a, b) → var b; var t = f(a, b); b = t[i+1]; x = t[0];
             var b; нужен: кумир-объявления не эмитятся в JS, а аргумент
             читается ДО копирования (0 как в КуМИР) */
          if (G.id === 'javascript' && st.value && st.value.k === 'call' && st.op === '=' && !st.index &&
              G._resMap && G._resMap[st.value.name] &&
              G._resMap[st.value.name].some(function (r6) { return st.value.args[r6.i] && st.value.args[r6.i].k === 'var'; })) {
            var rs6 = G._resMap[st.value.name];
            var t6 = '__res' + (G.__resN = (G.__resN || 0) + 1);
            var decl6 = '';
            rs6.forEach(function (r6d) {
              if (st.value.args[r6d.i] && st.value.args[r6d.i].k === 'var') decl6 += 'var ' + st.value.args[r6d.i].name + '; ';
            });
            var out6 = decl6 + 'var ' + t6 + ' = ' + G.call(G.t(st.value.name), st.value.args.map(function (a6) { return G.expr(a6); })) + ';';
            rs6.forEach(function (r6, k6) {
              if (st.value.args[r6.i] && st.value.args[r6.i].k === 'var')
                out6 += ' ' + st.value.args[r6.i].name + ' = ' + t6 + '[' + (k6 + 1) + '];';
            });
            out6 += ' ' + st.name + ' = ' + t6 + '[0];';
            return S(out6);
          }
          /* тур 48 (pascal/kumir → JS: «S.hypot is not a function»):
             присваивание результата функции — это return; раньше запись шла
             в глобальную переменную и ЗАТИРАЛА саму функцию. Маркер pascal —
             строка-имя на КАЖДОМ присваивании: сверяем с G._fn; kumir «знач» — true */
          if (st.isFuncRet && st.op === '=' && !st.index &&
              (st.isFuncRet === true || (G._fn && st.isFuncRet === G._fn))) {
            /* тур 51: js-функция с рез-параметрами — return-массив [знач, рез…] */
            if (G.id === 'javascript' && G._resCur && G._resCur.length)
              return S('return [' + G.expr(st.value) + G._resCur.map(function (n7) { return ', ' + n7; }).join('') + '];');
            return S('return ' + G.expr(st.value) + ';');
          }
          if (st.index !== undefined && st.index !== null)
            return S(st.name + '[' + G.expr(st.index) + '] ' + aug(st.op) + ' ' + G.expr(st.value) + ';');
          return S(st.name + ' ' + aug(st.op) + ' ' + G.expr(st.value) + ';');
        case 'propassign': return S(G.expr(st.obj) + '.' + st.prop + ' ' + aug(st.op) + ' ' + G.expr(st.value) + ';');
        case 'del':
          /* тур 58: JS — идиоматичный splice(i, 1) (настоящий JS, отрицательный
             индекс — с конца, как у del); java/c — диалект del a[i] */
          if (G.id === 'javascript')
            return S(G.expr(st.target.obj) + '.splice(' + G.expr(st.target.i) + ', 1);');
          return S('del ' + G.expr(st.target) + ';');
        case 'assignindex':
          if (G.id === 'pascal' || G.id === 'kumir')
            throwTrans('вложенная индексация (a[i][j])', G.id === 'pascal' ? 'Pascal' : 'КуМИР');
          return S(G.expr(st.place) + ' ' + aug(st.op) + ' ' + G.expr(st.value) + ';');
        case 'expr':
          /* тур 51: рез-параметры КуМИР → JS: вызов оператором разворачивается
             в tmp-массив с копированием рез-значений обратно */
          if (G.id === 'javascript' && st.e && st.e.k === 'call' && G._resMap && G._resMap[st.e.name] &&
              G._resMap[st.e.name].some(function (r5) { return st.e.args[r5.i] && st.e.args[r5.i].k === 'var'; })) {
            var rs5 = G._resMap[st.e.name];
            var t5 = '__res' + (G.__resN = (G.__resN || 0) + 1);
            /* объявления рез-аргументов: кумир-«цел b» не эмитится в JS, а
               аргумент читается ДО копирования — var b; даёт 0 как в КуМИР */
            var decl5 = '';
            rs5.forEach(function (r5d) {
              if (st.e.args[r5d.i] && st.e.args[r5d.i].k === 'var') decl5 += 'var ' + st.e.args[r5d.i].name + '; ';
            });
            var out5 = decl5 + 'var ' + t5 + ' = ' + G.call(G.t(st.e.name), st.e.args.map(function (a5) { return G.expr(a5); })) + ';';
            rs5.forEach(function (r5, k5) {
              if (st.e.args[r5.i] && st.e.args[r5.i].k === 'var')
                out5 += ' ' + st.e.args[r5.i].name + ' = ' + t5 + '[' + (k5 + 1) + '];';
            });
            return S(out5);
          }
          return S(G.expr(st.e) + ';');
        case 'print': {
          /* тур 30: вывод массива целиком в Java — println(массив) в реальном Java
             печатает хеш-код (а наш рантайм печатает «1,2,3», что НЕ совпадает
             с «[1, 2, 3]» у python) — честный отказ; Pascal/C сохранены:
             writeln(a) и cout<<a выводят элементы и в наших, и в родных ядрах */
          if (G.id === 'java' && G._arrDecls)
            st.args.forEach(function (a) {
              if (a && a.k === 'var' && G._arrDecls[a.name])
                throwTrans('вывод массива «' + a.name + '» целиком — выведите элементы в цикле по индексам', 'Java');
            });
          var items = [];
          var sepE = (st.opts && st.opts.sep !== undefined && st.opts.sep !== null) ? st.opts.sep : ' ';
          st.args.forEach(function (a, i) {
            if (i && sepE !== '') items.push({ k: 'str', v: sepE });
            /* тур 37: скобки только сложным выражениям (bin/unary — приоритет
               при конкатенации «+»), атомы (var/num/str/call/индекс) — чисто */
            items.push({ k: '__raw', raw: G.expr(a), needParen: !/^(num|str|var|call|mget|index|__lit)$/.test(a.k) });
          });
          if (!st.opts || st.opts.nl !== false) items.push({ k: '__nl' });
          return S(cfg.printStmt(items, G) + ';');
        }
        case 'printf': {
          var parts = splitFmt(st.fmt, st.args, G);
          var raw = parts.map(function (p) { return (p && p.k === '__nl') ? G.str('\n') : p; }).join(' + ');
          return S(cfg.printStmt([{ k: '__raw', raw: raw }], G) + ';');
        }
        case 'input': {
          var out2 = '';
          st.targets.forEach(function (t) {
            out2 += pad + cfg.inputStmt(t, st.kind, G) + '\n';
          });
          return c + out2;
        }
        case 'if': {
          var s = c + pad + 'if (' + G.expr(st.cond) + ') {\n' + G.emitBlock(st.then, indOf2(pad) + 1);
          st.elifs.forEach(function (el) {
            s += pad + '} else if (' + G.expr(el.cond) + ') {\n' + G.emitBlock(el.body, indOf2(pad) + 1);
          });
          // тур 28: пустой else не эмитим — «} else { ; }» давал при обратном переводе
          // синтаксически неверный python («else:» без тела)
          if (st.else && st.else.length) {
            s += pad + '} else {\n' + G.emitBlock(st.else, indOf2(pad) + 1);
          }
          s += pad + '}\n';
          return s;
        }
        case 'while': return c + pad + 'while (' + G.expr(st.cond) + ') {\n' + G.emitBlock(st.body, indOf2(pad) + 1) + pad + '}\n';
        case 'dowhile':
          return c + pad + 'do {\n' + G.emitBlock(st.body, indOf2(pad) + 1) + pad + '} while (' +
            (st.until ? '!(' : '(') + G.expr(st.cond) + '));\n';
        case 'for': {
          var ini = st.init && (st.init.k === 'assign' || st.init.k === 'var') ? st.init.name + ' = ' + G.expr(st.init.value) : '';
          var upd = st.update && st.update.k === 'assign' ? st.update.name + ' ' + aug(st.update.op) + ' ' + G.expr(st.update.value) : '';
          return c + pad + 'for (' + ini + '; ' + G.expr(st.cond) + '; ' + upd + ') {\n' +
            G.emitBlock(st.body, indOf2(pad) + 1) + pad + '}\n';
        }
        case 'forrange': {
          var ini2 = (st.__declVar ? st.__declVar + ' ' : '') + st.name + ' = ' + G.expr(st.from);
          /* тур 31, задание 8 (фаззинг): шаг-ЛИТЕРАЛ известного знака → прямое
             сравнение. Тернарная страховка «(step > 0) ? i < b : i > b» даже при
             литеральном шаге класть тернарник в каждый C/Java-перевод — повторный
             перевод java→кумир/1С честно отказывал («тернарный оператор»). */
          var stepE2 = st.step || { k: 'num', v: 1 };
          var ltS = st.inclusive === false ? '<' : '<=';
          var gtS = st.inclusive === false ? '>' : '>=';
          var cond2;
          var stepLit = (stepE2.k === 'num') ? Number(stepE2.v)
            : (stepE2.k === 'un' && stepE2.op === '-' && stepE2.e && stepE2.e.k === 'num') ? -Number(stepE2.e.v) : null;
          if (stepLit !== null && !isNaN(stepLit) && stepLit > 0)
            cond2 = st.name + ' ' + ltS + ' ' + G.expr(st.to);
          else if (stepLit !== null && !isNaN(stepLit) && stepLit < 0)
            cond2 = st.name + ' ' + gtS + ' ' + G.expr(st.to);
          else
            cond2 = '( ' + G.expr(stepE2) + ' > 0 ) ? ' + st.name + ' ' + ltS + ' ' + G.expr(st.to) +
              ' : ' + st.name + ' ' + gtS + ' ' + G.expr(st.to);
          var upd2 = st.name + ' += ' + G.expr(stepE2);
          var body = [{ k: 'assign', name: st.name, op: '=', value: st.value || { k: 'num', v: 0 } }].concat([]);
          return c + pad + 'for (' + ini2 + '; ' + cond2 + '; ' + upd2 + ') {\n' +
            G.emitBlock(st.body, indOf2(pad) + 1) + pad + '}\n';
        }
        case 'forin': {
          // имя счётчика согласовано и в заголовке, и в теле (не «__…»: renamer его не тронет,
          // а текст заголовка проходит мимо AST-переименований)
          G.itn = (G.itn || 0) + 1;
          var iv = 'it_' + G.itn;
          var pre = '';
          var iterObj = st.list;
          /* тур 38: итерируемое-ВЫЗОВ (range(N) из списочного включения) в js —
             вычисляем ОДИН раз (python-семантика; раньше — на каждой итерации) */
          if (cfg.id === 'javascript' && st.list && st.list.k === 'call') {
            var hv = '__iter' + G.itn;
            pre = pad + 'var ' + hv + ' = ' + G.expr(st.list) + ';\n';
            iterObj = { k: 'var', name: hv, line: st.line };
          }
          return pre + c + pad + 'for (' + cfg.intType + ' ' + iv + ' = 0; ' + iv + ' < ' + G.len(G.expr(iterObj)) + '; ' + iv + '++) {\n' +
            G.emitBlock([{ k: 'assign', name: st.name, op: '=', value: { k: 'index', obj: iterObj, i: { k: 'var', name: iv } } }]
              .concat(st.body), indOf2(pad) + 1) + pad + '}\n';
        }
        case 'func': {
          var fnSave2 = G._fn; G._fn = st.name;
          var resSave2 = G._resCur || null;
          if (G.id === 'javascript') {
            G._resCur = (st.params || []).filter(function (pp) { return pp && typeof pp === 'object' && pp.res; })
              .map(function (pp) { return pp.name; });
          }
          var body2 = G.emitBlock(st.body, indOf2(pad) + 1);
          /* тур 51: js-функция с рез-параметрами обязана вернуть массив и на
             пути «тело кончилось без явного return» — иначе undefined[i] */
          if (G.id === 'javascript' && G._resCur && G._resCur.length) {
            var hasRet2 = (st.body || []).some(function (b3) {
              return b3.k === 'return' || b3.isFuncRet;
            });
            if (!hasRet2)
              body2 += pad + G.ind + 'return [undefined' + G._resCur.map(function (n3) { return ', ' + n3; }).join('') + '];\n';
          }
          G._fn = fnSave2; G._resCur = resSave2;
          /* аудит спецификации (после v1.66): python-дефолт параметра в js-цели —
             пролог «if (u == null) u = 2;» (раньше def f(t, u=2) → function f(t, u),
             вызов f(1) давал NaN; == null ловит и undefined отсутствующего аргумента) */
          var defPro2 = '';
          if (G.id === 'javascript') {
            (st.params || []).forEach(function (pp) {
              if (pp && typeof pp === 'object' && pp.def)
                defPro2 += pad + G.ind + 'if (' + pp.name + ' == null) ' + pp.name + ' = ' + G.expr(pp.def) + ';\n';
            });
          }
          return c + pad + cfg.funcDecl(st, G) + ' {\n' + defPro2 + body2 + pad + '}\n';
        }
        case 'vardecl':   /* тур 37: java — «тип имя = значение;» (лаконичный Processing) */
          return S((st.decl || 'int') + ' ' + st.name + ' = ' + G.expr(st.value) + ';');
        case 'return': {
          /* тур 51: js-функция с рез-параметрами возвращает МАССИВ
             [значение, рез1, рез2…] — массивные литералы поддержаны в подмножестве */
          if (G.id === 'javascript' && G._resCur && G._resCur.length)
            return S('return [' + (st.value ? G.expr(st.value) : 'undefined') +
              G._resCur.map(function (n4) { return ', ' + n4; }).join('') + '];');
          return S('return' + (st.value ? ' ' + G.expr(st.value) : '') + ';');
        }
        case 'break': return S('break;');
        case 'continue': return S('continue;');
        case 'globaldecl': return c;   /* тур 38: цель и так глобальна — пропуск */
        case 'stop': return S(cfg.stopStmt);
        case 'super':   /* тур 64: явный вызов конструктора предка (java-ООП) */
          return S('super(' + (st.args || []).map(function (a4) { return G.expr(a4); }).join(', ') + ');');
        case 'seq': return st.list.map(function (s2) { return G.stmt(s2, pad); }).join('');
        case 'comment': return pad + '// ' + st.text + '\n';
      }
      return c + pad + '; // ??? ' + st.k + '\n';
    };
    function indOf2(pad) { return Math.round(pad.length / G.ind.length); }
    G.program = function (ast) {
      return cfg.program(ast, G);
    };
    return G;
  }

  var GenC = function () {
    var G = GenCStyle({
      id: 'c', intType: 'int', boolWords: true, nullLit: 'NULL', stopStmt: 'return 0;',
      ops: {},
      intDivWrap: function (l, r) { return '((int)((' + l + ') / (' + r + ')))'; },   /* тур 31: скобки приоритета */
      listWrap: function (items) { throwTrans('списки-литералы', 'C'); },
      lenWrap: function (o) { return 'len(' + o + ')'; },
      inputExpr: function () { throwTrans('ввод в выражениях', 'C'); },
      inputStmt: function (t, kind) { return 'cin >> ' + t + ';'; },
      printStmt: function (items, G) {
        return 'cout << ' + items.map(function (it) {
          if (it.k === '__nl') return 'endl';
          if (it.k === 'str') return G.str(it.v);
          return '(' + it.raw + ')';
        }).join(' << ');
      },
      /* тур 42 (задание 1): функция без return-со-значением — ПРОЦЕДУРА:
         объявляем void, а не double. Функции, возвращающие значение, —
         как раньше double. */
      funcDecl: function (st) {
        var ret = (function hasRetVal(b) {
          for (var i = 0; i < (b || []).length; i++) {
            var s2 = b[i];
            if (!s2 || typeof s2 !== 'object') continue;
            if (s2.k === 'seq') { if (hasRetVal(s2.list)) return true; continue; }
            if (s2.k === 'return' && s2.value) return true;
            if (s2.body && hasRetVal(s2.body)) return true;
            if (s2.then && hasRetVal(s2.then)) return true;
            if (s2.else && hasRetVal(s2.else)) return true;
            if (s2.elifs) for (var e2 = 0; e2 < s2.elifs.length; e2++) if (hasRetVal(s2.elifs[e2].body)) return true;
          }
          return false;
        })(st.body);
        return (ret ? 'double' : 'void') + ' ' + st.name + '(' + st.params.map(function (p) { return 'double ' + (typeof p === 'string' ? p : p.name); }).join(', ') + ')';
      },
      program: function (ast, G) {
        var funcs = ast.body.filter(function (s) { return s.k === 'func'; });
        var mainStmts = ast.body.filter(function (s) { return s.k !== 'func'; });
        // тур 28: списки-литералы → double a[N] (числовые; в функциях — отказ)
        refuseListsInFuncs(funcs, 'C');
        mainStmts = hoistForinLits(mainStmts, G);   // тур 30: for..in по литералу → временный массив
        mainStmts = expandListLits(mainStmts, G, 'C', { int: 1, real: 1 });
        var v = collectVars(mainStmts);
        var decls = Object.keys(v.names).map(function (n) {
          if (G._arrDecls && G._arrDecls[n]) return 'double ' + n + '[' + G._arrDecls[n].n + '];';
          return typeC(n, v) + ' ' + n + ';';
        });
        /* тур 40 (задание 1): лаконичный скетч БЕЗ обёртки — как Processing
           (наш C-профиль принимает верхний уровень): никаких #include,
           using namespace std и int main(){…return 0;}. Принцип проекта:
           от языка остаются только правила объявлений, области данных,
           синтаксис и имена операторов — не бойлерплейп.
           Верхний уровень return (остаток main исходника) — пропускаем. */
        mainStmts = mainStmts.filter(function (s) { return !(s && s.k === 'return'); });
        return funcs.map(function (f) { return G.stmt(f, ''); }).join('\n') +
          (funcs.length && decls.length ? '\n' : '') +
          decls.join('\n') + (decls.length ? '\n' : '') +
          mainStmts.map(function (s) { return G.stmt(s, ''); }).join('');
      }
    });
    /* тур 31 (аудит №22/24): len(x) для standalone-кода: массив известного
       размера → литерал размера; строка/простая переменная → .length()
       (std::string; наш парсер ведёт метод length к __len — внутри IDE
       эквивалентно); прочее — len() из API */
    G.callHook = function (e) {
      if (e && e.k === 'call' && e.name === 'len' && e.args && e.args.length === 1 && e.args[0].k === 'var') {
        var nm = e.args[0].name;
        if (G._arrDecls && G._arrDecls[nm]) return String(G._arrDecls[nm].n);
        return nm + '.length()';
      }
      return null;
    };
    G.len = function (o) {
      if (G._arrDecls && G._arrDecls[o]) return String(G._arrDecls[o].n);
      return /^[A-Za-z_]\w*$/.test(o) ? o + '.length()' : 'len(' + o + ')';
    };
    return G;
  };
  function typeC(n, v) { return v.strs[n] ? 'string' : (v.floats[n] ? 'double' : 'int'); }

  /* тур 27: есть ли в AST ввод (input/inputexpr) — Scanner-boilerplate в java
     эмитится ТОЛЬКО при вводе; иначе roundtrip py→java→py тащил «Scanner()» в python */
  function astHasInput(ast) {
    var found = false;
    (function walk(x) {
      if (found || !x || typeof x !== 'object') return;
      if (Array.isArray(x)) { x.forEach(walk); return; }
      if (x.k === 'input' || x.k === 'inputexpr') { found = true; return; }
      Object.keys(x).forEach(function (key) {
        if (key === 'line' || key === 'col') return;
        walk(x[key]);
      });
    })(ast && ast.body ? ast.body : ast);
    return found;
  }
  var GenJava = function () {
    var G = GenCStyle({
      id: 'java', intType: 'int', boolWords: true, nullLit: 'null', stopStmt: 'return;',
      newPrefix: 'new ',
      intDivWrap: function (l, r) { return '((int)((' + l + ') / (' + r + ')))'; },   /* тур 31: скобки приоритета */
      ops: {},
      lenWrap: function (o) { return o + '.length()'; },
      inputExpr: function () { throwTrans('ввод в выражениях', 'Java'); },
      inputStmt: function (t, kind) { return t + ' = in.next' + (kind === 'num' ? 'Int' : 'Line') + '();'; },
      printStmt: function (items, G) {
        /* тур 31, задание 8: завершающий перенос → println — «\n»-литералы в коде
           не переживают повторный перевод (java→pascal давал мусор «…#10#13…») */
        var conv = function (it) {
          if (it.k === '__nl') return G.str('\n');
          if (it.k === 'str') return G.str(it.v);
          return it.needParen ? '(' + it.raw + ')' : it.raw;   /* тур 37: атомы без скобок */
        };
        /* тур 37 (фикс по внешнему ревью): все аргументы числовые при sep=''
           (pascal WriteLn(a, b) / python print(a, b, sep='')) — «+» СКЛАДЫВАЛ
           числа (println(7 + 0) → «7» вместо «70») — добавляем "" для конкатенации */
        var hasNlJ = items.length && items[items.length - 1].k === '__nl';
        var joinItems = hasNlJ ? items.slice(0, -1) : items;
        /* аудит спецификации (после v1.66): стандартный разделитель « » —
           МНОГОАРГУМЕНТНЫЙ println(a, b): рантайм форматирует элементы
           (словарь — {'k': 5}); конкатенация «+» давала [object Object] */
        var dfltSepJ = joinItems.length >= 2 && joinItems.every(function (it, i) {
          return (i % 2) ? (it.k === 'str' && it.v === ' ') : (it.k === '__raw');
        });
        if (dfltSepJ) {
          return (hasNlJ ? 'println' : 'print') + '(' + joinItems.filter(function (it, i) {
            return !(i % 2);
          }).map(conv).join(', ') + ')';
        }
        if (joinItems.length >= 2 && !joinItems.some(function (it) { return it.k === 'str'; }))
          joinItems = [{ k: 'str', v: '' }].concat(joinItems);
        /* тур 37: лаконичный Processing-стиль — println()/print() */
        return (hasNlJ ? 'println' : 'print') + '(' + joinItems.map(conv).join(' + ') + ')';
      },
      /* тур 37: лаконичный Processing-стиль — void/int/float/String/boolean
         вместо «static double» для всего; параметры — int/float/String */
      funcDecl: function (st, G2) {
        var vt = (G2 && G2._jTypes && G2._jTypes.func && G2._jTypes.func[st.name]) || 'void';
        var loc = (G2 && G2._jTypes && G2._jTypes.vars && G2._jTypes.vars[st.name]) || {};
        var ps = st.params.map(function (pp) {
          var nm = typeof pp === 'string' ? pp : pp.name;
          return (loc[nm] || 'int') + ' ' + nm;
        });
        return vt + ' ' + st.name + '(' + ps.join(', ') + ')';
      },
      program: function (ast, G) {
        var funcs = ast.body.filter(function (s) { return s.k === 'func'; });
        var classes = ast.body.filter(function (s) { return s.k === 'class'; });
        var mainStmts = ast.body.filter(function (s) { return s.k !== 'func' && s.k !== 'class'; });
        // тур 28: списки-литералы → double[] a = new double[N] (числовые)
        /* тур 64: ДИНАМИЧЕСКИЕ списки (x = [] + append) ООП-скетчей → массивы
           java с inferred размером и счётчиком (до отказов за литералы) */
        var dynJ = classes.length ? dynArraysJava(mainStmts, funcs, classes, G) : {};
        refuseListsInFuncs(funcs, 'Java');
        mainStmts = hoistForinLits(mainStmts, G);   // тур 30: for..in по литералу → временный массив
        mainStmts = expandListLits(mainStmts, G, 'Java', { int: 1, real: 1, str: 1 });
        if (G._arrDecls && Object.keys(G._arrDecls).length && classes.length)
          throwTrans('списки-литералы в ООП-режиме (class)', 'Java');
        var v = collectVars(mainStmts);
        if (classes.length) {
          // ООП-скетч (тур 23): классы + типизированные глобальные + функции,
          // БЕЗ обёртки Main — так выглядит пользовательский ООП-режим java-парсера
          // (без import/Scanner: ООП-режим java-парсера их не разбирает)
          var lines = [];
          classes.forEach(function (cl) { lines.push(genJavaClass(cl, G)); });
          var done = {};
          mainStmts.forEach(function (s2) {
            if (s2.k === 'assign' && !s2.index && s2.value && s2.value.k === 'call' && G.classNames[s2.value.name]) {
              var cn = s2.value.name;
              lines.push(cn + ' ' + s2.name + ' = new ' + cn + '(' +
                s2.value.args.map(function (a) { return G.expr(a); }).join(', ') + ');');
              done[s2.name] = 1;
            }
          });
          var rest = mainStmts.filter(function (s2) { return !done[s2.name]; });
          Object.keys(v.names).forEach(function (n) {
            if (!done[n]) lines.push(typeJ(n, v) + ' ' + n + ' = ' + (v.strs[n] ? '\"\"' : '0') + ';');
          });
          /* тур 64: локальные «b = new Ball(…)» → типизированные «Ball b = …» —
             как настоящий java (и как парсер ожидает в ООП-режиме) */
          funcs.forEach(function (f) {
            G._oopDecl = {};
            (f.params || []).forEach(function (pp3) { G._oopDecl[typeof pp3 === 'string' ? pp3 : pp3.name] = 1; });
            lines.push(G.stmt(f, ''));
          });
          G._oopDecl = null;
          rest.forEach(function (s2) { lines.push(G.stmt(s2, '')); });
          /* тур 64: динамические списки → «T[] x = new T[size]; int x__cnt = 0;» —
             В КОНЦЕ: присваивания глобалов («NUM = 6») идут в rest ПОСЛЕdecl-строк,
             массив «new Ball[NUM]» обязан создаваться уже с фактическим NUM */
          Object.keys(dynJ).forEach(function (n) {
            var d = dynJ[n];
            lines.push(d.type + '[] ' + n + ' = new ' + d.type + '[' + d.sizeExpr + '];');
            lines.push('int ' + d.cnt + ' = 0;');
          });
          return lines.join('\n') + '\n';
        }
        /* тур 37: лаконичный Processing-стиль — верхний уровень, БЕЗ обёртки
           «public class Main» и public static void main: как скетч Processing.
           Функции — void/int/float/String/boolean, глобальные — с типом. */
        javaAnnotate(funcs, mainStmts, G, v);   // типы функций + локальные объявления
        var lines = [];
        var needsScanner = astHasInput(ast);   // тур 27: без ввода — без Scanner-boilerplate
        if (needsScanner) lines.push('Scanner in = new Scanner(System.in);');
        /* тур 37: объявление глобалов ПО МЕСТУ первого использования —
           «int x = 5;» вместо пары «int x = 0;» + «x = 5;», счётчик for —
           «for (int i = 1; …)» вместо глобальной заглушки (порядок исходника
           сохраняется; var-узлы C/C++ «int s = 0;» — одно объявление) */
        var declaredTop = {};
        (function walkT(b) {
          (b || []).forEach(function (s2) {
            if (!s2 || typeof s2 !== 'object') return;
            if (s2.k === 'seq') { walkT(s2.list); return; }
            if ((s2.k === 'assign' || s2.k === 'var') && !s2.index && s2.name && v.names[s2.name] &&
                s2.value !== undefined && s2.value !== null &&
                !declaredTop[s2.name] && (s2.op === '=' || s2.op === undefined || s2.op === null)) {
              declaredTop[s2.name] = 1;
              s2.k = 'vardecl';
              s2.decl = jTypeOfExpr(s2.value, G._jTypes.globals, G._jTypes.func, G._arrDecls);
            } else if (s2.k === 'forrange' && s2.name && !declaredTop[s2.name]) {
              declaredTop[s2.name] = 1;
              s2.__declVar = 'int';   /* «for (int i = …)» — объявление в заголовке */
            }
            ['body', 'then', 'else'].forEach(function (kk) { if (s2[kk]) walkT(s2[kk]); });
            if (s2.elifs) s2.elifs.forEach(function (el) { walkT(el.body); });
          });
        })(mainStmts);
        Object.keys(v.names).forEach(function (n) {
          if (declaredTop[n]) return;   // уже объявлено строкой vardecl по месту
          var ad = G._arrDecls && G._arrDecls[n];
          if (ad) {
            var at = ad.t === 'int' ? 'int' : (ad.t === 'str' ? 'String' : 'double');
            lines.push(at + '[] ' + n + ' = new ' + at + '[' + ad.n + '];');
          } else {
            var jt2 = (G._jTypes && G._jTypes.globals && G._jTypes.globals[n]) || (v.strs[n] ? 'String' : 'int');
            lines.push(jt2 + ' ' + n + ' = ' + (jt2 === 'String' ? '""' : (jt2 === 'boolean' ? 'false' : '0')) + ';');
          }
        });
        if (lines.length) lines.push('');
        funcs.forEach(function (f) { lines.push(G.stmt(f, '').replace(/\n+$/, '')); });
        if (lines.length) lines.push('');
        mainStmts.forEach(function (s2) { lines.push(G.stmt(s2, '').replace(/\n+$/, '')); });
        return lines.join('\n').replace(/\n{3,}/g, '\n\n') + '\n';
      },
    });
    /* ООП (тур 23): вызов конструктора класса → new Имя(…) */
    G.callWrap = function (n, args) {
      if (G.classNames && G.classNames[n]) return 'new ' + n + '(' + args.join(', ') + ')';
      return null;
    };
    /* тур 31 (аудит №22): len(x) — массив .length (ПОЛЕ, без скобок — иначе
       реальный javac ошибается), строка .length() (метод) */
    G.callHook = function (e) {
      if (e && e.k === 'call' && e.name === 'len' && e.args && e.args.length === 1 && e.args[0].k === 'var') {
        var nmJ = e.args[0].name;
        if (G._arrDecls && G._arrDecls[nmJ]) return nmJ + '.length';    // массив — поле
        return nmJ + '.length()';                                        // строка — метод
      }
      return null;
    };
    G.len = function (o) { return (G._arrDecls && G._arrDecls[o]) ? o + '.length' : o + '.length()'; };
    G.classNames = {};
    return G;
  };
  /* тур 37: лаконичный Processing-стиль Java-перевода.
     javaAnnotate: (а) типы возврата функций void/int/float/String/boolean
     (по return-выражению; 2 прохода — типы вызовов других функций);
     (б) локальные переменные: первое присваивание в теле функции →
     «тип имя = значение;» (узел vardecl); forrange — for (int …);
     переменные forin — vardecl в теле. */
  function jTypeOfExpr(e, vars, funcTypes, arrDecls, depth) {
    depth = depth || 0;
    if (!e || depth > 6) return 'float';
    if (e.k === 'str') return 'String';
    if (e.k === 'bool') return 'boolean';
    if (e.k === 'num') return e.float ? 'float' : 'int';
    if (e.k === 'var') return vars[e.name] || 'int';
    if (e.k === 'index' && e.obj && e.obj.k === 'var' && arrDecls && arrDecls[e.obj.name])
      return arrDecls[e.obj.name].t === 'int' ? 'int' : 'double';
    if (e.k === 'call') return (funcTypes && funcTypes[e.name]) || 'float';
    if (e.k === 'bin') {
      var lt = jTypeOfExpr(e.l, vars, funcTypes, arrDecls, depth + 1);
      var rt2 = jTypeOfExpr(e.r, vars, funcTypes, arrDecls, depth + 1);
      if (e.op === '+' && (lt === 'String' || rt2 === 'String')) return 'String';
      if (['==', '!=', '<', '>', '<=', '>=', '&&', '||'].indexOf(e.op) >= 0) return 'boolean';
      if (lt === 'int' && rt2 === 'int') return 'int';
      return 'float';
    }
    if (e.k === 'un') return jTypeOfExpr(e.e, vars, funcTypes, arrDecls, depth + 1);
    return 'float';
  }
  function jVarTypes(body, params, floats, strs, funcTypes, arrDecls) {
    var vars = {};
    (params || []).forEach(function (p) {
      var nm = typeof p === 'string' ? p : p.name;
      vars[nm] = strs[nm] ? 'String' : (floats[nm] ? 'float' : 'int');
    });
    /* тур 37: «x + "строка"» → x строковый (иначе параметр-строка получал int) */
    var strCtx = {};
    function scanStr(e) {
      if (!e || typeof e !== 'object') return;
      if (e.k === 'bin' && e.op === '+') {
        var ls = e.l && e.l.k === 'str', rs = e.r && e.r.k === 'str';
        if (ls && e.r && e.r.k === 'var') strCtx[e.r.name] = 1;
        if (rs && e.l && e.l.k === 'var') strCtx[e.l.name] = 1;
      }
      ['l', 'r', 'e', 'a', 'b', 'c', 'i'].forEach(function (k) { if (e[k]) scanStr(e[k]); });
      if (e.items) e.items.forEach(scanStr);
    }
    var scanB = function (b) {
      (b || []).forEach(function (st) {
        if (!st || typeof st !== 'object') return;
        if (st.value) scanStr(st.value);
        if (st.cond) scanStr(st.cond);
        ['body', 'then', 'else'].forEach(function (kk) { if (st[kk]) scanB(st[kk]); });
        if (st.elifs) st.elifs.forEach(function (el) { scanB(el.body); });
      });
    };
    scanB(body);
    Object.keys(strCtx).forEach(function (n) { if (vars[n] === 'int') vars[n] = 'String'; });
    (function walkB(b) {
      (b || []).forEach(function (st) {
        if (!st || typeof st !== 'object') return;
        if (st.k === 'seq') { walkB(st.list); return; }
        if ((st.k === 'assign' || st.k === 'vardecl') && !st.index && st.name && !vars[st.name])
          vars[st.name] = jTypeOfExpr(st.value, vars, funcTypes, arrDecls);
        if (st.k === 'forrange' || st.k === 'forin') { if (!vars[st.name]) vars[st.name] = 'int'; walkB(st.body); return; }
        ['body', 'then', 'else'].forEach(function (kk) { if (st[kk]) walkB(st[kk]); });
        if (st.elifs) st.elifs.forEach(function (el) { walkB(el.body); });
      });
    })(body);
    return vars;
  }
  function jRetType(f, vars, funcTypes, arrDecls) {
    var rt = null;
    (function walkB(b) {
      if (rt) return;
      (b || []).forEach(function (st) {
        if (rt || !st || typeof st !== 'object') return;
        if (st.k === 'seq') { walkB(st.list); return; }
        if (st.k === 'return' && st.value) { rt = jTypeOfExpr(st.value, vars, funcTypes, arrDecls); return; }
        ['body', 'then', 'else'].forEach(function (kk) { if (st[kk]) walkB(st[kk]); });
        if (st.elifs) st.elifs.forEach(function (el) { walkB(el.body); });
      });
    })(f.body);
    return rt || 'void';
  }
  function javaAnnotate(funcs, mainStmts, G, v) {
    var funcTypes = {};
    var allVars = {};
    funcs.forEach(function (f) { allVars[f.name] = jVarTypes(f.body, f.params, v.floats, v.strs, funcTypes, G._arrDecls); });
    for (var pass = 0; pass < 2; pass++) {
      funcs.forEach(function (f) {
        funcTypes[f.name] = jRetType(f, allVars[f.name], funcTypes, G._arrDecls);
        allVars[f.name] = jVarTypes(f.body, f.params, v.floats, v.strs, funcTypes, G._arrDecls);
      });
    }
    var globals = {};
    Object.keys(v.names).forEach(function (n) {
      globals[n] = v.strs[n] ? 'String' : (v.floats[n] ? 'float' : 'int');
    });
    G._jTypes = { func: funcTypes, vars: allVars, globals: globals };
    funcs.forEach(function (f) {
      var params = {};
      f.params.forEach(function (p) { params[typeof p === 'string' ? p : p.name] = 1; });
      var declared = {};
      (function walkB(b) {
        (b || []).forEach(function (st) {
          if (!st || typeof st !== 'object') return;
          if (st.k === 'seq') { walkB(st.list); return; }
          if (st.k === 'assign' && !st.index && st.name && !params[st.name] && !globals[st.name] && !declared[st.name]) {
            declared[st.name] = 1;
            st.k = 'vardecl';
            st.decl = jTypeOfExpr(st.value, allVars[f.name], funcTypes, G._arrDecls);
          }
          if (st.k === 'forrange' && !params[st.name] && !globals[st.name] && !declared[st.name]) {
            declared[st.name] = 1;
            st.__declVar = 'int';
          }
          if (st.k === 'forin' && !params[st.name] && !globals[st.name] && !declared[st.name]) {
            declared[st.name] = 1;
            st.body = [{ k: 'vardecl', name: st.name, decl: 'int', value: { k: 'num', v: 0, line: st.line }, line: st.line }].concat(st.body);
          }
          ['body', 'then', 'else'].forEach(function (kk) { if (st[kk]) walkB(st[kk]); });
          if (st.elifs) st.elifs.forEach(function (el) { walkB(el.body); });
        });
      })(f.body);
    });
  }
  /* ООП (тур 23): class-узел → java-класс. Поля-значения уходят в конструктор
     (this.x = …), self → this (java-парсер сам перепишет this.x → self.x). */
  /* тур 64: python pass → {k:'expr', e:{k:'num',v:0}} — в java это мусорный
     «0;»; вычищаем рекурсивно (голое «0;» как оператор в python не пишут) */
  function dropPassStmts(body) {
    return (body || []).filter(function (s5) {
      if (s5 && s5.k === 'expr' && !s5.e) return false;   /* пустая строка python */
      return !(s5 && s5.k === 'expr' && s5.e && s5.e.k === 'num' && s5.e.v === 0);
    }).map(function (s5) {
      if (!s5 || typeof s5 !== 'object') return s5;
      if (s5.k === 'seq') { s5.list = dropPassStmts(s5.list); return s5; }
      ['body', 'then', 'else'].forEach(function (k5) {
        if (s5[k5] && Array.isArray(s5[k5])) s5[k5] = dropPassStmts(s5[k5]);
      });
      if (s5.elifs) s5.elifs.forEach(function (el) { el.body = dropPassStmts(el.body); });
      return s5;
    });
  }
  /* тур 64: python «Ball.__init__(self, x, y)» → явный super(x, y) java */
  function rewritePySuper(body, extendsName) {
    return (body || []).map(function (s5) {
      if (s5 && s5.k === 'expr' && s5.e && s5.e.k === 'method' && s5.e.obj &&
          s5.e.obj.k === 'var' && s5.e.obj.name === extendsName && s5.e.name === '__init__' &&
          s5.e.args && s5.e.args.length && s5.e.args[0].k === 'var' && s5.e.args[0].name === 'self') {
        var rest = s5.e.args.slice(1);
        if (!rest.length) return null;   /* Ball.__init__(self) ≡ неявный вызов — вычищаем */
        return { k: 'super', args: rest, line: s5.line };
      }
      if (!s5 || typeof s5 !== 'object') return s5;
      if (s5.k === 'seq') { s5.list = rewritePySuper(s5.list, extendsName); return s5; }
      ['body', 'then', 'else'].forEach(function (k5) {
        if (s5[k5] && Array.isArray(s5[k5])) s5[k5] = rewritePySuper(s5[k5], extendsName);
      });
      if (s5.elifs) s5.elifs.forEach(function (el) { el.body = rewritePySuper(el.body, extendsName); });
      return s5;
    }).filter(function (s5) { return s5; });
  }
  function genJavaClass(st, G) {
    var ctor = null, others = [];
    (st.methods || []).forEach(function (m) { if (m.name === '__init__') ctor = m; else others.push(m); });
    /* тур 64: python-идиомы внутри тел — super-перезапись и вычистка pass */
    if (ctor) { ctor.body = dropPassStmts(rewritePySuper(ctor.body, st.extends)); }
    others.forEach(function (m) { m.body = dropPassStmts(m.body); });
    /* тур 31 (аудит №23): сбор полей — attrs + self.<поле> = … во всех методах
       (раньше поля НЕ объявлялись — ctor делал this.x = …, реальный javac
       требует объявлений в теле класса) и тип возврата методов (раньше все
       методы были void — return значение не компилировался) */
    var jFieldT = {};
    function jTypeOf(v) {
      if (v && v.k === 'str') return 'String';
      /* тур 64: True/False → boolean (раньше статика «isolate = false»
         получала тип double) */
      if (v && v.k === 'bool') return 'boolean';
      if (v && v.k === 'un' && v.op === '!') return 'boolean';
      if (v && v.k === 'mget' && v.obj && v.obj.k === 'var' && (v.obj.name === 'self' || v.obj.name === 'this') && jFieldT[v.name] === 'String') return 'String';
      return 'double';
    }
    (st.attrs || []).forEach(function (a) { jFieldT[a.name] = jTypeOf(a.value); });
    (st.methods || []).forEach(function (m) {
      (function walkB(b) {
        (b || []).forEach(function (s2) {
          if (!s2 || typeof s2 !== 'object') return;
          if (s2.k === 'seq') { walkB(s2.list); return; }
          if (s2.k === 'propassign' && s2.obj && s2.obj.k === 'var' &&
              (s2.obj.name === 'self' || s2.obj.name === 'this') && s2.prop)
            jFieldT[s2.prop] = jFieldT[s2.prop] || jTypeOf(s2.value);
          ['body', 'then', 'else'].forEach(function (kk) { if (s2[kk]) walkB(s2[kk]); });
          if (s2.elifs) s2.elifs.forEach(function (el) { walkB(el.body); });
        });
      })(m.body);
    });
    function jRetType(m) {
      var has = null;
      (function walkR(b) {
        (b || []).forEach(function (s2) {
          if (has !== null || !s2 || typeof s2 !== 'object') return;
          if (s2.k === 'seq') { walkR(s2.list); return; }
          if (s2.k === 'return' && s2.value) { has = jTypeOf(s2.value); return; }
          ['body', 'then', 'else'].forEach(function (kk) { if (s2[kk]) walkR(s2[kk]); });
          if (s2.elifs) s2.elifs.forEach(function (el) { walkR(el.body); });
        });
      })(m.body);
      return has || 'void';
    }
    function selfToThis(n) {
      if (Array.isArray(n)) return n.map(selfToThis);
      if (!n || typeof n !== 'object') return n;
      if ((n.k === 'mget' || n.k === 'propassign' || n.k === 'method') && n.obj &&
          n.obj.k === 'var' && n.obj.name === 'self') n.obj = { k: 'var', name: 'this' };
      ['l', 'r', 'e', 'obj', 'i', 'c', 'a', 'b', 'value', 'cond'].forEach(function (k2) { if (n[k2]) n[k2] = selfToThis(n[k2]); });
      if (n.args) n.args = n.args.map(selfToThis);
      if (n.items) n.items = n.items.map(selfToThis);
      if (n.body) n.body = n.body.map(selfToThis);
      if (n.then) n.then = n.then.map(selfToThis);
      if (n.else) n.else = n.else.map(selfToThis);
      if (n.list) n.list = n.list.map(selfToThis);
      return n;
    }
    function typed(params) {
      return (params || []).filter(function (p) { return (typeof p === 'string' ? p : p.name) !== 'self'; })
        .map(function (p) { return 'double ' + (typeof p === 'string' ? p : p.name); }).join(', ');
    }
    /* тур 54: наследование — python class B(A) / java class B extends A */
    var out = 'class ' + st.name + (st.extends ? ' extends ' + st.extends : '') + ' {\n';
    /* тур 52 (жалоба: ООП-скетч): переменные класса python (class-level attrs)
       в java — STATIC с инициализатором: методы читают их как Ball.Spring,
       инстанс-поле давало NaN. Инстанс-копию по-прежнему кладёт конструктор
       (this.x = … в prologue) — чтение через объект тоже работает */
    var staticNames = {};
    (st.attrs || []).forEach(function (a) {
      staticNames[a.name] = 1;
      out += '    static ' + (jFieldT[a.name] || 'double') + ' ' + a.name + ' = ' + G.expr(a.value) + ';\n';
    });
    Object.keys(jFieldT).forEach(function (fn) { if (!staticNames[fn]) out += '    ' + jFieldT[fn] + ' ' + fn + ';\n'; });   /* тур 31 (аудит №23): объявления полей */
    var prologue = (st.attrs || []).map(function (a) {
      return '        this.' + a.name + ' = ' + G.expr(a.value) + ';';
    });
    if (ctor) {
      var cb = prologue.slice();
      selfToThis(ctor.body || []).forEach(function (s2) { cb.push(G.stmt(s2, '        ')); });
      out += '    ' + st.name + '(' + typed(ctor.params) + ') {\n' + cb.join('') + '\n    }\n';   /* тур 64: элементы уже с \n — join без разделителя (были пустые строки) */
    } else if (prologue.length) {
      out += '    ' + st.name + '() {\n' + prologue.join('\n') + '\n    }\n';
    } else if (st.extends && G._clsMap && G._clsMap[st.extends]) {
      /* тур 64: python-семантика (тур 63) — потомок БЕЗ __init__ наследует
         конструктор предка С аргументами; в java синтезируем транслирующий
         конструктор super(…) (раньше потомок терял параметры: неявный супер()
         без аргументов → поля-NaN) */
      var pc = G._clsMap[st.extends];
      var pctor = (pc.methods || []).filter(function (m) { return m.name === '__init__'; })[0] || null;
      if (pctor) {
        var pps = (pctor.params || []).filter(function (pp2) { return (typeof pp2 === 'string' ? pp2 : pp2.name) !== 'self'; });
        if (pps.length)
          out += '    ' + st.name + '(' + pps.map(function (n3) { return 'double ' + n3; }).join(', ') + ') {\n        super(' + pps.join(', ') + ');\n    }\n';
      }
    }
    others.forEach(function (m) {
      out += '    ' + jRetType(m) + ' ' + m.name + '(' + typed(m.params) + ') {\n' +   /* тур 31 (аудит №23): тип возврата */

        selfToThis(m.body || []).map(function (s2) { return G.stmt(s2, '        '); }).join('') + '    }\n';
    });
    return out + '}\n';
  }
  function typeJ(n, v) { return v.strs[n] ? 'String' : (v.floats[n] ? 'double' : 'int'); }

  /* ─────────── 1С (встроенный язык 1С:Предприятия 8, школьное подмножество) ─────────── */
  function GenOnesc() {
    var G = makeGen('onesc');
    G.comment = '//';
    G.ind = '    ';
    G.ops = { '==': ' = ', '!=': ' <> ', '&&': ' И ', '||': ' Или ', '!': 'Не ', '%': ' % ' };
    G.wordOps = { '&&': ' И ', '||': ' Или ', '!': 'Не ' };
    G.bool = function (b) { return b ? 'Истина' : 'Ложь'; };
    G.nullLit = function () { return 'Неопределено'; };
    /* тур 31, задание 8: перевод строки в литерале невозможен в КуМИР — честный отказ
       (раньше молча заменялся пробелом — расхождение вывода) */
    G.str = function (s) {
      s = String(s);
      if (/\n/.test(s)) throwTrans('строки с переводом строки (\\n)', '1С');
      return '"' + s.replace(/"/g, '""') + '"';
    };
    G.list = function (items) { if (!items.length) return 'Новый Массив'; throwTrans('списки-литералы с элементами', '1С'); };
    G.power = function (a, b) { return 'Степень(' + a + ', ' + b + ')'; };
    G.intdiv = function (l, r) { return 'floor((' + l + ') / (' + r + '))'; };
    /* тур 31, задание 9: Цел() усекает к нулю — для -7//2 давал -3 вместо -4;
       floor() предоставляется рантайном (как len()) — семантика Python сохраняется */
    /* тур 29: len() в 1С универсален только в нашей модели; СтрДлина — верна лишь для
       строк. Для школьного перевода эмитим «Количество-безопасный» вызов len() —
       парсер 1С пропускает его в рантайм, где len работает и для строк, и для
       массивов, и для Соответствий (СтрДлина(словарь) дала бы 0/ошибку). */
    G.len = function (o) { return 'len(' + o + ')'; };
    G.call = function (n, args) { return n + '(' + args.join(', ') + ')'; };
    G.index = function (o, i) { return o + '[' + i + ']'; };
    G.ternary = function () { throwTrans('тернарный оператор в выражении', '1С'); };
    G.inputExpr = function (p) { return 'ВвестиСтроку(' + (p ? G.str(p) : '') + ')'; };
    G.dot = '.';
    G.t = function (n) {
      return { min: 'Мин', max: 'Макс', round: 'Окр', int: 'Цел', abs: 'Абс',
        pow: 'Степень', str: 'Строка', append: 'Добавить', insert: 'Вставить' }[n] || n;
    };
    G.emitBlock = function (stmts, ind) {
      var pad = new Array(ind + 1).join(G.ind), out = '';
      stmts.forEach(function (st) { out += G.stmt(st, pad); });
      if (!stmts.length) out += pad + '// пусто\n';
      return out;
    };
    function indOf(pad) { return Math.round(pad.length / G.ind.length); }
    G.stmt = function (st, pad) {
      var c = st.comment ? pad + '// ' + st.comment + '\n' : '';
      function S(s) { return c + pad + s + '\n'; }
      var inner = pad + G.ind;
      switch (st.k) {
        case 'var': case 'assign': {
          var AUG1C = { '+=': '+', '-=': '-', '*=': '*', '/=': '/', '%=': '%' };
          var augO = (st.op && st.op !== '=') ? AUG1C[st.op] : null;   // s += i → s = s + i
          // тернарник в присваивании → Если/Иначе (школьный стиль)
          if (st.value && st.value.k === 'ternary' && st.op === '=' &&
              (st.index === undefined || st.index === null)) {
            return c + pad + 'Если ' + G.expr(st.value.c) + ' Тогда\n' +
              inner + st.name + ' = ' + G.expr(st.value.a) + ';\n' +
              pad + 'Иначе\n' +
              inner + st.name + ' = ' + G.expr(st.value.b) + ';\n' +
              pad + 'КонецЕсли;\n';
          }
          // тур 29: словарь python → Соответствие 1С (Новый Соответствие + Вставить)
          if (st.value && st.value.k === 'call' && st.value.name === '__dict__' &&
              (st.index === undefined || st.index === null) && st.op === '=') {
            var pairs29 = (st.value.args && st.value.args[0] && st.value.args[0].k === 'list') ? st.value.args[0].items : [];
            var outD = c + pad + st.name + ' = Новый Соответствие\n';
            for (var di = 0; di + 1 < pairs29.length; di += 2) {
              outD += pad + st.name + '.Вставить(' + G.expr(pairs29[di]) + ', ' + G.expr(pairs29[di + 1]) + ')\n';
            }
            return outD;
          }
          // тур 28: список-литерал → динамический массив 1С (элементы любые)
          if (st.value && st.value.k === 'list' && (st.index === undefined || st.index === null) && !augO) {
            var outL = c + pad + st.name + ' = Новый Массив\n';
            (st.value.items || []).forEach(function (it) {
              outL += pad + st.name + '.Добавить(' + G.expr(it) + ')\n';
            });
            return outL;
          }
          if (st.index !== undefined && st.index !== null) {
            var idxL = st.name + '[' + G.expr(st.index) + ']';
            return S(idxL + ' = ' + (augO ? idxL + ' ' + augO + ' ' + G.expr(st.value) : G.expr(st.value)) + ';');
          }
          var valO = G.expr(st.value);
          if (augO) valO = st.name + ' ' + augO + ' ' + valO;
          return S(st.name + ' = ' + valO + ';');
        }
        case 'del': return S('удалить ' + G.expr(st.target) + ';');   /* тур 58 */
        case 'expr': return S(G.expr(st.e) + ';');
        case 'print': {
          var sepE3 = (st.opts && st.opts.sep !== undefined && st.opts.sep !== null) ? st.opts.sep : ' ';
          var parts3 = [];
          /* тур 31, задание 8 (фаззинг): хвостовой «cout << … << endl»-маркер __nl —
             Сообщить сам переносит строку, опускаем; перенос В СЕРЕДИНЕ списка —
             честный отказ (в одном Сообщить строку не разорвать). */
          /* аудит спецификации (после v1.66): end='' молча игнорировался — вывод
             расходился с прямым режимом; в 1С нет печати без переноса — отказ */
          if (st.opts && st.opts.nl === false) throwTrans('печать без перевода строки (end=\'\')', '1С');
          var argsO = st.args.slice();
          if (argsO.length && argsO[argsO.length - 1].k === 'str' && argsO[argsO.length - 1].__nl) argsO.pop();
          argsO.forEach(function (a, i) {
            if (a.k === 'str' && a.__nl) throwTrans('перенос строки в середине вывода', '1С');
            if (i && sepE3 !== '') parts3.push(G.str(sepE3));
            parts3.push(a.k === 'str' ? G.expr(a) : 'Строка(' + G.expr(a) + ')');
          });
          if (!parts3.length) parts3.push(G.str(''));
          return S('Сообщить(' + parts3.join(' + ') + ');');
        }
        case 'printf': {
          // Сообщить всегда переводит строку: хвостовые \n отбрасываем
          var partsF3 = splitFmt(st.fmt, st.args, G).filter(function (p) { return !(p && p.k === '__nl'); });
          if (!partsF3.length) partsF3 = [G.str('')];
          return S('Сообщить(' + partsF3.map(function (p) {
            return (p && p.k === 'str') ? G.expr(p) : 'Строка(' + p + ')';
          }).join(' + ') + ');');
        }
        case 'input':
          return (st.targets || []).map(function (t) {
            return c + pad + t + ' = Ввести' + (st.kind === 'num' ? 'Число' : 'Строку') + '(' +
              (st.prompt ? G.str(st.prompt) : '') + ');\n';
          }).join('');
        case 'if': {
          var out3 = c + pad + 'Если ' + G.expr(st.cond) + ' Тогда\n' + G.emitBlock(st.then, indOf(pad) + 1);
          (st.elifs || []).forEach(function (el) {
            out3 += pad + 'ИначеЕсли ' + G.expr(el.cond) + ' Тогда\n' + G.emitBlock(el.body, indOf(pad) + 1);
          });
          if (st.else) out3 += pad + 'Иначе\n' + G.emitBlock(st.else, indOf(pad) + 1);
          return out3 + pad + 'КонецЕсли;\n';
        }
        case 'while': return c + pad + 'Пока ' + G.expr(st.cond) + ' Цикл\n' +
          G.emitBlock(st.body, indOf(pad) + 1) + pad + 'КонецЦикла;\n';
        case 'forrange': {
          var to3 = (st.inclusive === false)
            ? G.expr({ k: 'bin', op: '-', l: st.to, r: { k: 'num', v: 1 } })
            : G.expr(st.to);
          /* тур 29: у 1С «Для … По …» нет шага — шаг != 1 переводится в Пока
             (как в реальном 1С и пишут); раньше — честный отказ.
             Граница: python range НЕ включает to → вверх: i <= to-1, вниз: i > to */
          var sn1c = stepNum(st.step);
          if (sn1c === null && st.step)
            throwTrans('шаг цикла Для — не числовой литерал (динамический шаг)', '1С');
          if (st.step && sn1c !== 1) {
            var cond3;
            if (sn1c !== null && sn1c < 0) cond3 = st.name + ' > ' + G.expr(st.to);   // строго вниз
            else cond3 = st.name + ' <= ' + to3;
            return c + pad + st.name + ' = ' + G.expr(st.from) + ';\n' +
              pad + 'Пока ' + cond3 + ' Цикл\n' +
              G.emitBlock(st.body.concat([{ k: 'assign', name: st.name, op: '+=', value: st.step }]), indOf(pad) + 1) +
              pad + 'КонецЦикла;\n';
          }
          return c + pad + 'Для ' + st.name + ' = ' + G.expr(st.from) + ' По ' + to3 + ' Цикл\n' +
            G.emitBlock(st.body, indOf(pad) + 1) + pad + 'КонецЦикла;\n';
        }
        case 'forin': throwTrans('цикл for..in', '1С');
        case 'func': {
          var hasRet = JSON.stringify(st.body).indexOf('"k":"return"') >= 0;
          var ps3 = st.params.map(function (p) { return typeof p === 'string' ? p : p.name + ' = ' + G.expr(p.def); });
          return c + pad + (hasRet ? 'Функция ' : 'Процедура ') + st.name + '(' + ps3.join(', ') + ')\n' +
            G.emitBlock(st.body, indOf(pad) + 1) + pad + (hasRet ? 'КонецФункции' : 'КонецПроцедуры') + '\n';
        }
        case 'return': return S('Возврат' + (st.value ? ' ' + G.expr(st.value) : '') + ';');
        case 'break': return S('Прервать;');
        case 'continue': return S('Продолжить;');
        case 'globaldecl': return c;   /* тур 38: цель и так глобальна — пропуск */
        case 'stop': return S('stop();');
        case 'seq': return st.list.map(function (s2) { return G.stmt(s2, pad); }).join('');
        case 'comment': return pad + '// ' + st.text + '\n';
        case 'class': throwTrans('class (ООП)', '1С');
      }
      return c + pad + '// ??? ' + st.k + '\n';
    };
    G.program = function (ast) {
      return ast.body.filter(function (st) { return st && st.k !== 'return'; })
        .map(function (st) { return G.stmt(st, ''); }).join('') + '\n';
    };
    return G;
  }

  var GenJS = function () {
    var Gjs = GenCStyle({
      id: 'javascript', intType: 'let', boolWords: true, nullLit: 'null', stopStmt: 'return;',
      ops: {},
      methods: { append: 'push' },
      lenWrap: function (o) { return 'len(' + o + ')'; },
      inputExpr: function (p, G) { return 'prompt(' + (p ? G.str(p) : '') + ')'; },
      inputStmt: function (t, kind, G) { return t + ' = ' + (kind === 'num' ? 'num(prompt())' : 'prompt()') + ';'; },
      printStmt: function (items, G) {
        /* тур 37: лаконичный Processing-стиль — println()/printn() без str():
           конкатенация в JS сама приводит числа к строке */
        var hasNl = items.some(function (it) { return it.k === '__nl'; });
        var raws = items.filter(function (it) { return it.k !== '__nl'; });
        /* аудит спецификации (после v1.66): при стандартном разделителе « » —
           МНОГОАРГУМЕНТНЫЙ println(a, b, c): рантайм форматирует элементы как
           python (массив — «[1, 2]», словарь — «{'k': 5}»). Конкатенация «+»
           превращала массив в «1,2» — print(s.split(',')) расходился с прямым */
        var dfltSep = raws.length >= 2 && raws.every(function (it, i) {
          return (i % 2) ? (it.k === 'str' && it.v === ' ') : (it.k === '__raw');
        });
        if (dfltSep) {
          return (hasNl ? 'println' : 'printn') + '(' + raws.filter(function (it, i) {
            return !(i % 2);
          }).map(function (it) {
            return it.needParen ? '(' + it.raw + ')' : it.raw;   /* тур 37: атомы без скобок */
          }).join(', ') + ')';
        }
        var parts = raws.map(function (it) {
          if (it.k === 'str') return G.str(it.v);
          return it.needParen ? '(' + it.raw + ')' : it.raw;   /* тур 37: атомы без скобок */
        });
        /* тур 37 (фикс по внешнему ревью): все аргументы числовые при sep='' —
           «+» складывал числа (printn(1, 2) → 3 вместо 12) — "" для конкатенации */
        if (parts.length >= 2 && !items.some(function (it) { return it.k === 'str'; }))
          parts.unshift(G.str(''));
        if (!parts.length) parts = [G.str('')];
        return (hasNl ? 'println' : 'printn') + '(' + parts.join(' + ') + ')';
      },
      funcDecl: function (st) {
        /* тур 48 (kumir→js: «function гипотенуза([object Object]…)»): параметры
           бывают объектами {name, …} — берём имена */
        var ps = st.params.map(function (p) { return typeof p === 'string' ? p : p.name; });
        return 'function ' + st.name + '(' + ps.join(', ') + ')';
      },
      program: function (ast, G) {
        return ast.body.map(function (s) { return G.stmt(s, ''); }).join('') + '\n';
      }
    });
    /* тур 48: [0]*5 → [0, 0, 0, 0, 0] (python-повторение списка; в JS
       «массив × число» — не повторение, а мусор). Большие/нелитеральные —
       честный отказ */
    Gjs.mulRep = function (lst, nE) {
      var n = Number(nE.v);
      if (!(n >= 0 && n === Math.floor(n)) || n > 256 || (lst.items || []).length > 32)
        throwTrans('список × ' + (nE && nE.v) + ' (повторение списка)', 'JavaScript');
      var one = lst.items.map(function (x) { return Gjs.expr(x); });
      var all = [];
      for (var i = 0; i < n; i++) all = all.concat(one);
      return '[' + all.join(', ') + ']';
    };
    return Gjs;
  };

  /* =====================================================================
     Тур 28: списки-литералы → родные массивы/таблицы целевых языков.
     Python/JS — нативные [..]; 1С — Новый Массив + Добавить;
     Pascal — array[0..N-1]; КуМИР — цел/вещ таб a[0:N-1]; C — double a[N];
     Java — double[] a = new double[N]. Индексация всюду 0-базированная —
     как в исходном python/JS (никаких сдвигов индексов при переводе).
     ===================================================================== */
  /** тур 29: числовое значение шага цикла: num 2 → 2, un(-,2) → -2, иначе null */
  function stepNum(st) {
    if (!st) return null;
    if (st.k === 'num' && !st.float) return st.v;
    if (st.k === 'un' && st.op === '-' && st.e && st.e.k === 'num') return -st.e.v;
    return null;
  }
  /** тип элементов списка-литерала: 'int' | 'real' | 'str' | 'bool' | null (смешанные/вложенные) */
  function listLitType(items) {
    var t = null;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var ct = null;
      if (it && it.k === 'num') ct = it.float ? 'real' : 'int';
      else if (it && it.k === 'str') ct = 'str';
      else if (it && it.k === 'bool') ct = 'bool';
      if (!ct) return null;                       // вложенные списки/вызовы — не типизировать
      if (t === null) t = ct;
      else if (t !== ct) {
        if ((t === 'int' && ct === 'real') || (t === 'real' && ct === 'int')) t = 'real';
        else return null;                          // несовместимая смесь
      }
    }
    return t;
  }
  /** есть ли список-литерал в поддереве операторов (внутри функций — отказ) */
  function stmtTreeHasList(stmts) {
    var found = false;
    (function walk(list) {
      if (found || !list) return;
      /* тур 64: list бывает ОДИНОЧНЫМ оператором (then/else из некоторых
         парсеров) и ВЫРАЖЕНИЕМ forin (st.list = {k:'var',…} — вообще не
         операторы): раньше `for b in balls:` внутри функции ронялало перевод
         в Java ошибкой «(list||[]).forEach is not a function» */
      if (!Array.isArray(list)) { if (typeof list !== 'object') return; list = [list]; }
      list.forEach(function (st) {
        if (!st || typeof st !== 'object' || found) return;
        if ((st.k === 'var' || st.k === 'assign') && st.value && st.value.k === 'list') { found = true; return; }
        /* тур 64: «for x in [1,2]:» внутри функции — литерал в итерируемом
           (хойстинга внутри функций нет; раньше этот случай ронжал обход) */
        if (st.k === 'forin' && st.list && st.list.k === 'list') { found = true; return; }
        walk(st.then); walk(st.else); walk(st.body);
        if (st.elifs) st.elifs.forEach(function (e) { walk(e.body); });
        if (st.list && Array.isArray(st.list)) walk(st.list);   // seq-список операторов; forin-выражение — НЕ операторы
      });
    })(stmts);
    return found;
  }
  /** превратить `x = [e1, e2, …]` в маркер __listinit + запомнить массив в G._arrDecls */
  function expandListLits(stmts, G, lang, allow) {
    return (stmts || []).map(function (st) {
      if (!st || typeof st !== 'object') return st;
      if ((st.k === 'var' || st.k === 'assign') && st.value && st.value.k === 'list' &&
          (st.index === undefined || st.index === null)) {
        if (st.op !== '=') throwTrans('список в составном присваивании ' + st.op, lang);
        var items = st.value.items || [];
        if (!items.length) throwTrans('пустой список-литерал — размер массива неизвестен (динамическое наполнение через Добавить/append)', lang);
        var t = listLitType(items);
        if (!t || !allow[t]) throwTrans(t ? ('список с элементами типа «' + t + '»') : 'список со смешанными или неизвестными элементами (в литерале — константы одного типа)', lang);
        G._arrDecls = G._arrDecls || {};
        /* тур 30: повторное присваивание списка-литерала другой длины молча
           переполняло массив (индекс вне диапазона при выполнении) — честный отказ */
        if (G._arrDecls[st.name] && G._arrDecls[st.name].n !== items.length)
          throwTrans('повторное присваивание списку «' + st.name + '» другой длины (размер массива ' + lang + ' фиксирован)', lang);
        G._arrDecls[st.name] = { n: items.length, t: t };
        return { k: '__listinit', name: st.name, items: items, line: st.line, comment: st.comment };
      }
      var st2 = st;
      if (st2.then) st2.then = expandListLits(st2.then, G, lang, allow);
      if (st2.else) st2.else = expandListLits(st2.else, G, lang, allow);
      if (st2.elifs) st2.elifs.forEach(function (e) { e.body = expandListLits(e.body, G, lang, allow); });
      if (st2.body) st2.body = expandListLits(st2.body, G, lang, allow);
      /* тур 30: «.list» — массив утверждений только у seq; у forin это ВЫРАЖЕНИЕ
         перебираемого списка (рекурсия падала «.map is not a function» —
         перевод for..in по списку не работал ни для одного типизированного языка) */
      if (st2.k === 'seq') st2.list = expandListLits(st2.list, G, lang, allow);
      return st2;
    });
  }
  /** тур 30: for..in по списку-ЛИТЕРАЛУ — литерал поднимается во временную
      переменную __lit<N> (её превращает в массив обычный expandListLits),
      а цикл переводится индексным по переменной. Применяется до expandListLits. */
  function hoistForinLits(stmts, G) {
    var out = [];
    (stmts || []).forEach(function (st) {
      if (!st || typeof st !== 'object') { out.push(st); return; }
      if (st.body) st.body = hoistForinLits(st.body, G);
      if (st.then) st.then = hoistForinLits(st.then, G);
      if (st.else) st.else = hoistForinLits(st.else, G);
      if (st.elifs) st.elifs.forEach(function (el) { el.body = hoistForinLits(el.body, G); });
      if (st.k === 'seq') { st.list = hoistForinLits(st.list, G); out.push(st); return; }
      if (st.k === 'forin' && st.list && st.list.k === 'list') {
        G._litn = (G._litn || 0) + 1;
        var nm = '__lit' + G._litn;
        out.push({ k: 'var', name: nm, op: '=', value: st.list, line: st.line });
        st.list = { k: 'var', name: nm, line: st.line };
      }
      out.push(st);
    });
    return out;
  }
  /* ═══ тур 64: динамические списки python → массивы java (ООП-режим) ═══
     Паттерн «x = []» + «x.append(…)» (+наполнение в for range) + «for..in x»/
     «len(x)» — типичный ООП-скетч (шарики: список объектов). java-подмножество
     МультиКода массивов не меняет размер → массив с inferred размером +
     счётчик наполнения: append → «x[x__cnt] = e; x__cnt++;», for..in/len —
     по счётчику. Поддерживаются простые формы; сложные — честный отказ. */
  function lcaClass(a, b, map) {
    var chain = function (c) { var r = [c]; var g = {}; while (map[c] && map[c].extends && !g[c]) { g[c] = 1; c = map[c].extends; r.push(c); } return r; };
    var ca = chain(a), cb = chain(b);
    for (var i = 0; i < ca.length; i++) if (cb.indexOf(ca[i]) >= 0) return ca[i];
    return null;
  }
  /** перезапись len(x) → x__cnt в выражении */
  function dynRewriteLen(e, dyn) {
    if (!e || typeof e !== 'object') return e;
    if (e.k === 'call' && e.name === 'len' && e.args && e.args.length === 1 &&
        e.args[0].k === 'var' && dyn[e.args[0].name])
      return { k: 'var', name: dyn[e.args[0].name].cnt };
    ['l', 'r', 'e', 'a', 'b', 'c', 'obj', 'i', 'cond', 'value', 'from', 'to', 'step'].forEach(function (k2) {
      if (e[k2]) e[k2] = dynRewriteLen(e[k2], dyn);
    });
    if (e.args) e.args = e.args.map(function (x2) { return dynRewriteLen(x2, dyn); });
    if (e.items) e.items = e.items.map(function (x2) { return dynRewriteLen(x2, dyn); });
    return e;
  }
  /** вернуть map имя → {type,sizeExpr,cnt} либо бросить отказ; мутирует тела */
  function dynArraysJava(mainStmts, funcs, classes, G) {
    var dyn = {}, order = [];
    mainStmts.forEach(function (st) {
      if (st && st.k === 'assign' && !st.index && st.value && st.value.k === 'list' &&
          !(st.value.items || []).length && !dyn[st.name]) {
        dyn[st.name] = { cnt: '__cnt_' + st.name, type: null, sizeExpr: '0', appends: [] };
        order.push(st.name);
      }
    });
    if (!order.length) return dyn;
    var refuse = null;
    function rf(msg) { if (!refuse) refuse = msg; }
    /* 1) скан наполнения */
    function scan(body, loop) {
      (body || []).forEach(function (st) {
        if (!st || typeof st !== 'object') return;
        if (st.k === 'seq') { scan(st.list, loop); return; }
        if (st.k === 'expr' && st.e && st.e.k === 'method' && st.e.obj && st.e.obj.k === 'var' && dyn[st.e.obj.name]) {
          if (st.e.name === 'append' && st.e.args && st.e.args.length === 1) {
            dyn[st.e.obj.name].appends.push({ arg: st.e.args[0], loop: loop || null, line: st.line });
          } else rf('метод «' + st.e.name + '» у списка «' + st.e.obj.name + '» (поддержан только append)');
          return;
        }
        if ((st.k === 'assign' || st.k === 'propassign' || st.k === 'var') && st.name && dyn[st.name] &&
            !(st.value && st.value.k === 'list' && !(st.value.items || []).length))
          rf('повторное присваивание списка «' + st.name + '»');   /* само «x = []» — не повтор */
        if (st.k === 'forrange') { scan(st.body, st); return; }
        if (st.k === 'while' || st.k === 'dowhile') {
          /* десугаренный for range (desugarFVA: для java-цели for range →
             «__itvN = from; while (__itvN < TO) {…}») — распознаём как цикл
             наполнения с границей TO */
          var dm = st.cond && st.cond.k === 'bin' && (st.cond.op === '<' || st.cond.op === '<=') &&
            st.cond.l && st.cond.l.k === 'var' && /^__itv/.test(st.cond.l.name);
          if (st.k === 'while' && dm) scan(st.body, { __fr: true, to: st.cond.r });
          else scan(st.body, 'WHILE');
          return;
        }
        if (st.k === 'forin') { scan(st.body, loop); return; }
        ['body', 'then', 'else'].forEach(function (kk) { if (st[kk]) scan(st[kk], loop); });
        if (st.elifs) st.elifs.forEach(function (el) { scan(el.body, loop); });
      });
    }
    scan(mainStmts, null);
    funcs.forEach(function (f) { scan(f.body, null); });
    classes.forEach(function (cl) { (cl.methods || []).forEach(function (m) { scan(m.body, null); }); });
    if (refuse) throwTrans(refuse + ' — динамический список не переводится в Java', 'Java');
    /* 2) размер и тип */
    order.forEach(function (n) {
      var d = dyn[n];
      var loops = {}, direct = 0;
      d.appends.forEach(function (a) {
        if (!a.loop) { direct++; return; }
        if (typeof a.loop === 'string') { rf('наполнение списка «' + n + '» внутри while'); return; }
        loops[a.loop.__dynId = a.loop.__dynId || ('L' + Object.keys(loops).length)] = a.loop;
      });
      var lps = Object.keys(loops).map(function (k2) { return loops[k2]; });
      if (lps.length > 1) rf('наполнение списка «' + n + '» в нескольких циклах');
      var size = '0';
      if (lps.length === 1) {
        var fr = lps[0];
        var toE = fr.__fr ? fr.to : fr.to;
        var from0 = fr.__fr || !fr.from || (fr.from.k === 'num' && Number(fr.from.v) === 0);
        var step1 = fr.__fr || !fr.step || (fr.step.k === 'num' && Number(fr.step.v) === 1);
        var toOk = toE && ((toE.k === 'num') || (toE.k === 'var'));
        if (!from0 || !step1 || !toOk) rf('границы цикла наполнения «' + n + '» — только «for i in range(0, N)» с шагом 1 (N — число или глобальная переменная)');
        else size = toE.k === 'num' ? String(Number(toE.v)) : toE.name;
      }
      if (direct) size = (size === '0' ? '' : size + ' + ') + direct;
      if (size === '') size = '0';
      d.sizeExpr = size;
      var t = null;
      d.appends.forEach(function (a) {
        var t2 = null;
        var e = a.arg;
        if (e && e.k === 'call' && G.classNames && G.classNames[e.name]) t2 = e.name;
        else if (e && e.k === 'str') t2 = 'String';
        else if (e && e.k === 'num') t2 = 'double';
        else if (e && e.k === 'bin' && (e.op === '+' || e.op === '-' || e.op === '*' || e.op === '/')) t2 = 'double';
        if (t2 === null) rf('элемент списка «' + n + '» — неподдерживаемого вида');
        else if (t === null) t = t2;
        else if (t !== t2) {
          var lc = lcaClass(t, t2, G._clsMap || {});
          if (lc) t = lc;
          else rf('смешанные элементы списка «' + n + '» (' + t + ' и ' + t2 + ')');
        }
      });
      d.type = t || 'double';
    });
    if (refuse) throwTrans(refuse + ' — динамический список не переводится в Java', 'Java');
    /* 3) перезапись тел: append → индексная запись; for..in → for range по счётчику */
    function rewrite(body) {
      var out = [];
      (body || []).forEach(function (st) {
        if (!st || typeof st !== 'object') { out.push(st); return; }
        ['value', 'cond', 'e', 'index'].forEach(function (kk) { if (st[kk]) st[kk] = dynRewriteLen(st[kk], dyn); });
        if (st.args) st.args = st.args.map(function (x3) { return dynRewriteLen(x3, dyn); });
        if (st.k === 'seq') { st.list = rewrite(st.list); out.push(st); return; }
        if (st.k === 'expr' && st.e && st.e.k === 'method' && st.e.name === 'append' &&
            st.e.obj && st.e.obj.k === 'var' && dyn[st.e.obj.name]) {
          var d = dyn[st.e.obj.name];
          out.push({ k: 'assign', name: st.e.obj.name, index: { k: 'var', name: d.cnt }, op: '=',
            value: dynRewriteLen(st.e.args[0], dyn), line: st.line });
          out.push({ k: 'assign', name: d.cnt, op: '=',
            value: { k: 'bin', op: '+', l: { k: 'var', name: d.cnt }, r: { k: 'num', v: 1 } }, line: st.line });
          return;
        }
        if (st.k === 'assign' && !st.index && st.value && st.value.k === 'list' &&
            !(st.value.items || []).length && dyn[st.name])
          return;   /* «x = []» — массив объявляется отдельно (тур 64) */
        if (st.k === 'forin' && st.list && st.list.k === 'var' && dyn[st.list.name]) {
          var d2 = dyn[st.list.name];
          G._dynIt = (G._dynIt || 0) + 1;
          var iv = '__it' + G._dynIt;
          var lv = st.name;
          var nb = [{ k: 'assign', name: lv, op: '=',
            value: { k: 'index', obj: { k: 'var', name: st.list.name }, i: { k: 'var', name: iv } } }].concat(st.body || []);
          out.push({ k: 'forrange', name: iv, from: { k: 'num', v: 0 }, to: { k: 'var', name: d2.cnt },
            step: null, inclusive: false, __declVar: 'int', body: rewrite(nb), line: st.line });
          return;
        }
        if (st.k === 'forrange') { st.body = rewrite(st.body); out.push(st); return; }
        ['body', 'then', 'else'].forEach(function (kk) { if (st[kk] && Array.isArray(st[kk])) st[kk] = rewrite(st[kk]); });
        if (st.elifs) st.elifs.forEach(function (el) { el.body = rewrite(el.body); });
        out.push(st);
      });
      return out;
    }
    mainStmts.forEach(function (st, i2) { mainStmts[i2] = st; });
    var nm = rewrite(mainStmts);
    mainStmts.length = 0;
    Array.prototype.push.apply(mainStmts, nm);
    funcs.forEach(function (f) { f.body = rewrite(f.body); });
    classes.forEach(function (cl) { (cl.methods || []).forEach(function (m) { m.body = rewrite(m.body); }); });
    return dyn;
  }
  /** отказ за списки внутри функций (там нет хойстинга деклараций) */
  function refuseListsInFuncs(funcs, lang) {
    (funcs || []).forEach(function (f) {
      if (stmtTreeHasList(f.body)) throwTrans('списки-литералы внутри функций', lang);
    });
  }

  /* =====================================================================
     Pascal и КуМИР генераторы (begin/end и нач/кон)
     ===================================================================== */
  function GenPascal() {
    var G = makeGen('pascal');
    G.comment = '//';
    G.ind = '  ';
    G.ops = { '==': ' = ', '!=': ' <> ', '&&': ' and ', '||': ' or ', '!': 'not ', '//': ' div ', '%': ' mod ' };
    G.wordOps = { '&&': ' and ', '||': ' or ', '!': 'not ' };
    /* тур 29: в Pascal and/or/not имеют ПРИОРИТЕТ УМНОЖЕНИЯ — «x>3 and x<5» это
       синтаксическая ошибка; операнды-сравнения всегда оборачиваем скобками */
    G.exprParens = function (e) {
      return (e && e.k === 'bin' && ['==', '!=', '<', '>', '<=', '>='].indexOf(e.op) >= 0)
        ? '(' + G.expr(e) + ')' : G.expr(e);
    };
    G.bool = function (b) { return b ? 'True' : 'False'; };
    G.nullLit = function () { return 'nil'; };
    /* тур 31, задание 8: \n в строке → конкатенация с chr(10) — раньше литерал
       «…#10#13…» попадал ВНУТРЬ кавычек и печатался как текст (мусор в выводе) */
    G.str = function (s) {
      s = String(s);
      if (s.indexOf('\n') < 0) return "'" + s.replace(/'/g, "''") + "'";
      var parts = s.split('\n').map(function (p2) { return "'" + p2.replace(/'/g, "''") + "'"; });
      /* пустые части опускаем: 'a' + chr(10) + '' → 'a' + chr(10) */
      var out2 = [];
      parts.forEach(function (p3, i3) {
        if (i3) out2.push('chr(10)');
        if (p3 !== "''" || parts.length === 1) out2.push(p3);
      });
      return out2.join(' + ');
    };
    G.list = function () { throwTrans('списки-литералы', 'Pascal'); };
    G.power = function (a, b) { return 'pow(' + a + ', ' + b + ')'; };   // тур 29: в API рантайма — pow (Power падал «power is not defined»)
    G.intdiv = function (l, r) { return '(' + l + ') div (' + r + ')'; };
    G.len = function (o) { return 'length(' + o + ')'; };
    /* тур 31 (аудит №24): len(x) в пользовательском коде → length(x) —
       встроенная Pascal; len() валиден только внутри IDE */
    G.callHook = function (e) {
      if (e && e.k === 'call' && String(e.name).toLowerCase() === 'len')
        return 'length(' + (e.args || []).map(function (a) { return G.expr(a); }).join(', ') + ')';
      return null;
    };
    G.call = function (n, args) { return n + '(' + args.join(', ') + ')'; };
    G.index = function (o, i) { return o + '[' + i + ']'; };
    G.ternary = function (c, a, b) { return 'iff(' + c + ', ' + a + ', ' + b + ')'; };   // iff есть в рантайме
    G.inputExpr = function () { throwTrans('ввод в выражениях', 'Pascal'); };
    G.dot = '.';
    G.emitBlock = function (stmts, ind) {
      var pad = new Array(ind + 1).join(G.ind), out = '';
      stmts.forEach(function (st) { out += G.stmt(st, pad); });
      if (!stmts.length) out += pad + '{ пусто }\n';
      return out;
    };
    G.stmt = function (st, pad) {
      var c = st.comment ? pad + '{ ' + st.comment + ' }\n' : '';
      function S(s) { return c + pad + s + '\n'; }
      var inner = pad + G.ind;
      switch (st.k) {
        case '__listinit':   // тур 28: заполнение array[0..N-1] поэлементно
          return (st.items || []).map(function (it, i2) {
            return c + pad + st.name + '[' + i2 + '] := ' + G.expr(it) + ';\n';
          }).join('');
        case 'var': case 'assign':
          // тернарник в присваивании → if/else (школьный стиль, ветви вычисляются лениво)
          if (st.value && st.value.k === 'ternary' && st.op === '=' &&
              (st.index === undefined || st.index === null) && /^[A-Za-z_][A-Za-z0-9_]*$/.test(st.name || '')) {
            return c + pad + 'if ' + G.expr(st.value.c) + ' then\n' +
              inner + st.name + ' := ' + G.expr(st.value.a) + '\n' +
              pad + 'else\n' +
              inner + st.name + ' := ' + G.expr(st.value.b) + ';\n';
          }
          var val = G.expr(st.value);
          /* тур 38: var-узлы без op (инициализация for «int i = 0» из java/c)
             раньше давали «i := i + 0» — op undefined ≠ '=' */
          if (st.op && st.op !== '=') val = st.name + ' ' + pascalAugLhs(st) + ' ' + val;
          if (st.index !== undefined && st.index !== null)
            return S(st.name + '[' + G.expr(st.index) + '] := ' + val + ';');
          return S(st.name + ' := ' + val + ';');
        case 'del': return S('del ' + G.expr(st.target) + ';');   /* тур 58 */
        case 'expr': return S(G.expr(st.e) + ';');
        case 'print': {
          var sepE2 = (st.opts && st.opts.sep !== undefined && st.opts.sep !== null) ? st.opts.sep : ' ';
          var sepItems = [];
          st.args.forEach(function (a, i) {
            if (i && sepE2 !== '') sepItems.push(G.str(sepE2));
            sepItems.push(G.expr(a));
          });
          return S((st.opts && st.opts.nl === false ? 'Write' : 'WriteLn') + '(' + sepItems.join(', ') + ');');
        }
        case 'printf': {
          var parts = splitFmt(st.fmt, st.args, G);
          var lastNlP = parts.length && parts[parts.length - 1] && parts[parts.length - 1].k === '__nl';
          if (lastNlP) parts = parts.slice(0, -1);
          var rawP = parts.map(function (p) { return (p && p.k === '__nl') ? 'chr(10)' : p; }).join(' + ');
          return S((lastNlP ? 'WriteLn(' : 'Write(') + rawP + ');');
        }
        case 'input': {
          var out2 = '';
          st.targets.forEach(function (t) { out2 += pad + 'ReadLn(' + t + ');\n'; });
          return c + out2;
        }
        case 'if': {
          /* тур 29: перед else/else if в Pascal «;» НЕ ставится (эмитился — ломал
             ветвление); если else НЕТ — «;» обязана остаться (иначе склейка операторов) */
          var hasEl = (st.elifs && st.elifs.length) || (st.else && st.else.length);
          var s = c + pad + 'if ' + G.expr(st.cond) + ' then\n' +
            (hasEl ? stripLast(pascalBody(G, st.then, inner)) : pascalBody(G, st.then, inner));
          st.elifs.forEach(function (el, ei) {
            var nextEl = ei < st.elifs.length - 1 || (st.else && st.else.length);
            s += pad + 'else if ' + G.expr(el.cond) + ' then\n' +
              (nextEl ? stripLast(pascalBody(G, el.body, inner)) : pascalBody(G, el.body, inner));
          });
          if (st.else && st.else.length) s += pad + 'else\n' + pascalBody(G, st.else, inner);
          return s;
        }
        case 'while': return c + pad + 'while ' + G.expr(st.cond) + ' do\n' + pascalBody(G, st.body, inner);
        case 'dowhile':
          return c + pad + 'repeat\n' + G.emitBlock(st.body, indOf3(pad) + 1) + pad + 'until ' + G.expr(st.cond) + ';\n';
        case 'for': case 'forrange': case 'forin':
          return c + G.forLoop(st, pad);
        case 'func': {
          var isFunc = st.retName || hasReturn(st);
          var prevFn = G._fnName;
          G._fnName = isFunc ? st.name : null;
          /* тур 38 (реальный скетч вскрыл): локальные переменные функции — в
             локальной var-секции (Pascal требует объявлений; раньше java→pascal
             падал «Переменная «i» не определена»). Глобальные (G._pascalGlobals)
             и параметры НЕ переобъявляются — иначе локаль затенила бы глобаль. */
          var vL = collectVars(st.body);
          pascalNameIters(st.body, G, vL);   // it_N для for..in внутри функции — тоже локальная переменная
          var prmSet = {};
          st.params.forEach(function (p) { prmSet[typeof p === 'string' ? p : p.name] = 1; });
          var gSetL = G._pascalGlobals || {};
          var locD = Object.keys(vL.names).filter(function (n) { return !prmSet[n] && !gSetL[n]; })
            .map(function (n) { return '  ' + n + ': ' + (vL.strs[n] ? 'string' : (vL.floats[n] ? 'real' : 'integer')) + ';'; });
          var out = c + pad + (isFunc ? 'function' : 'procedure') + ' ' + st.name +
            '(' + st.params.map(function (p) { return (typeof p === 'string' ? p : p.name) + ': Double'; }).join('; ') + ')' +
            (isFunc ? ': Double' : '') + ';\n' +
            (locD.length ? pad + 'var\n' + locD.join('\n') + '\n' : '') +
            pad + 'begin\n' + G.emitBlock(st.body, indOf3(pad) + 1) + pad + 'end;\n';
          G._fnName = prevFn;
          return out;
        }
        case 'return':
          /* тур 29: «имя := v» без выхода НЕ прерывает функцию — остаток тела
             затирал результат; begin…Exit; end — чтобы Exit не выпадал из then-ветки */
          if (st.value && G._fnName)
            return c + pad + 'begin\n' + inner + G._fnName + ' := ' + G.expr(st.value) + ';\n' + inner + 'Exit;\n' + pad + 'end;\n';
          return S('Exit;');
        case 'break': return S('Break;');
        case 'continue': return S('Continue;');
        case 'globaldecl': return c;   /* тур 38: цель и так глобальна — пропуск */
        case 'stop': return S('Exit;');
        case 'seq': return st.list.map(function (s2) { return G.stmt(s2, pad); }).join('');
        case 'comment': return pad + '{ ' + st.text + ' }\n';
      }
      return c + pad + '{ ??? ' + st.k + ' }\n';
    };
    G.forLoop = function (st, pad) {
      var inner = pad + G.ind;
      var body = pascalBody(G, st.body, inner);
      if (st.k === 'forrange') {
        /* тур 29: границы python range (to НЕ включается) → pascal for to/downto
           (граница включается) компенсируем ∓1; отрицательный шаг произвольного
           размера раньше зацикливался (while <= на убывании) */
        var snP = stepNum(st.step);
        var toExcl = st.inclusive === false;
        /* тур 31 (аудит №19): шаг-ПЕРЕМЕННАЯ раньше молча считался положительным
           (цикл не выполнялся) — честный отказ, семантику в while не спрятать */
        if (snP === null && st.step)
          throwTrans('шаг цикла for — не числовой литерал (динамический шаг)', 'Pascal');
        if (snP === 1 || snP === null && !st.step) {
          return pad + 'for ' + st.name + ' := ' + G.expr(st.from) + ' to ' +
            G.expr(toExcl ? { k: 'bin', op: '-', l: st.to, r: { k: 'num', v: 1 } } : st.to) +
            ' do\n' + body;
        }
        if (snP === -1) {
          return pad + 'for ' + st.name + ' := ' + G.expr(st.from) + ' downto ' +
            G.expr(toExcl ? { k: 'bin', op: '+', l: st.to, r: { k: 'num', v: 1 } } : st.to) + ' do\n' + body;
        }
        // произвольный шаг → while (вниз — условие «>», вверх — «<=»)
        var condP = (snP !== null && snP < 0)
          ? st.name + ' > ' + G.expr(st.to)
          : st.name + ' <= ' + G.expr(toExcl ? { k: 'bin', op: '-', l: st.to, r: { k: 'num', v: 1 } } : st.to);
        return pad + st.name + ' := ' + G.expr(st.from) + ';\n' +
          pad + 'while ' + condP + ' do\n' +
          pascalBody(G, st.body.concat([{ k: 'assign', name: st.name, op: '+=', value: st.step }]), inner);
      }
      if (st.k === 'for') {
        return pad + '{ цикл C-стиля переведён вручную }\n' + pad + 'while ' + G.expr(st.cond) + ' do\n' +
          pascalBody(G, [st.init].concat(st.body, [st.update]), inner);
      }
      // forin → индексный цикл
      G.itn = (G.itn || 0) + 1;
      var ivp = st.itName || 'it_' + G.itn;
      return pad + 'for ' + ivp + ' := 0 to ' + G.len(G.expr(st.list)) + ' - 1 do\n' +
        pascalBody(G, [{ k: 'assign', name: st.name, op: '=', value: { k: 'index', obj: st.list, i: { k: 'var', name: ivp } } }].concat(st.body), inner);
    };
    function indOf3(pad) { return Math.round(pad.length / G.ind.length); }
    G.program = function (ast) {
      var funcs = ast.body.filter(function (s) { return s.k === 'func'; });
      var mainStmts = ast.body.filter(function (s) { return s.k !== 'func'; });
      // тур 28: списки-литералы → array[0..N-1] (в функциях — честный отказ)
      refuseListsInFuncs(funcs, 'Pascal');
      mainStmts = hoistForinLits(mainStmts, G);   // тур 30: for..in по литералу → временный массив
      mainStmts = expandListLits(mainStmts, G, 'Pascal', { int: 1, real: 1, str: 1 });
      var v = collectVars(mainStmts);
      /* тур 30: счётчики for..in объявляются в var-секции (Pascal требует
         объявления); имена назначаются предпроходом в порядке эмитта */
      pascalNameIters(mainStmts, G, v);
      G._pascalGlobals = v.names;   /* тур 38: функции не переобъявляют глобали (затенение) */
      var PT = { int: 'integer', real: 'real', str: 'string', bool: 'boolean' };
      var decls = Object.keys(v.names).map(function (n) {
        if (G._arrDecls && G._arrDecls[n])
          return '  ' + n + ': array[0..' + (G._arrDecls[n].n - 1) + '] of ' + PT[G._arrDecls[n].t] + ';';
        return '  ' + n + ': ' + (v.strs[n] ? 'string' : (v.floats[n] ? 'real' : 'integer')) + ';';
      });
      /* тур 40 (задание 1): без заголовка «program Translated;» — это бойлерплейп,
         не синтаксис (наши примеры на Pascal тоже без него; var/begin/end — сам
         синтаксис языка, их сохраняем) */
      return (decls.length ? 'var\n' + decls.join('\n') + '\n' : '') + '\n' +
        funcs.map(function (f) { return G.stmt(f, ''); }).join('\n') +
        'begin\n' + mainStmts.map(function (s) { return G.stmt(s, '  '); }).join('') + 'end.\n';
    };
    return G;
  }
  /* тур 29: убрать хвостовую «;\n» — для then-ветки перед else */
  function stripLast(s) {
    return /;\n$/.test(s) ? s.slice(0, -2) + '\n' : s;
  }
  /* тур 30: имена счётчиков for..in для var-секции Pascal — обход в том же
     порядке, в каком генератор эмитит операторы (тогда itName = it_1..it_N) */
  function pascalNameIters(stmts, G, v) {
    (stmts || []).forEach(function (st) {
      if (!st || typeof st !== 'object') return;
      if (st.k === 'forin' && !st.itName) {
        G.itn = (G.itn || 0) + 1;
        st.itName = 'it_' + G.itn;
        if (v) v.names[st.itName] = 1;
      }
      ['body', 'then', 'else'].forEach(function (kk) { if (st[kk]) pascalNameIters(st[kk], G, v); });
      if (st.k === 'seq' && st.list) pascalNameIters(st.list, G, v);
      if (st.elifs) st.elifs.forEach(function (el) { pascalNameIters(el.body, G, v); });
    });
  }
  function pascalAugLhs(st) {
    return { '+=': '+', '-=': '-', '*=': '*', '/=': '/' }[st.op] || '+';
  }
  function pascalBody(G, stmts, inner) {
    if (stmts.length === 1 && stmts[0].k !== 'if' && stmts[0].k !== 'while' && stmts[0].k !== 'for' && stmts[0].k !== 'forrange' && stmts[0].k !== 'forin' && stmts[0].k !== 'seq') {
      return inner + G.stmt(stmts[0], '').trim() + '\n';
    }
    return inner + 'begin\n' + G.emitBlock(stmts, 2) + inner + 'end;\n';
  }
  function hasReturn(st) {
    return (st.body || []).some(function (s) { return s.k === 'return' && s.value; }) ||
      JSON.stringify(st).indexOf('"k":"return"') >= 0;
  }

  function GenKumir() {
    var G = makeGen('kumir');
    G.comment = '|';
    G.ind = '  ';
    G.ops = { '==': ' = ', '!=': ' <> ', '&&': ' и ', '||': ' или ', '!': 'не ', '//': ' div ', '%': ' mod ' };
    G.wordOps = { '&&': ' и ', '||': ' или ', '!': 'не ' };
    G.bool = function (b) { return b ? 'да' : 'нет'; };
    G.nullLit = function () { return '0'; };
    /* тур 31, задание 8: перевод строки в литерале — честный отказ (было: пробел молча) */
    G.str = function (s) {
      s = String(s);
      if (/\n/.test(s)) throwTrans('строки с переводом строки (\\n)', 'КуМИР');
      return '"' + s.replace(/"/g, '""') + '"';
    };
    G.list = function () { throwTrans('списки-литералы в выражениях', 'КуМИР'); };   // тур 28: в операторах — таблицы (ниже)
    G.intdiv = function (l, r) { return '(' + l + ') div (' + r + ')'; };
    G.power = function (a, b) { throwTrans('возведение в степень **', 'КуМИР'); };
    G.len = function (o) { throwTrans('len', 'КуМИР'); };
    G.call = function (n, args) { return n + '(' + args.join(', ') + ')'; };
    G.index = function (o, i) { return o + '[' + i + ']'; };   // тур 28: a[i] — парсер и рантайм КуМИР умеют таблицы
    G.callHook = function (e) {   // тур 29
      if (e.name === '__slice' && e.args && e.args.length >= 3) {
        var o = G.expr(e.args[0]);
        var a = (!e.args[1] || e.args[1].k === 'null') ? '0' : G.expr(e.args[1]);
        var b = (!e.args[2] || e.args[2].k === 'null') ? 'len(' + o + ')' : G.expr(e.args[2]);
        var st2 = (!e.args[3] || e.args[3].k === 'null') ? '1' : G.expr(e.args[3]);
        return '__slice(' + o + ', ' + a + ', ' + b + ', ' + st2 + ')';
      }
      return null;
    };
    G.ternary = function () { throwTrans('тернарный оператор в выражении (в присваивании он переводится как если/иначе)', 'КуМИР'); };
    G.inputExpr = function () { throwTrans('ввод в выражениях', 'КуМИР'); };
    G.dot = '.';
    G.emitBlock = function () { return ''; }; // переопределяется ниже
    G.stmt = function (st, pad) {
      var c = st.comment ? pad + '| ' + st.comment + '\n' : '';
      function S(s) { return c + pad + s + '\n'; }
      switch (st.k) {
        case '__listinit':   // тур 28: заполнение таблицы a[0:N-1] поэлементно
          return (st.items || []).map(function (it, i2) {
            return c + pad + st.name + '[' + i2 + '] := ' + G.expr(it) + '\n';
          }).join('');
        case 'var': case 'assign': {
          if (st.k === 'var' && (st.value === undefined || st.value === null)) return c; // объявление — уже в шапке
          // тернарник в присваивании → если/иначе (ветви вычисляются лениво)
          if (st.value && st.value.k === 'ternary' && st.op === '=' && !st.index) {
            return c + pad + 'если ' + G.expr(st.value.c) + ' то\n' +
              pad + G.ind + st.name + ' := ' + G.expr(st.value.a) + '\n' +
              pad + 'иначе\n' +
              pad + G.ind + st.name + ' := ' + G.expr(st.value.b) + '\n' +
              pad + 'все\n';
          }
          var v = G.expr(st.value);
          var aop = { '+=': '+', '-=': '-', '*=': '*' }[st.op];
          if (aop) v = st.name + ' ' + aop + ' ' + v;
          if (st.index !== undefined && st.index !== null)
            return S(st.name + '[' + G.expr(st.index) + '] := ' + v);
          return S(st.name + ' := ' + v);
        }
        case 'del': return S('удалить ' + G.expr(st.target));   /* тур 58 */
        case 'expr': return S(G.expr(st.e));
        case 'print': {
          var sepE3 = (st.opts && st.opts.sep !== undefined && st.opts.sep !== null) ? st.opts.sep : ' ';
          var parts3 = [];
          /* тур 31, задание 8 (фаззинг): C-«cout << x << endl» даёт аргумент-строку
             '\n' с флагом __nl — раньше G.str('\n') честно отказывал («строки с
             переводом строки»), хотя весь вывод целиком переносимый. Теперь:
             маркер → «нс» прямо в списке вывода (и в середине тоже). */
          var realArgs = st.args.filter(function (a) { return !(a && a.k === 'str' && a.__nl); });
          var nlTrail = st.args.length && st.args[st.args.length - 1] && st.args[st.args.length - 1].k === 'str' && st.args[st.args.length - 1].__nl;
          var hadNl3 = st.args.some(function (a) { return a && a.k === 'str' && a.__nl; });
          realArgs.forEach(function (a, i) {
            if (i && sepE3 !== '') parts3.push(G.str(sepE3));
            parts3.push(G.expr(a));
            /* серединный __nl-аргумент → нс на своей позиции */
            var ai = st.args.indexOf(a);
            if (st.args[ai + 1] && st.args[ai + 1].k === 'str' && st.args[ai + 1].__nl && st.args[ai + 1] !== st.args[st.args.length - 1])
              parts3.push('нс');
          });
          var nl3 = (st.opts && st.opts.nl !== false && !hadNl3) || (nlTrail && st.opts && st.opts.nl === false) ? ', нс' : '';
          if (!parts3.length && hadNl3) parts3.push('нс');
          return S('вывод ' + parts3.join(', ') + nl3);
        }
        case 'printf': {
          var parts = splitFmt(st.fmt, st.args, G);
          var hasNl2 = parts.some(function (p) { return p && p.k === '__nl'; });
          var textParts = parts.filter(function (p) { return !p || p.k !== '__nl'; });
          return S('вывод ' + textParts.join(', ') + (hasNl2 ? ', нс' : ''));
        }
        case 'input': {
          var out2 = '';
          st.targets.forEach(function (t) { out2 += pad + 'ввод ' + t + '\n'; });
          return c + out2;
        }
        case 'if': {
          /* тур 29: elif-цепочка — раньше ветви elif МОЛЧА ПРОПАДАЛИ из кода!
             иначе → вложенные если…все (канон КуМИРа: у КАЖДОЙ если своё «все») */
          var kIf = function (cond, thenBody, elifs, elseBody, p2) {
            var r = p2 + 'если ' + G.expr(cond) + '\n' + p2 + '  то\n' +
              kumirBody(G, thenBody, p2 + '    ');
            if (elifs && elifs.length) {
              r += p2 + '  иначе\n' + kIf(elifs[0].cond, elifs[0].body, elifs.slice(1), elseBody, p2 + '    ');
            } else if (elseBody) {
              r += p2 + '  иначе\n' + kumirBody(G, elseBody, p2 + '    ');
            }
            return r + p2 + 'все\n';
          };
          return c + kIf(st.cond, st.then, st.elifs, st.else && st.else.length ? st.else : null, pad);
        }
        case 'while':
          return c + pad + 'нц пока ' + G.expr(st.cond) + '\n' + kumirBody(G, st.body, pad + '  ') + pad + 'кц\n';
        case 'forrange': {
          /* тур 29: «нц для … до B шаг C» — B ВКЛЮЧИТЕЛЬНО в КуМИРе; python range — исключает
             верхнюю границу → для шага +1/-1 эмитим to∓1; отрицательный шаг раньше давал
             лишнюю итерацию (range(5,0,-2) → 8 вместо 9) */
          var sn = stepNum(st.step);
          /* тур 31 (аудит №19): динамический шаг в «нц для» — честный отказ */
          if (sn === null && st.step)
            throwTrans('шаг цикла — не числовой литерал (динамический шаг)', 'КуМИР');
          var adj = st.inclusive === false ? (sn !== null && sn < 0 ? 1 : -1) : 0;
          var toAdj = adj ? { k: 'bin', op: adj < 0 ? '-' : '+', l: st.to, r: { k: 'num', v: 1 } } : st.to;
          return c + pad + 'нц для ' + st.name + ' от ' + G.expr(st.from) + ' до ' + G.expr(toAdj) +
            (st.step ? ' шаг ' + G.expr(st.step) : '') + '\n' + kumirBody(G, st.body, pad + '  ') + pad + 'кц\n';
        }
        case 'for': {
          // C-цикл for(init; cond; update) → init + нц пока + update в конце тела
          var pre = st.init ? G.stmt(st.init, pad) : '';
          return pre + c + pad + 'нц пока ' + G.expr(st.cond) + '\n' +
            kumirBody(G, st.body.concat(st.update ? [st.update] : []), pad + '  ') + pad + 'кц\n';
        }
        case 'forin': case 'dowhile':
          throwTrans('этот вид цикла', 'КуМИР');
        case 'func': {
          var hasRet = st.retName || JSON.stringify(st).indexOf('"k":"return"') >= 0;
          return c + pad + 'алг ' + (hasRet ? 'вещ ' : '') + st.name + '(' +
            st.params.map(function (p) { return 'арг вещ ' + (typeof p === 'string' ? p : p.name); }).join(', ') + ')\n' +
            pad + 'нач\n' + kumirBody(G, st.body, pad + '  ') + pad + 'кон\n';
        }
        case 'return':
          if (st.value) return S('знач := ' + G.expr(st.value));
          return S('стоп');
        case 'break': return S('выход');
        case 'continue':
          /* тур 31, задание 8: сюда доходим, только если kumirBody не смог переписать
             паттерн — раньше молча выбрасывался комментарием (менялась семантика) */
          throwTrans('continue в этом месте цикла', 'КуМИР');
        case 'globaldecl': return c;   /* тур 38: цель и так глобальна — пропуск */
        case 'stop': return S('стоп');
        case 'seq': return st.list.map(function (s2) { return G.stmt(s2, pad); }).join('');
        case 'comment': return pad + '| ' + st.text + '\n';
      }
      return c + pad + '| ??? ' + st.k + '\n';
    };
    G.program = function (ast) {
      var funcs = ast.body.filter(function (s) { return s.k === 'func'; });
      var mainStmts = ast.body.filter(function (s) { return s.k !== 'func'; });
      // тур 28: списки-литералы → цел/вещ таб a[0:N-1] (таблицы чисел; в алг — отказ)
      refuseListsInFuncs(funcs, 'КуМИР');
      mainStmts = expandListLits(mainStmts, G, 'КуМИР', { int: 1, real: 1 });
      var v = collectVars(mainStmts);
      var KT = { int: 'цел', real: 'вещ' };
      var decls = Object.keys(v.names).map(function (n) {
        if (G._arrDecls && G._arrDecls[n])
          return '  ' + KT[G._arrDecls[n].t] + ' таб ' + n + '[0:' + (G._arrDecls[n].n - 1) + ']';
        return '  ' + (v.strs[n] ? 'лит' : (v.floats[n] ? 'вещ' : 'цел')) + ' ' + n;
      });
      return funcs.map(function (f) { return G.stmt(f, ''); }).join('\n') +
        'алг\nнач\n' + (decls.length ? decls.join('\n') + '\n\n' : '') +
        mainStmts.map(function (s) { return G.stmt(s, '  '); }).join('') + 'кон\n';
    };
    return G;
  }
  function kumirBody(G, stmts, pad) {
    /* тур 29: continue в КуМИРе нет аналога; раньше молча проглатывался и менял
       семантику. Паттерн «если cond то продолжить» + остаток тела →
       «если не cond то остаток все»; иначе — честный отказ. */
    for (var i = 0; i < stmts.length; i++) {
      var st = stmts[i];
      /* тур 31, задание 8 (фаззинг): расширенный паттерн — «если cond то … continue»
         с операторами ДО continue: «если cond то <они> иначе <остаток тела> все». */
      if (st && st.k === 'if' && st.then && st.then.length &&
          st.then[st.then.length - 1].k === 'continue' &&
          !(st.else && st.else.length) && !(st.elifs && st.elifs.length)) {
        var head = st.then.slice(0, -1);
        var rest = stmts.slice(i + 1);
        if (!rest.length && !head.length) break;   // «если cond: continue» в конце тела — опустить
        if (!head.length)
          return stmts.slice(0, i).map(function (s2) { return G.stmt(s2, pad); }).join('') +
            pad + 'если не (' + G.expr(st.cond) + ')\n' + pad + '  то\n' +
            kumirBody(G, rest, pad + '    ') + pad + 'все\n';
        if (!rest.length)
          return stmts.slice(0, i).map(function (s2) { return G.stmt(s2, pad); }).join('') +
            pad + 'если (' + G.expr(st.cond) + ')\n' + pad + '  то\n' +
            kumirBody(G, head, pad + '    ') + pad + 'все\n';
        return stmts.slice(0, i).map(function (s2) { return G.stmt(s2, pad); }).join('') +
          pad + 'если (' + G.expr(st.cond) + ')\n' + pad + '  то\n' +
          kumirBody(G, head, pad + '    ') + pad + 'иначе\n' +
          kumirBody(G, rest, pad + '    ') + pad + 'все\n';
      }
      if (st && st.k === 'continue') throwTrans('continue в этом месте цикла', 'КуМИР');
    }
    return stmts.map(function (s) { return G.stmt(s, pad); }).join('');
  }
  /* тур 29: ранний return в КуМИРе. «если cond то знач := v» БЕЗ иначе не
     прерывает алг — остаток тела выполнялся и затирал значение (факториал
     зацикливался). Паттерн [если cond: return v] + остаток →
     если cond то знач := v иначе <остаток> все; сложные случаи — честный отказ. */
  function kumirEarlyReturns(stmts) {
    (stmts || []).forEach(function (st) {
      if (!st || typeof st !== 'object') return;
      if (st.k === 'func') { kumirEarlyReturns(st.body); return; }
      if (st.k === 'seq') { kumirEarlyReturns(st.list); return; }   // тур 31: seq-обёртки JS-парсера
      /* тур 31 (аудит №20): elif-цепочка с ранним return в ветке раньше не
         сворачивалась в «иначе» — результат в КуМИРе затирался остатком тела.
         Нормализуем: elif → вложенное если…иначе, дальше штатный паттерн. */
      if (st.k === 'if' && st.elifs && st.elifs.length) {
        var isRetB = function (b) { return b && b.length === 1 && b[0].k === 'return' && b[0].value; };
        if (isRetB(st.then) || st.elifs.some(function (el) { return isRetB(el.body); })) {
          var nested = { k: 'if', cond: st.elifs[0].cond, then: st.elifs[0].body,
            elifs: st.elifs.slice(1), else: st.else, line: st.line };
          st.elifs = [];
          st.else = [nested];
        }
      }
      ['body', 'then', 'else'].forEach(function (kk) { if (st[kk]) kumirEarlyReturns(st[kk]); });
      if (st.elifs) st.elifs.forEach(function (el) { kumirEarlyReturns(el.body); });
    });
    for (var i = 0; i < stmts.length; i++) {
      var st = stmts[i];
      if (st && st.k === 'if' && st.then && st.then.length === 1 && st.then[0].k === 'return' &&
          st.then[0].value && !(st.elifs && st.elifs.length)) {
        var rest = stmts.slice(i + 1);
        /* тур 31 (аудит №20): ст.else допустим (появляется при нормализации elif
           или из исходника) — остаток тела уходит В ЦЕПОЧКУ существующего else:
           «если c то ret иначе { было; rest-цепочка } все» */
        st.else = kumirReturnChain((st.else || []).concat(rest.map(function (x) { return x; })));
        stmts.length = i + 1;
        return;
      }
      if (st && st.k === 'return' && st.value && i < stmts.length - 1)
        throwTrans('ранний return в этом месте', 'КуМИР');
    }
  }
  /** остаток тела после «если cond: return v» — второй ранний return тоже разворачивается */
  function kumirReturnChain(rest) {
    for (var i = 0; i < rest.length; i++) {
      var st = rest[i];
      if (st && st.k === 'if' && st.then && st.then.length === 1 && st.then[0].k === 'return' &&
          st.then[0].value && !(st.else && st.else.length) && !(st.elifs && st.elifs.length)) {
        var tail = rest.slice(i + 1);
        st.else = kumirReturnChain(tail);
        return rest.slice(0, i + 1);
      }
      if (st && st.k === 'return' && st.value && i < rest.length - 1)
        throwTrans('ранний return в этом месте', 'КуМИР');
    }
    return rest;
  }

  function throwTrans(what, lang) {
    err(0, 0, 'Нельзя перевести в ' + lang + ': ' + what,
      'Перепишите программу без этой конструкции и повторите перевод.');
  }
  /* тур 30: имя языка для сообщений отказа (G.id → заголовок) */
  var LANG_TITLE = { pascal: 'Pascal', kumir: 'КуМИР', c: 'C', java: 'Java', onesc: 'КуМИР', python: 'Python', javascript: 'JavaScript' };


  /* ---------- переименование идентификаторов, конфликтующих с целевым языком ---------- */
  var RESERVED_BY_TARGET = {
    c: ['double','int','float','char','void','long','short','unsigned','signed','bool','true','false',
        'const','static','inline','for','if','else','while','do','return','break','continue','switch',
        'case','default','struct','class','union','enum','typedef','sizeof','new','delete','this',
        'template','namespace','using','try','catch','throw','auto','string','vector','main','NULL',
        'cin','cout','endl','printf','scanf','rand','srand','sqrt','pow','abs','system','std'],
    java: ['double','int','float','char','long','short','byte','boolean','void','class','interface','enum',
        'extends','implements','public','private','protected','static','final','abstract','new','this',
        'super','return','break','continue','for','if','else','while','do','switch','case','default',
        'try','catch','finally','throw','throws','import','package','instanceof','true','false','null',
        'String','System','Math','Integer','Double','Scanner','main','in'],
    pascal: ['program','var','const','type','begin','end','if','then','else','while','do','for','to',
        'downto','repeat','until','procedure','function','div','mod','and','or','not','xor','shl','shr',
        'integer','real','string','boolean','char','byte','longint','double','true','false','nil','array',
        'of','record','set','file','case','goto','in','uses','writeln','write','readln','read','result','exit'],
    kumir: ['алг','нач','кон','цел','вещ','лит','лог','вывод','ввод','если','то','иначе','все','нц','кц',
        'пока','для','от','до','шаг','раз','выход','знач','стоп','использовать','арг','рез','аргрез',
        'да','нет','и','или','не','div','mod','нс','рисователь'],
    python: ['and','or','not','if','else','elif','while','for','def','return','break','continue','pass',
        'import','from','in','is','None','True','False','class','try','except','finally','lambda','with',
        'as','del','global','nonlocal','raise','assert','yield','async','await','stop','printn'],
    javascript: ['var','let','const','function','if','else','while','for','do','return','break','continue',
        'new','class','this','typeof','in','of','true','false','null','undefined','switch','case','default',
        'try','catch','finally','throw','delete','void','yield','async','await','static','get','set','printn']
  };
  function collectIds(stmts, set) {
    stmts.forEach(function (st) {
      if (!st) return;
      switch (st.k) {
        case 'var': case 'assign': set[st.name] = 1; break;
        case 'input': st.targets.forEach(function (t) { set[t] = 1; }); break;
        case 'forrange': case 'forin': set[st.name] = 1; break;
        case 'for': set[st.init && st.init.name] = 1; if (st.update) set[st.update.name] = 1; break;
        case 'func': set[st.name] = 1; st.params.forEach(function (p) { set[typeof p === 'string' ? p : p.name] = 1; }); break;
      }
      ['then','else','body'].forEach(function (k) { if (st[k]) collectIds(st[k], set); });
      if (Array.isArray(st.list)) collectIds(st.list, set); // list — выражение, не стейтменты
      if (st.elifs) st.elifs.forEach(function (e) { collectIds(e.body, set); });
    });
    return set;
  }
  /* тур 31 (аудит №6): deepRename переписан на ЕДИНЫЙ рекурсивный обход AST.
     Раньше белый список полей пропускал propassign/assignindex/chainassign/
     unpack/mget/method/class.attrs/class.methods — переменная с именем,
     конфликтующим с ключевым словом цели (class/print/end…), попадала
     в сгенерированный код как есть → невалидная программа. */
  function deepRename(stmts, map) {
    var NAME_KINDS = { var: 1, assign: 1, func: 1, forrange: 1, forin: 1, call: 1,
                       propassign: 1, assignindex: 1, chainassign: 1 };
    function rn(n) { return map[n] || n; }
    function fixParams(f) {
      (f.params || []).forEach(function (pp, i2) {
        if (typeof pp === 'string') f.params[i2] = rn(pp);
        else if (pp && typeof pp === 'object' && pp.name) {
          pp.name = rn(pp.name);
          if (pp.def) pp.def = walk(pp.def);
        }
      });
    }
    function walk(node) {
      if (!node || typeof node !== 'object') return node;
      if (Array.isArray(node)) { node.forEach(function (x, i) { node[i] = walk(x); }); return node; }
      /* объявления/ссылки переменных и вызовы пользовательских функций */
      if (NAME_KINDS[node.k] && typeof node.name === 'string') node.name = rn(node.name);
      if (node.k === 'input' && node.targets) node.targets = node.targets.map(rn);
      if (node.k === 'class') {
        (node.attrs || []).forEach(function (a) { if (a && typeof a.name === 'string') a.name = rn(a.name); });
        (node.methods || []).forEach(function (m2) {
          if (m2 && typeof m2.name === 'string') m2.name = rn(m2.name);
          if (m2) fixParams(m2);
        });
      }
      if (node.k === 'func') fixParams(node);
      /* метод length/свойства (mget.name, method.name, propassign.prop) НЕ переименовываем:
         это имена свойств объектов, а не переменных */
      Object.keys(node).forEach(function (k2) {
        if (k2 === 'line' || k2 === 'col' || k2 === 'comment' ||
            typeof node[k2] === 'string' || typeof node[k2] === 'number') return;
        node[k2] = walk(node[k2]);
      });
      return node;
    }
    (stmts || []).forEach(walk);
  }
  function rewriteClassicFor(stmts) {
    stmts.forEach(function (st, idx) {
      if (!st) return;
      if (st.k === 'for' && st.init && st.cond) {
        var loopBody = (st.body || []).concat(st.update ? [st.update] : []);
        var repl = [{ k: 'while', cond: st.cond, body: loopBody, line: st.line }];
        if (st.init && (st.init.k === 'var' || st.init.k === 'assign' || st.init.k === 'expr')) repl.unshift(st.init);
        if (st.init && st.init.k === 'seq') repl = st.init.list.concat(repl);
        repl.unshift({ k: '__forrewrite' });
        stmts[idx] = { k: 'seq', list: repl.filter(function (x) { return x.k !== '__forrewrite'; }), line: st.line };
      }
      ['then', 'else', 'body'].forEach(function (key) { if (st[key]) rewriteClassicFor(st[key]); });
      if (st.elifs) st.elifs.forEach(function (el) { rewriteClassicFor(el.body); });
    });
  }

  /** call 'print'(…) как выражение → canonical-стейтмент {k:'print', args} */
  function canonicalizePrint(stmts) {
    stmts.forEach(function (st) {
      if (!st) return;
      if (st.k === 'seq') { canonicalizePrint(st.list); return; }   // тур 31: JS-парсер оборачивает тела while в seq
      if (st.k === 'expr' && st.e && st.e.k === 'call' && st.e.name === 'print') {
        st.k = 'print';
        st.args = st.e.args;
        st.opts = { sep: ' ', nl: true }; // console.log/writeln-семантика
        delete st.e;
      }
      ['then', 'else', 'body'].forEach(function (key) { if (st[key]) canonicalizePrint(st[key]); });
      if (st.elifs) st.elifs.forEach(function (el) { canonicalizePrint(el.body); });
    });
  }

  // ООП-классы переводятся только в Python и Java (тур 23)
  var LANG_NAMES = { python: 'Python', javascript: 'JavaScript', pascal: 'Pascal',
    kumir: 'КуМир', c: 'C', java: 'Java', onesc: '1С' };
  function rejectClass(ast, target) {
    var has = JSON.stringify(ast).indexOf('"k":"class"') >= 0;
    if (has) throwTrans('class (ООП)', LANG_NAMES[target] || target);
  }

  /** аудит спецификации (после v1.66): дешёвая оценка «имя хранит строку/список» —
   *  по ПРЯМЫМ присваиваниям литералов (и их +/*-комбинаций, input()).
   *  Пере-приближение безопасно: __pymul__/__pyadd__ корректны и для чисел. */
  function collectPySem(body) {
    var sem = { str: {}, list: {} };
    function valOf(e) {
      if (!e) return null;
      if (e.k === 'str') return 'str';
      if (e.k === 'list') return 'list';
      if (e.k === 'call' && e.name === '__pyadd__' && e.args) return valOf(e.args[0]) || valOf(e.args[1]);
      if (e.k === 'call' && e.name === '__pymul__' && e.args) return valOf(e.args[0]) || valOf(e.args[1]);
      if (e.k === 'inputexpr') return 'str';
      if (e.k === 'call' && e.name === 'input') return 'str';
      return null;
    }
    (function walk(sts) {
      (sts || []).forEach(function (st) {
        if (!st) return;
        if (st.k === 'assign' || st.k === 'var') {
          var t = valOf(st.value);
          if (t === 'str') sem.str[st.name] = 1;
          else if (t === 'list') sem.list[st.name] = 1;
        }
        ['body', 'then', 'els', 'orelse'].forEach(function (k) { if (st[k]) walk(Array.isArray(st[k]) ? st[k] : [st[k]]); });
        if (st.elifs) st.elifs.forEach(function (el) { if (el && el.body) walk(el.body); });
      });
    })(body);
    return sem;
  }

  /** аудит спецификации (после v1.66): python-дефолты параметров терялись при
   *  переводе (кроме 1С) — f(1) при def f(t, u=2) давал NaN во всех целях.
   *  Дозаполнение вызовов литералами по умолчанию в САМОМ AST (до генерации):
   *  работает для pascal/c/java/kumir; js получает пролог в теле функции
   *  (см. case 'func'), python/1С оставляем как есть (дефолты поддержаны). */
  function fillDefaultArgs(nodes, defMap, targetTitle) {
    (nodes || []).forEach(function (x, i) {
      if (!x || typeof x !== 'object') return;
      if (Array.isArray(x)) { fillDefaultArgs(x, defMap, targetTitle); return; }
      if (x.k === 'call' && defMap[x.name] && (x.args || []).length < defMap[x.name].length) {
        var dps = defMap[x.name], fillOk = true;
        for (var fi = x.args.length; fi < dps.length; fi++) {
          var d1 = dps[fi] && dps[fi].def;
          if (!d1 || !/^(num|str|bool|var|null)$/.test(d1.k)) { fillOk = false; break; }
        }
        if (!fillOk) throwTrans('вызов «' + x.name + '» с пропущенным аргументом (значение по умолчанию — не литерал)', targetTitle);
        for (var fj = x.args.length; fj < dps.length; fj++) x.args.push(dps[fj].def);
      }
      Object.keys(x).forEach(function (kk) {
        if (kk === 'line' || kk === 'col' || kk === 'comment' || typeof x[kk] === 'string') return;
        fillDefaultArgs([x[kk]], defMap, targetTitle);
      });
    });
  }

  /** python-внутренние хелперы (из mapCall) → обычные операции:
   *  __pyadd__(a,b) → a+b, __pymul__(a,b) → a*b, __pylist__(e) → e */
  function desugarPyHelpers(node, targetId, sem) {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) { node.forEach(function (x, i) { node[i] = desugarPyHelpers(x, targetId, sem); }); return node; }
    /* тур 31 (аудит №27): для 1С «+»/«*» на массивах — это СТРОКА в семантике
       самого языка; оставляем вызов __pyadd__/__pymul__ (есть в рантайме, как len).
       тур 37: для JavaScript — лаконичный стиль Processing: обычные + и *
       (конкатенация «число + строка» в JS работает как в Python).
       аудит спецификации (после v1.66): «*» не повторяет строки/списки в целевых
       языках — '-'*10 во ВСЕХ целях молча давал NaN, [1,2]+[3] в js — строку
       «1,23». Правило теперь: числа и переменные → обычные операции (стиль
       тура 37 сохранён); строка-литерал × число-литерал → разворачивается в
       повторённый литерал (как [0]*5 в js); списки-литералы в «+» и строки/
       списки с переменной в «*» → вызов __pymul__/__pyadd__ (повторение/
       склеивание делает рантайм, ES5-безопасно). */
    function dsLitNum(e) {
      if (e && e.k === 'num') return e.v;
      if (e && e.k === 'un' && e.op === '-' && e.e && e.e.k === 'num') return -e.e.v;
      return null;
    }
    function dsIsStr(e) { return !!(e && (e.k === 'str' || (e.k === 'var' && sem.str[e.name]))); }
    function dsIsList(e) { return !!(e && (e.k === 'list' || (e.k === 'var' && sem.list[e.name]))); }
    var keep1c = (targetId === 'onesc');
    if (node.k === 'call' && node.name === '__pyadd__' && node.args && node.args.length === 2) {
      if (!keep1c && !dsIsList(node.args[0]) && !dsIsList(node.args[1]))
        return desugarPyHelpers({ k: 'bin', op: '+', l: node.args[0], r: node.args[1], line: node.line }, targetId, sem);
      /* список-литерал (или 1С) — остаётся вызовом __pyadd__: склеивание массивов в рантайме */
    } else if (node.k === 'call' && node.name === '__pymul__' && node.args && node.args.length === 2) {
      var dA = node.args[0], dB = node.args[1];
      var nA = dsLitNum(dA), nB = dsLitNum(dB);
      if (!keep1c) {
        /* 'x' * 3 / 3 * 'x' → повторённый строковый литерал (школьный паттерн '-'*N) */
        if (dA && dA.k === 'str' && nB !== null && nB <= 256 && dA.v.length * Math.max(nB, 0) <= 4096)
          return { k: 'str', v: new Array(Math.max(nB, 0) + 1).join(dA.v), line: node.line };
        if (dB && dB.k === 'str' && nA !== null && nA <= 256 && dB.v.length * Math.max(nA, 0) <= 4096)
          return { k: 'str', v: new Array(Math.max(nA, 0) + 1).join(dB.v), line: node.line };
        var dsListNum = ((dA && dA.k === 'list' && nB !== null) ? [dA, dB] : ((dB && dB.k === 'list' && nA !== null) ? [dB, dA] : null));
        if (dsListNum && targetId === 'javascript')
          return desugarPyHelpers({ k: 'bin', op: '*', l: dsListNum[0], r: dsListNum[1], line: node.line }, targetId, sem);   /* развернёт mulRep тура 48 */
        if (!dsIsStr(dA) && !dsIsStr(dB) && !dsIsList(dA) && !dsIsList(dB))
          return desugarPyHelpers({ k: 'bin', op: '*', l: dA, r: dB, line: node.line }, targetId, sem);
        /* строка/список с переменной (или 1С) — остаётся вызовом __pymul__ */
      }
    }
    if (node.k === 'call' && node.name === '__pylist__' && node.args && node.args.length === 1)
      return desugarPyHelpers(node.args[0], targetId, sem);
    Object.keys(node).forEach(function (kk) {
      if (kk === 'line' || kk === 'col' || kk === 'comment' || typeof node[kk] === 'string') return;
      node[kk] = desugarPyHelpers(node[kk], targetId, sem);
    });
    return node;
  }

  /** a, b = … → набор присваиваний через темпы — обратимо на всех языках-целях.
   * RHS-кортеж [x, y] → нумерованные темпы (без списков-литералов: работает и в Pascal/КуМИР/C);
   * прочие значения (вызовы, индексы) → tmp = значение; a = tmp[0] (только js/java/python). */
  /* тур 38 (реальный скетч вскрыл): списочное включение переводчик не знал
     вовсе — «x = [f(i) for i in range(N)]» молча превращался в «x = 0».
     Для не-python целей разворачиваем ПО ОПЕРАТОРАМ:
       tmp = []; for t in iter: tmp.append(elt); x = tmp
     — js/1С исполняют (динамические массивы), типизированные цели честно
     откажутся на списке-литерале. Переменная t НЕ изолируется (как в нашем
     python-рантайме — он наследует семантику утечки, как Python 2). */
  var __lcN = 0;
  function expandListComps(stmts) {
    return (stmts || []).map(function (st) {
      if (!st || typeof st !== 'object') return st;
      if ((st.k === 'var' || st.k === 'assign') && (st.index === undefined || st.index === null) &&
          st.value && st.value.k === 'listcomp' && (st.op === '=' || st.op === undefined || st.op === null)) {
        __lcN++;
        var tmp = '__lc' + __lcN;
        var lc = st.value;
        var appendSt = { k: 'expr', e: { k: 'method', obj: { k: 'var', name: tmp }, name: 'append', args: [lc.elt], line: lc.line }, line: lc.line };
        var innerSt = lc.cond ? { k: 'if', cond: lc.cond, then: [appendSt], elifs: [], else: null, line: lc.line } : appendSt;
        return { k: 'seq', list: [
          { k: 'assign', name: tmp, op: '=', value: { k: 'list', items: [], line: lc.line }, line: st.line, comment: st.comment },
          { k: 'forin', name: lc.target, list: lc.iter, body: [innerSt], line: lc.line },
          { k: 'assign', name: st.name, op: '=', value: { k: 'var', name: tmp }, line: st.line }
        ], line: st.line };
      }
      ['then', 'else', 'body'].forEach(function (kk) { if (st[kk] && Array.isArray(st[kk])) st[kk] = expandListComps(st[kk]); });
      if (st.elifs) st.elifs.forEach(function (el) { el.body = expandListComps(el.body); });
      if (st.k === 'seq' && Array.isArray(st.list)) st.list = expandListComps(st.list);
      return st;
    });
  }
  function desugarUnpack(sts, targetId) {
    var noLists = targetId === 'pascal' || targetId === 'kumir' || targetId === 'c';
    var out = [];
    (sts || []).forEach(function (st) {
      if (!st) return;
      ['body', 'then', 'else'].forEach(function (kk) { if (st[kk]) st[kk] = desugarUnpack(st[kk], targetId); });
      if (st.elifs) st.elifs.forEach(function (el) { el.body = desugarUnpack(el.body, targetId); });
      if (st.k === 'chainassign') { // a = b = expr → t = expr; a = t; b = t
        desugarUnpack.n = (desugarUnpack.n || 0) + 1;
        var tbase = '__tc' + desugarUnpack.n;
        out.push({ k: 'assign', name: tbase, op: '=', value: st.value, line: st.line });
        st.targets.forEach(function (tg) {
          var readC = { k: 'var', name: tbase };
          if (tg.k === 'var') out.push({ k: 'assign', name: tg.name, op: '=', value: readC, line: st.line });
          else if (tg.k === 'index' && tg.obj && tg.obj.k === 'var')
            out.push({ k: 'assign', name: tg.obj.name, op: '=', index: tg.i, value: readC, line: st.line });
          else throwTrans('цепочку присваивания в это выражение', 'этот язык');
        });
        return;
      }
      if (st.k !== 'unpack') { out.push(st); return; }
      desugarUnpack.n = (desugarUnpack.n || 0) + 1;
      var base = '__tu' + desugarUnpack.n;
      var okTg = st.targets.every(function (tg) {
        return tg.k === 'var' || (tg.k === 'index' && tg.obj && tg.obj.k === 'var');
      });
      if (!okTg) throwTrans('распаковку в это выражение', 'этот язык');
      if (st.value && st.value.k === 'list') {
        // кортеж/список-литерал: темпы по элементам (длина обязана совпадать)
        if (st.value.items.length !== st.targets.length)
          throwTrans('распаковку с несовпадающим числом значений', 'этот язык');
        st.value.items.forEach(function (it, i) {
          out.push({ k: 'assign', name: base + '_' + i, op: '=', value: it, line: st.line });
        });
        st.targets.forEach(function (tg, i) {
          var read = { k: 'var', name: base + '_' + i };
          if (tg.k === 'var') out.push({ k: 'assign', name: tg.name, op: '=', value: read, line: st.line });
          else out.push({ k: 'assign', name: tg.obj.name, op: '=', index: tg.i, value: read, line: st.line });
        });
        return;
      }
      if (noLists) throwTrans('распаковку значения-списка', 'этот язык');
      out.push({ k: 'assign', name: base, op: '=', value: st.value, line: st.line });
      st.targets.forEach(function (tg, i) {
        var read = { k: 'index', obj: { k: 'var', name: base }, i: { k: 'num', v: i } };
        if (tg.k === 'var') out.push({ k: 'assign', name: tg.name, op: '=', value: read, line: st.line });
        else out.push({ k: 'assign', name: tg.obj.name, op: '=', index: tg.i, value: read, line: st.line });
      });
    });
    return out;
  }

  IDE.translators = {
    targets: ['python', 'javascript', 'pascal', 'kumir', 'c', 'java', 'onesc'],
    /* ── тур 31, задание 9: комментарии-предупреждения в спорных местах ──
       Семантические расхождения (отрицательные операнды деления/остатка,
       фиксированные 0-базовые массивы в Pascal/C/Java, вспомогательный индекс
       for..in) — подробности и таблицы: СЕМАНТИЧЕСКИЕ_РАЗХОЖДЕНИЯ.md */
    translate_semanticWarnings: function (body, targetId) {
      function hasOp(e, ops) {
        if (!e || typeof e !== 'object') return false;
        if (Array.isArray(e)) { for (var i = 0; i < e.length; i++) if (hasOp(e[i], ops)) return true; return false; }
        if (e.k === 'bin' && ops.indexOf(e.op) >= 0) return true;
        for (var k in e) { if (e[k] && typeof e[k] === 'object' && hasOp(e[k], ops)) return true; }
        return false;
      }
      var seen = {};   // по одному предупреждению каждого типа на программу (без спама)
      function attach(st, text) {
        if (seen[text]) return;
        seen[text] = 1;
        st.comment = st.comment ? text + ' · ' + st.comment : text;
      }
      (function walk(stmts) {
        (stmts || []).forEach(function (st) {
          if (!st || typeof st !== 'object') return;
          if (st.k === 'seq') { walk(st.list); return; }   // тур 31: seq-обёртки JS-парсера
          if (st.k === 'func' || st.k === 'class') return;
          var has = false;
          ['value', 'cond', 'init', 'step', 'index', 'ret', 'update', 'from', 'to'].forEach(function (f) {
            if (st[f]) has = hasOp(st[f], ['//', '%']) || has;
          });
          if (has) attach(st, '⚠ семантика: с отрицательными числами «//» и «%» дают разный результат в разных языках');
          if (targetId === 'pascal' || targetId === 'c' || targetId === 'java') {
            if ((st.k === 'var' || st.k === 'assign') && st.value && st.value.k === 'list')
              attach(st, '⚠ массив фиксированной длины, индексы с 0 (как в исходнике)');
            if (st.k === 'forin' && (targetId === 'pascal' || targetId === 'c'))
              attach(st, '⚠ счётчик it_N — вспомогательный индекс, переменная цикла получает значение элемента');
          }
          ['body', 'then', 'els', 'orelse'].forEach(function (k) {
            if (st[k] && typeof st[k] === 'object') walk(Array.isArray(st[k]) ? st[k] : [st[k]]);
          }
          );
        });
      })(body);
    },
    translate: function (astInput, targetId) {
      var gens = {
        python: GenPython, javascript: GenJS,
        pascal: GenPascal, kumir: GenKumir, c: GenC, java: GenJava, onesc: GenOnesc
      };
      var G = (gens[targetId] || GenPython)();
      /* тур 51 (аудит, агент A): семантика остатка ИСТОЧНИКА. У python/pascal/
         КуМИР «%» — математический (знак делителя: -7 % 2 = 1), у C/JS/Java/1С —
         усекающий (-1). Перевод в JS обязан сохранять семантику источника. */
      G.srcFloorMod = (astInput && astInput.srcLang === 'python');   /* python: % — математический; pascal/КуМИР/C/JS/Java/1С — усекающий (документировано) */
      /* тур 51 (аудит, агент A): карта рез-параметров (КуМИР «алг ф(арг x, рез y)»)
         для перевода в JS: функция возвращает {__v, рез-имена}, вызов копирует
         значения обратно в переменные вызова (раньше перевод падал
         «Переменная «b» не определена» — семантика рез терялась) */
      var resMapT = {};
      (function srRes(x) {
        if (!x || typeof x !== 'object') return;
        if (Array.isArray(x)) { x.forEach(srRes); return; }
        if (x.k === 'func') {
          var rs = [];
          (x.params || []).forEach(function (pp, pi) {
            if (pp && typeof pp === 'object' && pp.res) rs.push({ i: pi, name: pp.name });
          });
          if (rs.length) resMapT[x.name] = rs;
        }
        Object.keys(x).forEach(function (key) { if (key !== 'line' && key !== 'col') srRes(x[key]); });
      })(astInput && astInput.body);
      G._resMap = resMapT;
      var ast = JSON.parse(JSON.stringify(astInput)); // не мутируем исходное AST
      /* тур 37 (фикс по внешнему ревью): исходник регистронезависимого языка
         (pascal/кумир/1С — метка ci) весь в нижнем регистре — восстанавливаем
         camelCase API-имён ДО генерации: «textsize» → «textSize», иначе цели
         java/javascript/c падают в рантайме. Переименовываются только имена,
         ТОЧНО совпавшие с API по нижнему регистру (пользовательские — как были);
         deepRename меняет объявления и ссылки согласованно. */
      if (astInput && astInput.ci) {
        var acT = apiCanonTable();
        var ciMap = {};
        Object.keys(acT).forEach(function (n) { if (acT[n] !== n) ciMap[n] = acT[n]; });
        if (Object.keys(ciMap).length) deepRename(ast.body, ciMap);
      }
      /* тур 31, задание 8 (фаззинг вскрыл): JS-парсер оборачивает тела циклов в
         {k:'seq'} — перезапись continue/early-return для КуМИРа не видела
         вложенные операторы → continue молча пропадал (расхождение семантики).
         Разворачиваем seq в плоский список операторов (на всю глубину). */
      /* тур 52: python «pass» парсер помечает выражением-литералом «0» —
         в прямом режиме безвредно, но переводы в pascal/КуМИР/1С эмитили
         «0;» как оператор (синтаксическая ошибка цели). Чистый литерал как
         оператор — no-op без побочных эффектов: удаляем из всех списков. */
      var stripPass = function (nodes) {
        var out = [];
        (nodes || []).forEach(function (st) {
          if (!st || typeof st !== 'object') { out.push(st); return; }
          if (st.k === 'expr' && st.e && { num: 1, str: 1, bool: 1 }[st.e.k]) return;   // no-op
          if (st.k === 'seq' && Array.isArray(st.list)) st.list = stripPass(st.list);
          ['body', 'then', 'else', 'els', 'orelse'].forEach(function (k) {
            var v = st[k];
            if (v && typeof v === 'object' && Array.isArray(v)) st[k] = stripPass(v);
          });
          if (st.elifs) st.elifs.forEach(function (el) { if (el && el.body) el.body = stripPass(el.body); });
          out.push(st);
        });
        return out;
      };
      ast.body = stripPass(ast.body);
      var flattenSeq = function (nodes) {
        var out = [];
        (nodes || []).forEach(function (st) {
          if (st && typeof st === 'object' && st.k === 'seq' && Array.isArray(st.list)) {
            out = out.concat(flattenSeq(st.list));   // seq → его содержимое
            return;
          }
          if (st && typeof st === 'object') {
            ['body', 'then', 'els', 'orelse'].forEach(function (k) {
              if (st[k] && typeof st[k] === 'object') st[k] = flattenSeq(Array.isArray(st[k]) ? st[k] : [st[k]]);
            });
            if (st.elifs) st.elifs.forEach(function (el) { if (el.body) el.body = flattenSeq(el.body); });
          }
          out.push(st);
        });
        return out;
      };
      ast.body = flattenSeq(ast.body);

      /* тур 31, задание 8 (фаззинг вскрыл): k:'var' из парсеров C/JS/Java/Pascal/КуМИР
         приходит БЕЗ op — генераторы считали его составным присваиванием
         («список в составном присваивании undefined», «x := x + …»).
         Нормализуем: объявление = обычное присваивание. */
      (function normVar(nodes) {
        (nodes || []).forEach(function (st) {
          if (!st || typeof st !== 'object') return;
          if (Array.isArray(st)) return normVar(st);
          if (st.k === 'var' && st.op === undefined) st.op = '=';
          if (st.k === 'seq') { normVar(st.list); return; }
          ['body', 'then', 'els', 'orelse'].forEach(function (k) {
            if (st[k] && typeof st[k] === 'object') normVar(Array.isArray(st[k]) ? st[k] : [st[k]]);
          }
          );
        });
      })(ast.body);
      // ООП (тур 23): классы переводятся python ↔ java; остальные цели — отказ
      if (targetId !== 'python' && targetId !== 'java') rejectClass(ast, targetId);
      /* тур 31 (аудит №25/26): objlit раньше молча эмитился как ({k: 1}) —
         невалидный код в C/Pascal/КуМИР/1С; словарь python (__dict__) отказывал
         с сообщением про «списки-литералы» (вводило в заблуждение). Теперь:
         точная диагностика. Словари поддерживаются в python/js/1С. */
      if (targetId !== 'python' && targetId !== 'javascript') {
        var jAst = JSON.stringify(ast);
        if (jAst.indexOf('"k":"objlit"') >= 0)
          throwTrans('объектные литералы {…}', LANG_NAMES[targetId] || targetId);
        if (targetId !== 'onesc' && targetId !== 'java' && jAst.indexOf('"__dict__"') >= 0)
          throwTrans('словари', LANG_NAMES[targetId] || targetId);
      }
      // нормализация class-узлов: java-парсер даёт методы без k:'func'
      ast.body.forEach(function (s) {
        if (s && s.k === 'class') {
          s.attrs = s.attrs || [];
          s.methods = (s.methods || []).map(function (m) {
            return m.k ? m : { k: 'func', name: m.name, params: m.params, body: m.body, line: m.line };
          });
        }
      });
      if (targetId === 'java') {
        G.classNames = {};
        G._clsMap = {};   /* тур 64: имя → class-узел (наследуемые конструкторы) */
        ast.body.forEach(function (s) { if (s && s.k === 'class') { G.classNames[s.name] = 1; G._clsMap[s.name] = s; } });
      }
      if (targetId === 'kumir') kumirEarlyReturns(ast.body);   // тур 29: ранний return → если…то…иначе
      canonicalizePrint(ast.body); // call 'print' → {k:'print'} для всех эмиттеров
      rewriteClassicFor(ast.body); // for(init;cond;upd) → init + while: единая семантика
      /* тур 31, задание 8 (фаззинг): присваивание ПЕРЕМЕННОЙ ЦИКЛА for range в теле.
         Python: итератор range не зависит от присваиваний i. C-образный
         «for (i=a; i<b; i+=s)» присваивание меняет счётчик → другое число
         итераций (вплоть до бесконечного цикла). Десугар: скрытый счётчик
         __itvN, переменной цикла присваивается его значение в начале тела. */
      FORVAR_ITV_N = 0;   // детерминированные имена __itv1, __itv2… в каждой программе
      (function desugarFVA(stmts) {
        (stmts || []).forEach(function (st, idx, arr) {
          if (!st || typeof st !== 'object') return;
          if (st.k === 'seq') { desugarFVA(st.list); return; }
          ['body', 'then', 'els', 'orelse'].forEach(function (k) {
            if (st[k] && typeof st[k] === 'object') desugarFVA(Array.isArray(st[k]) ? st[k] : [st[k]]);
          });
          if (st.k !== 'forrange' || !st.body) return;
          var name = st.name;
          var assignsIt = (function walk2(nodes) {
            return (nodes || []).some(function (s2) {
              if (!s2 || typeof s2 !== 'object') return false;
              if (Array.isArray(s2)) return walk2(s2);
              if (s2.k === 'seq') return walk2(s2.list);
              if ((s2.k === 'assign' || s2.k === 'var') && s2.name === name) return true;
              return ['body', 'then', 'els', 'orelse'].some(function (k2) {
                return s2[k2] && typeof s2[k2] === 'object' && walk2(Array.isArray(s2[k2]) ? s2[k2] : [s2[k2]]);
              });
            });
          })(st.body);
          /* тур 52: десугар range-цикла в скрытый счётчик нужен там, где цель
             исполняет цикл «на самой переменной» и теряет ПОСЛЕДНЕЕ значение тела:
             - javascript/c/java — классический for, всегда;
             - pascal/1С — родной for есть только для шага ±1 (иначе эмиттер
               строит while на переменной цикла);
             - python (range) и КуМИР (шаг) — родные диапазоны, их конвейер сам
               даёт верное значение — десугар не нужен.
             Плюс фикс: сравнение обязано учитывать inclusive (pascal/кумир «до»
             ВКЛЮЧИТЕЛЬНО) — раньше «1..3» с присваиванием в теле терял последнюю
             итерацию (12 вместо 123) */
          var stepE = st.step || { k: 'num', v: 1 };
          var stepLit = (stepE.k === 'num') ? Number(stepE.v)
            : (stepE.k === 'un' && stepE.op === '-' && stepE.e && stepE.e.k === 'num') ? -Number(stepE.e.v) : null;
          if (stepLit === null || isNaN(stepLit) || stepLit === 0) {
            if (assignsIt) {
              var TLABEL = { python: 'Python', javascript: 'JavaScript', pascal: 'Pascal', kumir: 'КуМир', c: 'C', java: 'Java', onesc: '1С' };
              throwTrans('присваивание переменной цикла for при невычислимом шаге', TLABEL[targetId] || targetId);
            }
            return;   /* постоянный десугар — только с литеральным шагом; иначе классический for с тернарным условием */
          }
          var alwaysDS = (targetId === 'javascript' || targetId === 'c' || targetId === 'java') ||
            ((targetId === 'pascal' || targetId === 'onesc') && Math.abs(stepLit) !== 1);
          if (!assignsIt && !alwaysDS) return;
          var itv = '__itv' + (++FORVAR_ITV_N);
          var cmp = stepLit > 0 ? (st.inclusive === false ? '<' : '<=') : (st.inclusive === false ? '>' : '>=');
          arr[idx] = { k: 'seq', list: [
            { k: 'assign', name: itv, op: '=', value: st.from },
            { k: 'while', cond: { k: 'bin', op: cmp, l: { k: 'var', name: itv }, r: st.to }, body: [{ k: 'assign', name: name, op: '=', value: { k: 'var', name: itv } }].concat(st.body)
              .concat([{ k: 'assign', name: itv, op: '+=', value: stepE }]) }
          ] };
        });
      })(ast.body);
      ast.body = desugarUnpack(ast.body, targetId); // a, b = … → присваивания через темпы
      desugarPyHelpers(ast.body, targetId, collectPySem(ast.body)); // __pyadd__/__pymul__ → + и * (строки/списки — вызовы в рантайм)
      /* аудит спецификации (после v1.66): дефолты параметров — дозаполнение
         вызовов (js — прологом в теле функции; python/1С — нативно) */
      if (targetId !== 'python' && targetId !== 'onesc' && targetId !== 'javascript') {
        var defMap0 = {};
        (astInput.body || []).forEach(function (stf) {
          if (stf && stf.k === 'func' && stf.params &&
              stf.params.some(function (pp) { return pp && typeof pp === 'object' && pp.def; }))
            defMap0[stf.name] = stf.params.map(function (pp) { return (pp && typeof pp === 'object') ? pp : null; });
        });
        fillDefaultArgs(ast.body, defMap0, LANG_TITLE[targetId] || targetId);
      }
      // Processing setup()/draw(): имена локализуются под целевой язык
      // (python/js/java/c++: setup/draw; pascal: Setup/Draw; кумир: Установки/Рисование)
      var SDMAP = {
        setup: { python: 'setup', javascript: 'setup', java: 'setup', c: 'setup', pascal: 'Setup', kumir: 'Установки', onesc: 'setup' },
        draw: { python: 'draw', javascript: 'draw', java: 'draw', c: 'draw', pascal: 'Draw', kumir: 'Рисование', onesc: 'draw' }
      };
      /* тур 38 (реальный вызов setup() вскрыл): переименовываем и ВЫЗОВЫ —
         раньше «алг Установки» + «setup()» → «Функция «setup» не определена» */
      var sdMap = {};
      ast.body.forEach(function (st) {
        if (!st || st.k !== 'func') return;
        if (/^(setup|установки)$/i.test(st.name)) {
          var oS = st.name;
          st.name = SDMAP.setup[targetId] || 'setup';
          if (st.name !== oS) sdMap[oS] = st.name;   /* исходное имя → новое (и вызовы тоже) */
        } else if (/^(draw|рисование)$/i.test(st.name)) {
          var oD = st.name;
          st.name = SDMAP.draw[targetId] || 'draw';
          if (st.name !== oD) sdMap[oD] = st.name;
        }
      });
      if (Object.keys(sdMap).length) deepRename(ast.body, sdMap);
      this.translate_semanticWarnings(ast.body, targetId);   // тур 31, задание 9
      var reserved = RESERVED_BY_TARGET[targetId] || [];
      if (reserved.length) {
        var ids = collectIds(ast.body, {});
        var map = {};
        Object.keys(ids).forEach(function (n) {
          if (reserved.indexOf(n) >= 0 || /^__/.test(n)) map[n] = n + '_';
        });
        deepRename(ast.body, map);
      }
      /* тур 38: списочные включения — python эмитит нативно; прочие цели —
         разворот в цикл (см. expandListComps); в позиции ВЫРАЖЕНИЯ (внутри
         print(...) и т.п.) — честный отказ, не молчаливый 0 */
      if (targetId !== 'python') {
        ast.body = expandListComps(ast.body);
        if (JSON.stringify(ast).indexOf('"k":"listcomp"') >= 0)
          throwTrans('списочное включение в позиции выражения (поддержано только «x = [выражение for …]»)', TLABEL[targetId] || targetId);
      }
      return G.program(ast);
    }
  };
})();
