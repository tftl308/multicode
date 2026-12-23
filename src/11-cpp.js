/* =====================================================================
   AGENT 3: C/C++ — парсер → общее AST (учебное подмножество).
   #include/using игнорируются; int/double/float/string/bool/char/auto?
   функции + main; printf (с %d %f %s %c %%), cout <<, cin >>, scanf;
   if/else, while, do..while, for(;;), break/continue/return;
   массивы int a[N]; ++/--; тернарник ?:; sqrt/pow/abs…
   Деление: если оба операнда — целые литералы, используется целочисленное.
   ===================================================================== */
(function () {
  'use strict';
  var g = (typeof window !== 'undefined') ? window : globalThis;
  var IDE = g.IDE;
  var T = IDE.tk, err = T.err;

  var KEYWORDS = ['auto', 'bool', 'break', 'case', 'char', 'cin', 'class', 'const', 'continue', 'del',
    'cout', 'default', 'delete', 'do', 'double', 'else', 'endl', 'enum', 'false', 'float',
    'for', 'goto', 'if', 'include', 'int', 'long', 'main', 'new', 'null', 'nullptr',
    'printf', 'private', 'public', 'return', 'scanf', 'short', 'signed', 'sizeof', 'static',
    'std', 'string', 'struct', 'switch', 'template', 'this', 'throw', 'true', 'try', 'typedef',
    'union', 'unsigned', 'using', 'void', 'while', 'namespace', 'string', 'vector', 'bool'];

  var TYPES = { int: 'num', long: 'num', short: 'num', float: 'num', double: 'num', char: 'str', bool: 'bool', string: 'str', auto: 'num', unsigned: 'num', size_t: 'num' };

  function CParser(src) {
    src = src.replace(/std::/g, '').replace(/^[ \t]*#[^\n]*$/gm, '');
    this.tk = new T.Tokenizer(src, {
      lineComments: ['//'],
      blockComments: [['/*', '*/']],
      strings: { '"': 'c', "'": 'c' },
      ops: ['#', '->', '++', '--', '<<', '>>', '<=', '>=', '==', '!=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '*', '/', '%', '+', '-', '<', '>', '=', '!', '&', '|', '^', '~', '?', ':', ';', ',', '.', '(', ')', '[', ']', '{', '}']
    });
    this.stringVars = {}; // переменные, объявленные как string
    this.exprCfg = {
      unary: { '-': 1, '+': 1, '!': 1, '*': 1, '&': 1, '~': 1, '++': 1, '--': 1 },
      ternary: true,
      exprPost: T.exprHooks.ternary, unaryHook: T.exprHooks.prefixIncDec,
      /* тур 29: касты C/Java «(int)x», «(double)выражение» — раньше работали только
         с дополнительными скобками «(int)(x)» (это парсилось как вызов int(…)).
         Канонический вид школьника: (int)Math.pow(2, 10), (double)a / b */
      primaryHook: function () {
        var tk = this.tk;
        if (tk.atOp('(') && tk.peek(1) && tk.peek(1).type === 'name' &&
            /^(int|long|short|byte|float|double)$/.test(tk.peek(1).v) &&
            tk.peek(2) && tk.peek(2).type === 'op' && tk.peek(2).v === ')') {
          var tn = tk.peek(1).v;
          tk.next(); tk.next(); tk.next();
          var operand = this.parseExpr(11);
          return { k: 'call', name: (tn === 'int' || tn === 'long' || tn === 'short' || tn === 'byte') ? 'int' : 'num', args: [operand], __cast: 1 };
        }
        return undefined;
      },   // тур 22
      consts: { 'true': { k: 'bool', v: true }, 'false': { k: 'bool', v: false }, 'nullptr': { k: 'null' }, 'null': { k: 'null' }, 'NULL': { k: 'null' } },
      ops: {
        '||': [1, '||'], '&&': [2, '&&'], '|': [3, '|'], '^': [4, '^'], '&': [5, '&'],
        '==': [6, '=='], '!=': [6, '!='],
        '<': [7, '<'], '>': [7, '>'], '<=': [7, '<='], '>=': [7, '>='],
        '<<': [8, '<<'], '>>': [8, '>>'],
        '+': [9, '+'], '-': [9, '-'],
        '*': [10, '*'], '/': [10, '/'], '%': [10, '%']
      }
    };
    this.ep = new T.ExprParser(this.tk, this.exprCfg);
    this.ep.unaryPrec = 11;
    this.ep.wordUnaryPrec = 3;
  }
  CParser.prototype = {
    parseProgram: function () {
      var tk = this.tk, globals = [], funcs = [], mainBody = null, topStmts = [];
      var STMT_KW = { 'if': 1, 'while': 1, 'for': 1, 'do': 1, 'return': 1, 'break': 1, 'continue': 1,
        'print': 1, 'println': 1, 'printf': 1, 'del': 1 };   /* тур 58: del a[i] — оператор (не объявление) */
      this.skip();
      while (!tk.at('eof')) {
        var t = tk.peek();
        /* оператор скетча на верхнем уровне: if/for/…, вызов имя(…),
           присваивание x = 5 / a[0] = 1 / x += 2 / x++ / cout << …
           (тур 40: перевод из других языков — голый скетч без main) */
        var isTypeNmC = /^(int|float|double|char|bool|void|long|short|unsigned|signed|string|auto|size_t|const|static|inline)$/.test(t.v);
        if (t.type === 'name' && !isTypeNmC && (STMT_KW[t.v] || (tk.tokens[1] &&
            (tk.tokens[1].v === '(' || tk.tokens[1].v === '<<' || tk.tokens[1].v === '[' ||
             /^(=|\+=|-=|\*=|\/=|%=|\+\+|--)$/.test(tk.tokens[1].v))))) {
          topStmts = topStmts.concat(this.parseStmt());
          this.skip();
          continue;
        }
        if (tk.atOp('#')) { // директивы препроцессора — до конца строки
          while (!tk.at('nl') && !tk.at('eof') && !(tk.atOp(';'))) tk.next();
          this.skip();
          continue;
        }
        if (tk.atName('using')) { while (!tk.atOp(';') && !tk.at('eof')) tk.next(); this.skip(); continue; }
        if (tk.atName('typedef') || tk.atName('struct') || tk.atName('class') || tk.atName('enum')) {
          err(t.line, t.col, 'Конструкция ' + t.v + ' не поддерживается', 'Используйте простые типы и функции.');
        }
        // объявление или функция
        var unit = this.parseDeclOrFunc();
        if (unit.main) mainBody = unit.stmts;
        else if (unit.func) funcs.push(unit.stmt);
        else globals = globals.concat(unit.stmts);
        this.skip();
      }
      // main() не обязателен: чистый скетч — глобальные переменные + setup()/draw()
      return { body: globals.concat(funcs, topStmts, mainBody || []) };
    },
    skip: function () { while (this.tk.atOp(';') || this.tk.at('nl')) this.tk.next(); },
    /** [const/static] тип имя (…) {…} | тип имя [= …] [, …]; | тип имя[N]; */
    parseDeclOrFunc: function () {
      var tk = this.tk, ep = this.ep;
      while (tk.atName('const') || tk.atName('static') || tk.atName('inline') || tk.atName('unsigned') || tk.atName('signed')) tk.next();
      if (!tk.atName()) {
        var t0 = tk.peek();
        err(t0.line, t0.col, 'Ожидалось объявление (тип) или функция', 'Например: int x = 5; или int main() { ... }');
      }
      var typeTok = tk.next().v;
      if (tk.atName() && !tk.atName('main')) { // long long и т.п.
        if (TYPES[tk.peek().v]) { typeTok = tk.next().v; }
      }
      var nameT = tk.expect('name', undefined, 'имя переменной или функции');
      var name = nameT.v;
      // функция: имя (
      if (tk.atOp('(')) {
        var params = this.parseParams();
        this.skip();
        var body = this.parseBraced();
        if (name === 'main') return { main: true, stmts: body };
        return { func: true, stmt: { k: 'func', name: name, params: params, body: body, line: nameT.line } };
      }
      // переменная (глобальная)
      var out = [];
      this.parseVarRest(typeTok, name, out, nameT);
      this.skip();
      return { stmts: out };
    },
    parseParams: function () {
      var tk = this.tk, params = [];
      this.ep.expectOp('(');
      this.skip();
      while (!tk.atOp(')')) {
        while (tk.atName('const')) tk.next();
        var ptype = tk.atName() ? tk.next().v : 'double';
        if (tk.atName() && !tk.atOp(')')) { if (TYPES[tk.peek().v]) ptype = tk.next().v; }
        while (tk.atOp('&') || tk.atOp('*')) tk.next(); // ссылки/указатели
        var pname = tk.atName() ? tk.next().v : null;
        if (tk.atOp('[')) { tk.next(); if (!tk.atOp(']')) this.ep.parseExpr(1); this.ep.expectOp(']'); }
        if (pname) { params.push(pname); if (ptype === 'string' || ptype === 'char') this.stringVars[pname] = 1; }
        if (tk.atOp(',')) { tk.next(); this.skip(); continue; }
        break;
      }
      this.ep.expectOp(')');
      return params;
    },
    /** продолжение объявления переменных после имени: [= expr] | [N] [, далее] */
    parseVarRest: function (type, name, out, nameT) {
      var tk = this.tk, ep = this.ep;
      while (tk.atOp('*') || tk.atOp('&')) tk.next();
      var size = null;
      if (tk.atOp('[')) { // массив
        tk.next();
        size = this.m(ep.parseExpr(1));   /* тур 52: маппинги/целое деление литералов и в объявлениях */
        this.ep.expectOp(']');
        var val0 = { k: 'call', name: '__newarr', args: [size] };
        if (tk.atOp('=')) { // int a[3] = {1, 2, 3};
          tk.next();
          if (tk.atOp('{')) {
            tk.next();
            var items0 = [];
            while (!tk.atOp('}')) {
              items0.push(this.m(ep.parseExpr(1)));
              if (tk.atOp(',')) tk.next(); else break;
            }
            this.ep.expectOp('}');
            val0 = { k: 'list', items: items0 };
          } else val0 = this.m(ep.parseExpr(1));
        }
        var st0 = { k: 'var', name: name, value: val0, line: nameT.line };
        this.ep.attachComments(st0);
        out.push(st0);
      } else {
        var init = null;
        if (tk.atOp('=')) {
          tk.next();
          if (tk.atOp('{')) { // инициализация списка {1,2,3}
            tk.next();
            var items = [];
            while (!tk.atOp('}')) {
              items.push(this.m(ep.parseExpr(1)));
              if (tk.atOp(',')) tk.next(); else break;
            }
            this.ep.expectOp('}');
            init = { k: 'list', items: items };
          } else init = this.m(ep.parseExpr(1));
        }
        if (type === 'string') this.stringVars[name] = 1;
        var st = { k: 'var', name: name, value: init, line: nameT.line };
        this.ep.attachComments(st);
        out.push(st);
      }
      if (tk.atOp(',')) {
        tk.next();
        var nt = tk.expect('name', undefined, 'имя переменной');
        this.parseVarRest(type, nt.v, out, nt);
      }
    },
    parseBraced: function () {
      var tk = this.tk;
      this.ep.expectOp('{');
      var out = [];
      this.skip();
      while (!tk.atOp('}') && !tk.at('eof')) {
        out = out.concat(this.parseStmt());
        this.skip();
      }
      this.ep.expectOp('}');
      return out;
    },
    /** Выражение с присваиванием: x = expr | x += expr | x[i] = expr | i++ */
    parseAssignExpr: function () {
      var ep = this.ep, tk = this.tk;
      var e = this.m(ep.parseExpr(1));
      var AUG = { '=': '=', '+=': '+=', '-=': '-=', '*=': '*=', '/=': '/=', '%=': '%=' };
      var t = tk.peek();
      if (t.type === 'op' && AUG[t.v]) {
        tk.next();
        var val = this.parseAssignExpr();
        if (e.k === 'var') return { k: 'assign', name: e.name, op: AUG[t.v], value: val, line: t.line };
        if (e.k === 'index' && e.obj && e.obj.k === 'var')
          return { k: 'assign', name: e.obj.name, index: e.i, op: AUG[t.v], value: val, line: t.line };
        err(t.line, t.col, 'Некорректная левая часть присваивания');
      }
      return e;
    },
    /** возвращает массив операторов (объявления дают несколько) */
    parseStmt: function () {
      // лимит вложенности (аудит №18): защита стека парсера
      this._nest = (this._nest || 0) + 1;
      if (this._nest > 1000) err(this.tk.peek().line, this.tk.peek().col,
        'Слишком глубокая вложенность',
        'Больше 1000 вложенных блоков/скобок — наверняка незакрытый блок или лишние отступы. Разбейте код на функции.');
      try {


      var tk = this.tk, ep = this.ep;
      var t = tk.peek();
      if (tk.atOp('{')) return [{ k: 'seq', list: this.parseBraced(), line: t.line }];
      if (tk.atOp(';')) { tk.next(); return []; }
      if (t.type === 'name') {
        switch (t.v) {
          case 'if': return [this.parseIf()];
          case 'while': return [this.parseWhile()];
          case 'do': return [this.parseDoWhile()];
          case 'for': return [this.parseFor()];
          case 'return': {
            tk.next();
            var val = null;
            if (!tk.atOp(';')) val = this.m(ep.parseExpr(1));
            this.ep.expectOp(';');
            return [{ k: 'return', value: val, line: t.line }];
          }
          case 'break': case 'continue': tk.next(); this.ep.expectOp(';'); return [{ k: t.v, line: t.line }];
          case 'del': {
            /* тур 58: del a[i] — удаление элемента (диалект; в C-массивах нет удаления) */
            if (tk.peek(1) && tk.peek(1).type === 'name') {
              tk.next();
              var dTC = ep.parseExpr(1);
              this.ep.expectOp(';');
              if (!dTC || dTC.k !== 'index')
                err(t.line, t.col, 'После del ожидается элемент списка',
                  'del удаляет элемент по индексу: del a[i].');
              return [{ k: 'del', target: dTC, line: t.line }];
            }
          }
          case 'printf': case 'sprintf_ok': return [this.parsePrintf(t)];
          case 'cin': return [this.parseCin(t)];
          case 'typedef': case 'struct': case 'switch': case 'class':
            err(t.line, t.col, 'Конструкция ' + t.v + ' не поддерживается в учебном подмножестве', '');
          case 'endl': err(t.line, t.col, 'endl вне cout', '');
        }
        // объявление локальной переменной?
        if (TYPES[t.v] && !tk.atOp(':')) {
          var type = tk.next().v;
          var nameT = tk.expect('name', undefined, 'имя переменной');
          var out = [];
          this.parseVarRest(type, nameT.v, out, nameT);
          this.ep.expectOp(';');
          return out;
        }
        // cout << … / scanf / выражение
        if (t.v === 'cout' && tk.peek(1) && tk.peek(1).v === '<<') return [this.parseCout(t)];
        if (t.v === 'scanf') return [this.parseScanf(t)];
      }
      // выражение (присваивание, вызов, ++/--)
      var e = this.parseAssignExpr();
      this.ep.expectOp(';');
      if (e.k === 'update') return [this.updateToAssign(e)];
      if (e.k === 'assign') return [e];
      return [{ k: 'expr', e: e, line: t.line }];
      } finally { this._nest--; }

    },
    updateToAssign: function (e) {
      return { k: 'assign', name: e.name, index: e.index, op: e.dir > 0 ? '+=' : '-=', value: { k: 'num', v: 1 }, line: e.line };
    },
    parseIf: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.next();
      this.ep.expectOp('(');
      var cond = this.m(ep.parseExpr(1));
      this.ep.expectOp(')');
      this.skip();
      var then = this.parseStmt();
      var st = { k: 'if', cond: cond, then: then, elifs: [], else: null, line: t.line };
      this.skip();
      if (tk.atName('else')) {
        tk.next();
        this.skip();
        st.else = this.parseStmt();
      }
      return st;
    },
    parseWhile: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.next();
      this.ep.expectOp('(');
      var cond = this.m(ep.parseExpr(1));
      this.ep.expectOp(')');
      this.skip();
      var body = this.parseStmt();
      return { k: 'while', cond: cond, body: body, line: t.line };
    },
    parseDoWhile: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.next(); // do
      this.skip();
      var body = this.parseStmt();
      tk.expect('name', 'while', 'while');
      this.ep.expectOp('(');
      var cond = this.m(ep.parseExpr(1));
      this.ep.expectOp(')');
      this.ep.expectOp(';');
      return { k: 'dowhile', body: body, cond: cond, until: false, line: t.line };
    },
    parseFor: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.next(); // for
      this.ep.expectOp('(');
      // init
      var init;
      if (tk.atOp(';')) { tk.next(); init = null; }
      else if (tk.atName() && TYPES[tk.peek().v]) {
        var type = tk.next().v;
        var nt = tk.expect('name', undefined, 'переменная цикла');
        var tmp = [];
        this.parseVarRest(type, nt.v, tmp, nt);
        init = tmp[0];
        this.ep.expectOp(';');
      } else {
        var e = this.parseAssignExpr();
        if (e.k === 'update') init = this.updateToAssign(e);
        else init = e;
        this.ep.expectOp(';');
      }
      var cond = null;
      if (!tk.atOp(';')) cond = this.m(ep.parseExpr(1));
      this.ep.expectOp(';');
      var upd = null;
      if (!tk.atOp(')')) {
        var ue = this.parseAssignExpr();
        upd = (ue.k === 'update') ? this.updateToAssign(ue) : ue;
      }
      this.ep.expectOp(')');
      this.skip();
      var body = this.parseStmt();
      return {
        k: 'for',
        init: init || { k: 'expr', e: { k: 'num', v: 0 } },
        cond: cond || { k: 'bool', v: true },
        update: upd || { k: 'expr', e: { k: 'num', v: 0 } },
        body: body, line: t.line
      };
    },
    parsePrintf: function (t) {
      var tk = this.tk, ep = this.ep;
      tk.next();
      this.ep.expectOp('(');
      var first = ep.parseExpr(1);
      this.skip();
      var args = [];
      while (!tk.atOp(')')) {
        if (tk.atOp(',')) { tk.next(); this.skip(); continue; }
        args.push(this.m(ep.parseExpr(1)));
        this.skip();
      }
      this.ep.expectOp(')');
      this.ep.expectOp(';');
      if (first.k !== 'str') { // printf(x) — печатаем значение
        return { k: 'print', args: [this.m(first)].concat(args), opts: { sep: ' ', nl: true }, line: t.line };
      }
      return { k: 'printf', fmt: first.v, args: args, line: t.line };
    },
    parseScanf: function (t) {
      var tk = this.tk, ep = this.ep;
      tk.next();
      this.ep.expectOp('(');
      var fmt = ep.parseExpr(1);
      this.skip();
      var targets = [];
      while (!tk.atOp(')')) {
        if (tk.atOp(',')) { tk.next(); this.skip(); continue; }
        if (tk.atOp('&')) {
          tk.next();
          var nt = tk.expect('name', undefined, 'имя переменной');
          targets.push(nt.v);
          if (tk.atOp(',')) { tk.next(); this.skip(); }
          continue;
        }
        // строки без &
        var nt2 = tk.expect('name', undefined, 'имя переменной');
        targets.push(nt2.v);
        if (tk.atOp(',')) { tk.next(); this.skip(); }
      }
      this.ep.expectOp(')');
      this.ep.expectOp(';');
      var kinds = String(fmt && fmt.v || '%d').match(/%[a-z]/g) || [];
      var kindNum = function (spec) { return spec !== '%s' && spec !== '%c'; };
      // каждая цель — отдельный ввод с типом по спецификатору
      var out = { k: 'seq', list: [], line: t.line };
      targets.forEach(function (name, i) {
        var spec = kinds[i] || '%d';
        out.list.push({ k: 'input', targets: [name], kind: kindNum(spec) ? 'num' : 'str', prompt: '' });
      });
      return out;
    },
    parseCout: function (t) {
      var tk = this.tk, ep = this.ep;
      tk.next(); // cout
      var args = [], pendingNl = false;
      while (tk.atOp('<<')) {
        tk.next();
        this.skip();
        if (tk.atName('endl')) {
          tk.next(); pendingNl = true; args.push({ k: 'str', v: '\n', __nl: true });
          continue;
        }
        args.push(this.m(ep.parseExpr(9))); // приоритет выше <<, чтобы не съесть разделитель
      }
      this.ep.expectOp(';');
      return { k: 'print', args: args, opts: { sep: '', nl: false }, line: t.line };
    },
    parseCin: function (t) {
      var tk = this.tk, ep = this.ep;
      tk.next(); // cin
      var targets = [];
      while (tk.atOp('>>')) {
        tk.next(); this.skip();
        var nt = tk.expect('name', undefined, 'имя переменной');
        targets.push(nt.v);
      }
      this.ep.expectOp(';');
      var kind = 'num';
      targets.forEach(function (n) { if (this.stringVars[n]) kind = 'str'; }, this);
      return { k: 'input', targets: targets, kind: kind, prompt: '', line: t.line };
    },
    /** замена встроенных и постобработка (int/int, ++/--, cout внутри выражений) */
    m: function (x) {
      var self = this;
      function walk(x) {
        if (!x || typeof x !== 'object') return x;
        // целочисленное деление литералов: 7 / 2 → 3
        if (x.k === 'bin' && x.op === '/' && isIntLit(x.l) && isIntLit(x.r)) {
          return { k: 'bin', op: '//', l: x.l, r: x.r };
        }
        if (x.k === 'un' && (x.op === '++' || x.op === '--')) {
          return { k: 'update', name: x.e.name, index: x.e.k === 'index' ? x.e.i : null, dir: x.op === '++' ? 1 : -1, line: x.line };
        }
        if (x.k === 'call') {
          var a = x.args.map(walk);
          switch (x.name) {
            case 'sqrt': case 'fabs': case 'abs': case 'sin': case 'cos': case 'tan':
            case 'floor': case 'ceil': case 'pow': case 'atan2':
              var MAP = { fabs: 'abs', atan2: 'atan2' };
              return { k: 'call', name: MAP[x.name] || x.name, args: a };
            case 'rand': return { k: 'call', name: 'randInt', args: [{ k: 'num', v: 0 }, { k: 'num', v: 32767 }] };
            case 'srand': case 'system': case 'fflush': case 'setlocale': return { k: 'num', v: 0 };
            case 'strlen': return { k: 'call', name: 'len', args: a };
            case 'atoi': case 'atof': return { k: 'call', name: 'num', args: a };
            case 'toupper': return { k: 'method', obj: a[0], name: 'upper', args: [] };
            case 'tolower': return { k: 'method', obj: a[0], name: 'lower', args: [] };
            case 'getchar': return { k: 'inputexpr', prompt: '' };
            case 'gets': case 'fgets': case 'getline': return { k: 'inputexpr', prompt: '' };
          }
          return { k: 'call', name: x.name, args: a };
        }
        if (x.k === 'method') {
          var ob = x.obj;
          if (ob && ob.k === 'var' && (ob.name === 'cin' || ob.name === 'std')) {
            if (x.name === 'getline') return { k: 'inputexpr', prompt: '' };
          }
          if (ob && ob.k === 'mget' && ob.obj && ob.obj.k === 'var' && ob.obj.name === 'std' && ob.name === 'cin') {
            if (x.name === 'getline') return { k: 'inputexpr', prompt: '' };
          }
          x.obj = walk(ob); x.args = (x.args || []).map(walk);
          return x;
        }
        if (x.k === 'mget') {
          var o2 = x.obj;
          if (o2 && o2.k === 'var' && o2.name === 'cout') {
            return { k: 'call', name: '__co', args: [] }; // редко; общий случай
          }
          x.obj = walk(o2);
          return x;
        }
        ['l', 'r', 'e', 'a', 'b', 'c', 'obj', 'i'].forEach(function (kk) { if (x[kk]) x[kk] = walk(x[kk]); });
        if (x.items) x.items = x.items.map(walk);
        if (x.args) x.args = x.args.map(walk);
        return x;
      }
      function isIntLit(e) {
        if (e.k === 'num' && !e.float && isFinite(e.v) && e.v === Math.floor(e.v)) return true;
        if (e.k === 'bin' && (e.op === '+' || e.op === '-' || e.op === '*')) return isIntLit(e.l) && isIntLit(e.r);
        if (e.k === 'un' && e.op === '-') return isIntLit(e.e);
        return false;
      }
      return walk(x);
    }
};

  /* тернарник ?: и префиксные ++/-- — тур 22: подключены через exprCfg
     (IDE.tk.exprHooks), прототип ExprParser больше НЕ патчится */
  /* постфиксный ++/-- уже обрабатывается БАЗОВЫМ parsePostfix (07-tokenizer),
     отдельный патч-дубль удалён (тур 22) */

  IDE.langs.c = {
    id: 'c', label: 'C++', ext: 'cpp', profile: 'c',
    keywords: KEYWORDS,
    builtins: ['printf', 'scanf', 'cout', 'cin', 'endl', 'sqrt', 'pow', 'abs', 'rand', 'drawCircle', 'drawRect', 'drawLine', 'setBackground', 'drawText', 'clearCanvas', 'sleep'],
    hl: { lineComments: ['//'], blockComments: [['/*', '*/']], strings: { '"': 'c', "'": 'c' }, keywords: KEYWORDS },
    parse: function (src) {
      var __gs = function (a) { a.globalsStyle = 'locals'; return a; };   // тур 27: локалы функций локальны
 return __gs(new CParser(src).parseProgram()); },
    runtimeFlags: { strictIndex: true, throwDivZero: true }   /* тур 31 (аудит №12): границы массивов проверяются */,
    limitations: ['Скетч без #include и main — как в Processing (инструкции на верхнем уровне; main не нужен); функции, int/double/float/char/bool/string, массивы a[N], printf/cout/cin/scanf',
      'Каркас: void setup() {…} / void draw() {…}',
      'Целочисленное деление выполняется только для целых литералов (7/2=3); в остальных случаях используйте (int)(a/b)',
      'Без struct/class/switch/указателей/шаблонов',
      'Строки — как в std::string: +, length(), сравнение; for с любым шагом (i += 2)']
  };
})();
