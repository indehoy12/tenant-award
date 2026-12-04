#!/usr/bin/env python3
"""Membangun aset undangan HD dari PDF sumber (IBEX_2026_Invitation.pdf).

Hasil:
  public/brand/invitation-base.pdf  PDF dasar 4 halaman (vektor): cover, undangan (slot nama kosong), rundown, template QR
  public/brand/pg{1,2,3}.webp, pg{1,2,3}-m.webp  halaman untuk web (1500px / 1040px), logo & piala kecil dilepas
  public/brand/logo-industropolis.webp, logo-sez.webp, trophy.webp  overlay HD (alpha)
Pakai:  python3 scripts/build-invitation-assets.py /path/IBEX_2026_Invitation.pdf
Butuh: pikepdf, opencv-python, numpy, pillow, poppler-utils (pdftoppm, pdfimages)
"""
import sys, os, subprocess, tempfile, zlib
import numpy as np, cv2, pikepdf
from PIL import Image

SRC = sys.argv[1]; OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'brand'); os.makedirs(OUT, exist_ok=True)
tmp = tempfile.mkdtemp()
subprocess.run(['pdfimages', '-all', SRC, os.path.join(tmp, 'im')], check=True)
f = lambda n: os.path.join(tmp, n)

def upscale(rgb, a, k):
    """Perbesar k kali dengan interpolasi bikubik pada warna ter-premultiply + sedikit penajaman tepi (bobot huruf tetap sama dengan aslinya)."""
    c = np.array(Image.open(rgb).convert('RGB')).astype(np.float32) / 255; m = np.array(Image.open(a).convert('L')).astype(np.float32) / 255
    h, w = m.shape; pm = c * m[..., None]
    pmU = cv2.resize(pm, (w * k, h * k), interpolation=cv2.INTER_CUBIC); mU = np.clip(cv2.resize(m, (w * k, h * k), interpolation=cv2.INTER_CUBIC), 0, 1)
    sharp = np.clip(mU + 0.2 * (mU - cv2.GaussianBlur(mU, (0, 0), k * 0.5)), 0, 1)
    col = np.clip(pmU / np.maximum(mU[..., None], .02), 0, 1)
    return Image.fromarray((np.dstack([col, sharp]) * 255 + .5).astype(np.uint8), 'RGBA')

# --- overlay HD (logo 4x, piala asli 400px)
ind = upscale(f('im-003.png'), f('im-004.png'), 4); sez = upscale(f('im-005.png'), f('im-006.png'), 4)
tro = Image.open(f('im-001.jpg')).convert('RGB'); tro.putalpha(Image.open(f('im-002.png')).convert('L'))
for im, n in ((ind, 'logo-industropolis'), (sez, 'logo-sez')): im.save(os.path.join(OUT, n + '.webp'), lossless=True, quality=100, method=6)
tro.save(os.path.join(OUT, 'trophy.webp'), quality=92, method=6)
tro.save(os.path.join(OUT, 'trophy.png'), optimize=True)

# --- PDF dasar
pdf = pikepdf.open(SRC)
def mul(a, b): return [a[0]*b[0]+a[1]*b[2], a[0]*b[1]+a[1]*b[3], a[2]*b[0]+a[3]*b[2], a[2]*b[1]+a[3]*b[3], a[4]*b[0]+a[5]*b[2]+b[4], a[4]*b[1]+a[5]*b[3]+b[5]]
def rgba_xobj(im):
    rgb = im.convert('RGB'); a = im.getchannel('A')
    sm = pdf.make_stream(zlib.compress(a.tobytes(), 9)); sm.Type = pikepdf.Name.XObject; sm.Subtype = pikepdf.Name.Image; sm.Width, sm.Height = im.size; sm.ColorSpace = pikepdf.Name.DeviceGray; sm.BitsPerComponent = 8; sm.Filter = pikepdf.Name.FlateDecode
    x = pdf.make_stream(zlib.compress(rgb.tobytes(), 9)); x.Type = pikepdf.Name.XObject; x.Subtype = pikepdf.Name.Image; x.Width, x.Height = im.size; x.ColorSpace = pikepdf.Name.DeviceRGB; x.BitsPerComponent = 8; x.Filter = pikepdf.Name.FlateDecode; x.SMask = sm
    return x
X_IND, X_SEZ, X_TRO = rgba_xobj(ind), rgba_xobj(sez), rgba_xobj(tro)

# Slot nama pada halaman 2: hapus teks placeholder "Guest Name" (blok ber-clip gradasi emas) dan "Company Name"
def find_placeholders(ops):
    blocks = []; i = 0
    while i < len(ops):
        if str(ops[i][1]) == 'BT':
            j = i
            while str(ops[j][1]) != 'ET': j += 1
            blocks.append((i, j)); i = j
        i += 1
    drop = set()
    for a, b in blocks:
        seg = ops[a:b + 1]; pos = [[float(x) for x in o] for o, op in seg if str(op) in ('Td', 'TD')]
        if pos and abs(pos[0][1] - 487.13) < 1 and abs(pos[0][0] - 159.83) < 1:   # "Guest Name"
            s = a
            while str(ops[s][1]) != 'q': s -= 1
            e = b
            while str(ops[e][1]) != 'Q': e += 1
            drop |= set(range(s, e + 1))
        if pos and abs(pos[0][1] - 470.47) < 1 and abs(pos[0][0] - 169.99) < 1: drop |= set(range(a, b + 1))   # "Company Name"
    return drop
