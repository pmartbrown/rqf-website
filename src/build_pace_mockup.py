#!/usr/bin/env python3
"""Builds /pace/playbook-3d.webp, the angled 3D book mockup on /pace/,
from the real playbook PDF: page 1 is the cover, page 2 peeks out behind it.
Needs Pillow and poppler's pdftoppm (not used at deploy time; the images are committed).
Run from the repo root: python3 src/build_pace_mockup.py"""
import os
import subprocess
import tempfile

from PIL import Image, ImageDraw, ImageFilter, ImageFont

PDF = 'pace/transactional-funding-playbook.pdf'
OUT = 'pace/playbook-3d'
S = 2                      # supersample factor; layout coordinates are on a 1000x1000 canvas
W = H = 1000
FINAL = 720                # output width in px (transparent, cropped to the art)
SPINE_FONT = '/System/Library/Fonts/Supplemental/Arial Black.ttf'


def render_pages():
    tmp = tempfile.mkdtemp()
    subprocess.run(['pdftoppm', '-r', '150', '-f', '1', '-l', '2', '-png', PDF, os.path.join(tmp, 'p')], check=True)
    files = sorted(os.listdir(tmp))
    return [Image.open(os.path.join(tmp, f)).convert('RGBA') for f in files]


def _solve(a, b):
    n = len(b)
    m = [row[:] + [b[i]] for i, row in enumerate(a)]
    for c in range(n):
        p = max(range(c, n), key=lambda r: abs(m[r][c]))
        m[c], m[p] = m[p], m[c]
        for r in range(n):
            if r != c:
                f = m[r][c] / m[c][c]
                m[r] = [x - f * y for x, y in zip(m[r], m[c])]
    return [m[i][n] / m[i][i] for i in range(n)]


