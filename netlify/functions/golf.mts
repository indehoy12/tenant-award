// Golf (12 Des 2026): terpisah dari Tenant Award; koleksi `golf_guests` hanya diakses lewat fungsi ini.
import { randomBytes } from 'node:crypto'
import { json, configError, requireCaller, isResponse, nowIso, guard, fdb, HttpError } from '../lib/common.mts'
const ID = /^[a-f0-9]{24}$/

export default async (req: Request) => guard(async () => {
  const bad = configError(); if (bad) return bad
  if (req.method === 'GET') {   // publik: hanya nama
    const id = new URL(req.url).searchParams.get('id') || ''
    const g = ID.test(id) ? (await fdb().collection('golf_guests').doc(id).get()).data() : undefined
    return g ? json({ name: g.name }) : json({ error: 'Undangan tidak ditemukan.' }, 404)
  }
  const b = await req.json()
  if (b.action === 'rsvp') {   // publik: formulir konfirmasi; tidak mengembalikan id/link undangan
    const name = String(b.name || '').trim().slice(0, 40), company = String(b.company || '').trim().slice(0, 60)
    if (!name || !['ikut', 'tidak'].includes(b.rsvp)) throw new HttpError('Isi nama dan pilihan kehadiran.')
    const col = fdb().collection('golf_guests'), docs = (await col.get()).docs
    const old = docs.find(d => String(d.data().name).toLowerCase() === name.toLowerCase())
    const data = { rsvp: b.rsvp, rsvp_at: nowIso(), ...(company ? { company } : {}) }
    if (old) await col.doc(old.id).update(data)
    else if (docs.length >= 600) throw new HttpError('Formulir sudah penuh. Hubungi panitia.')
    else await col.doc(randomBytes(12).toString('hex')).set({ name, created_at: nowIso(), checked_in_at: null, ...data })
    return json({ ok: true })
  }
  const c = await requireCaller(req, ['superadmin', 'admin', 'petugas']); if (isResponse(c)) return c
  const col = c.db.collection('golf_guests'), admin = c.profile.role !== 'petugas'
  if (b.action === 'list') return json({ guests: (await col.orderBy('name').get()).docs.map(d => ({ id: d.id, ...d.data() })) })
  if (b.action === 'checkin') {
    if (!ID.test(b.id)) throw new HttpError('QR bukan undangan golf.')
    return c.db.runTransaction(async t => {
      const ref = col.doc(b.id), g = (await t.get(ref)).data()
      if (!g) throw new HttpError('Tamu tidak ditemukan.', 404)
      if (!g.checked_in_at) t.update(ref, { checked_in_at: nowIso(), checked_in_by: c.profile.full_name })
      return json({ name: g.name, already: g.checked_in_at || null })
    })
  }
  if (!admin) throw new HttpError('Anda tidak berwenang.', 403)
  if (b.action === 'add_one') {
    const t = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)
    const name = t(b.name, 40); if (!name) throw new HttpError('Nama tamu wajib diisi.')
    if ((await col.get()).docs.some(d => String(d.data().name).toLowerCase() === name.toLowerCase())) throw new HttpError('Nama itu sudah ada di daftar tamu.', 409)
    let wa = t(b.wa, 30).replace(/\D/g, ''); if (wa.startsWith('0')) wa = '62' + wa.slice(1); else if (wa.startsWith('8')) wa = '62' + wa
    await col.doc(randomBytes(12).toString('hex')).set({ name, company: t(b.company, 60), position: t(b.position, 60), wa, created_at: nowIso(), checked_in_at: null })
    return json({ ok: true })
  }
  if (b.action === 'add') {
    const names = (b.names as string[]).map(n => String(n).trim().slice(0, 40)).filter(Boolean).slice(0, 400)
    const have = new Set((await col.get()).docs.map(d => String(d.data().name).toLowerCase()))
    const fresh = names.filter(n => !have.has(n.toLowerCase()) && !!have.add(n.toLowerCase()))
    const w = c.db.batch()
    for (const name of fresh) w.set(col.doc(randomBytes(12).toString('hex')), { name, created_at: nowIso(), checked_in_at: null })
    await w.commit(); return json({ added: fresh.length, skipped: names.length - fresh.length })
  }
  if ((b.action === 'uncheck' || b.action === 'rename') && ID.test(b.id)) {
    const ref = col.doc(b.id)
    if (!(await ref.get()).data()) throw new HttpError('Tamu sudah dihapus. Muat ulang halaman.', 404)
    if (b.action === 'uncheck') { await ref.update({ checked_in_at: null, checked_in_by: null }); return json({ ok: true }) }
    const name = String(b.name || '').trim().slice(0, 40); if (!name) throw new HttpError('Nama kosong.')
    if ((await col.get()).docs.some(d => d.id !== b.id && String(d.data().name).toLowerCase() === name.toLowerCase())) throw new HttpError('Nama itu sudah dipakai tamu lain.', 409)
    await ref.update({ name }); return json({ ok: true })
  }
  if (b.action === 'delete' && ID.test(b.id)) { await col.doc(b.id).delete(); return json({ ok: true }) }
  throw new HttpError('Aksi tidak dikenal.')
})
