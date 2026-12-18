"""AP-1 evidence (copied from docs/evidence/SC-5/tools/light-token-check.py): check the Light captures against the Momentum Light tokens. Run from the repository root:
    python3 -I docs/evidence/AP-1/tools/light-token-check.py > docs/evidence/AP-1/light-token-check.txt

What it does, in two parts:
 1. Token chain: every Light token in the repo's palette (apps/mobile/src/theme/themes/momentum.json, the DS-1 token source) is compared
    with the Light value read from Figma (docs/evidence/SC-5/figma/light-tokens.md, a read-only extraction of the Momentum colour
    variables). They must be equal.
 2. Pixels: for each Light capture, for each surface the screen draws (background, input or card fill, tonal button, lime button, accent
    meter or toggle, heading text, error text, outlines), find the exact RGB colour in the capture that is nearest the expected token
    and report the expected token and hex, the sampled hex, the largest per-channel delta, and how many pixels carry it. A surface
    passes when a colour within TOLERANCE of the token covers at least MIN_PIXELS pixels. The page background is also sampled at fixed
    points in the margins.

Limits, stated plainly: this proves that the colour of each listed role is rendered on that screen, to within the tolerance. It does not
prove that a particular widget uses a particular role (the roles per screen below are what the screen is seen to draw). Translucent tints
are listed as "other colours" and are not checked against a token. Figma is not touched: part 1 reads a saved file.
"""
import json
import re
import sys
from collections import Counter
from pathlib import Path
from PIL import Image

ROOT = Path('docs/evidence/AP-1')
FIGMA_LIGHT = Path('docs/evidence/SC-5/figma/light-tokens.md')  # SC-5's read-only extraction of the Momentum Light variables
PALETTE = json.loads(Path('apps/mobile/src/theme/themes/momentum.json').read_text())['colors']['light']
CAPTURES = sys.argv[1] if len(sys.argv) > 1 else 'light'  # 'dark' is the negative control: Dark captures against Light tokens must FAIL
TOLERANCE = 2      # largest per-channel difference in 0..255 that still counts as the token
SEARCH = 12        # nearest-colour search radius when looking for the sampled colour
MIN_PIXELS = 300   # a surface must cover at least this many pixels (of 2,592,000)
MARGIN_POINTS = [(10, 300), (10, 1200), (10, 2100), (1069, 1200), (1069, 2100)]
FIGMA_NAMES = {'data/train, data/fuel, data/gold': ['dataTrain', 'dataFuel', 'dataGold'], 'data/streak': ['dataStreak'],
               'data/streakContainer': ['dataStreakContainer'], 'data/goldContainer': ['dataGoldContainer'],
               'data/onGoldContainer': ['onDataGoldContainer'], 'coach/ink': ['coachInk'], 'coach/container': ['coachContainer'],
               'coach/onContainer': ['onCoachContainer'], 'coach/outline': ['coachOutline'], 'gym/brand': ['gymBrand']}

# What each Light capture is seen to draw: (surface label, token role)
LIME = ('lime button', 'primaryContainer')
BG = ('page background', 'surface')
HEAD = ('heading text', 'onSurface')
FIELD = ('input or card fill', 'surfaceHigh')
EDGE = ('outline', 'outline')
SUB = ('secondary text', 'onSurfaceVariant')
TONAL = ('tonal button', 'secondaryContainer')
METER = ('progress meter or toggle', 'primary')
ERROR = ('error text', 'error')
ON_LIME = ('text on lime', 'onPrimaryContainer')
COMMON = [BG, HEAD]
DIALOG = ('dialog fill (the page behind is under the scrim)', 'surfaceHigh')
SHEET = ('sheet or dialog fill (the page behind is under the scrim)', 'surfaceContainer')
SCREENS = {
    'C-01-train-hub': COMMON,
    'C-02-programmes': COMMON,
    'C-03-programme-detail': COMMON,
    'C-04-programme-edit': COMMON,
    'C-05-day-editor': COMMON,
    'C-07-prescription': [('sheet fill (the page behind is under the scrim)', 'surfaceContainer'), HEAD],
    'C-08-schedule': COMMON,
    'D-01-library': COMMON,
    'D-02-exercise-detail': COMMON,
    'D-03-custom-exercise': COMMON,
    'E-01-start': COMMON,
    'E-01a-counts-toward': COMMON + [LIME],
    'E-02-session-list': [('sheet fill (the page behind is under the scrim)', 'surfaceContainer'), HEAD],
    'E-10-recovery': COMMON + [LIME] + [ON_LIME],
    'E-10-recovery-after-kill': COMMON + [LIME] + [ON_LIME],
    'E-12-plates': COMMON,
    'F-01-history': COMMON,
    'F-03-session-detail': COMMON,
    'F-03-session-detail-late': COMMON,
    'F-05-previous': COMMON,
    'F-06-compare': COMMON,
    'F-02-filters': [SHEET, HEAD],
    'F-04-edit-set': COMMON,
    'C-06-exercise-picker': COMMON,
    'C-09-archive-confirm': [DIALOG, HEAD],
    'D-04-muscles': [SHEET, HEAD],
    'E-05-add-exercise': COMMON,
    'E-06-set-details': [SHEET, HEAD],
    'E-07-finish-notes': [SHEET, HEAD],
    'E-09-discard': [DIALOG, HEAD],
    'E-13-supersets': [SHEET, HEAD],
    'F-07-calendar': COMMON,
}


