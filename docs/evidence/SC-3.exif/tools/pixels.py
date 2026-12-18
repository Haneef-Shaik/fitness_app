#!/usr/bin/env python3
"""SC-3.exif: read a stored photo back and say which way up it is, from its pixels (not from any tag).
usage: python3 -I pixels.py <jpeg>
The fixtures draw a yellow arrow pointing up from near the top centre and a red band along the bottom (portrait files), or
a red band along the bottom (landscape control). Upright means: red at the bottom edge, yellow arrow in the upper half."""
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert('RGB')
w, h = im.size
def px(x, y): return im.getpixel((int(x * (w - 1)), int(y * (h - 1))))
def is_red(c): return c[0] > 170 and c[1] < 90 and c[2] < 90
def is_yellow(c): return c[0] > 200 and c[1] > 180 and c[2] < 110
bottom_red = is_red(px(.5, .97))
top_red = is_red(px(.5, .03))
arrow_up = is_yellow(px(.5, .30)) and not is_yellow(px(.5, .75))
exif = im.getexif()
print({'size': f'{w}x{h}', 'portrait': h > w, 'red band at bottom': bottom_red, 'red band at top': top_red,
       'yellow arrow in upper half': arrow_up, 'exif tags in file': len(exif)})
print('UPRIGHT' if bottom_red and not top_red and arrow_up else 'NOT UPRIGHT')
