// Seating (admin): meja + penempatan. Pengguna hanya mengenal NOMOR MEJA; tiap orang memakai satu slot internal `seating_assignments`
// dengan ID tetap (TABLE-05-SEAT-02) yang dipilih otomatis (slot kosong terkecil), sehingga satu slot mustahil terisi dua kali.
// Semua perubahan memakai transaksi Firestore dan dicatat ke `seating_logs`.
// Aksi: table_save | table_delete | table_import | seed | assign | unassign | move | auto | reserve_import | cleanup | clear_seats
import { json, configError, requireCaller, isResponse, audit, nowIso, guard, HttpError, BatchWriter, type Caller } from '../lib/common.mts'
import { tid, sid, allocateSlots } from '../../shared/seatcheck.ts'
const ID_RE = /^[0-9a-f-]{36}$/i
const num = (v: unknown, min: number, max: number, what: string) => { const n = Math.floor(Number(v)); if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(`${what} harus antara ${min} dan ${max}.`, 400); return n }
const txt = (v: unknown, max: number) => { const s = String(v ?? '').trim().slice(0, max); return s || null }
const coord = (v: unknown) => v === null || v === '' || v === undefined ? null : Math.min(100, Math.max(0, Math.round(Number(v) * 10) / 10)) || 0
type Doc = FirebaseFirestore.DocumentData
type SnapDoc = FirebaseFirestore.QueryDocumentSnapshot
/** Cadangan dihitung kosong. Pilih slot yang benar-benar kosong dulu; bila habis, slot cadangan ditimpa oleh tamu (0 = meja penuh orang). */
const people = <T extends { data(): Doc }>(docs: T[]) => docs.filter(d => d.data().kind !== 'reserved')
const guestSlot = (docs: SnapDoc[], cap: number) => firstFree(slotsOf(docs), cap) || firstFree(slotsOf(people(docs)), cap)
interface Move { from: FirebaseFirestore.DocumentReference; id: string; data: Doc }

/** Slot internal terkecil yang masih kosong (0 = meja penuh). Nomor slot tidak pernah tampil ke pengguna. */
const firstFree = (taken: Set<number>, cap: number) => { for (let s = 1; s <= cap; s++) if (!taken.has(s)) return s; return 0 }
const slotsOf = (docs: SnapDoc[]) => new Set(docs.map(d => d.data().seat_no as number))

/** Kapasitas dikecilkan: orang yang slot internalnya melewati kapasitas digeser ke slot kosong yang lebih rendah.
 *  Galat hanya bila jumlah orang di meja lebih banyak dari kapasitas baru. */
function relocate(all: SnapDoc[], capacity: number, table: number, ts: string): { moves: Move[]; drop: FirebaseFirestore.DocumentReference[]; error?: string } {
  const docs = people(all), drop = all.filter(d => d.data().kind === 'reserved' && (d.data().seat_no as number) > capacity).map(d => d.ref)
  if (docs.length > capacity) return { moves: [], drop: [], error: `Meja ${table} berisi ${docs.length} orang; kapasitas tidak boleh di bawah itu. Pindahkan dulu.` }
  const taken = slotsOf(docs), moves: Move[] = []
  for (const d of docs.filter(x => (x.data().seat_no as number) > capacity).sort((a, z) => a.data().seat_no - z.data().seat_no)) {
    const sn = firstFree(taken, capacity); taken.add(sn)
    const id = sid(table, sn); moves.push({ from: d.ref, id, data: { ...d.data(), id, seat_no: sn, updated_at: ts } })
  }
  return { moves, drop }
}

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
    case 'table_import': return tableImport(c, b)
    case 'reserve_import': return reserveImport(c, b)
    case 'cleanup': return cleanup(c)
    case 'clear_seats': return clearSeats(c, b)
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
    let moves: Move[] = []
    if (!create) {   // kapasitas tidak boleh lebih kecil dari jumlah orang di meja ini
      const r = relocate((await tx.get(db.collection('seating_assignments').where('table_no', '==', number))).docs, capacity, number, ts)
      if (r.error) throw new HttpError(r.error, 409)
      moves = r.moves; r.drop.forEach(ref => tx.delete(ref))
    }
    moves.forEach(m => { tx.delete(m.from); tx.set(db.collection('seating_assignments').doc(m.id), m.data) })
    tx.set(ref, create ? { id: ref.id, ...row, created_at: ts, updated_at: ts } : { ...row, updated_at: ts }, { merge: true })
  })
  await log(c, create ? 'meja_baru' : 'meja_ubah', { table_no: number, capacity }); await audit(c, create ? 'insert' : 'update', 'seating', `Meja ${number} ${create ? 'dibuat' : 'diubah'}`, { new: row })
  return json({ ok: true })
}

