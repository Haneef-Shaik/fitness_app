#!/usr/bin/env python3
"""SC-3.exif: synthetic camera-size JPEG fixtures for the device check (no real person or place).
usage: python3 -I make-fixtures.py <empty output dir>
Each file is a 4032x3024 JPEG as a phone stores it, with Exif and a made-up GPS block (12 58 N, 77 35 E). The drawing is an
upright 3024x4032 portrait with a big arrow and the word TOP at its top; the file stores it turned so that only the Exif
Orientation says which way up it is. A viewer that ignores Orientation shows it sideways.
  sc3x-portrait-o6.jpg   Orientation 6 (rotate 90 CW to show): the case from CR-H4
  sc3x-landscape-o1.jpg  Orientation 1: a landscape picture, already upright (the control; must be stored unchanged)
  sc3x-portrait-o6-big.jpg  Orientation 6 with heavy grain: just under the 5 MiB cap as the camera stores it
  sc3x-portrait-o8.jpg   Orientation 8 (rotate 90 CCW to show): a camera held the other way
"""
import os, random, sys
from PIL import Image, ImageDraw, ImageFont, ImageOps

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
random.seed(7)
FINE, QUALITY = 0.12, 95

def font(size):
    for path in ('/System/Library/Fonts/Helvetica.ttc', '/System/Library/Fonts/Supplemental/Arial Bold.ttf'):
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()

def textured(w, h):
    """Smooth colour bands plus fine noise, so the JPEG is a realistic few MB rather than a few KB."""
    small = Image.effect_noise((w // 8, h // 8), 60).convert('RGB').resize((w, h), Image.BILINEAR)
    grad = Image.linear_gradient('L').resize((w, h))
    return Image.composite(Image.new('RGB', (w, h), (90, 120, 170)), Image.new('RGB', (w, h), (40, 60, 90)), grad).convert('RGB'), small

def drawing(w, h, label, grain=0.35, fine=0.0):
    base, noise = textured(w, h)
    im = Image.blend(base, noise, grain)
    if fine:  # per-pixel grain: the part of a real photo JPEG cannot squeeze
        im = Image.blend(im, Image.effect_noise((w, h), 80).convert('RGB'), fine)
    d = ImageDraw.Draw(im)
    d.polygon([(w // 2, h // 12), (w // 2 - w // 5, h // 4), (w // 2 + w // 5, h // 4)], fill=(255, 230, 40))  # arrow head up
    d.rectangle([w // 2 - w // 16, h // 4, w // 2 + w // 16, h // 2], fill=(255, 230, 40))
    f = font(w // 6)
    d.text((w // 2, h // 12 - w // 8), label, fill=(255, 255, 255), font=f, anchor='mm')
    d.rectangle([0, h - h // 8, w, h], fill=(220, 40, 40))  # red bottom band
    return im

def exif(orientation):
    ex = Image.Exif()
    ex[0x0112] = orientation
    ex[0x010f] = 'FitLogFixture'
    gps = ex.get_ifd(0x8825)
    gps[1], gps[2], gps[3], gps[4] = 'N', (12.0, 58.0, 0.0), 'E', (77.0, 35.0, 0.0)
    ex[0x8825] = gps
    return ex.tobytes()

def save(name, stored, orientation, quality):
    path = os.path.join(out, name)
    stored.save(path, 'JPEG', quality=quality, exif=exif(orientation))
    shown = ImageOps.exif_transpose(Image.open(path))
    print(f'{name}: stored {stored.size[0]}x{stored.size[1]}, Orientation {orientation}, shows {shown.size[0]}x{shown.size[1]}, {os.path.getsize(path)} bytes')

upright = drawing(3024, 4032, 'TOP')
save('sc3x-portrait-o6.jpg', upright.rotate(90, expand=True), 6, 95)       # CCW stored, CW to show
save('sc3x-portrait-o8.jpg', upright.rotate(-90, expand=True), 8, 95)      # CW stored, CCW to show
save('sc3x-landscape-o1.jpg', drawing(4032, 3024, 'LANDSCAPE'), 1, 95)
big = drawing(3024, 4032, 'TOP', grain=0.35, fine=FINE)
save('sc3x-portrait-o6-big.jpg', big.rotate(90, expand=True), 6, QUALITY)
