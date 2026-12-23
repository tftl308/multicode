#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Перегенерация дампов кода: КОД_ПРОЕКТА_90_СТРАНИЦ.md (издание ≤90 стр.
= 04-graphics + 05-runtime + 19-app + 14-translators) и КОД_ПРОЕКТА_ПОЛНЫЙ.md
(весь код). Заголовки берутся из первой строки комментария каждого модуля.
Запуск: python3 gen_dumps.py  (значения тура/даты подставь вручную ниже)"""
import pathlib, datetime

ROOT = pathlib.Path(__file__).parent
TOUR = 66
DATE = '2026-11-06'

def lang_tag(name):
    return 'javascript' if name.endswith(('.js',)) else ('html' if name.endswith('.html') else 'css' if name.endswith('.css') else 'python' if name.endswith('.py') else 'json' if name.endswith('.json') else '')

def dump(files, header, out_path, per_file_role=None):
    parts = [header]
    total_lines = 0
    for i, f in enumerate(files):
        code = f.read_text(encoding='utf8')
        n = code.count('\n') + 1
        total_lines += n
        role = per_file_role.get(str(f), '') if per_file_role else ''
        parts.append('\n\n## %s — %s\n\n`%s`\n\n```%s\n%s\n```\n' % (str(f).replace(str(ROOT) + '/', ''), role, str(f).replace(str(ROOT) + '/', ''), lang_tag(f.name), code))
    body = ''.join(parts)
    out_path.write_text(body, encoding='utf8')
    return total_lines, out_path.stat().st_size

def main():
    src = ROOT / 'src'
    # ── издание 90 страниц ──
    core = [src / '04-graphics.js', src / '05-runtime.js', src / '19-app.js', src / '14-translators.js']
    roles = {
        str(src / '04-graphics.js'): 'ОСНОВНОЙ ФАЙЛ 1',
        str(src / '05-runtime.js'): 'ОСНОВНОЙ ФАЙЛ 2',
        str(src / '19-app.js'): 'ФАЙЛ ПРОВЕРКИ КОДА',
        str(src / '14-translators.js'): 'ФАЙЛ ТРАНСЛЯЦИИ',
    }
    counts = {str(f): f.read_text(encoding='utf8').count('\n') + 1 for f in core}
    table = '| # | Файл | Роль | Строк |\n|---|------|------|-------|\n'
    for i, f in enumerate(core):
        table += '| %d | `src/%s` | %s | %d |\n' % (i + 1, f.name, roles[str(f)], counts[str(f)])
    table += '| | **Итого** | | **%d** |\n' % sum(counts.values())
    header = (
        '# МультиКод IDE — основной код для проверки (издание ≤ 90 страниц PDF)\n\n'
        '> **Основной код** (движок + среда выполнения), **файл проверки кода**, **файл трансляции**.\n'
        '> ~%d строк с переносами ≈ **77–90 страниц** PDF. Тур %d, %s.\n'
        '> Остальное — `КОД_ПРОЕКТА_ПОЛНЫЙ.md`, `НАВЫКИ_И_СРЕДСТВА_ЯЗЫКОВ.md`, `ОПИСАНИЕ_ФУНКЦИОНАЛА.md`.\n'
        '> Проверка: `python3 build.py`; тесты: `for t in tests/test-*.js; do node $t; done` (72 набора).\n\n'
        % (sum(counts.values()), TOUR, DATE)) + table
    n1, sz1 = dump(core, header, ROOT / 'КОД_ПРОЕКТА_90_СТРАНИЦ.md', roles)
    print('90 страниц: %d строк, %.0f КБ' % (n1, sz1 / 1024))

    # ── полный дамп ──
    files = sorted(src.glob('*.js')) + [src / 'style.css', src / 'template.html']
    files += [ROOT / 'build.py', ROOT / 'gen_dumps.py', ROOT / 'package.json']
    files += sorted((ROOT / 'tests').glob('*.js'))
    total_lines = sum(f.read_text(encoding='utf8').count('\n') + 1 for f in files)
    code_kb = sum(len(f.read_text(encoding='utf8')) for f in files) / 1024
    toc = '## Оглавление\n\n' + '\n'.join('- `%s`' % str(f).replace(str(ROOT) + '/', '') for f in files) + '\n'
    header = (
        '# МультиКод IDE — полный исходный код с комментариями\n\n'
        '> **Назначение файла.** Единый дамп всего исходного кода проекта для чтения\n'
        '> человеком и независимой проверки сторонним ИИ. Код приведён как есть, вместе\n'
        '> с авторскими комментариями (они же — основная документация).\n'
        '>\n'
        '> Сгенерировано: %s · файлов: %d · строк: %d · объём кода: %.0f КБ\n'
        '> Актуальность: **тур %d** (changelog — в README.md). Источники истины — этот\n'
        '> дамп и каталог src/.\n\n'
        '## Как это проверить\n\n'
        '```bash\n'
        'cd multicode\n'
        'npm i puppeteer-core@22.15.0 jsdom@24.1.3   # только для тестов; сама IDE зависимостей не имеет\n'
        'python3 build.py       # сборка всех модулей в единый офлайн index.html (~1264 КБ)\n'
        'for t in tests/test-*.js; do node $t; done   # 72 тестовых набора\n'
        'python3 -m http.server 8000                  # открыть http://localhost:8000\n'
        '```\n\n' % (DATE, len(files), total_lines, code_kb, TOUR)) + toc
    n2, sz2 = dump(files, header, ROOT / 'КОД_ПРОЕКТА_ПОЛНЫЙ.md')
    print('Полный: %d файлов, %d строк, %.0f КБ' % (len(files), n2, sz2 / 1024))

if __name__ == '__main__':
    main()
