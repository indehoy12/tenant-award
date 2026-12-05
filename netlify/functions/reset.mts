// Reset / pembersihan data uji coba secara massal (HANYA Superadmin). Aksi: counts | reset_checkin | reset_all
//  - reset_checkin : mengosongkan semua check-in (kehadiran + riwayat check-in) dan mengembalikan status perwakilan ke "terdaftar".
//                    Tenant, perwakilan, undangan, dan QR TETAP ADA (QR yang sudah discan bisa discan lagi). Log aktivitas (audit) tidak pernah dihapus.
//  - reset_all     : menghapus SEMUA tenant, perwakilan, undangan/QR, kehadiran, KURSI (alokasi + cadangan), dan log terkait. Akun pengguna, pengaturan acara, pengaturan sistem,
//                    dan MEJA (konfigurasi denah) tetap. Kursi wajib ikut dihapus, kalau tidak denah menampilkan meja "terisi" padahal tenant-nya sudah kosong.
// Kedua aksi menuntut kata konfirmasi yang diketik pengguna (diperiksa lagi di server) dan dicatat di log aktivitas.
import { json, configError, requireCaller, isResponse, audit, guard, nowIso } from '../lib/common.mts'

const COUNT_COLS = ['tenants', 'representatives', 'invitations', 'attendance', 'checkin_logs', 'rep_logs', 'distribution_logs', 'import_logs', 'seating_assignments'] as const
const CONFIRM = { reset_checkin: 'RESET', reset_all: 'HAPUS SEMUA' } as const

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
    for (const n of ['attendance', 'checkin_logs', 'rep_logs', 'representatives', 'overview', 'invitations', 'tokens', 'tenants', 'distribution_logs', 'import_logs', 'seating_assignments', 'seating_logs']) await wipe(n)
    await audit(c, 'reset_semua', 'pengaturan_sistem', 'Semua data tenant, undangan, dan check-in dihapus (reset uji coba)', { old: before })
    return json({ ok: true, deleted: before })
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
