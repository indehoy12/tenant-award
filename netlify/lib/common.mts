// Bagian bersama Netlify Functions: Firebase Admin (Firestore + Auth), autentikasi pemanggil, token QR, audit.
// SEMUA penulisan data dilakukan di sini (server). Aturan Firestore (firestore.rules) hanya mengizinkan browser MEMBACA.
import { initializeApp, getApps, cert } from 'firebase-admin/app'
import { getFirestore, type Firestore, type DocumentReference, type WriteBatch } from 'firebase-admin/firestore'
import { getAuth, type Auth } from 'firebase-admin/auth'
import { createHash, createHmac, randomInt } from 'node:crypto'
import { CODE_ALPHABET } from '../../shared/codes.ts'

export type Role = 'superadmin' | 'admin' | 'petugas'
/** Cakupan akses akun: Tenant Award, Golf, atau keduanya. Superadmin selalu 'all'. Akun lama tanpa field ini dianggap 'all'. */
export type Access = 'all' | 'tenant' | 'golf'
export const ACCESS: Access[] = ['all', 'tenant', 'golf']
export interface Profile { id: string; full_name: string; email: string; role: Role; access?: Access; is_active: boolean; created_at?: string; updated_at?: string }
export const accessOf = (p: { role: string; access?: string }): Access => p.role === 'superadmin' ? 'all' : (ACCESS as string[]).includes(p.access || '') ? p.access as Access : 'all'

export const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

/** Galat yang pesannya aman ditampilkan ke pengguna. */
export class HttpError extends Error { constructor(m: string, public status = 400) { super(m) } }
/** Membungkus handler agar HttpError menjadi respons JSON yang rapi (galat lain dicatat dan disamarkan). */
export const guard = async (fn: () => Promise<Response>): Promise<Response> => {
  try { return await fn() } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status)
    console.error('Galat tak terduga:', e); return json({ error: 'Terjadi kesalahan di server. Coba lagi; bila berulang, hubungi Superadmin.' }, 500)
  }
}

