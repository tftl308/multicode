/* =====================================================================
   AGENT 3: Python — парсер → общее AST.
   Подмножество: присваивания, if/elif/else, while, for..in range/список,
   def (с параметрами по умолчанию), return, break/continue, pass,
   import (игнорируется), f-строки, списки, срезы, методы списков/строк,
   input(), print(end=,sep=), math./random. → встроенные функции.
   Ограничения: без set/lambda/try-except; class — с одиночным наследованием (тур 54).
   ===================================================================== */
(function () {
  'use strict';
  var g = (typeof window !== 'undefined') ? window : globalThis;
  var IDE = g.IDE;
  var T = IDE.tk, err = T.err;

  var KEYWORDS = ['and', 'as', 'assert', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else',
    'except', 'False', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda',
    'None', 'not', 'or', 'pass', 'raise', 'return', 'True', 'try', 'while', 'with', 'yield'];

  // школьный набор math: имя → API-функция
  var MATH_FN = { sqrt: 'sqrt', sin: 'sin', cos: 'cos', tan: 'tan', atan: 'atan', atan2: 'atan2',
    asin: 'asin', acos: 'acos', floor: 'floor', ceil: 'ceil', fabs: 'abs', pow: 'pow', hypot: 'dist',
    exp: 'exp', log: 'log', log2: 'log2', log10: 'log10', degrees: 'degrees', radians: 'radians',
    gcd: 'gcd', factorial: 'factorial', isqrt: 'isqrt', trunc: 'trunc' };
  var MATH_CONST = { pi: Math.PI, e: Math.E, tau: Math.PI * 2, inf: Infinity };

  var BUILTIN_MAP = { // имена → функции API/рантайма
    float: 'num', bool: '__pybool', round: '__pyround', sorted: '__pysorted', list: '__pylist__',
    divmod: '__pydivmod__',
    chr: 'chr', ord: 'ord', sum: '__pysum', type: '__pytype',
    min: 'min', max: 'max', abs: 'abs', pow: 'pow', len: 'len', str: 'str', int: 'int',
    range: 'range', input: 'input'
  };

  function PyParser(src) {
    this.tk = new T.Tokenizer(src, {
      indentAware: true, foldCase: false, fstrings: true, tripleQuotes: true,
      lineComments: ['#'],
      strings: { '"': 'c', "'": 'c' }
    });
    this.uf = {};
    this.exprCfg = {
      primaryHook: pyPrimaryHook,   // f-строки + генераторы списков (тур 22)
      pyComp: true,   // генераторы списков [x for x in … if …]
      tuples: true,   // кортежи (1, 2) → [1, 2]
      dicts: true,    // словари {"a": 1}
      unary: { '-': 1, '+': 1, '~': 1, not: 1 },
      notWordOp: {}, pyCond: true,
      consts: {
        'true': { k: 'bool', v: true }, 'false': { k: 'bool', v: false }, 'none': { k: 'null' },
        'True': { k: 'bool', v: true }, 'False': { k: 'bool', v: false }, 'None': { k: 'null' }
      },
      isOp: true,
      ops: {
        'or': [1, '||'], 'and': [2, '&&'],
        '<': [4, '<'], '>': [4, '>'], '<=': [4, '<='], '>=': [4, '>='],
        '==': [4, '=='], '!=': [4, '!='], 'in': [4, 'in'], 'notin': [4, 'notin'],
        '|': [5, '|'], '^': [6, '^'], '&': [7, '&'],
        '<<': [8, '<<'], '>>': [8, '>>'],
        '+': [9, '+'], '-': [9, '-'],
        '*': [10, '*'], '/': [10, '/'], '//': [10, '//'], '%': [10, '%'],
        '**': [12, '**', true]
      }
    };
    this.ep = new T.ExprParser(this.tk, this.exprCfg);
    this.ep.unaryPrec = 11;
  }
  PyParser.prototype = {
    parseProgram: function () {
      var out = [];
      this.tk.skipNl();
      while (!this.tk.at('eof')) {
        var st = this.parseStmt();
        if (st) out.push(st);
        this.tk.skipNl();
      }
      return { body: out.map(this.mapStmt, this) };
    },
    /** Рекурсивно применяет mapCall (input, math.*, random.*) ко всем выражениям */
    mapStmt: function (st) {
      var self = this;
      function m(x) { return self.mapCall(x); }
      function arr(a) { return a ? a.map(m) : a; }
      if (!st) return st;
      switch (st.k) {
        case 'var': st.value = m(st.value); break;
        case 'assign': st.value = m(st.value); if (st.index) st.index = m(st.index); break;
        case 'unpack': st.value = m(st.value); st.targets = st.targets.map(function (tg) { return m(tg); }); break;
        case 'chainassign': st.value = m(st.value); st.targets = st.targets.map(function (tg) { return m(tg); }); break;
        case 'assignindex': st.value = m(st.value); st.place = m(st.place); break;
        case 'expr': st.e = m(st.e); break;
        case 'if': st.cond = m(st.cond); st.then = st.then.map(self.mapStmt, self);
          st.elifs.forEach(function (e) { e.cond = m(e.cond); e.body = e.body.map(self.mapStmt, self); });
          if (st.else) st.else = st.else.map(self.mapStmt, self); break;
        case 'while': st.cond = m(st.cond); st.body = st.body.map(self.mapStmt, self); break;
        case 'dowhile': st.cond = m(st.cond); st.body = st.body.map(self.mapStmt, self); break;
        case 'for': st.cond = m(st.cond); st.init = self.mapStmt(st.init); st.update = self.mapStmt(st.update);
          st.body = st.body.map(self.mapStmt, self); break;
        case 'forrange': st.from = m(st.from); st.to = m(st.to); if (st.step) st.step = m(st.step);
          st.body = st.body.map(self.mapStmt, self); break;
        case 'forin': st.list = m(st.list); st.body = st.body.map(self.mapStmt, self); break;
        case 'func': st.body = st.body.map(self.mapStmt, self);
          st.params.forEach(function (p) { if (typeof p === 'object') p.def = m(p.def); }); break;
        case 'return': if (st.value) st.value = m(st.value); break;
        case 'print': st.args = arr(st.args); break;
        case 'printf': st.args = arr(st.args); break;
      }
      return st;
    },
    parseSuite: function (what) {
      // лимит вложенности (аудит №18): защита стека парсера
      this._nest = (this._nest || 0) + 1;
      if (this._nest > 1000) err(this.tk.peek().line, this.tk.peek().col,
        'Слишком глубокая вложенность',
        'Больше 1000 вложенных блоков/скобок — наверняка незакрытый блок или лишние отступы. Разбейте код на функции.');
      try {

      // после ':': либо оператор на той же строке, либо блок с отступом
      /* тур 51 (аудит, агент B): «:» ОБЯЗАТЕЛЕН, как в реальном Python —
         раньше «if x > 3» без двоеточия молча принималось и работало */
      if (this.tk.atOp(':')) this.tk.next();
      else {
        var tC = this.tk.peek();
        err(tC.line, tC.col, 'Ожидалось «:» после ' + what,
          'В Python после ' + what + ' обязательно двоеточие: «' + what + ' условие:»');
      }
      if (!this.tk.at('nl')) {
        // однострочный блок: ОДИН оператор или несколько через «;»
        var one = this.parseStmt(); // он же съедает хвостовые «;»
        var out = [one];
        // тур 25: оператор на той же строке после break/continue/return —
        // недостижимый код. В Python это синтаксическая ошибка; молча
        // проглатывать нельзя (пример: «if i==0: continue print(1/i)» —
        // print попадал в мёртвую ветку и программа «ничего не делала»)
        if ((one.k === 'break' || one.k === 'continue' || one.k === 'return') && !this._ateSemi &&
            !this.tk.at('nl') && !this.tk.at('eof') && !this.tk.atOp(';')) {
          var t2 = this.tk.peek();
          err(t2.line, t2.col, 'Оператор после ' + one.k + ' на той же строке',
            'Всё после «' + one.k + '» на этой строке никогда не выполнится. ' +
            'Перенесите оператор на следующую строку с отступом (или это опечатка?).');
        }
        while (!this.tk.at('nl') && !this.tk.at('eof')) {
          var more = this.parseStmt();
          if (more) out.push(more);
        }
        this.tk.skipNl();
        return out;
      }
      this.tk.skipNl();
      if (!this.tk.at('indent')) {
        var t = this.tk.peek();
        err(t.line, t.col, 'Ожидался блок с отступом после «' + what + ':»',
          'Добавьте 4 пробела перед первой строкой блока.');
      }
      this.tk.next();
      var out = [];
      while (!this.tk.at('dedent') && !this.tk.at('eof')) {
        var st = this.parseStmt();
        // тур 25: оператор на той же строке после break/continue/return — недостижим
        if ((st && (st.k === 'break' || st.k === 'continue' || st.k === 'return')) && !this._ateSemi &&
            !this.tk.at('nl') && !this.tk.at('eof') && !this.tk.atOp(';') && !this.tk.at('dedent')) {
          var t3 = this.tk.peek();
          err(t3.line, t3.col, 'Оператор после ' + st.k + ' на той же строке',
            'Всё после «' + st.k + '» на этой строке никогда не выполнится. ' +
            'Перенесите оператор на следующую строку с отступом (или это опечатка?).');
        }
        if (st) out.push(st);
        this.tk.skipNl();
      }
      if (this.tk.at('dedent')) this.tk.next();
      return out;
      } finally { this._nest--; }
},
    parseStmt: function () {
      var tk = this.tk, t = tk.peek();
      if (t.type === 'indent') {
        // отступ там, где его не ждут (statement-уровень) — человеческое сообщение
        err(t.line, t.col, 'Неожиданный отступ',
          'Эта строка не должна иметь отступа: отступ создаётся только внутри блоков if/while/for/def. Проверьте, не потеряли ли вы «:» в предыдущей строке.');
      }
      if (t.type === 'name') {
        switch (t.v) {
          case 'if': return this.attach(this.parseIf());
          case 'while': return this.attach(this.parseWhile());
          case 'for': return this.attach(this.parseFor());
          case 'def': return this.attach(this.parseDef());
          case 'return': {
            if (!this.fnDepth) err(t.line, t.col, 'return вне функции',
              'return может использоваться только внутри def — уберите его или перенесите в функцию.');
            tk.next();
            var val = null;
            if (!tk.at('nl') && !tk.at('eof') && !tk.atOp(';')) val = this.ep.parseExpr(1);
            this._ateSemi = false;
            while (tk.atOp(';')) { tk.next(); this._ateSemi = true; }   // «return;» — валидный Python
            return this.attach({ k: 'return', value: val, line: t.line });
          }
          case 'class': return this.attach(this.parseClass());
          case 'break': case 'continue': {
            if (!this.loopDepth) err(t.line, t.col, (t.v === 'break' ? 'break' : 'continue') + ' вне цикла',
              (t.v === 'break' ? 'break' : 'continue') + ' работает только внутри for или while.');
            tk.next();
            this._ateSemi = false;
            while (tk.atOp(';')) { tk.next(); this._ateSemi = true; }   // «continue;» — валидный Python
            return this.attach({ k: t.v, line: t.line });
          }
          case 'pass': tk.next(); return this.attach({ k: 'expr', e: { k: 'num', v: 0 }, line: t.line });
          case 'import': this.skipToEol(); return null;
          case 'from': { // from math import pi, sqrt | from random import randint
            tk.next();
            var mod = tk.at('name') ? tk.next().v : '';
            if (tk.atName('import')) {
              tk.next();
              var star = tk.atOp('*');
              this.fromImports = this.fromImports || {};
              this.fromImports[mod] = star ? '*' : {};
              if (!star) {
                while (tk.at('name')) {
                  this.fromImports[mod][tk.next().v] = 1;
                  if (tk.atOp(',')) { tk.next(); continue; }
                  break;
                }
              }
            }
            this.skipToEol();
            return null;
          }
          case 'global': case 'nonlocal': {
            tk.next();
            var gnames = [];
            while (tk.at('name')) {
              gnames.push(tk.next().v);
              if (tk.atOp(',')) tk.next(); else break;
            }
            return { k: 'globaldecl', names: gnames, line: t.line };
          }
          case 'del': {
            /* тур 58: del a[i] / del d[«ключ»] — удаление элемента списка/словаря */
            tk.next();
            var dTgt = this.ep.parseExpr(1);
            if (tk.atOp(','))
              err(t.line, t.col, 'del с несколькими целями не поддерживается',
                'Удаляйте по одному элементу: del a[i].');
            if (!dTgt || dTgt.k !== 'index')
              err(t.line, t.col, 'После del ожидается элемент списка или словаря',
                'Например: del a[i] — удалить элемент с индексом i. Удаление переменной (del x) и срезов (del a[1:3]) не поддерживается.');
            return { k: 'del', target: dTgt, line: t.line };
          }
          case 'try': case 'lambda': case 'with': case 'raise': case 'assert':
            err(t.line, t.col, 'Конструкция «' + t.v + '» не поддерживается в этом учебном подмножестве Python',
              'Перепишите программу без ' + t.v + ' — см. раздел «Ограничения» в Справке (F1).');
        }
      }
      var st2 = this.attach(this.parseSimpleStmt());
      // хвостовые «;» (стиль Processing.py: strokeWeight(2);)
      while (this.tk.atOp(';')) this.tk.next();
      return st2;
    },
    skipToEol: function () {
      while (!this.tk.at('nl') && !this.tk.at('eof')) this.tk.next();
    },
    attach: function (st) { this.ep.attachComments(st); return st; },
    parseIf: function () {
      var tk = this.tk;
      var t = tk.next(); // if
      var cond = this.ep.parseExpr(1);
      var then = this.parseSuite('if');
      var st = { k: 'if', cond: cond, then: then, elifs: [], else: null, line: t.line };
      while (tk.atName('elif')) {
        tk.next();
        var c2 = this.ep.parseExpr(1);
        var b2 = this.parseSuite('elif');
        st.elifs.push({ cond: c2, body: b2 });
      }
      if (tk.atName('else')) {
        tk.next();
        st.else = this.parseSuite('else');
      }
      return st;
    },
    parseWhile: function () {
      var tk = this.tk;
      var t = tk.next();
      var cond = this.ep.parseExpr(1);
      this.loopDepth = (this.loopDepth || 0) + 1;
      var body = this.parseSuite('while');
      this.loopDepth--;
      if (tk.atName('else')) err(t.line, tk.peek().col, 'else для while не поддерживается', '');
      return { k: 'while', cond: cond, body: body, line: t.line };
    },
    parseFor: function () {
      var tk = this.tk;
      var t = tk.next(); // for
      this.loopDepth = (this.loopDepth || 0) + 1;
      // for x, y in … / for (x, y) in … — распаковка пар
      var names = null;
      if (tk.atOp('(')) {
        tk.next();
        names = [tk.expect('name', undefined, 'имя переменной цикла').v];
        while (tk.atOp(',')) { tk.next(); names.push(tk.expect('name', undefined, 'имя переменной цикла').v); }
        this.ep.expectOp(')');
      }
      var nameT = names ? { v: null } : tk.expect('name', undefined, 'имя переменной цикла');
      if (!names && tk.atOp(',')) {
        names = [nameT.v];
        while (tk.atOp(',')) { tk.next(); names.push(tk.expect('name', undefined, 'имя переменной цикла').v); }
      }
      var loopName = names ? null : nameT.v;
      if (!tk.atName('in')) err(tk.peek().line, tk.peek().col, 'Ожидалось «in» в цикле for', 'Пример: for i in range(10):');
      tk.next();
      var list = this.parseForList(); // может съесть ограничители range
      var body = this.parseSuite('for');
      if (tk.atName('else')) err(t.line, tk.peek().col, 'else для for не поддерживается', '');
      if (names) {
        // скрытая переменная __fvN: пары → unpack по именам
        this.forTmp = (this.forTmp || 0) + 1;
        var fv = '__fv' + this.forTmp;
        var pre = { k: 'unpack', targets: names.map(function (n) { return { k: 'var', name: n }; }),
          value: { k: 'var', name: fv }, line: t.line };
        body = [pre].concat(body);
        loopName = fv;
      }
      this.loopDepth--;
      if (list.range) {
        var r = list.range;
        return { k: 'forrange', name: loopName, from: r.from, to: r.to, step: r.step, inclusive: false, body: body, line: t.line };
      }
      return { k: 'forin', name: loopName, list: list.expr, body: body, line: t.line };
    },
    parseForList: function () {
      // особый случай: range(...) в заголовке for
      var tk = this.tk;
      if (tk.atName('range') && tk.peek(1) && tk.peek(1).type === 'op' && tk.peek(1).v === '(') {
        var t = tk.next(); tk.next();
        var args = [];
        while (!tk.atOp(')')) {
          args.push(this.ep.parseExpr(1));
          if (tk.atOp(',')) tk.next(); else break;
        }
        this.ep.expectOp(')');
        var r = { from: { k: 'num', v: 0 }, to: null, step: null };
        if (args.length === 1) r.to = args[0];
        else if (args.length === 2) { r.from = args[0]; r.to = args[1]; }
        else if (args.length === 3) { r.from = args[0]; r.to = args[1]; r.step = args[2]; }
        else err(t.line, t.col, 'range() принимает 1–3 аргумента');
        return { range: r };
      }
      /* тур 37 (задание 1): голый кортеж после in — «for i in 1,2,3:»
         (как в Python: элементы через запятую = кортеж) */
      var e = this.ep.parseExpr(1);
      if (this.tk.atOp(',')) {
        var items = [e];
        while (this.tk.atOp(',')) {
          this.tk.next();
          if (this.tk.at('nl') || this.tk.atOp(':')) break;   // висячая запятая
          items.push(this.ep.parseExpr(1));
        }
        return { expr: { k: 'list', items: items, line: e.line } };
      }
      return { expr: e };
    },
    parseDef: function () {
      var tk = this.tk;
      var t = tk.next(); // def
      var name = tk.expect('name', undefined, 'имя функции').v;
      this.ep.expectOp('(');
      var params = [];
      while (!tk.atOp(')')) {
        var pn = tk.expect('name', undefined, 'имя параметра').v;
        var def = null;
        if (tk.atOp('=')) { tk.next(); def = this.ep.parseExpr(1); }
        params.push(def ? { name: pn, def: def } : pn);
        if (tk.atOp(',')) tk.next(); else break;
      }
      this.ep.expectOp(')');
      if (tk.atOp('->')) tk.next(); // аннотация результата — пропустить
      if (tk.atOp(':')) {
        // возможна аннотация параметра уже съедена; здесь — начало блока
      }
      this.fnDepth = (this.fnDepth || 0) + 1;
      var body = this.parseSuite('def');
      this.fnDepth--;
      return { k: 'func', name: name, params: params, body: body, line: t.line };
    },
/** Минимальное ООП: class Имя: с методами def (первый параметр — self) */
    parseClass: function () {
      var tk = this.tk;
      var t = tk.next(); // class
      var name = tk.expect('name', undefined, 'имя класса').v;
      /* тур 54: одиночное наследование class B(A) — родитель записывается в
         extends (цепочка в кодгене: методы/поля/конструктор родителя).
         «object» и пустые скобки — база не нужна. Несколько баз — честный отказ */
      var baseName = null;
      if (tk.atOp('(')) {
        tk.next();
        var bases = [];
        while (!tk.atOp(')') && !tk.at('eof') && !tk.at('nl')) {
          var bt = tk.next();
          if (bt.type === 'name') bases.push(bt.v);
        }
        if (tk.atOp(')')) tk.next();
        bases = bases.filter(function (b2) { return b2 !== 'object'; });
        if (bases.length > 1)
          err(t.line, t.col, 'Множественное наследование не поддерживается',
            'Укажите одного родителя: class B(A):');
        if (bases.length === 1) {
          baseName = bases[0];
          if (baseName === name) err(t.line, t.col, 'Класс не может наследовать сам себя');
        }
      }
      var body = this.parseSuite('class');
      var methods = [], attrs = [];
      body.forEach(function (st) {
        if (st && st.k === 'func') methods.push(st);
        else if (st && st.k === 'assign' && !st.index) attrs.push(st);      // поле класса: x = 0
        else if (st && st.k === 'expr' && (st.e.k === 'num' || st.e.k === 'str')) { /* pass или docstring */ }
        else err(t.line, t.col, 'Внутри class поддерживаются методы def и поля',
          'Пример:\n    class Ball:\n        x = 0\n        def __init__(self): …');
      });
      /* тур 63: py=1 — семантика python (конструктор потомка со своим __init__
         НЕ зовёт родительский автоматически; потомок без __init__ наследует
         __init__ родителя С аргументами) — java-диалект зовёт неявный super() */
      return { k: 'class', name: name, extends: baseName, methods: methods, attrs: attrs, py: 1, line: t.line };
    },
    parseSimpleStmt: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.peek();
      // print с ключевыми аргументами end/sep
      if (t.type === 'name' && t.v === 'print' && tk.peek(1) && tk.peek(1).type === 'op' && tk.peek(1).v === '(') {
        tk.next(); tk.next();
        var args = [], opts = {};
        while (!tk.atOp(')')) {
          var a = ep.parseExpr(1);
          if (tk.atOp('=')) { // keyword
            tk.next();
            var val = ep.parseExpr(1);
            if (a.k === 'var' && (a.name === 'end' || a.name === 'sep')) {
              opts[a.name] = (val.k === 'str') ? val.v : null;
            } else err(t.line, t.col, 'Именованные аргументы поддерживаются только у print (end=, sep=)');
          } else args.push(a);
          if (tk.atOp(',')) tk.next(); else break;
        }
        this.ep.expectOp(')');
        var pst = { k: 'print', args: args, opts: { sep: opts.sep, nl: opts.end === undefined ? true : (opts.end === null ? true : false) }, line: t.line };
        if (opts.end !== undefined && opts.end !== null && opts.end !== '') {
          // print(..., end="x") — текст без перевода строки с хвостом
          if (opts.end) { pst.opts.nl = false; args.push({ k: 'str', v: opts.end }); }
        }
        return pst;
      }
      var e = ep.parseExpr(1);
      // кортеж целей: a, b = b, a | a, b = [x, y]
      if (tk.atOp(',')) {
        var targets = [e];
        while (tk.atOp(',')) { tk.next(); targets.push(ep.parseExpr(1)); }
        if (!tk.atOp('=')) err(t.line, t.col, 'Ожидалось «=» после перечня переменных', 'Пример:  a, b = 1, 2');
        tk.next();
        var rv = ep.parseExpr(1);
        if (tk.atOp(',')) { // кортеж справа: b, a
          var items = [rv];
          while (tk.atOp(',')) { tk.next(); items.push(ep.parseExpr(1)); }
          rv = { k: 'list', items: items, line: t.line };
        }
        for (var ti = 0; ti < targets.length; ti++) {
          var tg = targets[ti];
          if (tg.k !== 'var' && tg.k !== 'index' && tg.k !== 'mget')
            err(t.line, t.col, 'Нельзя присвоить значение этому выражению',
              'Слева от «=» должны быть переменные, элементы списка или поля объекта.');
        }
        return { k: 'unpack', targets: targets, value: rv, line: t.line };
      }
      // присваивание
      if (tk.atOp('=')) {
        tk.next();
        var val = ep.parseExpr(1);
        // цепочка: a = b = c = выражение (значение вычисляется один раз)
        if (tk.atOp('=')) {
          var ctg = [e, val];   // val — следующая цель цепочки
          while (tk.atOp('=')) { tk.next(); ctg.push(ep.parseExpr(1)); }
          var cval = ctg.pop();
          for (var ci = 0; ci < ctg.length; ci++) {
            var cg = ctg[ci];
            if (cg.k !== 'var' && cg.k !== 'index' && cg.k !== 'mget')
              err(t.line, t.col, 'Нельзя присвоить значение этому выражению',
                'Слева от «=» должны быть переменные или элементы списка.');
          }
          return { k: 'chainassign', targets: ctg, value: cval, line: t.line };
        }
        if (e.k === 'var') return { k: 'assign', name: e.name, op: '=', value: val, line: t.line };
        if (e.k === 'index') {
          if (e.obj && e.obj.k === 'var')
            return { k: 'assign', name: e.obj.name, op: '=', index: e.i, value: val, line: t.line };
          // вложенная индексация: a[i][j] = … | obj.f[i] = …
          return { k: 'assignindex', place: e, op: '=', value: val, line: t.line };
        }
        /* тур 52 (жалоба: ООП-скетч): цель-поле с ЛЮБЫМ obj (qs[0].vx = …),
           не только с переменной — раньше «qs[0].vx = 5» отвергалось */
        if (e.k === 'mget')
          return { k: 'propassign', obj: e.obj, prop: e.name, op: '=', value: val, line: t.line };
        err(t.line, t.col, 'Нельзя присвоить значение этому выражению', 'Слева от «=» должна быть переменная, элемент списка или поле объекта (p.x).');
      }
      var AUG = { '+=': 1, '-=': 1, '*=': 1, '/=': 1, '//=': 1, '%=': 1, '**=': 1 };
      if (tk.peek().type === 'op' && AUG[tk.peek().v]) {
        var op = tk.next().v;
        var val2 = ep.parseExpr(1);
        if (e.k === 'var') return { k: 'assign', name: e.name, op: op, value: val2, line: t.line };
        if (e.k === 'index') {
          if (e.obj && e.obj.k === 'var')
            return { k: 'assign', name: e.obj.name, op: op, index: e.i, value: val2, line: t.line };
          return { k: 'assignindex', place: e, op: op, value: val2, line: t.line };
        }
        /* тур 52 (жалоба: ООП-скетч): «qs[0].vx += 5» молча превращалось в
           ЧТЕНИЕ поля — присваивание терялось; теперь propassign с любым obj */
        if (e.k === 'mget')
          return { k: 'propassign', obj: e.obj, prop: e.name, op: op, value: val2, line: t.line };
        err(t.line, t.col, 'Нельзя присвоить значение этому выражению',
          'Слева от «' + op + '» должны быть переменные, элементы списка или поля объектов.');
      }
      return { k: 'expr', e: this.mapCall(e), line: t.line };
    },
    varOf: function (e, line) {
      if (e.k === 'var') return e.name;
      err(line || (this.tk.peek() && this.tk.peek().line) || 0, 0, 'Вложенная индексация в присваивании не поддерживается',
        'Поддерживается присваивание вида a[i][j] = значение');
    },
    /** Замена встроенных имён и модулей math/random в вызовах */
    mapCall: function (e) {
      var self = this;
      var fi = self.fromImports || {};
      var fiMath = fi.math, fiRnd = fi.random;
      function walk(x) {
        if (!x || typeof x !== 'object') return x;
        if (x.k === 'var') {
          // from math import pi, e … → константа (вызовы уже связаны с API)
          if (fiMath && (fiMath === '*' || fiMath[x.name]) && MATH_CONST[x.name] !== undefined)
            return { k: 'num', v: MATH_CONST[x.name], float: true };
        }
        if (x.k === 'call') {
          // from random import randint … → переименование в API-имя
          if (fiRnd && (fiRnd === '*' || fiRnd[x.name])) {
            var RNDN = { random: 'rand', randint: 'randInt', randrange: 'randInt', choice: 'randItem', uniform: 'rand' };
            if (RNDN[x.name]) x = { k: 'call', name: RNDN[x.name], args: x.args, line: x.line };
          }
          if (x.name === 'input') {
            if (x.args.length > 1) err(x.line, 0, 'input() принимает не более одного аргумента');
            return { k: 'inputexpr', prompt: x.args.length ? (x.args[0].k === 'str' ? x.args[0].v : null) : '', line: x.line };
          }
          if (BUILTIN_MAP[x.name] && x.name !== 'input') return { k: 'call', name: BUILTIN_MAP[x.name], args: x.args.map(walk), line: x.line };
          x.args = x.args.map(walk);
          return x;
        }
        if (x.k === 'mget') {
          var o = x.obj;
          if (o && o.k === 'var' && (o.name === 'math' || o.name === 'Math')) {
            if (MATH_CONST[x.name] !== undefined) return { k: 'num', v: MATH_CONST[x.name] };
            if (MATH_FN[x.name]) return { k: 'call', name: MATH_FN[x.name], args: [] };
          }
          if (o && o.k === 'var' && o.name === 'random') {
            var RND = { random: 'rand', randint: 'randInt', choice: 'randItem', shuffle: '__pyshuffle', uniform: 'rand' };
            if (RND[x.name] && RND[x.name].indexOf('__') !== 0) return { k: 'call', name: RND[x.name], args: [] };
          }
          x.obj = walk(o);
          return x;
        }
        if (x.k === 'method') {
          // math.sqrt(x) приходит как method{obj: var math, name: sqrt}
          var ob = x.obj;
          if (ob && ob.k === 'var' && (ob.name === 'math' || ob.name === 'Math')) {
            if (MATH_FN[x.name]) return { k: 'call', name: MATH_FN[x.name], args: x.args.map(walk), line: x.line };
          }
          if (ob && ob.k === 'var' && ob.name === 'random') {
            var R = { random: 'rand', randint: 'randInt', uniform: 'rand', choice: 'randItem' };
            if (R[x.name]) return { k: 'call', name: R[x.name], args: x.args.map(walk), line: x.line };
          }
          x.obj = walk(ob); x.args = (x.args || []).map(walk);
          return x;
        }
        // семантика Python для + и * (конкатенация/повтор списков и строк)
        if (x.k === 'bin' && x.op === '+')
          return { k: 'call', name: '__pyadd__', args: [walk(x.l), walk(x.r)], line: x.line };
        if (x.k === 'bin' && x.op === '*')
          return { k: 'call', name: '__pymul__', args: [walk(x.l), walk(x.r)], line: x.line };
        ['l', 'r', 'e', 'a', 'b', 'c', 'obj', 'i'].forEach(function (kk) { if (x[kk]) x[kk] = walk(x[kk]); });
        if (x.items) x.items = x.items.map(walk);
        if (x.args) x.args = x.args.map(walk);
        if (x.k === 'listcomp') { x.elt = walk(x.elt); x.iter = walk(x.iter); if (x.cond) x.cond = walk(x.cond); }
        return x;
      }
      return walk(e);
    }
  };

  /* ---------- f-строки и генераторы списков ----------
     тур 22: хук через КОНФИГ языка (exprCfg.primaryHook), БЕЗ патча прототипа */
  function pyPrimaryHook() {
    var t = this.tk.peek();
    // генератор списка: [выражение for имя in коллекция [if условие]]
    if (t.type === 'op' && t.v === '[' && this.cfg.pyComp) {
      var toks = this.tk.tokens, d = 0, hasFor = false;   // toks[0] — сама «[»
      for (var li = 1; li < toks.length; li++) {
        var lt = toks[li];
        if (lt.type === 'op' && lt.v && '([{'.indexOf(lt.v) >= 0) d++;
        else if (lt.type === 'op' && lt.v && ')]}'.indexOf(lt.v) >= 0) {
          if (d === 0 && lt.v === ']') break;
          d--;
        } else if (d === 0 && lt.type === 'name' && lt.v === 'for') { hasFor = true; break; }
        if (lt.type === 'eof') break;
      }
      if (hasFor) {
        this.tk.next(); // «[»
        var elt2 = this.parseExpr(1);
        this.tk.expect('name', 'for', 'for (генератор списка: [x for x in …])');
        var tgt2 = this.tk.expect('name', undefined, 'переменная цикла').v;
        this.tk.expect('name', 'in', 'in (генератор списка)');
        var it2 = this.parseExpr(2);       // 2: «if» рядом не захватываем (pyCond)
        var cond2 = null;
        if (this.tk.atName('if')) { this.tk.next(); cond2 = this.parseExpr(2); }
        this.tk.expect('op', ']', '] (конец генератора списка)');
        return { k: 'listcomp', elt: elt2, target: tgt2, iter: it2, cond: cond2, line: t.line };
      }
    }
    if (t.type === 'fstr') {
      this.tk.next();
      var parts = t.v.parts, out = null;
      parts.forEach(function (p) {
        var lit = { k: 'str', v: p.lit };
        var sub;
        try {
          var subP = new PyParser(p.expr);
          sub = subP.ep.parseExpr(1);
          sub = subP.mapCall(sub);
        } catch (e) { err(t.line, t.col, 'Ошибка в f-строке: {' + p.expr + '} — ' + e.message); }
        var call = p.spec
          ? { k: 'call', name: '__fmt__', args: [sub, { k: 'str', v: p.spec }] }
          : { k: 'call', name: 'str', args: [sub] };
        out = out ? { k: 'bin', op: '+', l: out, r: lit } : (p.lit ? lit : null);
        out = out ? { k: 'bin', op: '+', l: out, r: call } : call;
      });
      var tail = { k: 'str', v: t.v.tail };
      out = out ? { k: 'bin', op: '+', l: out, r: tail } : tail;
      return out;
    }
    return undefined;   // не наш случай — базовый parsePrimary продолжит
  }

  /* ---------- Метаданные модуля ---------- */
  IDE.langs = IDE.langs || {};
  IDE.langs.python = {
    id: 'python', label: 'Python', ext: 'py', profile: 'python',
    keywords: KEYWORDS,
    builtins: ['print', 'input', 'len', 'str', 'int', 'float', 'range', 'abs', 'min', 'max', 'round',
      'sum', 'sorted', 'chr', 'ord', 'type', 'drawCircle', 'drawRect', 'drawLine', 'setBackground',
      'drawText', 'clearCanvas', 'sleep', 'rand', 'randInt', 'randColor', 'rgb', 'hsl', 'sin', 'cos',
      'sqrt', 'floor', 'ceil', 'pow', 'translate', 'rotate', 'scale', 'pushState', 'popState', 'mouseX',
      'mouseY', 'mouseDown', 'keyPressed', 'frameCount', 'width', 'height', 'PI'],
    hl: { lineComments: ['#'], strings: { '"': 'c', "'": 'c' }, triples: ['"""', "'''"], keywords: KEYWORDS },   /* тур 41: тройные кавычки — многострочные строки */
    parse: function (src) {
      var ast = new PyParser(src).parseProgram();
      ast.globalsStyle = 'decl'; // global сохраняются только по объявлению `global`
      ast.srcLang = 'python';   /* тур 51: перевод сохраняет floor-семантику % и // этого языка */
      return ast;
    },
    runtimeFlags: { pythonMod: true, strictIndex: true, throwDivZero: true },
    /* тур 30: ограничения переписаны по аудиту — многое уже поддерживается */
    limitations: ['Словари {"k": v} — поддерживаются: чтение/запись по ключу, len, in, for k in d, keys/values/items, get, update',
      'Списки (в т.ч. вложенные m[1][0]), срезы с шагом a[::2], f-строки, списочные включения [x*2 for x in …], enumerate/zip, global, del a[i] — удаление элемента (тур 58)',
      'Методы списков: append, insert, pop, remove, sort, reverse, count, index; функции sorted, min, max, sum',
      'Методы строк: upper, lower, split, join, replace, find, rfind, index, strip, lstrip, rstrip, startswith, endswith, count, capitalize, title, isdigit, zfill',
      'class — с одиночным наследованием class B(A) (тур 54): вызов родителя Ball.__init__(self, …) (тур 63), полиморфизм, поля класса и static (тур 63); math.* и random.* — на встроенных функциях',
      'Без set, lambda, try/except, генераторных выражений (x for x in …); del — только del a[i] / del d[«ключ»] (удаление переменной и срезов — нет)']
  };
})();