async function tableDelete(c: Caller, b: Record<string, unknown>) {
  const n = num(b.number, 1, 200, 'Nomor meja'), db = c.db
  const used = await db.collection('seating_assignments').where('table_no', '==', n).get()
  if (people(used.docs).length) return json({ error: 'Meja masih memiliki tamu. Kosongkan atau pindahkan dulu.' }, 409)
  await Promise.all(used.docs.map(d => d.ref.delete()))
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
  const tn = num(b.table, 1, 200, 'Nomor meja'), reserved = b.reserved === true, db = c.db, ts = nowIso()
  const tenantId = String(b.tenant_id || ''), repId = b.rep_id ? String(b.rep_id) : null
  if (!reserved && !ID_RE.test(tenantId)) return json({ error: 'Pilih tenant.' }, 400)
  let slot = ''
  await db.runTransaction(async tx => {
    const tRef = db.collection('seating_tables').doc(tid(tn))
    const [t, used] = await Promise.all([tx.get(tRef), tx.get(db.collection('seating_assignments').where('table_no', '==', tn))])
    if (!t.exists) throw new HttpError('Meja tidak ditemukan.', 404)
    const cap = t.data()!.capacity as number, sn = reserved ? firstFree(slotsOf(used.docs), cap) : guestSlot(used.docs, cap)
    if (!sn) throw new HttpError(`Meja ${tn} sudah penuh (${cap} orang). Muat ulang halaman untuk data terbaru.`, 409)
    const sRef = db.collection('seating_assignments').doc(sid(tn, sn)); slot = sRef.id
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
        if (!dup.empty) throw new HttpError('Perwakilan ini sudah ditempatkan di sebuah meja. Satu perwakilan hanya satu meja.', 409)
        label = rd.representative_name as string
      }
      doc = { kind: 'assigned', tenant_id: tenantId, company_name: td.company_name, representative_id: repId, label }
    }
    tx.set(sRef, { id: sRef.id, table_no: tn, seat_no: sn, ...doc, created_at: ts, updated_at: ts })
  })
  await log(c, reserved ? 'cadangan' : 'alokasi', { table_no: tn, slot, tenant_id: tenantId || null, rep_id: repId }); await audit(c, 'insert', 'seating', `Penempatan di Meja ${tn}`, { new: { table: tn, tenant_id: tenantId || null, rep_id: repId, reserved } })
  return json({ ok: true })
}

async function unassign(c: Caller, b: Record<string, unknown>) {
  const id = String(b.seat_id || ''); if (!/^TABLE-\d{2,3}-SEAT-\d{2}$/.test(id)) return json({ error: 'Penempatan tidak valid.' }, 400)
  const ref = c.db.collection('seating_assignments').doc(id), s = await ref.get(); if (!s.exists) return json({ ok: true })
  await ref.delete(); await log(c, 'kosongkan', { seat: id, was: s.data()?.company_name ?? null }); await audit(c, 'delete', 'seating', `Penempatan ${id} dikosongkan`, { old: { company: s.data()?.company_name, label: s.data()?.label } })
  return json({ ok: true })
}

