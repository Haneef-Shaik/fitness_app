"""FitLog brand art: the mark and every app icon variant (DS-6).

Everything is drawn from numbers: the Momentum theme tokens, the Momentum Cookie 12 polygon and a hand-built
"F". Nothing is downloaded and no image is an input to the icons (store_art.py also reads four existing captures), so the same code on the same Pillow and FreeType gives the
same bytes (see generate_brand_assets.py --check).

Direction (docs/22): volt lime on the near-black ground, one loud shape. The mark is a lime Cookie 12 badge, the
shape family the app uses for its badges and stickers, with a dark, slightly tilted "F" and a log dot. Violet is
the coach's colour and is never used here; there is no green "success" tint, only the one accent.
"""

import functools
import json
import math
import re
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

MOBILE = Path(__file__).resolve().parents[2]
THEME = json.loads((MOBILE / "src/theme/themes/momentum.json").read_text())
DARK = THEME["colors"]["dark"]
LIGHT = THEME["colors"]["light"]

LIME = DARK["primary"]  # volt lime, the one accent
GROUND = DARK["surface"]  # the near-black ground
RING = DARK["surfaceHigh"]  # a quiet step above the ground, for the rings
RING_RADII = (0.36, 0.43, 0.51, 0.60, 0.70, 0.82)  # ring radii, as a fraction of the canvas
SS = 4  # supersampling factor for every drawn shape
SIZE = 1024  # master canvas for icons (Android adaptive canvas: 108 dp)
SAFE_RADIUS = SIZE * (33 / 108)  # Android adaptive safe zone: a 66 dp circle on the 108 dp canvas

# The "F" and its log dot in Cookie-radius units, centred on (0, 0), before scale and tilt.
F_SCALE = 1.22
F_TILT_DEG = -7.0
F_RECTS = (  # x0, y0, x1, y1, corner radius
    (-0.28, -0.40, -0.04, 0.40, 0.11),  # stem
    (-0.28, -0.40, 0.34, -0.16, 0.11),  # top arm
    (-0.28, -0.08, 0.20, 0.14, 0.11),  # middle arm
)
F_DOT = (0.215, 0.285, 0.12)  # cx, cy, r


def rgb(hex_colour, alpha=255):
    h = hex_colour.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), alpha)


def mix(a, b, t):
    ra, rb_ = rgb(a), rgb(b)
    return "#%02X%02X%02X" % tuple(round(ra[i] + (rb_[i] - ra[i]) * t) for i in range(3))


@functools.cache
def cookie_points():
    """The Momentum Cookie 12 outline, from the app's own SVG, as unit-radius points centred on (0, 0).

    Fails loudly if the SVG is re-exported with another viewBox or with curves: the shape would change silently."""
    svg = (MOBILE / "assets/momentum/imgCookie12.svg").read_text()
    if 'viewBox="0 0 280 280"' not in svg:
        raise SystemExit("imgCookie12.svg: expected viewBox 0 0 280 280")
    path = re.search(r' d="([^"]+)"', svg).group(1)
    if set(re.findall(r"[A-Za-z]", path)) - set("MLZ"):
        raise SystemExit("imgCookie12.svg: expected a polyline path (M, L, Z only)")
    pts = [tuple(map(float, p.split())) for p in re.findall(r"[ML]([\d. -]+)", path)]
    return [((x - 140) / 140, (y - 140) / 140) for x, y in pts]


def rounded_rect(x0, y0, x1, y1, r, steps=12):
    pts = []
    for cx, cy, a0 in ((x1 - r, y0 + r, -90), (x1 - r, y1 - r, 0), (x0 + r, y1 - r, 90), (x0 + r, y0 + r, 180)):
        for i in range(steps + 1):
            a = math.radians(a0 + 90 * i / steps)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def circle(cx, cy, r, steps=96):
    return [(cx + r * math.cos(2 * math.pi * i / steps), cy + r * math.sin(2 * math.pi * i / steps)) for i in range(steps)]


def f_shapes():
    """The F as polygons (stem, two arms, dot) in unit space, scaled, centred optically and tilted."""
    shapes = [rounded_rect(*r) for r in F_RECTS] + [circle(F_DOT[0], F_DOT[1], F_DOT[2])]
    ang = math.radians(F_TILT_DEG)
    out = []
    for poly in shapes:
        out.append(
            [
                (
                    F_SCALE * ((x - 0.03) * math.cos(ang) - y * math.sin(ang)),
                    F_SCALE * ((x - 0.03) * math.sin(ang) + y * math.cos(ang)),
                )
                for x, y in poly
            ]
        )
    return out


