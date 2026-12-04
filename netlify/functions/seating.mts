// Seating (admin): meja + kursi + alokasi. Satu kursi = satu dokumen `seating_assignments` dengan ID tetap (TABLE-05-SEAT-02), sehingga
// satu kursi mustahil terisi dua kali; semua perubahan memakai transaksi Firestore dan dicatat ke `seating_logs`.
// Aksi: table_save | table_delete | seed | assign | unassign | move | auto
import { json, configError, requireCaller, isResponse, audit, nowIso, guard, HttpError, BatchWriter, type Caller } from '../lib/common.mts'

const pad = (n: number) => String(n).padStart(2, '0')
const tid = (n: number) => `TABLE-${pad(n)}`, sid = (t: number, s: number) => `${tid(t)}-SEAT-${pad(s)}`
const ID_RE = /^[0-9a-f-]{36}$/i
const num = (v: unknown, min: number, max: number, what: string) => { const n = Math.floor(Number(v)); if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(`${what} harus antara ${min} dan ${max}.`, 400); return n }
const txt = (v: unknown, max: number) => { const s = String(v ?? '').trim().slice(0, max); return s || null }
const coord = (v: unknown) => v === null || v === '' || v === undefined ? null : Math.min(100, Math.max(0, Math.round(Number(v) * 10) / 10)) || 0
type Doc = FirebaseFirestore.DocumentData

export default (req: Request) => guard(async () => {
  if (req.method !== 'POST') return json({ error: 'Metode tidak didukung.' }, 405)
  const cfg = configError(); if (cfg) return cfg
  const c = await requireCaller(req, ['superadmin', 'admin']); if (isResponse(c)) return c
  const b = await req.json().catch(() => ({})) as Record<string, unknown>
  switch (b.action) {
    case 'table_save': return tableSave(c, b)
    case 'table_delete': return tableDelete(c, b)
    case 'seed': return seed(c, b)
    case 'assign': return assign(c, b)
    case 'unassign': return unassign(c, b)
    case 'move': return move(c, b)
    case 'auto': return auto(c, b)
  }
  return json({ error: 'Aksi tidak dikenal.' }, 400)
})

const log = (c: Caller, action: string, detail: Record<string, unknown>) =>
  c.db.collection('seating_logs').add({ action, ...detail, performed_by: c.uid, performed_by_name: c.profile.full_name, created_at: nowIso() })

async function tableSave(c: Caller, b: Record<string, unknown>) {
  const number = num(b.number, 1, 200, 'Nomor meja'), capacity = num(b.capacity, 1, 30, 'Kapasitas')
  const row = { number, label: txt(b.label, 80), category: txt(b.category, 60), capacity, host: txt(b.host, 120), x: coord(b.x), y: coord(b.y) }
  const db = c.db, ref = db.collection('seating_tables').doc(tid(number)), create = b.create === true, ts = nowIso()
  await db.runTransaction(async tx => {
    const s = await tx.get(ref)
    if (create && s.exists) throw new HttpError(`Meja nomor ${number} sudah ada.`, 409)
    if (!create && !s.exists) throw new HttpError('Meja tidak ditemukan.', 404)
    if (!create) {   // kapasitas tidak boleh lebih kecil dari kursi yang sudah terisi
      const used = await tx.get(db.collection('seating_assignments').where('table_no', '==', number))
      const top = Math.max(0, ...used.docs.map(d => d.data().seat_no as number))
      if (capacity < top) throw new HttpError(`Kursi ${top} di meja ini masih terisi. Pindahkan dulu sebelum mengecilkan kapasitas.`, 409)
    }
    tx.set(ref, create ? { id: ref.id, ...row, created_at: ts, updated_at: ts } : { ...row, updated_at: ts }, { merge: true })
  })
  await log(c, create ? 'meja_baru' : 'meja_ubah', { table_no: number, capacity }); await audit(c, create ? 'insert' : 'update', 'seating', `Meja ${number} ${create ? 'dibuat' : 'diubah'}`, { new: row })
  return json({ ok: true })
}

async function tableDelete(c: Caller, b: Record<string, unknown>) {
  const n = num(b.number, 1, 200, 'Nomor meja'), db = c.db
  const used = await db.collection('seating_assignments').where('table_no', '==', n).limit(1).get()
  if (!used.empty) return json({ error: 'Meja masih memiliki tamu. Kosongkan atau pindahkan dulu.' }, 409)
  await db.collection('seating_tables').doc(tid(n)).delete()
  await log(c, 'meja_hapus', { table_no: n }); await audit(c, 'delete', 'seating', `Meja ${n} dihapus`)
  return json({ ok: true })
}

