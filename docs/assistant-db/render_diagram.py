"""Render the draft DBML as SVG/PNG with explicit orthogonal FK routes.

Requires Pillow; run with the bundled Python. Does not connect to any database.
"""
from pathlib import Path
import html
import re
from PIL import Image, ImageDraw, ImageFont

BASE = Path(__file__).resolve().parent
source = (BASE / 'assistant.dbml').read_text(encoding='utf-8')
tables = {}
current = None
for line in source.splitlines():
    match = re.match(r'Table (\w+) \{', line)
    if match:
        current = match[1]
        tables[current] = []
        continue
    if line == '}':
        current = None
    if current:
        match = re.match(r'^  (\w+) (\w+(?:\(\d+\))?)(?: \[(.*)\])?$', line)
        if match:
            tables[current].append(match.groups())

refs = re.findall(r'^Ref: (\w+)\.(\w+) > (\w+)\.(\w+)', source, re.M)
layout = {
    'subjects': (80, 170), 'offerings': (650, 170),
    'lessons': (1220, 170), 'lesson_materials': (1790, 170),
    'search_runs': (80, 600), 'actors': (650, 600),
    'materials': (1220, 600), 'document_versions': (1790, 600),
    'conversations': (80, 1080), 'messages': (650, 1080),
    'answer_sources': (1220, 1080), 'chunks': (1790, 1130),
    'index_jobs': (1220, 1500),
}
titles = {
    'subjects': 'Предметы', 'offerings': 'Преподавания',
    'lessons': 'Занятия', 'lesson_materials': 'Материалы занятия',
    'search_runs': 'Замеры поиска', 'actors': 'Пользователи: технические ID',
    'materials': 'Карточки материалов', 'document_versions': 'Версии документов',
    'conversations': 'Диалоги', 'messages': 'Сообщения',
    'answer_sources': 'Источники ответов', 'chunks': 'Фрагменты документов',
    'index_jobs': 'Попытки обработки',
}
WIDTH, HEIGHT, BOX, HEADER, ROW = 2370, 1960, 500, 66, 28
BLUE, VIOLET, CYAN = '#1457db', '#7250b5', '#087d95'
colors = {name: BLUE for name in tables}
for name in ['actors', 'conversations', 'messages']:
    colors[name] = VIOLET
for name in ['chunks', 'answer_sources', 'index_jobs']:
    colors[name] = CYAN
colors['search_runs'] = '#47667e'

def port(table, field, side):
    x, y = layout[table]
    row = next(i for i, data in enumerate(tables[table]) if data[0] == field)
    return (x if side == 'L' else x + BOX, y + HEADER + row * ROW + ROW // 2)

# Every route starts at the parent key (1) and ends at the child FK (N).
def route(child, fk, parent, pk):
    key = (child, fk)
    start_side, end_side, mid_x = {
        ('offerings', 'subject_id'): ('R', 'L', 612),
        ('lessons', 'offering_id'): ('R', 'L', 1188),
        ('materials', 'offering_id'): ('R', 'L', 1170),
        ('lesson_materials', 'lesson_id'): ('R', 'L', 1768),
        ('lesson_materials', 'material_id'): ('R', 'L', 1752),
        ('document_versions', 'material_id'): ('R', 'L', 1776),
        ('chunks', 'version_id'): ('R', 'R', 2320),
        ('index_jobs', 'version_id'): ('L', 'R', 1740),
        ('conversations', 'owner_id'): ('L', 'R', 630),
        ('messages', 'conversation_id'): ('R', 'L', 605),
        ('answer_sources', 'message_id'): ('R', 'L', 1190),
        ('answer_sources', 'chunk_id'): ('L', 'R', 1760),
        ('search_runs', 'actor_id'): ('L', 'R', 615),
        ('search_runs', 'subject_id'): ('L', 'L', 35),
    }[key]
    a, b = port(parent, pk, start_side), port(child, fk, end_side)
    return [a, (mid_x, a[1]), (mid_x, b[1]), b], start_side, end_side

canvas = Image.new('RGB', (WIDTH, HEIGHT), '#f4f7fc')
draw = ImageDraw.Draw(canvas)
svg = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" viewBox="0 0 {WIDTH} {HEIGHT}">',
       '<title>ISAD Hub: proposed assistant database</title>',
       '<desc>13 tables, 14 foreign keys. Every relationship is routed with horizontal and vertical segments. Draft, not deployed.</desc>']
