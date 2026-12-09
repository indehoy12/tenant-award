import QRCode from 'qrcode'
import { seatLines, type SeatRef } from './seatLabel'
import { brand } from './brand'

/** Ukuran halaman undangan resmi (A5, satuan pt) */
const W = 419.528, H = 595.276
const asset = new Map<string, Promise<Uint8Array>>()
const load = (u: string) => { if (!asset.has(u)) asset.set(u, fetch(u).then(r => { if (!r.ok) throw new Error('Aset undangan tidak dapat dimuat.'); return r.arrayBuffer() }).then(b => new Uint8Array(b))); return asset.get(u)! }
/** Font standar PDF hanya mendukung Latin: huruf beraksen diubah ke huruf dasarnya. */
const latin = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, '?').trim()

export interface PdfInput { guest: string; position?: string | null; company: string; token: string; code: string; mapsUrl?: string | null; seats?: SeatRef[] }

/** PDF personal: halaman 1-2 = undangan resmi (nama tamu + perusahaan ditulis di slot kosong), halaman 3 = QR Code registrasi + meja/kursi + tautan lokasi, halaman 4 = rundown.
 *  Dibangun dari PDF dasar vektor (scripts/build-invitation-assets.py): teks tetap tajam di zoom berapa pun, logo & piala resolusi tinggi. */
