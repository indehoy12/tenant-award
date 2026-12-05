#!/usr/bin/env python3
"""Membangun aset undangan HD dari PDF sumber (IBEX_2026_Invitation.pdf).

Hasil:
  public/brand/invitation-base.pdf  PDF dasar 4 halaman (vektor): cover, undangan (slot nama kosong), rundown, template QR
  public/brand/pg{1,2,3}.webp, pg{1,2,3}-m.webp  halaman untuk web (1500px / 1040px), logo & piala kecil dilepas
  public/brand/logo-{danantara,sez,industropolis}.webp + trophy.webp  overlay HD (alpha); logos.png = strip logo untuk dashboard
Pakai:  python3 scripts/build-invitation-assets.py /path/IBEX_2026_Invitation.pdf
Logo resmi: scripts/logos/{danantara,sez,industropolis}-src.png (PNG transparan resolusi tinggi).
Butuh: pikepdf, opencv-python, numpy, pillow, poppler-utils (pdftoppm, pdfimages)
"""
import sys, os, subprocess, tempfile, zlib
import numpy as np, cv2, pikepdf
from PIL import Image

SRC = sys.argv[1]; OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'brand'); os.makedirs(OUT, exist_ok=True)
tmp = tempfile.mkdtemp()
subprocess.run(['pdfimages', '-all', SRC, os.path.join(tmp, 'im')], check=True)
f = lambda n: os.path.join(tmp, n)

# --- logo resmi (PNG transparan resolusi tinggi) -> versi untuk latar navy, dipotong rapat ke bagian yang terlihat
LOGO_DIR = os.path.join(os.path.dirname(__file__), 'logos')
def load_logo(name, mode):
    im = Image.open(os.path.join(LOGO_DIR, name + '-src.png')).convert('RGBA'); a = np.array(im)
    if name == 'industropolis': a = a[:545]                    # buang baris "Member of Danareksa" (tidak ada di desain undangan)
    if mode == 'white': a[..., :3] = 255                        # seluruh logo putih
    elif mode == 'text-white': a[:, 480 if name == 'danantara' else 535:, :3] = 255   # huruf jadi putih, lambang tetap berwarna
    im = Image.fromarray(a, 'RGBA'); bb = im.getchannel('A').point(lambda v: 255 if v > 24 else 0).getbbox(); im = im.crop(bb)
    w = 1400; im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)     # LANCZOS pada RGBA premultiplied agar tepi bersih
    return im
def lanczos_rgba(path, name, mode):
    return load_logo(name, mode)
dan = load_logo('danantara', 'text-white'); sez = load_logo('sez', 'white'); ind = load_logo('industropolis', 'text-white')
for im, n in ((dan, 'logo-danantara'), (sez, 'logo-sez'), (ind, 'logo-industropolis')): im.save(os.path.join(OUT, n + '.webp'), lossless=True, quality=100, method=6)
tro = Image.open(f('im-001.jpg')).convert('RGB'); tro.putalpha(Image.open(f('im-002.png')).convert('L'))
tro.save(os.path.join(OUT, 'trophy.webp'), quality=92, method=6)
tro.save(os.path.join(OUT, 'trophy.png'), optimize=True)

# Kotak logo pada halaman (pt, y dihitung dari ATAS halaman; diukur dari PDF asli, sama di semua halaman). Logo baru dimuat ke kotak yang sama, rata tengah.
PAGE_H = 595.276
BOX = {'dan': (54.90, 30.60, 71.46, 18.90), 'sez': (146.52, 29.34, 84.96, 21.42), 'ind': (258.30, 29.16, 98.10, 23.22)}   # x, y, w, h
def place(im, key):
    x, y, w, h = BOX[key]; sc = min(w / im.width, h / im.height); pw, ph = im.width * sc, im.height * sc
    return (x + (w - pw) / 2, PAGE_H - (y + (h - ph) / 2) - ph, pw, ph)     # x, y(bawah, sistem PDF), lebar, tinggi

# --- PDF dasar
pdf = pikepdf.open(SRC)
def mul(a, b): return [a[0]*b[0]+a[1]*b[2], a[0]*b[1]+a[1]*b[3], a[2]*b[0]+a[3]*b[2], a[2]*b[1]+a[3]*b[3], a[4]*b[0]+a[5]*b[2]+b[4], a[4]*b[1]+a[5]*b[3]+b[5]]
def rgba_xobj(im):
    rgb = im.convert('RGB'); a = im.getchannel('A')
    sm = pdf.make_stream(zlib.compress(a.tobytes(), 9)); sm.Type = pikepdf.Name.XObject; sm.Subtype = pikepdf.Name.Image; sm.Width, sm.Height = im.size; sm.ColorSpace = pikepdf.Name.DeviceGray; sm.BitsPerComponent = 8; sm.Filter = pikepdf.Name.FlateDecode
    x = pdf.make_stream(zlib.compress(rgb.tobytes(), 9)); x.Type = pikepdf.Name.XObject; x.Subtype = pikepdf.Name.Image; x.Width, x.Height = im.size; x.ColorSpace = pikepdf.Name.DeviceRGB; x.BitsPerComponent = 8; x.Filter = pikepdf.Name.FlateDecode; x.SMask = sm
    return x
