// Data tenant dan perwakilan (admin). Semua perubahan dicatat ke audit log / riwayat perwakilan di sini (pengganti pemicu SQL).
// Aksi: create | update | delete | rep_add | rep_rename | rep_status | rep_delete | import_sync | import_chunk | import_log
// Hapus tenant juga melepas tempatnya di meja; import_chunk boleh membawa kolom meja (teks "Meja 3") sehingga tenant + penempatan masuk sekaligus.
import { randomUUID } from 'node:crypto'
import { json, configError, requireCaller, isResponse, auditRow, auditData, audit, nowIso, guard, HttpError, BatchWriter, siteUrl, deriveToken, hashToken, newCode, type Caller } from '../lib/common.mts'
import { newInvitation } from '../lib/invite.mts'
import { overviewDoc, syncTenant, type RepDoc } from '../lib/overview.mts'
import { isEmail, isPhone, normalizePhone } from '../../shared/codes.ts'
import { parseTableSpec } from '../../shared/seatspec.ts'
import { sid, allocateSlots, type Slot } from '../../shared/seatcheck.ts'
import { planSync, sentIds, type SyncRow, type SyncSeat, type SyncRep } from '../../shared/syncplan.ts'

const ID_RE = /^[0-9a-f-]{36}$/i
const STATUS = ['terdaftar', 'hadir', 'tidak_hadir', 'digantikan']
const str = (v: unknown, max: number) => { const s = String(v ?? '').trim().slice(0, max); return s || null }
const nameKey = (n: string) => n.trim().toLowerCase()

interface Clean { company_name: string; contact_name: string | null; position: string | null; company_email: string | null; whatsapp_number: string | null; company_address: string | null; notes: string | null }
/** Validasi + rapikan isian tenant (sama dengan aturan CHECK pada skema SQL lama). Mengembalikan galat berupa teks. */
function clean(raw: Record<string, unknown>): Clean | string {
  const company_name = str(raw.company_name, 200); if (!company_name) return 'Nama tenant wajib diisi.'
  const company_email = str(raw.company_email, 200); if (company_email && !isEmail(company_email)) return 'Format email tidak valid.'
  const wa = str(raw.whatsapp_number, 30), whatsapp_number = wa ? normalizePhone(wa) : null; if (whatsapp_number && !isPhone(whatsapp_number)) return 'Nomor WhatsApp bukan nomor HP valid (08… atau 628…).'
  return { company_name, contact_name: str(raw.contact_name, 200), position: str(raw.position, 150), company_email, whatsapp_number, company_address: str(raw.company_address, 500), notes: str(raw.notes, 2000) }
}

export default (req: Request) => guard(async () => {
  if (req.method !== 'POST') return json({ error: 'Metode tidak didukung.' }, 405)
  const cfg = configError(); if (cfg) return cfg
  const c = await requireCaller(req, ['superadmin', 'admin']); if (isResponse(c)) return c
  const b = await req.json().catch(() => ({})) as Record<string, unknown>
  switch (b.action) {
    case 'create': return create(c, b, `${siteUrl(req)}/undangan`)
    case 'update': return update(c, b)
    case 'delete': return remove(c, b)
    case 'rep_add': case 'rep_rename': case 'rep_status': case 'rep_delete': return rep(c, b)
    case 'import_sync': return importSync(c, b)
    case 'import_chunk': return importChunk(c, b, `${siteUrl(req)}/undangan`)
    case 'import_log': return importLog(c, b)
  }
  return json({ error: 'Aksi tidak dikenal.' }, 400)
})

const DUP = 'Nama tenant sudah terdaftar. Gunakan nama lain atau edit tenant yang ada.'
const repNames = (v: unknown) => (Array.isArray(v) ? v : []).map(x => String(x ?? '').trim().slice(0, 150)).filter(Boolean).slice(0, 50)

