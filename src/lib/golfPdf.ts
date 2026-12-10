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

/** Lembar undangan sebagai gambar (nama tamu + QR sudah tercetak), sama persis dengan isi PDF; dipakai halaman tautan agar langsung tampil sebagai undangan. */
export async function golfPages(key: string, name: string): Promise<string[]> {
  const load = (src: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Gambar undangan gagal dimuat.')); i.src = src })
  const text = name.toUpperCase().replace(/[^\x20-\x7e\xa0-\xff]/g, ''), gold = '#ffd966', white = '#ffffff', FONT = 'Helvetica, Arial, "Liberation Sans", sans-serif'
  const qr = await load(await QRCode.toDataURL(`${location.origin}/golf/${key}`, { margin: 3, width: 800 }))
  const out: string[] = []
  for (const file of ['p1', 'qr', 'p2']) {
    const img = await load(`/golf/${file}.jpg`), cv = document.createElement('canvas'); cv.width = img.naturalWidth; cv.height = img.naturalHeight
    const x = cv.getContext('2d')!; x.drawImage(img, 0, 0); x.textBaseline = 'alphabetic'
    const w1 = (t: string) => { x.font = `bold 100px ${FONT}`; return x.measureText(t).width / 100 }   // lebar teks pada ukuran 1
    const center = (t: string, y: number, max: number, color: string) => { const size = Math.min(max, 640 / w1(t)), left = (cv.width - w1(t) * size) / 2; x.font = `bold ${size}px ${FONT}`; x.fillStyle = color; x.fillText(t, left, y) }   // w1() mengubah font, jadi harus dipanggil SEBELUM font final diset
    if (file === 'p1') { const size = Math.min(26, 385 / w1(text)); x.font = `bold ${size}px ${FONT}`; x.fillStyle = gold; x.fillText(text, 195, 601) }
    if (file === 'qr') {
      center('REGISTRATION QR CODE', 370, 24, gold)
      x.fillStyle = '#fff'; x.fillRect((cv.width - 200) / 2, 385, 200, 200); x.drawImage(qr, (cv.width - 200) / 2, 385, 200, 200)
      center(text, 618, 28, gold); center('Please present this QR code at the registration desk.', 642, 17, white)
    }
    out.push(cv.toDataURL('image/jpeg', 0.92))
  }
  return out
}