const FB_PID = () => (process.env.FB_PROJECT_ID || process.env.VITE_FB_PROJECT_ID || '').trim()
const FB_EMAIL = () => (process.env.FB_CLIENT_EMAIL || '').trim()
/** Kunci privat boleh diisi dengan \n literal (umum di Netlify) atau baris baru asli, dengan/ tanpa tanda kutip. */
const FB_KEY = () => (process.env.FB_PRIVATE_KEY || '').trim().replace(/^["']|["']$/g, '').replace(/\\n/g, '\n')

export const configError = (extra: string[] = []): Response | null => {
  const have: Record<string, string> = { FB_PROJECT_ID: FB_PID(), FB_CLIENT_EMAIL: FB_EMAIL(), FB_PRIVATE_KEY: FB_KEY(), QR_SECRET: process.env.QR_SECRET || '' }
  for (const k of extra) have[k] = process.env[k] || ''
  const miss = Object.keys(have).filter(k => !have[k])
  return miss.length ? json({ error: `Konfigurasi server belum lengkap: ${miss.join(', ')}.` }, 500) : null
}

const app = () => getApps()[0] ?? initializeApp({ credential: cert({ projectId: FB_PID(), clientEmail: FB_EMAIL(), privateKey: FB_KEY() }) })
let configured = false
export const fdb = (): Firestore => {
  const d = getFirestore(app())
  if (!configured) { try { d.settings({ ignoreUndefinedProperties: true }) } catch { /* sudah diatur */ } configured = true }
  return d
}
export const fauth = (): Auth => getAuth(app())

export const nowIso = () => new Date().toISOString()

export interface Caller { uid: string; profile: Profile; db: Firestore; auth: Auth; ip: string; ua: string }
export const clientIp = (req: Request) =>
  req.headers.get('x-nf-client-connection-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || ''

// Profil pemanggil di-cache sangat singkat (per instance fungsi) agar tiap permintaan tidak selalu menunggu satu pembacaan database.
// Perubahan akun lewat fungsi `users` langsung mengosongkan cache; di instance lain, perubahan berlaku paling lama PROFILE_TTL_MS.
const PROFILE_TTL_MS = 8000
const profileCache = new Map<string, { at: number; p: FirebaseFirestore.DocumentData | undefined }>()
export const clearProfileCache = () => profileCache.clear()

/** Memeriksa token login + role + status akun aktif. Mengembalikan Caller atau Response error. */
export async function requireCaller(req: Request, roles: Role[], scope: 'tenant' | 'golf' | 'any' = 'tenant'): Promise<Caller | Response> {
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!jwt) return json({ error: 'Sesi login tidak ditemukan. Silakan login ulang.' }, 401)
  const auth = fauth(); let uid: string
  try { uid = (await auth.verifyIdToken(jwt)).uid } catch { return json({ error: 'Sesi login tidak valid. Silakan login ulang.' }, 401) }
  const db = fdb(); let p: FirebaseFirestore.DocumentData | undefined
  const hit = profileCache.get(uid)
  if (hit && Date.now() - hit.at < PROFILE_TTL_MS) p = hit.p
  else { p = (await db.collection('users').doc(uid).get()).data(); profileCache.set(uid, { at: Date.now(), p }); if (profileCache.size > 200) profileCache.clear() }
  if (!p || !p.is_active) return json({ error: 'Akun tidak aktif.' }, 403)
  if (!roles.includes(p.role as Role)) return json({ error: 'Anda tidak berwenang melakukan tindakan ini.' }, 403)
  const acc = accessOf(p as Profile)   // pemisahan Tenant Award vs Golf: default fungsi = 'tenant'; fungsi Golf memakai 'golf'; 'any' = lintas modul
  if (scope !== 'any' && acc !== 'all' && acc !== scope) return json({ error: `Akun Anda tidak memiliki akses ke modul ${scope === 'golf' ? 'Golf' : 'Tenant Award'}.` }, 403)
  return { uid, profile: { ...(p as Profile), id: uid }, db, auth, ip: clientIp(req), ua: (req.headers.get('user-agent') || '').slice(0, 300) }
}
export const isResponse = (x: unknown): x is Response => x instanceof Response

/** Token QR diturunkan dari rahasia server, jadi tidak perlu disimpan; yang disimpan hanya hash-nya (koleksi `tokens`, tidak bisa dibaca browser). */
export const deriveToken = (invitationId: string, version: number) =>
  createHmac('sha256', process.env.QR_SECRET || '').update(`${invitationId}:${version}`).digest('base64url')
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')
export const newCode = () => {
  const p = () => Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')
  return `TA-${p()}-${p()}`
}

export const siteUrl = (req: Request) => (process.env.SITE_URL || process.env.URL || new URL(req.url).origin).replace(/\/$/, '')
export const invitationLink = (req: Request, token: string) => `${siteUrl(req)}/undangan/${token}`

/** Tautan undangan yang mudah dibaca: /undangan/<nama>-<jabatan>-<perusahaan>-<kunci>. Hanya <kunci> (10 karakter acak, diturunkan dari rahasia server)
 *  yang dipakai untuk mencari undangan; bagian nama hanya hiasan, jadi mengubah data tenant tidak mematikan tautan yang sudah dikirim.
 *  Kunci ikut berubah saat QR dibuat ulang, sehingga tautan lama otomatis tidak berlaku (sama seperti QR lama). Isi QR sendiri tetap token. */
const KEY_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789'
export const KEY_RE = /^[a-z2-9]{10}$/
export const linkKey = (invitationId: string, version: number) => {
  const h = createHmac('sha256', process.env.QR_SECRET || '').update(`link:${invitationId}:${version}`).digest()
  return Array.from({ length: 10 }, (_, i) => KEY_CHARS[h[i] % KEY_CHARS.length]).join('')
}
export const slugify = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' dan ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
export function invitationSlug(t: { contact_name?: string | null; position?: string | null; company_name?: string | null }, key: string) {
  let base = ''
  for (const p of [String(t.contact_name || '').split(',')[0], t.position, t.company_name].map(x => slugify(String(x || ''))).filter(Boolean)) {   // gelar setelah koma ("Budi, S.T.") tidak dipakai
    const next = base ? `${base}-${p}` : p
    if (next.length > 70) { if (!base) base = next.slice(0, 70).replace(/-+$/, ''); break }   // terlalu panjang: berhenti di kata terakhir yang masih muat
    base = next
  }
  let slug = `${base || 'undangan'}-${key}`
  if (slug.length === 43) slug = `u-${slug}`   // jangan pernah sepanjang token QR (43) supaya tidak tertukar
  return slug
}
export const invitationSlugLink = (req: Request, t: Parameters<typeof invitationSlug>[0], invitationId: string, version: number) =>
  `${siteUrl(req)}/undangan/${invitationSlug(t, linkKey(invitationId, version))}`

/** Modul yang tidak ditampilkan kepada Admin biasa (hanya Superadmin). Disimpan sebagai penanda pada tiap catatan audit. */
const SUPER_ONLY_MODULES = ['pengguna', 'pengaturan_sistem', 'auth']
export const adminVisible = (module: string) => !SUPER_ONLY_MODULES.includes(module)

type Actor = { db: Firestore; ip?: string; ua?: string; profile?: Profile }
/** Catatan audit dari backend. Tidak pernah memuat password / token / API key. Hanya menambah dokumen baru; tidak pernah mengubah atau menghapus. */
export function auditData(c: Actor, action: string, module: string, description: string, extra: { old?: unknown; new?: unknown; reason?: string } = {}) {
  const p = c.profile
  return {
    user_id: p?.id ?? null, user_name: p?.full_name ?? null, user_role: p?.role ?? null, action: action.slice(0, 60), module: module.slice(0, 60), description: description.slice(0, 500),
    old_data: extra.old ?? null, new_data: extra.new ?? null, reason: extra.reason ?? null, ip_address: c.ip || null, user_agent: c.ua || null,
    admin_visible: adminVisible(module), created_at: nowIso(),
  }
}
export async function audit(c: Actor, action: string, module: string, description: string, extra: { old?: unknown; new?: unknown; reason?: string } = {}) {
  await c.db.collection('activity_logs').add(auditData(c, action, module, description, extra))
}
/** Audit perubahan data (pengganti pemicu audit di SQL): insert | update | delete. Update tanpa perubahan nyata tidak dicatat. */
export async function auditRow(c: Actor, module: string, table: string, op: 'insert' | 'update' | 'delete', old: unknown, nw: unknown, reason?: string) {
  if (op === 'update' && JSON.stringify(old) === JSON.stringify(nw)) return
  await audit(c, op, module, `${table} ${op}`, { old, new: nw, reason })
}

/** Penulis batch yang otomatis membagi menjadi beberapa commit (batas Firestore 500 operasi per batch). */
export class BatchWriter {
  private b: WriteBatch; private n = 0
  constructor(private db: Firestore) { this.b = db.batch() }
  private async tick() { if (++this.n >= 400) { await this.b.commit(); this.b = this.db.batch(); this.n = 0 } }
  async set(ref: DocumentReference, data: Record<string, unknown>, merge = false) { if (merge) this.b.set(ref, data, { merge: true }); else this.b.set(ref, data); await this.tick() }
  async update(ref: DocumentReference, data: Record<string, unknown>) { this.b.update(ref, data); await this.tick() }
  async delete(ref: DocumentReference) { this.b.delete(ref); await this.tick() }
  async flush() { if (this.n) { await this.b.commit(); this.n = 0; this.b = this.db.batch() } }
}

export async function getSettings(db: Firestore): Promise<Record<string, unknown>> {
  const s = await db.collection('settings').doc('main').get(); return (s.data() as Record<string, unknown>) || {}
}
export interface EventRow {
  event_name: string; description: string | null; event_date: string | null; start_time: string | null; end_time: string | null
  venue_name: string | null; venue_address: string | null; google_maps_url: string | null; logo_url: string | null; banner_url: string | null
  subtitle: string | null; programme: { time: string; title: string; desc?: string; highlight?: boolean }[] | null
}
export async function getEvent(db: Firestore) {
  const s = await db.collection('event').doc('main').get(); return (s.exists ? s.data() : null) as EventRow | null
}