async function create(c: Caller, b: Record<string, unknown>, base: string) {
  const row = clean((b.row || {}) as Record<string, unknown>); if (typeof row === 'string') return json({ error: row }, 400)
  const id = randomUUID(), ts = nowIso(), names = repNames(b.reps), db = c.db
  const doc = { id, ...row, name_key: nameKey(row.company_name), created_at: ts, updated_at: ts, deleted_at: null }
  // Semuanya (cek duplikat nama, cek kode unik, tenant, undangan, token, perwakilan, overview, audit) dalam SATU transaksi:
  // dua pembacaan paralel + satu commit, jauh lebih cepat daripada langkah berurutan. Kode bentrok (sangat jarang) diulang dengan kode baru.
  const invId = randomUUID(), token = deriveToken(invId, 1), tokenHash = hashToken(token)
  const reps: RepDoc[] = names.map(n => ({ id: randomUUID(), tenant_id: id, representative_name: n, attendance_status: 'terdaftar', created_at: ts, updated_at: ts, created_by: c.uid, updated_by: c.uid }))
  let code = ''
  for (let attempt = 0; ; attempt++) {
    code = newCode()
    try {
      await db.runTransaction(async tx => {
        const [dup, clash] = await Promise.all([tx.get(db.collection('tenants').where('name_key', '==', doc.name_key)), tx.get(db.collection('invitations').where('invitation_code', '==', code).limit(1))])
        if (dup.docs.some(d => !d.data().deleted_at)) throw new HttpError(DUP, 409)
        if (!clash.empty) throw new CodeClash()
        tx.set(db.collection('tenants').doc(id), doc)
        tx.set(db.collection('invitations').doc(invId), { id: invId, tenant_id: id, invitation_code: code, token_version: 1, invitation_url: base, email_status: 'belum', whatsapp_status: 'belum', is_active: true, created_at: ts, updated_at: ts })
        tx.set(db.collection('tokens').doc(tokenHash), { invitation_id: invId, token_version: 1 })
        for (const r of reps) {
          tx.set(db.collection('representatives').doc(r.id), { ...r })
          tx.set(db.collection('rep_logs').doc(), { tenant_id: id, representative_id: r.id, activity_type: 'tambah', old_name: null, new_name: r.representative_name, old_status: null, new_status: 'terdaftar', reason: null, performed_by: c.uid, performed_by_name: c.profile.full_name, created_at: ts })
        }
        tx.set(db.collection('overview').doc(id), overviewDoc(id, doc, code, null, reps, tokenHash))
        tx.set(db.collection('activity_logs').doc(), auditData(c, 'insert', 'tenant', 'tenants insert', { new: { ...row, perwakilan: names.length ? names : undefined } }))
      })
      break
    } catch (e) { if (e instanceof CodeClash && attempt < 19) continue; if (e instanceof CodeClash) throw new HttpError('Gagal membuat kode undangan unik. Coba lagi.', 500); throw e }
  }
  return json({ ok: true, id, code })
}
class CodeClash extends Error {}

async function update(c: Caller, b: Record<string, unknown>) {
  const id = String(b.id || ''); if (!ID_RE.test(id)) return json({ error: 'Tenant tidak valid.' }, 400)
  const row = clean((b.row || {}) as Record<string, unknown>); if (typeof row === 'string') return json({ error: row }, 400)
  const db = c.db, ref = db.collection('tenants').doc(id)
  const old = await db.runTransaction(async tx => {
    const s = await tx.get(ref), o = s.data(); if (!o || o.deleted_at) throw new HttpError('Tenant tidak ditemukan.', 404)
    const key = nameKey(row.company_name)
    if (key !== o.name_key) { const dup = await tx.get(db.collection('tenants').where('name_key', '==', key)); if (dup.docs.some(d => d.id !== id && !d.data().deleted_at)) throw new HttpError(DUP, 409) }
    tx.update(ref, { ...row, name_key: key, updated_at: nowIso() }); return o
  })
  const pick = (o: Record<string, unknown>) => Object.fromEntries(Object.keys(row).map(k => [k, o[k] ?? null]))
  await Promise.all([syncTenant(db, id), auditRow(c, 'tenant', 'tenants', 'update', pick(old), pick(row as unknown as Record<string, unknown>))])
  return json({ ok: true })
}

