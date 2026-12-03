"""Font identity check for the DS-2 type specimen captures (verifier finding, attempt 2).

A face Android substitutes for a bundled one (a system bold, the system Devanagari face) sets the
same words at a different width. For every one-line specimen sample fully on screen, this compares
the width of its ink with the ink width the bundled face gives the same text at the rendered size:
HarfBuzz shapes the text with the bundled .ttf (so Devanagari conjuncts and marks are shaped as
Android shapes them), and the glyph extents give the first and last inked x.

Which face: the step's token weight (apps/mobile/src/theme/tokens.ts), the nearest bundled weight
for Hindi, and the role (`specimen-en-*`/`specimen-id-en-*` words, `-hi-` Devanagari, `-figures-`
figures). The rendered size comes from the step's capture label (`specimen-label-<step>`).
A sample passes when the widths differ by at most max(4 px, 2.5%). The run fails when any sample
fails, when nothing was checked, or when any identity sample (`specimen-id-*`) seen in the dump was
never checked on one line and fully on screen.

Limit: Android's system Devanagari face is also Noto Sans Devanagari, so a Hindi sample passes in
either face. Hindi counts are reported apart: width-consistent, not identity-proven.

usage (needs uharfbuzz and Pillow, e.g. in a venv):
  python -I docs/evidence/DS-2/probes/font-identity.py <repo root> <capture dir> <prefix, e.g. dark-scale2.0> [subset]
Exit 1 as above. `subset` (a handful of committed pages, not a full run) drops the identity-coverage rule.
"""
import glob
import re
import sys
import xml.etree.ElementTree as ET

import uharfbuzz as hb
from PIL import Image

DENSITY = 2.625  # px per dp on the capture device (420 dpi)
TOP_LIMIT, BOTTOM_LIMIT = 140, 2260  # below the status bar, above the gesture bar, in px
INK = 60  # luminance difference from the box tint that counts as text
TOLERANCE_PX, TOLERANCE_SHARE = 4, 0.025
SAMPLE = re.compile(r'^specimen-(?:id-)?(en|hi|figures)-(\w+)$')
BOUNDS = re.compile(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]')
TOKEN = re.compile(r"(\w+): \{ fontSize: \d+, lineHeight: \d+, fontWeight: '(\d+)', role: '(\w+)' \}")
PACKAGES = {
    'GoogleSansFlex': 'google-sans-flex',
    'RobotoCondensed': 'roboto-condensed',
    'NotoSansDevanagari': 'noto-sans-devanagari',
}


def font_files(tokens_source):
    """fontFiles from tokens.ts: role -> {weight: family}."""
    block = tokens_source[tokens_source.index('export const fontFiles'):]
    block = block[:block.index('} as const')]
    files = {}
    for role, body in re.findall(r"(words|figures|devanagari): \{([^}]*)\}", block):
        files[role] = dict(re.findall(r"'(\d+)': '(\w+)'", body))
    return files


def family_for(files, weights, script, variant):
    weight, role = weights[variant]
    face_role = 'figures' if role == 'figures' else ('devanagari' if script == 'hi' else 'words')
    available = files[face_role]
    nearest = min(sorted(available, reverse=True), key=lambda w: abs(int(w) - int(weight)))
    return available[nearest]


class Face:
    def __init__(self, path):
        blob = hb.Blob.from_file_path(path)
        self.face = hb.Face(blob)
        self.font = hb.Font(self.face)
        self.upem = self.face.upem

    def ink_width(self, text, size_px):
        buf = hb.Buffer()
        buf.add_str(text)
        buf.guess_segment_properties()
        hb.shape(self.font, buf)
        pen, left, right = 0, None, None
        for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
            extents = self.font.get_glyph_extents(info.codepoint)
            if extents and extents.width:
                x0 = pen + pos.x_offset + extents.x_bearing
                x1 = x0 + extents.width
                left = x0 if left is None else min(left, x0)
                right = x1 if right is None else max(right, x1)
            pen += pos.x_advance
        return (right - left) * size_px / self.upem


def lum(px):
    return sum(px[:3]) / 3


