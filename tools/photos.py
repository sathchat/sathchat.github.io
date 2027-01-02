#!/usr/bin/env python3
"""Get a photo ready for the carousel on the main page.

    python3 tools/photos.py photo.jpg short-name [--focus X,Y] [--crop left,top,right,bottom]
                                                      [--square left,top,right,bottom]

Writes two files to assets/about/ and prints the line to paste into .loop in index.html:
  short-name-tile.webp   a 320px square for the belt. --focus picks which part the square keeps, in percent from
                         the left and top (default 50,40). --square picks an exact part instead, in
                         pixels after any crop: zoom in on a pattern, and a click still opens the whole photo
  short-name-1600.webp   what opens on click, 1600px on the long side (-800 when the original is 800px or less)
Only pixels are saved: location, camera and date details in the original are dropped. Needs Pillow.
"""
import argparse, io, os
from PIL import Image, ImageCms, ImageOps

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'about')

def prepare(path, name, focus=(50, 40), box=None, square=None):
    im = ImageOps.exif_transpose(Image.open(path))
    if im.info.get('icc_profile'):   # phones save wide-gamut color; the web wants sRGB
        im = ImageCms.profileToProfile(im, ImageCms.ImageCmsProfile(io.BytesIO(im.info['icc_profile'])),
                                       ImageCms.createProfile('sRGB'), outputMode='RGB')
    im = im.convert('RGB')
    if box:
        im = im.crop(box)
    clean = Image.new('RGB', im.size)
    clean.paste(im)
    os.makedirs(OUT, exist_ok=True)
    side = 1600 if max(clean.size) > 800 else 800
    full = clean.copy()
    full.thumbnail((side, side), Image.LANCZOS)
    full.save(os.path.join(OUT, f'{name}-{side}.webp'), quality=80, method=6)
    short = min(clean.size)
    left, top = round((clean.width - short) * focus[0] / 100), round((clean.height - short) * focus[1] / 100)
    tile = clean.crop(square or (left, top, left + short, top + short))
    if tile.width != tile.height:
        raise SystemExit('--square has to be as wide as it is tall')
    tile.thumbnail((320, 320), Image.LANCZOS)
    tile.save(os.path.join(OUT, f'{name}-tile.webp'), quality=78, method=6)
    print(f'<a href="assets/about/{name}-{side}.webp"><img src="assets/about/{name}-tile.webp" width="320" height="320" '
          f'loading="lazy" decoding="async" alt="ALT"></a>')

if __name__ == '__main__':
    numbers = lambda text: tuple(map(int, text.split(',')))
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('photo')
    ap.add_argument('name')
    ap.add_argument('--focus', type=numbers, default=(50, 40))
    ap.add_argument('--crop', type=numbers)
    ap.add_argument('--square', type=numbers)
    o = ap.parse_args()
    prepare(o.photo, o.name, o.focus, o.crop, o.square)