/** Hapus = soft delete: undangan dinonaktifkan agar QR tidak bisa dipakai; riwayat check-in tetap ada. */
async function remove(c: Caller, b: Record<string, unknown>) {
  const id = String(b.id || ''); if (!ID_RE.test(id)) return json({ error: 'Tenant tidak valid.' }, 400)
  const db = c.db, ref = db.collection('tenants').doc(id), s = await ref.get(), o = s.data()
  if (!o || o.deleted_at) return json({ error: 'Tenant tidak ditemukan.' }, 404)
  const ts = nowIso(), invs = await db.collection('invitations').where('tenant_id', '==', id).where('is_active', '==', true).get()
  const w = new BatchWriter(db), seats = await db.collection('seating_assignments').where('tenant_id', '==', id).get()
  await w.update(ref, { deleted_at: ts, updated_at: ts })
  for (const i of invs.docs) await w.update(i.ref, { is_active: false, updated_at: ts })
  for (const x of seats.docs) await w.delete(x.ref)   // penempatan dilepas agar tidak jadi "yatim" di denah
  await w.flush()
  if (seats.size) await db.collection('seating_logs').add({ action: 'lepas_tenant_dihapus', tenant_id: id, kursi: seats.docs.map(x => x.id), performed_by: c.uid, performed_by_name: c.profile.full_name, created_at: ts })
  await Promise.all([syncTenant(db, id), audit(c, 'delete', 'tenant', 'tenants delete', { old: { company_name: o.company_name, company_email: o.company_email ?? null, whatsapp_number: o.whatsapp_number ?? null }, new: { deleted_at: ts } })])
  return json({ ok: true })
}

async function rep(c: Caller, b: Record<string, unknown>) {
  const db = c.db, ts = nowIso(), logBase = { reason: null, performed_by: c.uid, performed_by_name: c.profile.full_name, created_at: ts }
  const log = (tenant_id: string, rid: string, activity_type: string, p: Record<string, unknown>) =>
    db.collection('rep_logs').add({ tenant_id, representative_id: rid, activity_type, old_name: null, new_name: null, old_status: null, new_status: null, ...logBase, ...p })
  if (b.action === 'rep_add') {
    const tid = String(b.tenant_id || ''), name = str(b.name, 150)
    if (!ID_RE.test(tid) || !name) return json({ error: 'Nama perwakilan wajib diisi.' }, 400)
    const t = (await db.collection('tenants').doc(tid).get()).data(); if (!t || t.deleted_at) return json({ error: 'Tenant tidak ditemukan.' }, 404)
    const id = randomUUID(), r = { id, tenant_id: tid, representative_name: name, attendance_status: 'terdaftar', created_at: ts, updated_at: ts, created_by: c.uid, updated_by: c.uid }
    await Promise.all([db.collection('representatives').doc(id).set(r), log(tid, id, 'tambah', { new_name: name, new_status: 'terdaftar' }), auditRow(c, 'perwakilan', 'tenant_representatives', 'insert', null, r)])
    await syncTenant(db, tid)
    return json({ ok: true, id })
  }
  const id = String(b.id || ''); if (!ID_RE.test(id)) return json({ error: 'Perwakilan tidak valid.' }, 400)
  const ref = db.collection('representatives').doc(id), o = (await ref.get()).data() as RepDoc | undefined
  if (!o) return json({ error: 'Perwakilan tidak ditemukan.' }, 404)
  if (b.action === 'rep_delete') {
    await ref.delete(); await log(o.tenant_id, id, 'hapus', { old_name: o.representative_name, old_status: o.attendance_status })
    for (const x of (await db.collection('seating_assignments').where('representative_id', '==', id).get()).docs) await x.ref.update({ representative_id: null, label: null, updated_at: ts })   // tempat tetap milik tenant, tanpa nama
    await syncTenant(db, o.tenant_id); await auditRow(c, 'perwakilan', 'tenant_representatives', 'delete', o, null)
    return json({ ok: true })
  }
  const patch: Partial<RepDoc> = {}
  if (b.action === 'rep_rename') { const n = str(b.name, 150); if (!n) return json({ error: 'Nama perwakilan tidak boleh kosong.' }, 400); patch.representative_name = n }
  if (b.action === 'rep_status') { const s = String(b.status || ''); if (!STATUS.includes(s)) return json({ error: 'Status perwakilan tidak valid.' }, 400); patch.attendance_status = s }
  const nw = { ...o, ...patch, updated_by: c.uid, updated_at: ts }
  await ref.update({ ...patch, updated_by: c.uid, updated_at: ts })
  if (patch.representative_name) for (const x of (await db.collection('seating_assignments').where('representative_id', '==', id).get()).docs) await x.ref.update({ label: patch.representative_name, updated_at: ts })
  if (patch.representative_name && patch.representative_name !== o.representative_name) await log(o.tenant_id, id, 'ganti_nama', { old_name: o.representative_name, new_name: nw.representative_name, old_status: o.attendance_status, new_status: nw.attendance_status })
  else if (patch.attendance_status && patch.attendance_status !== o.attendance_status) await log(o.tenant_id, id, nw.attendance_status === 'digantikan' ? 'digantikan' : 'ubah_status', { old_name: o.representative_name, new_name: nw.representative_name, old_status: o.attendance_status, new_status: nw.attendance_status })
  await syncTenant(db, o.tenant_id); await auditRow(c, 'perwakilan', 'tenant_representatives', 'update', o, nw)
  return json({ ok: true })
}

