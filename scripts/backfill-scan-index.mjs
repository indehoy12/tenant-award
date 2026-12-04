// Mengisi `token_hash` pada koleksi `overview` untuk undangan yang SUDAH dibuat sebelum pembaruan kecepatan scan.
// Dengan indeks ini, browser petugas mencocokkan QR langsung (tanpa menunggu server). Aman dijalankan berulang kali (idempoten).
// Tanpa menjalankan ini pun scan tetap benar: scan pertama tiap tenant lewat server (lebih lambat) lalu memperbaiki indeksnya sendiri.
// Pakai:  npm run backfill-scan      (file .env harus berisi FB_PROJECT_ID, FB_CLIENT_EMAIL, FB_PRIVATE_KEY, dan QR_SECRET yang SAMA dengan di Netlify)
import { initializeApp, cert } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { createHash, createHmac } from 'node:crypto'

const projectId = (process.env.FB_PROJECT_ID || process.env.VITE_FB_PROJECT_ID || '').trim(), clientEmail = (process.env.FB_CLIENT_EMAIL || '').trim()
const privateKey = (process.env.FB_PRIVATE_KEY || '').trim().replace(/^["']|["']$/g, '').replace(/\\n/g, '\n'), secret = process.env.QR_SECRET || ''
if (!projectId || !clientEmail || !privateKey || !secret) { console.error('Isi FB_PROJECT_ID, FB_CLIENT_EMAIL, FB_PRIVATE_KEY, dan QR_SECRET di file .env terlebih dahulu.'); process.exit(1) }
const db = getFirestore(initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) }))

// Harus identik dengan deriveToken + hashToken di netlify/lib/common.mts
const hash = (id, version) => createHash('sha256').update(createHmac('sha256', secret).update(`${id}:${version}`).digest('base64url')).digest('hex')

const invs = (await db.collection('invitations').where('is_active', '==', true).get()).docs
let done = 0, skipped = 0, batch = db.batch(), n = 0
for (const d of invs) {
  const i = d.data(), ov = db.collection('overview').doc(i.tenant_id)
  if (!(await ov.get()).exists) { skipped++; continue }   // tenant sudah dihapus: jangan membuat dokumen ringkasan baru
  batch.set(ov, { token_hash: hash(d.id, Number(i.token_version) || 1) }, { merge: true }); done++
  if (++n >= 400) { await batch.commit(); batch = db.batch(); n = 0 }
}
if (n) await batch.commit()
console.log(`Selesai: ${done} indeks scan diperbarui, ${skipped} dilewati (tenant sudah dihapus), dari ${invs.length} undangan aktif.`)
