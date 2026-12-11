// Validasi QR dan penyimpanan check-in (semua role staf). Aksi: lookup | save
// `save` berjalan dalam SATU transaksi Firestore (pengganti fungsi SQL save_checkin): dokumen kehadiran memakai id = id tenant,
// sehingga dua petugas yang memindai tenant yang sama tidak menghasilkan check-in ganda.
import { randomUUID } from 'node:crypto'
import { json, configError, requireCaller, isResponse, audit, auditData, hashToken, nowIso, guard, HttpError, type Caller } from '../lib/common.mts'
import { overviewDoc, scanHash, type AttDoc, type RepDoc } from '../lib/overview.mts'
import { parseScanInput } from '../../shared/codes.ts'

/** `cid` = id yang dibuat browser untuk nama BARU. Dipakai ulang pada percobaan ulang, sehingga simpan yang terulang tidak membuat nama ganda. */
interface Rep { id?: string | null; cid?: string | null; name: string; status: string }
const STATUS = ['terdaftar', 'hadir', 'tidak_hadir', 'digantikan']
const ID_RE = /^[0-9a-f-]{36}$/i

export default (req: Request) => guard(async () => {
  if (req.method !== 'POST') return json({ error: 'Metode tidak didukung.' }, 405)
  const cfg = configError(); if (cfg) return cfg
  const c = await requireCaller(req, ['superadmin', 'admin', 'petugas']); if (isResponse(c)) return c
  const body = await req.json().catch(() => ({})) as { action?: string; input?: string; tenant_id?: string; reps?: Rep[]; adjust?: number; reason?: string; souvenir?: number }
  if (body.action === 'ping') return json({ ok: true })   // pemanasan fungsi dari halaman scan
  if (body.action === 'lookup') return lookup(c, body)
  if (body.action === 'scan_log') return scanLog(c, body)
  if (body.action === 'save') return save(c, body)
  return json({ error: 'Aksi tidak dikenal.' }, 400)
})

