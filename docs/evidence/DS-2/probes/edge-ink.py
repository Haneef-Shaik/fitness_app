"""Edge-ink check for the DS-2 type specimen captures.

For every specimen sample (a tinted Text view), count text pixels (luminance more than 60 from the box tint) in the top two and bottom
two pixel rows of its bounds, on any capture where that edge is on screen. Glyphs inside their line
box leave those rows empty; ink there means a glyph reaches (and may be cut at) the box edge.
usage: python3 -I docs/evidence/DS-2/probes/edge-ink.py <capture dir> <prefix, e.g. dark-scale2.0>
"""
import glob
import re
import sys

from PIL import Image

# Specimen samples carry testIDs `specimen-<en|hi|figures>-<variant>`, and the one-word identity
# samples (attempt 3) `specimen-id-<en|hi|figures>-<variant>` (src/ui/TypeSpecimen.tsx).
NODE = re.compile(r'resource-id="specimen-((?:id-)?(?:en|hi|figures))-(\w+)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"')
TOP_LIMIT, BOTTOM_LIMIT = 140, 2260  # below the status bar, above the gesture bar, in px
EDGE_ROWS = 2


def lum(px):
    r, g, b = px[:3]
    return (r + g + b) / 3


def box_background(pixels, left, top, right, bottom):
    """The tint of the line box: its most common colour, sampled over the whole box (either theme)."""
    counts = {}
    for y in range(top, bottom, 3):
        for x in range(left, right, 3):
            counts[pixels[x, y]] = counts.get(pixels[x, y], 0) + 1
    return max(counts, key=counts.get)


def edges(left, top, right, bottom):
    return (('top', range(top, top + EDGE_ROWS), top >= TOP_LIMIT),
            ('bottom', range(bottom - EDGE_ROWS, bottom), bottom <= BOTTOM_LIMIT))


def main(folder, prefix):
    results = {}
    for xml in sorted(glob.glob(f'{folder}/{prefix}-p*.xml')):
        pixels = Image.open(xml[:-4] + '.png').convert('RGB').load()
        for script, variant, *box in NODE.findall(open(xml, encoding='utf-8').read()):
            left, top, right, bottom = map(int, box)
            if max(top, TOP_LIMIT) >= min(bottom, BOTTOM_LIMIT) - 3:
                continue  # off screen
            background = lum(box_background(pixels, left, max(top, TOP_LIMIT), right, min(bottom, BOTTOM_LIMIT)))
            for edge, rows, visible in edges(left, top, right, bottom):
                if visible:
                    count = sum(1 for y in rows for x in range(left, right) if abs(lum(pixels[x, y]) - background) > 60)
                    key = (variant, script, edge)
                    results[key] = max(results.get(key, 0), count)
    samples = {(v, s) for v, s, _ in results}
    both = {(v, s) for v, s in samples if (v, s, 'top') in results and (v, s, 'bottom') in results}
    inked = sorted((k, c) for k, c in results.items() if c)
    print(f'{prefix}: {len(samples)} samples seen, {len(both)} with both edges seen, '
          f'{len(results)} edges checked, {len(results) - len(inked)} with no ink')
    if samples - both:
        print('  only one edge seen:', sorted(samples - both))
    for (variant, script, edge), count in inked:
        print(f'  EDGE INK {variant} {script} {edge}: {count} px')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
