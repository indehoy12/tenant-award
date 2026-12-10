import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import QRCode from 'qrcode'

/** Undangan 3 halaman; QR di halaman tersendiri (koordinat = piksel gambar 780x1386). */
export async function golfPdf(id: string, name: string) {
  const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.HelveticaBold)
  const text = name.toUpperCase().replace(/[^\x20-\x7e\xa0-\xff]/g, ''), gold = rgb(1, 0.85, 0.4), white = rgb(1, 1, 1)
  // halaman 1 undangan (nama), halaman 2 QR, halaman 3 susunan acara
  for (const file of ['p1', 'qr', 'p2']) {
    const img = await pdf.embedJpg(await (await fetch(`/golf/${file}.jpg`)).arrayBuffer())
    const page = pdf.addPage([img.width, img.height]); page.drawImage(img, { x: 0, y: 0 })
    const center = (t: string, y: number, max: number, color = white) => {
      const size = Math.min(max, 640 / font.widthOfTextAtSize(t, 1))
      page.drawText(t, { x: (img.width - font.widthOfTextAtSize(t, size)) / 2, y: img.height - y, size, font, color })
    }
    if (file === 'p1') page.drawText(text, { x: 195, y: img.height - 601, size: Math.min(26, 385 / font.widthOfTextAtSize(text, 1)), font, color: gold })
    if (file === 'qr') {
      const qr = await pdf.embedPng(await QRCode.toDataURL(`${location.origin}/golf/${id}`, { margin: 3, width: 800 }))
      center('REGISTRATION QR CODE', 370, 24, gold)
      page.drawImage(qr, { x: (img.width - 200) / 2, y: img.height - 585, width: 200, height: 200 })
      center(text, 618, 28, gold)
      center('Please present this QR code at the registration desk.', 642, 17)
    }
  }
  return new Blob([await pdf.save() as BlobPart], { type: 'application/pdf' })
}
export async function downloadGolf(id: string, name: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(await golfPdf(id, name))
  a.download = `Undangan Golf IBEX - ${name.replace(/[\\/:*?"<>|]/g, '')}.pdf`; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
