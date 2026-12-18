"""SC-2 evidence (box 5): put each capture beside its Figma frame. Run from the repository root:
    python3 -I docs/evidence/SC-2/tools/sheet.py
Writes docs/evidence/SC-2/sheets/<capture>.png: Figma Dark | Build Dark | Build Light.
The Figma frames are the archive exports in docs/figma-archive/png/ (exported 1 Dec 2026; the Figma subscription has ended).
The Figma file holds no Light frame of any C-xx, D-xx, E-xx or F-xx screen, so the Light build panel is checked against the Momentum Light
tokens instead (tools/light-token-check.py, light-token-check.txt) and is labelled so.
Figma frames are 412 x 915; captures are 1080 x 2400. Everything is scaled to the same height.
"""
from pathlib import Path
from PIL import Image, ImageDraw

BASE = Path('docs/evidence/SC-2')
FIGMA = Path('docs/figma-archive/png')
# capture name -> (figma frame file under docs/figma-archive/png, frame label, note)
PAIRS = {
    'C-01-train-hub': ('07/39-556__c-01-train-hub.png', 'C-01', ''),
    'C-02-programmes': ('07/39-671__c-02-programs.png', 'C-02', ''),
    'C-03-programme-detail': ('07/39-763__c-03-program-detail.png', 'C-03', ''),
    'C-04-programme-edit': ('07/39-839__c-04-program-create-edit.png', 'C-04', ''),
    'C-05-day-editor': ('07/39-964__c-05-plan-day-editor.png', 'C-05', ''),
    'C-07-prescription': ('07/39-1146__c-07-prescription-editor-sheet.png', 'C-07', ''),
    'C-08-schedule': ('07/39-1407__c-08-program-schedule.png', 'C-08', ''),
    'D-01-library': ('07/39-1624__d-01-exercise-library.png', 'D-01', ''),
    'D-02-exercise-detail': ('07/39-1719__d-02-exercise-detail.png', 'D-02', ''),
    'D-03-custom-exercise': ('07/39-1793__d-03-create-custom-exercise.png', 'D-03', ''),
    'E-01-start': ('08/41-78__e-01-confirm-workout-start.png', 'E-01', ''),
    'E-01a-counts-toward': ('08/79-512__e-01a-choose-planned-occurrence.png', 'E-01a', 'Missed, Today and Unscheduled choices'),
    'E-02-session-list': ('08/41-187__e-02-active-session-exercise-list.png', 'E-02', ''),
    'E-10-recovery': ('08/41-744__e-10-session-recovery.png', 'E-10', ''),
    'E-12-plates': ('08/41-759__e-12-plate-calculator-sheet.png', 'E-12', ''),
    'F-01-history': ('08/41-1028__f-01-history.png', 'F-01', ''),
    'F-03-session-detail': ('08/41-1267__f-03-session-detail.png', 'F-03', ''),
    'F-05-previous': ('08/41-1477__f-05-previous-occurrence.png', 'F-05', ''),
    'F-06-compare': ('08/41-1556__f-06-session-comparison.png', 'F-06', ''),
    'F-02-filters': ('08/41-1056__f-02-history-filters-sheet.png', 'F-02', ''),
    'F-04-edit-set': ('08/41-1372__f-04-edit-past-session.png', 'F-04', ''),
    'C-06-exercise-picker': ('07/39-989__c-06-exercise-picker-sheet.png', 'C-06', 'the picker is the full exercise library in choose mode'),
    'C-09-archive-confirm': ('07/39-1428__c-09-archive-duplicate-confirm.png', 'C-09', 'archive confirm; Duplicate has no confirm in the build'),
    'D-04-muscles': ('07/39-1814__d-04-muscle-mapping-sheet.png', 'D-04', ''),
    'E-05-add-exercise': ('08/41-212__e-05-add-swap-exercise-sheet.png', 'E-05', 'add opens the library in choose mode'),
    'E-06-set-details': ('08/41-370__e-06-advanced-set-editor-sheet.png', 'E-06', ''),
    'E-07-finish-notes': ('08/41-500__e-07-session-notes-sheet.png', 'E-07', ''),
    'E-09-discard': ('08/41-611__e-09-discard-session.png', 'E-09', ''),
    'E-13-supersets': ('08/41-958__e-13-supersets-in-the-logger.png', 'E-13', 'the session list with a superset'),
    'F-07-calendar': ('08/41-1719__f-07-training-calendar.png', 'F-07', ''),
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