async function lookup(c: Caller, body: { input?: string; tenant_id?: string }) {
  const db = c.db
  let inv: { id: string; tenant_id: string; invitation_code: string; is_active: boolean; token_version: number } | null = null
  const viaScan = !body.tenant_id
  const fromDoc = (id: string, d: FirebaseFirestore.DocumentData | undefined) => d ? { id, tenant_id: d.tenant_id as string, invitation_code: d.invitation_code as string, is_active: !!d.is_active, token_version: Number(d.token_version) || 1 } : null
  if (body.tenant_id) {
    if (!ID_RE.test(body.tenant_id)) return json({ status: 'not_found' })
    const s = await db.collection('invitations').where('tenant_id', '==', body.tenant_id).where('is_active', '==', true).limit(1).get()
    inv = s.empty ? null : fromDoc(s.docs[0].id, s.docs[0].data())
  } else {
    const p = parseScanInput(body.input || '')
    if (p.kind === 'empty') return json({ status: 'empty' })
    if (p.kind === 'incomplete') { await audit(c, 'scan_gagal', 'registrasi', 'Data scan tidak lengkap atau tidak dikenal', { new: { panjang: String(body.input || '').length } }); return json({ status: 'incomplete' }) }
    if (p.kind === 'token') {
      const tk = (await db.collection('tokens').doc(hashToken(p.token)).get()).data()
      if (tk) { const s = await db.collection('invitations').doc(tk.invitation_id).get(), d = s.data(); if (d && d.token_version === tk.token_version) inv = fromDoc(s.id, d) }   // token versi lama tidak berlaku
    } else {
      const s = await db.collection('invitations').where('invitation_code', '==', p.code).where('is_active', '==', true).limit(1).get()
      inv = s.empty ? null : fromDoc(s.docs[0].id, s.docs[0].data())
    }
  }
  if (!inv) { if (viaScan) await audit(c, 'scan_gagal', 'registrasi', 'QR Code / kode tidak ditemukan'); return json({ status: 'not_found' }) }
  const [tS, attS, repS] = await Promise.all([db.collection('tenants').doc(inv.tenant_id).get(), db.collection('attendance').doc(inv.tenant_id).get(), db.collection('representatives').where('tenant_id', '==', inv.tenant_id).get()])
  const t = tS.data()
  if (!t || t.deleted_at || !inv.is_active) return json({ status: 'inactive', company_name: t?.company_name || null })
  const att = attS.data() as AttDoc | undefined
  const reps = repS.docs.map(d => d.data() as RepDoc).sort((a, b) => a.created_at.localeCompare(b.created_at))
  // Jalur ini hanya dipakai bila browser tidak bisa mencocokkan QR sendiri (data belum termuat / undangan lama). Sekalian perbaiki indeks scan
  // di `overview` supaya scan berikutnya untuk tenant ini langsung cocok di browser tanpa ke server.
  const heal = viaScan ? db.collection('overview').doc(inv.tenant_id).set({ token_hash: scanHash(inv.id, inv.token_version) }, { merge: true }) : null
  if (att && viaScan) {   // pemindaian ulang dicatat sebagai riwayat, bukan check-in baru
    const total = att.representative_count + att.adjusted_representative_count
    await Promise.all([heal, db.collection('checkin_logs').add({ attendance_id: att.id, tenant_id: inv.tenant_id, company_name: t.company_name, invitation_code: inv.invitation_code, activity_type: 'scan_ulang', old_count: total, new_count: total, reason: null, performed_by: c.uid, performed_by_name: c.profile.full_name, created_at: nowIso() }),
      audit(c, 'scan_ulang', 'registrasi', `Pemindaian ulang ${t.company_name}`)])
  } else await heal
  // QR yang sudah dipakai check-in tidak boleh discan lagi (pemindaian dicatat di atas sebagai scan_ulang). Koreksi data lewat menu Data Kehadiran (lookup per tenant_id).
  if (att && viaScan) return json({ status: 'already', company_name: t.company_name, tenant: { id: inv.tenant_id, company_name: t.company_name, contact_name: t.contact_name ?? null },
    attendance: { checked_in_at: att.checked_in_at, checked_in_by_name: att.checked_in_by_name, representative_count: att.representative_count, adjusted: att.adjusted_representative_count, souvenir: att.souvenir_count ?? 0 } })
  return json({
    status: 'ok', tenant: { id: inv.tenant_id, company_name: t.company_name, contact_name: t.contact_name ?? null }, invitation: { id: inv.id, code: inv.invitation_code },
    attendance: att ? { checked_in_at: att.checked_in_at, checked_in_by_name: att.checked_in_by_name, representative_count: att.representative_count, adjusted: att.adjusted_representative_count, souvenir: att.souvenir_count ?? 0 } : null,
    reps: reps.map(r => ({ id: r.id, name: r.representative_name, status: r.attendance_status })),
  })
}

/** Catatan scan yang dikirim browser di LATAR BELAKANG (tidak ditunggu), supaya hasil scan tampil seketika. Isi diambil dari `overview`, bukan dari kiriman browser. */
async function scanLog(c: Caller, body: { kind?: string; tenant_id?: string; length?: number }) {
  const db = c.db
  if (body.kind === 'incomplete') {
    await audit(c, 'scan_gagal', 'registrasi', 'Data scan tidak lengkap atau tidak dikenal', { new: { panjang: Math.min(10000, Math.max(0, Math.floor(Number(body.length)) || 0)) } })
    return json({ ok: true })
  }
  if (body.kind === 'rescan' && ID_RE.test(body.tenant_id || '')) {
    const id = body.tenant_id!, ov = (await db.collection('overview').doc(id).get()).data()
    if (!ov || !ov.checked_in) return json({ ok: true })
    await Promise.all([
      db.collection('checkin_logs').add({ attendance_id: id, tenant_id: id, company_name: ov.company_name, invitation_code: ov.invitation_code ?? null, activity_type: 'scan_ulang', old_count: ov.final_count ?? 0, new_count: ov.final_count ?? 0, reason: null, performed_by: c.uid, performed_by_name: c.profile.full_name, created_at: nowIso() }),
      audit(c, 'scan_ulang', 'registrasi', `Pemindaian ulang ${ov.company_name}`),
    ])
    return json({ ok: true })
  }
  return json({ error: 'Jenis catatan scan tidak dikenal.' }, 400)
}