/** Pindah orang ke meja lain (slot kosong terkecil di meja tujuan dipilih otomatis). Meja tujuan penuh → ditolak. */
async function move(c: Caller, b: Record<string, unknown>) {
  const from = String(b.from || ''), tn = num(b.table, 1, 200, 'Meja tujuan'), db = c.db, ts = nowIso()
  if (!/^TABLE-\d{2,3}-SEAT-\d{2}$/.test(from)) return json({ error: 'Penempatan asal tidak valid.' }, 400)
  let moved = false, to = ''
  await db.runTransaction(async tx => {
    moved = false
    const fRef = db.collection('seating_assignments').doc(from), tbl = db.collection('seating_tables').doc(tid(tn))
    const [f, tb, used] = await Promise.all([tx.get(fRef), tx.get(tbl), tx.get(db.collection('seating_assignments').where('table_no', '==', tn))])
    if (!f.exists) throw new HttpError('Penempatan asal sudah kosong. Muat ulang halaman.', 409)
    const fd = f.data()!; if (fd.table_no === tn) return
    if (!tb.exists) throw new HttpError('Meja tujuan tidak ditemukan.', 404)
    const cap = tb.data()!.capacity as number, sn = fd.kind === 'reserved' ? firstFree(slotsOf(used.docs), cap) : guestSlot(used.docs, cap)
    if (!sn) throw new HttpError(`Meja ${tn} sudah penuh (${cap} orang).`, 409)
    const tRef = db.collection('seating_assignments').doc(sid(tn, sn)); to = tRef.id
    tx.set(tRef, { ...fd, id: tRef.id, table_no: tn, seat_no: sn, updated_at: ts }); tx.delete(fRef); moved = true
  })
  if (moved) { await log(c, 'pindah', { from, to }); await audit(c, 'update', 'seating', `Pindah ${from} → Meja ${tn}`) }
  return json({ ok: true })
}

/** Susun otomatis: perwakilan/tenant yang belum punya meja diisi berurutan; satu tenant diusahakan satu meja. Penempatan yang sudah ada tidak diubah. */
async function auto(c: Caller, b: Record<string, unknown>) {
  const keep = num(b.keep ?? 0, 0, 10, 'Tempat cadangan'), db = c.db, ts = nowIso()
  const res = await db.runTransaction(async tx => {
    const [tb, as, tn, rp] = await Promise.all([tx.get(db.collection('seating_tables')), tx.get(db.collection('seating_assignments')), tx.get(db.collection('tenants').where('deleted_at', '==', null)), tx.get(db.collection('representatives'))])
    const tables = tb.docs.map(d => d.data()).sort((a, z) => a.number - z.number), taken = new Set(people(as.docs).map(d => d.id)), held = new Set(as.docs.filter(d => d.data().kind === 'reserved').map(d => d.id))
    const free = tables.map(t => ({ no: t.number as number, seats: Array.from({ length: Math.max(0, (t.capacity as number) - keep) }, (_, i) => i + 1).filter(s => !taken.has(sid(t.number, s))).sort((a, z) => Number(held.has(sid(t.number, a))) - Number(held.has(sid(t.number, z)))) }))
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
    if (writes.length > 450) throw new HttpError('Terlalu banyak penempatan sekaligus. Susun sebagian dulu secara manual.', 400)
    writes.forEach(w => tx.set(w.ref, w.data))
    return { seated, unplaced }
  })
  await log(c, 'susun_otomatis', { ...res, keep }); await audit(c, 'insert', 'seating', `Susun otomatis: ${res.seated} orang ditempatkan, ${res.unplaced} belum tertampung`, { new: { ...res, keep } })
  return json({ ok: true, ...res })
}

/** Import meja dari XLSX (bertahap, maks. 30 meja per panggilan). Nomor yang sudah ada diperbarui, yang belum ada dibuat.
 *  Kapasitas tidak boleh lebih kecil dari jumlah orang di meja (baris itu ditolak, baris lain tetap diproses). */
