"""Store art for FitLog (DS-6): the Play hi-res icon, the Play feature graphic, phone screenshots and the owner's
contact sheet.

The phone screenshots are real Android captures of the release build with the demo account
(docs/evidence/store-listing/captures). Each is cropped below the status bar (so no device-specific status icons ship)
and shown as a plain rounded panel: Google Play asks for no device frames, and for the caption to take at most a fifth
of the picture. Captions are store copy (docs/release/STORE-LISTING.md); they are not app strings.
"""

import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

import brand_art as art
from brand_art import GROUND, LIGHT, LIME, MOBILE, Scene, draw_mark, mix, rgb

REPO = MOBILE.parents[1]
FONT = REPO / "node_modules/@expo-google-fonts/google-sans-flex"
ON_SURFACE = art.DARK["onSurface"]
ON_SURFACE_VARIANT = art.DARK["onSurfaceVariant"]

STATUS_BAR_PX = 110  # of a 1080 x 2400 capture: the clock and device-specific status icons

CAPTURES = "docs/evidence/store-listing/captures"
# (source capture, headline) for the Play phone screenshots, in store order.
SCREENSHOTS = (
    (f"{CAPTURES}/rest.png", "Log every set."),
    (f"{CAPTURES}/record.png", "See new bests."),
    (f"{CAPTURES}/lift.png", "Follow each lift."),
    (f"{CAPTURES}/food.png", "Track your food."),
    (f"{CAPTURES}/train.png", "Train to a plan."),
    (f"{CAPTURES}/progress.png", "Check your week."),
)
HEADLINE_BAND = 300  # px of the 1920 above the capture: under Google's fifth for the caption
TAGLINE = "Log every rep. Earn every record."


def font(weight, size):
    name = {900: "900Black", 700: "700Bold", 500: "500Medium"}[weight]
    return ImageFont.truetype(str(FONT / name / f"GoogleSansFlex_{name}.ttf"), size)


def rounded_mask(size, radius):
    m = Image.new("L", (size[0] * 4, size[1] * 4), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, size[0] * 4 - 1, size[1] * 4 - 1], radius * 4, fill=255)
    return m.resize(size, Image.LANCZOS)


def play_icon():
    """512 x 512, 32-bit PNG, full square (Play applies its own mask)."""
    return art.icon_dark().resize((512, 512), Image.LANCZOS).convert("RGBA")


def rings_canvas(size, centre, base, ring, count=7, step=140, first=300):
    img = Image.new("RGBA", (size[0] * 2, size[1] * 2), rgb(base))
    d = ImageDraw.Draw(img)
    for i in range(count):
        r = (first + i * step) * 2
        c = (centre[0] * 2, centre[1] * 2)
        d.ellipse([c[0] - r, c[1] - r, c[0] + r, c[1] + r], outline=rgb(mix(base, ring, 0.9 - i * 0.1)), width=3)
    return img.resize(size, Image.LANCZOS)


def panel(capture, width, visible_height):
    """The capture as a rounded panel, `width` wide, no device frame; `visible_height` rows are shown."""
    shot = Image.open(REPO / capture).convert("RGB")
    shot = shot.crop((0, STATUS_BAR_PX, shot.width, shot.height))
    shot = shot.resize((width, round(shot.height * width / shot.width)), Image.LANCZOS).convert("RGBA")
    shot.putalpha(rounded_mask(shot.size, round(width * 0.05)))
    return shot.crop((0, 0, width, min(visible_height, shot.height)))