async function save(c: Caller, body: { tenant_id?: string; reps?: Rep[]; adjust?: number; reason?: string; souvenir?: number }) {
  const tenantId = body.tenant_id || ''
  if (!ID_RE.test(tenantId)) return json({ error: 'Tenant tidak valid.' }, 400)
  const reps = (Array.isArray(body.reps) ? body.reps : []).slice(0, 100).map(r => ({ id: r.id || null, cid: ID_RE.test(String(r.cid || '')) ? String(r.cid) : null, name: String(r.name || '').trim().slice(0, 150), status: String(r.status || 'hadir') }))
  if (reps.some(r => !r.name)) return json({ error: 'Nama perwakilan tidak boleh kosong.' }, 400)
  if (reps.some(r => !STATUS.includes(r.status))) return json({ error: 'Status perwakilan tidak valid.' }, 400)
  const adjust = Math.floor(Number(body.adjust ?? 0))
  if (!Number.isFinite(adjust) || adjust < 0 || adjust > 1000) return json({ error: 'Jumlah penyesuaian harus berupa angka 0 atau lebih.' }, 400)
  // Jumlah souvenir yang diterima (0 = tidak mengambil). Tidak dikirim = nilai lama dipertahankan. Anjuran maks. 2, tetapi boleh lebih.
  const souvenir = body.souvenir === undefined ? null : Math.floor(Number(body.souvenir))
  if (souvenir !== null && (!Number.isFinite(souvenir) || souvenir < 0 || souvenir > 100)) return json({ error: 'Jumlah souvenir harus angka 0 sampai 100.' }, 400)
  const reason = String(body.reason || '').trim().slice(0, 500) || null
  const db = c.db, name = c.profile.full_name

  const result = await db.runTransaction(async tx => {
    // --- semua pembacaan dulu (syarat transaksi Firestore)
    const attRef = db.collection('attendance').doc(tenantId)
    const [tS, invS, attS, repS] = await Promise.all([   // dibaca bersamaan (bukan satu per satu) supaya penyimpanan lebih cepat
      tx.get(db.collection('tenants').doc(tenantId)),
      tx.get(db.collection('invitations').where('tenant_id', '==', tenantId).where('is_active', '==', true).limit(1)),
      tx.get(attRef),
      tx.get(db.collection('representatives').where('tenant_id', '==', tenantId)),
    ])
    const t = tS.data()
    if (!t || t.deleted_at) throw new HttpError('Tenant tidak ditemukan.')
    if (invS.empty) throw new HttpError('Undangan tenant tidak aktif.')
    const inv = invS.docs[0], invCode = inv.data().invitation_code as string
    const existing = new Map(repS.docs.map(d => [d.id, d.data() as RepDoc]))
    // `cid` buatan browser tidak boleh menimpa dokumen perwakilan milik tenant lain: cid yang sudah dipakai dokumen lain diabaikan (dibuatkan id baru).
    // Pembacaan ini harus sebelum penulisan mana pun (syarat transaksi Firestore), dan hanya terjadi bila ada nama baru.
    const fresh = [...new Set(reps.filter(r => !r.id && r.cid && !existing.has(r.cid)).map(r => r.cid!))], claimed = new Set<string>()
    if (fresh.length) for (const d of await tx.getAll(...fresh.map(id => db.collection('representatives').doc(id)))) if (d.exists) claimed.add(d.id)
    const seen = new Set<string>()   // cid kembar dalam satu kiriman: hanya yang pertama dipakai
    const rs = reps.map(r => { const okc = !!r.cid && !claimed.has(r.cid) && !seen.has(r.cid); if (okc) seen.add(r.cid!); return { ...r, cid: okc ? r.cid : null } })

    const created = !attS.exists, old = attS.data() as AttDoc | undefined, ts = nowIso()
    const oldFinal = old ? old.representative_count + old.adjusted_representative_count : 0, oldAdj = old?.adjusted_representative_count ?? 0
    const oldSouvenir = old?.souvenir_count ?? 0, newSouvenir = souvenir ?? oldSouvenir
    const keep = new Set(rs.map(r => r.id || r.cid).filter((x): x is string => !!x))
    const logs: Record<string, unknown>[] = [], finalReps: { attendance_status: string }[] = []
    const repLog = (activity_type: string, p: Record<string, unknown>) => logs.push({ tenant_id: tenantId, activity_type, old_name: null, new_name: null, old_status: null, new_status: null, reason, performed_by: c.uid, performed_by_name: name, created_at: ts, ...p })

    // --- nama yang tidak ada lagi di daftar dihapus
    for (const [id, r] of existing) if (!keep.has(id)) {
      tx.delete(db.collection('representatives').doc(id)); repLog('hapus', { representative_id: id, old_name: r.representative_name, old_status: r.attendance_status })
    }
    for (const r of rs) {
      const key = r.id || r.cid, e = key ? existing.get(key) : undefined   // nama baru yang sudah tersimpan oleh percobaan sebelumnya (cid sama) diperlakukan sebagai nama yang ada
      if (!r.id && !e) {
        const id = r.cid || randomUUID()
        tx.set(db.collection('representatives').doc(id), { id, tenant_id: tenantId, representative_name: r.name, attendance_status: r.status, created_at: ts, updated_at: ts, created_by: c.uid, updated_by: c.uid })
        repLog('tambah', { representative_id: id, new_name: r.name, new_status: r.status }); finalReps.push({ attendance_status: r.status }); continue
      }
      if (!e) continue   // id tidak dikenal (mis. sudah dihapus admin): diabaikan, sama seperti perilaku sebelumnya
      finalReps.push({ attendance_status: r.status })
      if (e.representative_name === r.name && e.attendance_status === r.status) continue
      tx.update(db.collection('representatives').doc(key!), { representative_name: r.name, attendance_status: r.status, updated_by: c.uid, updated_at: ts })
      const act = e.representative_name !== r.name ? 'ganti_nama' : r.status === 'digantikan' ? 'digantikan' : 'ubah_status'
      repLog(act, { representative_id: key!, old_name: e.representative_name, new_name: r.name, old_status: e.attendance_status, new_status: r.status })
    }
    const hadir = finalReps.filter(r => r.attendance_status === 'hadir').length, newFinal = hadir + adjust, changes = logs.length
    if (created && newFinal < 1) throw new HttpError('Check-in membutuhkan minimal 1 perwakilan hadir atau penyesuaian jumlah.')

    // --- semua penulisan
    for (const l of logs) tx.set(db.collection('rep_logs').doc(), l)
    const att: AttDoc = created
      ? { id: tenantId, tenant_id: tenantId, invitation_id: inv.id, representative_count: hadir, adjusted_representative_count: adjust, souvenir_count: newSouvenir, checked_in_at: ts, checked_in_by: c.uid, checked_in_by_name: name, created_at: ts, updated_at: ts }
      : { ...old!, representative_count: hadir, adjusted_representative_count: adjust, souvenir_count: newSouvenir, updated_at: ts }
    tx.set(attRef, att)
    tx.set(db.collection('overview').doc(tenantId), overviewDoc(tenantId, t as { company_name: string; contact_name?: string | null }, invCode, att, finalReps, scanHash(inv.id, Number(inv.data().token_version) || 1)))
    const ckl = (activity_type: string, old_count: number) => tx.set(db.collection('checkin_logs').doc(), { attendance_id: tenantId, tenant_id: tenantId, company_name: t.company_name, invitation_code: invCode, activity_type, old_count, new_count: newFinal, reason, performed_by: c.uid, performed_by_name: name, created_at: ts })
    if (created) ckl('check_in', 0)
    else if (changes > 0 || oldFinal !== newFinal || oldSouvenir !== newSouvenir) ckl(oldAdj !== adjust && changes === 0 ? 'penyesuaian_jumlah' : 'perubahan', oldFinal)
    if (created || changes > 0 || oldFinal !== newFinal || oldSouvenir !== newSouvenir) {
      tx.set(db.collection('activity_logs').doc(), auditData({ db, profile: c.profile, ip: c.ip, ua: c.ua }, created ? 'check-in' : 'ubah check-in', 'registrasi', created ? 'Check-in tenant' : 'Perubahan data check-in tenant', {
        old: created ? null : { tenant_id: tenantId, jumlah_akhir: oldFinal, penyesuaian: oldAdj, souvenir: oldSouvenir }, new: { tenant_id: tenantId, jumlah_akhir: newFinal, penyesuaian: adjust, jumlah_nama_hadir: hadir, souvenir: newSouvenir }, reason: reason ?? undefined }))
    }
    return { created, attendance_id: tenantId, representative_count: hadir, adjusted: adjust, final: newFinal }
  })
  return json(result)
}