def measured_ink_width(pixels, left, top, right, bottom):
    counts = {}
    for y in range(top, bottom, 3):
        for x in range(left, right, 3):
            counts[pixels[x, y]] = counts.get(pixels[x, y], 0) + 1
    tint = lum(max(counts, key=counts.get))
    columns = [x for x in range(left, right)
               if any(abs(lum(pixels[x, y]) - tint) > INK for y in range(top, bottom))]
    return columns[-1] - columns[0] + 1 if columns else 0


def labels(pages):
    """step -> {script: (size, line height)} from the capture labels, in dp."""
    found = {}
    for page in pages:
        for node in ET.parse(page).iter('node'):
            rid = node.get('resource-id', '')
            if rid.startswith('specimen-label-'):
                step = rid[len('specimen-label-'):]
                pairs = re.findall(r'([\d.]+)/([\d.]+)', node.get('text', ''))
                text = node.get('text', '')
                if ' en ' in text and len(pairs) == 2:
                    found[step] = {'en': pairs[0], 'hi': pairs[1]}
                elif pairs:
                    found[step] = {'figures': pairs[0]}
    return {step: {k: (float(a), float(b)) for k, (a, b) in v.items()} for step, v in found.items()}


def main(root, folder, prefix, subset=False):
    tokens = open(f'{root}/apps/mobile/src/theme/tokens.ts', encoding='utf-8').read()
    files = font_files(tokens)
    weights = {name: (weight, role) for name, weight, role in TOKEN.findall(tokens)}
    pages = sorted(glob.glob(f'{folder}/{prefix}-p*.xml'))
    sizes = labels(pages)
    faces, results, identity_seen = {}, {}, set()
    for page in pages:
        pixels = Image.open(page[:-4] + '.png').convert('RGB').load()
        for node in ET.parse(page).iter('node'):
            match = SAMPLE.match(node.get('resource-id', ''))
            if not match:
                continue
            script, variant = match.groups()
            if node.get('resource-id').startswith('specimen-id-'):
                identity_seen.add(node.get('resource-id'))
            left, top, right, bottom = map(int, BOUNDS.match(node.get('bounds')).groups())
            if top < TOP_LIMIT or bottom > BOTTOM_LIMIT or variant not in sizes:
                continue  # not fully on screen, or its label was never captured
            size_dp, line_dp = sizes[variant]['en' if script == 'figures' and 'en' in sizes[variant] else script]
            if abs((bottom - top) - line_dp * DENSITY) > 3:
                continue  # wrapped: the first line's text is not known
            family = family_for(files, weights, script, variant)
            if family not in faces:
                package = PACKAGES[family.split('_')[0]]
                faces[family] = Face(f"{root}/node_modules/@expo-google-fonts/{package}/{family.split('_')[1]}/{family}.ttf")
            expected = faces[family].ink_width(node.get('text', ''), size_dp * DENSITY)
            measured = measured_ink_width(pixels, left, top, right, bottom)
            key = (node.get('resource-id'), family)
            results[key] = (expected, measured)
    failed, counts = [], {'latin and figures': [0, 0], 'hindi (width-consistent only)': [0, 0]}
    for (rid, family), (expected, measured) in sorted(results.items()):
        ok = abs(measured - expected) <= max(TOLERANCE_PX, TOLERANCE_SHARE * expected)
        group = counts['hindi (width-consistent only)' if '-hi-' in rid else 'latin and figures']
        group[0] += 1
        group[1] += ok
        if not ok:
            failed.append(rid)
        print(f'  {"ok  " if ok else "FAIL"} {rid:38} {family:30} bundled {expected:7.1f} px, rendered {measured:5d} px')
    unchecked = sorted(identity_seen - {rid for rid, _ in results})
    print(f'{prefix}: {len(results)} one-line samples checked, {len(results) - len(failed)} at the bundled width, {len(failed)} not; '
          + '; '.join(f'{name} {ok}/{n}' for name, (n, ok) in counts.items()))
    if unchecked:
        print('  identity samples never checked:', unchecked)
    if not results:
        print('  nothing was checked')
    return 1 if failed or (unchecked and not subset) or not results else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1], sys.argv[2], sys.argv[3], subset=sys.argv[4:] == ['subset']))