/** Langkah pertama mode "samakan dengan file", dijalankan sekali SEBELUM import_chunk dengan SELURUH baris file:
 *  hapus (soft delete) tenant yang tidak ada di file, samakan perwakilan, dan lepas penempatan yang berbeda dari file.
 *  import_chunk sesudahnya menempatkan ulang tenant yang belum punya meja. Aman diulang. */
export async function importSync(c: Caller, b: Record<string, unknown>) {
  const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 1000) as SyncRow[]
  if (!rows.some(r => str(r.company, 200))) return json({ error: 'File tidak berisi data; tidak ada yang dihapus.' }, 400)
  const db = c.db, ts = nowIso(), w = new BatchWriter(db)
  const [tn, as, rp, at, inv] = await Promise.all(['tenants', 'seating_assignments', 'representatives', 'attendance', 'invitations'].map(n => db.collection(n).get()))
  const plan = planSync({
    rows, hasTable: b.hasTable === true, reserve: Array.isArray(b.reserve) ? b.reserve as [number, number][] : null,
    tenants: tn.docs.filter(d => !d.data().deleted_at).map(d => ({ id: d.id, company_name: d.data().company_name as string })),
    seats: as.docs.map(d => ({ ...d.data(), id: d.id }) as SyncSeat), reps: rp.docs.map(d => ({ ...d.data(), id: d.id }) as SyncRep),
    checkedIn: new Set(at.docs.map(d => d.id)),
    keep: new Set([...(Array.isArray(b.keep) ? b.keep.map(String) : []), ...sentIds(inv.docs.map(d => d.data() as Parameters<typeof sentIds>[0][number]))]),
  })
  const gone = new Set(plan.remove.map(t => t.id)), touched = new Set<string>(gone), release = new Set(plan.release)
  const logBase = { reason: 'Disamakan dengan file import', performed_by: c.uid, performed_by_name: c.profile.full_name, created_at: ts }
  // Lepas penempatan lebih dulu: bila proses terputus, mengulang import akan melengkapinya.
  for (const d of as.docs) if (release.has(d.id)) await w.delete(d.ref)
  for (const t of plan.remove) {
    await w.update(db.collection('tenants').doc(t.id), { deleted_at: ts, updated_at: ts })
    await w.set(db.collection('activity_logs').doc(), auditData(c, 'delete', 'tenant', 'tenants delete (tidak ada di file import)', { old: { company_name: t.company_name } }))
  }
  for (const i of inv.docs) if (gone.has(i.data().tenant_id) && i.data().is_active) await w.update(i.ref, { is_active: false, updated_at: ts })
  for (const r of plan.repDelete) {
    touched.add(r.tenant_id)
    await w.delete(db.collection('representatives').doc(r.id))
    await w.set(db.collection('rep_logs').doc(), { tenant_id: r.tenant_id, representative_id: r.id, activity_type: 'hapus', old_name: r.representative_name, new_name: null, old_status: r.attendance_status, new_status: null, ...logBase })
  }
  for (const [i, r] of plan.repAdd.entries()) {
    const id = randomUUID(), at2 = new Date(Date.parse(ts) + i).toISOString()   // waktu berurutan agar urutan nama di file terjaga
    touched.add(r.tenant_id)
    await w.set(db.collection('representatives').doc(id), { id, tenant_id: r.tenant_id, representative_name: r.name, attendance_status: 'terdaftar', created_at: at2, updated_at: ts, created_by: c.uid, updated_by: c.uid })
    await w.set(db.collection('rep_logs').doc(), { tenant_id: r.tenant_id, representative_id: id, activity_type: 'tambah', old_name: null, new_name: r.name, old_status: null, new_status: 'terdaftar', ...logBase })
  }
  await w.flush()
  for (const id of touched) await syncTenant(db, id)
  const res = { removed: plan.remove.length, released: release.size, kept: plan.kept.map(t => t.company_name) }
  await audit(c, 'delete', 'tenant', `Samakan dengan file: ${res.removed} tenant dihapus, ${res.released} penempatan dilepas`, { old: { tenant: plan.remove.map(t => t.company_name) } })
  return json({ ok: true, ...res })
}

