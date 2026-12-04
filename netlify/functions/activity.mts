// Audit log. Aksi: list (Admin: hanya aktivitas operasional; Superadmin: semua) | log (semua staf; mis. catatan export laporan)
// Dibaca lewat server karena filter per role tidak bisa dijamin oleh aturan Firestore pada daftar besar.
import { json, configError, requireCaller, isResponse, audit, guard } from '../lib/common.mts'

export default (req: Request) => guard(async () => {
  if (req.method !== 'POST') return json({ error: 'Metode tidak didukung.' }, 405)
  const cfg = configError(); if (cfg) return cfg
  const b = await req.json().catch(() => ({})) as { action?: string; limit?: number; log?: string; module?: string; description?: string; data?: unknown }
  const c = await requireCaller(req, b.action === 'log' ? ['superadmin', 'admin', 'petugas'] : ['superadmin', 'admin']); if (isResponse(c)) return c
  if (b.action === 'log') {
    await audit(c, String(b.log || '').slice(0, 60) || 'aktivitas', String(b.module || 'umum').slice(0, 60), String(b.description || '').slice(0, 500), { new: b.data })
    return json({ ok: true })
  }
  if (b.action === 'list') {
    const limit = Math.max(1, Math.min(Math.floor(Number(b.limit) || 100), 5000)), isSuper = c.profile.role === 'superadmin'
    const s = await c.db.collection('activity_logs').orderBy('created_at', 'desc').limit(isSuper ? limit : Math.min(limit * 2 + 20, 5000)).get()
    const rows = s.docs.map(d => { const { admin_visible, ...x } = d.data(); return { visible: admin_visible !== false, row: { id: d.id, ...x } } })
    return json({ rows: rows.filter(r => isSuper || r.visible).slice(0, limit).map(r => r.row) })
  }
  return json({ error: 'Aksi tidak dikenal.' }, 400)
})
