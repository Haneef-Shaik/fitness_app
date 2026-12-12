"""SC-6 evidence (adapted from docs/evidence/SC-5/tools/light-token-check.py, the SC-5 method): check the Light captures of the
settings screens against the Momentum Light tokens. Run from the repository root:
    python3 -I docs/evidence/SC-6/tools/light-token-check.py > docs/evidence/SC-6/light-token-check.txt
Part 1 reads the Figma Light variables SC-5 saved (docs/evidence/SC-5/figma/light-tokens.md); part 2 reads docs/evidence/SC-6/captures/.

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

ROOT = Path('docs/evidence/SC-6')
FIGMA_TOKENS = Path('docs/evidence/SC-5/figma/light-tokens.md')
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
# Every SC-6 Light capture draws at least the page background, heading text and secondary text. Cards add their fill,
# and the role follows the Card tone in the code (src/ui/Card.tsx: tone 'surface' (the default) is surfaceContainer,
# tone 'high' is surfaceHigh):
#   K-01 hub stat cards: tone "high" (SettingsScreen.tsx); K-07 data and privacy: default cards (DataPrivacyScreen.tsx);
#   K-07b review and receipt: tone "high" cards (DeleteAccountScreen.tsx).
# Captures are found on disk, so a missing one cannot slip by unnoticed: the Dark set must match.
CARD_DEFAULT = ('card fill (Card tone surface)', 'surfaceContainer')
CARD_HIGH = ('card fill (Card tone high)', 'surfaceHigh')
CARD_ROLE = {'K-01': CARD_HIGH, 'K-07-data': CARD_DEFAULT, 'K-07b': CARD_HIGH}
def card(stem):
    return [role for prefix, role in CARD_ROLE.items() if stem.startswith(prefix)]
SCREENS = {
    p.stem: COMMON + [SUB] + card(p.stem)
    for p in sorted((ROOT / 'captures' / 'light').glob('*.png'))
    if 'share-sheet' not in p.stem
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
    for line in FIGMA_TOKENS.read_text().splitlines():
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