X_DAN, X_SEZ, X_IND, X_TRO = rgba_xobj(dan), rgba_xobj(sez), rgba_xobj(ind), rgba_xobj(tro)
LOGOS = (('dan', pikepdf.Name('/LogoDan'), X_DAN, dan), ('sez', pikepdf.Name('/LogoSez'), X_SEZ, sez), ('ind', pikepdf.Name('/LogoInd'), X_IND, ind))
I = pikepdf.ContentStreamInstruction; OP = pikepdf.Operator
def logo_ops():
    out = []
    for key, nm, _, im in LOGOS:
        x, y, w, h = place(im, key)
        out += [I([], OP('q')), I([w, 0, 0, h, x, y], OP('cm')), I([nm], OP('Do')), I([], OP('Q'))]
    return out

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
            if (w, h) == (181, 181): xo[n] = X_TRO
            elif (w, h) == (400, 400): xo[n] = X_TRO
            elif (w, h) == (1086, 1448): IMG.setdefault(pn, n)
    # Logo lama (Danantara = path vektor, SEZ & Industropolis = gambar kecil) dibuang: dari akhir blok judul (ET) sampai akhir blok vektor Danantara.
    di = next(i for i, (o, op) in enumerate(ops) if str(op) == 'Do' and (int(xo[str(o[0])].Width), int(xo[str(o[0])].Height)) == (315, 81))
    a0 = max(i for i in range(di) if str(ops[i][1]) == 'ET') + 1; a1 = next(i for i in range(di, len(ops)) if str(ops[i][1]) == 'q'); d = 0
    for a2 in range(a1, len(ops)):
        d += {'q': 1, 'Q': -1}.get(str(ops[a2][1]), 0)
        if d == 0: break
    assert str(ops[a0][1]) == 'q', 'struktur halaman berubah'
    if str(ops[a2 + 1][1]) == 'Q': a2 += 1   # penutup 'q' pembuka blok logo (q di a0 menutup di sini)
    ops = ops[:a0] + logo_ops() + ops[a2 + 1:]
    for _, nm, xobj, _im in LOGOS: xo[nm] = xobj
    if pn == 1:
        drop = find_placeholders(ops); ops = [x for i, x in enumerate(ops) if i not in drop]
    p.Contents = pdf.make_stream(pikepdf.unparse_content_stream(ops))
# satu salinan background untuk semua halaman (hemat ±1,1 MB)
bg0 = pdf.pages[0].Resources.XObject[IMG[0]]
for pn in (1, 2): pdf.pages[pn].Resources.XObject[IMG[pn]] = bg0

# Halaman 4: template QR = halaman 2 tanpa teks/judul/piala, hanya background + logo
src = pdf.pages[1]; ops = pikepdf.parse_content_stream(src)
keep = ops[:24] + logo_ops()
depth = 0
for o, op in keep:
    if str(op) == 'q': depth += 1
    elif str(op) == 'Q': depth -= 1
keep += [pikepdf.ContentStreamInstruction([], pikepdf.Operator('Q'))] * max(depth, 0)
pdf.pages.append(pikepdf.Page(pikepdf.Dictionary(Type=pikepdf.Name.Page, MediaBox=src.MediaBox, Resources=src.Resources, Contents=pdf.make_stream(pikepdf.unparse_content_stream(keep)))))
pdf.save(os.path.join(OUT, 'invitation-base.pdf'), compress_streams=True, object_stream_mode=pikepdf.ObjectStreamMode.generate)

# --- gambar halaman untuk web: render langsung dari PDF dasar (halaman 1-4 = cover, undangan, rundown, QR); teks vektor tetap tajam, logo & piala HD sudah menyatu
for pg, name in ((1, '1'), (2, '2'), (3, '3'), (4, 'qr')):
    for W, suf, q in ((2400, '', 94), (1400, '-m', 90)):
        subprocess.run(['pdftoppm', '-f', str(pg), '-l', str(pg), '-scale-to-x', str(W), '-scale-to-y', '-1', '-png', '-singlefile', os.path.join(OUT, 'invitation-base.pdf'), f(f'w{name}-{W}')], check=True)
        _im = Image.open(f(f'w{name}-{W}.png')).convert('RGB'); _px = _im.load(); _w, _h = _im.size
        for _k in (2, 1, 0):   # tepi hasil render bisa berwarna putih 1px: salin piksel tetangga agar menyatu dengan navy
            for _x in range(_w): _px[_x, _k] = _px[_x, 3]
            for _y in range(_h): _px[_w - 1 - _k, _y] = _px[_w - 4, _y]; _px[_k, _y] = _px[3, _y]
        _im.save(os.path.join(OUT, f'pg{name}{suf}.webp'), quality=q, method=6)
print('selesai ->', os.path.abspath(OUT))
