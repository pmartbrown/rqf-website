#!/usr/bin/env python3
"""Builds the /pace hero image set from Paul's fanned playbook-pages PNG (12/2, transparent background).
The image is used as-is: it is only trimmed to its visible pixels and resized, never redrawn.
Run from the repo root: python3 src/build_pace_spread.py path/to/playbook-spread.png
Writes pace/playbook-spread-<w>.avif and .webp for each width in WIDTHS. Needs Pillow with AVIF support.
The 4 MB source PNG is not committed; the built files are."""
import os
import sys

from PIL import Image

WIDTHS = (360, 560, 840, 1120)

src = Image.open(sys.argv[1]).convert('RGBA')
src = src.crop(src.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox())
print(f'source trimmed to {src.width}x{src.height}')
for w in WIDTHS:
    im = src.resize((w, round(src.height * w / src.width)), Image.LANCZOS)
    for ext, opts in (('avif', {'quality': 62, 'speed': 4}), ('webp', {'quality': 80, 'method': 6})):
        path = f'pace/playbook-spread-{w}.{ext}'
        im.save(path, **opts)
        print(f'{path} {im.width}x{im.height} {os.path.getsize(path) // 1024} KB')
