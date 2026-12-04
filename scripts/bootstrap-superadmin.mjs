// Menyiapkan database Firestore dan membuat akun Superadmin PERTAMA secara aman (PRD 6.2). Dijalankan lokal oleh pemilik proyek, bukan lewat web.
// Syarat: file .env berisi FB_PROJECT_ID, FB_CLIENT_EMAIL, FB_PRIVATE_KEY (kunci service account Firebase); Firestore dan Authentication (Email/Password) sudah diaktifkan.
// Pakai:  npm run bootstrap
import { initializeApp, cert } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { getAuth } from 'firebase-admin/auth'
import readline from 'node:readline'

const projectId = (process.env.FB_PROJECT_ID || process.env.VITE_FB_PROJECT_ID || '').trim(), clientEmail = (process.env.FB_CLIENT_EMAIL || '').trim()
const privateKey = (process.env.FB_PRIVATE_KEY || '').trim().replace(/^["']|["']$/g, '').replace(/\\n/g, '\n')
if (!projectId || !clientEmail || !privateKey) { console.error('Isi FB_PROJECT_ID, FB_CLIENT_EMAIL, dan FB_PRIVATE_KEY di file .env terlebih dahulu.'); process.exit(1) }
const app = initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) })
const db = getFirestore(app), auth = getAuth(app)

const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
const ask = (q, secret = false) => new Promise(res => {
  if (!secret) return rl.question(q, res)
  const w = rl._writeToOutput; process.stdout.write(q); rl._writeToOutput = () => {}
  rl.question('', a => { rl._writeToOutput = w; process.stdout.write('\n'); res(a) })
})

let existing
try { existing = await db.collection('users').where('role', '==', 'superadmin').limit(1).get() }
catch (e) { console.error('Gagal membaca Firestore. Pastikan Firestore Database sudah dibuat di Firebase Console dan kunci service account benar.\n', e.message); process.exit(1) }
if (!existing.empty) { console.error('Sudah ada Superadmin. Buat akun lain lewat aplikasi (menu Manajemen Pengguna).'); process.exit(1) }

const full_name = (await ask('Nama lengkap Superadmin: ')).trim()
const email = (await ask('Email: ')).trim().toLowerCase()
const password = await ask('Password (min. 10 karakter): ', true)
rl.close()
if (!full_name || !/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(email) || password.length < 10) { console.error('Data tidak valid.'); process.exit(1) }

let uid
try { uid = (await auth.createUser({ email, password, displayName: full_name, emailVerified: true })).uid }
catch (e) { console.error('Gagal membuat akun login. Pastikan Authentication > Sign-in method > Email/Password sudah diaktifkan.\n', e.message); process.exit(1) }
const ts = new Date().toISOString()
await db.collection('users').doc(uid).set({ full_name, email, role: 'superadmin', is_active: true, created_at: ts, updated_at: ts })

// Data awal acara (dari undangan IBEX 2026) dan pengaturan sistem. Hanya dibuat bila belum ada; semuanya dapat diedit di menu Pengaturan.
const ev = db.collection('event').doc('main')
if (!(await ev.get()).exists) await ev.set({
  id: 'main', event_name: 'Industropolis Batang Tenant Excellence Awards 2026', subtitle: 'Gala Dinner',
  description: 'Gala dinner and awards presentation honouring tenant excellence across five categories.',
  event_date: '2026-12-11', start_time: '17:30', end_time: '21:30', venue_name: 'Nusantara Ballroom',
  venue_address: 'Marketing Gallery, Level 2\nKawasan Industri Terpadu Batang', google_maps_url: null, logo_url: null, banner_url: null,
  programme: [
    { time: '5:30–6:30 PM', title: 'Registration & Networking', desc: 'Welcome drinks and photo booth' },
    { time: '6:30–7:05 PM', title: 'Opening Performance & Ceremony', desc: 'Batik Gringsing dance and Indonesia Raya' },
    { time: '7:05–7:35 PM', title: 'Brand Introduction & Opening Remarks', desc: 'Corporate profile video and remarks by the President Director' },
    { time: '7:35–8:25 PM', title: 'Awards Presentation', desc: 'Nominee announcements and trophy presentations across five categories', highlight: true },
    { time: '8:25–8:35 PM', title: 'Group Photo', desc: 'Award winners, Board of Directors and judging panel' },
    { time: '8:35–9:20 PM', title: 'Gala Dinner & Entertainment', desc: 'Live acoustic music and guest performance' },
    { time: '9:20–9:30 PM', title: 'Closing & Networking', desc: 'Closing remarks and informal networking' },
  ], created_at: ts, updated_at: ts })
const st = db.collection('settings').doc('main')
if (!(await st.get()).exists) await st.set({ mail_from_name: 'Industropolis Batang Tenant Excellence Awards', mail_delay_seconds: 20, wa_enabled: true, wa_send_image: true, wa_delay_seconds: 5, usb_scan_suffix: 'enter', updated_at: ts })
await db.collection('activity_logs').add({ user_id: uid, user_name: full_name, user_role: 'superadmin', action: 'bootstrap_superadmin', module: 'pengguna', description: `Superadmin pertama dibuat (${email})`, old_data: null, new_data: null, reason: null, ip_address: null, user_agent: null, admin_visible: false, created_at: ts })
console.log(`\nSelesai. Superadmin ${email} dibuat dan data awal acara disiapkan. Silakan login di aplikasi.`)
