# -*- coding: utf-8 -*-
"""Тур 33: перегенерация примеров.
Задание 2: комментарии = суть функции («fill — установка цвета заливки: зелёный»).
Задание 3: пример «Цвета» — проще и понятнее для детей.
Задание 4: кумир/1С — баннер экспериментального режима в начале ВСЕХ примеров."""
import json, io, re, subprocess, sys

js = '''
const fs = require('fs');
const { ctx } = require('./tests/harness');
fs.writeFileSync('/tmp/current_examples.json', JSON.stringify(ctx.IDE.examples, null, 1));
console.log('ok');
'''
subprocess.run(['node', '-e', js], cwd='.', check=True, capture_output=True)
CUR = json.load(io.open('/tmp/current_examples.json', encoding='utf-8'))

SEM = {
  'setup': 'выполняется один раз при запуске',
  'draw': 'выполняется каждый кадр (~60 раз/с)',
  'Установки': 'выполняется один раз при запуске',
  'Рисование': 'выполняется каждый кадр (~60 раз/с)',
  'size': 'задаёт размер окна',
  'background': 'заливает весь фон цветом',
  'fill': 'установка цвета заливки',
  'stroke': 'установка цвета обводки',
  'noStroke': 'отключает обводку',
  'noFill': 'отключает заливку',
  'strokeWeight': 'задаёт толщину обводки',
  'textSize': 'задаёт размер шрифта',
  'text': 'выводит текст на холст',
  'textAlign': 'задаёт выравнивание текста',
  'rect': 'рисует прямоугольник',
  'circle': 'рисует круг',
  'ellipse': 'рисует эллипс',
  'triangle': 'рисует треугольник',
  'line': 'рисует отрезок',
  'point': 'рисует точку',
  'println': 'печатает в консоль',
  'print': 'печатает в консоль',
  'вывод': 'печатает в консоль',
  'Сообщить': 'печатает сообщение',
  'random': 'даёт случайное число',
  'sin': 'даёт синус',
  'sqrt': 'даёт квадратный корень',
  'round': 'округляет число',
  'rgb': 'собирает цвет из трёх чисел',
  'hsl': 'собирает цвет: тон, насыщенность, светлота',
  'randColor': 'даёт случайный цвет',
  'colorMode': 'переключает режим цветов (смысл чисел)',
  'hypot': 'даёт длину вектора (x, y)',
  'len': 'даёт длину массива или строки',
  'Количество': 'даёт количество элементов',
  'range': 'даёт последовательность чисел',
  'str': 'превращает значение в строку',
  'String': 'превращает значение в строку',
  'Строка': 'превращает значение в строку',
  'chr': 'даёт букву по её коду',
  'ord': 'даёт код буквы',
  'append': 'добавляет элемент в конец',
  'Добавить': 'добавляет элемент в конец',
}
COLORS = {
  'green': 'зелёный', 'gold': 'золотой', 'coral': 'коралловый', 'navy': 'тёмно-синий',
  'skyblue': 'небесно-голубой', 'brown': 'коричневый', 'tomato': 'томатный',
  'mintcream': 'мятный', 'steelblue': 'сине-стальной', 'red': 'красный',
  'orange': 'оранжевый', 'yellow': 'жёлтый', 'blue': 'синий', 'white': 'белый',
}
DETAILS = [
  ('Примитивы', 'rect(0, 420', 'трава внизу окна'),
  ('Примитивы', 'circle(120, 160', 'солнце'),
  ('Примитивы', 'ellipse(320, 160', 'облако'),
  ('Рисование мышью', 'line(px, py', 'след от кисти'),
  ('График синуса', 'line(0, height', 'горизонтальная ось'),
  ('График синуса', 'line(width / 2, 0', 'вертикальная ось'),
  ('Массивы', 'rect(i * w + 10', 'столбик диаграммы'),
  ('Массивы', 'rect((i - 1) * w', 'столбик диаграммы'),
  ('Массивы', 'rect(j * w + 10', 'столбик диаграммы'),
]
MARK = {'python': '#', 'javascript': '//', 'c': '//', 'java': '//', 'onesc': '//',
        'pascal': '{', 'kumir': '|'}
