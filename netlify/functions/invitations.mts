// Pembuatan undangan + QR unik (admin). Token tidak disimpan: hanya hash-nya (koleksi `tokens`). Aksi: generate | regenerate | reveal
import { randomUUID } from 'node:crypto'
import { json, configError, requireCaller, isResponse, audit, deriveToken, hashToken, newCode, invitationSlugLink, linkKey, siteUrl, BatchWriter, nowIso, guard } from '../lib/common.mts'
import { scanHash } from '../lib/overview.mts'

const ID_RE = /^[0-9a-f-]{36}$/i

export default (req: Request) => guard(async () => {
  if (req.method !== 'POST') return json({ error: 'Metode tidak didukung.' }, 405)
  const cfg = configError(); if (cfg) return cfg
  const c = await requireCaller(req, ['superadmin', 'admin']); if (isResponse(c)) return c
  const body = await req.json().catch(() => ({})) as { action?: string; tenantIds?: string[]; all?: boolean; invitationId?: string; ids?: string[]; quiet?: boolean }
  const base = `${siteUrl(req)}/undangan`, db = c.db

  if (body.action === 'generate') {
    let tenantIds: string[]
    if (body.all) tenantIds = (await db.collection('tenants').where('deleted_at', '==', null).get()).docs.map(d => d.id)
    else {
      const ids = (body.tenantIds || []).filter(i => ID_RE.test(i)).slice(0, 500)
      if (!ids.length) return json({ error: 'Pilih tenant terlebih dahulu.' }, 400)
      const snaps = await db.getAll(...ids.map(i => db.collection('tenants').doc(i)))
      tenantIds = snaps.filter(s => s.exists && !s.data()?.deleted_at).map(s => s.id)
    }
    // Muat sekali: undangan aktif yang sudah ada dan semua kode yang terpakai (kode harus unik)
    const invs = (await db.collection('invitations').get()).docs.map(d => d.data())
    const sudah = new Set(invs.filter(i => i.is_active).map(i => i.tenant_id as string)), kode = new Set(invs.map(i => i.invitation_code as string))
    const target = tenantIds.filter(id => !sudah.has(id))
    const w = new BatchWriter(db); let created = 0; const gagal: string[] = [], ts = nowIso()
    for (const tid of target) {
      let code = newCode(), n = 0; while (kode.has(code) && n++ < 20) code = newCode()
      if (kode.has(code)) { gagal.push(`${tid}: gagal membuat kode unik`); continue }
      kode.add(code)
      const id = randomUUID(), token = deriveToken(id, 1)
      await w.set(db.collection('invitations').doc(id), { id, tenant_id: tid, invitation_code: code, token_version: 1, invitation_url: base, email_status: 'belum', whatsapp_status: 'belum', is_active: true, created_at: ts, updated_at: ts })
      await w.set(db.collection('tokens').doc(hashToken(token)), { invitation_id: id, token_version: 1 })
      await w.set(db.collection('overview').doc(tid), { invitation_code: code, token_hash: hashToken(token) }, true)   // token_hash: dipakai browser untuk mencocokkan scan tanpa ke server
      created++
    }
    await w.flush()
    await audit(c, 'generate_qr', 'undangan', `Membuat ${created} undangan dan QR Code`, { new: { dibuat: created, dilewati: tenantIds.length - target.length, gagal: gagal.length } })
    return json({ created, skipped: tenantIds.length - target.length, failed: gagal.length, errors: gagal.slice(0, 5) })
  }

  if (body.action === 'regenerate') {
    const ref = db.collection('invitations').doc(ID_RE.test(body.invitationId || '') ? body.invitationId! : 'x'), s = await ref.get(), inv = s.data()
    if (!inv || !inv.is_active) return json({ error: 'Undangan tidak ditemukan atau tidak aktif.' }, 404)
    const version = (inv.token_version as number) + 1, token = deriveToken(ref.id, version)
    const w = new BatchWriter(db)
    await w.delete(db.collection('tokens').doc(hashToken(deriveToken(ref.id, inv.token_version))))   // QR lama tidak berlaku lagi
    await w.set(db.collection('tokens').doc(hashToken(token)), { invitation_id: ref.id, token_version: version })
    await w.update(ref, { token_version: version, email_status: 'belum', whatsapp_status: 'belum', updated_at: nowIso() })
    await w.set(db.collection('overview').doc(inv.tenant_id as string), { token_hash: scanHash(ref.id, version) }, true)   // QR lama langsung tidak cocok lagi di browser staf
    await w.flush()
    await audit(c, 'regenerate_qr', 'undangan', `QR Code undangan ${inv.invitation_code} dibuat ulang (QR lama tidak berlaku)`, { old: { token_version: inv.token_version }, new: { token_version: version } })
    return json({ ok: true })
  }

  if (body.action === 'reveal') {
    const ids = (body.ids || []).filter(i => ID_RE.test(i)).slice(0, 200)
    if (!ids.length) return json({ error: 'Tidak ada undangan dipilih.' }, 400)
    const invs = (await db.getAll(...ids.map(i => db.collection('invitations').doc(i)))).filter(s => s.exists && s.data()?.is_active)
    // quiet = pengambilan di latar belakang oleh browser (prefetch): tanpa nama tenant di respons & tanpa audit; pemakaian nyata (salin/unduh) dicatat browser lewat fungsi activity.
    // Nama tenant tetap dibaca untuk menyusun tautan yang mudah dibaca (/undangan/nama-jabatan-perusahaan-kunci).
    const [tens] = await Promise.all([db.getAll(...invs.map(s => db.collection('tenants').doc(s.data()!.tenant_id))),
      body.quiet ? Promise.resolve() : audit(c, 'unduh_qr', 'undangan', `Mengambil ${invs.length} QR Code untuk diunduh`, { new: { jumlah: invs.length } })])   // audit berjalan paralel dengan pembacaan tenant
    const tn = new Map(tens.map(t => [t.id, t.data() || {}]))
    // Pastikan kunci tautan tersimpan pada undangan (dipakai halaman publik untuk mencari undangan). Undangan lama terisi otomatis di sini.
    const w = new BatchWriter(db)
    for (const s of invs) { const i = s.data()!, k = linkKey(s.id, i.token_version); if (i.link_key !== k) await w.update(s.ref, { link_key: k }) }
    await w.flush()
    const items = invs.map(s => {
      const i = s.data()!, token = deriveToken(s.id, i.token_version), t = tn.get(i.tenant_id) || {}
      const link = invitationSlugLink(req, t, s.id, i.token_version)
      return body.quiet ? { id: s.id, code: i.invitation_code as string, token, link } : { id: s.id, code: i.invitation_code as string, company_name: (t.company_name as string) || '', token, link }
    })
    return json({ items })
  }
  return json({ error: 'Aksi tidak dikenal.' }, 400)
})
