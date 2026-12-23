/* =====================================================================
   AGENT 3: Pascal — парсер → общее AST (регистронезависимый).
   program / const / var / procedure / function / begin..end,
   if..then..else, while..do, repeat..until, for..to/downto,
   write(ln), readln, div/mod/and/or/not/xor/shl/shr, :w:d форматы.
   ===================================================================== */
(function () {
  'use strict';
  var g = (typeof window !== 'undefined') ? window : globalThis;
  var IDE = g.IDE;
  var T = IDE.tk, err = T.err;

  var KEYWORDS = ['and', 'array', 'begin', 'boolean', 'case', 'char', 'const', 'div', 'do',
    'downto', 'else', 'end', 'false', 'file', 'for', 'function', 'goto', 'if', 'in', 'integer',
    'label', 'mod', 'nil', 'not', 'of', 'or', 'packed', 'procedure', 'program', 'real',
    'record', 'repeat', 'set', 'string', 'then', 'to', 'true', 'type', 'until', 'uses',
    'var', 'while', 'with', 'xor', 'double', 'byte', 'longint', 'writeln', 'write', 'readln', 'read'];

  var DEF_ZERO = { integer: 0, byte: 0, longint: 0, real: 0, double: 0, boolean: 'false', string: "''", char: "''" };

  function PasParser(src) {
    this.tk = new T.Tokenizer(src, {
      foldCase: true,
      lineComments: ['//'],
      blockComments: [['{', '}'], ['(*', '*)']],
      strings: { "'": 'pas' }
    });
    /* тур 51 (аудит, агент B): pre-scan имён procedure/function верхнего
       уровня — если ученик объявил подпрограмму с именем встроенной (inc,
       dec, random…), вызов зовётся в ПОЛЬЗОВАТЕЛЬСКУЮ, а не превращается
       во встроенную (раньше «procedure inc; … inc;» падало крэшем) */
    this.userSubs = {};
    try {
      var pre = new T.Tokenizer(src, {
        foldCase: true, lineComments: ['//'], blockComments: [['{', '}'], ['(*', '*)']],
        strings: { "'": 'pas' }
      });
      var depth2 = 0;
      while (!pre.at('eof')) {
        var t = pre.next();
        if (t.type === 'name') {
          if ((t.v === 'procedure' || t.v === 'function') && depth2 === 0) {
            var nt = pre.peek();
            if (nt && nt.type === 'name') this.userSubs[nt.v] = 1;
          } else if (t.v === 'begin') depth2++;
          else if (t.v === 'end') depth2 = depth2 > 0 ? depth2 - 1 : 0;
        }
      }
    } catch (ePre) {}
    this.varTypes = {};   // имя → тип (для readln)
    this.exprCfg = {
      unary: { '-': 1, '+': 1, not: 1 },
      wordUnaryPrec: 3,
      ternary: false,
      consts: { 'true': { k: 'bool', v: true }, 'false': { k: 'bool', v: false }, 'nil': { k: 'null' } },
      ops: {
        'or': [1, '||'], 'xor': [2, '^'],
        '=': [3, '=='], '<>': [3, '!='], '<': [3, '<'], '>': [3, '>'], '<=': [3, '<='], '>=': [3, '>='],
        '+': [9, '+'], '-': [9, '-'],
        '*': [10, '*'], '/': [10, '/'], 'div': [10, '//'], 'mod': [10, '%'],
        'and': [10, '&&'], 'shl': [10, '<<'], 'shr': [10, '>>']
      }
    };
    this.ep = new T.ExprParser(this.tk, this.exprCfg);
    this.ep.unaryPrec = 11;
    this.ep.wordUnaryPrec = 3;
  }
  PasParser.prototype = {
    parseProgram: function () {
      var tk = this.tk, out = [], funcs = [];
      // program / uses
      if (tk.atName('program')) { tk.next(); tk.next(); this.skipSemi(); }
      if (tk.atName('uses')) { while (!tk.atOp(';')) tk.next(); tk.next(); }
      // const
      if (tk.atName('const')) {
        tk.next();
        while (tk.atName() && !tk.atName('begin') && !tk.atName('var') && !tk.atName('procedure') && !tk.atName('function') && !tk.atName('type')) {
          var cn = tk.next().v;
          this.expectOp('=', 'или новое имя в const');
          var cv = this.mapCall(this.ep.parseExpr(1));
          this.varTypes[cn] = typeof cv.v === 'number' ? 'integer' : (cv.k === 'str' ? 'string' : 'integer');
          out.push({ k: 'var', name: cn, value: cv, line: cn.line || 0 });
          this.ep.attachComments(out[out.length - 1]);
          this.skipSemi();
        }
      }
      if (tk.atName('type')) err(tk.peek().line, 0, 'Раздел type не поддерживается', 'Используйте простые типы: integer, real, string, boolean.');
      // var (глобальные)
      out = out.concat(this.parseVarSection());
      // процедуры и функции
      while (tk.atName('procedure') || tk.atName('function')) {
        funcs.push(this.parseSubroutine());
      }
      // main
      if (!tk.atName('begin')) {
        var t = tk.peek();
        err(t.line, t.col, 'Ожидалось begin (начало основной программы)', 'Структура: program X; var ...; begin ... end.');
      }
      var main = this.parseBlock();
      this.skipSemi();
      if (tk.atOp('.')) tk.next();
      return { body: out.concat(funcs, main) };
    },
    skipSemi: function () { while (this.tk.atOp(';')) this.tk.next(); },
    /** целочисленная граница массива: 1 | -5 | 0 */
    parseIntBound: function () {
      var tk = this.tk, neg = false;
      if (tk.atOp('-')) { neg = true; tk.next(); }
      var t = tk.expect('num', undefined, 'число (граница массива)');
      var v = Number(t.raw !== undefined ? t.raw : t.v);
      if (!isFinite(v)) v = Number(t.v);
      if (!isFinite(v) || Math.floor(v) !== v) err(t.line, t.col, 'Граница массива — целое число', 'Пример: array[1..10] of integer');
      return neg ? -v : v;
    },
    expectOp: function (v, what) { return this.tk.expect('op', v, what); },
    parseVarSection: function () {
      var tk = this.tk, out = [];
      while (tk.atName('var')) {
        tk.next();
        while (tk.atName() && !KEYWORDS_BLOCK[t = tk.peek().v] && !this.isStmtKeyword(tk.peek().v)) {
          var t;
          var names = [];
          while (true) {
            var nt = tk.expect('name', undefined, 'имя переменной');
            names.push(nt.v);
            if (tk.atOp(',')) tk.next(); else break;
          }
          this.expectOp(':', 'после имён переменных');
          if (tk.atName('array')) {
            // массив: var a: array[1..10] of integer;  (индексы как объявлены)
            tk.next();
            this.expectOp('[', '[ (диапазон массива: array[1..10])');
            var loB = this.parseIntBound();
            var hiB = null;
            // «1..3» может токенизироваться как [1.][.3] — учитываем оба случая
            if (tk.atOp('.')) {
              tk.next();
              if (tk.atOp('.')) { tk.next(); hiB = this.parseIntBound(); }
              else hiB = this.parseIntBound();
            } else if (tk.at('num')) {
              // токен вида «.3» — старшая граница после съеденного «1.»
              var dotT = tk.next();
              var frac = String(dotT.raw !== undefined ? dotT.raw : dotT.v).replace(/^\./, '');
              hiB = parseInt(frac, 10);
              if (!isFinite(hiB)) err(dotT.line, dotT.col, 'Граница массива — целое число');
            } else err(tk.peek().line, tk.peek().col, 'Ожидался диапазон массива, например 1..10');
            this.expectOp(']', '] (конец диапазона)');
            if (tk.atName('of')) tk.next();
            var elT = tk.expect('name', undefined, 'тип элементов (integer, real, string, boolean)').v;
            names.forEach(function (n) {
              this.varTypes[n] = 'array';
              var sa = { k: 'var', name: n, value: { k: 'call', name: '__newarr', args: [{ k: 'num', v: hiB + 1 }] }, type: 'array', line: nt.line };
              this.ep.attachComments(sa);
              out.push(sa);
            }, this);
            this.skipSemi();
            continue;
          }
          var type = tk.expect('name', undefined, 'тип (integer, real, string, boolean, array[от..до] of тип)').v;
          names.forEach(function (n) { this.varTypes[n] = type; }, this);
          var init = null;
          if (tk.atOp('=')) { tk.next(); init = this.mapCall(this.ep.parseExpr(1)); }
          names.forEach(function (n) {
            var st = { k: 'var', name: n, value: init, type: type, line: nt.line };
            this.ep.attachComments(st);
            out.push(st);
          }, this);
          this.skipSemi();
        }
      }
      return out;
    },
    isStmtKeyword: function (v) {
      return { begin: 1, end: 1, if: 1, while: 1, for: 1, repeat: 1, procedure: 1, function: 1, const: 1, writeln: 1, write: 1, readln: 1, read: 1, uses: 1, program: 1, exit: 1, break: 1, continue: 1 }[v];
    },
    parseSubroutine: function () {
      var tk = this.tk;
      var t = tk.next(); // procedure|function
      var isFunc = t.v === 'function';
      var name = tk.expect('name', undefined, 'имя подпрограммы').v;
      var params = [];
      if (tk.atOp('(')) {
        tk.next();
        while (!tk.atOp(')')) {
          if (tk.atName('var')) err(tk.peek().line, 0, 'Параметры-переменные (var) не поддерживаются', 'Передавайте значения через параметры-значения.');
          var pnames = [];
          while (true) {
            pnames.push(tk.expect('name', undefined, 'имя параметра').v);
            if (tk.atOp(',')) tk.next(); else break;
          }
          this.expectOp(':');
          var ptype = tk.expect('name', undefined, 'тип параметра').v;
          pnames.forEach(function (pn) { params.push(pn); this.varTypes[pn] = ptype; }, this);
          if (tk.atOp(';')) { tk.next(); continue; } else break;
        }
        this.expectOp(')');
      }
      if (isFunc && tk.atOp(':')) {
        tk.next();
        tk.next(); // тип результата — пропускаем
      }
      this.skipSemi();
      var localVars = this.parseVarSection();
      var body = this.parseBlock();
      var st = { k: 'func', name: name, params: params, body: localVars.concat(body), retName: isFunc ? name : null, line: t.line };
      this.ep.attachComments(st);
      this.skipSemi();
      return st;
    },
    parseBlock: function () {
      // лимит вложенности (аудит №18): защита стека парсера
      this._nest = (this._nest || 0) + 1;
      if (this._nest > 1000) err(this.tk.peek().line, this.tk.peek().col,
        'Слишком глубокая вложенность',
        'Больше 1000 вложенных блоков/скобок — наверняка незакрытый блок или лишние отступы. Разбейте код на функции.');
      try {

      // begin ... end | одиночный оператор
      var tk = this.tk;
      if (tk.atName('begin')) {
        tk.next();
        var out = [];
        this.skipSemi();
        while (!tk.atName('end') && !tk.at('eof')) {
          out.push(this.parseStmt());
          this.skipSemi();
        }
        tk.expect('name', 'end', 'end');
        return out;
      }
      return [this.parseStmt()];
      } finally { this._nest--; }
},
    parseStmt: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.peek();
      if (t.type !== 'name') {
        if (t.type === 'op' && t.v === ';') { tk.next(); return this.parseStmt(); }
        err(t.line, t.col, 'Ожидался оператор, найдено «' + (t.raw || t.v) + '»');
      }
      switch (t.v) {
        case 'begin': return this.mk({ k: 'seq', list: this.parseBlock() }, t);
        case 'if': return this.parseIf();
        case 'while': return this.parseWhile();
        case 'for': return this.parseFor();
        case 'repeat': return this.parseRepeat();
        case 'writeln': case 'write': return this.parseWrite();
        case 'readln': case 'read': return this.parseRead();
        case 'break': case 'continue': tk.next(); return this.mk({ k: t.v }, t);
        case 'exit': tk.next(); return this.mk({ k: 'stop' }, t);
        case 'del': {
          /* тур 58: del a[i] — удаление элемента (диалект) */
          if (tk.peek(1) && tk.peek(1).type === 'name' && tk.peek(2) && tk.peek(2).type === 'op' && tk.peek(2).v === '[') {
            tk.next();
            var dTP = ep.parseExpr(1);
            if (!dTP || dTP.k !== 'index')
              err(t.line, t.col, 'После del ожидается элемент списка',
                'del удаляет элемент по индексу: del a[i].');
            return this.mk({ k: 'del', target: dTP }, t);
          }
          /* иначе — обычное имя (процедура del) */
        }
        case 'var': err(t.line, 0, 'Раздел var должен быть до begin', 'Перенесите объявления переменных в начало программы/подпрограммы.');
        case 'case': err(t.line, 0, 'Оператор case не поддерживается', 'Используйте цепочку if ... else if.');
        case 'goto': err(t.line, 0, 'goto не поддерживается', 'Используйте циклы и условия.');
      }
      // присваивание или вызов
      var name = tk.next().v;
      if (tk.atOp(':') && tk.peek(1) && tk.peek(1).type === 'op' && tk.peek(1).v === '=') {
        tk.next(); tk.next();
        var val = this.mapCall(ep.parseExpr(1));
        return this.mk({ k: 'assign', name: name, op: '=', value: val, isFuncRet: name }, t);
      }
      if (tk.atOp('[')) {
        tk.next();
        var idx = this.mapCall(ep.parseExpr(1));
        this.expectOp2(']');
        this.expectOp2(':'); this.expectOp2('=');
        var val2 = this.mapCall(ep.parseExpr(1));
        return this.mk({ k: 'assign', name: name, op: '=', index: idx, value: val2 }, t);
      }
      if (tk.atOp('(')) {
        // вызов процедуры/функции
        var args = ep.parseArgList();
        var call = this.mapCall({ k: 'call', name: name, args: args, line: t.line });
        if (call && (call.k === 'print' || call.k === 'assign')) return this.mk(call, t);
        return this.mk({ k: 'expr', e: call }, t);
      }
      // вызов без скобок (random, delay…) или inc(x)
      var call0 = this.mapCall({ k: 'call', name: name, args: [], line: t.line });
      return this.mk({ k: 'expr', e: call0 }, t);
    },
    mk: function (st, t) { st.line = st.line || t.line; this.ep.attachComments(st); return st; },
    parseIf: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.next(); // if
      var cond = ep.parseExpr(1);
      tk.expect('name', 'then', 'then');
      var then = this.parseBlock();
      var st = { k: 'if', cond: this.mapCall(cond), then: then, elifs: [], else: null, line: t.line };
      if (tk.atOp(';')) {
        // «if x then y;» — точка с запятой может завершать, else может следовать после неё
        var save = tk.tokens.slice(0, 1);
        tk.next();
        if (tk.atName('else')) { tk.next(); st.else = this.parseBlock(); }
        this.ep.attachComments(st);
        return st;
      }
      if (tk.atName('else')) { tk.next(); st.else = this.parseBlock(); }
      this.ep.attachComments(st);
      return st;
    },
    parseWhile: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.next();
      var cond = ep.parseExpr(1);
      tk.expect('name', 'do', 'do');
      return this.mk({ k: 'while', cond: this.mapCall(cond), body: this.parseBlock() }, t);
    },
    parseFor: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.next(); // for
      var name = tk.expect('name', undefined, 'переменная цикла').v;
      this.expectOp2(':'); this.expectOp2('=');
      var from = this.mapCall(ep.parseExpr(1));
      var dir = tk.next();
      if (dir.v !== 'to' && dir.v !== 'downto') err(dir.line, dir.col, 'Ожидалось to или downto');
      var to = this.mapCall(ep.parseExpr(1));
      tk.expect('name', 'do', 'do');
      var body = this.parseBlock();
      return this.mk({
        k: 'forrange', name: name, from: from, to: to,
        step: dir.v === 'to' ? null : { k: 'un', op: '-', e: { k: 'num', v: 1 } },
        inclusive: true, body: body
      }, t);
    },
    parseRepeat: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.next(); // repeat
      var out = [];
      this.skipSemi();
      while (!tk.atName('until') && !tk.at('eof')) {
        out.push(this.parseStmt());
        this.skipSemi();
      }
      tk.expect('name', 'until', 'until');
      var cond = ep.parseExpr(1);
      return this.mk({ k: 'dowhile', body: out, cond: this.mapCall(cond), until: true }, t);
    },
    parseWrite: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.next();
      var args = [];
      if (tk.atOp('(')) {
        tk.next();
        while (!tk.atOp(')')) {
          var e = ep.parseExpr(1);
          // формат :width:dec — для real выводим с dec знаками
          if (tk.atOp(':')) {
            tk.next();
            if (tk.atOp(':')) { // ::dec без width? На деле width:dec; упрощённо пропускаем width
              tk.next();
              var dec = ep.parseExpr(1);
              e = { k: 'call', name: '__fix', args: [e, dec] };
            } else {
              ep.parseExpr(1); // width — пропускаем
              if (tk.atOp(':')) { tk.next(); var dec2 = ep.parseExpr(1); e = { k: 'call', name: '__fix', args: [e, dec2] }; }
            }
          }
          args.push(e);
          if (tk.atOp(',')) tk.next(); else break;
        }
        this.expectOp2(')');
      }
      var nl = t.v === 'writeln';
      args = args.map(this.mapCall, this);
      return this.mk({ k: 'print', args: args, opts: { sep: '', nl: nl } }, t);
    },
    parseRead: function () {
      var tk = this.tk;
      var t = tk.next();
      var targets = [];
      if (tk.atOp('(')) {
        tk.next();
        while (!tk.atOp(')')) {
          targets.push(tk.expect('name', undefined, 'имя переменной').v);
          if (tk.atOp(',')) tk.next(); else break;
        }
        this.expectOp2(')');
      }
      if (!targets.length) return this.mk({ k: 'expr', e: { k: 'num', v: 0 } }, t);
      var kind = 'num';
      for (var i = 0; i < targets.length; i++) {
        if (this.varTypes[targets[i]] === 'string' || this.varTypes[targets[i]] === 'char') kind = 'str';
      }
      return this.mk({ k: 'input', targets: targets, kind: kind, prompt: '' }, t);
    },
    expectOp2: function (v) { this.tk.expect('op', v); },
    /** Замена встроенных: random, length, inc, dec, val… */
    mapCall: function (e) {
      var self = this;
      function walk(x) {
        if (!x || typeof x !== 'object') return x;
        if (x.k === 'call') {
          /* тур 51: имя объявлено учеником (procedure/function) — не трогаем */
          if (self.userSubs && self.userSubs[String(x.name).toLowerCase()]) return x;
          var a = x.args.map(walk);
          switch (x.name) {
            case 'random':
              return a.length === 0 ? { k: 'call', name: 'rand', args: [] }
                : a.length === 1 ? { k: 'call', name: 'randInt', args: [{ k: 'num', v: 0 }, { k: 'bin', op: '-', l: a[0], r: { k: 'num', v: 1 } }] }
                : { k: 'call', name: 'randInt', args: [a[0], a[1]] };
            case 'length': case 'strlen': return { k: 'call', name: 'len', args: a };
            case 'sqrt': case 'abs': case 'sin': case 'cos': case 'round': case 'trunc':
            case 'floor': case 'ceil': case 'chr': case 'ord':
              var MAP = { trunc: 'int', sqrt: 'sqrt', abs: 'abs', sin: 'sin', cos: 'cos', round: 'round', floor: 'floor', ceil: 'ceil', chr: 'chr', ord: 'ord' };
              return { k: 'call', name: MAP[x.name], args: a };
            case 'inc': case 'dec':
              return { k: 'assign', name: a[0].k === 'var' ? a[0].name : '__bad__', op: '+=' , value: (x.name === 'dec' ? { k: 'un', op: '-', e: (a[1] || { k: 'num', v: 1 }) } : (a[1] || { k: 'num', v: 1 })), line: x.line };
            case 'val': return { k: 'call', name: 'num', args: [a[0]] };
            case 'int': return { k: 'call', name: '__pasint', args: a };
            case 'delay': return { k: 'call', name: 'sleep', args: [{ k: 'bin', op: '/', l: a[0], r: { k: 'num', v: 1000 } }] };
            case 'writeln': case 'write': return { k: 'print', args: a, opts: { sep: '', nl: x.name === 'writeln' } };
          }
          return { k: 'call', name: x.name, args: a };
        }
        ['l', 'r', 'e', 'a', 'b', 'c', 'obj', 'i'].forEach(function (kk) { if (x[kk]) x[kk] = walk(x[kk]); });
        if (x.items) x.items = x.items.map(walk);
        if (x.args) x.args = x.args.map(walk);
        return x;
      }
      return walk(e);
    }
  };
  var KEYWORDS_BLOCK = { begin: 1, end: 1 };

  IDE.langs.pascal = {
    id: 'pascal', label: 'Pascal', ext: 'pas', profile: 'pascal',
    keywords: KEYWORDS,
    builtins: ['writeln', 'write', 'readln', 'read', 'random', 'length', 'sqrt', 'abs', 'inc', 'dec', 'trunc', 'round', 'ord', 'chr', 'iff', 'delay', 'drawCircle', 'drawRect', 'drawLine', 'setBackground', 'drawText', 'clearCanvas', 'sleep', 'rand', 'randInt', 'rgb', 'hsl'],
    hl: { lineComments: ['//'], blockComments: [['{', '}'], ['(*', '*)']], strings: { "'": 'pas' }, keywords: KEYWORDS },
    parse: function (src) {
      var p = new PasParser(src);
      var ast = p.parseProgram();
      /* тур 29: родные строковые функции Pascal.
         copy(s, от, кол) — 1-базированная подстрока → __slice(s, от-1, от-1+кол);
         pos(под, s) — 1-базированный поиск → find(s, под) + 1. */
      (function rw(x) {
        if (!x || typeof x !== 'object') return;
        if (Array.isArray(x)) { x.forEach(rw); return; }
        if (x.k === 'call' && x.name) {
          var n = String(x.name).toLowerCase();
          if (n === 'copy' && x.args && x.args.length === 3) {
            var from0 = { k: 'bin', op: '-', l: x.args[1], r: { k: 'num', v: 1 }, line: x.line };
            x.name = '__slice';
            x.args = [x.args[0], from0, { k: 'bin', op: '+', l: from0, r: x.args[2], line: x.line }];
          } else if (n === 'pos' && x.args && x.args.length === 2) {
            return;   // заменяется ниже (нужно превратить узел — делаем через родителя неудобно; обрабатываем здесь же)
          }
        }
        Object.keys(x).forEach(function (key) {
          if (key === 'line' || key === 'col') return;
          var v = x[key];
          if (v && typeof v === 'object') {
            if (Array.isArray(v)) {
              for (var i = 0; i < v.length; i++) {
                var c = v[i];
                if (c && typeof c === 'object' && c.k === 'call' && String(c.name).toLowerCase() === 'pos' && c.args && c.args.length === 2) {
                  v[i] = { k: 'bin', op: '+', l: { k: 'method', obj: c.args[1], name: 'find', args: [c.args[0]], line: c.line }, r: { k: 'num', v: 1 }, line: c.line };
                } else rw(c);
              }
            } else {
              rw(v);
            }
          }
        });
      })(ast.body);
      ast.ci = true;
      ast.globalsStyle = 'locals';   // тур 27: локальные переменные функций/процедур локальны (каноническая парадигма)
      ast.srcLang = 'pascal';   /* тур 51: перевод сохраняет floor-семантику % и // этого языка */
      return ast;
    },
    runtimeFlags: { strictIndex: true, throwDivZero: true },
    /* тур 30: ограничения переписаны по аудиту */
    limitations: ['Каркас скетча: procedure Setup; begin … end; и procedure Draw; begin … end; (вызовы автоматически)',
      'Без type/record/set/file/case/goto/with; параметры только по значению (без var-параметров)',
      'Массивы: var a: array[1..10] of integer; — границы любые, и от 0 (array[0..2]) и от 1',
      'Встроенные: length, random (целое, как Random), rand (вещественное), inc, dec, val, sqrt, abs, sin, cos, round, trunc, ord, chr, pow, div/mod; repeat..until, ранний Exit',
      'Строки: s.upper()/s.lower(), copy(s,от,кол), pos(подстрока,s), length — во всех позициях (в т.ч. в заголовке for)',
      'Формат вывода поддерживает :w:d (ширина игнорируется, точность учитывается)'],
    examples: []
  };
})();
