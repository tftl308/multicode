/* =====================================================================
   ЯЗЫК 1С (встроенный язык 1С:Предприятия 8) — школьное подмножество.
   Тур 23: Blockly удалён, 1С добавлен (входит в школьную программу).

   Поддерживается: присваивание, арифметика (+ - * / %), сравнения
   (= <> < > <= >=), И/ИЛИ/Не, Истина/Ложь/Неопределено,
   Если..Тогда..ИначеЕсли..Иначе..КонецЕсли,
   Пока..Цикл..КонецЦикла, Для..По..Цикл..КонецЦикла (шаг 1),
   Процедура/Функция..КонецПроцедуры/КонецФункции (+ параметры по
   умолчанию, Возврат), Прервать/Продолжить, Перем (игнорируется),
   Сообщить(), ВвестиЧисло()/ВвестиСтроку(), Новый Массив + Добавить/
   Количество/Получить, СтрДлина/Мин/Макс/Окр/Цел/Абс/Степень.
   Английские синонимы ключевых слов (If/Then/Procedure/…) принимаются.
   Строки в "…" (кавычка внутри удваивается: "…""…"…"), комментарии //.
   ===================================================================== */
(function () {
  'use strict';
  var g = (typeof window !== 'undefined') ? window : globalThis;
  var IDE = g.IDE;
  var T = IDE.tk;
  var err = T.err;

  var KEYWORDS = ['если', 'if', 'тогда', 'then', 'иначеесли', 'elsif', 'иначе', 'else',
    'конецесли', 'endif', 'пока', 'while', 'цикл', 'do', 'конеццикла', 'enddo',
    'для', 'for', 'по', 'to', 'возврат', 'return', 'прервать', 'break',
    'продолжить', 'continue', 'процедура', 'procedure', 'функция', 'function',
    'конецпроцедуры', 'endprocedure', 'конецфункции', 'endfunction',
    'перем', 'var', 'и', 'and', 'или', 'or', 'не', 'not',
    'истина', 'true', 'ложь', 'false', 'неопределено', 'undefined',
    'знач', 'val', 'экспорт', 'export', 'новый', 'new'];

  /* удвоение кавычек 1С ("") → бэкслэш-экранирование для токенайзера */
  function unescape1c(src) {
    var out = '', inStr = false;
    src = String(src);
    for (var i = 0; i < src.length; i++) {
      var ch = src[i];
      if (ch === '"') {
        if (inStr && src[i + 1] === '"') { out += '\\"'; i++; continue; }
        inStr = !inStr;
      }
      out += ch;
    }
    return out;
  }

  /* переименование встроенных (вызовы) */
  var CALL_MAP = {
    'стрдлина': 'len', 'мин': 'min', 'макс': 'max', 'окр': 'round',
    'цел': 'int', 'абс': 'abs', 'степень': 'pow',
    'строка': 'str', 'число': 'num', 'sqrt': 'sqrt',
    // английские синонимы школьного диалекта
    'string': 'str', 'number': 'num', 'strlength': 'len'
  };
  /* переименование методов массивов */
  var METHOD_MAP = { 'добавить': 'append', 'add': 'append', 'вставить': 'insert' };

  function OneParser(src) {
    this.tk = new T.Tokenizer(unescape1c(src), {
      foldCase: true,
      nlSignificant: true,   // перенос строки может завершать оператор (прощаем пропущенную «;»)
      lineComments: ['//'],
      strings: { '"': 'c' },
      ops: ['<=', '>=', '<>', '=', '<', '>', '+', '-', '*', '/', '%', '(', ')', ',', ';', '.', '[', ']']
    });
    var self0 = this;
    this.exprCfg = {
      primaryHook: function () {
        // Новый Массив / New Array → пустой список
        var t = this.tk.peek();
        if (t.type === 'name' && (t.v === 'новый' || t.v === 'new')) {
          var n1 = this.tk.peek(1);
          if (n1 && n1.type === 'name' && (n1.v === 'массив' || n1.v === 'array')) {
            this.tk.next(); this.tk.next();
            if (this.tk.atOp('(')) { this.tk.next(); this.expectOp(')'); }
            return { k: 'list', items: [], line: t.line };
          }
          /* тур 29: Новый Соответствие — словарь (как dict python / объект JS);
             Вставить/Получить/Количество/[] переписываются ниже (rw1c / parseStmt) */
          if (n1 && n1.type === 'name' && (n1.v === 'соответствие' || n1.v === 'map')) {
            this.tk.next(); this.tk.next();
            if (this.tk.atOp('(')) { this.tk.next(); this.expectOp(')'); }
            return { k: 'call', name: '__dict__', args: [{ k: 'list', items: [], line: t.line }], line: t.line };
          }
        }
        return undefined;
      },
      unary: { '-': 1, '+': 1, 'не': 1, 'not': 1 },
      wordUnaryPrec: 3,
      consts: {
        'истина': { k: 'bool', v: true }, 'ложь': { k: 'bool', v: false },
        'неопределено': { k: 'null' },
        'true': { k: 'bool', v: true }, 'false': { k: 'bool', v: false }, 'undefined': { k: 'null' }
      },
      ops: {
        'или': [1, '||'], 'or': [1, '||'],
        'и': [2, '&&'], 'and': [2, '&&'],
        '=': [6, '=='], '<>': [6, '!='],
        '<': [7, '<'], '>': [7, '>'], '<=': [7, '<='], '>=': [7, '>='],
        '+': [9, '+'], '-': [9, '-'],
        '*': [10, '*'], '/': [10, '/'], '%': [10, '%']
      }
    };
    this.ep = new T.ExprParser(this.tk, this.exprCfg);
    this.ep.unaryPrec = 11;
    this.ep.wordUnaryPrec = 3;
  }

  OneParser.prototype = {
    /** выражение + переименование встроенных 1С */
    ex: function (minPrec) {
      var e = this.ep.parseExpr(minPrec || 1);
      return rw1c(e);
    },

    parseProgram: function () {
      var tk = this.tk, funcs = [], main = [];
      while (true) {
        this.skipNl();
        if (tk.at('eof')) break;
        var t = tk.peek();
        if (t.type === 'name' && (t.v === 'процедура' || t.v === 'procedure' || t.v === 'функция' || t.v === 'function')) {
          funcs.push(this.parseFunc());
          continue;
        }
        if (t.type === 'name' && (t.v === 'перем' || t.v === 'var')) {
          // Перем а, б; — объявление имён (тур 27: модульная переменная в 1С,
          // значение по умолчанию — Неопределено/null)
          tk.next();
          while (!tk.atOp(';') && !tk.at('eof')) {
            if (tk.at('name')) { var nm = tk.next().v; main.push({ k: 'var', name: nm, value: { k: 'null' }, line: t.line }); }
            else tk.next();
          }
          if (tk.atOp(';')) tk.next();
          continue;
        }
        var st = this.parseStmt();
        if (st) main.push(st);
      }
      return { body: funcs.concat(main) };
    },

    skipNl: function () { while (this.tk.at('nl')) this.tk.tokens.shift(); },

    /** принять любое из слов-синонимов (рус/англ) */
    expectKw: function (vars_, what) {
      var t = this.tk.peek();
      if (t.type === 'name' && vars_.indexOf(t.v) >= 0) return this.tk.next();
      err(t.line, t.col, 'Ожидалось «' + vars_[0] + '», найдено «' + (t.v === undefined ? t.type : t.v) + '»',
        what || ('После «' + vars_[0] + '» не забывайте «' + vars_[0] + '» — как во встроенном языке 1С.'));
      return null;
    },
    atKw: function (vars_) {
      var t = this.tk.peek();
      return t.type === 'name' && vars_.indexOf(t.v) >= 0;
    },
    endStmt: function () {
      var t = this.tk.peek();
      if (this.tk.atOp(';')) { this.tk.next(); return; }
      if (this.tk.at('nl') || this.tk.at('eof')) return;
      err(t.line, t.col, 'Ожидалась «;» в конце оператора',
        'Во встроенном языке 1С каждый простой оператор заканчивается «;».');
    },

    parseFunc: function () {
      var tk = this.tk, self = this;
      var kw = tk.next(); // процедура|функция
      var nameT = tk.expect('name', undefined, 'имя процедуры или функции');
      var params = this.parseParams();
      if (this.atKw(['экспорт', 'export'])) tk.next();
      this.skipNl();
      var body = this.parseUntil(['конецпроцедуры', 'конецфункции', 'endprocedure', 'endfunction']);
      var endW = (kw.v === 'функция' || kw.v === 'function') ? ['конецфункции', 'endfunction'] : ['конецпроцедуры', 'endprocedure'];
      var endT = tk.peek();
      if (!(endT.type === 'name' && endW.indexOf(endT.v) >= 0))
        err(endT.line, endT.col, 'Ожидалось «' + endW[0] + '»',
          'Каждая ' + (endW[0] === 'конецфункции' ? 'функция' : 'процедура') + ' закрывается «' + endW[0] + '».');
      else tk.next();
      if (tk.atOp(';')) tk.next();
      return { k: 'func', name: nameT.v, params: params, body: body, line: nameT.line };
    },

    parseParams: function () {
      var tk = this.tk, params = [];
      this.ep.expectOp('(');
      while (!tk.atOp(')') && !tk.at('eof')) {
        if (this.atKw(['знач', 'val'])) tk.next();
        var pT = tk.expect('name', undefined, 'имя параметра');
        var def = null;
        if (tk.atOp('=')) { tk.next(); def = this.ex(1); }
        params.push(def ? { name: pT.v, def: def } : pT.v);
        if (tk.atOp(',')) { tk.next(); this.skipNl(); continue; }
        break;
      }
      this.ep.expectOp(')');
      return params;
    },

    parseUntil: function (stops) {
      var out = [];
      while (true) {
        this.skipNl();
        if (this.tk.at('eof')) break;
        var t = this.tk.peek();
        if (t.type === 'name' && stops.indexOf(t.v) >= 0) break;
        var st = this.parseStmt();
        if (st) out.push(st);
      }
      return out;
    },

    parseStmt: function () {
      var tk = this.tk, self = this, t = tk.peek();
      if (t.type !== 'name') {
        if (t.type === 'op' && t.v === ';') { tk.next(); return null; }
        err(t.line, t.col, 'Ожидался оператор, найдено «' + (t.v === undefined ? t.type : t.v) + '»');
      }
      // …… управляющие конструкции ……
      if (t.v === 'если' || t.v === 'if') return this.parseIf();
      if (t.v === 'пока' || t.v === 'while') return this.parseWhile();
      if (t.v === 'для' || t.v === 'for') return this.parseFor();
      if (t.v === 'прервать' || t.v === 'break') { tk.next(); this.endStmt(); return { k: 'break', line: t.line }; }
      if (t.v === 'del' || t.v === 'удалить') {
        /* тур 58: del a[i] / удалить a[i] — удаление элемента (диалект) */
        if (tk.peek(1) && tk.peek(1).type === 'name') {
          tk.next();
          var dTO = this.ex(1);
          this.endStmt();
          if (!dTO || dTO.k !== 'index')
            err(t.line, t.col, 'После del/удалить ожидается элемент массива',
              'удалить a[i] — удалить элемент с индексом i.');
          return { k: 'del', target: dTO, line: t.line };
        }
      }
      if (t.v === 'продолжить' || t.v === 'continue') { tk.next(); this.endStmt(); return { k: 'continue', line: t.line }; }
      if (t.v === 'возврат' || t.v === 'return') {
        tk.next();
        var val = null;
        if (!tk.atOp(';') && !tk.at('nl') && !tk.at('eof')) val = this.ex(1);
        this.endStmt();
        return { k: 'return', value: val, line: t.line };
      }
      // …… встроенные операторы ……
      if (t.v === 'сообщить' || t.v === 'message') {
        tk.next();
        var args = this.parseArgList();
        this.endStmt();
        return { k: 'print', args: args, opts: { sep: ' ', nl: true }, line: t.line };
      }
      if (t.v === 'ввестичисло' || t.v === 'ввестистроку') {
        var isNum = (t.v === 'ввестичисло');
        tk.next();
        this.ep.expectOp('(');
        var tgt = tk.expect('name', undefined, 'имя переменной (в 1С ввод пишется в переменную)');
        var prompt = '';
        if (tk.atOp(',')) {
          tk.next();
          var pT = tk.expect('str', undefined, 'подсказка ввода — строка в кавычках');
          prompt = pT.v;
        }
        this.ep.expectOp(')');
        this.endStmt();
        return { k: 'input', targets: [tgt.v], kind: isNum ? 'num' : 'str', prompt: prompt, line: t.line };
      }
      /* тур 29: Соответствие.Вставить(ключ, значение); — оператор-вставка словаря
         (в 1С это метод, в нашей модели — присваивание по ключу) */
      var n1v = tk.peek(1);
      if (n1v && n1v.type === 'op' && n1v.v === '.') {
        var nm = t.v, mT = tk.peek(2);
        if (mT && mT.type === 'name' && (mT.v === 'вставить' || mT.v === 'insert') &&
            tk.peek(3) && tk.peek(3).v === '(') {
          tk.next(); tk.next(); tk.next();   // имя . Вставить
          this.ep.expectOp('(');
          var insKey = this.ex(1);
          this.ep.expectOp(',');
          var insVal = this.ex(1);
          this.ep.expectOp(')');
          this.endStmt();
          return { k: 'assign', name: nm, op: '=', index: insKey, value: insVal, line: t.line };
        }
      }
      // …… присваивание: имя = …; / имя[…] = …;
      var n1 = tk.peek(1);
      if (n1 && n1.type === 'op' && n1.v === '=') {
        tk.next(); tk.next();
        var val2 = this.ex(1);
        this.endStmt();
        return { k: 'assign', name: t.v, op: '=', value: val2, line: t.line };
      }
      if (n1 && n1.type === 'op' && n1.v === '[') {
        tk.next(); tk.next();
        var idx = this.ex(1);
        this.ep.expectOp(']');
        var eqT = tk.peek();
        if (!(eqT.type === 'op' && eqT.v === '='))
          err(eqT.line, eqT.col, 'Ожидалось «=» после «' + t.v + '[…]»',
            'Присваивание элементу массива: ' + t.v + '[0] = 5;');
        tk.next();
        var val3 = this.ex(1);
        this.endStmt();
        return { k: 'assign', name: t.v, op: '=', index: idx, value: val3, line: t.line };
      }
      // …… выражение-оператор (вызов и т.п.) ……
      var e = this.ex(1);
      this.endStmt();
      return { k: 'expr', e: e, line: t.line };
    },

    parseArgList: function () {
      var args = [];
      this.ep.expectOp('(');
      while (!this.tk.atOp(')') && !this.tk.at('eof')) {
        args.push(this.ex(1));
        if (this.tk.atOp(',')) { this.tk.next(); this.skipNl(); continue; }
        break;
      }
      this.ep.expectOp(')');
      return args;
    },

    parseIf: function () {
      var tk = this.tk, t = tk.next(); // если
      var cond = this.ex(1);
      this.expectKw(['тогда', 'then'], 'После условия пишется «Тогда».');
      this.skipNl();
      var then = this.parseUntil(['иначеесли', 'elsif', 'иначе', 'else', 'конецесли', 'endif']);
      var elifs = [];
      var elseBody = null;
      while (true) {
        if (this.atKw(['иначеесли', 'elsif'])) {
          tk.next();
          var c2 = this.ex(1);
          this.expectKw(['тогда', 'then'], 'После условия пишется «Тогда».');
          this.skipNl();
          var b2 = this.parseUntil(['иначеесли', 'elsif', 'иначе', 'else', 'конецесли', 'endif']);
          elifs.push({ cond: c2, body: b2 });
          continue;
        }
        if (this.atKw(['иначе', 'else'])) {
          tk.next();
          this.skipNl();
          elseBody = this.parseUntil(['конецесли', 'endif']);
        }
        break;
      }
      this.expectKw(['конецесли', 'endif'], 'Если закрывается «КонецЕсли».');
      if (tk.atOp(';')) tk.next();
      return { k: 'if', cond: cond, then: then, elifs: elifs, else: elseBody, line: t.line };
    },

    parseWhile: function () {
      var tk = this.tk, t = tk.next(); // пока
      var cond = this.ex(1);
      this.expectKw(['цикл', 'do'], 'После условия пишется «Цикл».');
      this.skipNl();
      var body = this.parseUntil(['конеццикла', 'enddo']);
      this.expectKw(['конеццикла', 'enddo'], 'Цикл закрывается «КонецЦикла».');
      if (tk.atOp(';')) tk.next();
      return { k: 'while', cond: cond, body: body, line: t.line };
    },

    parseFor: function () {
      var tk = this.tk, t = tk.next(); // для
      var nameT = tk.expect('name', undefined, 'переменная цикла');
      this.ep.expectOp('=');
      var from = this.ex(1);
      this.expectKw(['по', 'to'], 'Диапазон цикла: Для i = 1 По 10 Цикл … КонецЦикла;');
      var to = this.ex(1);
      this.expectKw(['цикл', 'do'], 'После границы пишется «Цикл».');
      this.skipNl();
      var body = this.parseUntil(['конеццикла', 'enddo']);
      this.expectKw(['конеццикла', 'enddo'], 'Цикл закрывается «КонецЦикла».');
      if (tk.atOp(';')) tk.next();
      return { k: 'forrange', name: nameT.v, from: from, to: to, step: { k: 'num', v: 1 }, inclusive: true, body: body, line: t.line };
    }
  };

  /* переименование встроенных 1С в выражениях (рекурсивно) */
  function rw1c(e) {
    if (!e || typeof e !== 'object') return e;
    var i;
    if (e.k === 'call') {
      var n = e.name.toLowerCase();
      /* тур 29: ВРег(s)/НРег(s) — регистр строки (канон 1С) → методы upper/lower */
      if ((n === 'врег' || n === 'upper') && e.args && e.args.length === 1)
        return { k: 'method', obj: rw1c(e.args[0]), name: 'upper', args: [], line: e.line };
      if ((n === 'нрег' || n === 'lower') && e.args && e.args.length === 1)
        return { k: 'method', obj: rw1c(e.args[0]), name: 'lower', args: [], line: e.line };
      if (n === 'ввестичисло' || n === 'ввестистроку') {
        // выражение: ВвестиЧисло("подсказка") → число/строка
        var p0 = (e.args && e.args[0] && e.args[0].k === 'str') ? e.args[0].v : '';
        var ie = { k: 'inputexpr', prompt: p0, line: e.line };
        return n === 'ввестичисло' ? { k: 'call', name: '__num__', args: [ie], line: e.line } : ie;
      }
      if (CALL_MAP[n]) e.name = CALL_MAP[n];
      if (e.args) for (i = 0; i < e.args.length; i++) e.args[i] = rw1c(e.args[i]);
      return e;
    }
    if (e.k === 'method') {
      var m = e.name.toLowerCase();
      if (m === 'количество' || m === 'count' || m === 'вграница' || m === 'ubound')
        return rw1c({ k: 'call', name: 'len', args: [e.obj], line: e.line });
      if (m === 'получить' || m === 'get')
        return { k: 'index', obj: rw1c(e.obj), i: e.args && e.args[0] ? rw1c(e.args[0]) : { k: 'num', v: 0 }, line: e.line };
      if (METHOD_MAP[m]) e.name = METHOD_MAP[m];
      e.obj = rw1c(e.obj);
      if (e.args) for (i = 0; i < e.args.length; i++) e.args[i] = rw1c(e.args[i]);
      return e;
    }
    if (e.k === 'bin') { e.l = rw1c(e.l); e.r = rw1c(e.r); return e; }
    if (e.k === 'un') { e.e = rw1c(e.e); return e; }
    if (e.k === 'index') { e.obj = rw1c(e.obj); e.i = rw1c(e.i); return e; }
    if (e.k === 'ternary') { e.c = rw1c(e.c); e.a = rw1c(e.a); e.b = rw1c(e.b); return e; }
    if (e.k === 'list' && e.items) for (i = 0; i < e.items.length; i++) e.items[i] = rw1c(e.items[i]);
    return e;
  }

  /* ---------- метаданные языка ---------- */
  IDE.langs = IDE.langs || {};
  IDE.langs.onesc = {
    id: 'onesc', label: '1С', ext: 'bsl', profile: 'python',
    keywords: KEYWORDS,
    builtins: ['Сообщить', 'ВвестиЧисло', 'ВвестиСтроку', 'Новый', 'Массив',
      'СтрДлина', 'Мин', 'Макс', 'Окр', 'Цел', 'Абс', 'Степень', 'Строка', 'Число',
      'len', 'min', 'max', 'round', 'abs', 'sqrt', 'rand', 'randInt',
      'size', 'circle', 'rect', 'line', 'text', 'fill', 'background'],
    hl: { lineComments: ['//'], strings: { '"': 'c' }, keywords: KEYWORDS },
    parse: function (src) {
      var ast = new OneParser(src).parseProgram();
      ast.ci = true;
      ast.globalsStyle = 'locals';   // тур 27: локальные переменные функций/процедур локальны (каноническая парадигма)
      return ast;
    },
    runtimeFlags: { strictIndex: true, throwDivZero: true }   /* тур 31 (аудит №12): границы массивов проверяются */,
    limitations: [
      'Встроенный язык 1С (школьное подмножество): присваивание, арифметика, Если..КонецЕсли, Пока..КонецЦикла, Для..По..Цикл (шаг 1; другой шаг — через Пока), Процедуры/Функции (Возврат), Прервать/Продолжить',
      'Ввод-вывод: Сообщить(х), ВвестиЧисло(х, "подсказка"), ВвестиСтроку(х); в выражении ВвестиЧисло("подсказка") возвращает число',
      'Массивы: A = Новый Массив; A.Добавить(5); A[0]; A.Количество(); A.Вставить(0, 9)',
      'Словари (тур 29): м = Новый Соответствие; м.Вставить(к, з); м.Получить(к); м.Количество(); м[к]',
      'Строки в двойных кавычках, кавычка внутри удваивается: "сказал ""привет"""',
      'Видимость переменных — как в реальном 1С: переменные Процедур/Функций локальные; модульные объявляются «Перем x;» на верхнем уровне; присваивания setup()/draw() — общие (упрощение режима рисования)',
      'Нет: классы/структуры, обращение к полям объектов'
    ],
    examples: []
  };

  /* ---------- 9 примеров (единый набор с остальными языками) ---------- */
  IDE.examples = IDE.examples || {};
    IDE.examples.onesc = [
 {
  "name": "Графические примитивы",
  "cat": "basics",
  "code": "// ВНИМАНИЕ: язык 1С работает в ЭКСПЕРИМЕНТАЛЬНОМ режиме\n// Все графические примитивы\nПроцедура setup()\n// setup — выполняется один раз при запуске\n    size(640, 480)\n    // size — задаёт размер окна\n    background(\"skyblue\")\n    // background — заливает весь фон цветом\n    fill(\"green\")\n    // fill — установка цвета заливки: зелёный\n    rect(0, 420, 640, 60)\n    // rect — рисует прямоугольник: трава внизу окна\n    fill(rgb(255, 128, 0))\n    // fill — установка цвета заливки\n    circle(120, 160, 120)\n    // circle — рисует круг: солнце\n    fill(\"gold\")\n    // fill — установка цвета заливки: золотой\n    ellipse(320, 160, 180, 110)\n    // ellipse — рисует эллипс: облако\n    stroke(\"brown\")\n    // stroke — установка цвета обводки\n    strokeWeight(4)\n    // strokeWeight — задаёт толщину обводки\n    line(450, 100, 600, 220)\n    // line — рисует отрезок\n    noStroke()\n    // noStroke — отключает обводку\n    fill(\"coral\")\n    // fill — установка цвета заливки: коралловый\n    triangle(520, 400, 580, 300, 620, 400)\n    // triangle — рисует треугольник\n    fill(\"navy\")\n    // fill — установка цвета заливки: тёмно-синий\n    textSize(28)\n    // textSize — задаёт размер шрифта\n    text(\"Графические примитивы\", 180, 50)\n    // text — выводит текст на холст\nКонецПроцедуры\n"
 },
 {
  "name": "Цвета в компьютерной графике",
  "cat": "basics",
  "code": "// ВНИМАНИЕ: язык 1С работает в ЭКСПЕРИМЕНТАЛЬНОМ режиме\n// Цвет: восемь способов + режим HSB\nПроцедура setup()\n// setup — выполняется один раз при запуске\n    size(720, 440)\n    // size — задаёт размер окна\n    textSize(16)\n    // textSize — задаёт размер шрифта\n    noStroke()\n    // noStroke — отключает обводку\n\n    // 1) по имени — английское слово\n    fill(0)\n    // fill — установка цвета заливки: чёрный\n    text(\"1. Имя цвета\", 10, 25) // text — выводит текст на холст\n    fill(\"tomato\")\n    // fill — установка цвета заливки: томатный\n    rect(10, 35, 150, 80)\n    // rect — рисует прямоугольник\n\n    // 2) одним числом — серый (0 чёрный, 255 белый)\n    fill(0)\n    // fill — установка цвета заливки: чёрный\n    text(\"2. Серый\", 190, 25)\n    // text — выводит текст на холст\n    fill(120)\n    // fill — установка цвета заливки: серый\n    rect(190, 35, 150, 80)\n    // rect — рисует прямоугольник\n\n    // 3) тремя числами — красный, зелёный, синий (каждое 0–255)\n    fill(0)\n    // fill — установка цвета заливки: чёрный\n    text(\"3. Три числа RGB\", 370, 25)\n    // text — выводит текст на холст\n    fill(255, 128, 0)\n    // fill — установка цвета заливки: оранжевый\n    rect(370, 35, 150, 80)\n    // rect — рисует прямоугольник\n\n    // 4) четвёртое число — прозрачность (0 невидим, 255 плотный)\n    fill(0)\n    // fill — установка цвета заливки: чёрный\n    text(\"4. Прозрачность\", 550, 25)\n    // text — выводит текст на холст\n    fill(\"gold\")\n    // fill — установка цвета заливки: золотой (нижний)\n    rect(550, 35, 150, 80)\n    // rect — рисует прямоугольник\n    fill(30, 30, 200, 150)\n    // fill — установка цвета заливки: полупрозрачный синий\n    rect(550, 35, 150, 80)\n    // rect — рисует прямоугольник поверх — золото просвечивает\n\n    // 5) hsl — тон (0–360 по кругу радуги), насыщенность, светлота\n    fill(0)\n    // fill — установка цвета заливки: чёрный\n    text(\"5. HSL\", 10, 155)\n    // text — выводит текст на холст\n    fill(hsl(280, 70, 55))\n    // fill — установка цвета заливки: фиолетовый\n    rect(10, 165, 150, 80)\n    // rect — рисует прямоугольник\n\n    // 6) hex-код — как в графических редакторах\n    fill(0)\n    // fill — установка цвета заливки: чёрный\n    text(\"6. Hex-код\", 190, 155) // text — выводит текст на холст\n    fill(\"#ff8800\")\n    // fill — установка цвета заливки: оранжевый\n    rect(190, 165, 150, 80)\n    // rect — рисует прямоугольник\n\n    // 7) rgb() — собрать цвет из чисел\n    fill(0)\n    // fill — установка цвета заливки: чёрный\n    text(\"7. rgb()\", 370, 155)\n    // text — выводит текст на холст\n    fill(rgb(30, 160, 90))\n    // fill — установка цвета заливки: бирюзовый\n    rect(370, 165, 150, 80)\n    // rect — рисует прямоугольник\n\n    // 8) случайный цвет — каждый запуск новый\n    fill(0)\n    // fill — установка цвета заливки: чёрный\n    text(\"8. Случайный\", 550, 155)\n    // text — выводит текст на холст\n    fill(randColor())\n    // randColor — даёт случайный цвет\n    rect(550, 165, 150, 80)\n    // rect — рисует прямоугольник\n\n    // режим HSB: те же числа означают тон — насыщенность — яркость\n    fill(0)\n    // fill — установка цвета заливки: чёрный\n    text(\"Режим HSB: colorMode меняет смысл чисел\", 10, 285)\n    // text — выводит текст на холст\n    colorMode(\"HSB\", 360, 100, 100)\n    // colorMode — переключает режим цветов\n    Для i = 0 По 11 Цикл\n    // 12 тонов радуги\n        fill(i * 30, 80, 90)\n        // fill — установка цвета заливки: тон i*30\n        rect(10 + i * 58, 295, 54, 80)\n        // rect — рисует прямоугольник\n    КонецЦикла\n    colorMode(\"RGB\", 255, 255, 255)\n    // colorMode — обратно в обычный режим\nКонецПроцедуры\n"
 },
 {
  "name": "Рисование мышью. Бесконечный цикл draw()",
  "cat": "basics",
  "code": "// ВНИМАНИЕ: язык 1С работает в ЭКСПЕРИМЕНТАЛЬНОМ режиме\n// Рисование мышью: предыдущую позицию курсора храним сами (px, py)\npx = 0\n// прошлая координата мыши по x\npy = 0\n// прошлая координата мыши по y\n\nПроцедура setup()\n// setup — выполняется один раз при запуске\n    size(640, 480)\n    // size — задаёт размер окна\n    background(255)\n    // background — заливает весь фон цветом\nКонецПроцедуры\n\nПроцедура draw()\n// draw — выполняется каждый кадр (~60 раз/с)\n    Если mousePressed Тогда\n    // если кнопка мыши сейчас нажата\n        stroke(0)\n        // stroke — установка цвета обводки\n        strokeWeight(3)\n        // strokeWeight — задаёт толщину обводки\n        line(px, py, mouseX, mouseY)\n        // line — рисует отрезок: след от кисти\n    КонецЕсли\n    px = mouseX\n    // запоминаем текущую позицию —\n    py = mouseY\n    // — она станет «прошлой» в следующем кадре\nКонецПроцедуры\n"
 },
 {
  "name": "Отскок шарика",
  "cat": "animation",
  "code": "// ВНИМАНИЕ: язык 1С работает в ЭКСПЕРИМЕНТАЛЬНОМ режиме\n// Отскок шарика от стенок окна\nx = 100;\n// позиция шарика по x\ny = 100;\n// позиция шарика по y\nvx = 3;\n// скорость по x (пикселей за кадр)\nvy = 2;\n// скорость по y (пикселей за кадр)\nr = 24;\n// радиус шарика\n\nПроцедура setup()\n// setup — выполняется один раз при запуске\n    size(640, 480)\n    // size — задаёт размер окна\nКонецПроцедуры\n\nПроцедура draw()\n// draw — выполняется каждый кадр (~60 раз/с)\n    background(245)\n    // background — заливает весь фон цветом\n    x = x + vx;\n    // двигаем шарик по горизонтали\n    y = y + vy;\n    // двигаем шарик по вертикали\n    Если x < r Или x > width - r Тогда\n    // если задел левую или правую стенку —\n        vx = -vx;\n        // — отскок: меняем направление по x\n    КонецЕсли;\n    Если y < r Или y > height - r Тогда\n    // если задел верхнюю или нижнюю стенку —\n        vy = -vy;\n        // — отскок: меняем направление по y\n    КонецЕсли;\n    fill(hsl(30, 80, 55))\n    // fill — установка цвета заливки\n    noStroke()\n    // noStroke — отключает обводку\n    circle(x, y, r * 2)\n    // circle — рисует круг: сам шарик\nКонецПроцедуры\n"
 },
 {
  "name": "Шахматы",
  "cat": "games",
  "code": "// ВНИМАНИЕ: язык 1С работает в ЭКСПЕРИМЕНТАЛЬНОМ режиме\n// Шахматная доска 8×8 с обозначениями\nletters = Новый Массив\n// имена вертикалей a..h\nПроцедура setup()\n// setup — выполняется один раз при запуске\n    size(400, 440)\n    // size — задаёт размер окна\n    letters.Добавить(\"a\"); letters.Добавить(\"b\"); letters.Добавить(\"c\"); letters.Добавить(\"d\")\n    // Добавить — добавляет элемент в конец\n    letters.Добавить(\"e\"); letters.Добавить(\"f\"); letters.Добавить(\"g\"); letters.Добавить(\"h\")\n    // Добавить — добавляет элемент в конец\n    cell = 50\n    // размер клетки в пикселях\n    Для row = 0 По 7 Цикл\n    // строки доски — сверху вниз\n        Для col = 0 По 7 Цикл\n        // столбцы доски — слева направо\n            Если (row + col) % 2 = 0 Тогда\n            // сумма номеров чётна —\n                fill(240, 217, 181)\n                // fill — установка цвета заливки\n            Иначе\n            // иначе —\n                fill(181, 136, 99)\n                // fill — установка цвета заливки\n            КонецЕсли\n            rect(col * cell, row * cell, cell, cell)\n            // rect — рисует прямоугольник\n        КонецЦикла\n    КонецЦикла\n    fill(60)\n    // fill — установка цвета заливки\n    textSize(16)\n    // textSize — задаёт размер шрифта\n    textAlign(\"CENTER\", \"CENTER\")\n    // textAlign — задаёт выравнивание текста\n    Для col = 0 По 7 Цикл\n    // буквы a..h под доской\n        text(letters[col], col * cell + 25, 8 * cell + 20)\n        // text — выводит текст на холст\n    КонецЦикла\n    Для row = 0 По 7 Цикл\n    // цифры 8..1 справа от доски\n        text(Строка(8 - row), 415, row * cell + 25)\n        // text — выводит текст на холст\n    КонецЦикла\nКонецПроцедуры\n"
 },
 {
  "name": "Массивы",
  "cat": "math",
  "code": "// ВНИМАНИЕ: язык 1С работает в ЭКСПЕРИМЕНТАЛЬНОМ режиме\n// Массивы: чтение, сумма и удаление элемента\nmarks = Новый Массив;\n// массив — только динамический, растёт при добавлении\nmarks.Добавить(5);\n// добавляем оценку в конец (индексы с 0)\nmarks.Добавить(4);\n// добавляем оценку в конец\nmarks.Добавить(5);\n// добавляем оценку в конец\nmarks.Добавить(3);\n// добавляем оценку в конец\nmarks.Добавить(4);\n// добавляем оценку в конец\ns = 0;\n// сюда накопим сумму\nДля i = 0 По 4 Цикл\n// идём по индексам от 0 до 4\n    s = s + marks[i];\n    // читаем элемент по индексу\nКонецЦикла;\nСообщить(\"Сумма: \" + Строка(s) + \" среднее: \" + Строка(s / 5));\n// Сообщить — печатает в консоль\nудалить marks[3];\n// del/удалить — удалить элемент по индексу (работает во всех языках)\nСообщить(\"После удаления: элементов \" + Строка(marks.Количество()));\n// Количество — число элементов\nСообщить(\"Теперь первый: \" + Строка(marks[0]) + \" последний: \" + Строка(marks[3]));\n// массив сдвинулся: элементы едут назад\n"
 },
 {
  "name": "Синус и косинус",
  "cat": "math",
  "code": "// ВНИМАНИЕ: язык 1С работает в ЭКСПЕРИМЕНТАЛЬНОМ режиме\n// Синус и косинус: точка на единичной окружности и два графика\ncircleX = 200;\n// центр окружности по x\ncircleY = 150;\n// центр окружности по y\ncircleRadius = 75;\n// радиус окружности\ngraphX = 50;\n// левый край графиков\ngraphY = 300;\n// средняя линия графиков (нулевое значение)\ngraphAmplitude = 50;\n// высота графиков: 1 и -1\ngraphPeriod = 300;\n// ширина графиков: 0 и 360 градусов\n\nПроцедура setup()\n// setup — выполняется один раз при запуске\n    size(400, 400)\n    // size — задаёт размер окна\nКонецПроцедуры\n\nПроцедура draw()\n// draw — выполняется каждый кадр (~60 раз/с)\n    background(0);\n    // background — заливает весь фон цветом\n    angle = frameCount % 360;\n    // угол в градусах: растёт с каждым кадром и зацикливается\n    fill(255);\n    // fill — установка цвета заливки\n    textSize(20);\n    // textSize — задаёт размер шрифта\n    text(\"angle: \" + Строка(angle), 25, 25);\n    // text — выводит текст на холст\n    noFill();\n    // noFill — отключает заливку\n    stroke(128);\n    // stroke — установка цвета обводки\n    strokeWeight(3);\n    // strokeWeight — задаёт толщину обводки\n    circle(circleX, circleY, 2 * circleRadius);\n    // circle — рисует круг: единичная окружность\n    line(circleX, circleY - circleRadius, circleX, circleY + circleRadius);\n    // line — вертикальный диаметр\n    line(circleX - circleRadius, circleY, circleX + circleRadius, circleY);\n    // line — горизонтальный диаметр\n    pointX = circleX + circleRadius * cos(angle * PI / 180);\n    // cos — косинус (наш угол в градусах — переводим в радианы)\n    pointY = circleY - circleRadius * sin(angle * PI / 180);\n    // sin — синус (минус: ось y на холсте направлена вниз)\n    line(circleX, circleY, pointX, pointY);\n    // line — радиус к движущейся точке\n    noStroke();\n    // noStroke — отключает обводку\n    fill(\"orange\");\n    // fill — установка цвета заливки\n    circle(pointX, pointY, 10);\n    // circle — движущаяся точка на окружности\n    fill(\"red\");\n    // fill — установка цвета заливки\n    circle(circleX, pointY, 10);\n    // circle — проекция точки на вертикальный диаметр\n    stroke(\"grey\");\n    // stroke — установка цвета обводки\n    strokeWeight(3);\n    // strokeWeight — задаёт толщину обводки\n    line(graphX, graphY, graphX + graphPeriod, graphY);\n    // line — ось углов графика (от 0 до 360)\n    line(graphX, graphY - graphAmplitude, graphX, graphY + graphAmplitude);\n    // line — ось значений (от -1 до 1)\n    fill(\"grey\");\n    // fill — установка цвета заливки\n    textSize(14);\n    // textSize — задаёт размер шрифта\n    text(\"0\", graphX, graphY + graphAmplitude + 20);\n    // text — подпись нуля градусов\n    text(\"360\", graphX + graphPeriod, graphY + graphAmplitude + 20);\n    // text — подпись 360 градусов\n    text(\"1\", graphX / 2, graphY - graphAmplitude);\n    // text — подпись единицы\n    text(\"0\", graphX / 2, graphY);\n    // text — подпись нуля значений\n    text(\"-1\", graphX / 2, graphY + graphAmplitude);\n    // text — подпись минус единицы\n    fill(\"orange\");\n    // fill — установка цвета заливки\n    text(\"cos\", graphX + graphPeriod + graphX / 2, graphY - graphAmplitude);\n    // text — подпись графика косинуса\n    fill(\"red\");\n    // fill — установка цвета заливки\n    text(\"sin\", graphX + graphPeriod + graphX / 2, graphY);\n    // text — подпись графика синуса\n    noFill();\n    // noFill — отключает заливку\n    stroke(\"orange\");\n    // stroke — установка цвета обводки\n    strokeWeight(2);\n    // strokeWeight — задаёт толщину обводки\n    beginShape();\n    // beginShape — начинаем ломаную: график косинуса\n    Для t = 0 По 360 Цикл\n    // t — угол в градусах от 0 до 360\n        x = map(t, 0, 360, graphX, graphX + graphPeriod);\n        // map — переводит угол в координату на графике\n        y = graphY - graphAmplitude * cos(t * PI / 180);\n        // cos — косинус угла t\n        vertex(x, y);\n        // vertex — добавляем точку ломаной\n    КонецЦикла\n    endShape();\n    // endShape — заканчиваем ломаную\n    stroke(\"red\");\n    // stroke — установка цвета обводки\n    beginShape();\n    // beginShape — начинаем ломаную: график синуса\n    Для t = 0 По 360 Цикл\n    // t — угол в градусах от 0 до 360\n        x = map(t, 0, 360, graphX, graphX + graphPeriod);\n        // map — переводит угол в координату на графике\n        y = graphY - graphAmplitude * sin(t * PI / 180);\n        // sin — синус угла t\n        vertex(x, y);\n        // vertex — добавляем точку ломаной\n    КонецЦикла\n    endShape();\n    // endShape — заканчиваем ломаную\n    lineX = map(angle, 0, 360, graphX, graphX + graphPeriod);\n    // map — координата вертикальной линии текущего угла\n    stroke(\"grey\");\n    // stroke — установка цвета обводки\n    line(lineX, graphY - graphAmplitude, lineX, graphY + graphAmplitude);\n    // line — текущий угол на графике\n    noStroke();\n    // noStroke — отключает обводку\n    fill(\"orange\");\n    // fill — установка цвета заливки\n    orangeY = graphY - graphAmplitude * cos(angle * PI / 180);\n    // cos — косинус текущего угла\n    circle(lineX, orangeY, 10);\n    // circle — точка косинуса на графике\n    fill(\"red\");\n    // fill — установка цвета заливки\n    redY = graphY - graphAmplitude * sin(angle * PI / 180);\n    // sin — синус текущего угла\n    circle(lineX, redY, 10)\n    // circle — точка синуса на графике\nКонецПроцедуры\n"
 },
 {
  "name": "Шарики ООП",
  "cat": "animation",
  "code": "// ВНИМАНИЕ: язык 1С работает в ЭКСПЕРИМЕНТАЛЬНОМ режиме\n// Шарики в объектном стиле: данные + процедуры над ними\n// (классы во встроенном языке в школе не изучаем — «объект» собран массивами)\nbx = Новый Массив;\nby = Новый Массив;\nbdx = Новый Массив;\nbdy = Новый Массив;\nbr = Новый Массив;\nbcol = Новый Массив;\n// параллельные массивы: координаты, скорости, радиусы, цвета\n\nПроцедура MoveBall(i)\n    bx[i] = bx[i] + bdx[i];\n    by[i] = by[i] + bdy[i];\n    Если bx[i] < br[i] Или bx[i] > width - br[i] Тогда\n        bdx[i] = -bdx[i];\n    КонецЕсли;\n    Если by[i] < br[i] Или by[i] > height - br[i] Тогда\n        bdy[i] = -bdy[i];\n    КонецЕсли;\nКонецПроцедуры\n\nПроцедура ShowBall(i)\n    fill(bcol[i]);\n    circle(bx[i], by[i], br[i] * 2);\nКонецПроцедуры\n\nПроцедура setup()\n    size(640, 480);\n    bx.Добавить(120); by.Добавить(100); bdx.Добавить(4.2); bdy.Добавить(3.1); br.Добавить(30); bcol.Добавить(\"tomato\");\n    bx.Добавить(500); by.Добавить(360); bdx.Добавить(-3.6); bdy.Добавить(-4.4); br.Добавить(24); bcol.Добавить(\"steelblue\");\nКонецПроцедуры\n\nПроцедура draw()\n    background(\"mintcream\");\n    MoveBall(0);\n    MoveBall(1);\n    ShowBall(0);\n    ShowBall(1);\nКонецПроцедуры\n"
 },
 {
  "name": "Составные логические выражения (метод Монте-Карло)",
  "cat": "math",
  "code": "// ВНИМАНИЕ: язык 1С работает в ЭКСПЕРИМЕНТАЛЬНОМ режиме\n// Составные логические выражения: метод Монте-Карло\n// Бросаем случайные точки; составное условие решает, попадает ли точка в область\nФункция hypot(x, y)\n    // расстояние от начала координат до точки (теорема Пифагора)\n    Возврат sqrt(x * x + y * y);\nКонецФункции\n\nПроцедура setup()\n    rMin = 150;\n    // радиус маленького круга\n    rMax = 300;\n    // радиус большого круга\n    // (в 1С регистр имён не важен: r и R — одна переменная, поэтому rMin/rMax)\n    size(700, 700);\n    // размер окна\n    background(255);\n    // белый фон\n    stroke(0);\n    // чёрный контур фигур\n    noFill();\n    // фигуры без заливки\n    strokeWeight(2);\n    // толщина контура — 2 пикселя\n    rect(width / 2 - rMax, height / 2 - rMax, rMax * 2, rMax * 2);\n    // большой квадрат\n    circle(width / 2, height / 2, rMax * 2);\n    // большая окружность\n    rect(width / 2 - rMin, height / 2 - rMin, rMin * 2, rMin * 2);\n    // маленький квадрат\n    circle(width / 2, height / 2, rMin * 2);\n    // маленькая окружность\n    line(width / 2, 0, width / 2, height);\n    // вертикальная ось\n    line(0, height / 2, width, height / 2);\n    // горизонтальная ось\n    line(0, 0, width, height);\n    // диагональ\n    line(width, 0, 0, height);\n    // диагональ\n    stroke(255, 0, 0);\n    // точки — красным\n    Для i = 0 По 19999 Цикл\n        // бросаем 20000 случайных точек\n        x = random(-width / 2, width / 2);\n        // координата точки по x\n        y = random(-height / 2, height / 2);\n        // координата точки по y\n        // СОСТАВНОЕ ЛОГИЧЕСКОЕ ВЫРАЖЕНИЕ: внутри большого круга,\n        // вне малого и выше хотя бы одной диагонали\n        b = (hypot(x, y) < rMax) И ((НЕ (hypot(x, y) < rMin)) И ((y > x) ИЛИ (y > -x)));\n        // И / ИЛИ / НЕ — and / or / not; каждое простое условие — в скобках\n        Если b Тогда\n            point(x + width / 2, height / 2 - y);\n            // рисуем попавшую точку (ось y — вверх)\n        КонецЕсли;\n    КонецЦикла;\nКонецПроцедуры\n"
 },
 {
  "name": "Esfera — 3D-сфера и производительность",
  "cat": "animation",
  "code": "// ВНИМАНИЕ: язык 1С работает в ЭКСПЕРИМЕНТАЛЬНОМ режиме\n// Esfera — сфера из 16000 «волосков» (David Pena, Processing)\n// классов в школьном 1С нет — «волоски» в параллельных массивах\npz = Новый Массив;\npphi = Новый Массив;\nplargo = Новый Массив;\nptheta = Новый Массив;\n// массивы-«объекты»: высота, угол, длина, широта волосков\nradio = 200;\n// радиус сферы\nrx = 0;\nry = 0;\n// накопители поворота\n\nПроцедура InitPelo(i)\n    // создать волосок номер i\n    pz.Добавить(random(-radio, radio));\n    // z — случайная высота основания волоска\n    pphi.Добавить(random(0, TWO_PI));\n    // phi — случайный угол вокруг оси\n    plargo.Добавить(random(1.15, 1.2));\n    // largo — во сколько раз волосок длиннее радиуса\n    ptheta.Добавить(asin(pz[i] / radio));\n    // theta — широта основания волоска\nКонецПроцедуры\n\nПроцедура Dibujar(i)\n    // нарисовать волосок номер i\n    off = (noise(millis() * 0.0005, sin(pphi[i])) - 0.5) * 0.3;\n    // off — шевеление по широте (шум Перлина)\n    offb = (noise(millis() * 0.0007, sin(pz[i]) * 0.01) - 0.5) * 0.3;\n    // offb — шевеление по долготе\n    thetaff = ptheta[i] + off;\n    phff = pphi[i] + offb;\n    x = radio * cos(ptheta[i]) * cos(pphi[i]);\n    y = radio * cos(ptheta[i]) * sin(pphi[i]);\n    z = radio * sin(ptheta[i]);\n    xo = radio * cos(thetaff) * cos(phff);\n    yo = radio * cos(thetaff) * sin(phff);\n    zo = radio * sin(thetaff);\n    xb = xo * plargo[i];\n    yb = yo * plargo[i];\n    zb = zo * plargo[i];\n    strokeWeight(1);\n    beginShape(LINES);\n    stroke(0);\n    vertex(x, y, z);\n    // основание волоска — на сфере\n    stroke(200, 150);\n    vertex(xb, yb, zb);\n    // кончик волоска — светлее и дальше\n    endShape();\nКонецПроцедуры\n\nПроцедура setup()\n    size(1024, 768, P3D);\n    radio = height / 3.5;\n    Для i = 0 По 15999 Цикл\n        // создаём 16000 волосков\n        InitPelo(i);\n    КонецЦикла;\n    noiseDetail(3);\nКонецПроцедуры\n\nПроцедура draw()\n    background(0);\n    rxp = (mouseX - width / 2) * 0.005;\n    ryp = (mouseY - height / 2) * 0.005;\n    rx = rx * 0.9 + rxp * 0.1;\n    ry = ry * 0.9 + ryp * 0.1;\n    translate(width / 2, height / 2);\n    rotateY(rx);\n    rotateX(ry);\n    fill(0);\n    // fill — установка цвета заливки: чёрный (ядро сферы)\n    noStroke();\n    sphere(radio);\n    Для i = 0 По 15999 Цикл\n        Dibujar(i);\n    КонецЦикла;\nКонецПроцедуры\n"
 }
];
})();