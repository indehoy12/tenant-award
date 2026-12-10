// Reset / pembersihan data uji coba secara massal (HANYA Superadmin). Aksi: counts | reset_checkin | reset_all
//  - reset_checkin : mengosongkan semua check-in (kehadiran + riwayat check-in) dan mengembalikan status perwakilan ke "terdaftar".
//                    Tenant, perwakilan, undangan, dan QR TETAP ADA (QR yang sudah discan bisa discan lagi). Log aktivitas (audit) tidak pernah dihapus.
//  - reset_all     : tenant yang undangannya SUDAH TERKIRIM (email/WhatsApp) dipertahankan beserta undangan, QR, perwakilan, dan riwayatnya
//                    (hanya mejanya yang dikosongkan, kecuali sudah check-in). Selain itu menghapus SEMUA tenant, perwakilan, undangan/QR, kehadiran, KURSI (alokasi + cadangan), dan log terkait. Akun pengguna, pengaturan acara, pengaturan sistem,
//                    dan MEJA (konfigurasi denah) tetap. Kursi wajib ikut dihapus, kalau tidak denah menampilkan meja "terisi" padahal tenant-nya sudah kosong.
// Kedua aksi menuntut kata konfirmasi yang diketik pengguna (diperiksa lagi di server) dan dicatat di log aktivitas.
import { sentIds } from '../../shared/syncplan.ts'
import { json, configError, requireCaller, isResponse, audit, guard, nowIso } from '../lib/common.mts'

const COUNT_COLS = ['tenants', 'representatives', 'invitations', 'attendance', 'checkin_logs', 'rep_logs', 'distribution_logs', 'import_logs', 'seating_assignments'] as const
const CONFIRM = { reset_checkin: 'RESET', reset_all: 'HAPUS SEMUA' } as const

/** Menghapus semua data tenant KECUALI yang undangannya sudah terkirim. Penempatan meja dikosongkan agar bisa diisi lewat import ulang. */
export async function wipeExceptSent(db: FirebaseFirestore.Firestore) {
  const [tn, inv, at] = await Promise.all(['tenants', 'invitations', 'attendance'].map(n => db.collection(n).get()))
  const alive = new Set(tn.docs.filter(d => !d.data().deleted_at).map(d => d.id))
  const keep = new Set([...sentIds(inv.docs.map(d => d.data() as Parameters<typeof sentIds>[0][number]))].filter(id => alive.has(id)))
  const keptInv = new Set(inv.docs.filter(d => keep.has(d.data().tenant_id)).map(d => d.id)), checked = new Set(at.docs.map(d => d.id).filter(id => keep.has(id)))
  const w = db.bulkWriter()
  const drop = async (name: string, stay: (id: string, x: FirebaseFirestore.DocumentData) => boolean) => { for (const d of (await db.collection(name).get()).docs) if (!stay(d.id, d.data())) void w.delete(d.ref) }
  for (const n of ['tenants', 'overview', 'attendance']) await drop(n, id => keep.has(id))
  for (const n of ['invitations', 'representatives', 'checkin_logs', 'rep_logs', 'distribution_logs']) await drop(n, (_, x) => keep.has(x.tenant_id))
  await drop('tokens', (_, x) => keptInv.has(x.invitation_id))
  await drop('seating_assignments', (_, x) => checked.has(x.tenant_id))
  for (const n of ['import_logs', 'seating_logs']) await drop(n, () => false)
  await w.close()
  return keep.size
}

export default (req: Request) => guard(async () => {
  if (req.method !== 'POST') return json({ error: 'Metode tidak didukung.' }, 405)
  const cfg = configError(); if (cfg) return cfg
  const c = await requireCaller(req, ['superadmin']); if (isResponse(c)) return c
  const b = await req.json().catch(() => ({})) as { action?: string; confirm?: string }
  const db = c.db

  if (b.action === 'counts') {
    const out: Record<string, number> = {}
    await Promise.all(COUNT_COLS.map(async n => { out[n] = (await db.collection(n).count().get()).data().count }))
    return json(out)
  }

  if (b.action !== 'reset_checkin' && b.action !== 'reset_all') return json({ error: 'Aksi tidak dikenal.' }, 400)
  if (String(b.confirm || '').trim().toUpperCase() !== CONFIRM[b.action]) return json({ error: `Kata konfirmasi salah. Ketik ${CONFIRM[b.action]} untuk melanjutkan.` }, 400)

  const wipe = async (name: string) => { await db.recursiveDelete(db.collection(name)) }

  if (b.action === 'reset_all') {
    const before: Record<string, number> = {}
    await Promise.all(COUNT_COLS.map(async n => { before[n] = (await db.collection(n).count().get()).data().count }))
    const kept = await wipeExceptSent(db)
    await audit(c, 'reset_semua', 'pengaturan_sistem', `Data tenant dihapus; ${kept} tenant yang undangannya sudah terkirim dipertahankan`, { old: before })
    return json({ ok: true, deleted: before, kept })
  }

  // reset_checkin
  const [attC, logC] = await Promise.all([db.collection('attendance').count().get(), db.collection('checkin_logs').count().get()])
  const w = db.bulkWriter()
  await wipe('attendance'); await wipe('checkin_logs')
  for (const t of ['ubah_status', 'digantikan']) for (const d of (await db.collection('rep_logs').where('activity_type', '==', t).get()).docs) void w.delete(d.ref)
  const perTenant = new Map<string, number>(), ts = nowIso()
  for (const d of (await db.collection('representatives').get()).docs) {
    const r = d.data(); perTenant.set(r.tenant_id, (perTenant.get(r.tenant_id) || 0) + 1)
    if (r.attendance_status !== 'terdaftar') void w.update(d.ref, { attendance_status: 'terdaftar', updated_at: ts })
  }
  for (const d of (await db.collection('overview').get()).docs) void w.update(d.ref, { checked_in: false, checked_in_at: null, checked_in_by_name: null, names_count: perTenant.get(d.id) || 0, present_count: 0, absent_count: 0, adjusted_count: 0, final_count: 0 })
  await w.close()
  await audit(c, 'reset_checkin', 'pengaturan_sistem', 'Semua data check-in direset (uji coba)', { old: { kehadiran: attC.data().count, riwayat_checkin: logC.data().count } })
  return json({ ok: true, deleted: { attendance: attC.data().count, checkin_logs: logC.data().count } })
})