async function seed(c: Caller, b: Record<string, unknown>) {
  const count = num(b.count, 1, 100, 'Jumlah meja'), capacity = num(b.capacity, 1, 30, 'Kapasitas'), db = c.db, ts = nowIso()
  const have = new Set((await db.collection('seating_tables').get()).docs.map(d => d.id)), w = new BatchWriter(db); let made = 0
  for (let n = 1; n <= count; n++) if (!have.has(tid(n))) { await w.set(db.collection('seating_tables').doc(tid(n)), { id: tid(n), number: n, label: null, category: 'Tenant', capacity, host: null, x: null, y: null, created_at: ts, updated_at: ts }); made++ }
  await w.flush(); await log(c, 'meja_awal', { dibuat: made, kapasitas: capacity }); await audit(c, 'insert', 'seating', `Membuat ${made} meja awal (kapasitas ${capacity})`)
  return json({ ok: true, created: made })
}

async function assign(c: Caller, b: Record<string, unknown>) {
  const tn = num(b.table, 1, 200, 'Nomor meja'), sn = num(b.seat, 1, 30, 'Nomor kursi'), reserved = b.reserved === true, db = c.db, ts = nowIso()
  const tenantId = String(b.tenant_id || ''), repId = b.rep_id ? String(b.rep_id) : null
  if (!reserved && !ID_RE.test(tenantId)) return json({ error: 'Pilih tenant.' }, 400)
  await db.runTransaction(async tx => {
    const tRef = db.collection('seating_tables').doc(tid(tn)), sRef = db.collection('seating_assignments').doc(sid(tn, sn))
    const [t, s] = await Promise.all([tx.get(tRef), tx.get(sRef)])
    if (!t.exists) throw new HttpError('Meja tidak ditemukan.', 404)
    if (sn > (t.data()!.capacity as number)) throw new HttpError(`Meja ${tn} hanya memiliki ${t.data()!.capacity} kursi.`, 400)
    if (s.exists) throw new HttpError('Kursi ini sudah terisi. Muat ulang halaman untuk data terbaru.', 409)
    let doc: Doc
    if (reserved) doc = { kind: 'reserved', tenant_id: null, company_name: null, representative_id: null, label: 'Cadangan' }
    else {
      const tenantRef = db.collection('tenants').doc(tenantId), tenant = await tx.get(tenantRef), td = tenant.data()
      if (!td || td.deleted_at) throw new HttpError('Tenant tidak ditemukan.', 404)
      let label: string | null = null
      if (repId) {
        const rep = await tx.get(db.collection('representatives').doc(repId)), rd = rep.data()
        if (!rd || rd.tenant_id !== tenantId) throw new HttpError('Perwakilan tidak sesuai dengan tenant.', 400)
        const dup = await tx.get(db.collection('seating_assignments').where('representative_id', '==', repId).limit(1))
        if (!dup.empty) throw new HttpError('Perwakilan ini sudah memiliki kursi. Satu perwakilan hanya satu kursi.', 409)
        label = rd.representative_name as string
      }
      doc = { kind: 'assigned', tenant_id: tenantId, company_name: td.company_name, representative_id: repId, label }
    }
    tx.set(sRef, { id: sRef.id, table_no: tn, seat_no: sn, ...doc, created_at: ts, updated_at: ts })
  })
  await log(c, reserved ? 'kursi_cadangan' : 'alokasi', { seat: sid(tn, sn), tenant_id: tenantId || null, rep_id: repId }); await audit(c, 'insert', 'seating', `Alokasi kursi ${sid(tn, sn)}`, { new: { tenant_id: tenantId || null, rep_id: repId, reserved } })
  return json({ ok: true })
}

async function unassign(c: Caller, b: Record<string, unknown>) {
  const id = String(b.seat_id || ''); if (!/^TABLE-\d{2,3}-SEAT-\d{2}$/.test(id)) return json({ error: 'Kursi tidak valid.' }, 400)
  const ref = c.db.collection('seating_assignments').doc(id), s = await ref.get(); if (!s.exists) return json({ ok: true })
  await ref.delete(); await log(c, 'kosongkan', { seat: id, was: s.data()?.company_name ?? null }); await audit(c, 'delete', 'seating', `Kursi ${id} dikosongkan`, { old: { company: s.data()?.company_name, label: s.data()?.label } })
  return json({ ok: true })
}