class Scene:
    """A square RGBA canvas. Shapes are drawn at SS x size and averaged down, so edges are smooth."""

    def __init__(self, size, background=None):
        self.size = size
        self.big = Image.new("RGBA", (size * SS, size * SS), rgb(background) if background else (0, 0, 0, 0))

    def poly(self, points, fill, cx, cy, radius):
        pts = [((cx + x * radius) * SS, (cy + y * radius) * SS) for x, y in points]
        ImageDraw.Draw(self.big).polygon(pts, fill=rgb(fill) if isinstance(fill, str) else fill)

    def ring(self, cx, cy, r, width, fill):
        d = ImageDraw.Draw(self.big)
        box = [(cx - r) * SS, (cy - r) * SS, (cx + r) * SS, (cy + r) * SS]
        d.ellipse(box, outline=rgb(fill), width=round(width * SS))

    def paste_glow(self, cx, cy, r, colour, strength):
        """A soft lime glow: a blurred disc over the background."""
        glow = Image.new("RGBA", self.big.size, (0, 0, 0, 0))
        ImageDraw.Draw(glow).ellipse(
            [(cx - r) * SS, (cy - r) * SS, (cx + r) * SS, (cy + r) * SS], fill=rgb(colour, round(255 * strength))
        )
        glow = glow.filter(ImageFilter.GaussianBlur(r * SS * 0.55))
        self.big = Image.alpha_composite(self.big, glow)

    def finish(self):
        return self.big.resize((self.size, self.size), Image.LANCZOS)


def draw_mark(scene, cx, cy, radius, cookie, glyph, rim=None, rim_scale=1.0, cut_glyph=False):
    """The mark: optional rim cookie, the Cookie 12 badge and the F. `cut_glyph` punches the F out (alpha 0)."""
    cookie_pts = cookie_points()
    if rim:
        scene.poly(cookie_pts, rim, cx, cy, radius * rim_scale)
    if cut_glyph:
        scene.poly(cookie_pts, cookie, cx, cy, radius)
        layer = Scene(scene.size)
        for shape in f_shapes():
            layer.poly(shape, (255, 255, 255, 255), cx, cy, radius)
        mask = layer.big.getchannel("A")
        keep = Image.eval(mask, lambda v: 255 - v)
        alpha = scene.big.getchannel("A")
        scene.big.putalpha(Image.composite(alpha, Image.new("L", alpha.size, 0), keep))
        return
    scene.poly(cookie_pts, cookie, cx, cy, radius)
    for shape in f_shapes():
        scene.poly(shape, glyph, cx, cy, radius)


def rings_background(size, glow=True):
    """The near-black ground with quiet concentric rings, like ripples from a set, and a faint lime glow."""
    s = Scene(size, GROUND)
    c = size / 2
    for i, radius in enumerate(RING_RADII):
        s.ring(c, c, size * radius, size * 0.006, mix(GROUND, LIME, 0.16 - i * 0.02))
    s.paste_glow(c, c, size * 0.30, LIME, 0.16)
    return s


def icon_dark():
    """Primary icon (1024, opaque): lime Cookie 12 and dark F on the ringed near-black ground."""
    s = rings_background(SIZE)
    draw_mark(s, SIZE / 2, SIZE / 2, SIZE * 0.385, LIME, GROUND)
    return s.finish().convert("RGB")


def icon_light():
    """iOS light icon (1024, opaque): a lime ground, a near-black badge and a lime F."""
    s = Scene(SIZE, LIME)
    c = SIZE / 2
    for i, radius in enumerate(RING_RADII):
        s.ring(c, c, SIZE * radius, SIZE * 0.006, mix(LIME, GROUND, 0.20 - i * 0.025))
    draw_mark(s, c, c, SIZE * 0.385, GROUND, LIME)
    return s.finish().convert("RGB")


def icon_tinted():
    """iOS tinted icon: greyscale only, because the system applies the tint to the luminance."""
    s = Scene(SIZE, "#000000")
    draw_mark(s, SIZE / 2, SIZE / 2, SIZE * 0.385, "#FFFFFF", "#000000")
    return s.finish().convert("L").convert("RGB")


def adaptive_background():
    return rings_background(SIZE).finish().convert("RGB")


def adaptive_foreground():
    """Android adaptive foreground (1024, transparent): the badge sits inside the 66 dp safe circle."""
    s = Scene(SIZE)
    draw_mark(s, SIZE / 2, SIZE / 2, SAFE_RADIUS * 0.98, LIME, GROUND)
    return s.finish()


def adaptive_monochrome():
    """Android 13+ themed icon: one colour with alpha; the system recolours it. The F is a hole."""
    s = Scene(SIZE)
    draw_mark(s, SIZE / 2, SIZE / 2, SAFE_RADIUS * 0.98, "#000000", None, cut_glyph=True)
    return s.finish()


def notification_icon(size=96):
    """Android status-bar icon: white with alpha only, as the platform requires. The F is a hole."""
    s = Scene(size)
    draw_mark(s, size / 2, size / 2, size * 0.47, "#FFFFFF", None, cut_glyph=True)
    return s.finish()


def splash_mark():
    """The splash badge (1024, transparent): a near-black rim, a lime Cookie 12 and a dark F.

    One image serves both schemes (app.config: dark.image == image): on the near-black ground the rim melts away and
    the lime badge shows; on the light ground the rim gives the lime an edge, so lime is never left bare on light.
    The rim is 66.3% of the canvas wide and the lime badge 62%, both inside the 66.7% circle that Android 12 crops the
    splash icon to (two thirds of the 288 dp canvas), so the crop leaves the badge whole.
    """
    s = Scene(SIZE)
    draw_mark(s, SIZE / 2, SIZE / 2, SIZE * 0.31, LIME, GROUND, rim=GROUND, rim_scale=1.07)
    return s.finish()


def favicon(size=48):
    s = Scene(size)
    draw_mark(s, size / 2, size / 2, size * 0.48, LIME, GROUND)
    return s.finish()
