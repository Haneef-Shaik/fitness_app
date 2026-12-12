#!/usr/bin/env python3
"""SC-3.exif: is a stored small photo the upright version of its camera file? usage: compare.py <stored.jpg> <camera.jpg>
Prints the mean absolute pixel difference of the stored file against (a) the camera file with its Orientation applied and
(b) the camera file's raw pixels (Orientation ignored, what a viewer that drops the tag would show). Upright means (a) is
small. Orientation 3 keeps the size, so only the pixels can tell it was turned."""
import sys
from PIL import Image, ImageChops, ImageOps, ImageStat
stored = Image.open(sys.argv[1]).convert('RGB')
cam = Image.open(sys.argv[2])
turned = ImageOps.exif_transpose(cam).convert('RGB')
raw = cam.convert('RGB')
def diff(a, b):
    if a.size != b.size: return None
    return round(sum(ImageStat.Stat(ImageChops.difference(a, b)).mean) / 3, 2)
d_turned, d_raw = diff(stored, turned), diff(stored, raw)
print({'stored': stored.size, 'camera raw': raw.size, 'camera upright': turned.size, 'diff vs upright': d_turned, 'diff vs raw': d_raw})
print('UPRIGHT' if d_turned is not None and d_turned < 8 and (d_raw is None or d_raw > d_turned + 8 or d_raw == d_turned) else 'NOT UPRIGHT')
