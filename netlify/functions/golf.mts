// Golf Networking (12 Des 2026): modul TERPISAH dari Tenant Award.
// Koleksi sendiri: `golf_guests` (data tamu), `golf_logs` (riwayat check-in + distribusi). Keduanya hanya diakses lewat fungsi ini.
// Aksi publik (tanpa login): GET ?id= (nama tamu untuk undangan), POST rsvp (formulir konfirmasi, termasuk ukuran jersey).
// Aksi staf: list, history, checkin  | Aksi admin: add_one, import_rows, update, delete, uncheck, mark_sent, send_email, send_wa
import { randomBytes } from 'node:crypto'
import { json, configError, requireCaller, isResponse, nowIso, guard, fdb, audit, getSettings, slugify, HttpError } from '../lib/common.mts'
import { kirimPesan, FonnteError, fonnteConfigured } from '../lib/fonnte.mts'
import { kirimEmail, MailError } from '../lib/mail.mts'
import { isiEmailGolf, waPenuh, waArahEmail, GOLF } from '../lib/golfmsg.mts'
import QRCode from 'qrcode'
import { normalizePhone, isPhone, isEmail, normalizeJersey, JERSEY_SIZES } from '../../shared/codes.ts'

const ID = /^[a-f0-9]{24}$/
const MAX_GUESTS = 600
const txt = (v: unknown, max: number) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max)
const same = (a: unknown, b: string) => String(a).toLowerCase() === b.toLowerCase()
const waOf = (v: unknown) => normalizePhone(txt(v, 30))

/** Tautan undangan golf: /golf/<nama-tamu>. Tautan lama berbentuk /golf/<id acak> tetap berlaku. */
const guestLink = (req: Request, key: string) => `${(process.env.SITE_URL || process.env.URL || new URL(req.url).origin).replace(/\/$/, '')}/golf/${key}`
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
/** Slug dari nama (mis. "Budi Santoso, S.T." -> budi-santoso). Nama kembar mendapat akhiran -2, -3, dst. */
const makeSlug = (name: string, taken: Set<string>) => {
  let base = slugify(name.split(',')[0]).slice(0, 60).replace(/-+$/, '') || 'tamu'
  if (ID.test(base) || ['konfirmasi'].includes(base)) base = `tamu-${base}`   // jangan menyerupai id acak atau halaman formulir
  let slug = base, n = 2
  while (taken.has(slug)) slug = `${base}-${n++}`
  taken.add(slug); return slug
}
/** Mencari tamu lewat slug nama atau id lama. */
const findGuest = async (col: FirebaseFirestore.CollectionReference, key: string) => {
  if (ID.test(key)) { const d = await col.doc(key).get(); return d.exists ? d : null }
  if (!SLUG.test(key) || key.length > 80) return null
  const r = await col.where('slug', '==', key).limit(1).get(); return r.docs[0] ?? null
}

