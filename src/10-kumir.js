/* =====================================================================
   AGENT 3: КуМИР (школьный алгоритмический язык) — парсер → общее AST.
   алг / нач / кон, цел/вещ/лит/лог, присваивание :=, вывод (в т.ч. нс),
   ввод, если..то..иначе..все, нц пока / нц для i от a до b [шаг s] / нц N раз,
   выход, стоп, знач :=, использовать Рисователь (графика КуМИР).
   ===================================================================== */
(function () {
  'use strict';
  var g = (typeof window !== 'undefined') ? window : globalThis;
  var IDE = g.IDE;
  var T = IDE.tk, err = T.err;

  var KEYWORDS = ['алг', 'нач', 'кон', 'цел', 'вещ', 'лит', 'лог', 'вывод', 'ввод',
    'если', 'то', 'иначе', 'все', 'нц', 'кц', 'пока', 'для', 'от', 'до', 'шаг', 'раз',
    'выход', 'знач', 'стоп', 'использовать', 'арг', 'рез', 'аргрез', 'да', 'нет',
    'и', 'или', 'не', 'div', 'mod', 'таб', 'ns', 'nc', 'утв'];

  var PAINTER = { // Рисователь КуМИР → единый графический API (AGENT 2)
    точка: 'drawPoint', линия: 'drawLine', окружность: 'drawCircle',
    прямоугольник: 'drawRect', текст: 'drawText', кисть: '__noop',
    перо: '__noop', закрасить: '__noop', показать: '__noop', стереть: 'clearCanvas',
    установить_цвет: '__noop', фон: 'setBackground'
  };

  function KumParser(src) {
    this.tk = new T.Tokenizer(src, {
      foldCase: true, nlSignificant: true,
      lineComments: ['|'],
      strings: { '"': 'raw' }
    });
    this.varTypes = {};
    this.exprCfg = {
      unary: { '-': 1, '+': 1, 'не': 1 },
      wordUnaryPrec: 3,
      consts: { 'да': { k: 'bool', v: true }, 'нет': { k: 'bool', v: false } },
      ops: {
        'или': [1, '||'], 'и': [2, '&&'],
        '=': [4, '=='], '<>': [4, '!='], '<': [4, '<'], '>': [4, '>'], '<=': [4, '<='], '>=': [4, '>='],
        '+': [9, '+'], '-': [9, '-'],
        '*': [10, '*'], '/': [10, '/'], 'div': [10, '//'], 'mod': [10, '%']
      }
    };
    this.ep = new T.ExprParser(this.tk, this.exprCfg);
    this.ep.unaryPrec = 11;
    this.ep.wordUnaryPrec = 3;
  }
  KumParser.prototype = {
    /** nl-токены считаются разделителями — пропускаем их свободно */
    skipNl: function () { while (this.tk.at('nl')) this.tk.tokens.shift(); },
    parseProgram: function () {
      var tk = this.tk, funcs = [], main = [], prelude = [], decls = [];
      while (true) {
        this.skipNl();
        if (tk.at('eof')) break;
        var t = tk.peek();
        // Переменные скетча до алгоритмов: цел x, вещ r (общие для Установки/Рисование)
        if (tk.atName('цел') || tk.atName('вещ') || tk.atName('лит') || tk.atName('лог')) {
          var typeT = tk.next();
          if (tk.atName('таб')) tk.next();   // цел таб a[1:10] — таблица
          var dflt = typeT.v === 'лит' ? { k: 'str', v: '' } :
            (typeT.v === 'лог' ? { k: 'bool', v: false } :
              { k: 'num', v: (typeT.v === 'вещ' ? 0.0 : 0) });
          while (true) {
            var nT = tk.expect('name', undefined, 'имя переменной');
            var v2 = dflt;
            if (tk.atOp('[')) {
              // табличная величина: цел таб a[1:10]
              tk.next();
              var loB = this.intBound();
              this.ep.expectOp(':');
              var hiB = this.intBound();
              this.ep.expectOp(']');
              v2 = { k: 'call', name: '__newarr', args: [{ k: 'num', v: hiB + 1 }] };
            }
            decls.push({ k: 'var', name: nT.v, value: v2, line: typeT.line });
            if (tk.atOp(',')) { tk.next(); this.skipNl(); continue; }
            break;
          }
          this.skipNl();
          continue;
        }
        if (tk.atName('использовать')) {
          var line = t.line;
          while (!tk.at('nl') && !tk.at('eof')) tk.next();
          prelude.push({ k: 'comment', text: 'использовать Рисователь', line: line });
          this.skipNl();
          continue;
        }
        if (tk.atName('алг')) {
          var unit = this.parseAlg();
          if (unit.isMain) main = main.concat(unit.stmts);
          else funcs.push(unit.stmt);
          continue;
        }
        err(t.line, t.col, 'Ожидалось «алг» (заголовок алгоритма)', 'Структура: алг / нач / ... / кон');
      }
      return { body: prelude.concat(decls, funcs, main) };
    },
    parseAlg: function () {
      var tk = this.tk;
      var t = tk.next(); // алг
      // алг [цел|вещ|лит|лог] [имя] [(параметры)]
      var retType = null, name = null, params = [];
      if (tk.atName('цел') || tk.atName('вещ') || tk.atName('лит') || tk.atName('лог')) {
        retType = tk.next().v;
      }
      if (tk.atName() && !tk.atName('нач')) {
        name = tk.next().v;
      }
      if (tk.atOp('(')) {
        tk.next();
        this.skipNl();
        var __resParams = [];
        while (!tk.atOp(')')) {
          var __kind = 'арг';
          if (tk.atName('рез')) { __kind = 'рез'; tk.next(); }
          else if (tk.atName('аргрез')) { __kind = 'рез'; tk.next(); }
          else if (tk.atName('арг')) tk.next();
          var ptype = (tk.atName('цел') || tk.atName('вещ') || tk.atName('лит') || tk.atName('лог')) ? tk.next().v : 'вещ';
          /* тур 51 (аудит, агент A): «арг цел таб t» — «таб» это признак
             табличного параметра, а НЕ имя: раньше «таб» становился параметром,
             а t оставался неопределённым → TypeError в рантайме */
          if (tk.atName('таб')) tk.next();
          this.skipNl();
          while (!tk.atOp(')') && !tk.at('nl')) {
            if (tk.atOp(',') || tk.atOp(';')) { tk.next(); this.skipNl(); continue; }
            // новая секция (арг/рез/аргрез или тип) — вернуться во внешний цикл
            if (tk.atName('арг') || tk.atName('рез') || tk.atName('аргрез') ||
                tk.atName('цел') || tk.atName('вещ') || tk.atName('лит') || tk.atName('лог')) break;
            var pn = tk.expect('name', undefined, 'имя параметра').v;
            params.push({ name: pn, res: __kind === 'рез' });   // тур 27: рез — выходной параметр
            if (__kind === 'рез') __resParams.push(pn);
            this.varTypes[pn] = ptype;
          }
          this.skipNl();
          if (tk.atOp(';')) { tk.next(); this.skipNl(); }
        }
        tk.expect('op', ')');
        this.skipNl();
      }
      this.skipNl();
      if (!tk.atName('нач')) err(t.line, t.col, 'Ожидалось «нач»', 'После заголовка алгоритма должно идти нач.');
      tk.next();
      var body = this.parseBody(); // до кон
      if (!tk.atName('кон')) err(t.line, tk.peek().col, 'Ожидалось «кон» в конце алгоритма');
      tk.next();
      if (name === null) return { isMain: true, stmts: body };
      var st = { k: 'func', name: name, params: params, body: body, retName: 'знач', line: t.line };
      this.ep.attachComments(st);
      return { isMain: false, stmt: st };
    },
    parseBody: function () {
      // лимит вложенности (аудит №18): защита стека парсера
      this._nest = (this._nest || 0) + 1;
      if (this._nest > 1000) err(this.tk.peek().line, this.tk.peek().col,
        'Слишком глубокая вложенность',
        'Больше 1000 вложенных блоков/скобок — наверняка незакрытый блок или лишние отступы. Разбейте код на функции.');
      try {

      var tk = this.tk, out = [];
      this.skipNl();
      // объявления: цел x, y / вещ a = 3.5
      while (tk.atName('цел') || tk.atName('вещ') || tk.atName('лит') || tk.atName('лог')) {
        out = out.concat(this.parseDecl());
        this.skipNl();
      }
      while (!tk.atName('кон') && !tk.at('eof')) {
        var st = this.parseStmt();
        if (st) out.push(st);
        this.skipNl();
      }
      return out;
      } finally { this._nest--; }
},
    /** целочисленная граница таблицы: 1 | -5 */
    intBound: function () {
      var tk = this.tk, neg = false;
      if (tk.atOp('-')) { neg = true; tk.next(); }
      var t = tk.expect('num', undefined, 'число (граница таблицы)');
      return (neg ? -1 : 1) * Number(t.v);
    },
    parseDecl: function () {
      var tk = this.tk, ep = this.ep;
      var tt = tk.next(); // тип
      if (tk.atName('таб')) tk.next();   // цел таб a[1:10]
      var out = [];
      while (true) {
        var nt = tk.expect('name', undefined, 'имя переменной');
        this.varTypes[nt.v] = tt.v;
        var init = null;
        if (tk.atOp('[')) {
          tk.next();
          var loL = this.intBound();
          ep.expectOp(':');
          var hiL = this.intBound();
          ep.expectOp(']');
          init = { k: 'call', name: '__newarr', args: [{ k: 'num', v: hiL + 1 }] };
        } else if (tk.atOp('=')) { tk.next(); init = ep.parseExpr(1); }
        var st = { k: 'var', name: nt.v, value: init, line: nt.line };
        this.ep.attachComments(st);
        out.push(st);
        if (tk.atOp(',')) { tk.next(); this.skipNl(); continue; }
        break;
      }
      return out;
    },
    parseStmt: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.peek();
      if (t.type === 'op' && t.v === ';') { tk.next(); return this.parseStmt(); }
      if (t.type !== 'name') err(t.line, t.col, 'Ожидался оператор, найдено «' + (t.raw || t.v) + '»');
      switch (t.v) {
        case 'если': return this.parseIf();
        case 'нц': return this.parseLoop();
        case 'вывод': return this.parseOut();
        case 'ввод': return this.parseIn();
        case 'выход': tk.next(); return this.mk({ k: 'break' }, t);
        case 'стоп': tk.next(); return this.mk({ k: 'stop' }, t);
        case 'del': case 'удалить': {
          /* тур 58: del a[i] / удалить a[i] — удаление элемента (диалект) */
          if (tk.peek(1) && tk.peek(1).type === 'name') {
            tk.next();
            var dTK = ep.parseExpr(1);
            if (!dTK || dTK.k !== 'index')
              err(t.line, t.col, 'После del/удалить ожидается элемент таблицы',
                'удалить a[i] — удалить элемент с индексом i.');
            return this.mk({ k: 'del', target: dTK }, t);
          }
        }
        case 'знач':
          tk.next(); // потребить «знач»
          if (tk.atOp(':') && tk.peek(1) && tk.peek(1).type === 'op' && tk.peek(1).v === '=') {
            tk.next(); tk.next();
            var v = ep.parseExpr(1);
            return this.mk({ k: 'assign', name: 'знач', op: '=', value: v, isFuncRet: true }, t);
          }
          err(t.line, t.col, 'Ожидалось «:=» после знач');
          break;
        case 'нач': case 'кон': case 'кц': case 'все': case 'то': case 'иначе':
          /* тур 51 (аудит, агент B): «Лишнее «кон»» на самом деле почти всегда
             НЕЗАКРЫТАЯ конструкция — «если» без «все», «нц» без «кц»: назовём
             её и строку открытия */
          if ((t.v === 'кон' || t.v === 'кц' || t.v === 'все') && this._blk && this._blk.length) {
            var b = this._blk[this._blk.length - 1];
            err(t.line, t.col,
              'Не закрыт «' + b.w + '» (открыт в строке ' + b.l + ')',
              'Перед «' + t.raw + '» ожидается «' + b.cl + '» для «' + b.w + '» из строки ' + b.l + '.');
          }
          err(t.line, t.col, 'Лишнее «' + t.raw + '»', 'Проверьте вложенность конструкции.');
          break;
        case 'утв': // утверждение — пропустить
          while (!tk.at('nl') && !tk.at('eof')) tk.next();
          return null;
      }
      // присваивание или вызов
      var name = tk.next().v;
      if (tk.atOp(':') && tk.peek(1).type === 'op' && tk.peek(1).v === '=') {
        tk.next(); tk.next();
        var val = ep.parseExpr(1);
        return this.mk({ k: 'assign', name: name, op: '=', value: val, isFuncRet: name === 'знач' }, t);
      }
      if (tk.atOp('[')) {
        // элемент таблицы: a[i] := значение
        tk.next();
        var idxK = ep.parseExpr(1);
        this.ep.expectOp(']');
        this.ep.expectOp(':'); this.ep.expectOp('=');
        var valK = ep.parseExpr(1);
        return this.mk({ k: 'assign', name: name, op: '=', index: idxK, value: valK }, t);
      }
      // Рисователь.Команда(...) → method-узел (mapPainter превратит в графический API)
      if (tk.atOp('.')) {
        tk.next();
        var mn = tk.expect('name', undefined, 'имя команды после «.»').v.toLowerCase();
        var margs = tk.atOp('(') ? ep.parseArgList() : [];
        return this.mk({ k: 'expr', e: this.mapPainter({ k: 'method', obj: { k: 'var', name: 'рисователь' }, name: mn, args: margs, line: t.line }) }, t);
      }
      // вызов без параметров или Рисователь
      if (tk.atOp('(')) {
        var args = ep.parseArgList();
        var call = this.mapPainter({ k: 'call', name: name, args: args, line: t.line });
        return this.mk({ k: 'expr', e: call }, t);
      }
      return this.mk({ k: 'expr', e: { k: 'call', name: name, args: [], line: t.line } }, t);
    },
    mk: function (st, t) { st.line = st.line || t.line; this.ep.attachComments(st); return st; },
    parseIf: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.next(); // если
      this._blk = this._blk || [];
      this._blk.push({ w: 'если', l: t.line, cl: 'все' });
      try {
      var cond = ep.parseExpr(1);
      this.skipNl();
      tk.expect('name', 'то', 'то');
      this.skipNl();
      var then = this.parseUntil(['иначе', 'все']);
      var st = { k: 'if', cond: cond, then: then, elifs: [], else: null, line: t.line };
      if (tk.atName('иначе')) {
        tk.next(); this.skipNl();
        st.else = this.parseUntil(['все']);
      }
      tk.expect('name', 'все', 'все');
      } finally { this._blk.pop(); }
      this.ep.attachComments(st);
      return st;
    },
    parseUntil: function (stops) {
      // лимит вложенности (аудит №18): если..все/нц..кц рекурсия
      this._nest = (this._nest || 0) + 1;
      if (this._nest > 1000) err(this.tk.peek().line, this.tk.peek().col,
        'Слишком глубокая вложенность',
        'Больше 1000 вложенных блоков — наверняка незакрытое «все» или «кц». Разбейте код на алгоритмы.');
      try {

      var tk = this.tk, out = [];
      this.skipNl();
      while (!tk.at('eof') && !(tk.peek().type === 'name' && stops.indexOf(tk.peek().v) >= 0)) {
        var st = this.parseStmt();
        if (st) out.push(st);
        this.skipNl();
      }
      return out;
      } finally { this._nest--; }

    },
    parseLoop: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.next(); // нц
      this._blk = this._blk || [];
      this._blk.push({ w: 'нц', l: t.line, cl: 'кц' });
      try {
      return this.parseLoop2(t, tk, ep);
      } finally { this._blk.pop(); }
    },
    parseLoop2: function (t, tk, ep) {
      this.skipNl();
      if (tk.atName('пока')) {
        tk.next();
        var cond = ep.parseExpr(1);
        this.skipNl();
        var body = this.parseUntil(['кц']);
        tk.expect('name', 'кц', 'кц');
        return this.mk({ k: 'while', cond: cond, body: body }, t);
      }
      if (tk.atName('для')) {
        tk.next();
        var name = tk.expect('name', undefined, 'переменная цикла').v;
        tk.expect('name', 'от', 'от');
        var from = ep.parseExpr(1);
        tk.expect('name', 'до', 'до');
        var to = ep.parseExpr(1);
        var step = null;
        if (tk.atName('шаг')) { tk.next(); step = ep.parseExpr(1); }
        this.skipNl();
        var body2 = this.parseUntil(['кц']);
        tk.expect('name', 'кц', 'кц');
        return this.mk({ k: 'forrange', name: name, from: from, to: to, step: step, inclusive: true, body: body2 }, t);
      }
      if (tk.peek().type === 'num' || (tk.peek().type === 'name')) {
        // нц N раз
        var cnt = ep.parseExpr(1);
        tk.expect('name', 'раз', 'раз');
        this.skipNl();
        var body3 = this.parseUntil(['кц']);
        tk.expect('name', 'кц', 'кц');
        // → forrange 1..N
        return this.mk({
          k: 'forrange', name: '__i', from: { k: 'num', v: 1 }, to: cnt, step: null,
          inclusive: true, body: body3, hiddenVar: true
        }, t);
      }
      err(t.line, t.col, 'Ожидалось пока, для или N раз после нц');
    },
    parseOut: function () {
      var tk = this.tk, ep = this.ep;
      var t = tk.next(); // вывод
      var args = [], nl = false, extraNl = 0;
      while (!tk.at('nl') && !tk.at('eof')) {
        if (tk.atOp(',')) { tk.next(); continue; }
        if (tk.atName('нс')) { tk.next(); if (args.length) nl = true; else extraNl++; continue; }
        args.push(ep.parseExpr(1));
        if (tk.atOp(',')) tk.next();
      }
      while (extraNl-- > 0) args.push({ k: 'str', v: '\n' });
      return this.mk({ k: 'print', args: args, opts: { sep: '', nl: nl } }, t);
    },
    parseIn: function () {
      var tk = this.tk;
      var t = tk.next();
      var targets = [];
      while (!tk.at('nl') && !tk.at('eof')) {
        if (tk.atOp(',')) { tk.next(); continue; }
        targets.push(tk.expect('name', undefined, 'имя переменной').v);
        if (tk.atOp(',')) tk.next();
      }
      var kind = 'num';
      for (var i = 0; i < targets.length; i++) {
        if (this.varTypes[targets[i]] === 'лит') kind = 'str';
      }
      return this.mk({ k: 'input', targets: targets, kind: kind, prompt: '' }, t);
    },
    /** Рисователь.Команда(...) → графический API */
    mapPainter: function (e) {
      var self = this;
      function walk(x) {
        if (!x || typeof x !== 'object') return x;
        if (x.k === 'method') {
          var ob = x.obj;
          if (ob && ob.k === 'var' && ob.name === 'рисователь') {
            var fn = PAINTER[x.name];
            if (fn) {
              if (fn === '__noop') return { k: 'num', v: 0 };
              return { k: 'call', name: fn, args: x.args.map(walk), line: x.line };
            }
            err(x.line || 0, 0, 'Команда Рисователь.' + x.name + ' не поддерживается',
              'Доступны: Точка, Линия, Окружность, Прямоугольник, Текст, Стереть.');
          }
        }
        if (x.k === 'call') {
          switch (x.name) {
            case 'цел': return { k: 'call', name: 'int', args: x.args.map(walk) };
            case 'вещ': return { k: 'call', name: 'num', args: x.args.map(walk) };
            case 'лит': return { k: 'call', name: 'str', args: x.args.map(walk) };
            case 'ввод': case 'вывод': err(tk.peek().line, tk.peek().col, 'ввод/вывод — только как отдельные команды');
          }
          x.args = x.args.map(walk);
          return x;
        }
        ['l', 'r', 'e', 'a', 'b', 'c', 'obj', 'i'].forEach(function (kk) { if (x[kk]) x[kk] = walk(x[kk]); });
        if (x.items) x.items = x.items.map(walk);
        if (x.args) x.args = x.args.map(walk);
        return x;
      }
      return walk(e);
    }
  };

  /* все выражения КуМира проходят mapPainter — в т.ч. в выводе */
  var origKumParseStmt = KumParser.prototype.parseStmt;

  IDE.langs.kumir = {
    id: 'kumir', label: 'КуМИР', ext: 'kum', profile: 'kumir',
    keywords: KEYWORDS,
    builtins: ['вывод', 'ввод', 'цел', 'вещ', 'лит', 'лог', 'знач', 'нс', 'Рисователь',
      'Точка', 'Линия', 'Окружность', 'Прямоугольник', 'Текст', 'Стереть'],
    hl: { lineComments: ['|'], strings: { '"': 'raw' }, keywords: KEYWORDS },
    parse: function (src) {
      var p = new KumParser(src);
      var ast = p.parseProgram();
      // применяем mapPainter ко всем выражениям
      ast.body = ast.body.map(function (st) { return mapStmtDeep(p, st); });
      ast.ci = true;
      ast.globalsStyle = 'locals';   // тур 27: локальные переменные функций/процедур локальны (каноническая парадигма)
      ast.srcLang = 'kumir';   /* тур 51: перевод сохраняет floor-семантику % и // этого языка */
      return ast;
    },
    runtimeFlags: { strictIndex: true, throwDivZero: true }   /* тур 31 (аудит №12): выход за границы таблицы — ошибка, как обещает документация */,
    limitations: ['Чистый скетч: объявления цел/вещ/лит/лог на верхнем уровне + алг Установки / алг Рисование (без нач…кон обёртки)',
      'Поддержано: алг/нач/кон, цел/вещ/лит/лог, вывод (с нс), ввод, если-то-иначе-все, нц пока/для/N раз, выход, стоп',
      'Рисователь: Точка, Линия, Окружность, Прямоугольник, Текст, Стереть (с цветом последним аргументом)',
      'Таблицы: цел таб a[1:10] — индексы от 1 до 10; без выбора (выбор)',
      'Строки: срезы s[2:4], length; рез-параметры (тур 27): значения копируются обратно в переменные вызова (вызов — оператором, аргументы — простые имена); арг — по значению']
  };
  function mapStmtDeep(p, st) {
    if (!st) return st;
    function m(x) { return p.mapPainter(x); }
    function arr(a) { return a ? a.map(m) : a; }
    function body(b) { return b ? b.map(function (s) { return mapStmtDeep(p, s); }) : b; }
    switch (st.k) {
      case 'var': if (st.value) st.value = m(st.value); break;
      case 'assign': st.value = m(st.value); if (st.index) st.index = m(st.index); break;
      case 'expr': st.e = m(st.e); break;
      case 'if': st.cond = m(st.cond); st.then = body(st.then);
        st.elifs.forEach(function (e) { e.cond = m(e.cond); e.body = body(e.body); });
        st.else = body(st.else); break;
      case 'while': st.cond = m(st.cond); st.body = body(st.body); break;
      case 'dowhile': st.cond = m(st.cond); st.body = body(st.body); break;
      case 'forrange': st.from = m(st.from); st.to = m(st.to); if (st.step) st.step = m(st.step); st.body = body(st.body); break;
      case 'forin': st.list = m(st.list); st.body = body(st.body); break;
      case 'func': st.body = body(st.body); break;
      case 'return': if (st.value) st.value = m(st.value); break;
      case 'print': st.args = arr(st.args); break;
      case 'seq': st.list = st.list.map(function (s) { return mapStmtDeep(p, s); }); break;
    }
    return st;
  }
})();
