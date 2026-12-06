"""SC-5 evidence: put each capture beside its Figma frame. Run from the repository root:
    python3 -I docs/evidence/SC-5/tools/sheet.py
Writes docs/evidence/SC-5/sheets/<capture>.png: Figma Dark | Build Dark | Figma Light (only when figma/<code>-light.png exists) | Build Light.
The Figma file holds no Light frame of any A-xx screen (read-only probe, README.md; the owner accepted this on 6 Dec 2026), so the Light build panel is checked
against the Momentum Light tokens instead (tools/light-token-check.py, light-token-check.txt) and is labelled so.
Where the build's screen has no Figma frame of its own, the sheet says so and shows the build in both themes only.
Figma frames are 412 x 915; captures are 1080 x 2400. Everything is scaled to the same height.
"""
from pathlib import Path
from PIL import Image, ImageDraw

BASE = Path('docs/evidence/SC-5')
# capture name -> (figma frame code, note)
PAIRS = {
    'A-02-welcome': ('A-02', ''),
    'A-02-welcome-provider-account-exists': ('A-02', 'error state: no Figma frame draws it'),
    'A-03-signup': ('A-03', ''),
    'A-04-login': ('A-04', ''),
    'A-04-login-wrong-password': ('A-04', 'error state: no Figma frame draws it'),
    'A-05a-forgot-request': ('A-05a', ''),
    'A-05a-forgot-sent': ('A-05a', 'sent state'),
    'A-05b-new-password': ('A-05b', ''),
    'A-05b-new-password-filled': ('A-05b', 'filled state'),
    'A-06-verify-email': ('A-06', ''),
    'A-14-A-07a-eligibility-resumed': ('A-14', 'A-14 and A-07a are one screen in the build; the draft was restored after a kill'),
    'A-14-under-18-refused': ('A-14', 'Figma lets under-18 continue; the build refuses (PRD 5.2)'),
    'A-14-notices-declined': (None, 'no Figma frame for a declined-notices screen'),
    'A-07b-units': ('A-07b', ''),
    'A-07c-experience': (None, 'no Figma frame: the server contract has an experience step the design does not'),
    'A-07f-schedule': ('A-07f', ''),
    'A-07d-goal': ('A-07d', ''),
    'A-07e-body': ('A-07c', 'the build asks height and activity here (Figma A-07c is activity)'),
    'A-08-targets-manual': ('A-08', 'DEC-14 flag off: manual entry only, no estimate card'),
    'A-08-targets-estimates-flag-on-not-shipped': ('A-08', 'FLAG ON, NOT SHIPPED: the estimates variant of the build (DEC-14 review still open)'),
    'A-09-plan': ('A-09', 'no starter programmes yet'),
    'A-10-done': ('A-10', ''),
    'A-09-build-own-plan-lands': (None, 'where Build my own plan goes'),
}
H = 1200
LABEL = 60


def fit(path):
    image = Image.open(path).convert('RGB')
    return image.resize((round(image.width * H / image.height), H))


def main():
    out = BASE / 'sheets'
    out.mkdir(exist_ok=True)
    for name, (code, note) in PAIRS.items():
        dark, light = BASE / 'captures/dark' / f'{name}.png', BASE / 'captures/light' / f'{name}.png'
        if not dark.exists() or not light.exists():
            print(f'missing capture: {name}')
            continue
        panels = []
        if code:
            panels.append((f'Figma {code} (Dark)', fit(BASE / 'figma' / f'{code}-dark.png')))
        panels.append(('Build, Dark', fit(dark)))
        light_frame = BASE / 'figma' / f'{code}-light.png' if code else None
        if light_frame and light_frame.exists():
            panels.append((f'Figma {code} (Light)', fit(light_frame)))
        panels.append(('Build, Light (checked against Light tokens)' if code and not (light_frame and light_frame.exists()) else 'Build, Light', fit(light)))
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