export async function buildInvitationPdf(o: PdfInput): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb, PDFName, PDFString } = await import('pdf-lib')
  const src = await PDFDocument.load(await load(brand('invitation-base.pdf'))), pdf = await PDFDocument.create()
  const times = await pdf.embedFont(StandardFonts.TimesRoman), sans = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const gold = rgb(0.851, 0.663, 0.29), white = rgb(1, 1, 1)
  pdf.setTitle('Official Invitation — Industropolis Batang Tenant Excellence Awards 2026'); pdf.setCreator('IBEX 2026 Committee'); pdf.setProducer('IBEX 2026 Committee')
  // urutan: cover, undangan personal, QR Code + lokasi, rundown (halaman dasar: 0 cover, 1 undangan, 2 rundown, 3 template QR)
  const [cover, inv, qp, prog] = await pdf.copyPages(src, [0, 1, 3, 2]); for (const p of [cover, inv, qp, prog]) pdf.addPage(p)

  // --- halaman 2: nama tamu, jabatan, perusahaan
  {
    const guest = latin(o.guest) || 'Valued Guest', company = latin(o.company), pos = latin(o.position || ''), maxW = W * 0.86
    const fit = (t: string, f: typeof times, size: number, min: number) => { let z = size; while (z > min && f.widthOfTextAtSize(t, z) > maxW) z -= 0.25; return z }
    const gs = fit(guest, times, W * (pos ? 0.041 : 0.046), 8), ny = pos ? 0.160 : 0.171
    inv.drawText(guest, { x: (W - times.widthOfTextAtSize(guest, gs)) / 2, y: H * (1 - ny) - gs * 0.3, size: gs, font: times, color: gold })
    if (pos) { const ps = fit(pos, times, W * 0.022, 6.5); inv.drawText(pos, { x: (W - times.widthOfTextAtSize(pos, ps)) / 2, y: H * (1 - 0.1855) - ps * 0.3, size: ps, font: times, color: rgb(0.93, 0.93, 0.93) }) }
    const cs = fit(company, sans, W * (pos ? 0.024 : 0.026), 6.5), cy = pos ? 0.2085 : 0.2037
    const lines = sans.widthOfTextAtSize(company, cs) <= maxW ? [company] : (() => {   // terlalu panjang: bagi dua baris di spasi terdekat tengah
      const mid = company.length / 2, sp = [...company.matchAll(/ /g)].map(m => m.index!).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0]
      return sp ? [company.slice(0, sp), company.slice(sp + 1)] : [company] })()
    lines.forEach((l, i) => inv.drawText(l, { x: (W - sans.widthOfTextAtSize(l, cs)) / 2, y: H * (1 - cy) - cs * 0.3 - i * cs * 1.25, size: cs, font: sans, color: white }))
  }

  // --- halaman 3: QR Code besar (modul tajam, margin putih lebar) + kode + tautan lokasi
  qp.drawRectangle({ x: W / 2 - 30, y: H - 80, width: 60, height: 1.2, color: gold })
  const t1 = 'REGISTRATION QR CODE', f1 = 9
  qp.drawText(t1, { x: (W - bold.widthOfTextAtSize(t1, f1)) / 2, y: H - 98, size: f1, font: bold, color: white })
  const png = await pdf.embedPng(await QRCode.toDataURL(o.token, { width: 1080, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } }))
  const q = 184, qx = (W - q) / 2, qy = H - 116 - q - 8
  qp.drawRectangle({ x: qx - 8, y: qy - 8, width: q + 16, height: q + 16, color: white, borderColor: gold, borderWidth: 2 })
  qp.drawImage(png, { x: qx, y: qy, width: q, height: q })
  // Tata letak (jarak dari atas halaman, pt): QR 124-308, kode, [meja & kursi], instruksi, tombol lokasi. Semua rata tengah.
  const code = o.code, cw = bold.widthOfTextAtSize(code, 13), top = H - (qy + q)   // top = 146
  qp.drawText(code, { x: (W - cw) / 2, y: qy - 28, size: 13, font: bold, color: gold })
  let cur = top + q + 36   // garis dasar kode dari atas halaman
  const rows = seatLines(o.seats)
  if (rows.length) {
    const fs = 10, lh = 14, pad = 5, tw = Math.max(...rows.map(r => sans.widthOfTextAtSize(r, fs))), bw = Math.min(W - 40, tw + 28), bh = rows.length * lh + pad * 2 - 2, bx = (W - bw) / 2, by = H - (cur + 9 + bh)
    qp.drawRectangle({ x: bx, y: by, width: bw, height: bh, borderColor: gold, borderWidth: 0.8, color: rgb(0.08, 0.16, 0.34) })
    rows.forEach((r, i) => qp.drawText(r, { x: (W - sans.widthOfTextAtSize(r, fs)) / 2, y: by + bh - pad - 9 - i * lh + 1, size: fs, font: sans, color: rgb(0.96, 0.88, 0.64) }))
    cur += 9 + bh + 16   // pill + jarak ke instruksi
  } else cur += 20
  const ins = 'Please present this QR code at the registration desk upon arrival.', iw = sans.widthOfTextAtSize(ins, 9)
  qp.drawText(ins, { x: (W - iw) / 2 + 0.5, y: H - cur - 0.5, size: 9, font: sans, color: rgb(0.01, 0.06, 0.18), opacity: 0.75 })   // bayangan tipis agar terbaca di atas langit terang
  qp.drawText(ins, { x: (W - iw) / 2, y: H - cur, size: 9, font: sans, color: white })
  if (o.mapsUrl) {
    const bw = 130, bh = 28, bx = (W - bw) / 2, by = H - (cur + 14 + bh), lbl = 'Open Location'
    qp.drawRectangle({ x: bx, y: by, width: bw, height: bh, borderColor: gold, borderWidth: 1.2, color: rgb(0.08, 0.16, 0.34) })
    qp.drawText(lbl, { x: bx + (bw - bold.widthOfTextAtSize(lbl, 10)) / 2, y: by + 9.5, size: 10, font: bold, color: rgb(0.96, 0.88, 0.64) })
    const link = pdf.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [bx, by, bx + bw, by + bh], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of(o.mapsUrl) } })
    qp.node.set(PDFName.of('Annots'), pdf.context.obj([pdf.context.register(link)]))
  }
  return pdf.save()
}

export const pdfFileName = (company: string) => `Undangan-${company.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '_').replace(/^_|_$/g, '').slice(0, 50) || 'tamu'}.pdf`
