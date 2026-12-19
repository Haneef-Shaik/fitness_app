"""Generate every FitLog app icon, splash and store-art file (DS-6), deterministically.

    python3 apps/mobile/scripts/brand/generate_brand_assets.py           # write the files
    python3 apps/mobile/scripts/brand/generate_brand_assets.py --check   # regenerate to memory, compare to disk

Needs Pillow only (no network, no paid tool). Output is byte-stable for one Pillow/FreeType version; the versions
used are printed by --versions and recorded in docs/evidence/DS-6/. The committed files are what the app ships, and
apps/mobile/src/lib/__tests__/brand-assets.test.ts checks them without Python.
"""

import io
import sys

sys.dont_write_bytecode = True  # keep the script folder free of __pycache__
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))  # the two sibling modules, also under python -I

from PIL import Image, features
import PIL

import brand_art as art
import store_art as store

REPO = art.MOBILE.parents[1]
ASSETS = art.MOBILE / "assets"
CONTACT_SHEET = REPO / "docs/evidence/DS-6/contact-sheet.png"


def build():
    """Every output, as {path: PIL image}, plus the named images the contact sheet draws."""
    outputs = {
        "ios_light": art.icon_light(),
        "ios_dark": art.icon_dark(),
        "ios_tinted": art.icon_tinted(),
        "adaptive_background": art.adaptive_background(),
        "adaptive_foreground": art.adaptive_foreground(),
        "adaptive_monochrome": art.adaptive_monochrome(),
        "notification": art.notification_icon(),
        "splash": art.splash_mark(),
        "favicon": art.favicon(),
        "play_icon": store.play_icon(),
        "feature": store.feature_graphic(),
    }
    for i in range(len(store.SCREENSHOTS)):
        outputs[f"screenshot_{i + 1}"] = store.screenshot_frame(i)
    files = {
        ASSETS / "brand/icon.png": outputs["ios_dark"],
        ASSETS / "brand/ios-icon-light.png": outputs["ios_light"],
        ASSETS / "brand/ios-icon-tinted.png": outputs["ios_tinted"],
        ASSETS / "brand/adaptive-background.png": outputs["adaptive_background"],
        ASSETS / "brand/adaptive-foreground.png": outputs["adaptive_foreground"],
        ASSETS / "brand/adaptive-monochrome.png": outputs["adaptive_monochrome"],
        ASSETS / "brand/notification-icon.png": outputs["notification"],
        ASSETS / "brand/favicon.png": outputs["favicon"],
        ASSETS / "splash-mark.png": outputs["splash"],
        ASSETS / "store/play-icon-512.png": outputs["play_icon"],
        ASSETS / "store/feature-graphic-1024x500.png": outputs["feature"],
    }
    for i in range(len(store.SCREENSHOTS)):
        files[ASSETS / f"store/phone-screenshot-{i + 1}.png"] = outputs[f"screenshot_{i + 1}"]
    files[CONTACT_SHEET] = store.contact_sheet(outputs)
    return files


def encode(img):
    buf = io.BytesIO()
    img.save(buf, "PNG", optimize=False, compress_level=9)  # no metadata, fixed compression: stable bytes
    return buf.getvalue()


def main(argv):
    if "--versions" in argv:
        print(f"Pillow {PIL.__version__}; FreeType {features.version('freetype2')}; Python {sys.version.split()[0]}")
        return 0
    files = build()
    check = "--check" in argv
    stale = []
    for path, img in sorted(files.items(), key=lambda kv: str(kv[0])):
        data = encode(img)
        rel = path.relative_to(REPO)
        if check:
            if not path.exists() or path.read_bytes() != data:
                stale.append(str(rel))
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        print(f"wrote {rel} ({img.size[0]}x{img.size[1]} {img.mode}, {len(data)} bytes)")
    if check:
        if stale:
            print("STALE (regenerate with this script):\n  " + "\n  ".join(stale))
            return 1
        print(f"ok: {len(files)} files match a fresh generation")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
