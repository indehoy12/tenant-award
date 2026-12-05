// Pengiriman undangan (admin), sama seperti sistem seminar. Email: Gmail SMTP, membawa undangan lengkap + QR. WhatsApp: Fonnte;
// bila tenant punya email valid, WhatsApp hanya mengarahkan ke email (+ tautan undangan); tanpa email valid, WhatsApp membawa undangan penuh. Aksi: email | wa
import { json, configError, requireCaller, isResponse, audit, deriveToken, invitationSlugLink, linkKey, siteUrl, getEvent, getSettings, nowIso, guard } from '../lib/common.mts'
import { isiPesan, isiPesanArahEmail, untukWA, untukTeksBiasa, untukHtml } from '../lib/messages.mts'
import { kirimEmail, MailError } from '../lib/mail.mts'
import { kirimPesan, FonnteError, fonnteConfigured } from '../lib/fonnte.mts'
import { isEmail, isPhone } from '../../shared/codes.ts'
import QRCode from 'qrcode'

export default (req: Request) => guard(async () => {
  if (req.method !== 'POST') return json({ error: 'Metode tidak didukung.' }, 405)
  const cfg = configError(); if (cfg) return cfg
  const c = await requireCaller(req, ['superadmin', 'admin']); if (isResponse(c)) return c
  const { action, invitationId } = await req.json().catch(() => ({})) as { action?: string; invitationId?: string }
  if (!['email', 'wa'].includes(action || '') || !/^[0-9a-f-]{36}$/i.test(invitationId || '')) return json({ error: 'Permintaan tidak valid.' }, 400)

  const invRef = c.db.collection('invitations').doc(invitationId!), invS = await invRef.get(), inv = invS.exists ? { id: invS.id, ...invS.data() } as { id: string; tenant_id: string; invitation_code: string; token_version: number; is_active: boolean } : null
  if (!inv || !inv.is_active) return json({ error: 'Undangan tidak ditemukan atau tidak aktif.' }, 404)
  const tS = await c.db.collection('tenants').doc(inv.tenant_id).get(), tenant = tS.exists ? { id: tS.id, ...tS.data() } as { id: string; company_name: string; contact_name: string | null; position?: string | null; company_email: string | null; whatsapp_number: string | null; deleted_at: string | null } : null
  if (!tenant || tenant.deleted_at) return json({ error: 'Data tenant tidak ditemukan.' }, 404)
  const event = await getEvent(c.db)
  if (!event?.event_date || !event.venue_name) return json({ error: 'Informasi acara belum lengkap. Isi tanggal dan nama lokasi di menu Pengaturan Acara sebelum mengirim undangan.' }, 400)
  const set = await getSettings(c.db)

  const token = deriveToken(inv.id, inv.token_version), link = invitationSlugLink(req, tenant, inv.id, inv.token_version)
  await invRef.update({ link_key: linkKey(inv.id, inv.token_version) })   // kunci tautan (dipakai halaman publik); idempoten
  const png = await QRCode.toBuffer(token, { width: 700, margin: 2 })
  const logRow = (channel: 'email' | 'whatsapp', recipient: string, status: string, resp: string | null, err: string | null) =>
    c.db.collection('distribution_logs').add({ tenant_id: tenant.id, channel, recipient, status, provider_response: resp, error_message: err, sent_by: c.uid, created_at: nowIso() })
  const setStatus = (col: 'email_status' | 'whatsapp_status', v: string) => invRef.update({ [col]: v, updated_at: nowIso() })

  if (action === 'email') {
    const to = (tenant.company_email || '').trim()
    if (!isEmail(to)) return json({ error: 'Email tenant kosong atau tidak valid. Perbaiki di menu Data Tenant.' }, 400)
    const { teks, subject } = isiPesan({ tenant, event, code: inv.invitation_code, link, adaGambar: true, kind: 'email', tpl: set })
    await setStatus('email_status', 'diproses')
    try {
      const resp = await kirimEmail({ to, subject, text: untukTeksBiasa(teks), html: untukHtml(teks, event, 'qr-undangan'),
        fromName: String(set.mail_from_name || process.env.MAIL_FROM_NAME || event.event_name), attachment: { filename: 'undangan-qr.png', content: png, cid: 'qr-undangan' } })
      await setStatus('email_status', 'diterima'); await logRow('email', to, 'diterima', resp, null)
      await audit(c, 'kirim_email', 'distribusi', `Email undangan ke ${tenant.company_name}`, { new: { penerima: to } })
      return json({ ok: true })   // "diterima" = diterima penyedia SMTP, bukan bukti sudah dibaca
    } catch (e) {
      const m = e instanceof MailError ? e : new MailError((e as Error).message)
      await setStatus('email_status', 'gagal'); await logRow('email', to, 'gagal', null, m.message)
      await audit(c, 'kirim_email_gagal', 'distribusi', `Email undangan ke ${tenant.company_name} gagal`, { new: { penerima: to, error: m.message.slice(0, 200) } })
      return json({ error: m.message }, m.status)
    }
  }

  // WhatsApp (Fonnte)
  const wa = tenant.whatsapp_number || ''
  if (!isPhone(wa)) return json({ error: 'Nomor WhatsApp tenant kosong atau bukan nomor HP valid (harus berawalan 628). Perbaiki di menu Data Tenant.' }, 400)
  if (set.wa_enabled === false) return json({ error: 'Pengiriman WhatsApp dinonaktifkan di Pengaturan WhatsApp.' }, 400)
  if (!fonnteConfigured()) return json({ error: 'Fonnte belum dikonfigurasi. Minta Superadmin mengisi FONNTE_TOKEN di environment variables Netlify.' }, 500)
  const email = (tenant.company_email || '').trim(), arahEmail = isEmail(email)
  const pesan = (adaGambar: boolean) => untukWA(isiPesan({ tenant, event, code: inv.invitation_code, link, adaGambar, kind: 'wa', tpl: set }).teks)
  await setStatus('whatsapp_status', 'diproses')
  try {
    let via = 'fonnte', note = '', resp: string | undefined
    if (arahEmail) {   // undangan lengkap ada di email; WhatsApp hanya mengarahkan ke sana
      via = 'fonnte-arahan-email'
      resp = await kirimPesan(wa, untukWA(isiPesanArahEmail({ tenant, event, email, link, dari: String(set.mail_from_name || process.env.MAIL_FROM_NAME || event.event_name) }).teks))
    } else {   // tanpa email valid: kirim undangan penuh. Coba gambar QR dulu; bila ditolak kirim teks + tautan.
      if (set.wa_send_image !== false) {
        try { via = 'fonnte-gambar'; resp = await kirimPesan(wa, pesan(true), `${siteUrl(req)}/qr/${token}.png`) }
        catch (e) { note = (e as Error).message.slice(0, 120); resp = undefined }
      }
      if (!resp) { via = 'fonnte'; resp = await kirimPesan(wa, pesan(false)) }
    }
    await setStatus('whatsapp_status', 'diterima'); await logRow('whatsapp', wa, 'diterima', `${via}${note ? ` (gambar ditolak: ${note})` : ''} | ${resp}`, null)
    await audit(c, 'kirim_whatsapp', 'distribusi', `WhatsApp undangan ke ${tenant.company_name}`, { new: { nomor: wa, via, catatan: note || undefined } })
    return json({ ok: true, via, note })   // "diterima" = diterima Fonnte, bukan bukti pesan sudah dibaca
  } catch (e) {
    const w = e instanceof FonnteError ? e : new FonnteError((e as Error).message)
    await setStatus('whatsapp_status', 'gagal'); await logRow('whatsapp', wa, 'gagal', null, w.message)
    await audit(c, 'kirim_whatsapp_gagal', 'distribusi', `WhatsApp undangan ke ${tenant.company_name} gagal`, { new: { nomor: wa, error: w.message.slice(0, 200) } })
    return json({ error: w.message }, w.status)
  }
})
