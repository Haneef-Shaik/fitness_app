"""SC-1 evidence (box 5): put each capture beside its Figma frame. Run from the repository root:
    python3 -I docs/evidence/SC-1.review/tools/sheet.py
Writes docs/evidence/SC-1.review/sheets/<capture>.png: Figma Dark | Build Dark | Build Light.
The Figma frames are the archive exports in docs/figma-archive/png/ (exported 1 Dec 2026; the Figma subscription has ended).
The Figma file holds no Light frame of any E-xx or L-xx screen, so the Light build panel is checked against the Momentum Light
tokens instead (tools/light-token-check.py, light-token-check.txt) and is labelled so.
Figma frames are 412 x 915; captures are 1080 x 2400. Everything is scaled to the same height.
"""
from pathlib import Path
from PIL import Image, ImageDraw

BASE = Path('docs/evidence/SC-1.review')
FIGMA = Path('docs/figma-archive/png')
# capture name -> (figma frame file under docs/figma-archive/png, frame label, note)
PAIRS = {
    'E-03-logger': ('02/7-278__e-03-logger.png', 'E-03', ''),
    'E-03-logger-offline': ('02/7-278__e-03-logger.png', 'E-03', 'offline state: no Figma frame draws it'),
    'E-04-rest': ('02/7-398__e-04-rest.png', 'E-04', ''),
    'E-11-record': ('02/9-141__e-11-pr.png', 'E-11', 'no Share action (out of SC-1 scope); no coach suggestion'),
    'E-08-complete': ('02/9-225__e-08-complete.png', 'E-08', 'no streak or "+6%" figures unless the data has them'),
    'E-03-logger-review': ('02/7-278__e-03-logger.png', 'E-03', 'a set waiting for review: no Figma frame draws it'),
    'L-07-sync-review': ('15/49-5752__l-07-sync-conflict.png', 'L-07',
                         'the build lists the item in the sync centre with Keep mine / Keep server (MB-3 review API), not a dialog'),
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
            (f'Figma {code} (Dark, archive export)', fit(FIGMA / frame)),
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
