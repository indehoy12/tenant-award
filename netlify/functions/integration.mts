// Status dan uji integrasi email/WhatsApp. Nilai rahasia (API key, sandi) TIDAK pernah dikirim ke frontend; hanya status "terkonfigurasi".
import { json, configError, requireCaller, isResponse, audit, getSettings, guard } from '../lib/common.mts'
import { emailConfigured, kirimEmail, MailError } from '../lib/mail.mts'
import { fonnteConfigured, statusPerangkat, kirimPesan, FonnteError } from '../lib/fonnte.mts'
import { isEmail, isPhone, normalizePhone } from '../../shared/codes.ts'

export default (req: Request) => guard(async () => {
  const cfg = configError(); if (cfg) return cfg
  const c = await requireCaller(req, ['superadmin', 'admin'], 'any'); if (isResponse(c)) return c
  if (req.method === 'GET') {
    return json({ email: { configured: emailConfigured(), provider: 'Gmail SMTP' }, whatsapp: { configured: fonnteConfigured(), provider: 'Fonnte' },
      site_url: !!process.env.SITE_URL, qr_secret: !!process.env.QR_SECRET })
  }
  if (c.profile.role !== 'superadmin') return json({ error: 'Hanya Superadmin yang dapat menguji integrasi.' }, 403)
  const b = await req.json().catch(() => ({})) as { action?: string; to?: string; number?: string }
  if (b.action === 'test_email') {
    const to = (b.to || c.profile.email).trim()
    if (!isEmail(to)) return json({ error: 'Alamat email tidak valid.' }, 400)
    try {
      const set = await getSettings(c.db)
      await kirimEmail({ to, subject: 'Uji email - Tenant Excellence Awards 2026', text: 'Email uji berhasil dikirim.', html: '<p>Email uji berhasil dikirim.</p>', fromName: String(set.mail_from_name || process.env.MAIL_FROM_NAME || 'Tenant Excellence Awards') })
      await audit(c, 'uji_email', 'pengaturan_sistem', 'Uji pengiriman email'); return json({ ok: true })
    } catch (e) { return json({ error: (e as MailError).message }, (e as MailError).status || 502) }
  }
  if (b.action === 'test_wa') {
    try {
      const s = await statusPerangkat(); let sent = false
      const num = normalizePhone(b.number || '')
      if (b.number) { if (!isPhone(num)) return json({ error: 'Nomor WhatsApp uji tidak valid.' }, 400); await kirimPesan(num, 'Uji koneksi WhatsApp - Tenant Award Registration.'); sent = true }
      await audit(c, 'uji_whatsapp', 'pengaturan_sistem', 'Uji koneksi WhatsApp (Fonnte)', { new: { status: s.status } })
      return json({ ok: s.ok, status: s.status, sent })
    } catch (e) { return json({ error: (e as FonnteError).message }, (e as FonnteError).status || 502) }
  }
  return json({ error: 'Aksi tidak dikenal.' }, 400)
})
