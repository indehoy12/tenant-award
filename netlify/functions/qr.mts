// Gambar QR publik: /qr/<token>.png - dipakai Fonnte sebagai lampiran gambar WhatsApp (sama seperti sistem seminar).
// Token sama dengan yang ada di tautan undangan, jadi tidak membuka data baru; fungsi ini tidak membaca database.
import QRCode from 'qrcode'
import { TOKEN_RE } from '../../shared/codes.ts'

export default async (req: Request, context: { params?: Record<string, string> }) => {
  const token = String(context.params?.file || new URL(req.url).pathname.split('/').pop() || '').replace(/\.png$/i, '')
  if (!TOKEN_RE.test(token)) return new Response('Not found', { status: 404 })
  const png = await QRCode.toBuffer(token, { width: 700, margin: 2 })
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable' } })
}

export const config = { path: '/qr/:file' }