interface ImpRow { line?: number; company?: string; contact?: string; position?: string; email?: string; wa?: string; address?: string; notes?: string; reps?: string[]; table?: string }
/** Import bertahap (maks. 25 baris per panggilan; browser memanggil berulang). Baris bermasalah dikembalikan beserta alasannya.
 *  Duplikat dicek dengan query `name_key in (...)` (maks. 30 nilai), BUKAN membaca seluruh koleksi tenant di setiap panggilan. */
export async function importChunk(c: Caller, b: Record<string, unknown>, base: string) {
  const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 25) as ImpRow[]
  if (!rows.length) return json({ ok: 0, failed: [] })
  const db = c.db, ts = nowIso(), w = new BatchWriter(db), updateExisting = b.update_existing === true
  const keys = [...new Set(rows.map(r => str(r.company, 200)).filter((x): x is string => !!x).map(nameKey))], have = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>()
  if (keys.length) for (const d of (await db.collection('tenants').where('name_key', 'in', keys).get()).docs) if (!d.data().deleted_at) have.set(d.data().name_key as string, d)
  // Meja (opsional): data meja + slot terisi yang relevan dibaca SEKALI per kelompok, lalu setiap baris diperiksa terhadapnya.
  const spec = new Map<ImpRow, { tables: number[]; error?: string }>(rows.map(r => [r, parseTableSpec(r.table)]))
  const wantTables = [...new Set([...spec.values()].flatMap(x => x.tables))], caps = new Map<number, number>(), taken = new Map<string, FirebaseFirestore.DocumentData>(), claimed = new Set<string>(), held = new Set<string>()
  if (wantTables.length) {
    for (const d of (await db.collection('seating_tables').get()).docs) caps.set(d.data().number as number, d.data().capacity as number)
    for (let i = 0; i < wantTables.length; i += 30) for (const d of (await db.collection('seating_assignments').where('table_no', 'in', wantTables.slice(i, i + 30)).get()).docs) d.data().kind === 'reserved' ? held.add(d.id) : taken.set(d.id, d.data())
  }
  /** Menulis penempatan satu tenant: orang ke-i diberi perwakilan ke-i (bila ada), sisanya atas nama tenant. Slot internal dipilih otomatis. */
  const seat = async (tenantId: string, company: string, slots: Slot[], reps: { id: string; name: string }[]) => {
    for (let i = 0; i < slots.length; i++) {
      const id = sid(slots[i].table, slots[i].seat), rep = reps[i]
      await w.set(db.collection('seating_assignments').doc(id), { id, table_no: slots[i].table, seat_no: slots[i].seat, kind: 'assigned', tenant_id: tenantId, company_name: company, representative_id: rep?.id ?? null, label: rep?.name ?? null, created_at: ts, updated_at: ts })
    }
  }
  let ok = 0, updated = 0, seated = 0; const touched: string[] = [], made = new Set<string>(); const failed: { line: number; name: string; reason: string }[] = []
  for (const r of rows) {
    const line = Number(r.line) || 0, row = clean({ company_name: r.company, contact_name: r.contact, position: r.position, company_email: r.email, whatsapp_number: r.wa, company_address: r.address, notes: r.notes })
    if (typeof row === 'string') { failed.push({ line, name: String(r.company || ''), reason: row }); continue }
    const key = nameKey(row.company_name), dup = have.get(key), sp = spec.get(r)!
    if (made.has(key)) { failed.push({ line, name: row.company_name, reason: 'Duplikat dalam file' }); continue }
    if (sp.error) { failed.push({ line, name: row.company_name, reason: sp.error }); continue }
    if (dup) {
      // Import ulang: hanya melengkapi/memperbarui kontak dari file (nilai kosong di file tidak pernah menimpa data yang ada)
      const o = dup.data(), patch: Record<string, string> = {}
      for (const k of ['contact_name', 'position', 'company_email', 'whatsapp_number', 'company_address', 'notes'] as const) { const v = row[k]; if (updateExisting && v && v !== o[k]) patch[k] = v }
      // Meja: tenant yang sudah punya meja tidak diubah (pindah meja lewat menu Seating); yang belum punya diberi meja dari file (import ulang aman diulang).
      const mine = sp.tables.length ? await db.collection('seating_assignments').where('tenant_id', '==', dup.id).get() : null, wantSeat = !!mine && mine.empty
      if (!Object.keys(patch).length && !wantSeat) { failed.push({ line, name: row.company_name, reason: sp.tables.length ? 'Sudah ada, sudah punya meja' : updateExisting ? 'Sudah ada, tidak ada perubahan' : 'Duplikat' }); continue }
      let slots: Slot[] = [], free: { id: string; name: string }[] = []
      if (wantSeat) {
        const reps = await db.collection('representatives').where('tenant_id', '==', dup.id).get()
        free = reps.docs.map(d => d.data() as RepDoc).filter(x => x.attendance_status !== 'digantikan').sort((a, z) => a.created_at.localeCompare(z.created_at)).map(x => ({ id: x.id, name: x.representative_name }))
        const al = allocateSlots(sp.tables, Math.max(1, free.length), caps, taken, claimed, held); if (al.error) { failed.push({ line, name: row.company_name, reason: al.error }); continue }
        slots = al.slots
      }
      if (Object.keys(patch).length) {
        await w.update(dup.ref, { ...patch, updated_at: ts }); touched.push(dup.id)
        await w.set(db.collection('activity_logs').doc(), auditData(c, 'update', 'tenant', 'tenants update (import ulang)', { old: Object.fromEntries(Object.keys(patch).map(k => [k, o[k] ?? null])), new: patch }))
      }
      if (slots.length) { await seat(dup.id, o.company_name as string, slots, free); seated += slots.length; touched.push(dup.id) }
      updated++; continue
    }
    const names = repNames(r.reps); let slots: Slot[] = []
    if (sp.tables.length) { const al = allocateSlots(sp.tables, Math.max(1, names.length), caps, taken, claimed, held); if (al.error) { failed.push({ line, name: row.company_name, reason: al.error }); continue }; slots = al.slots }
    made.add(key)
    const id = randomUUID(), doc = { id, ...row, name_key: key, created_at: ts, updated_at: ts, deleted_at: null }, reps: RepDoc[] = []
    await w.set(db.collection('tenants').doc(id), doc)
    const inv = await newInvitation(db, w, id, base)
    for (const n of names) {
      const rid = randomUUID(), rd: RepDoc = { id: rid, tenant_id: id, representative_name: n, attendance_status: 'terdaftar', created_at: ts, updated_at: ts, created_by: c.uid, updated_by: c.uid }
      reps.push(rd); await w.set(db.collection('representatives').doc(rid), { ...rd })
      await w.set(db.collection('rep_logs').doc(), { tenant_id: id, representative_id: rid, activity_type: 'tambah', old_name: null, new_name: n, old_status: null, new_status: 'terdaftar', reason: null, performed_by: c.uid, performed_by_name: c.profile.full_name, created_at: ts })
    }
    await w.set(db.collection('overview').doc(id), overviewDoc(id, doc, inv.code, null, reps, inv.tokenHash))
    await seat(id, row.company_name, slots, reps.map(x => ({ id: x.id, name: x.representative_name }))); seated += slots.length
    await w.set(db.collection('activity_logs').doc(), auditData(c, 'insert', 'tenant', 'tenants insert', { new: { ...row, perwakilan: names.length ? names : undefined, meja: sp.tables.length ? sp.tables.join(', ') : undefined } }))
    ok++
  }
  await w.flush()
  for (const id of touched) await syncTenant(db, id)
  return json({ ok, updated, seated, failed })
}

async function importLog(c: Caller, b: Record<string, unknown>) {
  const n = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0))
  const details = (Array.isArray(b.details) ? b.details : []).slice(0, 200).map(d => { const x = d as Record<string, unknown>; return { line: n(x.line), name: String(x.name ?? '').slice(0, 200), reason: String(x.reason ?? '').slice(0, 200) } })
  const rec = { file_name: str(b.file, 200), total_rows: n(b.total), success_rows: n(b.success), failed_rows: n(b.failed), error_details: details, imported_by: c.uid, created_at: nowIso() }
  await c.db.collection('import_logs').add(rec)
  await audit(c, 'import_tenant', 'tenant', `Import tenant dari ${rec.file_name || 'file'}: ${rec.success_rows} berhasil, ${rec.failed_rows} gagal`, { new: { total: rec.total_rows, berhasil: rec.success_rows, gagal: rec.failed_rows } })
  return json({ ok: true })
}