export async function tableImport(c: Caller, b: Record<string, unknown>) {
  const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 30) as Record<string, unknown>[], db = c.db, ts = nowIso()   // maks. 30: batas query `in` Firestore
  if (!rows.length) return json({ created: 0, updated: 0, failed: [] })
  const failed: { number: number; reason: string }[] = [], clean: { number: number; label: string | null; category: string | null; capacity: number; host: string | null; x: number | null; y: number | null }[] = [], seen = new Set<number>()
  for (const r of rows) {
    const n = Math.floor(Number(r.number))
    try {
      const number = num(r.number, 1, 200, 'Nomor meja'), capacity = num(r.capacity, 1, 30, 'Kapasitas')
      if (seen.has(number)) throw new HttpError('Nomor meja ganda di file.', 400)
      seen.add(number)
      clean.push({ number, label: txt(r.label, 80), category: txt(r.category, 60), capacity, host: txt(r.host, 120), x: coord(r.x), y: coord(r.y) })
    } catch (e) { failed.push({ number: Number.isFinite(n) ? n : 0, reason: e instanceof HttpError ? e.message : 'Data tidak valid.' }) }
  }
  let created = 0, updated = 0, txFailed: { number: number; reason: string }[] = []
  if (clean.length) await db.runTransaction(async tx => {
    created = 0; updated = 0; const rejected: { number: number; reason: string }[] = []   // transaksi bisa diulang: hitung ulang dari nol
    const refs = clean.map(t => db.collection('seating_tables').doc(tid(t.number)))
    const [have, used] = await Promise.all([tx.getAll(...refs), tx.get(db.collection('seating_assignments').where('table_no', 'in', clean.map(t => t.number)))])
    const by = new Map<number, SnapDoc[]>(); used.docs.forEach(d => by.set(d.data().table_no as number, [...(by.get(d.data().table_no as number) || []), d]))
    clean.forEach((t, i) => {
      const exists = have[i].exists
      if (exists) {
        const r = relocate(by.get(t.number) || [], t.capacity, t.number, ts)
        if (r.error) { rejected.push({ number: t.number, reason: r.error }); return }
        r.drop.forEach(ref => tx.delete(ref))
        r.moves.forEach(m => { tx.delete(m.from); tx.set(db.collection('seating_assignments').doc(m.id), m.data) })
      }
      tx.set(refs[i], exists ? { ...t, updated_at: ts } : { id: refs[i].id, ...t, created_at: ts, updated_at: ts }, { merge: true })
      exists ? updated++ : created++
    })
    txFailed = rejected
  })
  failed.push(...txFailed)
  await log(c, 'meja_import', { dibuat: created, diubah: updated, gagal: failed.length }); await audit(c, 'insert', 'seating', `Import meja: ${created} baru, ${updated} diperbarui, ${failed.length} gagal`, { new: { dibuat: created, diubah: updated, gagal: failed.length, file: txt(b.file, 200) } })
  return json({ created, updated, failed })
}

/** Import tempat cadangan (bertahap, maks. 100 baris per panggilan). Tiap baris = meja + JUMLAH cadangan di meja itu (target, bukan tambahan):
 *  bila meja sudah punya cadangan, hanya selisihnya yang ditambah, jadi import ulang aman. Tempat yang sudah berisi tamu tidak disentuh. */