/** Pindah kursi; bila kursi tujuan terisi, keduanya ditukar. */
async function move(c: Caller, b: Record<string, unknown>) {
  const from = String(b.from || ''), tn = num(b.table, 1, 200, 'Meja tujuan'), sn = num(b.seat, 1, 30, 'Kursi tujuan'), db = c.db, ts = nowIso()
  if (!/^TABLE-\d{2,3}-SEAT-\d{2}$/.test(from)) return json({ error: 'Kursi asal tidak valid.' }, 400)
  const to = sid(tn, sn); if (to === from) return json({ ok: true })
  let swapped = false
  await db.runTransaction(async tx => {
    const fRef = db.collection('seating_assignments').doc(from), tRef = db.collection('seating_assignments').doc(to), tbl = db.collection('seating_tables').doc(tid(tn))
    const [f, t, tb] = await Promise.all([tx.get(fRef), tx.get(tRef), tx.get(tbl)])
    if (!f.exists) throw new HttpError('Kursi asal sudah kosong. Muat ulang halaman.', 409)
    if (!tb.exists) throw new HttpError('Meja tujuan tidak ditemukan.', 404)
    if (sn > (tb.data()!.capacity as number)) throw new HttpError(`Meja ${tn} hanya memiliki ${tb.data()!.capacity} kursi.`, 400)
    const fd = f.data()!, td = t.data(), at = (ref: FirebaseFirestore.DocumentReference, d: Doc, table_no: number, seat_no: number) => tx.set(ref, { ...d, id: ref.id, table_no, seat_no, updated_at: ts })
    at(tRef, fd, tn, sn)
    if (td) { swapped = true; at(fRef, td, fd.table_no, fd.seat_no) } else tx.delete(fRef)
  })
  await log(c, swapped ? 'tukar' : 'pindah', { from, to }); await audit(c, 'update', 'seating', `${swapped ? 'Tukar' : 'Pindah'} kursi ${from} → ${to}`)
  return json({ ok: true, swapped })
}

/** Susun otomatis: perwakilan/tenant yang belum punya kursi diisi berurutan; satu tenant diusahakan satu meja. Kursi yang sudah terisi tidak diubah. */
async function auto(c: Caller, b: Record<string, unknown>) {
  const keep = num(b.keep ?? 0, 0, 10, 'Kursi cadangan'), db = c.db, ts = nowIso()
  const res = await db.runTransaction(async tx => {
    const [tb, as, tn, rp] = await Promise.all([tx.get(db.collection('seating_tables')), tx.get(db.collection('seating_assignments')), tx.get(db.collection('tenants').where('deleted_at', '==', null)), tx.get(db.collection('representatives'))])
    const tables = tb.docs.map(d => d.data()).sort((a, z) => a.number - z.number), taken = new Set(as.docs.map(d => d.id))
    const free = tables.map(t => ({ no: t.number as number, seats: Array.from({ length: Math.max(0, (t.capacity as number) - keep) }, (_, i) => i + 1).filter(s => !taken.has(sid(t.number, s))) }))
    const seatedReps = new Set(as.docs.map(d => d.data().representative_id).filter(Boolean)), have = new Map<string, number>()
    as.docs.forEach(d => { const x = d.data(); if (x.tenant_id) have.set(x.tenant_id, (have.get(x.tenant_id) || 0) + 1) })
    const repsBy = new Map<string, Doc[]>(); rp.docs.forEach(d => { const r = d.data(); if (r.attendance_status !== 'digantikan') repsBy.set(r.tenant_id, [...(repsBy.get(r.tenant_id) || []), r]) })
    const writes: { ref: FirebaseFirestore.DocumentReference; data: Doc }[] = []; let seated = 0, unplaced = 0
    for (const t of tn.docs.map(d => d.data()).sort((a, z) => String(a.company_name).localeCompare(String(z.company_name), 'id'))) {
      const reps = repsBy.get(t.id) || [], pending = reps.filter(r => !seatedReps.has(r.id)), target = Math.max(1, reps.length)
      const need = Math.max(pending.length, target - (have.get(t.id) || 0)); if (need <= 0) continue
      const slots: { no: number; seat: number }[] = []
      const whole = free.find(f => f.seats.length >= need)
      if (whole) whole.seats.splice(0, need).forEach(s => slots.push({ no: whole.no, seat: s }))
      else for (const f of free) while (f.seats.length && slots.length < need) slots.push({ no: f.no, seat: f.seats.shift()! })
      slots.forEach((sl, i) => {
        const rep = pending[i], ref = db.collection('seating_assignments').doc(sid(sl.no, sl.seat))
        writes.push({ ref, data: { id: ref.id, table_no: sl.no, seat_no: sl.seat, kind: 'assigned', tenant_id: t.id, company_name: t.company_name, representative_id: rep?.id ?? null, label: rep?.representative_name ?? null, created_at: ts, updated_at: ts } })
      })
      seated += slots.length; unplaced += need - slots.length
    }
    if (writes.length > 450) throw new HttpError('Terlalu banyak kursi sekaligus. Susun sebagian dulu secara manual.', 400)
    writes.forEach(w => tx.set(w.ref, w.data))
    return { seated, unplaced }
  })
  await log(c, 'susun_otomatis', { ...res, keep }); await audit(c, 'insert', 'seating', `Susun otomatis: ${res.seated} kursi terisi, ${res.unplaced} belum tertampung`, { new: { ...res, keep } })
  return json({ ok: true, ...res })
}
