#!/usr/bin/env python3
"""Get a photo ready for the About page.

    python3 tools/photos.py photo.jpg short-name [left,top,right,bottom]

Writes assets/about/short-name-800.webp and -1600.webp (long side; a small original gets only the first) and prints the
<figure> to paste. Only pixels are saved: location, camera and date details in the original are dropped.
The optional box crops first, in pixels. Needs Pillow.
"""
import io, os, sys
from PIL import Image, ImageCms, ImageOps

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'about')

def prepare(path, name, box=None):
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
    sizes = []
    for side in (800, 1600) if max(clean.size) > 800 else (800,):   # a small original needs one file
        c = clean.copy()
        c.thumbnail((side, side), Image.LANCZOS)
        c.save(os.path.join(OUT, f'{name}-{side}.webp'), quality=80, method=6)
        sizes.append(c.size)
    w, h = sizes[-1]
    b = f'../assets/about/{name}'
    big = f'{b}-1600.webp' if len(sizes) == 2 else f'{b}-800.webp'
    srcset = f'srcset="{b}-800.webp {sizes[0][0]}w, {big} {w}w" sizes="(max-width: 760px) 100vw, 520px" ' if len(sizes) == 2 else ''
    print(f'<figure style="--ar:{w / h:.3f}"><a href="{big}"><img src="{b}-800.webp" {srcset}'
          f'width="{w}" height="{h}" loading="lazy" alt="ALT"></a><figcaption>CAPTION</figcaption></figure>')

if __name__ == '__main__':
    if len(sys.argv) not in (3, 4):
        sys.exit(__doc__)
    prepare(sys.argv[1], sys.argv[2], tuple(map(int, sys.argv[3].split(','))) if len(sys.argv) == 4 else None)