def screenshot_frame(index):
    """A 1080 x 1920 Play phone screenshot: headline, then the capture running off the bottom."""
    capture, headline = SCREENSHOTS[index]
    on_lime = index % 2 == 0
    base = LIME if on_lime else GROUND
    img = rings_canvas((1080, 1920), (540, 1250), base, GROUND if on_lime else LIME, first=420, step=130)
    d = ImageDraw.Draw(img)
    d.text((540, HEADLINE_BAND / 2 + 8), headline, font=font(900, 108), fill=rgb(GROUND if on_lime else ON_SURFACE), anchor="mm")
    width = 960
    img.alpha_composite(panel(capture, width, 1920 - HEADLINE_BAND), ((1080 - width) // 2, HEADLINE_BAND))
    return img.convert("RGB")


def feature_graphic():
    """1024 x 500, no alpha: wordmark and tagline, and the badge on its rings."""
    img = rings_canvas((1024, 500), (784, 250), GROUND, LIME, count=2, first=212, step=46)
    d = ImageDraw.Draw(img)
    wm = font(900, 124)
    d.text((56, 130), "Fit", font=wm, fill=rgb(ON_SURFACE))
    fit_w = d.textlength("Fit", font=wm)
    d.text((56 + fit_w, 130), "Log", font=wm, fill=rgb(LIME))
    d.text((60, 300), TAGLINE, font=font(500, 28), fill=rgb(ON_SURFACE_VARIANT))
    badge = Scene(1024)
    draw_mark(badge, 784, 250, 176, LIME, GROUND)
    img.alpha_composite(badge.finish())
    return img.convert("RGB")


# ---- the contact sheet -------------------------------------------------------------------------------------


def squircle_mask(size):
    n = 4.0
    pts = []
    for i in range(720):
        t = 2 * math.pi * i / 720
        c, s = math.cos(t), math.sin(t)
        x = math.copysign(abs(c) ** (2 / n), c)
        y = math.copysign(abs(s) ** (2 / n), s)
        pts.append(((x + 1) / 2 * size * 4, (y + 1) / 2 * size * 4))
    m = Image.new("L", (size * 4, size * 4), 0)
    ImageDraw.Draw(m).polygon(pts, fill=255)
    return m.resize((size, size), Image.LANCZOS)


def circle_mask(size):
    m = Image.new("L", (size * 4, size * 4), 0)
    ImageDraw.Draw(m).ellipse([0, 0, size * 4 - 1, size * 4 - 1], fill=255)
    return m.resize((size, size), Image.LANCZOS)


def teardrop_mask(size):
    m = Image.new("L", (size * 4, size * 4), 0)
    d = ImageDraw.Draw(m)
    d.ellipse([0, 0, size * 4 - 1, size * 4 - 1], fill=255)
    d.rounded_rectangle([size * 2, size * 2, size * 4 - 1, size * 4 - 1], size * 0.12, fill=255)
    return m.resize((size, size), Image.LANCZOS)


def masked(img, mask):
    out = Image.new("RGBA", img.size, (0, 0, 0, 0))
    out.paste(img.convert("RGBA"), (0, 0), mask)
    return out


def android_icon(size, mask_fn):
    """Adaptive icon as a launcher draws it: the background and foreground layers, cropped to a mask. The launcher
    shows the central 72 dp of the 108 dp layers; the mask is applied to that window."""
    bg, fg = art.adaptive_background(), art.adaptive_foreground()
    window = int(art.SIZE * 72 / 108)
    off = (art.SIZE - window) // 2
    comp = bg.convert("RGBA")
    comp.alpha_composite(fg)
    comp = comp.crop((off, off, off + window, off + window)).resize((size, size), Image.LANCZOS)
    return masked(comp, mask_fn(size))


def themed_icon(size):
    """Android 13+ themed icon: the monochrome layer in the wallpaper's accent on its container colour. The tones
    here are a stand-in for what the system picks; they only show how the layer reads."""
    mono = art.adaptive_monochrome()
    window = int(art.SIZE * 72 / 108)
    off = (art.SIZE - window) // 2
    base = Image.new("RGBA", mono.size, rgb(art.DARK["secondaryContainer"]))
    tint = Image.new("RGBA", mono.size, rgb(art.DARK["onSecondaryContainer"]))
    base.paste(tint, (0, 0), mono.getchannel("A"))
    base = base.crop((off, off, off + window, off + window)).resize((size, size), Image.LANCZOS)
    return masked(base, circle_mask(size))


def contact_sheet(outputs):
    """One image for the owner to judge the whole set. `outputs` maps names to the generated PIL images."""
    W, H, M = 2400, 2860, 72
    sheet = Image.new("RGB", (W, H), rgb(GROUND)[:3])
    d = ImageDraw.Draw(sheet)
    head, label, small = font(900, 64), font(700, 30), font(500, 24)
    d.text((M, 56), "FitLog", font=head, fill=rgb(LIME))
    d.text((M + 230, 74), "brand art for owner review: icon, splash, store art (DS-6, Momentum, volt lime)", font=small, fill=rgb(ON_SURFACE_VARIANT))

    def title(y, text):
        d.text((M, y), text, font=label, fill=rgb(ON_SURFACE))

    def caption(x, y, text):
        d.text((x, y), text, font=small, fill=rgb(ON_SURFACE_VARIANT))

    # 1: iOS
    y = 190
    d.text((M, y), "iOS app icon: light, dark, tinted", font=label, fill=rgb(ON_SURFACE))
    x = M
    ios_radius = 0.2237
    for name, key in (("Light", "ios_light"), ("Dark", "ios_dark"), ("Tinted", "ios_tinted")):
        im = outputs[key].resize((360, 360), Image.LANCZOS).convert("RGBA")
        sheet.paste(im, (x, y + 56), rounded_mask((360, 360), round(360 * ios_radius)))
        caption(x, y + 428, name)
        x += 420
    # small sizes, as on a home screen
    x = M + 1320
    d.text((x, y), "Home-screen sizes (dark icon)", font=label, fill=rgb(ON_SURFACE))
    for s in (180, 120, 80, 58, 40):
        im = outputs["ios_dark"].resize((s, s), Image.LANCZOS).convert("RGBA")
        sheet.paste(im, (x, y + 56 + (180 - s)), rounded_mask((s, s), round(s * ios_radius)))
        x += s + 24
    caption(M + 1320, y + 270, "180, 120, 80, 58 and 40 px")

    # 2: Android
    y = 700
    title(y, "Android adaptive icon: circle, squircle, rounded square, teardrop, themed (monochrome), Play icon")
    x = M
    for name, fn in (("Circle", circle_mask), ("Squircle", squircle_mask), ("Rounded square", lambda s: rounded_mask((s, s), round(s * 0.28))), ("Teardrop", teardrop_mask)):
        icon = android_icon(300, fn)
        sheet.paste(icon, (x, y + 56), icon)
        caption(x, y + 372, name)
        x += 335
    themed = themed_icon(300)
    sheet.paste(themed, (x, y + 56), themed)
    caption(x, y + 372, "Themed (monochrome)")
    x += 335
    play = outputs["play_icon"].resize((300, 300), Image.LANCZOS)
    sheet.paste(play, (x, y + 56), rounded_mask((300, 300), 66))
    caption(x, y + 372, "Play icon (512)")
    x += 335
    # notification icon on a status-bar strip
    strip = Image.new("RGBA", (240, 96), rgb(art.DARK["surfaceContainer"]))
    note = outputs["notification"].convert("RGBA")
    white = Image.new("RGBA", note.size, rgb(ON_SURFACE))
    strip.paste(white, (24, 0), note.getchannel("A"))
    tint = Image.new("RGBA", note.size, rgb(LIME))
    strip.paste(tint, (120, 0), note.getchannel("A"))
    sheet.paste(strip, (x, y + 56))
    caption(x, y + 168, "Notification icon:")
    caption(x, y + 202, "white, then tinted #CAFD00")

    # 3: splash
    y = 1180
    title(y, "Splash: light and dark (one image on both)")
    x = M
    for name, bg in (("Light", LIGHT["surface"]), ("Dark", art.DARK["surface"])):
        panel = Image.new("RGBA", (360, 720), rgb(bg))
        mark = outputs["splash"].resize((288, 288), Image.LANCZOS)
        panel.alpha_composite(mark, (36, 216))
        ImageDraw.Draw(sheet).rounded_rectangle([x - 3, y + 53, x + 362, y + 779], 42, outline=rgb(art.DARK["outline"]), width=3)
        sheet.paste(panel, (x, y + 56), rounded_mask((360, 720), 40))
        caption(x, y + 790, name)
        x += 420

    # 4: store art
    fg = outputs["feature"]
    sheet.paste(fg.resize((1024, 500), Image.LANCZOS), (x + 40, y + 56))
    caption(x + 40, y + 570, "Play feature graphic, 1024 x 500")

    y = 2060
    title(y, "Play phone screenshots (1080 x 1920, from the release build with the demo account)")
    x = M
    for i in range(len(SCREENSHOTS)):
        shot = outputs[f"screenshot_{i + 1}"].resize((360, 640), Image.LANCZOS)
        sheet.paste(shot.convert("RGBA"), (x, y + 56), rounded_mask((360, 640), 20))
        x += 380
    d.text((M, H - 60), "Placeholder store copy (headlines, tagline) is for approval too. The product name is FitLog (D10); counsel's India register search is still pending (OW-9).", font=small, fill=rgb(ON_SURFACE_VARIANT))
    return sheet
