"""AP-2 evidence (box 2): put each capture beside its Figma frame. Run from the repository root:
    python3 -I docs/evidence/AP-2/tools/sheet.py
Writes docs/evidence/AP-2/sheets/<capture>.png: Figma Dark | Build Dark | Build Light.
The Figma frames are the archive exports in docs/figma-archive/png/ (exported 1 Dec 2026; the Figma subscription has ended).
The Figma file holds no Light frame of any C-xx, D-xx, E-xx or F-xx screen, so the Light build panel is checked against the Momentum Light
tokens instead (tools/light-token-check.py, light-token-check.txt) and is labelled so.
Figma frames are 412 x 915; captures are 1080 x 2400. Everything is scaled to the same height.
"""
from pathlib import Path
from PIL import Image, ImageDraw

BASE = Path('docs/evidence/AP-2')
FIGMA = Path('docs/figma-archive/png')
# capture name -> (figma frame file under docs/figma-archive/png, frame label, note)
PAIRS = {
    'F-03-session-detail': ('08/41-1267__f-03-session-detail.png', 'F-03', 'the Edit workout button is new'),
    'F-04-edit-workout': ('08/41-1372__f-04-edit-past-session.png', 'F-04', 'Figma: whole-session editor with the recompute banner'),
    'F-04-edit-workout-changed': ('08/41-1372__f-04-edit-past-session.png', 'F-04', 'a set removed (struck through, Put back) and reps changed'),
    'F-04-saved': (None, 'F-04', 'no Figma frame: the result card after Save (volume, sets, best e1RM, kept times)'),
    'F-04-delete-confirm': (None, 'F-04', 'no Figma frame: the Delete workout confirmation dialog'),
    'F-04-edit-workout-text200': (None, 'F-04', 'system text at 200%: the rows wrap, nothing is cut off'),
    'F-04-leave-guard': (None, 'F-04', 'no Figma frame: the Leave without saving confirmation dialog'),
    'F-03-session-detail-after-edit': ('08/41-1267__f-03-session-detail.png', 'F-03', 'after the edit: 2 working sets, still 30 min'),
}
H = 1200
LABEL = 60


def fit(path):
    image = Image.open(path).convert('RGB')
    return image.resize((round(image.width * H / image.height), H))


def main():
    out = BASE / 'sheets'
    out.mkdir(exist_ok=True)
    for name, (frame, code, note) in PAIRS.items():
        dark, light = BASE / 'captures/dark' / f'{name}.png', BASE / 'captures/light' / f'{name}.png'
        if not dark.exists() or not light.exists():
            print(f'missing capture: {name}')
            continue
        panels = [
            *([(f'Figma {code} (Dark, archive export)', fit(FIGMA / frame))] if frame else []),
            ('Build, Dark', fit(dark)),
            ('Build, Light (checked against Light tokens)', fit(light)),
        ]
        width = sum(p.width for _, p in panels) + 20 * (len(panels) + 1)
        sheet = Image.new('RGB', (width, H + LABEL * 2), (40, 40, 40))
        draw = ImageDraw.Draw(sheet)
        draw.text((20, 8), f'{name}   {note}', fill=(255, 255, 255))
        x = 20
        for label, panel in panels:
            draw.text((x, 34), label, fill=(200, 255, 0))
            sheet.paste(panel, (x, LABEL + 20))
            x += panel.width + 20
        sheet.save(out / f'{name}.png')
        print(f'wrote sheets/{name}.png')


main()