STRUCT = re.compile(r'^\s*(begin|end[.;]?|нач|кон|все|кц|КонецПроцедуры|КонецЦикла|КонецЕсли|var|else|иначе|\{|\})\s*;?\s*$')

def split_line(line, lang):
    """(код, старый_комментарий|None)"""
    pats = {'python': r'#\s', 'kumir': r'\|\s', 'pascal': r'\{\s',
            'javascript': r'//\s', 'c': r'//\s', 'java': r'//\s', 'onesc': r'//\s'}
    m = re.search(pats[lang], line)
    if not m:
        return line, None
    if lang == 'python' and re.search(r'"[^"]*#[^"]*"', line[:m.start()] + '"'):
        pass
    return line[:m.start()].rstrip(), line[m.start():].lstrip()

def func_of(code):
    m = re.search(r'([A-Za-zА-Яа-яЁё_][\w]*)\s*\(', code)
    if m:
        name = m.group(1)
        if name.lower() in ('if', 'while', 'for', 'elif', 'def', 'function', 'void',
                            'procedure', 'процедура', 'если', 'нц'):
            return None
        return name
    if re.match(r'\s*вывод\s', code):
        return 'вывод'
    return None

def make_comment(code, exname):
    func = func_of(code)
    if not func or func not in SEM:
        return None
    head = func + ' — ' + SEM[func]
    extra = []
    m = re.search(r'"([a-z]+)"', code)
    if func == 'fill' and m and m.group(1) in COLORS:
        extra.append(COLORS[m.group(1)])
    for (ex, frag, det) in DETAILS:
        if ex == exname and frag in code:
            extra.append(det)
    return head + (': ' + ', '.join(extra) if extra else '')

def norm_old(old, lang):
    """старый комментарий → чистый текст"""
    t = old.strip()
    t = re.sub(r'^[/#|]+\s*', '', t)
    t = re.sub(r'^\{\s*', '', t)
    t = re.sub(r'\s*\}$', '', t)
    return t

TARGETS = ['Примитивы', 'Рисование мышью', 'Шахматы', 'Массивы', 'График синуса']
out = {}
unresolved = []
for lang, exs in CUR.items():
    out[lang] = {}
    for ex in exs:
        name = ex['name']
        if name not in TARGETS:
            continue
        lines_out = []
        for line in ex['code'].split('\n'):
            code, old = split_line(line, lang)
            if not code.strip():
                # строка-целиком-комментарий: заголовок или пояснение — сохраняем
                if old:
                    t = norm_old(old, lang)
                    if lang == 'pascal':
                        lines_out.append('{ ' + t + ' }')
                    elif lang == 'kumir':
                        lines_out.append('| ' + t)
                    else:
                        lines_out.append(MARK[lang] + ' ' + t)
                else:
                    lines_out.append('')
                continue
            if STRUCT.match(code):
                lines_out.append(code)
                continue
            c = make_comment(code, name)
            if c is None:
                if old:
                    t = norm_old(old, lang)
                    pad = code + ' ' * max(2, 44 - len(code))
                    if lang == 'pascal':
                        lines_out.append(pad + ' { ' + t + ' }')
                    elif lang == 'kumir':
                        lines_out.append(pad + ' | ' + t)
                    else:
                        lines_out.append(pad + MARK[lang] + ' ' + t)
                else:
                    unresolved.append(lang + '/' + name + ': ' + code.strip()[:60])
                    lines_out.append(code)
                continue
            pad = code + ' ' * max(2, 44 - len(code))
            if lang == 'pascal':
                lines_out.append(pad + ' { ' + c + ' }')
            elif lang == 'kumir':
                lines_out.append(pad + ' | ' + c)
            else:
                lines_out.append(pad + MARK[lang] + ' ' + c)
        out[lang][name] = '\n'.join(lines_out)

io.open('/tmp/recommented.json', 'w', encoding='utf-8').write(json.dumps(out, ensure_ascii=False))
print('перекомментировано блоков:', sum(len(v) for v in out.values()))
print('строк без комментария:', len(unresolved))
for u in unresolved[:12]:
    print('  ?', u)