export async function reserveImport(c: Caller, b: Record<string, unknown>) {
  const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 100) as Record<string, unknown>[], db = c.db, ts = nowIso()
  if (!rows.length) return json({ ok: 0, skipped: 0, failed: [] })
  const caps = new Map((await db.collection('seating_tables').get()).docs.map(d => [d.data().number as number, d.data().capacity as number]))
  const want = rows.map(r => ({ table: Math.floor(Number(r.table)), count: Math.floor(Number(r.count ?? 1)) }))
  const nums = [...new Set(want.map(x => x.table).filter(n => Number.isFinite(n) && n >= 1))], taken = new Set<string>(), reservedBy = new Map<number, number>()
  for (let i = 0; i < nums.length; i += 30) for (const d of (await db.collection('seating_assignments').where('table_no', 'in', nums.slice(i, i + 30)).get()).docs) {
    taken.add(d.id); if (d.data().kind === 'reserved') reservedBy.set(d.data().table_no as number, (reservedBy.get(d.data().table_no as number) || 0) + 1)
  }
  const w = new BatchWriter(db), failed: { table: number; reason: string }[] = [], claimed = new Set<string>(); let ok = 0, skipped = 0
  for (const s of want) {
    if (!(s.table >= 1 && s.count >= 1 && s.count <= 30)) { failed.push({ table: s.table || 0, reason: 'Nomor meja atau jumlah cadangan tidak valid.' }); continue }
    const add = s.count - (reservedBy.get(s.table) || 0)
    if (add <= 0) { skipped++; continue }
    const r = allocateSlots([s.table], add, caps, taken, claimed); if (r.error) { failed.push({ table: s.table, reason: r.error }); continue }
    reservedBy.set(s.table, (reservedBy.get(s.table) || 0) + add)
    for (const sl of r.slots) {
      const id = sid(sl.table, sl.seat); ok++
      await w.set(db.collection('seating_assignments').doc(id), { id, table_no: sl.table, seat_no: sl.seat, kind: 'reserved', tenant_id: null, company_name: null, representative_id: null, label: 'Cadangan', created_at: ts, updated_at: ts })
    }
  }
  await w.flush()
  await log(c, 'cadangan_import', { dibuat: ok, dilewati: skipped, gagal: failed.length }); await audit(c, 'insert', 'seating', `Import cadangan: ${ok} tempat, ${skipped} meja dilewati, ${failed.length} gagal`, { new: { dibuat: ok, dilewati: skipped, gagal: failed.length } })
  return json({ ok, skipped, failed })
}

/** Membersihkan penempatan "yatim": tenant-nya sudah tidak ada / sudah dihapus (sisa reset atau hapus tenant lama). Cadangan tidak disentuh. */
export async function cleanup(c: Caller) {
  const db = c.db
  const [tn, as] = await Promise.all([db.collection('tenants').get(), db.collection('seating_assignments').get()])
  const alive = new Set(tn.docs.filter(d => !d.data().deleted_at).map(d => d.id)), w = new BatchWriter(db); let removed = 0
  for (const d of as.docs) { const x = d.data(); if (x.kind === 'assigned' && (!x.tenant_id || !alive.has(x.tenant_id))) { await w.delete(d.ref); removed++ } }
  await w.flush()
  if (removed) { await log(c, 'bersihkan_yatim', { dihapus: removed }); await audit(c, 'delete', 'seating', `Membersihkan ${removed} penempatan tanpa tenant`, { old: { dihapus: removed } }) }
  return json({ ok: true, removed })
}

/** Mengosongkan SEMUA penempatan (tamu + cadangan). Meja tetap ada. Dipakai sebelum import ulang. */
export async function clearSeats(c: Caller, b: Record<string, unknown>) {
  if (String(b.confirm || '').trim().toUpperCase() !== 'KOSONGKAN') return json({ error: 'Ketik KOSONGKAN untuk melanjutkan.' }, 400)
  const db = c.db, as = await db.collection('seating_assignments').get(), w = new BatchWriter(db)
  for (const d of as.docs) await w.delete(d.ref)
  await w.flush()
  await log(c, 'kosongkan_semua', { dihapus: as.size }); await audit(c, 'delete', 'seating', `Semua penempatan dikosongkan (${as.size})`, { old: { dihapus: as.size } })
  return json({ ok: true, removed: as.size })
}
