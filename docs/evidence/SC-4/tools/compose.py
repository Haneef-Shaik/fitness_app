"""SC-4 evidence: put each Figma frame beside the app's capture in both themes.

    python3 docs/evidence/SC-4/tools/compose.py <captures dir> <output dir>

<captures dir> holds <screen>-<dark|light>.png from capture.mjs, for example H-01-food-dark.png. The Figma frames are
read from docs/evidence/SC-4/figma. A frame with no light variant in Figma (all but H-01) shows its one frame beside
both captures, and the caption says so. Each cell is scaled to the same height; nothing is cropped or recoloured.
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw

HEIGHT = 1200
FIGMA = Path(__file__).resolve().parent.parent / "figma"
SCREENS = {
    "H-01-food": "H-01",
    "H-02-meal": "H-02",
    "H-03-chooser": "H-03",
    "H-04-search": "H-04",
    "H-05-portion": "H-05",
    "H-10-custom-food": "H-10",
    "H-11-recipes": "H-11",
    "H-12-copy": "H-12",
    "H-13-quick-add": "H-13",
    "H-14-analytics": "H-14",
    "H-15-targets": "H-15",
    "H-16-categories": "H-16",
}


def figma_frame(code: str, theme: str) -> tuple[Path, str]:
    exact = sorted(FIGMA.glob(f"{code}-{theme}.png"))
    if exact:
        return exact[0], f"Figma {theme}"
    anyframe = sorted(p for p in FIGMA.glob(f"{code}-*.png") if "review" not in p.name)
    return anyframe[0], "Figma (one frame)"


def cell(path: Path) -> Image.Image:
    image = Image.open(path).convert("RGB")
    return image.resize((round(image.width * HEIGHT / image.height), HEIGHT), Image.LANCZOS)


def main(captures: Path, out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    for name, code in SCREENS.items():
        cells: list[tuple[str, Image.Image]] = []
        light_figma = FIGMA / f"{code}-light.png"
        figma_dark, caption = figma_frame(code, "dark")
        cells.append((caption if not light_figma.exists() else "Figma dark", cell(figma_dark)))
        cells.append(("App dark", cell(captures / f"{name}-dark.png")))
        if light_figma.exists():
            cells.append(("Figma light", cell(light_figma)))
        cells.append(("App light", cell(captures / f"{name}-light.png")))
        gap, bar = 24, 56
        width = sum(c.width for _, c in cells) + gap * (len(cells) + 1)
        sheet = Image.new("RGB", (width, HEIGHT + bar + gap), (32, 32, 32))
        draw = ImageDraw.Draw(sheet)
        x = gap
        for label, image in cells:
            draw.text((x, 18), f"{code}  {label}", fill=(235, 235, 235))
            sheet.paste(image, (x, bar))
            x += image.width + gap
        sheet.save(out / f"{code}.jpg", quality=88)
        print("wrote", out / f"{code}.jpg")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
