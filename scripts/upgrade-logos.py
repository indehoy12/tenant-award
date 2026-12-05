#!/usr/bin/env python3
"""Menajamkan logo undangan TANPA PDF sumber asli: memakai scripts/logos/*-src.png pada resolusi PENUH (bukan 1400 px).
  1. public/brand/logo-{danantara,sez,industropolis}.webp  -> lossless, resolusi asli sumber (dipakai sebagai overlay di halaman web)
  2. public/brand/invitation-base.pdf                      -> logo diganti versi resolusi penuh (tata letak tidak berubah)
  3. public/brand/pg{1,2,3,qr}{,-m}.webp                   -> dirender dari PDF TANPA logo; logo digambar terpisah (lossless) oleh PublicInvitation.tsx
Cetak juga ukuran logo (persen halaman) untuk konstanta LOGO_BOX di src/pages/PublicInvitation.tsx.
Butuh: pikepdf, numpy, pillow, poppler-utils (pdftoppm)."""
import os, sys, subprocess, tempfile, zlib, json
import numpy as np, pikepdf
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', 'public', 'brand'); LOGO_DIR = os.path.join(HERE, 'logos')
PAGE_W, PAGE_H = 419.528, 595.276
BOX = {'dan': (54.90, 30.60, 71.46, 18.90), 'sez': (146.52, 29.34, 84.96, 21.42), 'ind': (258.30, 29.16, 98.10, 23.22)}   # x, y(dari atas), w, h  (pt)
SPEC = {'dan': ('danantara', 'text-white'), 'sez': ('sez', 'white'), 'ind': ('industropolis', 'text-white')}

def load_logo(name, mode):   # sama dengan build-invitation-assets.py, tetapi TANPA diperkecil
    a = np.array(Image.open(os.path.join(LOGO_DIR, name + '-src.png')).convert('RGBA'))
    if name == 'industropolis': a = a[:545]
    if mode == 'white': a[..., :3] = 255
    elif mode == 'text-white': a[:, 480 if name == 'danantara' else 535:, :3] = 255
    im = Image.fromarray(a, 'RGBA'); bb = im.getchannel('A').point(lambda v: 255 if v > 24 else 0).getbbox()
    return im.crop(bb)
logos = {k: load_logo(*v) for k, v in SPEC.items()}
for k, im in logos.items(): im.save(os.path.join(OUT, 'logo-' + SPEC[k][0] + '.webp'), lossless=True, quality=100, method=6); print(k, im.size)

def place(im, key):   # x, y(bawah, sistem PDF), w, h  — persis seperti build-invitation-assets.py
    x, y, w, h = BOX[key]; sc = min(w / im.width, h / im.height); pw, ph = im.width * sc, im.height * sc
    return (x + (w - pw) / 2, PAGE_H - (y + (h - ph) / 2) - ph, pw, ph)

pdf = pikepdf.open(os.path.join(OUT, 'invitation-base.pdf'), allow_overwriting_input=True)
def xobj(im):
    rgb = im.convert('RGB'); a = im.getchannel('A')
    sm = pdf.make_stream(zlib.compress(a.tobytes(), 9)); sm.Type = pikepdf.Name.XObject; sm.Subtype = pikepdf.Name.Image; sm.Width, sm.Height = im.size; sm.ColorSpace = pikepdf.Name.DeviceGray; sm.BitsPerComponent = 8; sm.Filter = pikepdf.Name.FlateDecode
    x = pdf.make_stream(zlib.compress(rgb.tobytes(), 9)); x.Type = pikepdf.Name.XObject; x.Subtype = pikepdf.Name.Image; x.Width, x.Height = im.size; x.ColorSpace = pikepdf.Name.DeviceRGB; x.BitsPerComponent = 8; x.Filter = pikepdf.Name.FlateDecode; x.SMask = sm
    return x
NEW = {'/LogoDan': xobj(logos['dan']), '/LogoSez': xobj(logos['sez']), '/LogoInd': xobj(logos['ind'])}
for p in pdf.pages:
    for nm, x in NEW.items(): p.Resources.XObject[nm] = x
pdf.save(os.path.join(OUT, 'invitation-base.pdf'), compress_streams=True, object_stream_mode=pikepdf.ObjectStreamMode.generate)

# --- salinan tanpa logo untuk gambar halaman web (op logo = q cm Do Q, tiga kali berturut-turut)
pdf = pikepdf.open(os.path.join(OUT, 'invitation-base.pdf'))
for p in pdf.pages:
    ops = pikepdf.parse_content_stream(p); drop = set()
    for i, (o, op) in enumerate(ops):
        if str(op) == 'Do' and str(o[0]) in NEW: drop |= {i - 2, i - 1, i, i + 1}
    p.Contents = pdf.make_stream(pikepdf.unparse_content_stream([x for i, x in enumerate(ops) if i not in drop]))
tmp = tempfile.mkdtemp(); nl = os.path.join(tmp, 'nologo.pdf'); pdf.save(nl)
for pg, name in ((1, '1'), (2, '2'), (3, '3'), (4, 'qr')):
    for W, suf, q in ((2400, '', 94), (1400, '-m', 90)):
        subprocess.run(['pdftoppm', '-f', str(pg), '-l', str(pg), '-scale-to-x', str(W), '-scale-to-y', '-1', '-png', '-singlefile', nl, os.path.join(tmp, f'w{name}-{W}')], check=True)
        _im = Image.open(os.path.join(tmp, f'w{name}-{W}.png')).convert('RGB'); _px = _im.load(); _w, _h = _im.size
        for _k in (2, 1, 0):
            for _x in range(_w): _px[_x, _k] = _px[_x, 3]
            for _y in range(_h): _px[_w - 1 - _k, _y] = _px[_w - 4, _y]; _px[_k, _y] = _px[3, _y]
        _im.save(os.path.join(OUT, f'pg{name}{suf}.webp'), quality=q, method=6)
box = {}
for k, im in logos.items():
    x, y, w, h = place(im, k); top = PAGE_H - y - h
    box[k] = dict(file='logo-' + SPEC[k][0] + '.webp', left=round(x / PAGE_W * 100, 3), top=round(top / PAGE_H * 100, 3), width=round(w / PAGE_W * 100, 3), px=list(im.size))
print(json.dumps(box, indent=1))