IMG = {}   # nama XObject per halaman -> pengganti
for pn, p in enumerate(pdf.pages):
    ops = pikepdf.parse_content_stream(p); st = [[1, 0, 0, 1, 0, 0]]; xo = p.Resources.XObject
    for o, op in ops:
        s = str(op)
        if s == 'q': st.append(st[-1][:])
        elif s == 'Q' and len(st) > 1: st.pop()
        elif s == 'cm': st[-1] = mul([float(x) for x in o], st[-1])
        elif s == 'Do':
            n = str(o[0]); w, h = int(xo[n].Width), int(xo[n].Height); c = st[-1]
            if (w, h) == (315, 81): xo[n] = X_IND
            elif (w, h) == (236, 59): xo[n] = X_SEZ
            elif (w, h) == (181, 181): xo[n] = X_TRO
            elif (w, h) == (400, 400): xo[n] = X_TRO
            elif (w, h) == (1086, 1448): IMG.setdefault(pn, n)
    if pn == 1:
        drop = find_placeholders(ops); ops = [x for i, x in enumerate(ops) if i not in drop]; p.Contents = pdf.make_stream(pikepdf.unparse_content_stream(ops))
# satu salinan background untuk semua halaman (hemat ±1,1 MB)
bg0 = pdf.pages[0].Resources.XObject[IMG[0]]
for pn in (1, 2): pdf.pages[pn].Resources.XObject[IMG[pn]] = bg0

# Halaman 4: template QR = halaman 2 tanpa teks/judul/piala, hanya background + logo
src = pdf.pages[1]; ops = pikepdf.parse_content_stream(src)
keep = [x for i, x in enumerate(ops) if (i < 24) or (79 <= i <= 570)]
depth = 0
for o, op in keep:
    if str(op) == 'q': depth += 1
    elif str(op) == 'Q': depth -= 1
keep += [pikepdf.ContentStreamInstruction([], pikepdf.Operator('Q'))] * max(depth, 0)
pdf.pages.append(pikepdf.Page(pikepdf.Dictionary(Type=pikepdf.Name.Page, MediaBox=src.MediaBox, Resources=src.Resources, Contents=pdf.make_stream(pikepdf.unparse_content_stream(keep)))))
pdf.save(os.path.join(OUT, 'invitation-base.pdf'), compress_streams=True, object_stream_mode=pikepdf.ObjectStreamMode.generate)

# --- gambar halaman untuk web: logo/piala kecil dilepas (di-overlay lagi lewat HTML), teks tetap tajam dari vektor
cl = pikepdf.open(os.path.join(OUT, 'invitation-base.pdf'))
rm = {0: {(315, 81), (236, 59)}, 1: {(315, 81), (236, 59), (181, 181)}, 2: {(315, 81), (236, 59), (181, 181)}}
for pn in range(3):
    p = cl.pages[pn]; ops = pikepdf.parse_content_stream(p)
    # logo dan piala kecil sudah diganti XObject hi-res; cari berdasarkan posisi (cm) lalu buang
    st = [[1, 0, 0, 1, 0, 0]]; out = []
    for o, op in ops:
        s = str(op)
        if s == 'q': st.append(st[-1][:])
        elif s == 'Q' and len(st) > 1: st.pop()
        elif s == 'cm': st[-1] = mul([float(x) for x in o], st[-1])
        elif s == 'Do':
            x = p.Resources.XObject[o[0]]
            if x.objgen in (X_IND.objgen, X_SEZ.objgen) or (x.objgen == X_TRO.objgen and not (pn == 0)): continue
        out.append((o, op))
    p.Contents = cl.make_stream(pikepdf.unparse_content_stream(out))
cl.save(f('web.pdf'))
for i in (1, 2, 3):
    for W, suf, q in ((1500, '', 84), (1040, '-m', 82)):
        subprocess.run(['pdftoppm', '-f', str(i), '-l', str(i), '-scale-to-x', str(W), '-scale-to-y', '-1', '-png', '-singlefile', f('web.pdf'), f(f'r{i}-{W}')], check=True)
        _im = Image.open(f(f'r{i}-{W}.png')).convert('RGB'); _px = _im.load(); _w, _h = _im.size
        for _k in (2, 1, 0):   # tepi hasil render PDF bisa berwarna putih 1px: salin piksel tetangga agar tepi selalu menyatu dengan navy
            for _x in range(_w): _px[_x, _k] = _px[_x, 3]
            for _y in range(_h): _px[_w - 1 - _k, _y] = _px[_w - 4, _y]; _px[_k, _y] = _px[3, _y]
        _im.save(os.path.join(OUT, f'pg{i}{suf}.webp'), quality=q, method=6)
print('selesai ->', os.path.abspath(OUT))
