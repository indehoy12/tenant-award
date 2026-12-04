import QRCode from 'qrcode'

/** Ukuran halaman undangan resmi (A5, satuan pt) */
const W = 419.528, H = 595.276
const asset = new Map<string, Promise<Uint8Array>>()
const load = (u: string) => { if (!asset.has(u)) asset.set(u, fetch(u).then(r => { if (!r.ok) throw new Error('Aset undangan tidak dapat dimuat.'); return r.arrayBuffer() }).then(b => new Uint8Array(b))); return asset.get(u)! }
/** Font standar PDF hanya mendukung Latin: huruf beraksen diubah ke huruf dasarnya. */
const latin = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, '?').trim()

export interface PdfInput { guest: string; position?: string | null; company: string; token: string; code: string; mapsUrl?: string | null }

/** PDF personal: halaman 1-3 = undangan resmi (nama tamu + perusahaan diganti), halaman 4 = QR Code registrasi + tautan lokasi. */
export async function buildInvitationPdf(o: PdfInput): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb, PDFName, PDFString } = await import('pdf-lib')
  const pdf = await PDFDocument.create(), times = await pdf.embedFont(StandardFonts.TimesRoman), sans = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const navy = rgb(3 / 255, 25 / 255, 74 / 255), gold = rgb(0.851, 0.663, 0.29), white = rgb(1, 1, 1)
  pdf.setTitle('Official Invitation — Industropolis Batang Tenant Excellence Awards 2026'); pdf.setCreator('IBEX 2026 Committee'); pdf.setProducer('IBEX 2026 Committee')

  for (const n of [1, 2, 3]) {
    const page = pdf.addPage([W, H]); page.drawImage(await pdf.embedJpg(await load(`/brand/inv-${n}.jpg`)), { x: 0, y: 0, width: W, height: H })
    if (n !== 2) continue
    const guest = latin(o.guest) || 'Valued Guest', company = latin(o.company), pos = latin(o.position || ''), maxW = W * 0.86
    const fit = (t: string, f: typeof times, size: number, min: number) => { let z = size; while (z > min && f.widthOfTextAtSize(t, z) > maxW) z -= 0.25; return z }
    const gs = fit(guest, times, W * (pos ? 0.041 : 0.046), 8), ny = pos ? 0.160 : 0.171
    page.drawText(guest, { x: (W - times.widthOfTextAtSize(guest, gs)) / 2, y: H * (1 - ny) - gs * 0.3, size: gs, font: times, color: gold })
    if (pos) { const ps = fit(pos, times, W * 0.022, 6.5); page.drawText(pos, { x: (W - times.widthOfTextAtSize(pos, ps)) / 2, y: H * (1 - 0.1855) - ps * 0.3, size: ps, font: times, color: rgb(0.93, 0.93, 0.93) }) }
    const cs = fit(company, sans, W * (pos ? 0.024 : 0.026), 6.5), cy = pos ? 0.2085 : 0.2037
    const lines = sans.widthOfTextAtSize(company, cs) <= maxW ? [company] : (() => {   // terlalu panjang: bagi dua baris di spasi terdekat tengah
      const mid = company.length / 2, sp = [...company.matchAll(/ /g)].map(m => m.index!).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0]
      return sp ? [company.slice(0, sp), company.slice(sp + 1)] : [company] })()
    lines.forEach((l, i) => page.drawText(l, { x: (W - sans.widthOfTextAtSize(l, cs)) / 2, y: H * (1 - cy) - cs * 0.3 - i * cs * 1.25, size: cs, font: sans, color: white }))
  }

  // Lembar tambahan minimalis: QR Code + tautan lokasi
  const qp = pdf.addPage([W, H]); qp.drawRectangle({ x: 0, y: 0, width: W, height: H, color: navy })
  qp.drawRectangle({ x: W / 2 - 30, y: H - 62, width: 60, height: 1.2, color: gold })
  const t1 = 'REGISTRATION QR CODE', f1 = 9
  qp.drawText(t1, { x: (W - bold.widthOfTextAtSize(t1, f1)) / 2, y: H - 84, size: f1, font: bold, color: white })
  const png = await pdf.embedPng(await QRCode.toDataURL(o.token, { width: 720, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } }))
  const q = 200, qx = (W - q) / 2, qy = H / 2 - 30
  qp.drawRectangle({ x: qx - 8, y: qy - 8, width: q + 16, height: q + 16, color: white, borderColor: gold, borderWidth: 2 })
  qp.drawImage(png, { x: qx, y: qy, width: q, height: q })
  const code = o.code, cw = bold.widthOfTextAtSize(code, 13)
  qp.drawText(code, { x: (W - cw) / 2, y: qy - 34, size: 13, font: bold, color: gold })
  const ins = 'Please present this QR code at the registration desk upon arrival.', iw = sans.widthOfTextAtSize(ins, 9)
  qp.drawText(ins, { x: (W - iw) / 2, y: qy - 56, size: 9, font: sans, color: white })
  if (o.mapsUrl) {
    const bw = 130, bh = 28, bx = (W - bw) / 2, by = qy - 110, lbl = 'Open Location'
    qp.drawRectangle({ x: bx, y: by, width: bw, height: bh, borderColor: gold, borderWidth: 1.2, color: rgb(0.08, 0.16, 0.34) })
    qp.drawText(lbl, { x: bx + (bw - bold.widthOfTextAtSize(lbl, 10)) / 2, y: by + 9.5, size: 10, font: bold, color: rgb(0.96, 0.88, 0.64) })
    const link = pdf.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [bx, by, bx + bw, by + bh], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of(o.mapsUrl) } })
    qp.node.set(PDFName.of('Annots'), pdf.context.obj([pdf.context.register(link)]))
  }
  return pdf.save()
}

export const pdfFileName = (company: string) => `Undangan-${company.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '_').replace(/^_|_$/g, '').slice(0, 50) || 'tamu'}.pdf`