fonts = {}
def text(x, y, value, size=18, color='#172c4d', bold=False):
    font_path = 'C:/Windows/Fonts/' + ('arialbd.ttf' if bold else 'arial.ttf')
    key = (font_path, size)
    if key not in fonts:
        fonts[key] = ImageFont.truetype(font_path, size)
    draw.text((x, y), value, font=fonts[key], fill=color)
    svg.append(f'<text x="{x}" y="{y+size}" fill="{color}" font-family="Arial, sans-serif" font-size="{size}" font-weight="{700 if bold else 400}">{html.escape(value)}</text>')

def rect(x, y, w, h, fill, stroke=None):
    draw.rectangle((x, y, x+w, y+h), fill=fill, outline=stroke, width=1)
    svg.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{fill}" stroke="{stroke or fill}"/>')

rect(0, 0, WIDTH, HEIGHT, '#f4f7fc')
text(80, 30, 'ISAD HUB  /  БАЗА УЧЕБНОГО АССИСТЕНТА', 32, bold=True)
text(80, 82, 'ПРОЕКТ · 11.12.2026     13 таблиц · 14 внешних ключей · прямоугольные связи', 20)
text(80, 116, 'PK — первичный ключ   FK — внешний ключ   UQ — уникальность   1 / N — один / много', 18, '#526581')

for child, fk, parent, pk in refs:
    points, start_side, end_side = route(child, fk, parent, pk)
    assert all(a[0] == b[0] or a[1] == b[1] for a, b in zip(points, points[1:]))
    # Prevent relationship segments crossing unrelated table interiors.
    for name, (x, y) in layout.items():
        if name in (child, parent):
            continue
        h = HEADER + ROW * len(tables[name]) + 8
        for a, b in zip(points, points[1:]):
            if a[0] == b[0]:
                assert not (x < a[0] < x+BOX and max(min(a[1], b[1]), y) < min(max(a[1], b[1]), y+h)), (child, name)
            else:
                assert not (y < a[1] < y+h and max(min(a[0], b[0]), x) < min(max(a[0], b[0]), x+BOX)), (child, name)
    color = colors[child]
    draw.line(points, fill=color, width=2)
    svg.append('<polyline points="' + ' '.join(f'{x},{y}' for x,y in points) + f'" fill="none" stroke="{color}" stroke-width="2"/>')
    for (x, y), label, side in [(points[0], '1', start_side), (points[-1], 'N', end_side)]:
        text(x + (6 if side == 'R' else -18), y-19, label, 13, color, True)

fk_fields = {(c, f) for c, f, _, _ in refs}
composite_pk = {'lesson_materials': {'lesson_id', 'material_id'}, 'answer_sources': {'message_id', 'chunk_id'}}
for name, fields in tables.items():
    x, y = layout[name]
    rect(x, y, BOX, HEADER + ROW*len(fields)+8, '#ffffff', '#cbd7e8')
    rect(x, y, BOX, HEADER, colors[name])
    text(x+16, y+8, name, 22, '#ffffff', True)
    text(x+16, y+37, titles[name], 16, '#ffffff')
    for i, (field, dtype, settings) in enumerate(fields):
        settings = settings or ''
        flags = []
        if re.search(r'\bpk\b', settings) or field in composite_pk.get(name, set()):
            flags.append('PK')
        if (name, field) in fk_fields:
            flags.append('FK')
        if re.search(r'\bunique\b', settings):
            flags.append('UQ')
        row_y = y+HEADER+i*ROW
        if i % 2:
            rect(x+1, row_y, BOX-2, ROW, '#f7f9fd')
        text(x+14, row_y+4, '/'.join(flags), 13, colors[name], True)
        text(x+91, row_y+3, field, 18)
        nullable = '' if 'not null' in settings or 'PK' in flags else ' ?'
        text(x+343, row_y+4, dtype+nullable, 16, '#526581')

text(80, 1550, 'ЧТО ОСТАЁТСЯ В ПОРТАЛЕ', 19, bold=True)
text(80, 1590, 'Группы, права, расписание, задания, оценки и вход.', 18)
text(80, 1620, 'portal_* — внешние ID, а не межбазовые FK.', 18)
text(80, 1650, 'Права проверяются при каждом запросе и открытии файла.', 18)
text(80, 1840, 'Схема показывает структуру. Триггеры, процедуры, частичные и GIN-индексы описаны в README и требуют SQL-миграций.', 19, '#526581')
text(80, 1880, 'Прямое соединение = FK. Пересечение линий без точки не означает дополнительной связи. ? = допускается NULL.', 18, '#526581')
svg.append('</svg>')
assert set(layout) == set(tables) and len(refs) == 14
(BASE / 'assistant-schema.svg').write_text('\n'.join(svg), encoding='utf-8')
canvas.save(BASE / 'assistant-schema.png')
print(f'Rendered {len(tables)} tables and {len(refs)} orthogonal relationships.')