export default async (req: Request) => guard(async () => {
  const bad = configError(); if (bad) return bad

  /* ------------------------------------------------------------------ publik */
  if (req.method === 'GET') {   // halaman undangan tamu: hanya nama
    const key = (new URL(req.url).searchParams.get('id') || '').toLowerCase()
    const g = (await findGuest(fdb().collection('golf_guests'), key))?.data()
    return g ? json({ name: g.name }) : json({ error: 'Undangan tidak ditemukan.' }, 404)
  }
  const b = await req.json().catch(() => ({}))

  if (b.action === 'rsvp') {   // formulir konfirmasi publik; tidak mengembalikan id/link undangan
    const name = txt(b.name, 60), company = txt(b.company, 60), position = txt(b.position, 60), wa = waOf(b.wa), email = txt(b.email, 80)
    if (!name || !['ikut', 'tidak'].includes(b.rsvp)) throw new HttpError('Isi nama dan pilihan kehadiran.')
    if (wa && !isPhone(wa)) throw new HttpError('Nomor WhatsApp tidak valid (contoh: 0812xxxxxxxx).')
    if (email && !isEmail(email)) throw new HttpError('Alamat email tidak valid.')
    // Ukuran jersey wajib bagi yang ikut; nilainya harus salah satu ukuran baku.
    const jersey = normalizeJersey(b.jersey)
    if (txt(b.jersey, 10) && !jersey) throw new HttpError(`Ukuran jersey tidak valid. Pilih salah satu: ${JERSEY_SIZES.join(', ')}.`)
    if (b.rsvp === 'ikut' && !jersey) throw new HttpError('Pilih ukuran jersey Anda.')
    const col = fdb().collection('golf_guests'), docs = (await col.get()).docs
    const old = docs.find(d => same(d.data().name, name))
    // Formulir hanya MENGISI data yang kosong / memperbarui konfirmasi; tidak menimpa data yang sudah dirapikan panitia.
    const fill = { ...(company ? { company } : {}), ...(position ? { position } : {}), ...(wa ? { wa } : {}), ...(email ? { email } : {}) }
    // Ukuran jersey adalah pilihan tamu sendiri saat konfirmasi, jadi (tidak seperti kontak di atas) pilihan terbaru menggantikan isian lama.
    const rsvp = { rsvp: b.rsvp, rsvp_at: nowIso(), ...(b.rsvp === 'ikut' ? { jersey } : {}) }
    if (old) {
      const cur = old.data(), keep = Object.fromEntries(Object.entries(fill).filter(([k]) => !cur[k]))
      await col.doc(old.id).update({ ...rsvp, ...keep })
    } else if (docs.length >= MAX_GUESTS) throw new HttpError('Formulir sudah penuh. Hubungi panitia.')
    else await col.doc(randomBytes(12).toString('hex')).set({ name, slug: makeSlug(name, new Set(docs.map(d => String(d.data().slug || '')))), company: '', position: '', wa: '', email: '', notes: '', jersey: '', ...fill, ...rsvp, source: 'form', created_at: nowIso(), checked_in_at: null })
    return json({ ok: true })
  }

  /* ------------------------------------------------------------------ staf */
  const c = await requireCaller(req, ['superadmin', 'admin', 'petugas'], 'golf'); if (isResponse(c)) return c
  const col = c.db.collection('golf_guests'), logs = c.db.collection('golf_logs'), admin = c.profile.role !== 'petugas'
  const log = (type: string, g: { id: string; name: string }, extra: Record<string, unknown> = {}) =>
    logs.add({ type, guest_id: g.id, guest_name: g.name, by: c.profile.full_name, by_uid: c.uid, at: nowIso(), ...extra })
  const needId = (id: unknown) => { if (!ID.test(String(id))) throw new HttpError('Tamu tidak valid.'); return String(id) }

  // Petugas registrasi tidak perlu kontak pribadi tamu (WhatsApp/email/catatan/distribusi), sama seperti aturan di Tenant Award.
  const PRIVATE = ['wa', 'email', 'notes', 'dist_status', 'dist_channel', 'dist_at', 'dist_by', 'dist_error', 'email_status', 'email_error', 'wa_status', 'wa_error']
  const view = (d: FirebaseFirestore.QueryDocumentSnapshot) => { const o: Record<string, unknown> = { id: d.id, ...d.data() }; if (!admin) PRIVATE.forEach(k => delete o[k]); return o }
  if (b.action === 'list') {
    const docs = (await col.orderBy('name').get()).docs, missing = docs.filter(d => !d.data().slug)
    if (admin && missing.length) {   // tamu lama belum punya slug nama: dibuatkan sekali, tautan lama (id acak) tetap berlaku
      const taken = new Set(docs.map(d => String(d.data().slug || ''))), w = c.db.batch(), fix = new Map<string, string>()
      for (const d of missing.slice(0, 400)) { const slug = makeSlug(String(d.data().name), taken); fix.set(d.id, slug); w.update(d.ref, { slug }) }
      await w.commit()
      return json({ guests: docs.map(d => view(d)).map(g => (fix.has(String(g.id)) ? { ...g, slug: fix.get(String(g.id)) } : g)) })
    }
    return json({ guests: docs.map(view) })
  }

  if (b.action === 'history') {
    const n = Math.min(Math.max(Number(b.limit) || 300, 1), 2000)
    return json({ logs: (await logs.orderBy('at', 'desc').limit(n).get()).docs.map(d => ({ id: d.id, ...d.data() })) })
  }

  if (b.action === 'checkin') {
    // `id` bisa berupa id tamu, atau tautan penuh /golf/<id> (isi QR)
    const raw = String(b.id ?? '').trim(), key = decodeURIComponent(raw.split(/[?#]/)[0].split('/').filter(Boolean).pop() || '').toLowerCase()
    const via = ['kamera', 'usb', 'manual', 'daftar'].includes(b.via) ? b.via : 'manual'
    const found = key ? await findGuest(col, key) : null, id = found?.id || ''
    if (!found) {
      await logs.add({ type: 'scan_tidak_valid', guest_id: null, guest_name: '-', note: raw.slice(0, 60), via, by: c.profile.full_name, by_uid: c.uid, at: nowIso() })
      throw new HttpError('QR bukan undangan Golf.')
    }
    return c.db.runTransaction(async t => {
      const ref = col.doc(id), g = (await t.get(ref)).data()
      if (!g) throw new HttpError('Tamu tidak ditemukan.', 404)
      const at = nowIso(), base = { guest_id: id, guest_name: g.name, company: g.company || '', via, by: c.profile.full_name, by_uid: c.uid, at }
      if (!g.checked_in_at) {
        t.update(ref, { checked_in_at: at, checked_in_by: c.profile.full_name, checked_in_via: via })
        t.set(logs.doc(), { type: 'check_in', ...base })
      } else t.set(logs.doc(), { type: 'scan_ulang', ...base })
      return json({ id, name: g.name, company: g.company || '', position: g.position || '', jersey: g.jersey || '', rsvp: g.rsvp || null, already: g.checked_in_at || null, already_by: g.checked_in_by || null })
    })
  }

  if (!admin) throw new HttpError('Anda tidak berwenang.', 403)

  /* ------------------------------------------------------------------ admin: data tamu */
  const fields = (src: Record<string, unknown>) => {
    const name = txt(src.name, 60); if (!name) throw new HttpError('Nama tamu wajib diisi.')
    const wa = waOf(src.wa), email = txt(src.email, 80)
    if (wa && !isPhone(wa)) throw new HttpError('Nomor WhatsApp tidak valid (contoh: 0812xxxxxxxx).')
    if (email && !isEmail(email)) throw new HttpError('Alamat email tidak valid.')
    const rsvp = src.rsvp === 'ikut' || src.rsvp === 'tidak' ? (src.rsvp as 'ikut' | 'tidak') : null
    const jersey = normalizeJersey(src.jersey)
    if (txt(src.jersey, 10) && !jersey) throw new HttpError(`Ukuran jersey tidak valid. Pilih salah satu: ${JERSEY_SIZES.join(', ')}.`)
    return { name, company: txt(src.company, 60), position: txt(src.position, 60), wa, email, notes: txt(src.notes, 200), rsvp, jersey }
  }
  const dupe = async (name: string, exceptId?: string) => {
    if ((await col.get()).docs.some(d => d.id !== exceptId && same(d.data().name, name))) throw new HttpError('Nama itu sudah ada di daftar tamu.', 409)
  }

  if (b.action === 'add_one') {
    const f = fields(b); await dupe(f.name)
    if ((await col.count().get()).data().count >= MAX_GUESTS) throw new HttpError('Daftar tamu sudah penuh.')
    const id = randomBytes(12).toString('hex'), taken = new Set((await col.get()).docs.map(d => String(d.data().slug || '')))
    await col.doc(id).set({ ...f, slug: makeSlug(f.name, taken), ...(f.rsvp ? { rsvp_at: nowIso() } : {}), source: 'admin', created_at: nowIso(), checked_in_at: null })
    await log('tamu_ditambah', { id, name: f.name }); await audit(c, 'tambah_tamu', 'golf', `Tamu golf ${f.name} ditambahkan`)
    return json({ ok: true, id })
  }

  if (b.action === 'import_rows') {   // import dari Excel: baris sudah dibaca & dipratinjau di browser; dikirim bertahap (maks 200 baris per permintaan)
    const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 200) as Record<string, unknown>[]
    const all = (await col.get()).docs, have = new Set(all.map(d => String(d.data().name).toLowerCase())), taken = new Set(all.map(d => String(d.data().slug || '')))
    if (have.size + rows.length > MAX_GUESTS + 200) throw new HttpError('Daftar tamu terlalu banyak.')
    const w = c.db.batch(); let added = 0; const failed: { line: number; name: string; reason: string }[] = []
    for (const r of rows) {
      const line = Number(r.line) || 0, name = txt(r.name, 60)
      if (!name) { failed.push({ line, name: '', reason: 'Nama kosong' }); continue }
      if (have.has(name.toLowerCase())) { failed.push({ line, name, reason: 'Nama sudah ada di daftar tamu' }); continue }
      if (have.size >= MAX_GUESTS) { failed.push({ line, name, reason: 'Daftar tamu sudah penuh' }); continue }
      have.add(name.toLowerCase())
      const wa = waOf(r.wa), email = txt(r.email, 80)   // kontak yang formatnya salah dikosongkan, tamu tetap masuk
      w.set(col.doc(randomBytes(12).toString('hex')), { name, slug: makeSlug(name, taken), company: txt(r.company, 60), position: txt(r.position, 60), wa: isPhone(wa) ? wa : '', email: isEmail(email) ? email : '', notes: txt(r.notes, 200), jersey: normalizeJersey(r.jersey), rsvp: null, source: 'import', created_at: nowIso(), checked_in_at: null })
      added++
    }
    if (added) { await w.commit(); await audit(c, 'impor_tamu', 'golf', `${added} tamu golf ditambahkan (import Excel)`) }
    return json({ added, failed })
  }

  if (b.action === 'update') {
    const id = needId(b.id), ref = col.doc(id), cur = (await ref.get()).data()
    if (!cur) throw new HttpError('Tamu sudah dihapus. Muat ulang halaman.', 404)
    const f = fields(b); await dupe(f.name, id)
    // Tautan mengikuti nama; bila undangan sudah dibagikan, tautan lama dipertahankan agar tidak mati.
    const sent = [cur.dist_status, cur.email_status, cur.wa_status].some(v => ['diterima', 'manual', 'diproses'].includes(String(v || ''))), renamed = f.name !== cur.name
    const slug = !cur.slug || (renamed && !sent) ? makeSlug(f.name, new Set((await col.get()).docs.filter(d => d.id !== id).map(d => String(d.data().slug || '')))) : cur.slug
    await ref.update({ ...f, slug, ...(f.rsvp && f.rsvp !== cur.rsvp ? { rsvp_at: nowIso() } : {}) })
    await log('tamu_diubah', { id, name: f.name })
    await audit(c, 'ubah_tamu', 'golf', `Tamu golf ${cur.name} diubah`, { old: { name: cur.name, company: cur.company, position: cur.position }, new: { name: f.name, company: f.company, position: f.position } })
    return json({ ok: true })
  }

  if (b.action === 'uncheck') {
    const id = needId(b.id), ref = col.doc(id), g = (await ref.get()).data()
    if (!g) throw new HttpError('Tamu sudah dihapus. Muat ulang halaman.', 404)
    await ref.update({ checked_in_at: null, checked_in_by: null, checked_in_via: null })
    await log('batal_hadir', { id, name: g.name }, { reason: txt(b.reason, 120) })
    return json({ ok: true })
  }

  if (b.action === 'delete') {
    const id = needId(b.id), g = (await col.doc(id).get()).data()
    if (!g) return json({ ok: true })
    await col.doc(id).delete()
    await log('tamu_dihapus', { id, name: g.name }); await audit(c, 'hapus_tamu', 'golf', `Tamu golf ${g.name} dihapus`)
    return json({ ok: true })
  }

  /* ------------------------------------------------------------------ admin: distribusi undangan */
  if (b.action === 'mark_sent') {   // distribusi manual (salin link / PDF / buka WhatsApp sendiri); channel: wa | link | pdf
    const id = needId(b.id), ch = ['wa', 'link', 'pdf'].includes(b.channel) ? String(b.channel) : 'link', g = (await col.doc(id).get()).data()
    if (!g) throw new HttpError('Tamu tidak ditemukan.', 404)
    await col.doc(id).update({ dist_status: 'manual', dist_channel: ch, dist_at: nowIso(), dist_by: c.profile.full_name, dist_error: null })
    await log('undangan_manual', { id, name: g.name }, { channel: ch })
    return json({ ok: true })
  }

  // Distribusi mengikuti Tenant Award: email dulu (undangan lengkap + QR), WhatsApp menyusul. Bila tamu punya email valid, WhatsApp hanya mengarahkan ke email + tautan;
  // tanpa email valid, WhatsApp membawa undangan penuh. Status email dan WhatsApp dicatat terpisah (email_status / wa_status).
  const sender = (set: Record<string, unknown>) => String(set.mail_from_name || process.env.MAIL_FROM_NAME || GOLF.name)

  if (b.action === 'send_email') {
    const id = needId(b.id), ref = col.doc(id), g = (await ref.get()).data()
    if (!g) throw new HttpError('Tamu tidak ditemukan.', 404)
    const to = String(g.email || '').trim()
    if (!isEmail(to)) throw new HttpError('Email tamu kosong atau tidak valid. Perbaiki di Data Tamu.')
    const set = await getSettings(c.db), link = guestLink(req, String(g.slug || id))
    const { subject, text, html } = isiEmailGolf({ name: g.name, company: g.company, position: g.position }, link)
    const png = await QRCode.toBuffer(link, { width: 700, margin: 2, errorCorrectionLevel: 'M' })
    await ref.update({ email_status: 'diproses', dist_channel: 'email', dist_at: nowIso(), dist_by: c.profile.full_name })
    try {
      await kirimEmail({ to, subject, text, html, fromName: sender(set), attachment: { filename: 'undangan-qr.png', content: png, cid: 'qr-undangan' } })
      await ref.update({ email_status: 'diterima', email_error: null })
      await log('undangan_email', { id, name: g.name }, { channel: 'email', status: 'diterima', to })
      return json({ ok: true })   // "diterima" = diterima penyedia SMTP, bukan bukti sudah dibaca
    } catch (e) {
      const m = e instanceof MailError ? e : new MailError((e as Error).message)
      await ref.update({ email_status: 'gagal', email_error: m.message.slice(0, 200) })
      await log('undangan_email', { id, name: g.name }, { channel: 'email', status: 'gagal', to, error: m.message.slice(0, 200) })
      throw new HttpError(m.message, m.status)
    }
  }

  if (b.action === 'send_wa') {   // kirim lewat Fonnte
    const id = needId(b.id), ref = col.doc(id), g = (await ref.get()).data()
    if (!g) throw new HttpError('Tamu tidak ditemukan.', 404)
    if (!isPhone(String(g.wa || ''))) throw new HttpError('Nomor WhatsApp tamu kosong atau tidak valid. Perbaiki di Data Tamu.')
    const set = await getSettings(c.db)
    if (set.wa_enabled === false) throw new HttpError('Pengiriman WhatsApp dinonaktifkan di Pengaturan WhatsApp.')
    if (!fonnteConfigured()) throw new HttpError('Fonnte belum dikonfigurasi. Minta Superadmin mengisi FONNTE_TOKEN.', 500)
    const link = guestLink(req, String(g.slug || id)), email = String(g.email || '').trim(), arahEmail = isEmail(email)
    const msg = arahEmail ? waArahEmail(g.name, email, sender(set), link) : waPenuh(g.name, link)
    await ref.update({ wa_status: 'diproses', dist_channel: 'fonnte', dist_at: nowIso(), dist_by: c.profile.full_name })
    try {
      await kirimPesan(String(g.wa), msg)
      await ref.update({ wa_status: 'diterima', wa_error: null })
      await log('undangan_wa', { id, name: g.name }, { channel: 'fonnte', status: 'diterima', to: g.wa })
      return json({ ok: true, via: arahEmail ? 'arahan-email' : 'penuh' })   // "diterima" = diterima Fonnte, bukan bukti sudah dibaca
    } catch (e) {
      const m = e instanceof FonnteError ? e : new FonnteError((e as Error).message)
      await ref.update({ wa_status: 'gagal', wa_error: m.message.slice(0, 200) })
      await log('undangan_wa', { id, name: g.name }, { channel: 'fonnte', status: 'gagal', to: g.wa, error: m.message.slice(0, 200) })
      throw new HttpError(m.message, m.status)
    }
  }

  throw new HttpError('Aksi tidak dikenal.')
})
