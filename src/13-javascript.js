/* =====================================================================
   AGENT 3: JavaScript — два режима.
   1) Основной: собственный парсер ПОДМНОЖЕСТВА JS → общее AST →
      инструментированный код (отладчик, стоп-кнопка работают!).
   2) Fallback: если парсер не осилил код — нативный запуск через
      new Function (без отладчика, честная семантика JS).
   ===================================================================== */
(function () {
  'use strict';
  var g = (typeof window !== 'undefined') ? window : globalThis;
  var IDE = g.IDE;
  var T = IDE.tk, err = T.err;

  var KEYWORDS = ['break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'del',
    'default', 'delete', 'do', 'else', 'export', 'extends', 'finally', 'for', 'function',
    'if', 'import', 'in', 'instanceof', 'let', 'new', 'of', 'return', 'super', 'switch',
    'this', 'throw', 'try', 'typeof', 'var', 'void', 'while', 'with', 'yield', 'true',
    'false', 'null', 'undefined', 'console', 'log', 'alert', 'prompt', 'Math'];

  function JSParser(src) {
    this.tk = new T.Tokenizer(src, {
      lineComments: ['//'],
      blockComments: [['/*', '*/']],
      strings: { '"': 'c', "'": 'c', '`': 'raw' },
      ops: ['===', '!==', '==', '!=', '<=', '>=', '&&', '||', '**', '++', '--', '+=', '-=',
        '*=', '/=', '%=', '*', '/', '%', '+', '-', '<', '>', '=', '!', '&', '|', '^', '~',
        '?', ':', ';', ',', '.', '(', ')', '[', ']', '{', '}']
    });
    this.exprCfg = {
      unary: { '-': 1, '+': 1, '!': 1, '~': 1, 'typeof': 1 },
      ternary: true, allowObjects: true,
      exprPost: T.exprHooks.ternary, unaryHook: T.exprHooks.prefixIncDec,   // тур 22
      consts: {
        'true': { k: 'bool', v: true }, 'false': { k: 'bool', v: false },
        'null': { k: 'null' }, 'undefined': { k: 'null' },
        'NaN': { k: 'num', v: NaN }, 'Infinity': { k: 'num', v: Infinity }
      },
      ops: {
        '||': [1, '||'], '&&': [2, '&&'],
        '|': [3, '|'], '^': [4, '^'], '&': [5, '&'],
        '===': [6, '=='], '!==': [6, '!='], '==': [6, '=='], '!=': [6, '!='],
        '<': [7, '<'], '>': [7, '>'], '<=': [7, '<='], '>=': [7, '>='],
        '<<': [8, '<<'], '>>': [8, '>>'],
        '+': [9, '+'], '-': [9, '-'],
        '*': [10, '*'], '/': [10, '/'], '%': [10, '%'], '**': [12, '**', true]
      }
    };
    this.ep = new T.ExprParser(this.tk, this.exprCfg);
    this.ep.unaryPrec = 11;
  }
  JSParser.prototype = {
    parseProgram: function () {
      var out = [];
      this.skipSemi();
      while (!this.tk.at('eof')) {
        out = out.concat(this.parseStmt());
        this.skipSemi();
      }
      return { body: out };
    },
    skipSemi: function () { while (this.tk.atOp(';')) this.tk.next(); },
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
      if (t.type === 'op' && t.v === ';') { tk.next(); return []; }
      if (t.type === 'name') {
        switch (t.v) {
          case 'var': case 'let': case 'const': return this.parseDecl(t.v);
          case 'function': {
            tk.next();
            var name = tk.expect('name', undefined, 'имя функции').v;
            return [this.parseFuncRest(name, t.line)];
          }
          case 'if': return [this.parseIf()];
          case 'while': return [this.parseWhile()];
          case 'do': return [this.parseDoWhile()];
          case 'for': return [this.parseFor()];
          case 'return': {
            tk.next();
            var val = null;
            if (!tk.atOp(';') && !tk.atOp('}') && !tk.at('eof')) val = this.m(ep.parseExpr(1));
            this.skipSemi();
            return [{ k: 'return', value: val, line: t.line }];
          }
          case 'break': case 'continue': tk.next(); this.skipSemi(); return [{ k: t.v, line: t.line }];
          case 'del': {
            /* тур 58: del a[i] — удаление элемента (как в python; arr.splice(i,1)) */
            if (tk.peek(1) && tk.peek(1).type === 'name') {
              tk.next();
              var dT = ep.parseExpr(1);
              this.skipSemi();
              if (!dT || dT.k !== 'index')
                err(t.line, t.col, 'После del ожидается элемент списка',
                  'del удаляет элемент по индексу: del a[i]. Удаление переменной не поддерживается.');
              return [{ k: 'del', target: dT, line: t.line }];
            }
            /* не оператор del (например, del = 5) — обычное выражение */
          }
          case 'switch': case 'try': case 'class': case 'throw':
            err(t.line, t.col, 'Конструкция ' + t.v + ' не поддерживается парсером подмножества JS',
              'Программа будет запущена в «нативном режиме» без отладчика, если убрать эту ошибку нельзя.');
        }
      }
      var e = this.parseAssignExpr();
      this.skipSemi();
      if (e.k === 'update') return [this.updateToAssign(e)];
      if (e.k === 'assign' || e.k === 'propassign') return [e];
      return [{ k: 'expr', e: e, line: t.line }];
      } finally { this._nest--; }
},
    parseDecl: function (kw) {
      var tk = this.tk, ep = this.ep;
      var t = tk.next(); // var/let/const
      var out = [];
      while (true) {
        var nt = tk.expect('name', undefined, 'имя переменной');
        var init = null;
        if (tk.atOp('=')) {
          tk.next();
          init = this.parseAssignExpr();
        }
        var st = { k: 'var', name: nt.v, value: init, line: nt.line };
        this.ep.attachComments(st);
        out.push(st);
        if (tk.atOp(',')) { tk.next(); continue; }
        break;
      }
      this.skipSemi();
      return out;
    },
    parseFuncRest: function (name, line) {
      var tk = this.tk, ep = this.ep;
      ep.expectOp('(');
      var params = this.parseParams();
      ep.expectOp(')');
      var body = this.parseBraced();
      var st = { k: 'func', name: name, params: params, body: body, line: line || 0 };
      this.ep.attachComments(st);
      return st;
    },
    parseParams: function () {
      var tk = this.tk, params = [];
      while (!tk.atOp(')')) {
        params.push(tk.expect('name', undefined, 'имя параметра').v);
        if (tk.atOp('=')) { // значения по умолчанию
          tk.next();
          this.ep.parseExpr(1);
        }
        if (tk.atOp(',')) { tk.next(); continue; }
        break;
      }
      return params;
    },
    parseBraced: function () {
      var tk = this.tk;
      this.ep.expectOp('{');
      var out = [];
      this.skipSemi();
      while (!tk.atOp('}') && !tk.at('eof')) {
        out = out.concat(this.parseStmt());
        this.skipSemi();
      }
      this.ep.expectOp('}');
      return out;
    },
    parseAssignExpr: function () {
      var ep = this.ep, tk = this.tk;
      var e = this.m(ep.parseExpr(1));
      if (e.k === 'un' && (e.op === '++' || e.op === '--') && (e.e.k === 'var' || e.e.k === 'index')) {
        return { k: 'update', name: e.e.k === 'var' ? e.e.name : e.e.obj.name, index: e.e.k === 'index' ? e.e.i : null, dir: e.op === '++' ? 1 : -1, line: e.line };
      }
      var AUG = { '=': '=', '+=': '+=', '-=': '-=', '*=': '*=', '/=': '/=', '%=': '%=' };
      var t = tk.peek();
      if (t.type === 'op' && AUG[t.v]) {
        tk.next();
        var val = this.parseAssignExpr();
        if (e.k === 'var') return { k: 'assign', name: e.name, op: AUG[t.v], value: val, line: t.line };
        if (e.k === 'index' && e.obj && e.obj.k === 'var')
          return { k: 'assign', name: e.obj.name, index: e.i, op: AUG[t.v], value: val, line: t.line };
        if (e.k === 'mget' && e.obj)
          return { k: 'propassign', obj: e.obj, prop: e.name, op: AUG[t.v], value: val, line: t.line };
        err(t.line, t.col, 'Некорректная левая часть присваивания');
      }
      return e;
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
      this.skipSemi();
      var then = this.parseStmt();
      var st = { k: 'if', cond: cond, then: then, elifs: [], else: null, line: t.line };
      this.skipSemi();
      if (tk.atName('else')) {
        tk.next(); this.skipSemi();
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
      this.skipSemi();
      return { k: 'while', cond: cond, body: this.parseStmt(), line: t.line };
    },
    parseDoWhile: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.next();
      this.skipSemi();
      var body = this.parseStmt();
      tk.expect('name', 'while', 'while');
      this.ep.expectOp('(');
      var cond = this.m(ep.parseExpr(1));
      this.ep.expectOp(')');
      this.skipSemi();
      return { k: 'dowhile', body: body, cond: cond, until: false, line: t.line };
    },
    parseFor: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.next();
      this.ep.expectOp('(');
      // for (let x of arr)
      if ((tk.atName('let') || tk.atName('var') || tk.atName('const') || tk.atName()) &&
          tk.peek(1) && tk.peek(1).type === 'name' && tk.peek(2) && tk.peek(2).type === 'name' && tk.peek(2).v === 'of') {
        tk.next();
        var vn = tk.next().v;
        tk.next(); // of
        var list = this.m(ep.parseExpr(1));
        this.ep.expectOp(')');
        this.skipSemi();
        var body = this.parseStmt();
        return { k: 'forin', name: vn, list: list, body: body, line: t.line };
      }
      var init;
      if (tk.atOp(';')) { tk.next(); init = null; }
      else if (tk.atName('var') || tk.atName('let') || tk.atName('const')) {
        var decls = this.parseDecl();
        init = decls[0];
      } else {
        var e = this.parseAssignExpr();
        init = (e.k === 'update') ? this.updateToAssign(e) : e;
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
      this.skipSemi();
      return {
        k: 'for',
        init: init || { k: 'expr', e: { k: 'num', v: 0 } },
        cond: cond || { k: 'bool', v: true },
        update: upd || { k: 'expr', e: { k: 'num', v: 0 } },
        body: this.parseStmt(), line: t.line
      };
    },
    /** console.log, Math.*, alert, prompt, Number/String/parseInt … */
    m: function (x) {
      var self = this;
      function walk(x) {
        if (!x || typeof x !== 'object') return x;
        if (x.k === 'method') {
          var ob = x.obj, args = (x.args || []).map(walk);
          // console.log(...) → print(...) — obj может быть var или mget
          if (ob && ((ob.k === 'var' && ob.name === 'console') ||
              (ob.k === 'mget' && ob.obj && ob.obj.k === 'var' && ob.obj.name === 'console'))) {
            return { k: 'call', name: 'print', args: args };
          }
          // Math.max(...) — method{obj: mget(Math).max, args}
          if (ob && ob.k === 'mget' && ob.obj && ob.obj.k === 'var' && ob.obj.name === 'Math') {
            if (MATHJ[ob.name]) return { k: 'call', name: MATHJ[ob.name], args: args };
          }
          if (ob && ob.k === 'var' && ob.name === 'Math') {
            if (MATHJ[x.name]) return { k: 'call', name: MATHJ[x.name], args: args };
          }
          // строковые/массивные методы остаются method (рантайм __method__)
          return { k: 'method', obj: walk(ob), name: x.name, args: args };
        }
        if (x.k === 'mget') {
          var o = x.obj;
          if (o && o.k === 'mget' && o.obj && o.obj.k === 'var' && o.obj.name === 'Math') {
            if (o.name === 'PI') return { k: 'num', v: Math.PI };
            if (o.name === 'E') return { k: 'num', v: Math.E };
          }
          if (o && o.k === 'var' && o.name === 'Math' && (x.name === 'PI' || x.name === 'E')) {
            return { k: 'num', v: x.name === 'PI' ? Math.PI : Math.E };
          }
          x.obj = walk(o);
          return x;
        }
        if (x.k === 'call') {
          var a = x.args.map(walk);
          switch (x.name) {
            case 'alert': return { k: 'call', name: 'print', args: a };
            case 'prompt': return { k: 'inputexpr', prompt: (a[0] && a[0].k === 'str') ? a[0].v : '' };
            case 'parseInt': return { k: 'call', name: 'int', args: [a[0]] };
            case 'parseFloat': case 'Number': return { k: 'call', name: 'num', args: [a[0]] };
            case 'String': return { k: 'call', name: 'str', args: [a[0]] };
            case 'Boolean': return { k: 'call', name: '__pybool', args: a };
            case 'isNaN': return { k: 'call', name: '__isNaN', args: a };
            case 'Array': return { k: 'call', name: '__newarr', args: a };
            case 'console': break;
          }
          return { k: 'call', name: x.name, args: a };
        }
        ['l', 'r', 'e', 'a', 'b', 'c', 'obj', 'i'].forEach(function (kk) { if (x[kk]) x[kk] = walk(x[kk]); });
        if (x.items) x.items = x.items.map(walk);
        if (x.args) x.args = x.args.map(walk);
        return x;
      }
      return walk(x);
    }
  };
  var MATHJ = { sqrt: 'sqrt', abs: 'abs', pow: 'pow', sin: 'sin', cos: 'cos', tan: 'tan',
    floor: 'floor', ceil: 'ceil', round: 'round', max: 'max', min: 'min', random: 'rand',
    log: 'log', exp: 'exp', atan2: 'atan2', hypot: 'dist', trunc: 'int', sign: '__sign' };

  /* Объектные литералы {a: 1, b: 2} — расширение parsePrimary */
  var origPrimaryJS = T.ExprParser.prototype.parsePrimary;
  T.ExprParser.prototype.parsePrimary = function () {
    var t = this.tk.peek();
    if (t.type === 'op' && t.v === '{' && this.cfg.allowObjects) {
      this.tk.next();
      var props = [];
      while (!this.tk.atOp('}')) {
        var key = this.tk.next();
        this.expectOp(':');
        var val = this.parseExpr(1);
        props.push({ key: key.v, val: val });
        if (this.tk.atOp(',')) { this.tk.next(); continue; }
        break;
      }
      this.expectOp('}');
      return { k: 'objlit', props: props, line: t.line };
    }
    return origPrimaryJS.apply(this, arguments);
  };

  IDE.langs.javascript = {
    id: 'javascript', label: 'JavaScript', ext: 'js', profile: 'js',
    keywords: KEYWORDS,
    builtins: ['console', 'log', 'Math', 'alert', 'prompt', 'parseInt', 'parseFloat',
      'drawCircle', 'drawRect', 'drawLine', 'setBackground', 'drawText', 'clearCanvas',
      'sleep', 'rand', 'randInt', 'randColor', 'rgb', 'hsl', 'sin', 'cos', 'sqrt', 'floor',
      'ceil', 'pow', 'translate', 'rotate', 'scale', 'pushState', 'popState', 'mouseX',
      'mouseY', 'mouseDown', 'frameCount', 'width', 'height', 'PI', 'len', 'str', 'num', 'int', 'print'],
    hl: { lineComments: ['//'], blockComments: [['/*', '*/']], strings: { '"': 'c', "'": 'c', '`': 'raw' }, keywords: KEYWORDS },
    parse: function (src) {
      var __gs = function (a) { a.globalsStyle = 'locals'; return a; };   // тур 27: локалы функций локальны
 return __gs(new JSParser(src).parseProgram()); },
    /** нативный запуск (fallback, без отладки). compiled — результат codegen.compile (для имён API) */
    runNative: function (src, rt, S, compiled) {
      compiled = compiled || {};
      var names = compiled.names || [], values = compiled.values || [];
      // P0-аудит: опасные глобали затеняются локальными var (undefined)
      // (eval и arguments нельзя объявлять в strict mode — не затеняем)
      var SHADOW = 'var window,self,top,parent,frames,opener,globalThis,document,' +
        'localStorage,sessionStorage,indexedDB,fetch,XMLHttpRequest,WebSocket,Worker,' +
        'Function,postMessage,importScripts,Notification;';
      var body = '"use strict";\n' + SHADOW + '\n' + src + '\n;' +
        // пишем в S только определённые пользователем функции (чтение S.draw
        // через Proxy-скоуп бросает «не определена», если их нет)
        'if(typeof draw!=="undefined")S.draw=draw;if(typeof setup!=="undefined")S.setup=setup;';
      var f = new Function('S', '__rt__', names.join(','), body);
      return f.apply(null, [S, rt].concat(values));   // P0: значения API — каждое отдельным аргументом
    },
    runtimeFlags: {},
    /* тур 30: ограничения переписаны по аудиту (шаблонные строки-литералы парсятся) */
    limitations: ['Парсер подмножества: var/let/const, function, if/else, for (классический и for..of), while, do..while, массивы, объектные литералы, методы массивов/строк, Math.*, console.log, prompt, шаблонные строки (без ${})',
      'Не поддержано парсером: стрелочные функции, классы, switch, try/catch, интерполяция ${} в шаблонных строках, деструктуризация, async/await, функции-выражения function(){} в аргументах',
      'Деление на ноль даёт Infinity/NaN — как в реальном JavaScript (в остальных языках среды — дружелюбная ошибка)',
      'Если парсер не справился — по умолчанию показывается ошибка разбора; нативный запуск — только по явному подтверждению (без отладчика и стоп-кнопки, доступ к браузеру ограничен)'],
    examples: []
  };

  /* кодогенерация доп. узлов JS-подмножества: objlit */
  IDE.codegenExtras = {
    exprObjlit: function (e, uf, base) {
      return '({' + e.props.map(function (p) { return IDE.utils.jsStr(p.key) + ':' + base(p.val, uf); }).join(',') + '})';
    }
  };
})();