def warp(img, quad):
    """Map img onto quad (TL, TR, BR, BL in 1000-unit canvas coords); returns a full-canvas RGBA layer."""
    w, h = img.size
    dst = [(x * S, y * S) for x, y in quad]
    src = [(0, 0), (w, 0), (w, h), (0, h)]
    a, b = [], []
    for (x, y), (u, v) in zip(dst, src):     # output -> input mapping for PIL
        a.append([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.append(u)
        a.append([0, 0, 0, x, y, 1, -v * x, -v * y]); b.append(v)
    coeffs = _solve(a, b)
    layer = img.transform((W * S, H * S), Image.PERSPECTIVE, coeffs, Image.BICUBIC)
    mask = Image.new('L', (W * S, H * S), 0)
    ImageDraw.Draw(mask).polygon(dst, fill=255)
    layer.putalpha(Image.composite(layer.getchannel('A'), mask, mask))
    return layer


def shade(size, stops):
    """Horizontal black/white overlay; stops = [(x0..1, (r,g,b,a)), ...]."""
    w, h = size
    g = Image.new('RGBA', (w, 1))
    for x in range(w):
        t = x / (w - 1)
        for (t0, c0), (t1, c1) in zip(stops, stops[1:]):
            if t0 <= t <= t1:
                k = (t - t0) / ((t1 - t0) or 1)
                g.putpixel((x, 0), tuple(round(c0[i] + (c1[i] - c0[i]) * k) for i in range(4)))
                break
    return g.resize((w, h))


def spine_face(h_px):
    w_px = 150
    sp = Image.new('RGBA', (w_px, h_px), (24, 23, 20, 255))
    d = ImageDraw.Draw(sp)
    d.rectangle([0, int(h_px * 0.30), w_px, h_px], fill=(254, 149, 6, 255))   # cover's dark top / orange body split
    txt = 'THE TRANSACTIONAL FUNDING PLAYBOOK'
    font = ImageFont.truetype(SPINE_FONT, 58)
    tw = d.textlength(txt, font=font)
    strip = Image.new('RGBA', (int(tw) + 40, 90), (0, 0, 0, 0))
    ImageDraw.Draw(strip).text((20, 6), txt, font=font, fill=(21, 20, 18, 255))
    strip = strip.rotate(-90, expand=True)
    sh = min(strip.height, int(h_px * 0.62))
    strip = strip.resize((int(strip.width * sh / strip.height), sh), Image.LANCZOS)
    sp.alpha_composite(strip, ((w_px - strip.width) // 2, int(h_px * 0.33)))
    sp.alpha_composite(shade(sp.size, [(0, (0, 0, 0, 150)), (0.6, (0, 0, 0, 95)), (1, (0, 0, 0, 60))]))
    return sp


def page_edge():
    pe = Image.new('RGBA', (1200, 60), (246, 241, 230, 255))
    d = ImageDraw.Draw(pe)
    for y in range(4, 52, 5):
        d.line([(0, y), (1200, y)], fill=(214, 206, 190, 255), width=2)
    d.rectangle([0, 52, 1200, 60], fill=(24, 23, 20, 255))                    # back cover lip
    return pe


def main():
    cover, inside = render_pages()[:2]
    # geometry (TL, TR, BR, BL); camera sits up and to the left, so the spine and top edge show
    cover_q = [(318, 150), (790, 196), (782, 852), (318, 902)]
    spine_q = [(244, 122), (318, 150), (318, 902), (244, 866)]
    top_q = [(244, 122), (722, 166), (790, 196), (318, 150)]
    inside_q = [(560, 214), (948, 300), (888, 900), (520, 838)]

    canvas = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))

    # soft shadows: contact ellipse plus a blurred offset silhouette
    sh = Image.new('L', (W * S, H * S), 0)
    sd = ImageDraw.Draw(sh)
    sd.ellipse([210 * S, 850 * S, 960 * S, 960 * S], fill=120)
    sd.polygon([(x * S + 34 * S, y * S + 30 * S) for x, y in inside_q], fill=70)
    sd.polygon([(x * S + 28 * S, y * S + 34 * S) for x, y in [(244, 122), (790, 196), (782, 852), (318, 902), (244, 866)]], fill=150)
    sh = sh.filter(ImageFilter.GaussianBlur(28 * S))
    shadow = Image.new('RGBA', (W * S, H * S), (40, 20, 0, 255))
    shadow.putalpha(sh)
    canvas.alpha_composite(shadow)

    # inside page fanned out behind the cover, slightly dimmed
    inside = inside.copy()
    inside.alpha_composite(shade(inside.size, [(0, (0, 0, 0, 90)), (0.35, (0, 0, 0, 25)), (1, (0, 0, 0, 0))]))
    canvas.alpha_composite(warp(inside, inside_q))

    canvas.alpha_composite(warp(page_edge(), top_q))
    canvas.alpha_composite(warp(spine_face(cover.height), spine_q))

    lit = cover.copy()
    lit.alpha_composite(shade(lit.size, [(0, (0, 0, 0, 70)), (0.06, (255, 255, 255, 40)), (0.12, (0, 0, 0, 0)),
                                         (0.7, (0, 0, 0, 0)), (1, (0, 0, 0, 55))]))
    canvas.alpha_composite(warp(lit, cover_q))
    # hinge crease along the spine edge of the cover
    ImageDraw.Draw(canvas).line([(332 * S, 152 * S), (332 * S, 900 * S)], fill=(0, 0, 0, 60), width=3 * S)

    l, t, r, b = canvas.getbbox()
    pad = 10 * S
    img = canvas.crop((max(l - pad, 0), max(t - pad, 0), min(r + pad, W * S), min(b + pad, H * S)))
    img = img.resize((FINAL, round(img.height * FINAL / img.width)), Image.LANCZOS)
    img.save(OUT + '.webp', quality=86, method=6)
    print(f'{OUT}.webp: {img.width}x{img.height}, {os.path.getsize(OUT + ".webp") // 1024} KB')


if __name__ == '__main__':
    main()
