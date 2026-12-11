"""SC-3 evidence (box 4): put each capture beside its Figma frame. Run from the repository root:
    python3 -I docs/evidence/SC-3/tools/sheet.py
Writes docs/evidence/SC-3/sheets/<capture>.png: Figma Dark | Build Dark | Build Light.
The Figma frames are the archive exports in docs/figma-archive/png/ (exported 1 Dec 2026; the Figma subscription has ended).
The Figma file has Light frames only for B-01 and I-01; every other Light build panel is checked against the Momentum Light
tokens instead (tools/light-token-check.py, light-token-check.txt) and is labelled so. The verifier must judge that method.
Figma frames are 412 x 915; captures are 1080 x 2400. Everything is scaled to the same height.
"""
from pathlib import Path
from PIL import Image, ImageDraw

BASE = Path('docs/evidence/SC-3')
FIGMA = Path('docs/figma-archive/png')
# capture name -> (figma frame file under docs/figma-archive/png, frame label, note)
PAIRS = {
    'B-01-today': ('02/7-101__b-01-today.png', 'B-01', ''),
    'B-01-today-offline': ('02/7-101__b-01-today.png', 'B-01', 'offline: saved cards stay, with Last updated (PRD §19.3, attempt 3)'),
    'B-02-customize': ('07/39-115__b-02-customize-today.png', 'B-02', ''),
    'B-03-quick-actions': ('07/39-139__b-03-quick-actions-fab-menu.png', 'B-03', 'no AI action: no entitlement in this build'),
    'B-04-notifications': ('07/39-359__b-04-notifications.png', 'B-04', 'MB-7 inbox: unread and read notices; export destinations open Settings until SC-6'),
    'B-05-search': ('07/39-469__b-05-global-search.png', 'B-05', ''),
    'G-01-analytics': ('09/42-129__g-01-analytics-overview.png', 'G-01', 'no invented "+8%" comparisons'),
    'G-02-volume': ('09/42-215__g-02-volume.png', 'G-02', ''),
    'G-03-progression': ('09/42-313__g-03-exercise-progression.png', 'G-03', ''),
    'G-04-records': ('09/42-437__g-04-personal-records.png', 'G-04', ''),
    'G-05-balance': ('09/42-527__g-05-frequency-and-muscle-balance.png', 'G-05', 'no push:pull ratio or advice band'),
    'G-06-adherence': ('09/42-609__g-06-adherence.png', 'G-06', ''),
    'G-07-formula': ('09/42-649__g-07-estimated-1rm-detail.png', 'G-07', 'Epley v1 for 1-30 reps (PRD 8.2)'),
    'I-01-strength': ('02/9-323__i-01-strength.png', 'I-01', ''),
    'I-01-body': ('02/9-323__i-01-strength.png', 'I-01', 'body view of I-01'),
    'I-02-log-body': ('09/42-670__i-02-log-body-metric-sheet.png', 'I-02', ''),
    'I-02a-offline': ('09/80-542__i-02a-body-draft-offline.png', 'I-02a', ''),
    'I-03-weight': ('09/42-942__i-03-weight-trend.png', 'I-03', ''),
    'I-04-measurement': ('09/42-1012__i-04-measurement-detail.png', 'I-04', ''),
    'I-05-photos': ('09/42-1073__i-05-progress-photos.png', 'I-05', 'two photos, newest first; usage from the server'),
    'I-05-photos-empty': ('09/42-1073__i-05-progress-photos.png', 'I-05', 'empty state'),
    'I-05-compare': ('09/42-1073__i-05-progress-photos.png', 'I-05', 'compare two dates'),
    'I-05-photos-offline': ('09/42-1073__i-05-progress-photos.png', 'I-05', 'offline: the list needs a connection (decoded images may sit in the platform image cache; see handoff)'),
    'I-06-fields': ('09/42-1097__i-06-measurement-fields-sheet.png', 'I-06', ''),
    'J-01-goals': ('09/42-1385__j-01-goals.png', 'J-01', 'no projected dates'),
    'J-02-strength-metric': ('09/42-1450__j-02-strength-goal-metric.png', 'J-02', ''),
    'J-02a-strength-target': ('09/80-420__j-02a-strength-goal-target.png', 'J-02a', ''),
    'J-03-goal-detail': ('09/42-1497__j-03-strength-goal-detail.png', 'J-03', ''),
    'J-03a-review': ('09/80-486__j-03a-goal-needs-baseline-review.png', 'J-03a', ''),
    'J-03b-no-measurement': ('09/80-514__j-03b-no-new-goal-measurement.png', 'J-03b', ''),
    'J-04-outcome': ('09/42-1524__j-04-goal-outcome.png', 'J-04', 'completion only on confirm'),
}
# The only Light frames in the Figma file; every other Light panel is checked against the Light tokens instead.
LIGHT_FRAMES = {'B-01-today': '02/11-420__b-01-light.png', 'B-01-today-offline': '02/11-420__b-01-light.png', 'I-01-strength': '02/11-641__i-01-light.png'}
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
        if name in LIGHT_FRAMES:
            panels[2] = ('Build, Light', fit(light))
            panels.append((f'Figma {code} (Light, archive export)', fit(FIGMA / LIGHT_FRAMES[name])))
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
