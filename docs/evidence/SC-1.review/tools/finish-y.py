# SC-1 journeys: find the Finish workout button in a logger screenshot (1080 x 2400), which uiautomator cannot dump.
# usage: python3 -I finish-y.py <screenshot.png>  -> prints the y of the button's centre, or exits 1 if none is found.
# The button is the only solid run 110 to 170 px tall at x = 100 between the set card (above 1500) and the footer (2030);
# the page background, taken in the left margin, is skipped.
import sys
from PIL import Image

im = Image.open(sys.argv[1]).convert('RGB')
background = im.getpixel((20, 1500))
runs, start, colour = [], None, None
for y in range(1500, 2031):
    p = im.getpixel((100, y))
    if p != colour:
        if colour is not None and colour != background and start > 1500:
            runs.append((start, y - 1))
        start, colour = y, p
found = [(a + b) // 2 for a, b in runs if 110 <= b - a + 1 <= 170]
if len(found) != 1:
    sys.exit(1)
print(found[0])