def hexof(rgb):
    return '#%02X%02X%02X' % rgb


def rgbof(text):
    return tuple(int(text[i:i + 2], 16) for i in (1, 3, 5))


def delta(a, b):
    return max(abs(x - y) for x, y in zip(a, b))


def token_chain():
    """Part 1: repo palette (Light) against the Figma Light column saved in light-tokens.md."""
    rows = {}
    for line in FIGMA_LIGHT.read_text().splitlines():
        cells = [c.strip() for c in line.strip().strip('|').split('|')]
        if len(cells) == 3 and cells[2].startswith('#'):
            name = re.sub(r'\s*\(.*\)$', '', cells[0])
            for role in FIGMA_NAMES.get(name, [name]):
                rows[role] = cells[2]
    print('PART 1  Light tokens: repo palette (momentum.json) against Figma Light variables (figma/light-tokens.md)')
    bad = 0
    figma_only = 0
    for role, figma in rows.items():
        if role not in PALETTE:
            print(f'  FIGMA ONLY  {role}  figma {figma.upper()}  (a Figma variable the app has no role for; not a mismatch)')
            figma_only += 1
            continue
        ok = PALETTE[role].upper() == figma.upper()
        bad += 0 if ok else 1
        print(f'  {"PASS" if ok else "FAIL"}  {role:22s} repo {PALETTE[role].upper()}  figma {figma.upper()}')
    print(f'  compared {len(rows) - figma_only} Light tokens present in both, {bad} differ; {figma_only} Figma-only variables not in the repo palette')
    return bad


def nearest(counts, expected):
    """The colour in the capture closest to the token (among colours covering at least MIN_PIXELS), ties to the most pixels."""
    best = None
    for colour, n in counts.items():
        d = delta(colour, expected)
        if d <= SEARCH and n >= MIN_PIXELS and (best is None or (d, -n) < (best[2], -best[1])):
            best = (colour, n, d)
    return None if best is None else best[:2]


def pixels():
    print('\nPART 2  Light captures against the Light tokens (tolerance %d per channel, at least %d pixels)' % (TOLERANCE, MIN_PIXELS))
    print('  columns: screen | surface | token | expected | sampled | delta | pixels | result')
    failures = []
    others = {}
    for name, surfaces in SCREENS.items():
        path = ROOT / 'captures' / CAPTURES / f'{name}.png'
        if not path.exists():
            failures.append(f'{name}: capture missing')
            print(f'  {name} | capture missing | FAIL')
            continue
        image = Image.open(path).convert('RGB')
        counts = Counter(image.get_flattened_data() if hasattr(image, 'get_flattened_data') else image.getdata())
        for label, role in surfaces:
            expected = rgbof(PALETTE[role])
            if (label, role) == BG:
                points = [image.getpixel(p) for p in MARGIN_POINTS]
                off = [hexof(p) for p in points if delta(p, expected) > TOLERANCE]
                n = counts.get(expected, 0)
                ok = not off and n >= MIN_PIXELS
                print(f'  {name} | {label} (5 margin points) | {role} | {hexof(expected)} | {hexof(points[0])} | {max(delta(p, expected) for p in points)} | {n} | {"PASS" if ok else "FAIL"}')
                if not ok:
                    failures.append(f'{name}: {label} {off}')
                continue
            found = nearest(counts, expected)
            if found is None:
                print(f'  {name} | {label} | {role} | {hexof(expected)} | none within {SEARCH} | - | 0 | FAIL')
                failures.append(f'{name}: {label} ({role} {hexof(expected)}) not drawn')
                continue
            sampled, n = found
            d = delta(sampled, expected)
            ok = d <= TOLERANCE and n >= MIN_PIXELS
            print(f'  {name} | {label} | {role} | {hexof(expected)} | {hexof(sampled)} | {d} | {n} | {"PASS" if ok else "FAIL"}')
            if not ok:
                failures.append(f'{name}: {label} ({role} {hexof(expected)}) sampled {hexof(sampled)} delta {d} pixels {n}')
        known = {rgbof(v) for v in PALETTE.values()}
        for colour, n in counts.most_common(14):
            if n >= 2000 and not any(delta(colour, k) <= TOLERANCE for k in known):
                others.setdefault(hexof(colour), []).append(f'{name} ({n})')
    print('\nOther colours covering 2,000 pixels or more that match no Light token (translucent tints, system bars, anti-aliasing); informational, not checked:')
    for colour, where in sorted(others.items()):
        print(f'  {colour}: {len(where)} captures, for example {where[0]}')
    return failures


def main():
    bad = token_chain()
    failures = pixels()
    print('\nSUMMARY  token chain differences: %d; pixel checks failed: %d' % (bad, len(failures)))
    for f in failures:
        print('  FINDING', f)
    sys.exit(1 if (bad or failures) else 0)


main()
